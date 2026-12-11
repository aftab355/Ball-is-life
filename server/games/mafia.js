'use strict';
const { shuffle, tally, assert, pick } = require('./util');

const ROLE_INFO = {
  mafia: { label: 'Mafia', team: 'mafia', icon: '🔪', blurb: 'Each night, agree with your fellow Mafia on someone to eliminate. By day, blend in and steer suspicion elsewhere.' },
  doctor: { label: 'Doctor', team: 'town', icon: '🩺', blurb: 'Each night, choose one player to protect from the Mafia. You may protect yourself.' },
  detective: { label: 'Detective', team: 'town', icon: '🔎', blurb: 'Each night, investigate one player to learn whether they are Mafia. Share what you know carefully.' },
  villager: { label: 'Villager', team: 'town', icon: '🏘️', blurb: 'Each night, name who you suspect. By day, find the Mafia and vote them out.' },
};

// How the narrator announces a revealed role.
const ROLE_PHRASE = { mafia: 'a member of the Mafia', doctor: 'the Doctor', detective: 'the Detective', villager: 'an innocent Villager' };

const NIGHT_DEATH = [
  'The town wakes to a scream. {name} has been found dead.',
  'Dawn breaks, but {name} never wakes up.',
  'A chill runs through the streets: {name} was taken in the night.',
  'The church bell tolls. {name} did not survive the night.',
];
const DAY_DEATH = [
  'The town has spoken. {name} is led away, never to return.',
  'By the will of the town, {name} is banished for good.',
  'The verdict is in. {name} is eliminated.',
];

function init(players, settings = {}) {
  const n = players.length;
  const mafiaCount = Math.max(1, Math.floor(n / 4));
  const deck = [];
  for (let i = 0; i < mafiaCount; i++) deck.push('mafia');
  deck.push('detective');
  if (n >= 5) deck.push('doctor');
  while (deck.length < n) deck.push('villager');
  const roles = {};
  shuffle(deck).forEach((r, i) => { roles[players[i].id] = r; });
  const s = {
    phase: 'night',
    round: 1,
    roles,
    alive: players.map((p) => p.id),
    order: players.map((p) => p.id),
    mafiaVotes: {},
    save: undefined,
    investigate: undefined,
    suspects: {}, // villagerId -> suspected player
    dayVotes: {},
    dayMs: (settings.minutes || 3) * 60 * 1000,
    dayStage: null, // 'discuss' | 'vote' during the day
    endsAt: null,
    calledBy: null,
    log: [{ round: 1, text: 'Night 1 falls.' }],
    findings: {}, // detectiveId -> [{target, isMafia, round}]
    narration: null,
    winner: null,
    over: false,
  };
  narrate(s, '🌙 Night 1', [
    'Welcome to the town. Everyone has been dealt a secret role. Look at your phone and keep it to yourself.',
    ...nightLines(s),
  ]);
  return s;
}

const isAlive = (s, id) => s.alive.includes(id);
const living = (s, role) => s.alive.filter((id) => s.roles[id] === role);
const fill = (tpl, name) => tpl.replace('{name}', name);

// Narration only ever uses public information, so the host can read it aloud and still play.
function narrate(s, title, lines) {
  s.narration = { id: ((s.narration && s.narration.id) || 0) + 1, title, lines };
}

function nightLines(s) {
  const lines = [
    `Night falls over the town. Everyone, take out your phone, shield your screen and make your secret move.`,
    'Mafia, choose your victim.',
  ];
  if (living(s, 'doctor').length) lines.push('Doctor, choose someone to protect.');
  if (living(s, 'detective').length) lines.push('Detective, choose someone to investigate.');
  lines.push('Everyone else, name the player you suspect most.');
  lines.push('Morning comes once everyone has chosen.');
  return lines;
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  assert(isAlive(s, pid), 'You have been eliminated.');
  const role = s.roles[pid];
  const target = act.target;
  if (s.phase === 'night') {
    assert(isAlive(s, target), 'Pick a living player.');
    if (act.type === 'kill') {
      assert(role === 'mafia', 'Only the Mafia can choose a target.');
      assert(s.roles[target] !== 'mafia', 'You cannot target a fellow Mafia member.');
      s.mafiaVotes[pid] = target;
    } else if (act.type === 'save') {
      assert(role === 'doctor', 'Only the Doctor can protect.');
      s.save = target;
    } else if (act.type === 'investigate') {
      assert(role === 'detective', 'Only the Detective can investigate.');
      assert(target !== pid, 'You already know your own role.');
      s.investigate = target;
    } else if (act.type === 'suspect') {
      assert(role === 'villager', 'You have a different job tonight.');
      assert(target !== pid, "You can't suspect yourself.");
      s.suspects[pid] = target;
    } else {
      assert(false, 'That action is not available at night.');
    }
  } else if (s.phase === 'day') {
    if (act.type === 'callVote') {
      assert(s.dayStage === 'discuss', 'Voting has already started.');
      startVote(s, pid, ctx);
      return check(s, ctx);
    }
    assert(act.type === 'vote', 'Vote during the day.');
    assert(s.dayStage === 'vote', 'Voting has not started yet. Keep discussing!');
    assert(target === 'skip' || isAlive(s, target), 'Pick a living player, or skip.');
    s.dayVotes[pid] = target;
  }
  check(s, ctx);
}

function hasActed(s, id) {
  const role = s.roles[id];
  if (role === 'mafia') return id in s.mafiaVotes;
  if (role === 'doctor') return s.save !== undefined;
  if (role === 'detective') return s.investigate !== undefined;
  return id in s.suspects;
}

function nightProgress(s, ctx) {
  const needed = s.alive.filter((id) => ctx.present.has(id));
  return { done: needed.filter((id) => hasActed(s, id)).length, total: needed.length };
}

function checkWin(s) {
  const mafia = living(s, 'mafia').length;
  const town = s.alive.length - mafia;
  if (mafia === 0) s.winner = 'town';
  else if (mafia >= town) s.winner = 'mafia';
  if (s.winner) {
    s.over = true;
    s.phase = 'over';
    s.log.push({ round: s.round, text: s.winner === 'town' ? 'All Mafia have been eliminated. The Town wins!' : 'The Mafia now control the town. The Mafia win!' });
  }
  return !!s.winner;
}

function endNarration(s, before) {
  narrate(s, s.winner === 'town' ? '🏁 The Town wins' : '🏁 The Mafia win', [
    ...before,
    s.winner === 'town'
      ? 'The last of the Mafia has fallen. The streets are safe again… for now.'
      : 'The Mafia now outnumber the honest folk. The town belongs to them.',
    'Check your phone to see everyone\'s true role.',
  ]);
}

function resolveNight(s, ctx) {
  const { top } = tally(s.mafiaVotes);
  const victim = top.length ? pick(top) : null;
  const suspicion = tally(s.suspects);
  if (s.investigate !== undefined) {
    for (const d of living(s, 'detective')) {
      (s.findings[d] = s.findings[d] || []).push({ target: s.investigate, isMafia: s.roles[s.investigate] === 'mafia', round: s.round });
    }
  }
  const lines = [];
  if (!victim) {
    lines.push('Strangely, the night passed quietly. Nobody was harmed.');
    s.log.push({ round: s.round, text: 'The Mafia could not agree. Nobody was attacked.' });
  } else if (victim === s.save) {
    lines.push('The Mafia struck in the dark, but the Doctor got there first. Everyone survived the night!');
    s.log.push({ round: s.round, text: 'The Mafia struck, but the Doctor saved their target. Nobody died.' });
  } else {
    s.alive = s.alive.filter((id) => id !== victim);
    lines.push(fill(pick(NIGHT_DEATH), ctx.name(victim)), `They were ${ROLE_PHRASE[s.roles[victim]]}.`);
    s.log.push({ round: s.round, text: `${ctx.name(victim)} was killed in the night. They were ${ROLE_PHRASE[s.roles[victim]]}.`, victim });
  }
  const suspects = suspicion.top.filter((id) => isAlive(s, id));
  if (suspects.length && suspects.length <= 2) {
    lines.push(`Whispers around town point at ${suspects.map(ctx.name).join(' and ')}.`);
  }
  s.mafiaVotes = {}; s.save = undefined; s.investigate = undefined; s.suspects = {};
  if (checkWin(s)) return endNarration(s, lines);
  s.phase = 'day';
  s.dayVotes = {};
  s.dayStage = 'discuss';
  s.calledBy = null;
  s.endsAt = ctx.now + s.dayMs;
  const mins = Math.round(s.dayMs / 60000);
  lines.push(`The sun rises. You have ${mins} minute${mins === 1 ? '' : 's'} to find the Mafia. Talk it out!`);
  narrate(s, `☀️ Day ${s.round}`, lines);
  s.log.push({ round: s.round, text: `Day ${s.round}: discuss, then vote.` });
}

function startVote(s, by, ctx) {
  s.dayStage = 'vote';
  s.calledBy = by || null;
  narrate(s, `🗳️ Day ${s.round}: the vote`, [
    by ? `${ctx.name(by)} has called for a vote. The time for talk is over.` : "Time's up! The time for talk is over.",
    'Everyone still alive, vote on your phone now: who should leave town?',
    'Most votes is eliminated. A tie means nobody is.',
  ]);
}

function resolveDay(s, ctx) {
  const { top, counts } = tally(s.dayVotes);
  const eliminated = top.length === 1 && top[0] !== 'skip' ? top[0] : null;
  const lines = [];
  if (eliminated) {
    s.alive = s.alive.filter((id) => id !== eliminated);
    const phrase = ROLE_PHRASE[s.roles[eliminated]];
    lines.push(fill(pick(DAY_DEATH), ctx.name(eliminated)), `They were ${phrase}.`);
    s.log.push({ round: s.round, text: `The town voted out ${ctx.name(eliminated)} (${counts[eliminated]} votes). They were ${phrase}.`, victim: eliminated });
  } else {
    lines.push('The town could not agree. Nobody is eliminated today.');
    s.log.push({ round: s.round, text: 'The vote was tied or skipped. Nobody was eliminated.' });
  }
  s.dayVotes = {};
  s.dayStage = null;
  s.endsAt = null;
  if (checkWin(s)) return endNarration(s, lines);
  s.round += 1;
  s.phase = 'night';
  narrate(s, `🌙 Night ${s.round}`, [...lines, ...nightLines(s)]);
  s.log.push({ round: s.round, text: `Night ${s.round} falls.` });
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'night') {
    const p = nightProgress(s, ctx);
    if (p.done === p.total) resolveNight(s, ctx);
  } else if (s.phase === 'day') {
    if (s.dayStage === 'discuss') {
      if (ctx.now < s.endsAt) return;
      startVote(s, null, ctx);
    }
    const voters = s.alive.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.dayVotes)) resolveDay(s, ctx);
  }
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'night') resolveNight(s, ctx);
  else if (s.phase === 'day' && s.dayStage === 'discuss') startVote(s, null, ctx);
  else if (s.phase === 'day') resolveDay(s, ctx);
}

function tick(s, ctx) {
  const before = s.phase + s.dayStage;
  check(s, ctx);
  return s.phase + s.dayStage !== before;
}

function view(s, pid, ctx) {
  const role = s.roles[pid];
  const alive = isAlive(s, pid);
  const label = (id) => ROLE_INFO[s.roles[id]].label;
  const dead = s.order.filter((id) => !s.alive.includes(id));
  const v = {
    phase: s.phase,
    round: s.round,
    alive: s.alive,
    dead,
    you: { role, ...ROLE_INFO[role], alive },
    log: s.log.slice(-30),
    narration: s.narration,
    winner: s.winner,
    over: s.over,
    // Roles of eliminated players are public; everyone else's stay secret until the end,
    // even from dead players, who could otherwise tell the room.
    roles: Object.fromEntries((s.over ? s.order : dead).map((id) => [id, label(id)])),
  };
  if (role === 'mafia') {
    v.team = Object.keys(s.roles).filter((id) => s.roles[id] === 'mafia');
    if (s.phase === 'night') v.mafiaVotes = s.mafiaVotes;
  }
  if (role === 'detective') v.findings = s.findings[pid] || [];
  if (s.phase === 'night') {
    v.nightProgress = nightProgress(s, ctx);
    if (alive) {
      if (role === 'mafia') v.myChoice = s.mafiaVotes[pid];
      if (role === 'doctor') v.myChoice = s.save;
      if (role === 'detective') v.myChoice = s.investigate;
      if (role === 'villager') v.myChoice = s.suspects[pid];
    }
  }
  if (s.phase === 'day') {
    Object.assign(v, { dayStage: s.dayStage, endsAt: s.endsAt, calledBy: s.calledBy });
    v.dayVotes = s.dayVotes; // public vote
    v.myChoice = s.dayVotes[pid];
  }
  return v;
}

module.exports = {
  id: 'mafia',
  name: 'Mafia',
  emoji: '🕵️',
  description: 'A hidden Mafia eliminates townsfolk each night in the app. By day, everyone debates out loud against the clock, then votes someone out. A built-in narrator script lets the host play too.',
  minPlayers: 4,
  maxPlayers: 16,
  timer: { label: 'Day discussion time', defaultMinutes: 3, options: [1, 2, 3, 4, 5, 6, 8, 10] },
  init, action, check, tick, advance, view,
};
