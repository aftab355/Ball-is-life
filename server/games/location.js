'use strict';
const { shuffle, tally, assert, pick } = require('./util');
const { LOCATIONS } = require('./data');

function init(players, settings = {}) {
  const loc = pick(LOCATIONS);
  const spy = pick(players).id;
  const roles = {};
  const pool = shuffle(loc.roles);
  players.filter((p) => p.id !== spy).forEach((p, i) => { roles[p.id] = pool[i % pool.length]; });
  const now = settings.now || Date.now();
  return {
    phase: 'question',
    location: loc.name,
    spy,
    roles,
    players: players.map((p) => p.id),
    firstAsker: pick(players).id,
    endsAt: now + (settings.minutes || 6) * 60 * 1000,
    votes: {},
    calledBy: null,
    result: null,
    over: false,
  };
}

function finish(s, winner, reason) {
  s.result = { winner, reason };
  s.phase = 'over';
  s.over = true;
}

function startVote(s, by) {
  s.phase = 'vote';
  s.calledBy = by || null;
  s.votes = {};
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'guess') {
    assert(pid === s.spy, 'Only the spy can guess the location.');
    assert(s.phase === 'question' || s.phase === 'spyGuess', 'You cannot guess right now.');
    assert(LOCATIONS.some((l) => l.name === act.location), 'Unknown location.');
    const right = act.location === s.location;
    finish(s, right ? 'spy' : 'town', right
      ? `The spy correctly guessed the location: ${s.location}.`
      : `The spy guessed "${act.location}", but the location was ${s.location}.`);
  } else if (act.type === 'callVote') {
    assert(s.phase === 'question', 'A vote is already under way.');
    startVote(s, pid);
  } else if (act.type === 'vote') {
    assert(s.phase === 'vote', 'There is no vote right now.');
    assert(s.players.includes(act.target) && act.target !== pid, 'Pick another player.');
    s.votes[pid] = act.target;
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function resolveVote(s, ctx) {
  const { top } = tally(s.votes);
  const accused = top.length === 1 ? top[0] : null;
  s.accused = accused;
  if (accused === s.spy) {
    s.phase = 'spyGuess'; // caught — the spy gets one last chance
  } else {
    finish(s, 'spy', accused
      ? `The group accused ${ctx.name(accused)}, who was innocent. The spy escapes!`
      : 'The vote was tied. The spy escapes!');
  }
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'question' && ctx.now >= s.endsAt) startVote(s, null);
  if (s.phase === 'vote') {
    const voters = s.players.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.votes)) resolveVote(s, ctx);
  }
  if (s.phase === 'spyGuess' && !ctx.present.has(s.spy)) {
    finish(s, 'town', 'The spy was caught and left without guessing.');
  }
}

function tick(s, ctx) {
  const before = s.phase;
  check(s, ctx);
  return s.phase !== before;
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'question') startVote(s, null);
  else if (s.phase === 'vote') resolveVote(s, ctx);
  else if (s.phase === 'spyGuess') finish(s, 'town', 'The spy ran out of time to guess.');
}

function view(s, pid) {
  const isSpy = pid === s.spy;
  const v = {
    phase: s.phase,
    isSpy,
    location: isSpy && !s.over ? null : s.location,
    role: isSpy ? null : s.roles[pid],
    locations: LOCATIONS.map((l) => l.name),
    players: s.players,
    firstAsker: s.firstAsker,
    endsAt: s.endsAt,
    calledBy: s.calledBy,
    votedCount: Object.keys(s.votes).length,
    myVote: s.votes[pid],
    accused: s.accused || null,
    over: s.over,
  };
  if (s.over) Object.assign(v, { spy: s.spy, result: s.result, roles: s.roles, votes: s.votes });
  return v;
}

module.exports = {
  id: 'location',
  name: 'Secret Location',
  emoji: '📍',
  description: 'Everyone knows the secret location except the spy. Ask each other questions to find the spy before they work out where you are.',
  minPlayers: 3,
  maxPlayers: 10,
  timer: { label: 'Questioning time', defaultMinutes: 6, options: [3, 4, 5, 6, 7, 8, 10, 12] },
  init, action, check, tick, advance, view,
};
