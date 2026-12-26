'use strict';
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const express = require('express');
const { Server } = require('socket.io');
const games = require('./games');
const { GameError, cleanText } = require('./games/util');

const LOBBY_GRACE_MS = 30 * 1000; // drop a disconnected player from a lobby after this
const EMPTY_ROOM_MS = 5 * 60 * 1000; // delete a room with nobody connected after this
const MAX_ROOMS = 500;
// Changes on every deploy, so open tabs can tell they are running old code and reload.
const BUILD = process.env.RENDER_GIT_COMMIT || String(Date.now());

function createApp() {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, { maxHttpBufferSize: 1e5 });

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
      players: room.players.map((p) => ({ id: p.id, name: p.name, connected: p.connected, inGame: room.gameIds.includes(p.id), bot: p.bot || null })),
      botsAllowed: !!g.supportsBots,
      names: room.allNames,
    };
    for (const p of room.players) {
      if (!p.connected || !p.socketId) continue;
      let view = null;
      if (room.game && room.gameIds.includes(p.id)) view = g.view(room.game, p.id, ctx);
      io.to(p.socketId).emit('room', { ...base, options: games.publicOptions(g, room.options, p.id === room.hostId), you: p.id, view });
    }
    broadcastLobbies();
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
    playerRoom.delete(id);
    if (p.socketId) {
      const s = io.sockets.sockets.get(p.socketId);
      if (s) s.leave('room:' + room.code);
    }
    if (!room.players.some((x) => !x.bot)) {
      deleteRoom(room);
      return;
    }
    systemMessage(room, `${p.name} ${reason || 'left'}.`);
    ensureHost(room);
    afterGameChange(room);
  }

  function deleteRoom(room) {
    clearTimeout(room.emptyTimer);
    for (const p of room.players) { clearTimeout(p.dropTimer); playerRoom.delete(p.id); }
    rooms.delete(room.code);
    broadcastLobbies();
  }

  function scheduleEmptyCheck(room) {
    clearTimeout(room.emptyTimer);
    if (connectedHumans(room).length) return;
    room.emptyTimer = setTimeout(() => {
      if (rooms.get(room.code) === room && !connectedHumans(room).length) deleteRoom(room);
    }, EMPTY_ROOM_MS);
    room.emptyTimer.unref();
  }

  function joinRoom(socket, room) {
    const id = socket.data.id;
    const existing = player(room, id);
    if (existing) {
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
      if (room.state !== 'playing' || !room.game) continue;
      const g = games.byId[room.gameType];
      if (g.tick && g.tick(room.game, ctxFor(room))) afterGameChange(room);
      if (g.botAct) runBots(room, g);
    }
  }, 1000);

  // Let one AI player act per room per tick, pausing between moves so humans can follow.
  function runBots(room, g) {
    const now = Date.now();
    if (now < (room.botWait || 0) || room.game.over) return;
    const bots = room.players.filter((p) => p.bot && room.gameIds.includes(p.id));
    for (const b of bots.sort(() => Math.random() - 0.5)) {
      const act = g.botAct(room.game, b.id, ctxFor(room), b.bot);
      if (!act) continue;
      try {
        g.action(room.game, b.id, act, ctxFor(room));
      } catch (err) {
        if (!(err instanceof GameError)) console.error(err);
        room.botWait = now + 1500;
        return;
      }
      room.botWait = now + g.botPause(room.game, act);
      afterGameChange(room);
      return;
    }
  }
  tickInterval.unref();

  // ---------- sockets ----------
  io.on('connection', (socket) => {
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
        identities.set(t, newId());
      }
      socket.data.id = identities.get(t);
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

    on('room:join', ({ code }) => {
      const room = rooms.get(String(code || '').toUpperCase().trim());
      if (!room) throw new GameError('No lobby with that code.');
      joinRoom(socket, room);
      return { code: room.code };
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
      const bot = { id: 'bot_' + newId(), name: `🤖 ${base}`, connected: true, socketId: null, bot: lvl };
      room.players.push(bot);
      room.allNames[bot.id] = bot.name;
      systemMessage(room, `${bot.name} (${lvl} AI) joined.`);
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
      room.game = g.init(playing.map((p) => ({ id: p.id, name: p.name })), { now: Date.now(), minutes: room.minutes, options: room.options, gm });
      room.gameIds = ps.map((p) => p.id);
      room.state = 'playing';
      systemMessage(room, `${g.emoji} ${g.name} has started!`);
      afterGameChange(room);
    });

    on('room:lobby', () => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      room.state = 'lobby';
      room.game = null;
      room.gameIds = [];
      sendRoom(room);
    });

    on('game:advance', () => {
      const room = currentRoom(socket);
      requireHost(room, socket);
      if (room.state !== 'playing' || !room.game) throw new GameError('No game is running.');
      games.byId[room.gameType].advance(room.game, ctxFor(room));
      systemMessage(room, 'The host skipped ahead.');
      afterGameChange(room);
    });

    on('game:action', (act) => {
      const room = currentRoom(socket);
      if (room.state !== 'playing' || !room.game) throw new GameError('No game is running.');
      if (!room.gameIds.includes(socket.data.id)) throw new GameError("You're not in this game.");
      games.byId[room.gameType].action(room.game, socket.data.id, act, ctxFor(room));
      afterGameChange(room);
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

    socket.on('disconnect', () => {
      const id = socket.data.id;
      const code = id && playerRoom.get(id);
      const room = code && rooms.get(code);
      if (!room) return;
      const p = player(room, id);
      if (!p || p.socketId !== socket.id) return; // a newer tab took over
      p.connected = false;
      p.socketId = null;
      if (room.state === 'lobby') {
        p.dropTimer = setTimeout(() => {
          if (rooms.get(code) === room && !p.connected) removePlayer(room, id, 'disconnected');
        }, LOBBY_GRACE_MS);
        p.dropTimer.unref();
      }
      ensureHost(room);
      scheduleEmptyCheck(room);
      afterGameChange(room);
    });
  });

  // SPA fallback for /room/CODE links.
  app.get('/room/:code', (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'index.html')));
  // Tycoon Town has its own full-screen page and links.
  const tycoonPage = (_req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'tycoon', 'index.html'));
  app.get(['/tycoon', '/tycoon/room/:code'], tycoonPage);

  return { app, server, io, rooms };
}

if (require.main === module) {
  const { server } = createApp();
  const port = Number(process.env.PORT) || 3000;
  server.listen(port, () => console.log(`Party lobby running on http://localhost:${port}`));
}

module.exports = { createApp };
