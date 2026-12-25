'use strict';
const { shuffle, tally, assert, pick, cleanText } = require('./util');
const { IMPOSTER_PACKS, packPairs } = require('./data');

// Players talk in person: the app hands out the words, runs the clock and takes the votes.
// Wrong votes don't end the game: the voted-out player leaves, their role is revealed,
// and the group discusses again until the crew catches every infiltrator or is outnumbered.
const BLANK_GUESS_MS = 45000;
const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// "Messi, Ronaldo" / "Messi vs Ronaldo" / "Messi / Ronaldo", one pair per line.
function parseCustom(text) {
  return String(text || '').split('\n')
    .map((l) => l.split(/\s*(?:,|\/|\bvs\.?\b|\|)\s*/i).map((w) => cleanText(w, 30)).filter(Boolean))
    .filter((ws) => ws.length >= 2 && norm(ws[0]) !== norm(ws[1]))
    .map((ws) => ['Custom', ws[0], ws[1]]);
}

const options = [
  { key: 'pack', label: 'Word pack', default: 'mixed',
    choices: [...Object.entries(IMPOSTER_PACKS).map(([value, p]) => ({ value, label: p.label })), { value: 'custom', label: 'Custom words (host runs the game)' }] },
  { key: 'imposters', label: 'Imposters', default: 1, choices: [{ value: 1, label: '1 imposter' }, { value: 2, label: '2 imposters' }] },
  { key: 'blank', label: 'Blank player', default: 'off',
    choices: [{ value: 'off', label: 'Off' }, { value: 'on', label: 'On: one player gets no word and knows it' }] },
  { key: 'custom', label: 'Your word pairs, one per line (e.g. Messi, Ronaldo)', type: 'text', secret: true, maxLength: 2000, showIf: { pack: 'custom' } },
];

function validate(n, opts) {
  const bad = Number(opts.imposters || 1) + (opts.blank === 'on' ? 1 : 0);
  if (n - bad <= bad) return `With ${bad} infiltrator${bad > 1 ? 's' : ''} you need at least ${bad * 2 + 1} players${opts.pack === 'custom' ? ' besides the game master' : ''}.`;
  if (opts.pack === 'custom' && !parseCustom(opts.custom).length) return 'Add at least one custom word pair, like "Messi, Ronaldo".';
  return null;
}

const gameMaster = (opts) => opts.pack === 'custom';

function init(players, settings = {}) {
  const opts = settings.options || {};
  const pairs = opts.pack === 'custom' ? parseCustom(opts.custom) : packPairs(opts.pack);
  const [category, a, b] = pick(pairs.length ? pairs : packPairs('mixed'));
  const [crewWord, imposterWord] = Math.random() < 0.5 ? [a, b] : [b, a];
  const ids = shuffle(players.map((p) => p.id));
  const roles = {};
  const nImp = Number(opts.imposters || 1);
  ids.forEach((id, i) => { roles[id] = i < nImp ? 'imposter' : i === nImp && opts.blank === 'on' ? 'blank' : 'crew'; });
  const s = {
    gm: settings.gm || null,
    players: shuffle(ids), // asking order
    roles,
    category, crewWord, imposterWord,
    alive: ids.slice(),
    round: 1,
    discussMs: (settings.minutes || 3) * 60 * 1000,
    eliminated: [], // { pid, role, round, votes }
    lastOut: null,
    blankGuess: null,
    winner: null,
    over: false,
  };
  startDiscussion(s, settings.now ?? Date.now());
  return s;
}

const isBad = (s, id) => s.roles[id] !== 'crew';

function startDiscussion(s, now) {
  s.phase = 'discuss';
  s.endsAt = now + s.discussMs;
  s.calledBy = null;
  s.votes = {};
}

function startVote(s, by) {
  s.phase = 'vote';
  s.calledBy = by || null;
  s.endsAt = null;
}

function winCheck(s) {
  const bad = s.alive.filter((id) => isBad(s, id)).length;
  const good = s.alive.length - bad;
  if (bad === 0) s.winner = 'crew';
  else if (bad >= good) s.winner = 'imposters';
  if (s.winner) { s.phase = 'over'; s.over = true; s.endsAt = null; }
  return !!s.winner;
}

function resolveVote(s, ctx) {
  const { top, counts } = tally(s.votes);
  const out = top.length === 1 ? top[0] : null;
  s.lastOut = { pid: out, role: out ? s.roles[out] : null, counts, round: s.round };
  if (!out) { s.phase = 'result'; return; }
  s.alive = s.alive.filter((id) => id !== out);
  s.eliminated.push({ pid: out, role: s.roles[out], round: s.round, votes: counts[out] });
  if (s.roles[out] === 'blank') {
    // Caught with no word: one guess at the crew's word to steal the win.
    s.phase = 'blankGuess';
    s.endsAt = ctx.now + BLANK_GUESS_MS;
    return;
  }
  if (!winCheck(s)) s.phase = 'result';
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  const isGM = pid === s.gm;
  if (act.type === 'next') {
    assert(s.phase === 'result', 'Nothing to continue yet.');
    assert(pid === ctx.hostId, 'Only the host can start the next round.');
    s.round += 1;
    startDiscussion(s, ctx.now);
  } else if (act.type === 'callVote') {
    assert(s.phase === 'discuss', 'Voting has already started.');
    assert(isGM || s.alive.includes(pid), "You're out, so you can't call a vote.");
    startVote(s, pid);
  } else if (act.type === 'vote') {
    assert(s.phase === 'vote', 'Voting has not started yet.');
    assert(s.alive.includes(pid), "You're out of the game, so you can't vote.");
    assert(s.alive.includes(act.target) && act.target !== pid, 'Pick another player who is still in.');
    s.votes[pid] = act.target;
  } else if (act.type === 'blankGuess') {
    assert(s.phase === 'blankGuess' && s.roles[pid] === 'blank', 'Only the caught blank player can guess now.');
    const text = cleanText(act.text, 30);
    assert(text, 'Type your guess.');
    const correct = norm(text) === norm(s.crewWord);
    s.blankGuess = { text, correct };
    if (correct) { s.winner = 'blank'; s.phase = 'over'; s.over = true; s.endsAt = null; } else if (!winCheck(s)) s.phase = 'result';
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function check(s, ctx) {
  if (s.over) return;
  if (s.phase === 'discuss' && ctx.now >= s.endsAt) startVote(s, null);
  if (s.phase === 'vote') {
    const voters = s.alive.filter((id) => ctx.present.has(id));
    if (voters.every((id) => id in s.votes)) resolveVote(s, ctx);
  }
  if (s.phase === 'blankGuess') {
    const blank = s.players.find((id) => s.roles[id] === 'blank');
    if (ctx.now >= s.endsAt || !ctx.present.has(blank)) {
      s.blankGuess = { text: null, correct: false };
      if (!winCheck(s)) s.phase = 'result';
    }
  }
}

function tick(s, ctx) {
  const before = s.phase + s.round;
  check(s, ctx);
  return s.phase + s.round !== before;
}

function advance(s, ctx) {
  if (s.over) return;
  if (s.phase === 'discuss') startVote(s, null);
  else if (s.phase === 'vote') resolveVote(s, ctx);
  else if (s.phase === 'blankGuess') { s.endsAt = ctx.now; }
  else if (s.phase === 'result') { s.round += 1; startDiscussion(s, ctx.now); }
  check(s, ctx);
}

function view(s, pid) {
  const isGM = pid === s.gm;
  const role = s.roles[pid];
  // Asking order rotates each round so a different player starts.
  const aliveOrder = s.players.filter((id) => s.alive.includes(id));
  const shift = aliveOrder.length ? (s.round - 1) % aliveOrder.length : 0;
  const v = {
    phase: s.phase,
    round: s.round,
    category: s.category,
    isGM,
    gm: s.gm,
    isBlank: role === 'blank',
    word: isGM || !role || role === 'blank' ? null : role === 'imposter' ? s.imposterWord : s.crewWord,
    alive: s.alive,
    inGame: !!role,
    amAlive: s.alive.includes(pid),
    order: aliveOrder.slice(shift).concat(aliveOrder.slice(0, shift)),
    eliminated: s.eliminated,
    lastOut: s.lastOut,
    endsAt: s.endsAt,
    calledBy: s.calledBy,
    votedCount: Object.keys(s.votes || {}).length,
    myVote: (s.votes || {})[pid],
    blankGuess: s.blankGuess,
    infiltrators: s.players.filter((id) => isBad(s, id)).length,
    imposterCount: s.players.filter((id) => s.roles[id] === 'imposter').length,
    hasBlank: s.players.some((id) => s.roles[id] === 'blank'),
    over: s.over,
  };
  if (s.over || isGM) Object.assign(v, { roles: s.roles, crewWord: s.crewWord, imposterWord: s.imposterWord });
  if (s.over) v.winner = s.winner;
  return v;
}

module.exports = {
  id: 'imposter',
  name: 'Imposter',
  emoji: '🎭',
  description: 'Everyone gets the same secret word except the imposter, who gets a similar one and does not know it. Ask each other questions out loud, then vote. Wrong guesses knock out innocents, and the hunt continues.',
  minPlayers: 3,
  maxPlayers: 16,
  timer: { label: 'Discussion time', defaultMinutes: 3, options: [1, 2, 3, 4, 5, 6, 8, 10] },
  options, validate, gameMaster,
  init, action, check, tick, advance, view,
  parseCustom,
};
