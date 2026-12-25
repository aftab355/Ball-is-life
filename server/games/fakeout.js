'use strict';
const { shuffle, assert, cleanText } = require('./util');
const { OBSCURE_WORDS } = require('./data');

// Bluffing with a dictionary: everyone invents a fake meaning for a real, obscure word,
// then votes for the meaning they believe is real.
const ROUNDS = 5;
const WRITE_MS = 75000;
const VOTE_MS = 45000;

const norm = (t) => String(t).toLowerCase().replace(/[^a-z0-9 ]/g, '').replace(/\s+/g, ' ').trim();
// Present every option the same way so capitalisation or a full stop can't give the real one away.
const tidy = (t) => { const x = String(t).trim().replace(/[.!\s]+$/, ''); return x.charAt(0).toUpperCase() + x.slice(1); };

function init(players, settings = {}) {
  const scores = {};
  players.forEach((p) => { scores[p.id] = 0; });
  const s = {
    players: players.map((p) => p.id),
    words: shuffle(OBSCURE_WORDS).slice(0, ROUNDS),
    round: 0,
    scores,
    over: false,
  };
  startRound(s, settings.now || Date.now());
  return s;
}

function startRound(s, now) {
  s.phase = 'write';
  s.fakes = {};
  s.options = null;
  s.votes = {};
  s.reveal = null;
  s.endsAt = now + WRITE_MS;
}

function startVote(s, now) {
  const [, real] = s.words[s.round];
  const groups = new Map();
  for (const [pid, text] of Object.entries(s.fakes)) {
    const key = norm(text);
    if (!groups.has(key)) groups.set(key, { text: tidy(text), authors: [], real: false });
    groups.get(key).authors.push(pid);
  }
  s.options = shuffle([...groups.values(), { text: tidy(real), authors: [], real: true }]);
  s.votes = {};
  s.phase = 'vote';
  s.endsAt = now + VOTE_MS;
}

function resolve(s) {
  const gained = {};
  const add = (id, n) => { s.scores[id] = (s.scores[id] || 0) + n; gained[id] = (gained[id] || 0) + n; };
  for (const [voter, idx] of Object.entries(s.votes)) {
    const opt = s.options[idx];
    if (opt.real) add(voter, 2);
    else opt.authors.forEach((a) => add(a, 1));
  }
  s.reveal = {
    options: s.options.map((o, i) => ({ ...o, voters: Object.keys(s.votes).filter((v) => s.votes[v] === i) })),
    gained,
  };
  s.phase = 'reveal';
  s.endsAt = null;
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'fake') {
    assert(s.phase === 'write', 'Writing time is over.');
    const text = cleanText(act.text, 120);
    assert(text.length >= 3, 'Write a fake meaning first.');
    assert(norm(text) !== norm(s.words[s.round][1]), "That's the real meaning! Write a convincing fake instead.");
    s.fakes[pid] = text;
  } else if (act.type === 'vote') {
    assert(s.phase === 'vote', 'Voting is not open.');
    const idx = Number(act.index);
    const opt = s.options[idx];
    assert(opt, 'Pick one of the meanings.');
    assert(!opt.authors.includes(pid), "You can't vote for your own fake!");
    s.votes[pid] = idx;
  } else if (act.type === 'next') {
    assert(s.phase === 'reveal', 'Wait for the reveal.');
    assert(pid === ctx.hostId, 'Only the host can continue.');
    nextRound(s, ctx.now);
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function nextRound(s, now) {
  s.round += 1;
  if (s.round >= s.words.length) { s.phase = 'over'; s.over = true; s.endsAt = null; } else startRound(s, now);
}

function check(s, ctx) {
  const present = s.players.filter((id) => ctx.present.has(id));
  if (s.phase === 'write' && (present.every((id) => s.fakes[id]) || ctx.now >= s.endsAt)) startVote(s, ctx.now);
  if (s.phase === 'vote') {
    const voters = present.filter((id) => s.options.some((o) => !o.authors.includes(id)));
    if (voters.every((id) => id in s.votes) || ctx.now >= s.endsAt) resolve(s);
  }
}

function tick(s, ctx) {
  const before = s.phase + s.round;
  check(s, ctx);
  return s.phase + s.round !== before;
}

function advance(s, ctx) {
  if (s.phase === 'write') startVote(s, ctx.now);
  else if (s.phase === 'vote') resolve(s);
  else if (s.phase === 'reveal') nextRound(s, ctx.now);
}

function view(s, pid) {
  const word = s.words[Math.min(s.round, s.words.length - 1)];
  const v = {
    phase: s.phase,
    round: s.round + 1,
    totalRounds: s.words.length,
    word: word[0],
    endsAt: s.endsAt,
    scores: s.scores,
    over: s.over,
  };
  if (s.phase === 'write') Object.assign(v, { myFake: s.fakes[pid] || null, submitted: Object.keys(s.fakes), players: s.players });
  if (s.phase === 'vote') {
    Object.assign(v, {
      options: s.options.map((o) => ({ text: o.text, mine: o.authors.includes(pid) })),
      myVote: s.votes[pid],
      votedCount: Object.keys(s.votes).length,
    });
  }
  if (s.phase === 'reveal') v.reveal = s.reveal;
  return v;
}

module.exports = {
  id: 'fakeout',
  name: 'Fake Out',
  emoji: '📖',
  description: 'A real but bizarre word appears. Everyone secretly writes a fake meaning, then tries to spot the real one. Score for finding the truth and for every friend your fake fools.',
  minPlayers: 3,
  maxPlayers: 12,
  init, action, check, tick, advance, view,
};
