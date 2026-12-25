'use strict';
const { shuffle, tally, assert, pick } = require('./util');
const { MEMORIES } = require('./data');

// Everyone "remembers" the same made-up group memory, often starring people in the room.
// The imposter remembers two details differently and doesn't know it.
// Reminisce out loud ("remember when…"), find whose story doesn't add up, then vote.
const CHANGED = 2;

function valueFor(spec, names) {
  if (spec === '@player') return pick(names);
  return pick(spec).replace('@player', () => pick(names));
}

function otherValue(spec, names, not) {
  for (let i = 0; i < 30; i++) {
    const v = valueFor(spec, names);
    if (v !== not) return v;
  }
  return not;
}

function init(players, settings = {}) {
  const names = players.map((p) => p.name);
  const mem = pick(MEMORIES);
  const crew = mem.details.map(([label, spec]) => ({ label, value: valueFor(spec, names) }));
  const changed = shuffle(crew.map((_, i) => i)).slice(0, CHANGED);
  const imp = crew.map((d, i) => (changed.includes(i) ? { label: d.label, value: otherValue(mem.details[i][1], names, d.value) } : d));
  const ids = players.map((p) => p.id);
  return {
    players: shuffle(ids),
    imposter: pick(ids),
    title: mem.title,
    setup: mem.setup,
    crew, imp, changed,
    phase: 'reminisce',
    endsAt: (settings.now ?? Date.now()) + (settings.minutes || 4) * 60 * 1000,
    calledBy: null,
    votes: {},
    result: null,
    over: false,
  };
}

function resolve(s) {
  const { top, counts } = tally(s.votes);
  const accused = top.length === 1 ? top[0] : null;
  s.result = { accused, counts, caught: accused === s.imposter };
  s.phase = 'over';
  s.over = true;
  s.endsAt = null;
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'callVote') {
    assert(s.phase === 'reminisce', 'Voting has already started.');
    s.phase = 'vote';
    s.calledBy = pid;
    s.endsAt = null;
  } else if (act.type === 'vote') {
    assert(s.phase === 'vote', 'Voting has not started yet.');
    assert(s.players.includes(act.target) && act.target !== pid, 'Pick another player.');
    s.votes[pid] = act.target;
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'reminisce' && ctx.now >= s.endsAt) { s.phase = 'vote'; s.endsAt = null; }
  if (s.phase === 'vote' && s.players.filter((id) => ctx.present.has(id)).every((id) => id in s.votes)) resolve(s);
}

function tick(s, ctx) {
  const before = s.phase;
  check(s, ctx);
  return s.phase !== before;
}

function advance(s, ctx) {
  if (s.phase === 'reminisce') { s.phase = 'vote'; s.endsAt = null; } else if (s.phase === 'vote') resolve(s);
  check(s, ctx);
}

function view(s, pid) {
  const v = {
    phase: s.phase,
    title: s.title,
    setup: s.setup,
    details: pid === s.imposter ? s.imp : s.crew,
    players: s.players,
    starter: s.players[0],
    endsAt: s.endsAt,
    calledBy: s.calledBy,
    votedCount: Object.keys(s.votes).length,
    myVote: s.votes[pid],
    over: s.over,
  };
  if (s.over) Object.assign(v, { imposter: s.imposter, crew: s.crew, imp: s.imp, changed: s.changed, result: s.result, votes: s.votes });
  return v;
}

module.exports = {
  id: 'rememberwhen',
  name: 'Remember When?',
  emoji: '📸',
  description: 'Everyone shares the same made-up memory, starring people in the room, except one player who remembers two details differently and doesn\'t know it. Reminisce out loud, catch whose story doesn\'t add up, then vote.',
  minPlayers: 3,
  maxPlayers: 12,
  timer: { label: 'Reminiscing time', defaultMinutes: 4, options: [2, 3, 4, 5, 6, 8] },
  init, action, check, tick, advance, view,
};
