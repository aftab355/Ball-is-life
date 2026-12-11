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
