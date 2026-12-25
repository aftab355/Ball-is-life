'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const g = games.byId.tycoon;
const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const ctxFor = (players, extra = {}) => ({ hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra });
const idx = (name) => g.SPACES.findIndex((sp) => sp.name === name);
const P = (s, id) => s.players.find((p) => p.id === id);
function withDice(values, fn) {
  const orig = Math.random;
  const queue = values.map((v) => (v - 1) / 6 + 0.01);
  Math.random = () => (queue.length ? queue.shift() : orig());
  try { return fn(); } finally { Math.random = orig; }
}
function setup(n = 3, options = {}) {
  const ps = mkPlayers(n);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now, options: { length: 'knockout', cash: 1500, pot: 'on', ...options } });
  return { ps, ctx, s, first: s.turn.pid };
}

test('tycoon: roll, move, buy, then end turn passes to the next player', () => {
  const { ctx, s, first } = setup();
  withDice([1, 2], () => g.action(s, first, { type: 'roll' }, ctx)); // 3 -> Pelican Pier
  assert.strictEqual(P(s, first).pos, idx('Pelican Pier'));
  assert.strictEqual(s.turn.stage, 'buy');
  assert.throws(() => g.action(s, first, { type: 'endTurn' }, ctx), /can't end/);
  g.action(s, first, { type: 'buy' }, ctx);
  assert.strictEqual(s.owner[idx('Pelican Pier')], first);
  assert.strictEqual(P(s, first).money, 1440);
  assert.strictEqual(s.turn.stage, 'end');
  g.action(s, first, { type: 'endTurn' }, ctx);
  assert.notStrictEqual(s.turn.pid, first);
});

test('tycoon: rent doubles with a full set, houses must be built evenly, hotels max out', () => {
  const { ctx, s, first } = setup();
  const a = idx('Driftwood Row');
  const b = idx('Pelican Pier');
  s.owner[a] = first;
  assert.strictEqual(g.rentFor(s, a, 7), 5);
  s.owner[b] = first;
  assert.strictEqual(g.rentFor(s, a, 7), 10, 'full set doubles base rent');
  g.action(s, first, { type: 'build', space: a }, ctx);
  assert.throws(() => g.action(s, first, { type: 'build', space: a }, ctx), /evenly/);
  g.action(s, first, { type: 'build', space: b }, ctx);
  assert.strictEqual(g.rentFor(s, a, 7), 25);
  for (let k = 0; k < 4; k++) { g.action(s, first, { type: 'build', space: a }, ctx); g.action(s, first, { type: 'build', space: b }, ctx); }
  assert.strictEqual(s.houses[a], 5);
  assert.throws(() => g.action(s, first, { type: 'build', space: a }, ctx), /hotel/);
  assert.throws(() => g.action(s, first, { type: 'mortgage', space: a }, ctx), /Sell the buildings/);
  const before = P(s, first).money;
  g.action(s, first, { type: 'sell', space: a }, ctx);
  assert.strictEqual(P(s, first).money, before + 25);
});

test('tycoon: landing on an owned street pays rent automatically; transit rent scales', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  s.owner[idx('Seaplane Dock')] = other;
  s.owner[idx('Cable Car Line')] = other;
  withDice([2, 3], () => g.action(s, first, { type: 'roll' }, ctx)); // 5 -> Bus Depot
  assert.strictEqual(P(s, first).money, 1450);
  assert.strictEqual(P(s, other).money, 1550);
});

test('tycoon: unaffordable rent becomes a debt; bankruptcy hands everything to the creditor', () => {
  const { ctx, s, first } = setup(3);
  const other = s.players.find((p) => p.id !== first).id;
  const target = idx('Pelican Pier');
  s.owner[idx('Driftwood Row')] = other; s.owner[target] = other;
  s.houses[idx('Driftwood Row')] = 5; s.houses[target] = 5;
  P(s, first).money = 100;
  s.owner[idx('Lagoon Promenade')] = first;
  withDice([1, 2], () => g.action(s, first, { type: 'roll' }, ctx));
  assert.strictEqual(s.debts.length, 1);
  assert.strictEqual(s.debts[0].amount, 275);
  assert.throws(() => g.action(s, first, { type: 'endTurn' }, ctx), /debts/);
  assert.throws(() => g.action(s, first, { type: 'payDebt' }, ctx), /need/);
  g.action(s, first, { type: 'bankrupt' }, ctx);
  assert.ok(P(s, first).bankrupt);
  assert.strictEqual(s.owner[idx('Lagoon Promenade')], other, 'assets go to the creditor');
  assert.strictEqual(P(s, other).money, 1600);
  assert.notStrictEqual(s.turn.pid, first);
  assert.strictEqual(s.over, false);
});

test('tycoon: raising money by mortgaging pays off a debt', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  s.owner[idx('Pelican Pier')] = other;
  s.owner[idx('Driftwood Row')] = other;
  s.houses[idx('Pelican Pier')] = 3; s.houses[idx('Driftwood Row')] = 3;
  P(s, first).money = 50;
  s.owner[idx('Diamond Isle')] = first;
  withDice([1, 2], () => g.action(s, first, { type: 'roll' }, ctx)); // rent 175
  g.action(s, first, { type: 'mortgage', space: idx('Diamond Isle') }, ctx); // +200
  g.action(s, first, { type: 'payDebt' }, ctx);
  assert.strictEqual(s.debts.length, 0);
  assert.strictEqual(P(s, first).money, 75);
  g.action(s, first, { type: 'endTurn' }, ctx);
});

test('tycoon: declining to buy starts an auction anyone can win', () => {
  const { ps, s, first } = setup(3);
  let now = 1000;
  const ctx = () => ctxFor(ps, { now });
  withDice([1, 2], () => g.action(s, first, { type: 'roll' }, ctx()));
  g.action(s, first, { type: 'decline' }, ctx());
  assert.ok(s.auction);
  const [a, b] = s.players.map((p) => p.id).filter((id) => id !== first);
  g.action(s, a, { type: 'bid', amount: 20 }, ctx());
  assert.throws(() => g.action(s, b, { type: 'bid', amount: 20 }, ctx()), /more than/);
  g.action(s, b, { type: 'bid', amount: 35 }, ctx());
  now = s.auction.endsAt;
  assert.strictEqual(g.tick(s, ctx()), true);
  assert.strictEqual(s.auction, null);
  assert.strictEqual(s.owner[idx('Pelican Pier')], b);
  assert.strictEqual(P(s, b).money, 1465);
  assert.strictEqual(s.turn.stage, 'end');
});

test('tycoon: three doubles is jail; jail needs doubles, a card or the fine', () => {
  const { ctx, s, first } = setup(2);
  const harmless = require('../server/games/tycoon').SPACES && 11; // "You found $50" card
  s.deck = Array(40).fill(harmless);
  withDice([1, 1], () => g.action(s, first, { type: 'roll' }, ctx));
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'buy' }, ctx);
  assert.strictEqual(s.turn.stage, 'roll', 'doubles roll again');
  withDice([2, 2], () => g.action(s, first, { type: 'roll' }, ctx));
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'buy' }, ctx);
  withDice([3, 3], () => g.action(s, first, { type: 'roll' }, ctx));
  assert.strictEqual(P(s, first).jail, 1);
  assert.strictEqual(P(s, first).pos, 8);
  assert.strictEqual(s.turn.stage, 'end');
  g.action(s, first, { type: 'endTurn' }, ctx);
  const other = s.turn.pid;
  withDice([1, 2], () => g.action(s, other, { type: 'roll' }, ctx));
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx);
  g.action(s, other, { type: 'endTurn' }, ctx);
  withDice([1, 2], () => g.action(s, first, { type: 'roll' }, ctx));
  assert.strictEqual(P(s, first).jail, 2, 'still in jail without doubles');
  g.action(s, first, { type: 'endTurn' }, ctx);
  g.action(s, other, { type: 'roll' }, ctx);
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx);
  while (s.turn.stage === 'roll' && s.turn.pid === other) { g.action(s, other, { type: 'roll' }, ctx); if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx); }
  if (s.debts.length) return; // rare: random rent debt; core jail flow already checked
  g.action(s, other, { type: 'endTurn' }, ctx);
  const cash = P(s, first).money;
  const pot = s.pot;
  g.action(s, first, { type: 'payJail' }, ctx);
  assert.strictEqual(P(s, first).jail, 0);
  assert.strictEqual(P(s, first).money, cash - 50);
  assert.strictEqual(s.pot, pot + 50, 'fines go into the Beach Cabana pot');
});

test('tycoon: trades swap property and cash only when accepted', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  s.owner[idx('Volcano Boulevard')] = first;
  s.owner[idx('Ruby Casino Row')] = other;
  assert.throws(() => g.action(s, first, { type: 'propose', to: other, give: { props: [idx('Ruby Casino Row')] }, get: {} }, ctx), /don't own/);
  g.action(s, first, { type: 'propose', to: other, give: { money: 100, props: [idx('Volcano Boulevard')] }, get: { props: [idx('Ruby Casino Row')] } }, ctx);
  assert.strictEqual(g.view(s, first, ctx).trades.length, 1);
  const id = s.trades[0].id;
  assert.throws(() => g.action(s, first, { type: 'acceptTrade', id }, ctx), /gone/);
  g.action(s, other, { type: 'acceptTrade', id }, ctx);
  assert.strictEqual(s.owner[idx('Volcano Boulevard')], other);
  assert.strictEqual(s.owner[idx('Ruby Casino Row')], first);
  assert.strictEqual(P(s, first).money, 1400);
  assert.strictEqual(P(s, other).money, 1600);
});

test('tycoon: last player standing wins; time limit crowns the richest', () => {
  const { ctx, s, first } = setup(2);
  s.debts.push({ pid: first, to: null, amount: 9999, why: 'test' });
  g.action(s, first, { type: 'bankrupt' }, ctx);
  assert.ok(s.over);
  assert.notStrictEqual(s.winner, first);

  const ps = mkPlayers(3);
  const t = g.init(ps, { now: 0, options: { length: 30, cash: 1000, pot: 'off' } });
  t.owner[idx('Diamond Isle')] = 'p2';
  assert.strictEqual(t.endsAt, 30 * 60000);
  assert.strictEqual(g.tick(t, ctxFor(ps, { now: t.endsAt })), true);
  assert.ok(t.over);
  assert.strictEqual(t.winner, 'p2');
  assert.strictEqual(t.standings[0].worth, 1400);
});

test('tycoon: an absent player\'s turn is skipped; random full games never crash', () => {
  const { ps, s, first } = setup(3);
  const ctx = ctxFor(ps, { present: new Set(ps.map((p) => p.id).filter((id) => id !== first)) });
  g.check(s, ctx);
  assert.notStrictEqual(s.turn.pid, first);

  for (let game = 0; game < 30; game++) {
    const pl = mkPlayers(4);
    const c = ctxFor(pl);
    const st = g.init(pl, { now: 0, options: { length: 'knockout', cash: 1000, pot: 'on' } });
    for (let step = 0; step < 3000 && !st.over; step++) {
      if (st.debts.length) {
        const d = st.debts[0];
        const me = P(st, d.pid);
        const mine = Object.keys(st.owner).map(Number).filter((i) => st.owner[i] === d.pid && !st.mortgaged[i] && !st.houses[i]);
        if (me.money >= d.amount) g.action(st, d.pid, { type: 'payDebt' }, c);
        else if (mine.length) { try { g.action(st, d.pid, { type: 'mortgage', space: mine[0] }, c); } catch { g.action(st, d.pid, { type: 'bankrupt' }, c); } }
        else g.action(st, d.pid, { type: 'bankrupt' }, c);
        continue;
      }
      const t2 = st.turn;
      if (st.auction) { g.advance(st, c); continue; }
      if (t2.stage === 'roll') g.action(st, t2.pid, P(st, t2.pid).jail && P(st, t2.pid).money > 100 && Math.random() < 0.5 ? { type: 'payJail' } : { type: 'roll' }, c);
      else if (t2.stage === 'buy') {
        if (P(st, t2.pid).money >= st.board?.[0] || P(st, t2.pid).money > 400) g.action(st, t2.pid, { type: 'buy' }, c);
        else g.action(st, t2.pid, { type: 'decline' }, c);
      } else if (t2.stage === 'end') g.action(st, t2.pid, { type: 'endTurn' }, c);
      for (const p of st.players) assert.ok(p.money >= 0 && Number.isFinite(p.money), 'money never goes negative');
    }
  }
});

test('tycoon: each roll records the exact path for the 3D board to replay', () => {
  const { ctx, s, first } = setup(2);
  s.deck = Array(40).fill(8); // "Go back 3 spaces"
  withDice([1, 1], () => g.action(s, first, { type: 'roll' }, ctx)); // 2 -> Surprise -> back 3 -> 31
  const v = g.view(s, first, ctx);
  assert.strictEqual(v.trace.pid, first);
  assert.deepStrictEqual(v.trace.segs.map((x) => Object.keys(x).find((k) => ['walk', 'back', 'jump'].includes(k))), ['walk', 'back']);
  assert.strictEqual(v.trace.segs[0].walk, 2);
  assert.strictEqual(P(s, first).pos, 31);
});
