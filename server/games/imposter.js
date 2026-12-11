'use strict';
const { shuffle, tally, assert, pick } = require('./util');
const { WORD_PAIRS } = require('./data');

// Players talk in person: the app hands out the words, runs the clock and takes the vote.
function init(players, settings = {}) {
  const [category, a, b] = pick(WORD_PAIRS);
  const [crewWord, imposterWord] = Math.random() < 0.5 ? [a, b] : [b, a];
  const now = settings.now || Date.now();
  return {
    phase: 'discuss',
    category, crewWord, imposterWord,
    imposter: pick(players).id,
    order: shuffle(players.map((p) => p.id)), // suggested asking order; first player starts
    endsAt: now + (settings.minutes || 3) * 60 * 1000,
    calledBy: null,
    votes: {},
    result: null,
    over: false,
  };
}

function startVote(s, by) {
  s.phase = 'vote';
  s.calledBy = by || null;
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'callVote') {
    assert(s.phase === 'discuss', 'Voting has already started.');
    startVote(s, pid);
  } else if (act.type === 'vote') {
    assert(s.phase === 'vote', 'Voting has not started yet.');
    assert(s.order.includes(act.target), 'Pick a player.');
    assert(act.target !== pid, "You can't vote for yourself.");
    s.votes[pid] = act.target;
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function resolve(s) {
  const { top, counts } = tally(s.votes);
  const accused = top.length === 1 ? top[0] : null;
  s.result = { accused, counts, caught: accused === s.imposter };
  s.phase = 'over';
  s.over = true;
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'discuss' && ctx.now >= s.endsAt) startVote(s, null);
  if (s.phase === 'vote') {
    const voters = s.order.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.votes)) resolve(s);
  }
}

function tick(s, ctx) {
  const before = s.phase;
  check(s, ctx);
  return s.phase !== before;
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'discuss') startVote(s, null);
  else if (s.phase === 'vote') resolve(s);
  check(s, ctx);
}

function view(s, pid) {
  const v = {
    phase: s.phase,
    category: s.category,
    word: pid === s.imposter ? s.imposterWord : s.crewWord,
    order: s.order,
    endsAt: s.endsAt,
    calledBy: s.calledBy,
    votedCount: Object.keys(s.votes).length,
    myVote: s.votes[pid],
    over: s.over,
  };
  if (s.over) {
    Object.assign(v, { imposter: s.imposter, crewWord: s.crewWord, imposterWord: s.imposterWord, result: s.result, votes: s.votes });
  }
  return v;
}

module.exports = {
  id: 'imposter',
  name: 'Imposter',
  emoji: '🎭',
  description: 'Everyone gets the same secret word except one player, who gets a similar one and does not know they are the imposter. Ask each other questions out loud, then vote.',
  minPlayers: 3,
  maxPlayers: 12,
  timer: { label: 'Discussion time', defaultMinutes: 3, options: [1, 2, 3, 4, 5, 6, 8, 10] },
  init, action, check, tick, advance, view,
};
