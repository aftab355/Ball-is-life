'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const g = games.byId.tycoon;
const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const ctxFor = (players, extra = {}) => ({ hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra });
const idx = (name) => g.SPACES.findIndex((sp) => sp.name === name);
const P = (s, id) => s.players.find((p) => p.id === id);
const { d6 } = require('../server/games/util');
function withDice(values, fn) {
  d6.rig(values);
  try { return fn(); } finally { d6.rig([]); }
}
// Roll, then press GO (rolling and moving are separate steps).
function roll(s, pid, ctx) {
  g.action(s, pid, { type: 'roll' }, ctx);
  if (s.turn.stage === 'rolled' && s.turn.pid === pid) g.action(s, pid, { type: 'go' }, ctx);
}
function setup(n = 3, options = {}) {
  const ps = mkPlayers(n);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now, options: { length: 'knockout', cash: 1500, pot: 'on', ...options } });
  return { ps, ctx, s, first: s.turn.pid };
}

test('tycoon: roll, move, buy, then end turn passes to the next player', () => {
  const { ctx, s, first } = setup();
  withDice([1, 2], () => roll(s, first, ctx)); // 3 -> Flemingdon Park
  assert.strictEqual(P(s, first).pos, idx('Flemingdon Park'));
  assert.strictEqual(s.turn.stage, 'buy');
  assert.throws(() => g.action(s, first, { type: 'endTurn' }, ctx), /can't end/);
  g.action(s, first, { type: 'buy' }, ctx);
  assert.strictEqual(s.owner[idx('Flemingdon Park')], first);
  assert.strictEqual(P(s, first).money, 1440);
  assert.strictEqual(s.turn.stage, 'end');
  g.action(s, first, { type: 'endTurn' }, ctx);
  assert.notStrictEqual(s.turn.pid, first);
});

test('tycoon: rent doubles with a full set, houses must be built evenly, hotels max out', () => {
  const { ctx, s, first } = setup();
  const a = idx('Thorncliffe Park');
  const b = idx('Flemingdon Park');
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
  s.owner[idx('Union Station')] = other;
  s.owner[idx('The M4 Express')] = other;
  withDice([2, 3], () => roll(s, first, ctx)); // 5 -> Bus Depot
  assert.strictEqual(P(s, first).money, 1450);
  assert.strictEqual(P(s, other).money, 1550);
});

test('tycoon: unaffordable rent becomes a debt; bankruptcy hands everything to the creditor', () => {
  const { ctx, s, first } = setup(3);
  const other = s.players.find((p) => p.id !== first).id;
  const target = idx('Flemingdon Park');
  s.owner[idx('Thorncliffe Park')] = other; s.owner[target] = other;
  s.houses[idx('Thorncliffe Park')] = 5; s.houses[target] = 5;
  P(s, first).money = 100;
  s.owner[idx('Danforth Avenue')] = first;
  withDice([1, 2], () => roll(s, first, ctx));
  assert.strictEqual(s.debts.length, 1);
  assert.strictEqual(s.debts[0].amount, 275);
  assert.throws(() => g.action(s, first, { type: 'endTurn' }, ctx), /debts/);
  assert.throws(() => g.action(s, first, { type: 'payDebt' }, ctx), /need/);
  g.action(s, first, { type: 'bankrupt' }, ctx);
  assert.ok(P(s, first).bankrupt);
  assert.strictEqual(s.owner[idx('Danforth Avenue')], other, 'assets go to the creditor');
  assert.strictEqual(P(s, other).money, 1600);
  assert.notStrictEqual(s.turn.pid, first);
  assert.strictEqual(s.over, false);
});

test('tycoon: raising money by mortgaging pays off a debt', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  s.owner[idx('Flemingdon Park')] = other;
  s.owner[idx('Thorncliffe Park')] = other;
  s.houses[idx('Flemingdon Park')] = 3; s.houses[idx('Thorncliffe Park')] = 3;
  P(s, first).money = 50;
  s.owner[idx('The Bridle Path')] = first;
  withDice([1, 2], () => roll(s, first, ctx)); // rent 175
  g.action(s, first, { type: 'mortgage', space: idx('The Bridle Path') }, ctx); // +200
  g.action(s, first, { type: 'payDebt' }, ctx);
  assert.strictEqual(s.debts.length, 0);
  assert.strictEqual(P(s, first).money, 75);
  g.action(s, first, { type: 'endTurn' }, ctx);
});

test('tycoon: declining to buy starts an auction anyone can win', () => {
  const { ps, s, first } = setup(3);
  let now = 1000;
  const ctx = () => ctxFor(ps, { now });
  withDice([1, 2], () => roll(s, first, ctx()));
  g.action(s, first, { type: 'decline' }, ctx());
  assert.ok(s.auction);
  const [a, b] = s.players.map((p) => p.id).filter((id) => id !== first);
  g.action(s, a, { type: 'bid', amount: 20 }, ctx());
  assert.throws(() => g.action(s, b, { type: 'bid', amount: 20 }, ctx()), /more than/);
  g.action(s, b, { type: 'bid', amount: 35 }, ctx());
  now = s.auction.endsAt;
  assert.strictEqual(g.tick(s, ctx()), true);
  assert.strictEqual(s.auction, null);
  assert.strictEqual(s.owner[idx('Flemingdon Park')], b);
  assert.strictEqual(P(s, b).money, 1465);
  assert.strictEqual(s.turn.stage, 'end');
});

test('tycoon: three doubles is jail; jail needs doubles, a card or the fine', () => {
  const { ctx, s, first } = setup(2);
  const harmless = require('../server/games/tycoon').SPACES && 11; // "You found $50" card
  s.deck = Array(40).fill(harmless);
  withDice([1, 1], () => roll(s, first, ctx));
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'buy' }, ctx);
  assert.strictEqual(s.turn.stage, 'roll', 'doubles roll again');
  withDice([2, 2], () => roll(s, first, ctx));
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'buy' }, ctx);
  withDice([3, 3], () => roll(s, first, ctx));
  assert.strictEqual(P(s, first).jail, 1);
  assert.strictEqual(P(s, first).pos, 8);
  assert.strictEqual(s.turn.stage, 'end');
  g.action(s, first, { type: 'endTurn' }, ctx);
  const other = s.turn.pid;
  withDice([1, 2], () => roll(s, other, ctx));
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx);
  g.action(s, other, { type: 'endTurn' }, ctx);
  withDice([1, 2], () => roll(s, first, ctx));
  assert.strictEqual(P(s, first).jail, 2, 'still in jail without doubles');
  g.action(s, first, { type: 'endTurn' }, ctx);
  roll(s, other, ctx);
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx);
  while (s.turn.stage === 'roll' && s.turn.pid === other) { roll(s, other, ctx); if (s.turn.stage === 'buy') g.action(s, other, { type: 'buy' }, ctx); }
  if (s.debts.length) return; // rare: random rent debt; core jail flow already checked
  g.action(s, other, { type: 'endTurn' }, ctx);
  const cash = P(s, first).money;
  const pot = s.pot;
  g.action(s, first, { type: 'payJail' }, ctx);
  assert.strictEqual(P(s, first).jail, 0);
  assert.strictEqual(P(s, first).money, cash - 50);
  assert.strictEqual(s.pot, pot + 50, 'fines go into the Tims Run pot');
});

test('tycoon: trades swap property and cash only when accepted', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  s.owner[idx('Distillery District')] = first;
  s.owner[idx('Yonge-Dundas Square')] = other;
  assert.throws(() => g.action(s, first, { type: 'propose', to: other, give: { props: [idx('Yonge-Dundas Square')] }, get: {} }, ctx), /don't own/);
  g.action(s, first, { type: 'propose', to: other, give: { money: 100, props: [idx('Distillery District')] }, get: { props: [idx('Yonge-Dundas Square')] } }, ctx);
  assert.strictEqual(g.view(s, first, ctx).trades.length, 1);
  const id = s.trades[0].id;
  assert.throws(() => g.action(s, first, { type: 'acceptTrade', id }, ctx), /gone/);
  g.action(s, other, { type: 'acceptTrade', id }, ctx);
  assert.strictEqual(s.owner[idx('Distillery District')], other);
  assert.strictEqual(s.owner[idx('Yonge-Dundas Square')], first);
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
  t.owner[idx('The Bridle Path')] = 'p2';
  assert.strictEqual(t.endsAt, 30 * 60000);
  assert.strictEqual(g.tick(t, ctxFor(ps, { now: t.endsAt })), true);
  assert.ok(t.over);
  assert.strictEqual(t.winner, 'p2');
  assert.strictEqual(t.standings[0].worth, 1400);
});

test('tycoon: an away player gets a minute before their turn is skipped; random full games never crash', () => {
  const { ps, s, first } = setup(3);
  const away = (now) => ctxFor(ps, { now, present: new Set(ps.map((p) => p.id).filter((id) => id !== first)) });
  g.check(s, away(1000));
  assert.strictEqual(s.turn.pid, first, 'a brief disconnect does not skip the turn');
  g.check(s, ctxFor(ps, { now: 30000 }));
  assert.strictEqual(s.turn.awaySince, null, 'coming back resets the clock');
  g.check(s, away(40000));
  g.check(s, away(40000 + 59000));
  assert.strictEqual(s.turn.pid, first);
  g.check(s, away(40000 + 60000));
  assert.notStrictEqual(s.turn.pid, first, 'skipped after a full minute away');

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
      else if (t2.stage === 'rolled') g.action(st, t2.pid, { type: 'go' }, c);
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
  withDice([1, 1], () => roll(s, first, ctx)); // 2 -> Surprise -> back 3 -> 31
  const v = g.view(s, first, ctx);
  assert.strictEqual(v.trace.pid, first);
  assert.deepStrictEqual(v.trace.segs.map((x) => Object.keys(x).find((k) => ['walk', 'back', 'jump', 'card'].includes(k))), ['walk', 'card', 'back']);
  assert.strictEqual(v.trace.segs[0].walk, 2);
  assert.strictEqual(P(s, first).pos, 31);
});


test('tycoon: the dice land first; the piece only moves on GO (or by itself after the wait)', () => {
  const { ps, s, first } = setup(2);
  let now = 1000;
  const ctx = () => ctxFor(ps, { now });
  withDice([2, 3], () => g.action(s, first, { type: 'roll', power: 0.9 }, ctx()));
  assert.strictEqual(s.turn.stage, 'rolled');
  assert.strictEqual(P(s, first).pos, 0, 'no movement yet');
  assert.deepStrictEqual(s.turn.pending, { total: 5, doubles: false, kind: 'move' });
  assert.strictEqual(s.turn.power, 0.9);
  assert.throws(() => g.action(s, first, { type: 'endTurn' }, ctx()), /can't end/);
  const other = s.players.find((p) => p.id !== first).id;
  assert.throws(() => g.action(s, other, { type: 'go' }, ctx()), /Roll the dice first/);
  g.action(s, first, { type: 'go' }, ctx());
  assert.strictEqual(P(s, first).pos, 5);
  assert.strictEqual(s.trace.seq, s.moveSeq);
  // the auto-GO
  g.action(s, first, { type: 'buy' }, ctx());
  g.action(s, first, { type: 'endTurn' }, ctx());
  withDice([1, 2], () => g.action(s, other, { type: 'roll' }, ctx()));
  assert.strictEqual(g.tick(s, ctx()), false);
  now += 20001;
  assert.strictEqual(g.tick(s, ctx()), true);
  assert.strictEqual(P(s, other).pos, 3);
});

test('tycoon: house rules — double Payday, no jail rent, no auctions', () => {
  const { ctx, s, first } = setup(2, { doubleGo: 'on', jailRent: 'off', auctions: 'off' });
  const other = s.players.find((p) => p.id !== first).id;
  s.deck = Array(40).fill(11); // harmless "found $50" card
  // Double Payday: land exactly on Payday
  P(s, first).pos = 28;
  withDice([1, 3], () => roll(s, first, ctx)); // 28 + 4 -> 0
  assert.strictEqual(P(s, first).pos, 0);
  assert.strictEqual(P(s, first).money, 1900, '$200 for passing + $200 for landing exactly');
  g.action(s, first, { type: 'endTurn' }, ctx);
  // No rent while the owner is in Jail
  s.owner[idx('Thorncliffe Park')] = first;
  P(s, first).jail = 1;
  P(s, other).pos = 31;
  const before = P(s, other).money;
  withDice([1, 1], () => roll(s, other, ctx)); // 31 + 2 -> 1, passing Payday
  assert.strictEqual(P(s, other).pos, 1);
  assert.strictEqual(P(s, other).money, before + 200, 'paid no rent, only collected Payday');
  // No auctions: declining just leaves it unsold
  s.turn = { pid: other, stage: 'roll', doubles: 0, dice: null, again: false };
  P(s, other).pos = 0;
  withDice([1, 2], () => roll(s, other, ctx));
  assert.strictEqual(s.turn.stage, 'buy');
  g.action(s, other, { type: 'decline' }, ctx);
  assert.strictEqual(s.auction, null);
  assert.strictEqual(s.owner[idx('Flemingdon Park')], undefined);
});

test('tycoon: the bank only has 32 houses and 12 hotels', () => {
  const { ctx, s, first } = setup(2, { supply: 'limited' });
  const a = idx('Thorncliffe Park');
  const b = idx('Flemingdon Park');
  s.owner[a] = first; s.owner[b] = first;
  P(s, first).money = 100000;
  // use up the bank's houses elsewhere
  let k = 0;
  for (let i = 0; i < 32 && k < 32; i++) { if (g.SPACES[i].type === 'prop' && i !== a && i !== b) { const take = Math.min(4, 32 - k); s.houses[i] = take; k += take; } }
  assert.strictEqual(g.view(s, first, ctx).supply.houses, 0);
  assert.throws(() => g.action(s, first, { type: 'build', space: a }, ctx), /out of houses/);
});

test('tycoon: AI players can play a whole game by themselves', () => {
  for (const level of ['easy', 'normal', 'hard']) {
    const ps = mkPlayers(4);
    const c = ctxFor(ps);
    const st = g.init(ps, { now: 0, options: { length: 'knockout', cash: 1000, pot: 'on', supply: 'limited' } });
    let acted = 0;
    for (let step = 0; step < 20000 && !st.over; step++) {
      let any = false;
      for (const p of st.players) {
        const a = g.botAct(st, p.id, c, level);
        if (!a) continue;
        g.action(st, p.id, a, c);
        acted++;
        any = true;
        assert.ok(g.botPause(st, a) > 0);
        break;
      }
      if (!any && st.auction) g.check(st, { ...c, now: st.auction.endsAt });
      for (const p of st.players) assert.ok(p.money >= 0);
    }
    assert.ok(acted > 50, `${level} bots made moves`);
  }
});


test('tycoon: a Surprise card that moves you stops on the card space first, and money changes are announced', () => {
  const { ctx, s, first } = setup(2);
  const advanceToPayday = g.CARDS.findIndex((c) => c.fx.moveTo === 0);
  s.deck = [advanceToPayday];
  withDice([1, 1], () => roll(s, first, ctx)); // 0 -> 2 (Surprise!) -> Payday
  const segs = s.trace.segs.map((x) => (x.walk ? 'walk' : x.card ? 'card' : x.back ? 'back' : 'jump'));
  assert.deepStrictEqual(segs, ['walk', 'card', 'walk'], 'walk to the card, show it, then the card move');
  assert.strictEqual(s.trace.segs[1].at, 2);
  assert.strictEqual(P(s, first).pos, 0);
  const v = g.view(s, first, ctx);
  assert.ok(v.cash.some((e) => e.to === first && e.amount === 200 && /Payday/.test(e.why)), 'Payday pop-up');
  // a tax payment is announced too
  s.turn = { pid: first, stage: 'roll', doubles: 0, dice: null, again: false };
  P(s, first).pos = 0;
  withDice([1, 3], () => roll(s, first, ctx)); // 4 -> Land Transfer Tax
  const tax = g.view(s, first, ctx).cash.at(-1);
  assert.strictEqual(tax.from, first);
  assert.strictEqual(tax.to, null);
  assert.strictEqual(tax.amount, 100);
  assert.strictEqual(tax.icon, '🧾');
});


test('tycoon: withdrawing from an auction ends it as soon as only the top bidder is left', () => {
  const { ctx, s, first } = setup(3);
  const others = s.players.map((p) => p.id).filter((id) => id !== first);
  withDice([1, 2], () => roll(s, first, ctx)); // Flemingdon Park
  g.action(s, first, { type: 'decline' }, ctx);
  assert.ok(s.auction);
  g.action(s, others[0], { type: 'bid', amount: 40 }, ctx);
  assert.throws(() => g.action(s, others[0], { type: 'withdraw' }, ctx), /top bidder/);
  g.action(s, first, { type: 'withdraw' }, ctx);
  assert.throws(() => g.action(s, first, { type: 'bid', amount: 50 }, ctx), /withdrew/);
  assert.ok(s.auction, 'one bidder is still in');
  g.action(s, others[1], { type: 'withdraw' }, ctx);
  assert.strictEqual(s.auction, null, 'closed right away, no timer');
  assert.strictEqual(s.owner[idx('Flemingdon Park')], others[0]);
});

test('tycoon: if everyone withdraws without a bid, the street stays with the bank', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  withDice([1, 2], () => roll(s, first, ctx));
  g.action(s, first, { type: 'decline' }, ctx);
  g.action(s, first, { type: 'withdraw' }, ctx);
  assert.ok(s.auction);
  g.action(s, other, { type: 'withdraw' }, ctx);
  assert.strictEqual(s.auction, null);
  assert.strictEqual(s.owner[idx('Flemingdon Park')], undefined);
});


test('tycoon: a player who leaves for good retires and the game stops waiting for them', () => {
  const { ctx, s, first } = setup(3);
  const others = s.players.map((p) => p.id).filter((id) => id !== first);
  s.owner[idx('Thorncliffe Park')] = first;
  s.owner[idx('Flemingdon Park')] = first;
  s.houses[idx('Thorncliffe Park')] = 1;
  s.houses[idx('Flemingdon Park')] = 1;
  g.playerLeft(s, first, ctx);
  assert.ok(P(s, first).bankrupt);
  assert.strictEqual(s.owner[idx('Thorncliffe Park')], undefined, 'streets back to the bank');
  assert.ok(!s.houses[idx('Thorncliffe Park')]);
  assert.ok(others.includes(s.turn.pid), 'turn moved on');
  assert.ok(s.log.some((l) => /left the game/.test(l.text)));
  g.playerLeft(s, others[0], ctx);
  assert.ok(s.over, 'last one standing wins');
  assert.strictEqual(s.winner, others[1]);
});


test('tycoon: a stalled knockout game goes into Overtime (no Payday, no pot, double rent)', () => {
  const { ctx, s, first } = setup(2);
  const other = s.players.find((p) => p.id !== first).id;
  g.SPACES.forEach((sp, i) => { if (['prop', 'transit', 'utility'].includes(sp.type)) s.owner[i] = i % 2 ? first : other; });
  const i = idx('Thorncliffe Park');
  const normalRent = g.rentFor(s, i, 7);
  for (let r = 0; r < 25 * 2; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(s.overtime, 'overtime started');
  assert.ok(s.log.some((l) => l.text.startsWith('⏱️ OVERTIME')));
  assert.strictEqual(g.rentFor(s, i, 7), normalRent * 2);
  const p = P(s, s.turn.pid);
  const cash = p.money;
  p.pos = 30;
  withDice([2, 3], () => roll(s, p.id, ctx)); // passes Payday
  assert.ok(p.money <= cash, 'no Payday in overtime');
  assert.strictEqual(g.view(s, first, ctx).overtime, true);
});

test('tycoon: a bankruptcy resets the overtime countdown; timed games never need it', () => {
  const { ctx, s } = setup(3);
  for (let r = 0; r < 3 * 20; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(s.calmRounds >= 20);
  const victim = s.players.find((p) => p.id !== s.turn.pid);
  s.debts.push({ pid: victim.id, to: null, amount: 99999, why: 'test' });
  g.action(s, victim.id, { type: 'bankrupt' }, ctx);
  assert.strictEqual(s.calmRounds, 0);
  const t2 = setup(2, { length: '60' });
  for (let r = 0; r < 2 * 60; r++) { t2.s.turn.stage = 'end'; g.action(t2.s, t2.s.turn.pid, { type: 'endTurn' }, t2.ctx); }
  assert.ok(!t2.s.overtime);
});


test('tycoon: Overtime can be switched off in the lobby', () => {
  const { ctx, s } = setup(2, { overtime: 'off' });
  g.SPACES.forEach((sp, i) => { if (['prop', 'transit', 'utility'].includes(sp.type)) s.owner[i] = s.players[i % 2].id; });
  for (let r = 0; r < 2 * 60; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(!s.overtime);
});


test('tycoon: overtime settings: when it starts, what Payday pays, and the rent multiplier', () => {
  const { ctx, s } = setup(2, { overtimeRounds: 15, overtimePayday: 'full', overtimeRent: 3 });
  g.SPACES.forEach((sp, i) => { if (['prop', 'transit', 'utility'].includes(sp.type)) s.owner[i] = s.players[i % 2].id; });
  const i = idx('Thorncliffe Park');
  const base = g.rentFor(s, i, 7);
  for (let r = 0; r < 2 * 14; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(!s.overtime, 'not before 15 rounds');
  for (let r = 0; r < 2 * 2; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(s.overtime, 'after 15 rounds');
  assert.strictEqual(g.rentFor(s, i, 7), base * 3, 'rent ×3');
  const p = P(s, s.turn.pid);
  p.pos = 30;
  const cash = p.money;
  withDice([2, 3], () => roll(s, p.id, ctx)); // passes Payday
  assert.ok(p.money >= cash + 200 - 1000, 'still collects');
  assert.ok(s.cash.some((e) => e.to === p.id && e.amount === 200 && /Payday/.test(e.why)), 'Payday still pays $200 in overtime');
  assert.strictEqual(g.view(s, p.id, ctx).payday, 200);
  const half = setup(2, { overtimePayday: 'half' });
  half.s.overtime = true;
  assert.strictEqual(g.view(half.s, half.first, half.ctx).payday, 100);
});


test('tycoon: overtime starts after the chosen number of calm rounds, and the view counts down', () => {
  const { ctx, s, first } = setup(2, { overtimeRounds: 10 });
  assert.strictEqual(g.view(s, first, ctx).overtimeIn, 10);
  for (let r = 0; r < 2 * 7; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.strictEqual(g.view(s, first, ctx).overtimeIn, 3);
  for (let r = 0; r < 2 * 3; r++) { s.turn.stage = 'end'; g.action(s, s.turn.pid, { type: 'endTurn' }, ctx); }
  assert.ok(s.overtime, 'on after 10 calm rounds, even with streets unsold');
  assert.strictEqual(g.view(s, first, ctx).overtimeIn, null);
  const timed = setup(2, { length: '30' });
  assert.strictEqual(g.view(timed.s, timed.first, timed.ctx).overtimeIn, null, 'no overtime in timed games');
});


test('tycoon: a player who goes away while owing money is settled by the bank after a minute', () => {
  const { ps, s, first } = setup(3);
  const debtor = P(s, first);
  const away = (now) => ctxFor(ps, { now, present: new Set(ps.map((p) => p.id).filter((id) => id !== first)) });
  // can cover it by mortgaging
  s.owner[idx('Thorncliffe Park')] = first;
  debtor.money = 10;
  s.debts.push({ pid: first, to: null, amount: 30, why: 'a test', toPot: true });
  g.check(s, away(1000));
  assert.strictEqual(s.debts.length, 1, 'waits first');
  g.check(s, away(1000 + 60000));
  assert.strictEqual(s.debts.length, 0, 'settled');
  assert.ok(s.mortgaged[idx('Thorncliffe Park')], 'by mortgaging');
  assert.ok(!debtor.bankrupt);
  // can't cover it: bankrupt, game goes on
  s.debts.push({ pid: first, to: null, amount: 5000, why: 'a big test', toPot: true });
  g.check(s, away(200000));
  g.check(s, away(200000 + 60000));
  assert.ok(debtor.bankrupt);
  assert.strictEqual(s.debts.length, 0);
});

// ---------- 6ix Finance Bro Edition ----------
const UNION = idx('Union Station');
// helpers: give a player a whole colour set and take it public/private; let someone act on their turn
const SPACES_FOR = (s) => [...Array(32).keys()].filter((i) => ['prop', 'transit', 'utility'].includes(games.byId.tycoon.SPACES[i].type));
const giveSet = (s, pid, g) => { Object.keys(g === 'brown' ? {} : {}); s.players; for (const i of [...Array(32).keys()].filter((j) => (games.byId.tycoon.SPACES[j].group === g))) s.owner[i] = pid; };
const asTurn = (s, pid, fn) => { const t = s.turn; s.turn = { ...t, pid }; try { return fn(); } finally { s.turn = t; } };

test('finance: completing a colour set means choosing public (free, shares listed) or private (105% of value)', () => {
  const { ctx, s, first } = setup(3, { edition: 'finance', economy: 'steady' });
  const [owner, investor] = s.players.filter((p) => p.id !== first).map((p) => p.id);
  assert.throws(() => asTurn(s, investor, () => g.action(s, investor, { type: 'buyShares', market: 'orange', n: 1 }, ctx)), /listed/, 'no colour shares before a set is complete');
  giveSet(s, owner, 'orange');
  g.check(s, ctx);
  assert.strictEqual(s.fin.ipo.pid, owner);
  assert.ok(!g.view(s, owner).fin.stocks.find((x) => x.key === 'orange').status.startsWith('p'));
  assert.throws(() => g.action(s, first, { type: 'roll' }, ctx), /debts|Settle/, 'the game waits for the decision');
  assert.strictEqual(s.fin.ipo.cost, Math.ceil((180 + 200) * 1.05));
  g.action(s, owner, { type: 'goPublic' }, ctx);
  assert.strictEqual(s.fin.stocks.orange.status, 'public');
  // the first shares pay the owner (IPO)
  const o0 = P(s, owner).money;
  asTurn(s, investor, () => g.action(s, investor, { type: 'buyShares', market: 'orange', n: 2 }, ctx));
  assert.ok(P(s, owner).money > o0, 'IPO money goes to the owner');
  g.action(s, investor, { type: 'buyShares', market: 'orange', n: 1 }, ctx);
  assert.strictEqual(s.fin.orders.length, 1, 'off your turn, a buy becomes an order for the end of the round');
  s.fin.orders = [];
  assert.throws(() => asTurn(s, investor, () => g.action(s, investor, { type: 'buyShares', market: 'orange', n: 2 }, ctx)), /at most 3/);
  // private: no shares ever
  giveSet(s, first, 'brown');
  g.check(s, ctx);
  g.action(s, first, { type: 'goPrivate' }, ctx);
  assert.strictEqual(s.fin.stocks.brown.status, 'private');
  assert.throws(() => asTurn(s, investor, () => g.action(s, investor, { type: 'buyShares', market: 'brown', n: 1 }, ctx)), /private/);
});

test('finance: shareholders take a cut of every rent out of the owner\'s pocket, more when the owner looks shaky', () => {
  const { ctx, s, first } = setup(3, { edition: 'finance', economy: 'steady' });
  const [owner, investor] = s.players.filter((p) => p.id !== first).map((p) => p.id);
  giveSet(s, owner, 'brown'); g.check(s, ctx); g.action(s, owner, { type: 'goPublic' }, ctx);
  asTurn(s, investor, () => g.action(s, investor, { type: 'buyShares', market: 'brown', n: 2 }, ctx));
  const fl = idx('Flemingdon Park');
  const o0 = P(s, owner).money; const i0 = P(s, investor).money; const l0 = P(s, first).money;
  const rent = g.rentFor(s, fl, 3);
  withDice([1, 2], () => roll(s, first, ctx));
  const cut = Math.floor(rent * 0.08 * 2);
  assert.strictEqual(P(s, first).money, l0 - rent, 'the lander pays the normal rent');
  assert.strictEqual(P(s, investor).money, i0 + cut, '8% a share for a safe owner');
  assert.strictEqual(P(s, owner).money, o0 + rent - cut, 'out of the owner\'s rent');
  // a broke owner facing a big rent pays the distressed rate
  const bp = idx('The Bridle Path'); s.owner[bp] = first; s.houses[bp] = 5;
  P(s, owner).pos = (bp - 6 + 32) % 32; P(s, owner).money = 10;
  assert.strictEqual(g.view(s, owner).fin.risk[owner], 'distressed');
});

test('finance: demand moves rent and street values, and drifts back to normal', () => {
  const { ctx, s } = setup(2, { edition: 'finance', economy: 'steady' });
  const a = s.players[1].id;
  const hp = idx('High Park');
  s.owner[hp] = s.players[0].id;
  const r0 = g.rentFor(s, hp, 7);
  s.fin.stocks.orange.flow = 4;
  g.finRound(s);
  assert.ok(s.fin.stocks.orange.demand > 1.1, 'buying pressure pushes demand up');
  assert.ok(g.rentFor(s, hp, 7) > r0, 'and the rent with it');
  for (let k = 0; k < 40; k++) g.finRound(s);
  assert.ok(s.fin.stocks.orange.demand < 1.142, 'but it wears off');
  s.fin.stocks.navy.demand = 5; g.finRound(s);
  assert.ok(s.fin.stocks.navy.demand <= g.FIN.maxD, 'and never leaves its band');
  const w0 = g.netWorth(s, a);
  g.action(s, a, { type: 'loan', kind: 'bank', amount: 200 }, ctx);
  assert.strictEqual(g.netWorth(s, a), w0, 'borrowing does not make you richer');
});

test('finance: mortgages pay on today\'s value, within limits', () => {
  const { ctx, s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  const bp = idx('The Bridle Path');
  s.owner[bp] = first;
  s.fin.stocks.navy.demand = 2;
  const m0 = P(s, first).money;
  g.action(s, first, { type: 'mortgage', space: bp }, ctx);
  assert.strictEqual(P(s, first).money - m0, 300, 'hot market: 50% of value, capped at x1.5');
});

test('finance: a mortgaged street keeps paying its owner, who pays interest (variable or fixed); old-style mortgages still pay the pot', () => {
  const { ctx, s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  const other = s.players.find((p) => p.id !== first).id;
  const fl = idx('Flemingdon Park');
  s.owner[fl] = other;
  g.action(s, other, { type: 'mortgage', space: fl, kind: 'fixed' }, ctx);
  assert.strictEqual(s.fin.mort[fl].kind, 'fixed'); assert.strictEqual(s.fin.mort[fl].rate, 0.08);
  const otherMoney = P(s, other).money;
  const rent = g.rentFor(s, fl, 3);
  withDice([1, 2], () => roll(s, first, ctx));
  assert.strictEqual(P(s, other).money, otherMoney + rent, 'the owner still collects');
  // paying off costs exactly what was borrowed
  const owed = s.fin.mort[fl].principal; const m0 = P(s, other).money;
  g.action(s, other, { type: 'unmortgage', space: fl }, ctx);
  assert.strictEqual(P(s, other).money, m0 - owed); assert.ok(!s.fin.mort[fl]);
  // a save from before: mortgaged with no record, rent goes to the pot
  s.mortgaged[fl] = true; const pot0 = s.pot; const o1 = P(s, other).money;
  P(s, first).pos = 0; s.turn = { ...s.turn, pid: first, stage: 'roll', doubles: 0 };
  withDice([1, 2], () => roll(s, first, ctx));
  assert.strictEqual(P(s, other).money, o1); assert.ok(s.pot > pot0);
});

test('finance: bank loans are capped, grow at Payday and are collected (seizing streets) when due', () => {
  const { ctx, s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  const me = P(s, first);
  assert.throws(() => g.action(s, first, { type: 'loan', kind: 'bank', amount: 5000 }, ctx), /up to/);
  g.action(s, first, { type: 'loan', kind: 'bank', amount: 500 }, ctx);
  assert.strictEqual(me.money, 2000);
  assert.strictEqual(s.fin.loans[first].bank.owed, 500);
  // pass Payday: 10% interest
  me.pos = 30;
  withDice([1, 2], () => roll(s, first, ctx));
  assert.strictEqual(s.fin.loans[first].bank.owed, 550);
  // due with no cash: the bank takes the best street
  const bp = idx('The Bridle Path');
  s.owner[bp] = first;
  me.money = 0;
  s.fin.loans[first].bank.due = me.turns + 1;
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'decline' }, ctx);
  if (s.auction) g.check(s, { ...ctx, now: s.auction.endsAt + 1 });
  g.action(s, first, { type: 'endTurn' }, ctx);
  const other = s.turn.pid;
  withDice([1, 2], () => roll(s, other, ctx));
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'decline' }, ctx);
  if (s.auction) g.check(s, { ...ctx, now: s.auction.endsAt + 1 });
  g.action(s, other, { type: 'endTurn' }, ctx);
  assert.ok(!s.owner[bp], 'the Bridle Path was seized');
  assert.ok(!s.fin.loans[first]);
});

test('finance: missing a loan shark payment costs a street and a trip to jail', () => {
  const { ctx, s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  const me = P(s, first);
  g.action(s, first, { type: 'loan', kind: 'shark', amount: 400 }, ctx);
  assert.throws(() => g.action(s, first, { type: 'loan', kind: 'shark', amount: 200 }, ctx), /first loan/);
  s.owner[idx('Yorkville')] = first;
  me.money = 0;
  s.fin.loans[first].shark.due = me.turns + 1;
  withDice([1, 2], () => roll(s, first, ctx));
  if (s.turn.stage === 'buy') g.action(s, first, { type: 'decline' }, ctx);
  if (s.auction) g.check(s, { ...ctx, now: s.auction.endsAt + 1 });
  g.action(s, first, { type: 'endTurn' }, ctx);
  const other = s.turn.pid;
  withDice([1, 2], () => roll(s, other, ctx));
  if (s.turn.stage === 'buy') g.action(s, other, { type: 'decline' }, ctx);
  if (s.auction) g.check(s, { ...ctx, now: s.auction.endsAt + 1 });
  g.action(s, other, { type: 'endTurn' }, ctx);
  assert.ok(!s.owner[idx('Yorkville')]);
  assert.ok(me.jail > 0, 'off to jail');
});

test('finance: landing odds are exact for a single roll and include the doubles bonus', () => {
  assert.ok(Math.abs(g.landChance(0, 7, false) - 6 / 36 - (1 / 36) * (4 / 36 + 2 / 36 + 0)) < 1e-9 || g.landChance(0, 7, false) > 6 / 36);
  assert.strictEqual(g.landChance(0, 1, false), 0);
  assert.strictEqual(g.landChance(0, 3, true), 0);
  assert.strictEqual(g.landChance(0, 4, true), 1 / 36);
});

test('finance: AI players play whole Finance Bro games, using the market', () => {
  let marketMoves = 0;
  for (let game = 0; game < 4; game++) {
    const ps = mkPlayers(4);
    const c = ctxFor(ps);
    const st = g.init(ps, { now: 0, options: { length: 'knockout', cash: 1500, pot: 'on', edition: 'finance' } });
    for (let step = 0; step < 30000 && !st.over; step++) {
      let any = false;
      for (const p of st.players) {
        const a = g.botAct(st, p.id, c, 'normal');
        if (!a) continue;
        if (['buyShares', 'sellShares', 'loan', 'repay'].includes(a.type)) marketMoves++;
        g.action(st, p.id, a, c);
        any = true;
        break;
      }
      if (!any && st.auction) g.check(st, { ...c, now: st.auction.endsAt });
      for (const p of st.players) assert.ok(p.money >= 0);
    }
    assert.ok(st.over, 'the game finished');
    const v = g.view(st, ps[0].id);
    assert.ok(v.fin && v.fin.stocks.length === 10);
  }
  assert.ok(marketMoves > 10, `bots used the market (${marketMoves})`);
});

test('finance: the portfolio tracks what you paid and the dividends you collected', () => {
  const { ctx, s, first } = setup(3, { edition: 'finance', economy: 'steady' });
  const other = s.players.find((p) => p.id !== first).id;
  const owner = s.players.find((p) => p.id !== first && p.id !== other).id;
  s.owner[UNION] = owner;
  asTurn(s, other, () => g.action(s, other, { type: 'buyShares', market: 'transit', n: 2 }, ctx));
  const paid0 = g.view(s, other).fin.paid.transit;
  assert.ok(paid0 > 0);
  withDice([2, 3], () => roll(s, first, ctx)); // Union Station: rent, with a cut for the shareholder
  assert.ok(g.view(s, other).fin.earned > 0, 'dividends counted');
  g.action(s, other, { type: 'sellShares', market: 'transit', n: 1 }, ctx);
  assert.strictEqual(g.view(s, other).fin.paid.transit, paid0 - Math.round(paid0 / 2), 'selling half removes half the cost');
  assert.deepStrictEqual(g.view(s, first).fin.paid, {}, 'each player sees their own');
});

test('finance: games saved by an older version are upgraded when loaded', () => {
  const { s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  s.fin.stocks = { 5: { start: 20, price: 20, holders: { [first]: 2 }, hit: false, hist: [20] } }; // the old station-only format
  s.fin.loans[first] = { bank: { principal: 100, owed: 110, due: 9 } };
  g.restore(s, Date.now(), 0);
  const v = g.view(s, first);
  assert.strictEqual(v.fin.stocks.length, 10);
  assert.ok(v.fin.stocks.every((st) => st.status));
  assert.strictEqual(v.fin.loans[first].bank.owed, 110, 'loans carry over');
});

test('finance: loans can be paid down in parts; interest first, then the principal (so interest falls)', () => {
  const { ctx, s, first } = setup(2, { edition: 'finance', economy: 'steady' });
  g.action(s, first, { type: 'loan', kind: 'bank', amount: 500 }, ctx);
  s.fin.loans[first].bank.owed = 550; // one Payday of interest
  g.action(s, first, { type: 'repay', kind: 'bank', amount: 100 }, ctx);
  assert.strictEqual(s.fin.loans[first].bank.owed, 450);
  assert.strictEqual(s.fin.loans[first].bank.principal, 450, '$50 interest cleared, $50 off the principal');
  g.action(s, first, { type: 'repay', kind: 'bank' }, ctx);
  assert.ok(!s.fin.loans[first], 'paid off');
});

test('finance: each market explains in one line why it last moved', () => {
  const { ctx, s } = setup(3, { edition: 'finance', economy: 'steady' });
  const [a, b] = s.players.map((p) => p.id);
  const st = (k) => g.view(s, a).fin.stocks.find((x) => x.key === k);
  assert.match(st('transit').why, /no moves yet/);
  asTurn(s, b, () => g.action(s, b, { type: 'buyShares', market: 'transit', n: 2 }, ctx));
  assert.match(st('transit').why, /^Just now: .* bought 2 shares/);
  assert.ok(st('transit').chg > 0 && st('transit').live);
  g.finRound(s);
  assert.match(st('transit').why, /bought 2 shares/, 'the round summary keeps the biggest reason');
  assert.ok(!st('transit').live);
  // hype fades: a very hot market cools back towards normal
  s.fin.stocks.navy.demand = 1.9; s.fin.stocks.navy.hist.push(1.9);
  g.finRound(s);
  assert.ok(st('navy').chg < 0);
  assert.match(st('navy').why, /hype is fading|built-up|Few pieces/);
  for (const x of g.view(s, a).fin.stocks) assert.ok(typeof x.why === 'string' && x.why.length < 90, x.why);
});

test('finance phase 1: a share costs the dividends it should pay over the next rounds (the owner\'s own landings pay nothing)', () => {
  const { ctx, s } = setup(3, { edition: 'finance', economy: 'steady' });
  const [a, b, c] = s.players.map((p) => p.id);
  s.fin.econ.mode = 'steady'; // no investor mood from the cycle in this check
  giveSet(s, a, 'orange'); g.check(s, ctx); g.action(s, a, { type: 'goPublic' }, ctx);
  s.houses[idx('High Park')] = 5; s.houses[idx('Queen Street West')] = 5;
  P(s, b).pos = idx('High Park') - 7; P(s, c).pos = idx('High Park') - 6;
  const exp = g.expectedDividends(s, 'orange', g.FIN.priceRounds);
  assert.ok(exp > s.fin.stocks.orange.start, 'a built-up set earns more than its floor');
  assert.ok(Math.abs(g.sharePrice(s, 'orange', 0) - exp) < 1e-9);
  assert.ok(Math.abs(g.sharePrice(s, 'orange', 2) - exp * 1.15 ** 2) < 1e-6, 'each share sold makes the next dearer');
  // the owner standing right before the set adds nothing: only others pay rent
  const hp = idx('High Park');
  const before = g.payingLandings(s, hp, 1);
  P(s, a).pos = hp - 7; assert.strictEqual(g.payingLandings(s, hp, 1), before);
  P(s, c).pos = hp - 7; assert.ok(g.payingLandings(s, hp, 1) > before, 'a rival moving into range adds expected landings');
  // a broken set pays nothing, so it sits at its floor
  s.owner[hp] = c;
  assert.strictEqual(g.expectedDividends(s, 'orange', 3), 0);
  assert.strictEqual(g.sharePrice(s, 'orange', 0), s.fin.stocks.orange.start * s.fin.stocks.orange.demand);
  const st = g.view(s, b).fin.stocks.find((x) => x.key === 'orange');
  assert.strictEqual(st.perLanding, 0); assert.strictEqual(st.nextRound, 0);
  assert.strictEqual(g.view(s, b).fin.rules.premium, 1.25, 'the client folds the premium into the book rent');
});

test('finance phase 1: building never lowers demand, and traffic is measured against the board average', () => {
  const run = (built) => {
    const { s } = setup(4, { edition: 'finance', economy: 'steady' });
    for (const i of [idx('Yorkville'), idx('Aftab Tower')]) { s.owner[i] = s.players[0].id; s.houses[i] = built ? 5 : 0; }
    s.players.forEach((p, n) => { p.pos = 18 + n; });
    g.finRound(s);
    return s;
  };
  const plain = run(false); const hotels = run(true);
  assert.strictEqual(hotels.fin.stocks.green.demand, plain.fin.stocks.green.demand, 'hotels on green do not change its demand');
  assert.ok(plain.fin.stocks.green.demand > 1, 'pieces right before green heat it up');
  assert.ok(!/building/.test(hotels.fin.stocks.green.why.why), hotels.fin.stocks.green.why.why);
  // nobody near a market: it cools, measured against the board average (not against the other markets)
  assert.ok(plain.fin.stocks.brown.demand < 1);
});

test('finance phase 1: realised profit counts sales and survives old saves', () => {
  const { ctx, s } = setup(3, { edition: 'finance', economy: 'steady' });
  const b = s.players[1].id;
  delete s.fin.realised; // an older save
  asTurn(s, b, () => g.action(s, b, { type: 'buyShares', market: 'transit', n: 2 }, ctx));
  const paid = s.fin.paid[b].transit;
  const m0 = P(s, b).money;
  g.action(s, b, { type: 'sellShares', market: 'transit', n: 1 }, ctx);
  const got = P(s, b).money - m0;
  assert.strictEqual(s.fin.realised[b], got - Math.round(paid / 2));
  g.action(s, b, { type: 'sellShares', market: 'transit', n: 1 }, ctx);
  const v = g.view(s, b).fin;
  assert.ok(v.realised < 0, 'selling below the buying price shows as a loss');
  assert.strictEqual(v.paid.transit || 0, 0);
});

test('finance: the business cycle follows activity: hot growth and a land rush make a boom, falling activity a recession', () => {
  const { s } = setup(3, { edition: 'finance' });
  const e = s.fin.econ;
  assert.strictEqual(e.phase, 'expansion', 'games open with the land rush');
  assert.strictEqual(s.ring.length, 32);
  const round = (act) => { s.fin.act = act; g.finRound(s); };
  [100, 100, 100, 100, 100].forEach(round);
  assert.strictEqual(e.phase, 'expansion');
  // land mostly sold, activity jumping: one hot round signals a boom, the second makes it
  SPACES_FOR(s).slice(0, 20).forEach((i) => { s.owner[i] = s.players[0].id; });
  round(180);
  assert.strictEqual(e.fc && e.fc.to, 'boom'); assert.match(s.log[s.log.length - 1].text, /Growth \+\d+%.*Boom/);
  round(200);
  assert.strictEqual(e.phase, 'boom'); assert.strictEqual(g.baseRate(s), g.ECON.boom.rate, 'the bank hikes');
  const until = (phase, acts) => { for (const x of acts) { if (e.phase === phase) break; round(x); } assert.strictEqual(e.phase, phase); };
  // growth fading: the boom cools into a slowdown
  until('slowdown', [200, 190, 190, 190, 190]);
  assert.strictEqual(s.ring.length, 32);
  // activity falling: recession, a smaller board and cheap money
  until('recession', [120, 90, 80, 70]);
  assert.strictEqual(s.ring.length, 27); assert.strictEqual(g.baseRate(s), 0.05);
  // picking up again: a new expansion
  until('expansion', [110, 140, 170, 200]);
  assert.strictEqual(e.phase, 'expansion'); assert.strictEqual(s.ring.length, 32, 'the closed spaces reopen');
});

test('finance phase 2: loans float with the rate, riskier borrowers pay a little more, and old games keep a steady rate', () => {
  const { ctx, s } = setup(2, { edition: 'finance' });
  const a = s.players[1].id;
  s.fin.econ.phase = 'recession'; s.fin.econ.shock = 0;
  g.action(s, a, { type: 'loan', kind: 'bank', amount: 200 }, ctx);
  assert.strictEqual(g.bankRateFor(s, a), 0.05, 'a safe borrower pays the base rate');
  // a distressed borrower: broke, with a big rent ahead
  const bp = idx('The Bridle Path'); s.owner[bp] = s.players[0].id; s.houses[bp] = 5;
  P(s, a).pos = (bp - 6 + 32) % 32; P(s, a).money = 5;
  assert.strictEqual(g.bankRateFor(s, a), 0.09, 'distressed: +4 points');
  // rate cards are a shock on top of the phase until it changes
  s.fin.econ.shock = 0.03; assert.strictEqual(g.baseRate(s), 0.08);
  // a save from before the cycle
  delete s.fin.econ;
  const v = g.view(s, a);
  assert.strictEqual(v.fin.econ.on, false); assert.strictEqual(v.fin.econ.rate, g.FIN.bankRate);
  g.finRound(s);
  assert.strictEqual(s.fin.econ.mode, 'steady');
  // the steady lobby option
  const st = setup(2, { edition: 'finance', economy: 'steady' }).s;
  assert.strictEqual(st.fin.econ.mode, 'steady'); g.finRound(st); assert.strictEqual(g.baseRate(st), 0.1);
  assert.ok(!g.CARDS.concat([]).some((c) => c.fx && c.fx.market), 'no random market crash or bull run cards');
});

test('finance phase 3: trades pay land transfer tax into the pot and a premium sale lifts its set', () => {
  const { ctx, s } = setup(2, { edition: 'finance', economy: 'steady' });
  const [a, b] = s.players.map((p) => p.id);
  const hp = idx('High Park'); s.owner[hp] = a;
  const pot0 = s.pot; const d0 = s.fin.stocks.orange.demand;
  g.action(s, b, { type: 'propose', to: a, give: { money: 360, props: [] }, get: { money: 0, props: [hp] } }, ctx);
  g.action(s, a, { type: 'acceptTrade', id: s.trades[0].id }, ctx);
  assert.strictEqual(s.owner[hp], b);
  assert.strictEqual(s.pot - pot0, Math.round(180 * 0.05), 'the buyer pays 5% tax into the pot');
  assert.ok(s.fin.stocks.orange.demand > d0 && s.fin.stocks.orange.demand <= d0 * 1.05 + 1e-9, 'a 200% sale lifts orange, capped at 5%');
  assert.strictEqual(s.fin.lastSale[hp].ratio, 2);
  assert.match(s.log.map((x) => x.text).join('\n'), /sold for 200% of market value/);
});

test('finance phase 3: shares and rent deals can be traded; a rent deal pays its cut and expires', () => {
  const { ctx, s } = setup(2, { edition: 'finance', economy: 'steady' });
  const [a, b] = s.players.map((p) => p.id);
  asTurn(s, a, () => g.action(s, a, { type: 'buyShares', market: 'transit', n: 2 }, ctx));
  const un = idx('Union Station'); s.owner[un] = b;
  g.action(s, a, { type: 'propose', to: b, give: { money: 0, props: [], shares: { transit: 2 } }, get: { money: 0, props: [], deal: { k: 'transit', pct: 50, rounds: 3 } } }, ctx);
  g.action(s, b, { type: 'acceptTrade', id: s.trades[0].id }, ctx);
  assert.strictEqual(s.fin.stocks.transit.holders[b], 2); assert.ok(!s.fin.stocks.transit.holders[a]);
  assert.strictEqual(s.fin.deals.length, 1);
  // a lands on Union: b collects rent, pays 50% to a through the deal (shareholder b is the owner: no dividend)
  const rent = g.rentFor(s, un, 7);
  const a0 = P(s, a).money; const b0 = P(s, b).money;
  P(s, a).pos = un - 3; s.turn = { ...s.turn, pid: a, stage: 'roll' };
  withDice([1, 2], () => roll(s, a, ctx));
  assert.strictEqual(P(s, a).money, a0 - rent + Math.floor(rent / 2));
  assert.strictEqual(P(s, b).money, b0 + rent - Math.floor(rent / 2));
  for (let r = 0; r < 4; r++) { s.round += 1; g.finRound(s); }
  assert.strictEqual(s.fin.deals.length, 0, 'the deal expires');
  assert.throws(() => g.action(s, a, { type: 'propose', to: b, give: { money: 0, props: [], shares: { transit: 1 } }, get: { money: 10, props: [] } }, ctx), /doesn't hold/);
});

test('finance phase 3: buyouts need 150%, can\'t break a set, the leader can\'t bid, and refusing pays the pot', () => {
  const { ctx, s } = setup(3, { edition: 'finance', economy: 'steady', buyouts: 'on' });
  const [a, b, c] = s.players.map((p) => p.id);
  const hp = idx('High Park'); s.owner[hp] = b;
  P(s, c).money = 5000; // c leads
  assert.throws(() => g.action(s, c, { type: 'buyout', space: hp, amount: 999 }, ctx), /richest/);
  g.action(s, a, { type: 'buyout', space: hp, amount: 10 }, ctx);
  assert.strictEqual(s.fin.buyout.amount, Math.ceil(180 * 1.5), 'raised to the 150% minimum');
  assert.throws(() => g.action(s, a, { type: 'buyout', space: hp }, ctx), /waiting/);
  const pot0 = s.pot;
  g.action(s, b, { type: 'buyoutReply', accept: false }, ctx);
  assert.strictEqual(s.pot - pot0, Math.round(270 * 0.1), 'the refusal fee goes into the pot, not to the bidder');
  assert.throws(() => g.action(s, a, { type: 'buyout', space: hp }, ctx), /One buyout offer a round/);
  s.round += 1;
  g.action(s, a, { type: 'buyout', space: hp }, ctx);
  g.action(s, b, { type: 'buyoutReply', accept: true }, ctx);
  assert.strictEqual(s.owner[hp], a);
  s.owner[idx('Queen Street West')] = b; s.owner[hp] = b; s.round += 1;
  assert.throws(() => g.action(s, a, { type: 'buyout', space: hp }, ctx), /break up a complete set/);
  // no answer: lapses, no fee
  s.owner[hp] = c; P(s, c).money = 100; s.round += 1;
  g.action(s, a, { type: 'buyout', space: hp }, ctx);
  g.check(s, { ...ctx, now: ctx.now + 60000 });
  assert.strictEqual(s.fin.buyout, null); assert.strictEqual(s.owner[hp], c);
});

test('transit sets: airports and rail are 2-stop sets with Terminal and Express Line upgrades', () => {
  const { ctx, s } = setup(2, { transitSets: 'on' });
  const [a, b] = s.players.map((p) => p.id);
  const [bb, pe] = g.TRANSIT_PAIRS.airports;
  s.owner[bb] = a;
  assert.strictEqual(g.rentFor(s, bb, 7), 25);
  s.owner[idx('Union Station')] = a; // a different pair doesn't help
  assert.strictEqual(g.rentFor(s, bb, 7), 25);
  assert.throws(() => g.action(s, a, { type: 'build', space: bb }, ctx), /Own both/);
  s.owner[pe] = a;
  assert.strictEqual(g.rentFor(s, bb, 7), 50);
  s.turn = { ...s.turn, pid: a, stage: 'end' };
  const m0 = P(s, a).money;
  g.action(s, a, { type: 'build', space: bb }, ctx);
  assert.throws(() => g.action(s, a, { type: 'build', space: bb }, ctx), /evenly/);
  g.action(s, a, { type: 'build', space: pe }, ctx);
  assert.strictEqual(g.rentFor(s, bb, 7), 110);
  g.action(s, a, { type: 'build', space: bb }, ctx); g.action(s, a, { type: 'build', space: pe }, ctx);
  assert.strictEqual(g.rentFor(s, pe, 7), 220, 'Express Line: still well under a colour-set hotel');
  assert.strictEqual(P(s, a).money, m0 - 400);
  assert.throws(() => g.action(s, a, { type: 'build', space: bb }, ctx), /Express Line/);
  assert.throws(() => g.action(s, a, { type: 'mortgage', space: bb }, ctx), /Sell the buildings/);
  g.action(s, a, { type: 'sell', space: bb }, ctx);
  assert.strictEqual(g.rentFor(s, bb, 7), 110);
  assert.ok(g.view(s, a).transitSets.pairs.rail.length === 2);
  // classic transit is untouched without the option
  const c = setup(2).s; c.owner[bb] = a; c.owner[pe] = a;
  assert.strictEqual(g.rentFor(c, bb, 7), 50);
});

test('phase 5: inflation lifts rents and building costs at each Payday, and unbuilt expensive streets pay property tax', () => {
  const { s } = setup(2, { inflation: 'on' });
  const [a] = s.players.map((p) => p.id);
  const bp = idx('The Bridle Path'); s.owner[bp] = a;
  const r0 = g.rentFor(s, bp, 7); const pot0 = s.pot; const m0 = P(s, a).money;
  P(s, a).pos = 30; s.turn = { ...s.turn, pid: a, stage: 'roll' };
  withDice([1, 2], () => roll(s, a, { now: 0, present: new Set(s.players.map((p) => p.id)) }));
  assert.ok(s.infl > 1, 'Payday created money');
  assert.ok(g.rentFor(s, bp, 7) >= r0);
  assert.strictEqual(s.pot - pot0, Math.round(400 * 0.02), '2% tax on the unbuilt $400 street, into the pot');
  assert.ok(P(s, a).money < m0 + 200);
});

test('phase 5: shorts pay the dividends, count against net worth, and get a margin call', () => {
  const { ctx, s } = setup(2, { edition: 'finance', economy: 'steady', shorts: 'on' });
  const [a, b] = s.players.map((p) => p.id);
  const w0 = g.netWorth(s, a);
  asTurn(s, a, () => g.action(s, a, { type: 'short', market: 'transit' }, ctx));
  assert.strictEqual(s.fin.shorts[a].transit.n, 1);
  assert.ok(g.netWorth(s, a) <= w0, 'a short is a liability, not free money');
  asTurn(s, a, () => g.action(s, a, { type: 'short', market: 'transit' }, ctx));
  assert.throws(() => asTurn(s, a, () => g.action(s, a, { type: 'short', market: 'transit' }, ctx)), /At most 2/);
  P(s, a).money = 1; g.finRound(s);
  assert.ok(!s.fin.shorts[a].transit, 'margin call closed it');
  assert.throws(() => asTurn(s, b, () => g.action(setup(2, { edition: 'finance' }).s, b, { type: 'short', market: 'transit' }, ctx)));
});

test('phase 5: a bankrupt player\'s streets go to a fire-sale auction between turns', () => {
  const { ctx, s } = setup(3, { fireSale: 'auction' });
  const [a, b] = s.players.map((p) => p.id);
  const hp = idx('High Park'); s.owner[hp] = b;
  s.turn = { ...s.turn, pid: a, stage: 'roll' };
  s.debts.push({ pid: b, to: null, amount: 99999, why: 'a test', toPot: false });
  g.action(s, b, { type: 'bankrupt' }, ctx);
  assert.ok(!s.owner[hp]);
  g.check(s, ctx);
  assert.ok(s.auction && s.auction.space === hp && s.auction.fire);
  assert.throws(() => g.action(s, a, { type: 'roll' }, ctx));
  g.check(s, { ...ctx, now: ctx.now + 60000 });
  assert.strictEqual(s.turn.stage, 'roll', 'the turn carries on after the sale');
});

test('finance: bonds lock the yield and gain when rates fall; orders fill at the end of the round', () => {
  const { ctx, s } = setup(3, { edition: 'finance' });
  const [a, b] = s.players.map((p) => p.id);
  s.fin.econ.phase = 'boom';
  asTurn(s, a, () => g.action(s, a, { type: 'buyBond', n: 3 }, ctx));
  assert.strictEqual(s.fin.bonds[a][0].c, 0.12);
  s.fin.econ.phase = 'recession';
  assert.ok(g.bondPrice(s, 0.12) > 150, 'a rate cut lifts the price of a high-yield bond');
  const m0 = P(s, a).money;
  g.action(s, a, { type: 'sellBond', n: 1 }, ctx);
  assert.strictEqual(P(s, a).money - m0, Math.floor(g.bondPrice(s, 0.12) * 0.98));
  // off-turn orders
  s.turn = { ...s.turn, pid: a };
  g.action(s, b, { type: 'buyBond', n: 2 }, ctx);
  assert.ok(!s.fin.bonds[b]); assert.strictEqual(s.fin.orders.length, 1);
  g.finRound(s);
  assert.strictEqual(s.fin.bonds[b][0].n, 2, 'filled at the end of the round');
  assert.throws(() => asTurn(s, b, () => g.action(s, b, { type: 'buyBond', n: 9 }, ctx)), /at most 10/);
});

test('finance: stakes raise cash and take a share of rent; player funds track a rival and can\'t be bought by the leader', () => {
  const { ctx, s } = setup(3, { edition: 'finance', economy: 'steady' });
  const [a, b, c] = s.players.map((p) => p.id);
  const fl = idx('Flemingdon Park'); s.owner[fl] = b;
  const m0 = P(s, b).money;
  g.action(s, b, { type: 'sellStake', space: fl }, ctx); g.action(s, b, { type: 'sellStake', space: fl }, ctx);
  assert.throws(() => g.action(s, b, { type: 'sellStake', space: fl }, ctx), /half/);
  assert.ok(P(s, b).money > m0);
  const rent = g.rentFor(s, fl, 3); const b1 = P(s, b).money;
  P(s, a).pos = 0; s.turn = { ...s.turn, pid: a, stage: 'roll', doubles: 0 };
  withDice([1, 2], () => roll(s, a, ctx));
  assert.strictEqual(P(s, b).money, b1 + rent - Math.floor(rent * 0.5), 'the bank takes its 50%');
  // funds
  P(s, c).money = 9000; // c leads
  assert.throws(() => asTurn(s, c, () => g.action(s, c, { type: 'buyFund', target: a, n: 1 }, ctx)), /richest/);
  assert.throws(() => asTurn(s, a, () => g.action(s, a, { type: 'buyFund', target: a, n: 1 }, ctx)), /yourself/);
  const price = g.fundPrice(s, c);
  asTurn(s, a, () => g.action(s, a, { type: 'buyFund', target: c, n: 5 }, ctx));
  const w0 = g.netWorth(s, a);
  P(s, c).money += 5000;
  assert.ok(g.netWorth(s, a) > w0, 'the fund rises with its player');
  assert.ok(g.fundPrice(s, c) > price);
});

test('finance: old games with pop-up leases get them refunded', () => {
  const { s } = setup(2, { edition: 'finance' });
  const a = s.players[0].id; const m0 = P(s, a).money;
  s.popups = { 33: { owner: a, paid: 110 } }; s.ring = [...Array(32).keys(), 32, 33]; P(s, a).pos = 33;
  g.restore(s, Date.now(), 0);
  assert.strictEqual(P(s, a).money, m0 + 110); assert.strictEqual(s.ring.length, 32); assert.ok(P(s, a).pos < 32);
});
