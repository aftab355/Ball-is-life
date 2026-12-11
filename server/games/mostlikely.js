'use strict';
const { shuffle, tally, assert } = require('./util');
const { MOST_LIKELY_PROMPTS } = require('./data');

const ROUNDS = 8;

function init(players) {
  const scores = {};
  players.forEach((p) => { scores[p.id] = 0; });
  return {
    phase: 'vote',
    players: players.map((p) => p.id),
    prompts: shuffle(MOST_LIKELY_PROMPTS).slice(0, ROUNDS),
    round: 0,
    votes: {},
    reveal: null,
    scores,
    over: false,
  };
}

function resolve(s) {
  const { counts, top } = tally(s.votes);
  const gained = [];
  for (const [voter, target] of Object.entries(s.votes)) {
    if (top.includes(target)) { s.scores[voter] = (s.scores[voter] || 0) + 1; gained.push(voter); }
  }
  s.reveal = { counts, top, votes: s.votes, gained };
  s.phase = 'reveal';
}

function nextRound(s) {
  s.round += 1;
  s.votes = {};
  s.reveal = null;
  if (s.round >= s.prompts.length) { s.phase = 'over'; s.over = true; } else s.phase = 'vote';
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'vote') {
    assert(s.phase === 'vote', 'Voting is closed.');
    assert(s.players.includes(act.target), 'Pick a player.');
    s.votes[pid] = act.target;
  } else if (act.type === 'next') {
    assert(s.phase === 'reveal', 'Wait for everyone to vote.');
    assert(pid === ctx.hostId, 'Only the host can continue.');
    nextRound(s);
  } else assert(false, 'Unknown action.');
  check(s, ctx);
}

function check(s, ctx) {
  if (s.phase !== 'vote') return;
  const voters = s.players.filter((id) => ctx.present.has(id));
  if (voters.length && voters.every((id) => id in s.votes)) resolve(s);
}

function advance(s) {
  if (s.phase === 'vote') resolve(s);
  else if (s.phase === 'reveal') nextRound(s);
}

function view(s, pid) {
  return {
    phase: s.phase,
    round: s.round + 1,
    totalRounds: s.prompts.length,
    prompt: s.prompts[Math.min(s.round, s.prompts.length - 1)],
    votedCount: Object.keys(s.votes).length,
    myVote: s.votes[pid],
    reveal: s.reveal,
    scores: s.scores,
    over: s.over,
  };
}

module.exports = {
  id: 'mostlikely',
  name: 'Most Likely To',
  emoji: '👉',
  description: '“Who is most likely to…?” Everyone votes on a player. Score a point when you vote with the majority.',
  minPlayers: 3,
  maxPlayers: 20,
  init, action, check, advance, view,
};
