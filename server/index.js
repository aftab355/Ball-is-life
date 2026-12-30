'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const zlib = require('zlib');
const express = require('express');
const { Server } = require('socket.io');
const games = require('./games');
const { GameError, cleanText } = require('./games/util');

const LOBBY_GRACE_MS = 30 * 1000; // drop a disconnected player from a lobby after this
const EMPTY_ROOM_MS = 5 * 60 * 1000; // delete a lobby with nobody connected after this
const EMPTY_GAME_MS = 3 * 60 * 60 * 1000; // a game in progress waits much longer (everyone's phone locked during a break)
const SNAP_MAX_AGE = 24 * 60 * 60 * 1000; // saved games older than this can't be restored
const MAX_ROOMS = 500;
// Changes on every deploy, so open tabs can tell they are running old code and reload.
const BUILD = process.env.RENDER_GIT_COMMIT || String(Date.now());

function createApp(opts = {}) {
  // Saved games are encrypted with this key, so players can't read hidden info (roles, the deck) or edit them.
  // Set SNAPSHOT_SECRET on the host so saves survive restarts and deploys.
  const secret = opts.snapshotSecret || process.env.SNAPSHOT_SECRET || process.env.RENDER_SERVICE_ID || crypto.randomBytes(32).toString('hex');
  const SNAP_KEY = crypto.createHash('sha256').update(`snapshot:${secret}`).digest();
  const app = express();
  const server = http.createServer(app);
  // Heartbeat every 10 s, so a phone that vanished (locked, lost signal) is noticed in ~25 s, not ~45 s.
  const io = new Server(server, { maxHttpBufferSize: 1e5, pingInterval: 10000, pingTimeout: 15000 });

  app.use(express.static(path.join(__dirname, '..', 'public')));
  // Three.js for the 3D Tycoon Town board, served from the installed package.
  app.use('/vendor/three', express.static(path.join(__dirname, '..', 'node_modules', 'three'), { maxAge: '7d' }));
  // Fredoka (SIL Open Font License) for the game's UI.
  app.use('/vendor/fonts', express.static(path.join(__dirname, '..', 'node_modules', '@fontsource', 'montserrat', 'files'), { maxAge: '30d' }));
  app.get('/api/games', (_req, res) => res.json(games.catalog));
  app.get('/api/tycoon/board', (_req, res) => res.json(games.byId.tycoon.BOARD));
  app.get('/healthz', (_req, res) => res.send('ok'));

  /** token (secret, kept by the client) -> public player id */
  const identities = new Map();
  /** code -> room */
  const rooms = new Map();
  /** public player id -> room code */
  const playerRoom = new Map();

  // ---------- helpers ----------
  const newId = () => crypto.randomBytes(8).toString('hex');
  // A player's public id is derived from their secret token, so it stays the same after a server restart
  // (and a restored game still knows who is who).
  const idFor = (token) => crypto.createHash('sha256').update(`player:${token}`).digest('hex').slice(0, 16);

  // Run fn, logging instead of crashing: one broken game must never take the whole server (and every
  // other room) down with it.
  function safe(label, fn) {
    try { return fn(); } catch (err) { console.error(`[${label}]`, err); return undefined; }
  }

  // ---------- admin mode ----------
  // A password-locked control panel at /admin. The password comes from the ADMIN_PASSWORD environment
  // variable (never stored in the code). Sessions last 12 hours; 5 wrong tries lock that address out
  // for 15 minutes.
  const ADMIN_PASSWORD = opts.adminPassword !== undefined ? opts.adminPassword : process.env.ADMIN_PASSWORD || '';
  const adminSessions = new Map(); // token -> expiry
  const adminFails = new Map(); // address -> { count, until }
  const CARDS_FILE = opts.cardsFile || path.join(__dirname, '..', 'data', 'admin-cards.txt');
  let adminCards = '';
  let adminCardsAt = 0; // when the cards were last changed, so the newest copy always wins
  try { adminCards = require('fs').readFileSync(CARDS_FILE, 'utf8'); adminCardsAt = require('fs').statSync(CARDS_FILE).mtimeMs; } catch { /* none saved yet */ }
  // The card list also lives in every visitor's browser as a sealed copy, so a restart (which wipes the
  // free server's disk) doesn't lose it: the first browser back hands it over.
  const sealedConfig = () => (adminCardsAt ? seal({ type: 'config', adminCards, at: adminCardsAt }) : null);
  function setAdminCards(text, at) {
    adminCards = String(text || '').slice(0, 6000);
    adminCardsAt = at;
    try { require('fs').mkdirSync(path.dirname(CARDS_FILE), { recursive: true }); require('fs').writeFileSync(CARDS_FILE, adminCards); } catch (err) { console.error('[admin cards]', err.message); }
    const data = sealedConfig();
    if (data) io.emit('config:save', { data });
  }
  const startedAt = Date.now();
  let maintenance = ''; // when set, new games can't be started (e.g. right before an update)
  const sha = (x) => crypto.createHash('sha256').update(String(x)).digest();
  function adminLogin(password, addr) {
    if (!ADMIN_PASSWORD) throw new GameError('Admin mode is off. Set ADMIN_PASSWORD in the server\'s environment variables to turn it on.');
    const now = Date.now();
    let f = adminFails.get(addr);
    if (f && f.until > now) throw new GameError('Too many wrong passwords. Try again in 15 minutes.');
    // failures count within a 15-minute window; an expired lock or window starts afresh
    if (!f || (f.until && f.until <= now) || now - f.first > 15 * 60 * 1000) f = { count: 0, first: now, until: 0 };
    if (!crypto.timingSafeEqual(sha(password), sha(ADMIN_PASSWORD))) {
      f.count += 1;
      if (f.count >= 5) f.until = now + 15 * 60 * 1000;
      adminFails.set(addr, f);
      throw new GameError('Wrong password.');
    }
    adminFails.delete(addr);
    const token = crypto.randomBytes(32).toString('hex');
    adminSessions.set(token, Date.now() + 12 * 60 * 60 * 1000);
    return token;
  }
  function requireAdmin(token) {
    const exp = typeof token === 'string' && adminSessions.get(token);
    if (!exp || exp < Date.now()) { adminSessions.delete(token); throw new GameError('Please log in again.'); }
  }
  function adminOverview() {
    return {
      uptimeMin: Math.round((Date.now() - startedAt) / 60000),
      memoryMb: Math.round(process.memoryUsage().rss / 1e6),
      cards: adminCards,
      maintenance,
      rooms: [...rooms.values()].sort((a, b) => b.createdAt - a.createdAt).map((r) => ({
        code: r.code, name: r.name, game: games.byId[r.gameType].name, emoji: games.byId[r.gameType].emoji, state: r.state,
        isPublic: r.isPublic, createdAt: r.createdAt, restored: !!r.restored, paused: !!r.pausedAt,
        detail: r.game && games.byId[r.gameType].adminView ? safe('adminView', () => games.byId[r.gameType].adminView(r.game)) : null,
        players: r.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, bot: p.bot || null, host: p.id === r.hostId })),
      })),
    };
  }

  // ---------- saved games (the fail-safe) ----------
  function seal(obj) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', SNAP_KEY, iv);
    const body = Buffer.concat([c.update(zlib.deflateRawSync(Buffer.from(JSON.stringify(obj)))), c.final()]);
    return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
  }
  function unseal(str) {
    const buf = Buffer.from(String(str || ''), 'base64');
    if (buf.length < 29) throw new Error('too short');
    const d = crypto.createDecipheriv('aes-256-gcm', SNAP_KEY, buf.subarray(0, 12));
    d.setAuthTag(buf.subarray(12, 28));
    const plain = Buffer.concat([d.update(buf.subarray(28)), d.final()]);
    return JSON.parse(zlib.inflateRawSync(plain, { maxOutputLength: 4e6 }).toString());
  }
  function snapshotOf(room) {
    return {
      v: 1, at: Date.now(), rev: room.rev || 0,
      code: room.code, name: room.name, gameType: room.gameType, minutes: room.minutes, options: room.options,
      isPublic: room.isPublic, maxPlayers: room.maxPlayers, hostId: room.hostId, createdAt: room.createdAt,
      players: room.players.map((p) => ({ id: p.id, name: p.name, bot: p.bot || null, piece: p.piece || null })),
      allNames: room.allNames, gameIds: room.gameIds, state: room.state, game: room.game,
      claims: room.claims || {},
    };
  }
  // After every change, each player's browser gets an up-to-date sealed save (at most once a second).
  function scheduleSnapshot(room) {
    if (!room.game || (room.state !== 'playing' && room.state !== 'ended')) return;
    room.rev = (room.rev || 0) + 1;
    if (room.snapTimer) return;
    room.snapTimer = setTimeout(() => { room.snapTimer = null; safe(`snapshot ${room.code}`, () => sendSnapshot(room)); }, 1000);
    room.snapTimer.unref();
  }
  function sendSnapshot(room) {
    if (rooms.get(room.code) !== room || !room.game) return;
    const data = seal(snapshotOf(room));
    for (const p of room.players) if (!p.bot && p.connected && p.socketId) io.to(p.socketId).emit('snapshot', { code: room.code, rev: room.rev, data });
  }
  function flushSnapshots() {
    for (const room of rooms.values()) {
      if (!room.snapTimer) continue;
      clearTimeout(room.snapTimer);
      room.snapTimer = null;
      safe(`snapshot ${room.code}`, () => sendSnapshot(room));
    }
  }
  // Timestamps in a restored game move forward by the downtime, so timers resume where they were.
  function shiftTimes(obj, gap, depth = 0) {
    if (!obj || typeof obj !== 'object' || depth > 6) return;
    for (const k of Object.keys(obj)) {
      const v = obj[k];
      if (typeof v === 'number' && v > 1e12 && /(At|By|Since|Until|deadline)$/.test(k)) obj[k] = v + gap;
      else if (v && typeof v === 'object') shiftTimes(v, gap, depth + 1);
    }
  }
  function applySnapshot(room, snap) {
    const g = games.byId[snap.gameType];
    const gap = Math.max(0, Date.now() - snap.at);
    room.game = snap.game;
    if (g.restore) g.restore(room.game, Date.now(), gap); else shiftTimes(room.game, gap);
    room.gameIds = snap.gameIds;
    room.state = snap.state;
    room.rev = snap.rev;
    room.restoredRev = snap.rev;
    room.moved = false; // set once anything happens after the restore
    room.botWait = Date.now() + 2000;
  }
  // The first player back after a restart may have had an old save (a phone that was asleep). Until someone
  // moves, a newer save from another player replaces it.
  const canUpgrade = (room, rev) => !!room.restored && !room.moved && Number(rev) > room.restoredRev;
  function roomFromSnapshot(snap) {
    const room = {
      code: snap.code, name: snap.name, gameType: snap.gameType, minutes: snap.minutes, options: snap.options,
      isPublic: snap.isPublic, maxPlayers: snap.maxPlayers, hostId: snap.hostId, createdAt: snap.createdAt,
      players: snap.players.map((p) => ({ id: p.id, name: p.name, connected: !!p.bot, socketId: null, piece: p.piece || null, ...(p.bot ? { bot: p.bot } : {}) })),
      allNames: snap.allNames || {}, gameIds: [], state: 'lobby', game: null, restored: true,
      claims: snap.claims || {},
    };
    for (const [tok, id] of Object.entries(room.claims)) identities.set(tok, id);
    applySnapshot(room, snap);
    for (const p of room.players) {
      const prev = playerRoom.get(p.id);
      if (!p.bot && !(prev && rooms.has(prev))) playerRoom.set(p.id, room.code);
    }
    return room;
  }

  function newCode() {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
    for (;;) {
      let c = '';
      for (let i = 0; i < 4; i++) c += alphabet[crypto.randomInt(alphabet.length)];
      if (!rooms.has(c)) return c;
    }
  }

  const player = (room, id) => room.players.find((p) => p.id === id);
  const connectedPlayers = (room) => room.players.filter((p) => p.connected);
  // AI players are always "connected" but never keep a room alive or become host.
  const connectedHumans = (room) => room.players.filter((p) => p.connected && !p.bot);
  // the characters first; the other pieces only when more than 4 people play
  const CHARACTERS = ['dwarf', 'rogue', 'car', 'queen', 'hermes'];
  const PIECES = [...CHARACTERS, 'bust', 'balloon', 'rocket', 'racquet', 'crown', 'sailboat', 'diamond', 'ufo', 'icecream'];
  const freePiece = (room) => PIECES.slice(0, room.players.length >= 4 ? PIECES.length : CHARACTERS.length).find((k) => !room.players.some((p) => p.piece === k)) || null;
  const BOT_NAMES = ['Captain Coco', 'Señor Mango', 'Lady Lagoon', 'Baron Breeze', 'Tiki Tom', 'Duchess Dune', 'Sir Seashell', 'Madame Marina'];

  function ctxFor(room) {
    return {
      hostId: room.hostId,
      now: Date.now(),
      present: new Set(connectedPlayers(room).map((p) => p.id)),
      name: (id) => (room.allNames[id] || 'Someone'),
    };
  }

  function publicLobby(room) {
    const g = games.byId[room.gameType];
    const host = player(room, room.hostId);
    return {
      code: room.code,
      name: room.name,
      game: { id: g.id, name: g.name, emoji: g.emoji, minPlayers: g.minPlayers, ownPage: g.ownPage || null },
      players: room.players.length,
      maxPlayers: room.maxPlayers,
      state: room.state,
      host: host ? host.name : '',
      createdAt: room.createdAt,
    };
  }

  let lobbyTimer = null;
  function broadcastLobbies() {
    if (lobbyTimer) return;
    lobbyTimer = setTimeout(() => {
      lobbyTimer = null;
      io.to('home').emit('lobbies', listLobbies());
    }, 150);
  }
  function listLobbies() {
    return [...rooms.values()]
      .filter((r) => r.isPublic && connectedPlayers(r).length > 0)
      .sort((a, b) => (a.state === 'lobby' ? 0 : 1) - (b.state === 'lobby' ? 0 : 1) || b.createdAt - a.createdAt)
      .map(publicLobby);
  }

  function sendRoom(room) {
    const g = games.byId[room.gameType];
    const ctx = ctxFor(room);
    const base = {
      code: room.code,
      name: room.name,
      isPublic: room.isPublic,
      maxPlayers: room.maxPlayers,
      hostId: room.hostId,
      state: room.state,
      gameType: room.gameType,
      minutes: room.minutes,
      game: { id: g.id, name: g.name, emoji: g.emoji, description: g.description, minPlayers: g.minPlayers, maxPlayers: g.maxPlayers, timer: g.timer || null, options: g.options || [] },
      players: room.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, inGame: room.gameIds.includes(p.id), bot: p.bot || null, piece: p.piece || null })),
      botsAllowed: !!g.supportsBots,
      paused: !!room.pausedAt,
      names: room.allNames,
    };
    for (const p of room.players) {
      if (!p.connected || !p.socketId) continue;
      let view = null;
      if (room.game && room.gameIds.includes(p.id)) view = g.view(room.game, p.id, ctx);
      io.to(p.socketId).emit('room', { ...base, options: games.publicOptions(g, room.options, p.id === room.hostId), you: p.id, view });
    }
    broadcastLobbies();
    scheduleSnapshot(room);
  }

  function systemMessage(room, text) {
    io.to('room:' + room.code).emit('chat', { system: true, text, at: Date.now() });
  }

  function afterGameChange(room) {
    const g = games.byId[room.gameType];
    if (room.game) {
      g.check(room.game, ctxFor(room));
      if (room.game.over && room.state !== 'ended') room.state = 'ended';
    }
    sendRoom(room);
  }

  function ensureHost(room) {
    const h = player(room, room.hostId);
    if (h && h.connected && !h.bot) return;
    const next = connectedHumans(room)[0] || room.players.find((p) => !p.bot);
    if (next && next.id !== room.hostId) {
      room.hostId = next.id;
      systemMessage(room, `${next.name} is now the host.`);
    }
  }

  function removePlayer(room, id, reason) {
    const p = player(room, id);
    if (!p) return;
    clearTimeout(p.dropTimer);
    room.players = room.players.filter((x) => x.id !== id);
    room.moved = true;
    playerRoom.delete(id);
    if (p.socketId) {
      const s = io.sockets.sockets.get(p.socketId);
      if (s) s.leave('room:' + room.code);
    }
    if (!room.players.some((x) => !x.bot)) {
      deleteRoom(room);
      return;
    }
    // Tell the game, so it stops waiting for someone who's gone (e.g. their streets go back to the bank).
    const g = games.byId[room.gameType];
    if (room.game && room.state === 'playing' && room.gameIds.includes(id) && g.playerLeft) {
      safe('playerLeft', () => g.playerLeft(room.game, id, ctxFor(room)));
      if (room.game.over) room.state = 'ended';
    }
    systemMessage(room, `${p.name} ${reason || 'left'}.`);
    ensureHost(room);
    afterGameChange(room);
  }

  function deleteRoom(room) {
    clearTimeout(room.emptyTimer);
    clearTimeout(room.snapTimer);
    for (const p of room.players) { clearTimeout(p.dropTimer); playerRoom.delete(p.id); }
    rooms.delete(room.code);
    broadcastLobbies();
  }

  function scheduleEmptyCheck(room) {
    clearTimeout(room.emptyTimer);
    if (connectedHumans(room).length) return;
    room.emptyTimer = setTimeout(() => safe('empty room', () => {
      if (rooms.get(room.code) === room && !connectedHumans(room).length) deleteRoom(room);
    }), room.state === 'lobby' ? EMPTY_ROOM_MS : EMPTY_GAME_MS);
    room.emptyTimer.unref();
  }

  function joinRoom(socket, room) {
    const id = socket.data.id;
    const existing = player(room, id);
    if (existing) {
      // The same player opened the game somewhere else: tell the old tab instead of leaving it silently frozen.
      if (existing.socketId && existing.socketId !== socket.id) {
        const old = io.sockets.sockets.get(existing.socketId);
        if (old) { old.emit('replaced', { code: room.code }); old.leave('room:' + room.code); }
      }
      clearTimeout(existing.dropTimer);
      existing.connected = true;
      existing.socketId = socket.id;
      existing.name = socket.data.name;
    } else {
      if (room.state !== 'lobby') throw new GameError('That game is already in progress. Wait for it to finish.');
      if (room.players.length >= room.maxPlayers) throw new GameError('That lobby is full.');
      // A player can only be in one room at a time.
      const prev = playerRoom.get(id);
      if (prev && prev !== room.code && rooms.has(prev)) removePlayer(rooms.get(prev), id, 'left');
      room.players.push({ id, name: socket.data.name, connected: true, socketId: socket.id });
      room.allNames[id] = socket.data.name;
      systemMessage(room, `${socket.data.name} joined.`);
    }
    playerRoom.set(id, room.code);
    socket.join('room:' + room.code);
    clearTimeout(room.emptyTimer);
    ensureHost(room);
    afterGameChange(room);
  }

  const seatRequests = new Map();
  function grantSeat(reqId) {
    const r = seatRequests.get(reqId);
    seatRequests.delete(reqId);
    const room = r && rooms.get(r.code);
    const seat = room && player(room, r.seatId);
    const sock = r && io.sockets.sockets.get(r.socketId);
    if (!seat || !sock) return;
    identities.set(r.token, seat.id);
    room.claims = room.claims || {};
    room.claims[r.token] = seat.id;
    sock.data.id = seat.id;
    systemMessage(room, `${r.name} took back ${seat.name}'s seat.`);
    joinRoom(sock, room);
    sock.emit('seatResult', { ok: true, id: seat.id, code: room.code });
  }

  function currentRoom(socket) {
    const code = playerRoom.get(socket.data.id);
    const room = code && rooms.get(code);
    if (!room) throw new GameError('You are not in a room.');
    return room;
  }

  function requireHost(room, socket) {
    if (room.hostId !== socket.data.id) throw new GameError('Only the host can do that.');
  }

  // ---------- timers ----------
  const tickInterval = setInterval(() => {
    for (const room of rooms.values()) {
      if (room.state !== 'playing' || !room.game || room.pausedAt) continue;
      const g = games.byId[room.gameType];
      safe(`tick ${room.code} ${room.gameType}`, () => {
        if (g.tick && g.tick(room.game, ctxFor(room))) { room.moved = true; afterGameChange(room); }
        if (g.botAct) runBots(room, g);
      });
    }
  }, 1000);

  // Let one AI player act per room per tick, pausing between moves so humans can follow.
  function runBots(room, g) {
    const now = Date.now();
    if (now < (room.botWait || 0) || room.game.over) return;
    const bots = room.players.filter((p) => p.bot && room.gameIds.includes(p.id));
    for (const b of bots.sort(() => Math.random() - 0.5)) {
      let act = null;
      try { act = g.botAct(room.game, b.id, ctxFor(room), b.bot); } catch (err) { console.error(`[bot ${room.code}]`, err); }
      if (!act) continue;
      try {
        g.action(room.game, b.id, act, ctxFor(room));
      } catch (err) {
        if (!(err instanceof GameError)) console.error(err);
        room.botWait = now + 1500;
        return;
      }
      room.moved = true;
      room.botWait = now + g.botPause(room.game, act);
      afterGameChange(room);
      return;
    }
  }
  tickInterval.unref();

  // ---------- sockets ----------
  io.on('connection', (socket) => {
    // round-trip check for the connection-quality indicator
    socket.on('net:ping', (cb) => { if (typeof cb === 'function') cb(Date.now()); });
    // Identify returning players as they connect (token sent with the connection), so actions that
    // were queued while offline are accepted on reconnect, before 'hello' is even processed.
    const auth = socket.handshake.auth || {};
    if (typeof auth.token === 'string' && auth.token.length >= 16 && auth.token.length <= 64) {
      if (!identities.has(auth.token)) identities.set(auth.token, idFor(auth.token));
      socket.data.id = identities.get(auth.token);
      socket.data.token = auth.token;
      socket.data.name = cleanText(auth.name, 20) || 'Player';
    }
    { const cfg = sealedConfig(); if (cfg) socket.emit('config:save', { data: cfg }); }
    socket.on('config:restore', ({ data } = {}) => {
      try {
        const cfg = unseal(data);
        if (cfg && cfg.type === 'config' && Number(cfg.at) > adminCardsAt) {
          setAdminCards(cfg.adminCards, Number(cfg.at));
          console.log('Restored the admin Surprise cards from a visitor\'s saved copy');
        }
      } catch { /* not ours or tampered with: ignore */ }
    });
    // Wrap a handler so errors come back through the ack instead of crashing.
    const on = (event, fn) => socket.on(event, (payload, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try {
        if (event !== 'hello' && !socket.data.id) throw new GameError('Say hello first.');
        const result = fn(payload || {});
        reply({ ok: true, ...(result || {}) });
      } catch (err) {
        if (!(err instanceof GameError)) console.error(err);
        reply({ ok: false, error: err instanceof GameError ? err.message : 'Something went wrong.' });
      }
    });

    on('hello', ({ token, name }) => {
      let t = typeof token === 'string' && token.length >= 16 && token.length <= 64 ? token : null;
      if (!t || !identities.has(t)) {
        t = t || crypto.randomBytes(16).toString('hex');
        identities.set(t, idFor(t));
      }
      socket.data.id = identities.get(t);
      socket.data.token = t;
      socket.data.name = cleanText(name, 20) || 'Player';
      return { token: t, id: socket.data.id, games: games.catalog, build: BUILD };
    });

    on('setName', ({ name }) => {
      const n = cleanText(name, 20);
      if (!n) throw new GameError('Enter a name.');
      socket.data.name = n;
      const code = playerRoom.get(socket.data.id);
      const room = code && rooms.get(code);
      const p = room && player(room, socket.data.id);
      if (p) { p.name = n; room.allNames[p.id] = n; sendRoom(room); }
    });

    on('lobbies:subscribe', () => {
      socket.join('home');
      socket.emit('lobbies', listLobbies());
    });
    on('lobbies:unsubscribe', () => { socket.leave('home'); });

    on('room:create', ({ name, gameType, isPublic, maxPlayers }) => {
      if (maintenance) throw new GameError(maintenance);
      if (rooms.size >= MAX_ROOMS) throw new GameError('The server is full right now. Try again later.');
      const g = games.byId[gameType];
      if (!g) throw new GameError('Unknown game.');
      const max = Math.max(g.minPlayers, Math.min(g.maxPlayers, Number(maxPlayers) || g.maxPlayers));
      const room = {
        code: newCode(),
        name: cleanText(name, 40) || `${socket.data.name}'s lobby`,
        gameType: g.id,
        minutes: g.timer ? g.timer.defaultMinutes : null,
        options: games.defaultOptions(g),
        isPublic: isPublic !== false,
        maxPlayers: max,
        hostId: socket.data.id,
        players: [],
        allNames: {},
        gameIds: [],
        state: 'lobby',
        game: null,
        createdAt: Date.now(),
      };
      rooms.set(room.code, room);
      joinRoom(socket, room);
      return { code: room.code };
    });

    on('room:join', ({ code, rev }) => {
      const room = rooms.get(String(code || '').toUpperCase().trim());
      if (!room) throw new GameError('No lobby with that code.');
      const newerSave = canUpgrade(room, rev) && !!player(room, socket.data.id); // ask this browser for its save
      joinRoom(socket, room);
      return { code: room.code, newerSave };
    });

    // Going back to the menu mid-game only steps away: your seat waits (only "Leave" gives it up).
    on('room:stepAway', () => {
      const code = playerRoom.get(socket.data.id);
      const room = code && rooms.get(code);
      const p = room && player(room, socket.data.id);
      if (!p || p.socketId !== socket.id) return;
      p.connected = false;
      p.socketId = null;
      socket.leave('room:' + room.code);
      ensureHost(room);
      scheduleEmptyCheck(room);
      afterGameChange(room);
    });

    // On another phone or browser? Ask the host to hand you your seat back.
    on('room:seats', ({ code }) => {
      const room = rooms.get(String(code || '').toUpperCase());
      if (!room || room.state === 'lobby') throw new GameError('No game in progress there.');
      const out = room.game && room.game.players ? new Set(room.game.players.filter((x) => x.bankrupt).map((x) => x.id)) : new Set();
      return { seats: room.players.filter((p) => !p.bot && !p.connected && room.gameIds.includes(p.id) && !out.has(p.id)).map((p) => ({ id: p.id, name: p.name })) };
    });
    on('room:requestSeat', ({ code, seatId }) => {
      const room = rooms.get(String(code || '').toUpperCase());
      const seat = room && player(room, seatId);
      if (!seat || seat.bot || seat.connected) throw new GameError('That seat is taken or gone.');
      if (!socket.data.token) throw new GameError('Reload the page and try again.');
      const reqId = newId();
      seatRequests.set(reqId, { code: room.code, seatId, socketId: socket.id, token: socket.data.token, name: socket.data.name, at: Date.now() });
      const host = player(room, room.hostId);
      if (host && host.connected && host.socketId && !host.bot) {
        io.to(host.socketId).emit('seatRequest', { reqId, from: socket.data.name, seat: seat.name });
        return { waiting: true };
      }
      grantSeat(reqId); // nobody to ask: let them back in
      return { granted: true };
    });
    on('room:answerSeat', ({ reqId, yes }) => {
      const r = seatRequests.get(reqId);
      if (!r) throw new GameError('That request expired.');
      const room = rooms.get(r.code);
      if (!room || room.hostId !== socket.data.id) throw new GameError('Only the host can answer.');
      if (yes) grantSeat(reqId);
      else { seatRequests.delete(reqId); io.to(r.socketId).emit('seatResult', { ok: false, error: 'The host said no.' }); }
    });

    on('room:leave', () => {
      const code = playerRoom.get(socket.data.id);
      const room = code && rooms.get(code);
      if (room) removePlayer(room, socket.data.id, 'left');
    });

    on('room:addBot', ({ level }) => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      const g = games.byId[room.gameType];
      if (!g.supportsBots) throw new GameError("This game doesn't have AI players.");
      if (room.state === 'playing') throw new GameError('Add AI players before the game starts.');
      if (room.players.length >= room.maxPlayers) throw new GameError('The lobby is full.');
      const lvl = ['easy', 'normal', 'hard'].includes(level) ? level : 'normal';
      const used = new Set(room.players.map((p) => p.name));
      const base = BOT_NAMES.find((n) => !used.has(`🤖 ${n}`)) || `Bot ${room.players.length + 1}`;
      const bot = { id: 'bot_' + newId(), name: `🤖 ${base}`, connected: true, socketId: null, bot: lvl, piece: freePiece(room) };
      room.players.push(bot);
      room.allNames[bot.id] = bot.name;
      systemMessage(room, `${bot.name} (${lvl} AI) joined.`);
      sendRoom(room);
    });

    // Pick your game piece in the lobby (each piece once per room).
    on('room:piece', ({ piece }) => {
      const room = currentRoom(socket);
      if (room.state === 'playing') throw new GameError('Pieces are chosen before the game starts.');
      if (!PIECES.includes(piece)) throw new GameError('Unknown piece.');
      if (!CHARACTERS.includes(piece) && room.players.length <= 4) throw new GameError('That piece unlocks when more than 4 people play.');
      const taken = room.players.find((p) => p.piece === piece && p.id !== socket.data.id);
      if (taken) throw new GameError(`${taken.name} already has that piece.`);
      player(room, socket.data.id).piece = piece;
      sendRoom(room);
    });

    on('room:kick', ({ id }) => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      if (id === socket.data.id) throw new GameError("You can't kick yourself.");
      const p = player(room, id);
      if (!p) throw new GameError('No such player.');
      if (p.socketId) io.to(p.socketId).emit('kicked', { code: room.code });
      removePlayer(room, id, 'was removed by the host');
    });

    on('room:settings', ({ gameType, isPublic, maxPlayers, name, minutes, option }) => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      if (room.state === 'playing') throw new GameError('Finish the current game first.');
      if (gameType !== undefined) {
        if (!games.byId[gameType]) throw new GameError('Unknown game.');
        if (gameType !== room.gameType) {
          room.gameType = gameType; room.game = null; room.gameIds = []; room.state = 'lobby';
          const t = games.byId[gameType].timer;
          room.minutes = t ? t.defaultMinutes : null;
          room.options = games.defaultOptions(games.byId[gameType]);
        }
      }
      const g = games.byId[room.gameType];
      if (option) {
        const err = games.setOption(g, room.options, option.key, option.value);
        if (err) throw new GameError(err);
      }
      if (minutes !== undefined) {
        if (!g.timer || !g.timer.options.includes(Number(minutes))) throw new GameError('Pick one of the listed times.');
        room.minutes = Number(minutes);
      }
      if (isPublic !== undefined) room.isPublic = !!isPublic;
      if (name !== undefined) room.name = cleanText(name, 40) || room.name;
      const wanted = maxPlayers !== undefined ? Number(maxPlayers) || g.maxPlayers : room.maxPlayers;
      // Clamp to the game's limits, but never below the number of people already here.
      room.maxPlayers = Math.max(room.players.length, Math.max(g.minPlayers, Math.min(g.maxPlayers, wanted)));
      sendRoom(room);
    });

    on('room:start', () => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      if (room.state === 'playing') throw new GameError('A game is already running.');
      // Players who are offline when the game starts are left out of it.
      for (const p of room.players.filter((x) => !x.connected)) removePlayer(room, p.id, 'was offline and left');
      const g = games.byId[room.gameType];
      const ps = connectedPlayers(room);
      // Some settings make the host a game master who runs the round instead of playing.
      const gm = g.gameMaster && g.gameMaster(room.options) ? room.hostId : null;
      const playing = ps.filter((p) => p.id !== gm);
      if (playing.length < g.minPlayers) throw new GameError(`${g.name} needs at least ${g.minPlayers} players${gm ? ' besides the game master' : ''}.`);
      if (playing.length > g.maxPlayers) throw new GameError(`${g.name} supports at most ${g.maxPlayers} players.`);
      const problem = g.validate && g.validate(playing.length, room.options);
      if (problem) throw new GameError(problem);
      room.game = g.init(playing.map((p) => ({ id: p.id, name: p.name })), { now: Date.now(), minutes: room.minutes, options: { ...room.options, adminCards }, gm });
      room.gameIds = ps.map((p) => p.id);
      // everyone gets a piece of their own: anyone who didn't pick (or picked one that's locked) gets the first free one
      room.players.forEach((p) => { if (!p.piece || room.players.some((q) => q !== p && q.piece === p.piece)) { p.piece = null; p.piece = freePiece(room); } });
      room.state = 'playing';
      room.moved = true;
      systemMessage(room, `${g.emoji} ${g.name} has started!`);
      afterGameChange(room);
    });

    on('room:lobby', () => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      room.state = 'lobby';
      room.moved = true;
      room.game = null;
      room.gameIds = [];
      sendRoom(room);
    });

    on('game:advance', () => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      if (room.state !== 'playing' || !room.game) throw new GameError('No game is running.');
      games.byId[room.gameType].advance(room.game, ctxFor(room));
      room.moved = true;
      systemMessage(room, 'The host skipped ahead.');
      afterGameChange(room);
    });

    on('game:action', (act) => {
      const room = currentRoom(socket);
      if (room.pausedAt) throw new GameError('An admin paused the game. Hang tight.');
      if (room.state !== 'playing' || !room.game) throw new GameError('No game is running.');
      if (!room.gameIds.includes(socket.data.id)) throw new GameError("You're not in this game.");
      games.byId[room.gameType].action(room.game, socket.data.id, act, ctxFor(room));
      room.moved = true;
      afterGameChange(room);
    });

    // ---------- admin panel ----------
    const addr = String(socket.handshake.headers['x-forwarded-for'] || socket.handshake.address || '').split(',')[0].trim();
    socket.on('admin:login', ({ password } = {}, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try { reply({ ok: true, token: adminLogin(String(password || ''), addr) }); } catch (err) { reply({ ok: false, error: err instanceof GameError ? err.message : 'Something went wrong.' }); }
    });
    const admin = (event, fn) => socket.on(event, (payload = {}, ack) => {
      const reply = typeof ack === 'function' ? ack : () => {};
      try { requireAdmin(payload.token); reply({ ok: true, ...(fn(payload) || {}) }); } catch (err) {
        if (!(err instanceof GameError)) console.error(err);
        reply({ ok: false, error: err instanceof GameError ? err.message : 'Something went wrong.' });
      }
    });
    admin('admin:overview', () => adminOverview());
    admin('admin:announce', ({ text }) => {
      const t = cleanText(text, 200);
      if (!t) throw new GameError('Write a message first.');
      io.emit('announce', { text: t });
    });
    admin('admin:cards', ({ text }) => {
      setAdminCards(text, Date.now());
      const parsed = games.byId.tycoon.parseCustomCards ? games.byId.tycoon.parseCustomCards(adminCards).length : 0;
      return { count: parsed };
    });
    admin('admin:maintenance', ({ on, message }) => {
      maintenance = on ? (cleanText(message, 160) || 'An update is coming in a few minutes. New games are paused until then.') : '';
      if (on) io.emit('announce', { text: maintenance });
      return { maintenance };
    });
    // Per-room controls: pause/resume, skip, a message to that room, and game-specific edits.
    admin('admin:room', ({ code, action, ...rest }) => {
      const room = rooms.get(code);
      if (!room) throw new GameError('That room is gone.');
      const g = games.byId[room.gameType];
      if (action === 'message') {
        const t = cleanText(rest.text, 200);
        if (!t) throw new GameError('Write a message first.');
        systemMessage(room, `📢 Admin: ${t}`);
        for (const p of room.players) if (p.socketId) io.to(p.socketId).emit('announce', { text: t });
        return {};
      }
      if (!room.game || room.state !== 'playing') throw new GameError('No game is running there.');
      if (action === 'pause') {
        if (room.pausedAt) throw new GameError('Already paused.');
        room.pausedAt = Date.now();
        systemMessage(room, '⏸️ An admin paused the game.');
      } else if (action === 'resume') {
        if (!room.pausedAt) throw new GameError("It isn't paused.");
        const gap = Date.now() - room.pausedAt;
        room.pausedAt = null;
        // every timer (GO, auctions, away players, the game clock) picks up where it stopped
        if (g.restore) g.restore(room.game, Date.now(), gap); else shiftTimes(room.game, gap);
        systemMessage(room, '▶️ The admin resumed the game.');
      } else if (action === 'skip') {
        g.advance(room.game, ctxFor(room));
        systemMessage(room, '⏭️ The admin skipped ahead.');
      } else {
        if (!g.adminAction) throw new GameError("This game doesn't have that control.");
        g.adminAction(room.game, { type: action, ...rest }, ctxFor(room));
      }
      room.moved = true;
      afterGameChange(room);
      return {};
    });
    admin('admin:endGame', ({ code }) => {
      const room = rooms.get(code);
      if (!room) throw new GameError('That room is gone.');
      room.state = 'lobby'; room.moved = true; room.game = null; room.gameIds = [];
      systemMessage(room, 'An admin ended this game.');
      sendRoom(room);
    });
    admin('admin:closeRoom', ({ code }) => {
      const room = rooms.get(code);
      if (!room) throw new GameError('That room is gone.');
      for (const p of room.players) if (p.socketId) io.to(p.socketId).emit('kicked', { code: room.code });
      deleteRoom(room);
    });
    admin('admin:kick', ({ code, id }) => {
      const room = rooms.get(code);
      if (!room || !player(room, id)) throw new GameError('That player is gone.');
      const p = player(room, id);
      if (p.socketId) io.to(p.socketId).emit('kicked', { code: room.code });
      removePlayer(room, id, 'was removed by an admin');
    });

    // Bring a game back after a server restart, from the sealed save a player's browser kept.
    on('room:restore', ({ data }) => {
      let snap;
      try { snap = unseal(data); } catch { throw new GameError("That saved game can't be restored."); }
      if (!snap || snap.v !== 1 || !games.byId[snap.gameType]) throw new GameError("That saved game can't be restored.");
      if (Date.now() - snap.at > SNAP_MAX_AGE) throw new GameError('That saved game is too old to restore.');
      if (!snap.players.some((p) => p.id === socket.data.id && !p.bot)) throw new GameError("You weren't in that game.");
      let room = rooms.get(snap.code);
      if (room) {
        if (room.createdAt !== snap.createdAt) throw new GameError('That room code is being used by a new game now.');
        // Someone else already brought it back. Take this save only if it's newer and nothing has happened since.
        if (canUpgrade(room, snap.rev)) applySnapshot(room, snap);
      } else {
        if (rooms.size >= MAX_ROOMS) throw new GameError('The server is full right now. Try again later.');
        room = roomFromSnapshot(snap);
        rooms.set(room.code, room);
        console.log(`Restored room ${room.code} (${room.gameType}) from a saved game, rev ${snap.rev}`);
      }
      joinRoom(socket, room);
      systemMessage(room, `♻️ The server restarted. ${socket.data.name}'s device had the latest save, so the game is back. Carry on!`);
      return { code: room.code, restored: true };
    });

    let lastChat = 0;
    on('chat', ({ text }) => {
      const room = currentRoom(socket);
      const t = cleanText(text, 300);
      if (!t) return;
      const now = Date.now();
      if (now - lastChat < 400) throw new GameError('Slow down a little.');
      lastChat = now;
      io.to('room:' + room.code).emit('chat', { from: socket.data.id, name: socket.data.name, text: t, at: now });
    });

    socket.on('disconnect', () => safe('disconnect', () => {
      const id = socket.data.id;
      const code = id && playerRoom.get(id);
      const room = code && rooms.get(code);
      if (!room) return;
      const p = player(room, id);
      if (!p || p.socketId !== socket.id) return; // a newer tab took over
      p.connected = false;
      p.socketId = null;
      if (room.state === 'lobby') {
        p.dropTimer = setTimeout(() => safe('lobby drop', () => {
          if (rooms.get(code) === room && !p.connected) removePlayer(room, id, 'disconnected');
        }), LOBBY_GRACE_MS);
        p.dropTimer.unref();
      }
      ensureHost(room);
      scheduleEmptyCheck(room);
      afterGameChange(room);
    }));
  });

  // SPA fallback for /room/CODE links.
  app.get('/room/:code', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  // Tycoon Town has its own full-screen page and links.
  const tycoonPage = (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'tycoon', 'index.html'));
  app.get(['/tycoon', '/tycoon/room/:code'], tycoonPage);

  // Before a planned restart (a deploy), push out the latest saves and tell everyone it'll be right back.
  function prepareForShutdown() {
    flushSnapshots();
    io.emit('server:restarting');
  }

  return { app, server, io, rooms, flushSnapshots, prepareForShutdown };
}

if (require.main === module) {
  const { server, prepareForShutdown } = createApp();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Party lobby running on http://localhost:${port}`));
  // Last line of defence: log a bug instead of killing every game in progress.
  process.on('uncaughtException', (err) => console.error('[uncaught]', err));
  process.on('unhandledRejection', (err) => console.error('[unhandled rejection]', err));
  process.on('SIGTERM', () => {
    console.log('SIGTERM: saving games and shutting down');
    prepareForShutdown();
    setTimeout(() => process.exit(0), 1500).unref();
  });
}

module.exports = { createApp };
