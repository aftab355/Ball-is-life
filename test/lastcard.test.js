'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const g = games.byId.lastcard;
const ctx = (extra = {}) => ({ hostId: 'p0', now: 1000, present: new Set(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8', 'p9']), name: (id) => id, ...extra });
const mk = (n, mode, turnSecs = 40) => {
  const s = g.init(Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i })), { now: 0, options: { mode, turnSecs } });
  s.seats = s.everyone.slice().sort(); s.everyone = s.seats.slice(); s.turn = 'p0';
  return s;
};
let uid = 1000;
const card = (str) => { const [c, k] = str.split(':'); return { id: ++uid, c: c === 'w' ? null : c, k }; };
const hand = (s, pid, ...cs) => { s.hands[pid] = cs.map(card); return s.hands[pid]; };
const up = (s, str) => { const c = card(str); s.discard.push(c); s.color = c.c; };
const play = (s, pid, c, color) => g.action(s, pid, { type: 'play', card: c.id, color }, ctx());
const total = (s) => s.draw.length + s.discard.length + s.setAside.length + Object.values(s.hands).flat().length;

test('decks: 108 normal, 168 no mercy for up to six players', () => {
  assert.strictEqual(g.buildDeck('normal').length, 108);
  assert.strictEqual(g.buildDeck('nomercy').length, 168);
  assert.strictEqual(total(mk(6, 'nomercy')), 168);
  assert.match(g.validate(7, { mode: 'nomercy' }), /2 to 6/);
  assert.ok(!g.validate(6, { mode: 'nomercy' }) && !g.validate(10, { mode: 'normal' }));
  const s = mk(4, 'normal');
  assert.match(s.discard[0].k, /^\d$/);
  assert.ok(s.seats.every((id) => s.hands[id].length === 7));
});

test('views never leak other hands or the draw pile', () => {
  const s = mk(3, 'nomercy');
  const v = g.view(s, 'p1', ctx());
  assert.deepStrictEqual(v.hand.map((c) => c.id).sort(), s.hands.p1.map((c) => c.id).sort());
  assert.ok(!('draw' in v) && !('hands' in v));
  assert.deepStrictEqual(v.playable, []);
});

test('normal: matching, turn order, draw one then keep or play', () => {
  const s = mk(3, 'normal'); up(s, 'r:5');
  const [a, b] = hand(s, 'p0', 'g:8', 'b:5', 'g:1');
  assert.throws(() => play(s, 'p1', s.hands.p1[0]), /not your turn/);
  assert.throws(() => play(s, 'p0', a), /doesn't match/);
  play(s, 'p0', b);
  assert.strictEqual(s.turn, 'p1'); assert.strictEqual(s.color, 'b');
  hand(s, 'p1', 'b:2', 'r:9', 'r:8'); s.draw.push(card('b:9'));
  g.action(s, 'p1', { type: 'draw' }, ctx());
  assert.strictEqual(s.turn, 'p1');
  assert.throws(() => play(s, 'p1', s.hands.p1[0]), /just drew/);
  g.action(s, 'p1', { type: 'pass' }, ctx());
  hand(s, 'p2', 'r:1', 'r:2'); s.draw.push(card('g:1'));
  g.action(s, 'p2', { type: 'draw' }, ctx());
  assert.strictEqual(s.turn, 'p0', 'an unplayable draw ends the turn');
});

test('normal: +2 and wild +4 hit at once, no stacking; wild +4 needs no matching colour', () => {
  const s = mk(3, 'normal'); up(s, 'r:5');
  const [d2] = hand(s, 'p0', 'r:d2', 'g:1', 'g:2');
  hand(s, 'p1', 'b:d2');
  play(s, 'p0', d2);
  assert.strictEqual(s.hands.p1.length, 3); assert.strictEqual(s.turn, 'p2');
  const [w, r] = hand(s, 'p2', 'w:wd4', 'r:1', 'g:2');
  assert.throws(() => play(s, 'p2', w, 'g'), /while you hold a red/);
  s.hands.p2 = s.hands.p2.filter((c) => c !== r); s.hands.p2.push(card('g:3'));
  assert.throws(() => play(s, 'p2', w), /Pick a colour/);
  play(s, 'p2', w, 'g');
  assert.strictEqual(s.color, 'g'); assert.strictEqual(s.hands.p0.length, 6); assert.strictEqual(s.turn, 'p1');
});

test('reverse turns play around, and skips with two players', () => {
  let s = mk(3, 'normal'); up(s, 'r:5');
  play(s, 'p0', hand(s, 'p0', 'r:rev', 'g:1', 'g:2')[0]);
  assert.strictEqual(s.turn, 'p2');
  s = mk(2, 'normal'); up(s, 'r:5');
  play(s, 'p0', hand(s, 'p0', 'r:rev', 'g:1', 'g:2')[0]);
  assert.strictEqual(s.turn, 'p0');
});

test('no mercy: stacking needs equal or higher, any colour, and the loser takes it all', () => {
  const s = mk(3, 'nomercy'); up(s, 'r:5');
  play(s, 'p0', hand(s, 'p0', 'r:d4', 'g:1', 'g:2')[0]);
  const [low, six] = hand(s, 'p1', 'r:d2', 'w:wd6', 'g:1', 'g:3');
  assert.throws(() => play(s, 'p1', low), /\+4 or higher/);
  play(s, 'p1', six, 'b');
  assert.deepStrictEqual(s.pending, { n: 10, min: 6 });
  hand(s, 'p2', 'b:1');
  g.action(s, 'p2', { type: 'draw' }, ctx());
  assert.strictEqual(s.hands.p2.length, 11); assert.strictEqual(s.turn, 'p0'); assert.strictEqual(s.pending, null);
});

test('a tap meant for an older table is refused, so nobody takes a +4 by accident', () => {
  const s = mk(3, 'nomercy'); up(s, 'r:5');
  hand(s, 'p1', 'w:wd6', 'g:1');
  const { move } = g.view(s, 'p1', ctx());
  play(s, 'p0', hand(s, 'p0', 'r:d4', 'g:1', 'g:2')[0]);
  assert.throws(() => g.action(s, 'p1', { type: 'draw', move }, ctx()), /just changed/);
  assert.strictEqual(s.hands.p1.length, 2);
  g.action(s, 'p1', { type: 'draw', move: g.view(s, 'p1', ctx()).move }, ctx());
  assert.strictEqual(s.hands.p1.length, 6);
});

test('no mercy: draw until playable, then that card must be played', () => {
  const s = mk(2, 'nomercy'); up(s, 'r:5');
  hand(s, 'p0', 'g:1', 'b:2');
  s.draw.push(card('r:9'), card('g:3'), card('b:8'));
  g.action(s, 'p0', { type: 'draw' }, ctx());
  assert.strictEqual(s.hands.p0.length, 5);
  assert.throws(() => g.action(s, 'p0', { type: 'pass' }, ctx()));
  play(s, 'p0', s.hands.p0[4]);
  hand(s, 'p1', 'r:1', 'g:2');
  assert.throws(() => g.action(s, 'p1', { type: 'draw' }, ctx()), /can play/);
});

test('no mercy: 7 swaps, 0 passes, discard all, skip everyone', () => {
  const s = mk(3, 'nomercy'); up(s, 'r:5');
  const h0 = hand(s, 'p0', 'r:7', 'g:1', 'g:2'); const h2 = hand(s, 'p2', 'r:0', 'b:1', 'b:2');
  play(s, 'p0', h0[0]);
  assert.strictEqual(s.phase, 'swap');
  g.action(s, 'p0', { type: 'swap', target: 'p2' }, ctx());
  assert.deepStrictEqual(s.hands.p0, h2); assert.strictEqual(s.turn, 'p1');
  const h1 = hand(s, 'p1', 'r:0', 'y:3', 'y:4');
  play(s, 'p1', h1[0]);
  assert.deepStrictEqual(s.hands.p2, h1.slice(1)); assert.deepStrictEqual(s.hands.p1, h2);
  up(s, 'r:5');
  play(s, 'p2', hand(s, 'p2', 'r:skipall', 'r:1', 'g:2')[0]);
  assert.strictEqual(s.turn, 'p2');
  play(s, 'p2', hand(s, 'p2', 'r:1', 'r:all', 'r:2', 'g:2', 'g:3')[1]);
  assert.strictEqual(s.hands.p2.length, 2); assert.strictEqual(s.discard.at(-1).k, 'all');
  play(s, 'p0', hand(s, 'p0', 'r:all', 'r:2')[0]);
  assert.strictEqual(s.winner, 'p0');
});

test('no mercy: wild reverse +4 with two players hits the one who played it', () => {
  const s = mk(2, 'nomercy'); up(s, 'r:5');
  const h = hand(s, 'p0', 'w:wrd4', 'b:d4', 'g:1');
  play(s, 'p0', h[0], 'g');
  assert.strictEqual(s.turn, 'p0'); assert.strictEqual(s.pending.n, 4);
  play(s, 'p0', h[1]);
  assert.strictEqual(s.turn, 'p1'); assert.strictEqual(s.pending.n, 8);
});

test('no mercy: colour roulette draws until the named colour, wilds do not count', () => {
  const s = mk(3, 'nomercy'); up(s, 'r:5');
  play(s, 'p0', hand(s, 'p0', 'w:roul', 'g:1', 'g:2')[0]);
  assert.strictEqual(s.phase, 'roulette');
  hand(s, 'p1', 'g:1'); s.draw.push(card('b:1'), card('w:wd6'), card('r:1'));
  g.action(s, 'p1', { type: 'color', color: 'b' }, ctx());
  assert.strictEqual(s.hands.p1.length, 4); assert.strictEqual(s.color, 'b'); assert.strictEqual(s.turn, 'p2');
});

test('no mercy: 25 cards knocks you out; last one standing wins', () => {
  const s = mk(3, 'nomercy'); up(s, 'r:5');
  for (const p of ['p0', 'p1']) {
    hand(s, p, ...Array(20).fill('g:1')); s.pending = { n: 10, min: 10 };
    g.action(s, p, { type: 'draw' }, ctx());
    assert.strictEqual(s.out[p], 'mercy'); assert.strictEqual(s.hands[p].length, 0);
  }
  assert.strictEqual(s.winner, 'p2'); assert.ok(s.over);
});

test('last card: call it or get caught, only until the next player moves', () => {
  const s = mk(3, 'normal'); up(s, 'r:5');
  play(s, 'p0', hand(s, 'p0', 'r:1', 'g:1')[0]);
  assert.deepStrictEqual(s.catchable, ['p0']);
  g.action(s, 'p2', { type: 'catch', target: 'p0' }, ctx());
  assert.strictEqual(s.hands.p0.length, 3);
  const h = hand(s, 'p1', 'r:2', 'g:1');
  g.action(s, 'p1', { type: 'call' }, ctx()); play(s, 'p1', h[0]);
  assert.throws(() => g.action(s, 'p2', { type: 'catch', target: 'p1' }, ctx()), /Too late/);
  play(s, 'p2', hand(s, 'p2', 'r:3', 'g:1')[0]);
  hand(s, 'p0', 'r:4', 'g:1', 'g:2'); play(s, 'p0', s.hands.p0[0]);
  assert.throws(() => g.action(s, 'p1', { type: 'catch', target: 'p2' }, ctx()), /Too late/);
});

test('clock, offline players and leavers never stall the game', () => {
  const s = mk(3, 'normal');
  assert.strictEqual(g.tick(s, ctx({ now: 39000 })), false);
  assert.strictEqual(g.tick(s, ctx({ now: 40000 })), true);
  assert.strictEqual(s.turn, 'p1');
  const present = new Set(['p0', 'p2']);
  assert.strictEqual(g.tick(s, ctx({ now: 41000, present })), false);
  assert.strictEqual(g.tick(s, ctx({ now: 53000, present })), true);
  assert.strictEqual(s.turn, 'p2');
  g.playerLeft(s, 'p2', ctx());
  assert.strictEqual(s.turn, 'p0');
  g.playerLeft(s, 'p0', ctx());
  assert.strictEqual(s.winner, 'p1');
});

test('random full games finish, never lose a card, and survive a JSON save', () => {
  for (let i = 0; i < 400; i++) {
    const mode = i % 2 ? 'nomercy' : 'normal';
    let s = mk(2 + (i % (mode === 'normal' ? 9 : 5)), mode);
    const size = total(s);
    let steps = 0;
    while (!s.over) {
      assert.ok(++steps < 20000, `${mode} game stalled`);
      const v = g.view(s, s.turn, ctx());
      const r = (a) => a[Math.floor(Math.random() * a.length)];
      let act;
      if (steps % 11 === 0) { g.advance(s, ctx()); act = null; }
      else if (v.phase === 'swap') act = { type: 'swap', target: r(s.seats.filter((x) => x !== s.turn)) };
      else if (v.phase === 'roulette') act = { type: 'color', color: r(['r', 'y', 'g', 'b']) };
      else if (v.playable.length) act = { type: 'play', card: r(v.playable), color: r(['r', 'y', 'g', 'b']) };
      else { assert.ok(v.canDraw); act = { type: 'draw' }; }
      if (act) g.action(s, s.turn, act, ctx());
      assert.strictEqual(total(s), size);
      if (!s.over) assert.ok(s.seats.includes(s.turn));
      if (steps % 50 === 0) s = JSON.parse(JSON.stringify(s));
    }
    assert.ok(s.winner);
  }
});

test('after a restart, a stale save is replaced by a newer one until someone moves', async (t) => {
  const { io: Client } = require('socket.io-client');
  const { createApp } = require('../server');
  let app;
  const socks = [];
  const boot = async () => { app = createApp({ snapshotSecret: 'x' }); await new Promise((r) => app.server.listen(0, r)); };
  t.after(() => { socks.forEach((c) => c.close()); app.io.close(); app.server.close(); });
  const join = async (token) => {
    const c = Client(`http://localhost:${app.server.address().port}`, { transports: ['websocket'], forceNew: true });
    socks.push(c);
    c.call = (ev, p) => new Promise((r) => c.emit(ev, p || {}, r));
    c.on('snapshot', (s) => { c.save = s; }); c.on('room', (r) => { c.room = r; });
    Object.assign(c, await c.call('hello', { token, name: 'x' }).then((h) => ({ token: h.token, pid: h.id })));
    return c;
  };
  await boot();
  const [a, b] = [await join(), await join()];
  const { code } = await a.call('room:create', { gameType: 'lastcard' });
  await b.call('room:join', { code }); await a.call('room:start');
  app.flushSnapshots(); await b.call('chat', { text: 'hi' });
  const stale = b.save;
  await a.call('game:advance'); app.flushSnapshots(); await a.call('chat', { text: 'hi' });
  const newest = a.save;
  const want = app.rooms.get(code).game.fxN;
  assert.ok(newest.rev > stale.rev);
  a.close(); b.close(); app.io.close(); await new Promise((r) => { app.server.close(r); });

  await boot();
  const b2 = await join(b.token);
  assert.ok((await b2.call('room:restore', { data: stale.data })).ok);
  assert.ok(app.rooms.get(code).game.fxN < want);
  const a2 = await join(a.token);
  assert.strictEqual((await a2.call('room:join', { code, rev: newest.rev })).newerSave, true);
  await a2.call('room:restore', { data: newest.data });
  assert.strictEqual(app.rooms.get(code).game.fxN, want);
  await a2.call('game:advance');
  const now = app.rooms.get(code).game.fxN;
  await b2.call('room:restore', { data: newest.data });
  assert.strictEqual(app.rooms.get(code).game.fxN, now, 'never rolls back once play has resumed');
});
