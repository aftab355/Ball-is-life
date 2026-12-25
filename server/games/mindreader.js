'use strict';
const { shuffle, assert, cleanText } = require('./util');
const { SPECTRUMS } = require('./data');

// One player sees a secret point on a scale (e.g. Cold ↔ Hot) and gives a short clue.
// Everyone else drags a slider on their own phone to guess where it is.
const CLUE_MS = 60000;
const GUESS_MS = 45000;

// Points by distance from the target (0–100 scale).
const ZONES = [[4, 4], [10, 3], [17, 2]];
const pointsFor = (d) => { for (const [max, pts] of ZONES) if (d <= max) return pts; return 0; };

function init(players, settings = {}) {
  const order = shuffle(players.map((p) => p.id));
  const n = order.length;
  const rounds = Math.min(10, n <= 4 ? n * 2 : n);
  const scores = {};
  order.forEach((id) => { scores[id] = 0; });
  const s = {
    players: order,
    psychics: Array.from({ length: rounds }, (_, i) => order[i % n]),
    spectrums: shuffle(SPECTRUMS).slice(0, rounds),
    round: 0,
    scores,
    over: false,
  };
  startRound(s, settings.now ?? Date.now());
  return s;
}

function startRound(s, now) {
  s.phase = 'clue';
  s.target = 5 + Math.floor(Math.random() * 91);
  s.clue = null;
  s.guesses = {};
  s.reveal = null;
  s.endsAt = now + CLUE_MS;
}

const psychic = (s) => s.psychics[s.round];

function resolve(s, skipped) {
  const points = {};
  for (const [id, g] of Object.entries(s.guesses)) {
    points[id] = pointsFor(Math.abs(g - s.target));
    s.scores[id] += points[id];
  }
  const vals = Object.values(points);
  const psychicPoints = vals.length ? Math.round(vals.reduce((a, b) => a + b, 0) / vals.length) : 0;
  s.scores[psychic(s)] += psychicPoints;
  s.reveal = { target: s.target, guesses: s.guesses, points, psychicPoints, skipped: !!skipped };
  s.phase = 'reveal';
  s.endsAt = null;
}

function nextRound(s, now) {
  s.round += 1;
  if (s.round >= s.psychics.length) { s.phase = 'over'; s.over = true; s.endsAt = null; } else startRound(s, now);
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'clue') {
    assert(s.phase === 'clue', 'The clue has already been given.');
    assert(pid === psychic(s), "You're not the mind reader this round.");
    const text = cleanText(act.text, 40);
    assert(text.length > 0, 'Type a clue first.');
    s.clue = text;
    s.phase = 'guess';
    s.endsAt = ctx.now + GUESS_MS;
  } else if (act.type === 'guess') {
    assert(s.phase === 'guess', 'Guessing is not open.');
    assert(pid !== psychic(s), "You know the answer! Watch the others guess.");
    const value = Math.round(Number(act.value));
    assert(Number.isFinite(value) && value >= 0 && value <= 100, 'Pick a spot on the scale.');
    s.guesses[pid] = value;
  } else if (act.type === 'next') {
    assert(s.phase === 'reveal', 'Wait for the reveal.');
    assert(pid === ctx.hostId, 'Only the host can continue.');
    nextRound(s, ctx.now);
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function check(s, ctx) {
  if (s.phase === 'clue' && (!ctx.present.has(psychic(s)) || ctx.now >= s.endsAt)) resolve(s, true);
  if (s.phase === 'guess') {
    const guessers = s.players.filter((id) => id !== psychic(s) && ctx.present.has(id));
    if (guessers.every((id) => id in s.guesses) || ctx.now >= s.endsAt) resolve(s, false);
  }
}

function tick(s, ctx) {
  const before = s.phase + s.round;
  check(s, ctx);
  return s.phase + s.round !== before;
}

function advance(s, ctx) {
  if (s.phase === 'clue') resolve(s, true);
  else if (s.phase === 'guess') resolve(s, false);
  else if (s.phase === 'reveal') nextRound(s, ctx.now);
}

function view(s, pid) {
  const r = Math.min(s.round, s.psychics.length - 1);
  const isPsychic = pid === s.psychics[r];
  return {
    phase: s.phase,
    round: s.round + 1,
    totalRounds: s.psychics.length,
    psychic: s.psychics[r],
    isPsychic,
    spectrum: s.spectrums[r],
    target: isPsychic || s.phase === 'reveal' ? s.target : null,
    zones: ZONES,
    clue: s.clue,
    endsAt: s.endsAt,
    guessedCount: Object.keys(s.guesses).length,
    guessersTotal: s.players.length - 1,
    myGuess: s.guesses[pid],
    reveal: s.reveal,
    scores: s.scores,
    over: s.over,
  };
}

module.exports = {
  id: 'mindreader',
  name: 'Mind Reader',
  emoji: '🔮',
  description: 'One player secretly sees a spot on a scale like “Cold ↔ Hot” and gives a one-word clue. Everyone slides their guess on their own phone. Closest guesses score big.',
  minPlayers: 3,
  maxPlayers: 16,
  init, action, check, tick, advance, view,
};
