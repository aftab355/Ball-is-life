'use strict';
const { shuffle, tally, assert, pick, cleanText } = require('./util');
const { WORD_PAIRS } = require('./data');

const CLUE_ROUNDS = 2;

function init(players) {
  const [category, a, b] = pick(WORD_PAIRS);
  const [crewWord, imposterWord] = Math.random() < 0.5 ? [a, b] : [b, a];
  return {
    phase: 'clues',
    category, crewWord, imposterWord,
    imposter: pick(players).id,
    order: shuffle(players.map((p) => p.id)),
    round: 1,
    turn: 0,
    clues: [],
    votes: {},
    result: null,
    over: false,
  };
}

function currentPlayer(s) { return s.order[s.turn]; }

function nextTurn(s, ctx) {
  // Skip players who are not connected so the game never stalls.
  for (;;) {
    s.turn += 1;
    if (s.turn >= s.order.length) {
      s.turn = 0;
      s.round += 1;
      if (s.round > CLUE_ROUNDS) { s.phase = 'vote'; return; }
    }
    if (ctx.present.has(currentPlayer(s))) return;
  }
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (s.phase === 'clues') {
    assert(act.type === 'clue', 'Submit a clue.');
    assert(currentPlayer(s) === pid, "It's not your turn.");
    const text = cleanText(act.text, 40);
    assert(text.length > 0, 'Your clue cannot be empty.');
    const myWord = pid === s.imposter ? s.imposterWord : s.crewWord;
    assert(!text.toLowerCase().includes(myWord.toLowerCase()), "You can't say your word!");
    s.clues.push({ pid, round: s.round, text });
    nextTurn(s, ctx);
  } else if (s.phase === 'vote') {
    assert(act.type === 'vote', 'Vote for who you think is the imposter.');
    assert(s.order.includes(act.target), 'Pick a player.');
    assert(act.target !== pid, "You can't vote for yourself.");
    s.votes[pid] = act.target;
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
  if (s.phase === 'clues' && !ctx.present.has(currentPlayer(s))) nextTurn(s, ctx);
  if (s.phase === 'vote') {
    const voters = s.order.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.votes)) resolve(s);
  }
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'clues') nextTurn(s, ctx);
  else if (s.phase === 'vote') resolve(s);
}

function view(s, pid) {
  const v = {
    phase: s.phase,
    category: s.category,
    word: pid === s.imposter ? s.imposterWord : s.crewWord,
    order: s.order,
    round: s.round,
    totalRounds: CLUE_ROUNDS,
    current: s.phase === 'clues' ? currentPlayer(s) : null,
    clues: s.clues,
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
  description: 'Everyone gets the same secret word except one player, who gets a similar one and does not know they are the imposter. Give clues, then vote.',
  minPlayers: 3,
  maxPlayers: 12,
  init, action, check, advance, view,
};
