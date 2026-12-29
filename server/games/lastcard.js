'use strict';
// Last Card: a colour-and-number shedding game with two rule sets.
//   normal  - 108 cards, draw one if you can't play, no stacking.
//   nomercy - 168 cards, draw until you can play, stacking, 7 swaps, 0 passes, 25 cards knocks you out.
const { shuffle, pick, assert } = require('./util');

const COLORS = ['r', 'y', 'g', 'b'];
const COLOR_NAMES = { r: 'red', y: 'yellow', g: 'green', b: 'blue' };
const HAND = 7;
const MERCY = 25;
const AWAY_MS = 12 * 1000; // a disconnected player's turn is played for them after this
// How many cards each draw card adds (also its rank when stacking).
const DRAWS = { d2: 2, d4: 4, wd4: 4, wrd4: 4, wd6: 6, wd10: 10 };
const WILDS = ['wild', 'wd4', 'wrd4', 'wd6', 'wd10', 'roul'];
const LABELS = {
  skip: 'Skip', rev: 'Reverse', d2: '+2', d4: '+4', all: 'Discard All', skipall: 'Skip Everyone',
  wild: 'Wild', wd4: 'Wild +4', wrd4: 'Wild Reverse +4', wd6: 'Wild +6', wd10: 'Wild +10', roul: 'Colour Roulette',
};
// Copies per colour, then copies of each wild.
const DECKS = {
  normal: { color: { skip: 2, rev: 2, d2: 2 }, zeros: 1, wild: { wild: 4, wd4: 4 } }, // 108
  nomercy: { color: { skip: 3, rev: 3, all: 3, skipall: 2, d2: 3, d4: 2 }, zeros: 2, wild: { wrd4: 8, wd6: 4, wd10: 4, roul: 8 } }, // 168
};

const isWild = (card) => WILDS.includes(card.k);
const label = (card) => (isWild(card) ? LABELS[card.k] : `${COLOR_NAMES[card.c]} ${LABELS[card.k] || card.k}`);

function buildDeck(mode) {
  const spec = DECKS[mode];
  const cards = [];
  const add = (c, k, n) => { for (let i = 0; i < n; i++) cards.push({ id: cards.length + 1, c, k }); };
  for (const c of COLORS) {
    add(c, '0', spec.zeros);
    for (let n = 1; n <= 9; n++) add(c, String(n), 2);
    for (const [k, n] of Object.entries(spec.color)) add(c, k, n);
  }
  for (const [k, n] of Object.entries(spec.wild)) add(null, k, n);
  return cards;
}

function init(players, { now, options = {} }) {
  const mode = options.mode === 'nomercy' ? 'nomercy' : 'normal';
  const draw = shuffle(buildDeck(mode));
  const seats = shuffle(players.map((p) => p.id));
  const hands = {};
  for (const id of seats) hands[id] = draw.splice(0, HAND);
  const first = draw.splice(draw.findIndex((c) => /^\d$/.test(c.k)), 1)[0]; // always start on a number
  const s = {
    phase: 'play', // play | swap (7 played) | roulette | over
    mode, seats, hands, draw,
    everyone: seats.slice(),
    out: {}, // id -> 'mercy' | 'left'
    discard: [first], // last one is on top
    setAside: [], // hands of players who are out, until the next reshuffle
    color: first.c,
    dir: 1,
    turn: seats[0],
    pending: null, // { n, min } a stack of draw cards aimed at the current player
    drawn: null, // id of the card just drawn, the only one that may be played now
    called: {}, // ids who said "Last card!"
    catchable: [], // ids who went down to one card without saying it
    log: [],
    move: 0, // goes up with every turn action, so a tap meant for an older table can be refused
    gid: now, // tells browsers a new game was dealt
    fx: [], // recent events for the animations: { n, t, ... }, public information only
    fxN: 0,
    turnMs: (Number(options.turnSecs) || 0) * 1000,
    endsAt: null,
    awaySince: null,
    winner: null,
    over: false,
  };
  startClock(s, now);
  return s;
}

function startClock(s, now) {
  s.endsAt = s.turnMs ? now + s.turnMs : null;
  s.awaySince = null;
}

function say(s, text) {
  s.log.push(text);
  if (s.log.length > 30) s.log.shift();
}

// Queue something for the browsers to animate.
function fx(s, t, data) {
  s.fx.push({ n: ++s.fxN, t, ...data });
  if (s.fx.length > 24) s.fx.shift();
}

const top = (s) => s.discard[s.discard.length - 1];

function nextSeat(s, from, steps = 1) {
  const n = s.seats.length;
  return s.seats[(((s.seats.indexOf(from) + s.dir * steps) % n) + n) % n];
}

function goTo(s, id, ctx) {
  s.turn = id;
  s.phase = 'play';
  s.drawn = null;
  startClock(s, ctx.now);
}

function takeCard(s) {
  if (!s.draw.length) {
    s.draw = shuffle([...s.discard.slice(0, -1), ...s.setAside]);
    s.discard = [top(s)];
    s.setAside = [];
  }
  return s.draw.pop() || null;
}

// Gives up to n cards. Returns how many were drawn; in No Mercy, reaching 25 knocks the player out.
function give(s, pid, n, ctx) {
  let got = 0;
  // Cards drawn one after another (draw until you can play) count as one event.
  const last = s.fx[s.fx.length - 1];
  if (!(last && last.t === 'draw' && last.p === pid)) fx(s, 'draw', { p: pid, c: 0 });
  const ev = s.fx[s.fx.length - 1];
  while (got < n) {
    const card = takeCard(s);
    if (!card) break;
    s.hands[pid].push(card);
    got += 1;
    ev.c += 1;
    if (checkMercy(s, pid, ctx)) break;
  }
  return got;
}

function checkMercy(s, pid, ctx) {
  if (s.mode !== 'nomercy' || s.hands[pid].length < MERCY) return false;
  say(s, `💀 ${ctx.name(pid)} hit ${MERCY} cards. No mercy: they're out!`);
  knockOut(s, pid, 'mercy');
  return true;
}

function knockOut(s, pid, why) {
  s.out[pid] = why;
  fx(s, 'out', { p: pid, why });
  s.setAside.push(...s.hands[pid]);
  s.hands[pid] = [];
  s.seats = s.seats.filter((id) => id !== pid);
  s.catchable = s.catchable.filter((id) => id !== pid);
  if (s.seats.length === 1) win(s, s.seats[0]);
}

function win(s, pid) {
  s.winner = pid;
  s.phase = 'over';
  s.over = true;
  fx(s, 'win', { p: pid });
  s.pending = null;
  s.catchable = [];
  s.endsAt = null;
}

// Why a card can't be played right now, or null if it can.
function blocked(s, pid, card) {
  if (s.drawn && card.id !== s.drawn) return 'You can only play the card you just drew.';
  if (s.pending) {
    return DRAWS[card.k] >= s.pending.min ? null : `Stack a +${s.pending.min} or higher, or take the cards.`;
  }
  if (card.k === 'wd4') {
    return s.hands[pid].some((c) => c.c === s.color) ? `You can't play Wild +4 while you hold a ${COLOR_NAMES[s.color]} card.` : null;
  }
  if (isWild(card) || card.c === s.color || card.k === top(s).k) return null;
  return "That card doesn't match the colour, number or symbol.";
}

const playable = (s, pid) => s.hands[pid].filter((c) => !blocked(s, pid, c));

function playCard(s, pid, cardId, color, ctx) {
  const hand = s.hands[pid];
  const card = hand.find((c) => c.id === cardId);
  assert(card, "You don't have that card.");
  const why = blocked(s, pid, card);
  assert(!why, why);
  const needsColor = isWild(card) && card.k !== 'roul';
  assert(!needsColor || COLORS.includes(color), 'Pick a colour.');

  s.hands[pid] = hand.filter((c) => c.id !== cardId);
  let note = '';
  if (card.k === 'all') {
    const extra = s.hands[pid].filter((c) => c.c === card.c);
    s.hands[pid] = s.hands[pid].filter((c) => c.c !== card.c);
    s.discard.push(...extra); // these go under the Discard All card
    if (extra.length) note = ` and dumped ${extra.length} more ${COLOR_NAMES[card.c]}`;
  }
  s.discard.push(card);
  s.drawn = null;
  if (card.c) s.color = card.c;
  if (needsColor) { s.color = color; note = ` and chose ${COLOR_NAMES[color]}`; }
  say(s, `${ctx.name(pid)} played ${label(card)}${note}.`);
  fx(s, 'play', { p: pid, k: card.k, color: s.color, sum: DRAWS[card.k] ? (s.pending ? s.pending.n : 0) + DRAWS[card.k] : 0 });

  if (!s.hands[pid].length) { win(s, pid); return; }

  const two = s.seats.length === 2;
  if (card.k === 'rev' || card.k === 'wrd4') s.dir *= -1;
  let target = nextSeat(s, pid);

  if (card.k === 'skip' || (card.k === 'rev' && two)) {
    say(s, `${ctx.name(target)} was skipped.`);
    fx(s, 'skip', { p: target });
    goTo(s, nextSeat(s, pid, 2), ctx);
  } else if (card.k === 'skipall') {
    goTo(s, pid, ctx);
  } else if (DRAWS[card.k]) {
    // With two players, a Wild Reverse +4 comes straight back at whoever played it.
    if (card.k === 'wrd4' && two) target = pid;
    if (s.mode === 'nomercy') {
      s.pending = { n: (s.pending ? s.pending.n : 0) + DRAWS[card.k], min: DRAWS[card.k] };
      goTo(s, target, ctx);
    } else {
      const got = give(s, target, DRAWS[card.k], ctx);
      say(s, `${ctx.name(target)} drew ${got} and was skipped.`);
      goTo(s, nextSeat(s, target), ctx);
    }
  } else if (card.k === 'roul') {
    goTo(s, target, ctx);
    s.phase = 'roulette';
  } else if (s.mode === 'nomercy' && card.k === '7') {
    if (two) swapHands(s, pid, target, ctx);
    else { s.phase = 'swap'; startClock(s, ctx.now); }
  } else if (s.mode === 'nomercy' && card.k === '0') {
    const old = s.hands;
    s.hands = { ...old };
    for (const id of s.seats) s.hands[nextSeat(s, id)] = old[id];
    say(s, '🔄 Everyone passed their hand along.');
    fx(s, 'pass', { dir: s.dir });
    goTo(s, target, ctx);
  } else goTo(s, target, ctx);
}

function swapHands(s, a, b, ctx) {
  [s.hands[a], s.hands[b]] = [s.hands[b], s.hands[a]];
  fx(s, 'swap', { a, b });
  say(s, `🔁 ${ctx.name(a)} swapped hands with ${ctx.name(b)}.`);
  goTo(s, nextSeat(s, a), ctx);
}

function drawCards(s, pid, ctx) {
  const after = nextSeat(s, pid); // worked out first, in case this knocks the player out
  if (s.pending) {
    const { n } = s.pending;
    s.pending = null;
    say(s, `${ctx.name(pid)} took the +${n}.`);
    give(s, pid, n, ctx);
    if (!s.over) goTo(s, after, ctx);
    return;
  }
  assert(!s.drawn, 'You already drew.');
  if (s.mode === 'normal') {
    const got = give(s, pid, 1, ctx);
    const card = got && s.hands[pid][s.hands[pid].length - 1];
    say(s, got ? `${ctx.name(pid)} drew a card.` : 'The draw pile is empty.');
    if (card && !blocked(s, pid, card)) s.drawn = card.id; // may play it or keep it
    else goTo(s, after, ctx);
    return;
  }
  assert(!playable(s, pid).length, 'You have a card you can play.');
  let count = 0;
  let found = null;
  while (!found && !s.over && !s.out[pid] && give(s, pid, 1, ctx)) {
    count += 1;
    const card = s.hands[pid][s.hands[pid].length - 1];
    if (card && !blocked(s, pid, card)) found = card;
  }
  // The elimination message may already be in the log, so this only covers survivors.
  if (!s.out[pid]) say(s, `${ctx.name(pid)} drew ${count} card${count === 1 ? '' : 's'}.`);
  if (s.over) return;
  if (found) s.drawn = found.id; // must be played
  else goTo(s, after, ctx);
}

function roulette(s, pid, color, ctx) {
  assert(COLORS.includes(color), 'Pick a colour.');
  const after = nextSeat(s, pid);
  let count = 0;
  let hit = false;
  s.color = color;
  fx(s, 'roulette', { p: pid, color });
  while (!hit && !s.over && !s.out[pid] && give(s, pid, 1, ctx)) {
    count += 1;
    const card = s.hands[pid][s.hands[pid].length - 1];
    hit = !!card && card.c === color;
  }
  say(s, `🎡 ${ctx.name(pid)} called ${COLOR_NAMES[color]} and flipped ${count} card${count === 1 ? '' : 's'}.`);
  if (!s.over) goTo(s, after, ctx);
}

// Anything only the current player can do. Tracks who is newly down to one card.
function takeTurn(s, pid, act, ctx) {
  assert(!s.out[pid], "You're out of this game.");
  assert(s.turn === pid, "It's not your turn.");
  // The player was looking at an older table (say a +4 landed as they reached for the deck): don't guess.
  assert(act.move === undefined || act.move === (s.move || 0), 'The table just changed. Have another look.');
  const single = (id) => (s.hands[id].length === 1 ? s.hands[id][0].id : null);
  const before = Object.fromEntries(s.seats.map((id) => [id, single(id)]));
  if (s.phase === 'swap') {
    assert(act.type === 'swap', 'Choose who to swap hands with.');
    assert(s.seats.includes(act.target) && act.target !== pid, 'Pick another player.');
    swapHands(s, pid, act.target, ctx);
  } else if (s.phase === 'roulette') {
    assert(act.type === 'color', 'Choose a colour first.');
    roulette(s, pid, act.color, ctx);
  } else if (act.type === 'play') playCard(s, pid, act.card, act.color, ctx);
  else if (act.type === 'draw') drawCards(s, pid, ctx);
  else if (act.type === 'pass') {
    assert(s.mode === 'normal' && s.drawn, 'You need to draw first.');
    goTo(s, nextSeat(s, pid), ctx);
  } else assert(false, 'Unknown action.');

  s.move = (s.move || 0) + 1;
  if (s.over) return;
  for (const id of s.seats) if (s.hands[id].length !== 1) delete s.called[id];
  s.catchable = s.seats.filter((id) => single(id) && single(id) !== before[id] && !s.called[id]);
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'call') {
    assert(canCall(s, pid), 'You can only call it with one card left, or two on your turn.');
    s.called[pid] = true;
    s.catchable = s.catchable.filter((id) => id !== pid);
    fx(s, 'call', { p: pid });
    say(s, `📣 ${ctx.name(pid)}: “Last card!”`);
  } else if (act.type === 'catch') {
    assert(s.seats.includes(pid), "You're out of this game.");
    assert(act.target !== pid && s.catchable.includes(act.target), 'Too late!');
    s.catchable = s.catchable.filter((id) => id !== act.target);
    fx(s, 'caught', { p: act.target });
    say(s, `🫵 ${ctx.name(pid)} caught ${ctx.name(act.target)} not saying “Last card!” (+2 cards)`);
    give(s, act.target, 2, ctx);
  } else takeTurn(s, pid, act, ctx);
}

function canCall(s, pid) {
  if (s.over || s.out[pid] || s.called[pid] || !s.hands[pid]) return false;
  const n = s.hands[pid].length;
  return n === 1 || (n === 2 && s.turn === pid);
}

// Finish the current player's turn for them (time ran out, they're offline, or the host skipped ahead).
function autoTurn(s, ctx) {
  const pid = s.turn;
  const favourite = () => {
    const count = (c) => s.hands[pid].filter((x) => x.c === c).length;
    return COLORS.slice().sort((a, b) => count(b) - count(a))[0];
  };
  const play = (card) => takeTurn(s, pid, { type: 'play', card: card.id, color: favourite() }, ctx);
  say(s, `⏰ ${ctx.name(pid)}'s turn was played for them.`);
  if (s.phase === 'play') {
    if (!s.drawn) {
      const ok = s.mode === 'nomercy' && !s.pending ? playable(s, pid) : [];
      if (ok.length) play(ok[0]);
      else takeTurn(s, pid, { type: 'draw' }, ctx);
    }
    if (!s.over && s.turn === pid && s.drawn) {
      if (s.mode === 'normal') takeTurn(s, pid, { type: 'pass' }, ctx);
      else play(s.hands[pid].find((c) => c.id === s.drawn));
    }
  }
  if (s.over || s.turn !== pid) return;
  if (s.phase === 'swap') takeTurn(s, pid, { type: 'swap', target: pick(s.seats.filter((id) => id !== pid)) }, ctx);
  else if (s.phase === 'roulette') takeTurn(s, pid, { type: 'color', color: favourite() }, ctx);
}

function check() { /* turns only move on actions and the clock */ }

function advance(s, ctx) { if (!s.over) autoTurn(s, ctx); }

function tick(s, ctx) {
  if (s.over) return false;
  if (ctx.present.has(s.turn)) s.awaySince = null;
  else if (!s.awaySince) s.awaySince = ctx.now;
  // If everyone has dropped, hold the game until someone is back.
  if (!s.seats.some((id) => ctx.present.has(id))) { startClock(s, ctx.now); return false; }
  const timeUp = s.endsAt && ctx.now >= s.endsAt;
  const away = s.awaySince && ctx.now - s.awaySince >= AWAY_MS;
  if (!timeUp && !away) return false;
  autoTurn(s, ctx);
  return true;
}

function playerLeft(s, pid, ctx) {
  if (s.over || !s.seats.includes(pid)) return;
  s.move = (s.move || 0) + 1;
  const wasTurn = s.turn === pid;
  const after = nextSeat(s, pid);
  say(s, `🚪 ${ctx.name(pid)} left the game.`);
  if (wasTurn) {
    if (s.phase === 'roulette') s.color = pick(COLORS);
    s.pending = null;
  }
  knockOut(s, pid, 'left');
  if (!s.over && wasTurn) goTo(s, after, ctx);
}

const ORDER = [...'0123456789', ...Object.keys(LABELS)];
function sorted(hand) {
  const rank = (c) => (c.c ? COLORS.indexOf(c.c) : 9) * 100 + ORDER.indexOf(c.k);
  return hand.slice().sort((a, b) => rank(a) - rank(b) || a.id - b.id);
}

function view(s, pid) {
  const mine = s.hands[pid] || [];
  const myTurn = !s.over && s.turn === pid;
  const canPlay = myTurn && s.phase === 'play' ? playable(s, pid).map((c) => c.id) : [];
  return {
    phase: s.phase,
    mode: s.mode,
    hand: sorted(mine),
    playable: canPlay,
    drawn: myTurn ? s.drawn : null,
    top: top(s),
    under: s.discard.slice(-4, -1),
    gid: s.gid,
    fx: s.fx,
    color: s.phase === 'roulette' ? null : s.color,
    dir: s.dir,
    turn: s.turn,
    myTurn,
    move: s.move || 0,
    pending: s.pending,
    canDraw: myTurn && s.phase === 'play' && !s.drawn && (s.mode === 'normal' || !!s.pending || !canPlay.length),
    canPass: myTurn && s.mode === 'normal' && !!s.drawn,
    canCall: canCall(s, pid),
    seats: s.everyone.map((id) => ({
      id, count: s.hands[id].length, out: s.out[id] || null, called: !!s.called[id], catchable: s.catchable.includes(id),
    })),
    amOut: !!s.out[pid],
    pile: s.draw.length,
    mercy: s.mode === 'nomercy' ? MERCY : null,
    log: s.log.slice(-8),
    endsAt: s.endsAt,
    winner: s.winner,
    over: s.over,
  };
}

module.exports = {
  id: 'lastcard',
  name: 'Last Card',
  emoji: '🃏',
  description: 'Match the colour, number or symbol and be first to empty your hand. Say “Last card!” before someone catches you. Play normal rules, or No Mercy: stack +2s up to +10s, swap hands on 7s, pass them on 0s, and you\'re knocked out at 25 cards.',
  minPlayers: 2,
  maxPlayers: 10,
  options: [
    { key: 'mode', label: '📜 Rules', choices: [{ value: 'normal', label: 'Normal' }, { value: 'nomercy', label: '💀 No Mercy (2–6 players)' }], default: 'normal' },
    { key: 'turnSecs', label: '⏱️ Time per turn', choices: [{ value: 20, label: '20 seconds' }, { value: 40, label: '40 seconds' }, { value: 90, label: '90 seconds' }, { value: 0, label: 'No limit' }], default: 40 },
  ],
  // The official No Mercy deck is for up to six.
  validate: (n, options) => (options.mode === 'nomercy' && n > 6 ? 'No Mercy is for 2 to 6 players. Switch to Normal rules for a bigger table.' : null),
  init, action, check, advance, view, tick, playerLeft,
  // exported for tests
  buildDeck,
};
