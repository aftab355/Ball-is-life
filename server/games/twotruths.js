'use strict';
const { shuffle, assert, cleanText } = require('./util');

function init(players) {
  const scores = {};
  players.forEach((p) => { scores[p.id] = 0; });
  return {
    phase: 'write',
    players: players.map((p) => p.id),
    entries: {}, // pid -> { statements: [3], lie: index }
    queue: [],
    idx: 0,
    guesses: {},
    reveal: null,
    scores,
    over: false,
  };
}

const subject = (s) => s.queue[s.idx];

function startGuessing(s) {
  s.queue = shuffle(Object.keys(s.entries));
  s.idx = 0;
  s.guesses = {};
  if (!s.queue.length) { s.phase = 'over'; s.over = true; return; }
  s.phase = 'guess';
}

function resolve(s) {
  const author = subject(s);
  const { lie } = s.entries[author];
  const correct = [];
  let fooled = 0;
  for (const [guesser, idx] of Object.entries(s.guesses)) {
    if (idx === lie) { s.scores[guesser] += 1; correct.push(guesser); } else fooled += 1;
  }
  s.scores[author] += fooled;
  s.reveal = { author, lie, correct, fooled, guesses: s.guesses };
  s.phase = 'reveal';
}

function next(s) {
  s.idx += 1;
  s.guesses = {};
  s.reveal = null;
  if (s.idx >= s.queue.length) { s.phase = 'over'; s.over = true; } else s.phase = 'guess';
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'submit') {
    assert(s.phase === 'write', 'Writing time is over.');
    const statements = (Array.isArray(act.statements) ? act.statements : []).slice(0, 3).map((t) => cleanText(t, 140));
    assert(statements.length === 3 && statements.every(Boolean), 'Write all three statements.');
    const lie = Number(act.lie);
    assert([0, 1, 2].includes(lie), 'Mark which statement is the lie.');
    // Shuffle so the display order never gives away which one is the lie.
    const order = shuffle([0, 1, 2]);
    s.entries[pid] = { statements: order.map((i) => statements[i]), lie: order.indexOf(lie) };
  } else if (act.type === 'guess') {
    assert(s.phase === 'guess', 'Not guessing right now.');
    assert(pid !== subject(s), "You can't guess your own lie.");
    const idx = Number(act.index);
    assert([0, 1, 2].includes(idx), 'Pick a statement.');
    s.guesses[pid] = idx;
  } else if (act.type === 'next') {
    assert(s.phase === 'reveal', 'Wait for the reveal.');
    assert(pid === ctx.hostId, 'Only the host can continue.');
    next(s);
  } else assert(false, 'Unknown action.');
  check(s, ctx);
}

function check(s, ctx) {
  if (s.phase === 'write') {
    const writers = s.players.filter((id) => ctx.present.has(id));
    if (writers.length && writers.every((id) => s.entries[id])) startGuessing(s);
  }
  if (s.phase === 'guess') {
    const guessers = s.players.filter((id) => id !== subject(s) && ctx.present.has(id));
    if (guessers.every((id) => id in s.guesses)) resolve(s);
  }
}

function advance(s) {
  if (s.phase === 'write') startGuessing(s);
  else if (s.phase === 'guess') resolve(s);
  else if (s.phase === 'reveal') next(s);
}

function view(s, pid) {
  const author = s.phase === 'guess' || s.phase === 'reveal' ? subject(s) : null;
  return {
    phase: s.phase,
    submitted: Object.keys(s.entries),
    mySubmitted: !!s.entries[pid],
    author,
    statements: author ? s.entries[author].statements : null,
    progress: { current: s.idx + 1, total: s.queue.length },
    guessedCount: Object.keys(s.guesses).length,
    myGuess: s.guesses[pid],
    reveal: s.reveal,
    scores: s.scores,
    over: s.over,
  };
}

module.exports = {
  id: 'twotruths',
  name: 'Two Truths & a Lie',
  emoji: '🤥',
  description: 'Write two true facts and one lie about yourself. Spot everyone else’s lie, and fool them with yours.',
  minPlayers: 3,
  maxPlayers: 16,
  init, action, check, advance, view,
};
