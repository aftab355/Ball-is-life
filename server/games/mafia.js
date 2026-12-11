'use strict';
const { shuffle, tally, assert, pick } = require('./util');

const ROLE_INFO = {
  mafia: { label: 'Mafia', team: 'mafia', blurb: 'Each night, agree with your fellow Mafia on someone to eliminate. Blend in during the day.' },
  doctor: { label: 'Doctor', team: 'town', blurb: 'Each night, choose one player to protect from the Mafia. You may protect yourself.' },
  detective: { label: 'Detective', team: 'town', blurb: 'Each night, investigate one player to learn whether they are Mafia.' },
  villager: { label: 'Villager', team: 'town', blurb: 'Find the Mafia and vote them out during the day.' },
};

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
  return {
    phase: 'night',
    round: 1,
    roles,
    alive: players.map((p) => p.id),
    order: players.map((p) => p.id),
    mafiaVotes: {},
    save: undefined,
    investigate: undefined,
    dayVotes: {},
    dayMs: (settings.minutes || 3) * 60 * 1000,
    dayStage: null, // 'discuss' | 'vote' during the day
    endsAt: null,
    calledBy: null,
    log: [{ round: 1, text: 'Night 1 falls. Everyone close your eyes…' }],
    findings: {}, // detectiveId -> [{target, isMafia, round}]
    winner: null,
    over: false,
  };
}

const isAlive = (s, id) => s.alive.includes(id);
const living = (s, role) => s.alive.filter((id) => s.roles[id] === role);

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
    } else {
      assert(false, 'That action is not available at night.');
    }
  } else if (s.phase === 'day') {
    if (act.type === 'callVote') {
      assert(s.dayStage === 'discuss', 'Voting has already started.');
      s.dayStage = 'vote';
      s.calledBy = pid;
      return check(s, ctx);
    }
    assert(act.type === 'vote', 'Vote during the day.');
    assert(s.dayStage === 'vote', 'Voting has not started yet. Keep discussing!');
    assert(target === 'skip' || isAlive(s, target), 'Pick a living player, or skip.');
    s.dayVotes[pid] = target;
  }
  check(s, ctx);
}

function nightDone(s, ctx) {
  const need = (id) => ctx.present.has(id);
  for (const m of living(s, 'mafia')) if (need(m) && !(m in s.mafiaVotes)) return false;
  for (const d of living(s, 'doctor')) if (need(d) && s.save === undefined) return false;
  for (const d of living(s, 'detective')) if (need(d) && s.investigate === undefined) return false;
  return true;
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

function resolveNight(s, ctx) {
  const { top } = tally(s.mafiaVotes);
  const victim = top.length ? pick(top) : null;
  if (s.investigate !== undefined) {
    for (const d of living(s, 'detective')) {
      (s.findings[d] = s.findings[d] || []).push({ target: s.investigate, isMafia: s.roles[s.investigate] === 'mafia', round: s.round });
    }
  }
  if (!victim) {
    s.log.push({ round: s.round, text: 'The Mafia could not agree. Nobody was attacked.' });
  } else if (victim === s.save) {
    s.log.push({ round: s.round, text: 'The Mafia struck, but the Doctor saved their target! Nobody died.' });
  } else {
    s.alive = s.alive.filter((id) => id !== victim);
    s.log.push({ round: s.round, text: `${ctx.name(victim)} was eliminated during the night.`, victim });
  }
  s.mafiaVotes = {}; s.save = undefined; s.investigate = undefined;
  if (checkWin(s)) return;
  s.phase = 'day';
  s.dayVotes = {};
  s.dayStage = 'discuss';
  s.calledBy = null;
  s.endsAt = ctx.now + s.dayMs;
  s.log.push({ round: s.round, text: `Day ${s.round}: discuss, then vote on who to eliminate.` });
}

function resolveDay(s, ctx) {
  const { top, counts } = tally(s.dayVotes);
  const eliminated = top.length === 1 && top[0] !== 'skip' ? top[0] : null;
  if (eliminated) {
    s.alive = s.alive.filter((id) => id !== eliminated);
    const r = ROLE_INFO[s.roles[eliminated]].label;
    s.log.push({ round: s.round, text: `The town voted out ${ctx.name(eliminated)} (${counts[eliminated]} votes). They were a ${r}.`, victim: eliminated });
  } else {
    s.log.push({ round: s.round, text: 'The vote was tied or skipped. Nobody was eliminated.' });
  }
  s.dayVotes = {};
  s.dayStage = null;
  s.endsAt = null;
  if (checkWin(s)) return;
  s.round += 1;
  s.phase = 'night';
  s.log.push({ round: s.round, text: `Night ${s.round} falls…` });
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'night' && nightDone(s, ctx)) resolveNight(s, ctx);
  else if (s.phase === 'day') {
    if (s.dayStage === 'discuss') {
      if (ctx.now < s.endsAt) return;
      s.dayStage = 'vote';
    }
    const voters = s.alive.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.dayVotes)) resolveDay(s, ctx);
  }
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'night') resolveNight(s, ctx);
  else if (s.phase === 'day' && s.dayStage === 'discuss') s.dayStage = 'vote';
  else if (s.phase === 'day') resolveDay(s, ctx);
}

function tick(s, ctx) {
  const before = s.phase + s.dayStage;
  check(s, ctx);
  return s.phase + s.dayStage !== before;
}

function view(s, pid) {
  const role = s.roles[pid];
  const alive = isAlive(s, pid);
  const showAll = s.over || !alive;
  const v = {
    phase: s.phase,
    round: s.round,
    alive: s.alive,
    you: { role, ...ROLE_INFO[role], alive },
    log: s.log.slice(-30),
    winner: s.winner,
    over: s.over,
    roles: showAll ? Object.fromEntries(Object.entries(s.roles).map(([k, r]) => [k, ROLE_INFO[r].label])) : null,
    dead: s.order.filter((id) => !s.alive.includes(id)),
  };
  if (role === 'mafia') {
    v.team = Object.keys(s.roles).filter((id) => s.roles[id] === 'mafia');
    if (s.phase === 'night') v.mafiaVotes = s.mafiaVotes;
  }
  if (role === 'detective') v.findings = s.findings[pid] || [];
  if (s.phase === 'night' && alive) {
    if (role === 'mafia') v.myChoice = s.mafiaVotes[pid];
    if (role === 'doctor') v.myChoice = s.save;
    if (role === 'detective') v.myChoice = s.investigate;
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
  description: 'A hidden Mafia eliminates townsfolk each night in the app. By day, everyone debates out loud against the clock, then votes someone out.',
  minPlayers: 4,
  maxPlayers: 16,
  timer: { label: 'Day discussion time', defaultMinutes: 3, options: [1, 2, 3, 4, 5, 6, 8, 10] },
  init, action, check, tick, advance, view,
};
