'use strict';
const { shuffle, tally, assert, pick, cleanText } = require('./util');
const { QUESTION_PAIRS } = require('./data');

// Everyone answers a secret question, except the imposter, whose question is slightly different.
// Answers are revealed together next to the real question; the imposter only finds out then,
// and has to talk their way out of it.
const ANSWER_MS = 60000;

function init(players, settings = {}) {
  const [crewQ, impQ] = pick(QUESTION_PAIRS);
  const ids = players.map((p) => p.id);
  const s = {
    players: shuffle(ids),
    imposter: pick(ids),
    crewQ, impQ,
    phase: 'answer',
    answers: {},
    endsAt: (settings.now ?? Date.now()) + ANSWER_MS,
    discussMs: (settings.minutes || 3) * 60 * 1000,
    calledBy: null,
    votes: {},
    result: null,
    over: false,
  };
  return s;
}

function startDiscussion(s, now) {
  for (const id of s.players) if (!s.answers[id]) s.answers[id] = '(no answer)';
  s.phase = 'discuss';
  s.endsAt = now + s.discussMs;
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
  if (act.type === 'submit') {
    assert(s.phase === 'answer', 'Answers are locked in.');
    const text = cleanText(act.text, 60);
    assert(text, 'Type an answer first.');
    s.answers[pid] = text;
  } else if (act.type === 'callVote') {
    assert(s.phase === 'discuss', 'You can call a vote once the answers are out.');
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
  const present = s.players.filter((id) => ctx.present.has(id));
  if (s.phase === 'answer' && (present.every((id) => s.answers[id]) || ctx.now >= s.endsAt)) startDiscussion(s, ctx.now);
  if (s.phase === 'discuss' && ctx.now >= s.endsAt) { s.phase = 'vote'; s.endsAt = null; }
  if (s.phase === 'vote' && present.every((id) => id in s.votes)) resolve(s);
}

function tick(s, ctx) {
  const before = s.phase;
  check(s, ctx);
  return s.phase !== before;
}

function advance(s, ctx) {
  if (s.phase === 'answer') startDiscussion(s, ctx.now);
  else if (s.phase === 'discuss') { s.phase = 'vote'; s.endsAt = null; }
  else if (s.phase === 'vote') resolve(s);
  check(s, ctx);
}

function view(s, pid) {
  const mine = pid === s.imposter ? s.impQ : s.crewQ;
  const v = {
    phase: s.phase,
    question: mine,
    players: s.players,
    endsAt: s.endsAt,
    myAnswer: s.answers[pid] || null,
    answeredIds: Object.keys(s.answers),
    calledBy: s.calledBy,
    votedCount: Object.keys(s.votes).length,
    myVote: s.votes[pid],
    over: s.over,
  };
  if (s.phase !== 'answer') {
    v.answers = s.answers;
    v.realQuestion = s.crewQ; // shown to everyone once answers are out
    v.myQuestionDiffered = pid === s.imposter; // the imposter learns it here, everyone else can't tell
  }
  if (s.over) Object.assign(v, { imposter: s.imposter, impQ: s.impQ, result: s.result, votes: s.votes });
  return v;
}

module.exports = {
  id: 'questionswap',
  name: 'Question Swap',
  emoji: '🔀',
  description: 'Everyone answers the same secret question, except the imposter, whose question is slightly different. All answers are revealed at once next to the real question. Explain yourselves, argue, then vote.',
  minPlayers: 3,
  maxPlayers: 14,
  timer: { label: 'Discussion time', defaultMinutes: 3, options: [1, 2, 3, 4, 5, 6, 8] },
  init, action, check, tick, advance, view,
};
