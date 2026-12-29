// Multiplayer soak test for Last Card (run: node scripts/simulate-lastcard.js [rooms=12] [restart=1500] [port=3191]).
// A real server and real sockets: public lobbies found through the homepage list, both rule sets, 2-10 players,
// illegal moves, racing "catch" calls, dropped connections, leavers, and a server restart in the middle.
'use strict';
const { io: Client } = require('socket.io-client');
const { createApp } = require('../server');

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const ROOMS = Number(args.rooms || 12);
const RESTART_AFTER = Number(args.restart || 1500); // moves
const PORT = Number(args.port || 3191);
const URL = `http://localhost:${PORT}`;
const LIMIT_MS = Number(args.limit || 60) * 1000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rnd = (n) => Math.floor(Math.random() * n);
const pick = (a) => a[rnd(a.length)];

const problems = [];
const stats = { moves: 0, illegal: 0, catches: 0, drops: 0, leaves: 0, restored: 0, finished: 0, knockouts: 0 };
const fail = (msg) => { if (problems.length < 20) problems.push(msg); };
const realError = console.error;
console.error = (...a) => { fail(`server error: ${a.map((x) => (x && x.stack) || x).join(' ')}`); };

function serve() {
  const app = createApp({ snapshotSecret: 'sim' });
  return new Promise((r) => app.server.listen(PORT, () => r(app)));
}

class Player {
  constructor(name) { this.name = name; this.token = null; this.code = null; this.room = null; this.save = null; this.lobbies = []; this.connect(); }

  connect() {
    this.s = Client(URL, { transports: ['websocket'], forceNew: true, reconnection: false, auth: { token: this.token || undefined, name: this.name } });
    this.s.on('room', (r) => { this.room = r; });
    this.s.on('lobbies', (l) => { this.lobbies = l; });
    this.s.on('snapshot', (x) => { this.save = x; });
  }

  call(ev, payload) {
    return new Promise((res) => this.s.timeout(5000).emit(ev, payload || {}, (err, r) => res(err ? { ok: false, error: 'timeout' } : r)));
  }

  async hello() { const r = await this.call('hello', { token: this.token, name: this.name }); this.token = r.token; this.id = r.id; }

  async back() {
    this.connect();
    await this.hello();
    const save = this.save;
    let r = await this.call('room:join', { code: this.code, rev: save ? save.rev : undefined });
    if ((!r.ok || r.newerSave) && save) { r = await this.call('room:restore', { data: save.data }); if (r.ok) stats.restored += 1; }
    return r;
  }
}

let app;
let restarting = false;
const deckSize = (mode) => (mode === 'normal' ? 108 : 168);

function checkRoom(t) {
  const room = app.rooms.get(t.code);
  const s = room && room.game;
  if (!s) return;
  const cards = [...s.draw, ...s.discard, ...s.setAside, ...Object.values(s.hands).flat()];
  if (cards.length !== deckSize(s.mode, t.size)) fail(`${t.code}: ${cards.length} cards in play`);
  if (new Set(cards.map((c) => c.id)).size !== cards.length) fail(`${t.code}: duplicate card`);
  if (!s.over && !s.seats.includes(s.turn)) fail(`${t.code}: turn belongs to someone who is out`);
  if (s.mode === 'nomercy' && s.seats.some((id) => s.hands[id].length >= 25)) fail(`${t.code}: 25+ cards but still in`);
  for (const p of t.players) {
    const v = p.room && p.room.view;
    if (v && JSON.stringify(v).includes('"hands"')) fail(`${t.code}: hands leaked`);
  }
}

async function playTable(t) {
  let idle = 0;
  let last = -1;
  while (!t.done) {
    if (restarting) { await sleep(20); continue; }
    const room = app.rooms.get(t.code);
    if (!room) { fail(`${t.code}: room vanished`); return; }
    const s = room.game;
    if (s && s.over) {
      stats.finished += 1;
      stats.knockouts += Object.values(s.out).filter((x) => x === 'mercy').length;
      await sleep(60);
      for (const p of t.players) if (p.s.connected && !(p.room.view && p.room.view.winner === s.winner)) fail(`${t.code}: ${p.name} doesn't see the winner`);
      return;
    }
    const p = t.players.find((x) => x.id === s.turn);
    // Someone offline: age the game's own timer (not the real clock, which sockets rely on) and let the server play on.
    if (!p || !p.s.connected) { if (s.awaySince) s.awaySince -= 13000; await sleep(50); } else {
      const v = p.room && p.room.view;
      if (v && v.myTurn) {
        const dice = rnd(100);
        if (dice < 4) { const o = pick(t.players); if (o !== p && o.s.connected && (await o.call('game:action', { type: 'draw' })).ok) fail(`${t.code}: played out of turn`); stats.illegal += 1; }
        if (dice === 5) { const junk = pick([{ type: 'play', card: 9999 }, { type: 'swap', target: p.id }, { type: 'color', color: 'pink' }, { type: 'nope' }, {}]); if ((await p.call('game:action', junk)).ok) fail(`${t.code}: accepted ${JSON.stringify(junk)}`); stats.illegal += 1; }
        if (v.canCall && rnd(2)) await p.call('game:action', { type: 'call' });
        const color = pick(['r', 'y', 'g', 'b']);
        const act = v.phase === 'swap' ? { type: 'swap', target: pick(v.seats.filter((x) => !x.out && x.id !== p.id)).id }
          : v.phase === 'roulette' ? { type: 'color', color }
            : v.playable.length ? { type: 'play', card: pick(v.playable), color } : v.canDraw ? { type: 'draw' } : null;
        if (!act) fail(`${t.code}: ${p.name} has no legal move`);
        else {
          const r = await p.call('game:action', act);
          if (r.ok) stats.moves += 1;
          else if (!restarting && /went wrong|don't have/.test(r.error)) fail(`${t.code}: ${r.error}`);
        }
        // Everyone races to catch; only one may land.
        const g = app.rooms.get(t.code) && app.rooms.get(t.code).game;
        if (g && g.catchable.length && rnd(2)) {
          const target = g.catchable[0];
          const res = await Promise.all(t.players.filter((x) => x.id !== target && x.s.connected).map((x) => x.call('game:action', { type: 'catch', target })));
          const n = res.filter((x) => x.ok).length;
          if (n > 1) fail(`${t.code}: caught ${n} times`);
          stats.catches += n;
        }
      } else await sleep(5);
    }
    if (restarting) continue;
    checkRoom(t);
    if (rnd(100) < 1) {
      const d = pick(t.players);
      if (d.s.connected) {
        stats.drops += 1;
        d.s.close();
        // back after a moment, or after long enough that their turn gets played for them
        d.backAt = Date.now() + pick([100, 400, 2500]);
      }
    }
    for (const d of t.players) if (!d.s.connected && d.backAt && Date.now() > d.backAt) { d.backAt = 0; const r = await d.back(); if (!r.ok) fail(`${t.code}: ${d.name} couldn't reconnect: ${r.error}`); }
    if (t.players.length > 3 && rnd(1000) < 2) {
      const l = pick(t.players);
      if (l.s.connected) { stats.leaves += 1; await l.call('room:leave'); l.s.close(); t.players = t.players.filter((x) => x !== l); }
    }
    const now = app.rooms.get(t.code) && app.rooms.get(t.code).game;
    idle = now && now.fxN === last ? idle + 1 : 0;
    last = now && now.fxN;
    if (idle > 1500) { fail(`${t.code}: stuck (${now.phase}, turn ${now.turn})`); return; }
  }
}

(async () => {
  const t0 = Date.now();
  setTimeout(() => {
    realError('Timed out', stats, problems, [...app.rooms.values()].filter((r) => r.state === 'playing').map((r) => `${r.code} ${r.game.mode} ${r.game.phase} seats=${r.game.seats.length} fx=${r.game.fxN}`));
    process.exit(1);
  }, LIMIT_MS).unref();
  app = await serve();
  const watcher = new Player('Watcher');
  await watcher.hello();
  await watcher.call('lobbies:subscribe');

  const tables = [];
  for (let i = 0; i < ROOMS; i++) {
    const mode = i % 2 ? 'normal' : 'nomercy';
    const size = 2 + (i % (mode === 'normal' ? 9 : 5));
    const host = new Player(`Host${i}`);
    await host.hello();
    const made = await host.call('room:create', { name: `Table ${i}`, gameType: 'lastcard', isPublic: true, maxPlayers: size });
    host.code = made.code;
    await host.call('room:settings', { option: { key: 'mode', value: mode } });
    // Guests find the table in the public list, and all try to join at once, with one too many.
    for (let w = 0; w < 50 && !watcher.lobbies.some((l) => l.code === made.code); w++) await sleep(20);
    const listed = watcher.lobbies.find((l) => l.name === `Table ${i}`);
    if (!listed) { fail(`Table ${i} is missing from the public list`); continue; }
    const guests = Array.from({ length: size }, (_, k) => new Player(`P${i}-${k}`));
    await Promise.all(guests.map((g) => g.hello()));
    const joins = await Promise.all(guests.map((g) => g.call('room:join', { code: listed.code })));
    if (joins.filter((j) => j.ok).length !== size - 1) fail(`Table ${i}: ${joins.filter((j) => j.ok).length} guests got ${size - 1} seats`);
    guests.forEach((g, k) => { if (joins[k].ok) g.code = made.code; else g.s.close(); });
    const players = [host, ...guests.filter((g, k) => joins[k].ok)];
    const start = await host.call('room:start');
    if (!start.ok) fail(`Table ${i}: ${start.error}`);
    const late = new Player('Late');
    await late.hello();
    if ((await late.call('room:join', { code: made.code })).ok) fail(`Table ${i}: joined a running game`);
    late.s.close();
    tables.push({ code: made.code, size, mode, players });
  }

  const runs = Promise.all(tables.map(playTable));
  let finished = false;
  runs.then(() => { finished = true; });
  while (!finished && stats.moves < RESTART_AFTER) await sleep(20);
  if (!finished) {
    restarting = true;
    await sleep(300); // let moves in flight settle
    const live = tables.filter((t) => app.rooms.get(t.code) && !app.rooms.get(t.code).game.over);
    const expected = live.map((t) => app.rooms.get(t.code).game.fxN);
    app.prepareForShutdown();
    await sleep(200);
    app.io.close();
    await new Promise((r) => { app.server.close(r); });
    app = await serve();
    for (const [i, t] of live.entries()) {
      // Stalest save first (the worst case). Someone who never got a save has to wait for the others.
      const order = t.players.slice().sort((a, b) => (a.save ? a.save.rev : 1e9) - (b.save ? b.save.rev : 1e9));
      for (const p of order) { p.s.close(); const r = await p.back(); if (!r.ok) fail(`${t.code}: ${p.name} couldn't return after the restart: ${r.error}`); }
      const room = app.rooms.get(t.code);
      if (!room || room.game.fxN !== expected[i]) fail(`${t.code}: the restart lost progress`);
    }
    stats.restartedTables = live.length;
    restarting = false;
  }
  await runs;
  console.log(`${tables.length} public tables, ${tables.reduce((n, t) => n + t.size, 0)} players, ${((Date.now() - t0) / 1000).toFixed(0)}s`, stats);
  if (stats.finished !== tables.length) fail(`only ${stats.finished} of ${tables.length} games finished`);
  console.log(problems.length ? `PROBLEMS:\n${problems.join('\n')}` : 'No problems found.');
  process.exit(problems.length ? 1 : 0);
})();
