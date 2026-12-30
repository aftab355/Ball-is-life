'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { io: Client } = require('socket.io-client');
const { createApp } = require('../server');

function client(url) {
  const c = Client(url, { transports: ['websocket'], forceNew: true });
  c.call = (ev, payload) => new Promise((res) => c.emit(ev, payload || {}, res));
  c.next = (ev, pred = () => true) => new Promise((res) => {
    const h = (data) => { if (pred(data)) { c.off(ev, h); res(data); } };
    c.on(ev, h);
  });
  return c;
}

test('host, list, join, play and reconnect over sockets', async (t) => {
  const { server, io } = createApp();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); });

  const mk = async (name) => {
    const c = client(url);
    clients.push(c);
    const hello = await c.call('hello', { name });
    assert.ok(hello.ok);
    c.token = hello.token; c.pid = hello.id;
    return c;
  };

  const watcher = await mk('Watcher');
  await watcher.call('lobbies:subscribe');

  const host = await mk('Host');
  const listed = watcher.next('lobbies', (l) => l.length === 1);
  const created = await host.call('room:create', { name: 'Friday night', gameType: 'imposter', isPublic: true });
  assert.ok(created.ok);
  const lobbies = await listed;
  assert.strictEqual(lobbies[0].name, 'Friday night');
  assert.strictEqual(lobbies[0].game.id, 'imposter');

  // Private rooms never appear on the homepage.
  const priv = await mk('Private');
  await priv.call('room:create', { gameType: 'mafia', isPublic: false });
  await new Promise((r) => setTimeout(r, 300));
  const nextList = watcher.next('lobbies');
  await watcher.call('lobbies:subscribe');
  const latest = await nextList;
  assert.ok(latest.every((l) => l.name !== "Private's lobby"));

  const a = await mk('Alice');
  const b = await mk('Bob');
  assert.ok((await a.call('room:join', { code: created.code })).ok);
  assert.ok((await b.call('room:join', { code: created.code })).ok);
  assert.strictEqual((await a.call('room:start')).ok, false, 'only the host can start');

  assert.strictEqual((await host.call('room:settings', { minutes: 7 })).ok, false, 'only listed durations');
  assert.strictEqual((await a.call('room:settings', { minutes: 5 })).ok, false, 'only the host changes settings');
  assert.ok((await host.call('room:settings', { minutes: 5 })).ok);

  const views = {};
  for (const c of [host, a, b]) c.on('room', (r) => { if (r.view) views[c.pid] = r.view; });
  const started = host.next('room', (r) => r.state === 'playing');
  assert.ok((await host.call('room:start')).ok);
  await started;
  await new Promise((r) => setTimeout(r, 100));

  // Each player sees a word; exactly one differs, and no one is told the imposter.
  const hostView = views[host.pid];
  assert.ok(Math.abs(hostView.endsAt - Date.now() - 5 * 60 * 1000) < 5000, 'game uses the chosen 5-minute timer');
  const words = Object.values(views).map((v) => v.word);
  assert.strictEqual(new Set(words).size, 2);
  assert.ok(Object.values(views).every((v) => v.imposter === undefined));

  // Strangers can't join a game in progress.
  const late = await mk('Late');
  assert.strictEqual((await late.call('room:join', { code: created.code })).ok, false);

  // Reconnecting with the same token restores the seat and private view.
  const firstPlayer = a; // never the host: the host keeps driving the game below
  firstPlayer.close();
  const again = client(url);
  clients.push(again);
  const hello = await again.call('hello', { token: firstPlayer.token, name: 'Back' });
  assert.strictEqual(hello.id, firstPlayer.pid);
  const rejoined = again.next('room', (r) => r.view);
  assert.ok((await again.call('room:join', { code: created.code })).ok);
  const r = await rejoined;
  assert.strictEqual(r.view.word, views[firstPlayer.pid].word);

  // Host can force through the game.
  for (let i = 0; i < 10; i++) {
    const res = await host.call('game:advance');
    if (!res.ok) break;
  }
  const end = await host.call('room:lobby');
  assert.ok(end.ok);
});

test('fail-safe: a game survives a server restart from the save kept by a player', async (t) => {
  const boot = async () => {
    const app = createApp({ snapshotSecret: 'test-secret' });
    await new Promise((r) => app.server.listen(0, r));
    return { ...app, url: `http://localhost:${app.server.address().port}` };
  };
  const clients = [];
  let A = await boot();
  t.after(() => { clients.forEach((c) => c.close()); A.io.close(); A.server.close(); });
  const mk = async (url, name, token) => {
    const c = client(url);
    clients.push(c);
    const hello = await c.call('hello', { name, token });
    c.token = hello.token; c.pid = hello.id;
    c.saves = [];
    c.on('snapshot', (s) => c.saves.push(s));
    return c;
  };
  const host = await mk(A.url, 'Aftab');
  const joe = await mk(A.url, 'Joe');
  const { code } = await host.call('room:create', { gameType: 'tycoon' });
  await joe.call('room:join', { code });
  await host.call('room:start');
  const room = A.rooms.get(code);
  const first = room.game.turn.pid;
  const roller = first === host.pid ? host : joe;
  assert.ok((await roller.call('game:action', { type: 'roll' })).ok);
  assert.ok((await roller.call('game:action', { type: 'go' })).ok);
  await new Promise((r) => setTimeout(r, 1300)); // saves go out at most once a second
  const before = JSON.parse(JSON.stringify(room.game));
  const save = roller.saves.at(-1);
  assert.ok(save && save.code === code && save.data, 'player received a sealed save');
  assert.ok(!save.data.includes('Aftab') && !save.data.includes('turn'), 'the save is encrypted');

  // The server dies. A fresh one starts with no rooms.
  clients.forEach((c) => c.close());
  A.io.close(); A.server.close();
  A = await boot();
  const host2 = await mk(A.url, 'Aftab', host.token);
  const joe2 = await mk(A.url, 'Joe', joe.token);
  assert.strictEqual(host2.pid, host.pid, 'player ids are stable across restarts');
  assert.strictEqual((await joe2.call('room:join', { code })).ok, false, 'the room is gone');

  // Tampered and stolen saves are refused.
  const bad = save.data.slice(0, -4) + (save.data.endsWith('AAAA') ? 'BBBB' : 'AAAA');
  assert.strictEqual((await joe2.call('room:restore', { data: bad })).ok, false);
  const stranger = await mk(A.url, 'Stranger');
  assert.strictEqual((await stranger.call('room:restore', { data: save.data })).ok, false, 'only players of that game');

  const restored = await joe2.call('room:restore', { data: save.data });
  assert.ok(restored.ok, restored.error);
  assert.ok((await host2.call('room:join', { code })).ok, 'the others just rejoin');
  const g2 = A.rooms.get(code).game;
  assert.deepStrictEqual(g2.players.map((p) => [p.id, p.pos, p.money]), before.players.map((p) => [p.id, p.pos, p.money]));
  assert.deepStrictEqual(g2.owner, before.owner);
  assert.strictEqual(g2.turn.pid, before.turn.pid);
  // and play carries on
  const cur = g2.turn.pid === host2.pid ? host2 : joe2;
  const r = g2.turn.stage === 'buy' ? await cur.call('game:action', { type: 'buy' }) : { ok: true };
  assert.ok(r.ok, r.error);
});

test('crash-proofing: an error inside one game does not take the server down', async (t) => {
  const { server, io, rooms } = createApp();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); });
  const mk = async (name) => { const c = client(url); clients.push(c); await c.call('hello', { name }); return c; };
  const a = await mk('A');
  const b = await mk('B');
  const { code } = await a.call('room:create', { gameType: 'tycoon' });
  await b.call('room:join', { code });
  await a.call('room:start');
  // Corrupt the game so the per-second clock throws inside it.
  const orig = console.error;
  let logged = 0;
  console.error = () => { logged += 1; };
  rooms.get(code).game.turn = null;
  await new Promise((r) => setTimeout(r, 2300));
  console.error = orig;
  assert.ok(logged > 0, 'the error was logged');
  // The server is still alive and serving other rooms.
  const c = await mk('C');
  const other = await c.call('room:create', { gameType: 'imposter' });
  assert.ok(other.ok);
});

test('fail-safe: party games with hidden roles come back too (Imposter)', async (t) => {
  const boot = async () => {
    const app = createApp({ snapshotSecret: 'test-secret-2' });
    await new Promise((r) => app.server.listen(0, r));
    return { ...app, url: `http://localhost:${app.server.address().port}` };
  };
  const clients = [];
  let A = await boot();
  t.after(() => { clients.forEach((c) => c.close()); A.io.close(); A.server.close(); });
  const mk = async (url, name, token) => {
    const c = Client(url, { transports: ['websocket'], forceNew: true, auth: token ? { token, name } : undefined });
    c.call = (ev, payload) => new Promise((res) => c.emit(ev, payload || {}, res));
    clients.push(c);
    const hello = await c.call('hello', { name, token });
    c.token = hello.token; c.pid = hello.id;
    c.on('snapshot', (s) => { c.save = s; });
    return c;
  };
  const ps = [];
  for (const n of ['A', 'B', 'C', 'D']) ps.push(await mk(A.url, n));
  const { code } = await ps[0].call('room:create', { gameType: 'imposter' });
  for (const c of ps.slice(1)) await c.call('room:join', { code });
  assert.ok((await ps[0].call('room:start')).ok);
  await new Promise((r) => setTimeout(r, 1300));
  const before = JSON.parse(JSON.stringify(A.rooms.get(code).game));
  const save = ps[2].save;
  assert.ok(save);
  clients.forEach((c) => c.close());
  A.io.close(); A.server.close();
  await new Promise((r) => setTimeout(r, 400));
  A = await boot();
  const back = [];
  for (const [k, n] of ['A', 'B', 'C', 'D'].entries()) back.push(await mk(A.url, n, ps[k].token));
  assert.ok((await back[2].call('room:restore', { data: save.data })).ok);
  const g = A.rooms.get(code).game;
  assert.deepStrictEqual(Object.keys(g).sort(), Object.keys(before).sort());
  assert.deepStrictEqual(g.roles, before.roles, 'secret roles survive');
  assert.strictEqual(g.crewWord, before.crewWord);
  assert.strictEqual(g.imposterWord, before.imposterWord);
  assert.ok(g.endsAt > before.endsAt, 'the round timer moved forward by the downtime');
  assert.ok((await back[0].call('room:join', { code })).ok);
});

test('admin mode: password lock, lockout, live controls, and Surprise cards for every game', async (t) => {
  const cardsFile = require('path').join(require('os').tmpdir(), `admin-cards-${process.pid}.txt`);
  const { server, io, rooms } = createApp({ adminPassword: 'open-sesame', cardsFile });
  t.after(() => { try { require('fs').unlinkSync(cardsFile); } catch { /* already gone */ } });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); });
  const mk = async (name) => { const c = client(url); clients.push(c); await c.call('hello', { name }); return c; };
  const adm = client(url); clients.push(adm);
  await new Promise((r) => adm.on('connect', r));
  assert.strictEqual((await adm.call('admin:overview', { token: 'nope' })).ok, false, 'locked without logging in');
  const bad = await adm.call('admin:login', { password: 'guess' });
  assert.strictEqual(bad.ok, false);
  assert.match(bad.error, /Wrong password/);
  const good = await adm.call('admin:login', { password: 'open-sesame' });
  assert.ok(good.ok && good.token);
  const token = good.token;

  // a host with their own cards, and admin cards for everyone
  const host = await mk('Aftab');
  const joe = await mk('Joe');
  const { code } = await host.call('room:create', { gameType: 'tycoon' });
  await joe.call('room:join', { code });
  assert.ok((await host.call('room:settings', { option: { key: 'customCards', value: "Umair gave you a lift in his Prius | +50\nYara Yara UNC stole your court | -50" } })).ok);
  const saved = await adm.call('admin:cards', { token, text: 'You came 2nd in a beauty contest with 2 people | +50' });
  assert.strictEqual(saved.count, 1);
  assert.ok((await host.call('room:start')).ok);
  const deck = rooms.get(code).game.cards.map((c) => c.text);
  assert.ok(deck.includes('Umair gave you a lift in his Prius'), 'host cards in the deck');
  assert.ok(deck.includes('You came 2nd in a beauty contest with 2 people'), 'admin cards in the deck');
  assert.ok(deck.includes('Advance to Payday and collect $200.'), 'standard cards still there');

  // overview, announcement, end game, kick, close
  const ov = await adm.call('admin:overview', { token });
  assert.ok(ov.rooms.some((r) => r.code === code && r.players.length === 2));
  const heard = new Promise((r) => joe.once('announce', r));
  await adm.call('admin:announce', { token, text: 'Server update in 5 minutes' });
  assert.strictEqual((await heard).text, 'Server update in 5 minutes');
  assert.ok((await adm.call('admin:endGame', { token, code })).ok);
  assert.strictEqual(rooms.get(code).state, 'lobby');
  assert.ok((await adm.call('admin:kick', { token, code, id: rooms.get(code).players.find((p) => p.name === 'Joe').id })).ok);
  assert.strictEqual(rooms.get(code).players.length, 1);
  assert.ok((await adm.call('admin:closeRoom', { token, code })).ok);
  assert.ok(!rooms.has(code));

  // five wrong passwords lock the address out, even for the right one
  for (let k = 0; k < 5; k++) await adm.call('admin:login', { password: 'wrong' });
  const locked = await adm.call('admin:login', { password: 'open-sesame' });
  assert.strictEqual(locked.ok, false);
  assert.match(locked.error, /Too many/);
});

test('admin mode is off when no password is set', async (t) => {
  const { server, io } = createApp({ adminPassword: '' });
  await new Promise((r) => server.listen(0, r));
  const c = client(`http://localhost:${server.address().port}`);
  t.after(() => { c.close(); io.close(); server.close(); });
  const r = await c.call('admin:login', { password: '' });
  assert.strictEqual(r.ok, false);
  assert.match(r.error, /Admin mode is off/);
});

test('rejoining: stepping away keeps your seat; another device can take it back with the host\'s OK', async (t) => {
  const { server, io, rooms } = createApp();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); });
  const mk = async (name, token) => {
    const c = Client(url, { transports: ['websocket'], forceNew: true, auth: token ? { token, name } : undefined });
    c.call = (ev, payload) => new Promise((res) => c.emit(ev, payload || {}, res));
    clients.push(c);
    const h = await c.call('hello', { name, token });
    c.token = h.token; c.pid = h.id;
    return c;
  };
  const host = await mk('Aftab');
  const joe = await mk('Joe');
  const { code } = await host.call('room:create', { gameType: 'tycoon' });
  await joe.call('room:join', { code });
  await host.call('room:start');
  // back button mid-game: still a player, can come straight back
  await joe.call('room:stepAway');
  const g = rooms.get(code).game;
  assert.ok(!g.players.find((p) => p.id === joe.pid).bankrupt, 'stepping away does not retire you');
  assert.ok((await joe.call('room:join', { code })).ok, 'and you can rejoin');
  // Joe's phone dies; he comes back in another browser (new identity)
  joe.close();
  await new Promise((r) => setTimeout(r, 200));
  const joe2 = await mk('Joe');
  assert.match((await joe2.call('room:join', { code })).error, /in progress/);
  const seats = await joe2.call('room:seats', { code });
  assert.deepStrictEqual(seats.seats.map((s) => s.name), ['Joe']);
  const asked = new Promise((r) => host.once('seatRequest', r));
  const result = new Promise((r) => joe2.once('seatResult', r));
  assert.ok((await joe2.call('room:requestSeat', { code, seatId: seats.seats[0].id })).waiting);
  const req = await asked;
  await host.call('room:answerSeat', { reqId: req.reqId, yes: true });
  const res = await result;
  assert.ok(res.ok);
  assert.strictEqual(res.id, joe.pid, 'the new device is now Joe');
  assert.ok(rooms.get(code).players.find((p) => p.id === joe.pid).connected);
});

test('connection: opening the game in a second tab tells the first one', async (t) => {
  const { server, io } = createApp();
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); });
  const mk = async (name, token) => {
    const c = Client(url, { transports: ['websocket'], forceNew: true, auth: token ? { token, name } : undefined });
    c.call = (ev, payload) => new Promise((res) => c.emit(ev, payload || {}, res));
    clients.push(c);
    const h = await c.call('hello', { name, token });
    c.token = h.token;
    return c;
  };
  const a = await mk('Aftab');
  const { code } = await a.call('room:create', { gameType: 'tycoon' });
  const told = new Promise((r) => a.once('replaced', r));
  const a2 = await mk('Aftab', a.token);
  assert.ok((await a2.call('room:join', { code })).ok);
  assert.strictEqual((await told).code, code);
});

test('admin powers: pause/resume freezes timers, money/move/owner/houses edits, maintenance mode', async (t) => {
  const cardsFile = require('path').join(require('os').tmpdir(), `admin-cards2-${process.pid}.txt`);
  const { server, io, rooms } = createApp({ adminPassword: 'pw', cardsFile });
  await new Promise((r) => server.listen(0, r));
  const url = `http://localhost:${server.address().port}`;
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); io.close(); server.close(); try { require('fs').unlinkSync(cardsFile); } catch { /* none */ } });
  const mk = async (name) => { const c = client(url); clients.push(c); await c.call('hello', { name }); return c; };
  const adm = client(url); clients.push(adm);
  await new Promise((r) => adm.on('connect', r));
  const { token } = await adm.call('admin:login', { password: 'pw' });
  const a = await mk('Aftab');
  const b = await mk('Joe');
  const { code } = await a.call('room:create', { gameType: 'tycoon' });
  await b.call('room:join', { code });
  await a.call('room:start');
  const room = rooms.get(code);
  const g = room.game;
  const act = (action, extra = {}) => adm.call('admin:room', { token, code, action, ...extra });
  const pid = g.players[0].id;
  // pause: actions blocked, timers frozen; resume shifts them
  assert.ok((await act('pause')).ok);
  const cur = g.turn.pid === a.pid ? a : b;
  const blocked = await cur.call('game:action', { type: 'roll' });
  assert.match(blocked.error || '', /paused/);
  assert.ok((await act('resume')).ok);
  // edits
  const before = g.players[0].money;
  assert.ok((await act('money', { pid, delta: 250 })).ok);
  assert.strictEqual(g.players[0].money, before + 250);
  assert.ok((await act('move', { pid, space: 20 })).ok);
  assert.strictEqual(g.players[0].pos, 20);
  assert.ok((await act('owner', { space: 1, pid })).ok);
  assert.ok((await act('owner', { space: 3, pid })).ok);
  assert.ok((await act('houses', { space: 1, n: 3 })).ok);
  assert.strictEqual(g.houses[1], 3);
  assert.ok((await act('owner', { space: 3, pid: null })).ok, 'back to the bank');
  assert.strictEqual(g.houses[1], 0, 'set broken, buildings removed');
  assert.ok((await act('turn', { pid: g.players[1].id })).ok);
  assert.strictEqual(g.turn.pid, g.players[1].id);
  assert.ok((await act('overtime', { on: true })).ok);
  assert.ok(g.overtime);
  assert.ok(g.log.some((l) => /Admin gave \$250/.test(l.text)), 'edits show in the game log');
  const ov = await adm.call('admin:overview', { token });
  assert.ok(ov.rooms.find((r) => r.code === code).detail.players.length === 2);
  // maintenance mode blocks new games
  assert.ok((await adm.call('admin:maintenance', { token, on: true, message: 'Update in 5' })).ok);
  const c = await mk('Kabir');
  assert.match((await c.call('room:create', { gameType: 'tycoon' })).error, /Update in 5/);
  await adm.call('admin:maintenance', { token, on: false });
  assert.ok((await c.call('room:create', { gameType: 'tycoon' })).ok);
});

test('admin Surprise cards survive a server restart via the sealed copy in visitors\' browsers', async (t) => {
  const os = require('os'); const pth = require('path');
  const f1 = pth.join(os.tmpdir(), `cfg1-${process.pid}.txt`);
  const f2 = pth.join(os.tmpdir(), `cfg2-${process.pid}.txt`);
  let A = createApp({ adminPassword: 'pw', snapshotSecret: 'cfg', cardsFile: f1 });
  await new Promise((r) => A.server.listen(0, r));
  const clients = [];
  t.after(() => { clients.forEach((c) => c.close()); A.io.close(); A.server.close(); [f1, f2].forEach((f) => { try { require('fs').unlinkSync(f); } catch { /* none */ } }); });
  const url = () => `http://localhost:${A.server.address().port}`;
  const adm = client(url()); clients.push(adm);
  const visitor = client(url()); clients.push(visitor);
  const saved = new Promise((r) => visitor.on('config:save', r));
  await new Promise((r) => adm.on('connect', r));
  const { token } = await adm.call('admin:login', { password: 'pw' });
  await adm.call('admin:cards', { token, text: 'M4 sues you for Popeyes | -50' });
  const cfg = await saved;
  // restart with an empty disk
  clients.forEach((c) => c.close()); A.io.close(); A.server.close();
  A = createApp({ adminPassword: 'pw', snapshotSecret: 'cfg', cardsFile: f2 });
  await new Promise((r) => A.server.listen(0, r));
  const back = client(url()); clients.push(back);
  await new Promise((r) => back.on('connect', r));
  back.emit('config:restore', { data: cfg.data });
  await new Promise((r) => setTimeout(r, 200));
  const adm2 = client(url()); clients.push(adm2);
  await new Promise((r) => adm2.on('connect', r));
  const { token: t2 } = await adm2.call('admin:login', { password: 'pw' });
  const ov = await adm2.call('admin:overview', { token: t2 });
  assert.strictEqual(ov.cards, 'M4 sues you for Popeyes | -50');
});
