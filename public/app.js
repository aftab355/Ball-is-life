(function () {
  'use strict';
  const { esc, renderers } = window.GameUI;
  const $app = document.getElementById('app');

  const store = {
    get token() { return localStorage.getItem('pl_token'); },
    set token(v) { localStorage.setItem('pl_token', v); },
    get name() { return localStorage.getItem('pl_name') || ''; },
    set name(v) { localStorage.setItem('pl_name', v); },
  };

  const state = {
    me: null,
    games: [],
    lobbies: [],
    room: null,
    chat: [],
    view: null, // 'home' | 'room' | 'name'
    selectedGame: 'mafia',
    crossed: new Set(), // Secret Location notes
    guessMode: false, // spy has switched from notes to guessing
    roleRevealed: false, // Mafia role card flipped
    narrationSeen: null, // last narration id rendered (to animate new ones)
    sceneKey: null, // last Mafia phase shown in the overlay
    autoSubmitted: new Set(), // keys of answers already sent automatically when time ran out
    sliderTouched: null, // Mind Reader slider the player has moved
    pickingWild: null, // Last Card: wild waiting for a colour
    freshSeen: {}, // last value seen per key, to play an animation only when something changes
  };

  // ---------------- utilities ----------------
  function toast(msg, isErr) {
    const el = document.createElement('div');
    el.className = 'toast' + (isErr ? ' err' : '');
    el.textContent = msg;
    document.getElementById('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3500);
  }

  const COLORS = ['#7c6cff', '#ff6cab', '#3ecf8e', '#ffb347', '#4cc3ff', '#e86cff', '#ff7b54', '#9bd34c'];
  function colorFor(id) {
    let h = 0;
    for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    return COLORS[h % COLORS.length];
  }
  function nameOf(id) { return (state.room && state.room.names[id]) || 'Someone'; }
  function avatar(id, size = 28) {
    const n = nameOf(id);
    return `<span class="avatar" style="background:${colorFor(id)};width:${size}px;height:${size}px;font-size:${Math.round(size / 2.2)}px;display:inline-grid;vertical-align:middle">${esc(n[0] || '?').toUpperCase()}</span>`;
  }

  // ---------------- socket ----------------
  // The token goes with every (re)connection so the server knows us before any queued action arrives.
  // Connect over plain HTTP first, then upgrade to a WebSocket when the network allows it. Networks that
  // block or cut WebSockets (some school/work/public WiFi, some carriers) keep working over HTTP.
  const socket = io({ transports: ['polling', 'websocket'], upgrade: true, auth: (cb) => cb({ token: store.token || undefined, name: store.name }) });
  // After a reconnect, actions wait until the server knows who we are again (instead of failing).
  let helloDone;
  let ready = new Promise((r) => { helloDone = r; });
  async function emit(event, payload) {
    if (event !== 'hello') await Promise.race([ready, new Promise((r) => setTimeout(r, 10000))]);
    return new Promise((resolve) => {
      socket.timeout(8000).emit(event, payload || {}, (err, res) => {
        if (err) return resolve({ ok: false, error: 'The server did not respond.' });
        resolve(res);
      });
    });
  }
  async function call(event, payload) {
    const res = await emit(event, payload);
    if (!res.ok) toast(res.error, true);
    return res;
  }


  // ---------- saved games (fail-safe) ----------
  // After every change the server sends a sealed save of the game. If the server restarts, the game
  // is brought back from it. Players can't read or change it: it's encrypted by the server.
  const SNAP = 'pl_snap:';
  const SNAP_AGE = 24 * 60 * 60 * 1000;
  function savedGame(code) {
    try { const s = JSON.parse(localStorage.getItem(SNAP + code)); return s && Date.now() - s.at < SNAP_AGE ? s : null; } catch { return null; }
  }
  socket.on('snapshot', ({ code, rev, data }) => { try { localStorage.setItem(SNAP + code, JSON.stringify({ rev, data, at: Date.now() })); } catch { /* storage full or blocked */ } });
  socket.on('server:restarting', () => toast('The server is updating. Your game is saved and will be right back.'));
  try { Object.keys(localStorage).filter((k) => k.startsWith(SNAP)).forEach((k) => { const s = JSON.parse(localStorage.getItem(k)); if (!s || Date.now() - s.at > SNAP_AGE) localStorage.removeItem(k); }); } catch { /* ignore */ }
  async function joinOrRestore(code) {
    const save = savedGame(code);
    let res = await emit('room:join', { code, rev: save ? save.rev : undefined });
    const saved = (!res.ok || res.newerSave) && save;
    if (saved) {
      const r = await emit('room:restore', { data: saved.data });
      if (r.ok) { toast('♻️ The server restarted, but your game was saved. Back to it!'); res = r; }
    }
    return res;
  }

  const conn = document.getElementById('conn');
  socket.on('connect', async () => {
    conn.className = 'conn on';
    document.getElementById('conn-text').textContent = 'Online';
    const res = await emit('hello', { token: store.token, name: store.name });
    if (!res.ok) return toast(res.error, true);
    // A new version was deployed while this tab was open: reload to pick it up.
    if (state.build && res.build !== state.build) return location.reload();
    state.build = res.build;
    store.token = res.token;
    state.me = res.id;
    state.games = res.games;
    helloDone();
    route();
  });
  socket.on('disconnect', () => {
    ready = new Promise((r) => { helloDone = r; });
    conn.className = 'conn off';
    document.getElementById('conn-text').textContent = 'Reconnecting…';
  });

  // ---------- connection health ----------
  // A banner while offline (with a hint when the free server is waking up), an instant reconnect when the
  // phone wakes or the network returns, and a light keep-alive so the free server isn't put to sleep mid-game.
  const netbar = document.createElement('div');
  netbar.className = 'netbar';
  document.body.appendChild(netbar);
  let netTimer = null;
  socket.on('disconnect', (reason) => {
    // A server-side disconnect (e.g. during a restart) isn't retried by the library on its own: retry anyway.
    if (reason === 'io server disconnect') setTimeout(() => socket.connect(), 300);
    netbar.textContent = '📡 Reconnecting…';
    netbar.classList.add('show');
    clearTimeout(netTimer);
    netTimer = setTimeout(() => { netbar.textContent = '📡 Reconnecting… the server may be waking up (up to a minute). Your game is saved.'; }, 8000);
  });
  socket.on('connect', () => {
    clearTimeout(netTimer);
    if (netbar.classList.contains('show')) { netbar.classList.remove('show'); toast('✅ Back online'); }
  });
  const wake = () => { if (!socket.connected) socket.connect(); };
  document.addEventListener('visibilitychange', () => { if (!document.hidden) wake(); });
  window.addEventListener('online', wake);
  window.addEventListener('focus', wake);
  setInterval(() => { fetch('/healthz', { cache: 'no-store' }).catch(() => {}); }, 4 * 60 * 1000);
  // Same game opened in another tab or on another device: this one stops getting updates, so say so.
  socket.on('replaced', ({ code }) => {
    if (document.querySelector('.replaced')) return;
    const box = document.createElement('div');
    box.className = 'replaced';
    box.innerHTML = '<div class="replaced-card"><b>This game is open somewhere else</b><span>You opened it in another tab or on another device, so this one stopped updating.</span><button type="button">Play here instead</button></div>';
    box.querySelector('button').onclick = () => { box.remove(); emit('room:join', { code }); };
    document.body.appendChild(box);
  });
  // The server's card list rides along in this browser too (sealed, so it can't be read or changed),
  // so if the server restarts and forgets it, this browser gives it back.
  socket.on('config:save', ({ data }) => { try { localStorage.setItem('pl_cfg', data); } catch { /* storage blocked */ } });
  socket.on('connect', () => { const cfg = localStorage.getItem('pl_cfg'); if (cfg) socket.emit('config:restore', { data: cfg }); });
  socket.on('announce', ({ text }) => toast(`📢 ${text}`));

  socket.on('lobbies', (list) => {
    state.lobbies = list;
    if (state.view === 'home') renderLobbyList();
  });

  socket.on('room', (room) => {
    const path = roomCodeFromPath();
    if (path !== room.code) return;
    if (room.game.ownPage) { location.replace(`${room.game.ownPage}/room/${room.code}`); return; }
    // Clear Secret Location notes whenever a new game starts.
    if (room.state === 'playing' && (!state.room || state.room.state !== 'playing')) { state.crossed = new Set(); state.guessMode = false; state.roleRevealed = false; state.sceneKey = null; }
    if (!room.view || !room.view.myTurn) state.pickingWild = null;
    state.room = room;
    if (room.state === 'lobby') localStorage.removeItem(SNAP + room.code);
    if (state.view !== 'room') renderRoomShell();
    updateRoom();
  });

  socket.on('chat', (m) => {
    state.chat.push(m);
    if (state.chat.length > 200) state.chat.shift();
    appendChat(m);
  });

  socket.on('kicked', () => {
    toast('You were removed from the lobby by the host.', true);
    navigate('/');
  });

  // ---------------- routing ----------------
  function roomCodeFromPath() {
    const m = location.pathname.match(/^\/room\/([A-Za-z]{4})$/);
    return m ? m[1].toUpperCase() : null;
  }
  function navigate(path) {
    if (location.pathname !== path) history.pushState({}, '', path);
    route();
  }
  window.addEventListener('popstate', route);

  async function route() {
    if (!state.me) return;
    const code = roomCodeFromPath();
    if (!code) {
      if (state.room) { emit('room:leave'); state.room = null; state.chat = []; }
      return renderHome();
    }
    if (!store.name) return renderNamePrompt(code);
    if (state.room && state.room.code !== code) { await emit('room:leave'); state.room = null; }
    if (!state.room) state.chat = [];
    emit('lobbies:unsubscribe');
    const res = await joinOrRestore(code);
    if (!res.ok) {
      toast(res.error, true);
      history.replaceState({}, '', '/');
      renderHome();
    }
  }

  // ---------------- home ----------------
  function renderHome() {
    state.view = 'home';
    updateScene(null);
    window.LastCard.after(null);
    state.room = null;
    const g = state.games.find((x) => x.id === state.selectedGame) || state.games[0];
    $app.innerHTML = `
      <section class="hero">
        <div>
          <h1>Party games for your group chat.</h1>
          <p>Host a lobby, share the four-letter code, and play social deduction and party games together. No sign-up needed.</p>
        </div>
        <label class="field"><span>Your name</span><input id="name-input" type="text" maxlength="20" placeholder="Enter a nickname" value="${esc(store.name)}" autocomplete="nickname"></label>
      </section>

      <a class="tycoon-banner" href="/tycoon">
        <div class="tb-emoji">🍁</div>
        <div><div class="tb-title">The 6ix Tycoon</div><div class="tb-sub">The full-screen 3D property-trading game set in Toronto. Buy Eaton Centre, build on Aftab Tower, bankrupt the crew.</div></div>
        <span class="btn primary">Play in 3D →</span>
      </a>

      <section class="grid cols-2" style="margin-bottom:24px">
        <form class="panel stack" data-form="create">
          <h2>🎲 Host a game</h2>
          <div class="game-cards">${state.games.filter((x) => !x.ownPage).map((x) => `
            <button type="button" class="game-card ${x.id === g.id ? 'selected' : ''}" data-cmd="pick-game" data-value="${x.id}">
              <div class="emoji">${x.emoji}</div><div class="title">${esc(x.name)}</div>
              <div class="desc">${x.minPlayers}–${x.maxPlayers} players</div>
            </button>`).join('')}</div>
          <p class="muted small" id="game-desc">${esc(g.description)}</p>
          <div class="row">
            <label class="field" style="flex:1"><span>Lobby name</span><input id="lobby-name" type="text" maxlength="40" placeholder="Optional, e.g. Friday game night"></label>
          </div>
          <div class="row">
            <label class="row small"><input id="lobby-public" type="checkbox" checked> Show on the homepage (public)</label>
            <div class="spacer"></div>
            <button class="btn primary">Create lobby</button>
          </div>
        </form>
        <div class="panel stack">
          <h2>🔑 Join with a code</h2>
          <form data-form="join" class="row">
            <input id="join-code" type="text" maxlength="4" placeholder="ABCD" style="flex:1;text-transform:uppercase;letter-spacing:.2em;font-family:ui-monospace,monospace" autocomplete="off">
            <button class="btn primary">Join</button>
          </form>
          <p class="muted small">Private lobbies don't appear in the list below, so ask the host for the code or link.</p>
          <h3 style="margin-top:20px">How it works</h3>
          <ol class="muted small" style="padding-left:18px;margin:0">
            <li>Pick a name and host a lobby, or join one below.</li>
            <li>Share the link with friends. Use voice chat or the room chat to talk.</li>
            <li>The host starts the game when everyone is in.</li>
          </ol>
        </div>
      </section>

      <section>
        <div class="row" style="margin-bottom:12px"><h2 style="margin:0"><span class="pulse"></span>Live lobbies</h2><span class="muted small" id="lobby-count"></span></div>
        <div id="lobby-list" class="lobby-list"></div>
      </section>`;
    renderLobbyList();
    emit('lobbies:subscribe');
  }

  function renderLobbyList() {
    const el = document.getElementById('lobby-list');
    if (!el) return;
    const list = state.lobbies;
    document.getElementById('lobby-count').textContent = list.length ? `${list.length} open` : '';
    if (!list.length) {
      el.innerHTML = '<div class="empty">No public lobbies right now. Host one and it will show up here for everyone.</div>';
      return;
    }
    el.innerHTML = list.map((l) => {
      const full = l.players >= l.maxPlayers;
      const playing = l.state !== 'lobby';
      return `<div class="lobby">
        <div class="emoji">${l.game.emoji}</div>
        <div class="info"><div class="name">${esc(l.name)}</div>
          <div class="muted small">${esc(l.game.name)} · hosted by ${esc(l.host)} · <span style="font-family:ui-monospace,monospace">${l.code}</span></div></div>
        <span class="badge ${playing ? 'busy' : 'live'}">${playing ? (l.state === 'ended' ? 'Finishing up' : 'In game') : 'Waiting'}</span>
        <span class="small">👥 ${l.players}/${l.maxPlayers}</span>
        ${l.game.ownPage
          ? `<a class="btn ${playing || full ? '' : 'primary'} small" href="${l.game.ownPage}/room/${l.code}">${full ? 'Full' : playing ? 'Playing' : 'Open'}</a>`
          : `<button class="btn ${playing || full ? '' : 'primary'} small" data-cmd="join" data-value="${l.code}" ${playing || full ? 'disabled' : ''}>${full ? 'Full' : playing ? 'Playing' : 'Join'}</button>`}
      </div>`;
    }).join('');
  }

  function requireName() {
    const input = document.getElementById('name-input');
    const n = (input ? input.value : store.name).trim();
    if (!n) { toast('Pick a name first.', true); if (input) input.focus(); return false; }
    store.name = n.slice(0, 20);
    emit('setName', { name: store.name });
    return true;
  }

  function renderNamePrompt(code) {
    state.view = 'name';
    $app.innerHTML = `<form class="panel stack" data-form="name-then-join" style="max-width:420px;margin:40px auto">
      <h2>Joining lobby <span class="code">${esc(code)}</span></h2>
      <label class="field"><span>Your name</span><input id="name-input" type="text" maxlength="20" placeholder="Enter a nickname" autofocus required></label>
      <button class="btn primary">Join lobby</button></form>`;
  }

  // ---------------- room ----------------
  function renderRoomShell() {
    state.view = 'room';
    $app.innerHTML = `
      <div class="row" style="margin-bottom:16px" id="room-header"></div>
      <div class="room-layout">
        <div class="stack" id="game-panel"></div>
        <aside class="stack">
          <div class="panel"><h3 id="players-title">Players</h3><ul class="players" id="players"></ul></div>
          <div class="panel chat"><h3>Chat</h3><div class="chat-log" id="chat-log"></div>
            <form data-form="chat"><input id="chat-input" type="text" maxlength="300" placeholder="Say something…" autocomplete="off"><button class="btn">Send</button></form></div>
        </aside>
      </div>`;
    const log = document.getElementById('chat-log');
    log.innerHTML = '';
    state.chat.forEach(appendChat);
  }

  function appendChat(m) {
    const log = document.getElementById('chat-log');
    if (!log) return;
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
    const div = document.createElement('div');
    div.className = 'msg' + (m.system ? ' sys' : '');
    div.innerHTML = m.system ? esc(m.text) : `<b style="color:${colorFor(m.from)}">${esc(m.name)}:</b> ${esc(m.text)}`;
    log.appendChild(div);
    if (atBottom) log.scrollTop = log.scrollHeight;
  }

  // Keep typed text and focus across re-renders.
  function preserveInputs(container, fn) {
    const saved = {};
    container.querySelectorAll('input[id], textarea[id]').forEach((el) => {
      saved[el.id] = el.type === 'radio' || el.type === 'checkbox' ? { checked: el.checked } : { value: el.value };
    });
    const active = document.activeElement && container.contains(document.activeElement) ? document.activeElement.id : null;
    fn();
    for (const [id, s] of Object.entries(saved)) {
      const el = document.getElementById(id);
      if (!el) continue;
      if ('checked' in s) el.checked = s.checked; else el.value = s.value;
    }
    if (active) { const el = document.getElementById(active); if (el) el.focus(); }
  }

  function updateRoom() {
    const r = state.room;
    if (!r) return;
    const isHost = r.hostId === state.me;
    const g = r.game;
    document.getElementById('room-header').innerHTML = `
      <div><div class="muted small">${g.emoji} ${esc(g.name)} · ${r.isPublic ? 'Public' : 'Private'} lobby</div><h1 style="margin:0">${esc(r.name)}</h1></div>
      <div class="spacer"></div>
      <span class="code" title="Lobby code">${r.code}</span>
      <button class="btn" data-cmd="copy-link">🔗 Copy invite link</button>
      <button class="btn danger" data-cmd="leave">Leave</button>`;

    document.getElementById('players-title').textContent = `Players (${r.players.length}/${r.maxPlayers})`;
    document.getElementById('players').innerHTML = r.players.map((p) => `
      <li class="${p.connected ? '' : 'offline'}">${avatar(p.id)}<span>${esc(p.name)}${p.id === state.me ? ' <span class="muted">(you)</span>' : ''}</span>
        <span class="spacer"></span>
        ${p.id === r.hostId ? '<span class="badge">👑 host</span>' : ''}
        ${!p.connected ? '<span class="badge">offline</span>' : ''}
        ${r.state !== 'lobby' && !p.inGame ? '<span class="badge">waiting</span>' : ''}
        ${isHost && p.id !== state.me ? `<button class="btn small danger" data-cmd="kick" data-value="${p.id}" title="Remove from lobby">✕</button>` : ''}
      </li>`).join('');

    const panel = document.getElementById('game-panel');
    window.LastCard.before(r);
    preserveInputs(panel, () => { panel.innerHTML = r.state === 'lobby' ? lobbyPanel(r, isHost) : gamePanel(r, isHost); });
    if (r.view && r.view.narration) state.narrationSeen = r.view.narration.id;
    updateScene(r);
    window.LastCard.after(r, state.me, nameOf);
    tickCountdowns();
  }

  // Per-game settings the host can change in the lobby (word packs, imposter count…).
  function gameOptionsHtml(g, r, isHost) {
    const opts = r.options || {};
    const visible = (g.options || []).filter((o) => !o.showIf || Object.entries(o.showIf).every(([k, v]) => String(opts[k]) === String(v)));
    if (!visible.length) return '';
    return `<div class="stack options-box">${visible.map((o) => {
      if (o.type === 'text') {
        return isHost
          ? `<label class="field"><span>${esc(o.label)}</span><textarea id="opt-${o.key}" data-cmd="set-option-text" data-key="${o.key}" rows="4" placeholder="Messi, Ronaldo&#10;Pizza, Burger">${esc(opts[o.key] || '')}</textarea></label>
             ${o.secret ? '<p class="small muted">🤫 Only you can see these. You\'ll be the game master: you see the words and who the imposters are, and run the game instead of playing.</p>' : ''}`
          : `<p class="small muted">${esc(o.label.split('(')[0])}: ${opts[o.key] ? 'set by the host 🤫. The host is game master this round.' : 'the host is still typing…'}</p>`;
      }
      const cur = o.choices.find((c) => String(c.value) === String(opts[o.key])) || o.choices[0];
      return isHost
        ? `<label class="row small">${esc(o.label)}
            <select data-cmd="set-option" data-key="${o.key}" style="width:auto">${o.choices.map((c) => `<option value="${esc(c.value)}" ${c === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>`
        : `<p class="small muted">${esc(o.label)}: <b>${esc(cur.label)}</b></p>`;
    }).join('')}</div>`;
  }

  function lobbyPanel(r, isHost) {
    const g = r.game;
    const n = r.players.filter((p) => p.connected).length;
    const ready = n >= g.minPlayers && n <= g.maxPlayers;
    return `
      <div class="panel stack">
        <h2>${isHost ? 'Choose a game' : 'Game'}</h2>
        <div class="game-cards">${state.games.filter((x) => !x.ownPage).map((x) => `
          <button type="button" class="game-card ${x.id === g.id ? 'selected' : ''}" ${isHost ? `data-cmd="set-game" data-value="${x.id}"` : 'disabled'} ${!isHost && x.id !== g.id ? 'style="opacity:.4"' : ''}>
            <div class="emoji">${x.emoji}</div><div class="title">${esc(x.name)}</div><div class="desc">${x.minPlayers}–${x.maxPlayers} players</div>
          </button>`).join('')}</div>
        <p>${esc(g.description)}</p>
        ${g.timer ? (isHost
          ? `<label class="row small">⏱️ ${esc(g.timer.label)}
              <select data-cmd="set-minutes" style="width:auto">${g.timer.options.map((m) => `<option value="${m}" ${m === r.minutes ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>`
          : `<p class="small muted">⏱️ ${esc(g.timer.label)}: ${r.minutes} min</p>`) : ''}
        ${gameOptionsHtml(g, r, isHost)}
        ${isHost ? `<div class="row">
            <label class="row small"><input type="checkbox" data-cmd="toggle-public" ${r.isPublic ? 'checked' : ''}> Public (listed on homepage)</label>
            <div class="spacer"></div>
            <label class="row small">Max players
              <select data-cmd="set-max" style="width:auto">${Array.from({ length: g.maxPlayers - g.minPlayers + 1 }, (_, i) => g.minPlayers + i).map((v) => `<option ${v === r.maxPlayers ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
          </div>` : ''}
      </div>
      <div class="panel row">
        <div><b>${n}</b> player${n === 1 ? '' : 's'} here · ${g.name} needs ${g.minPlayers}–${g.maxPlayers}.
          ${!ready ? `<div class="muted small">${n < g.minPlayers ? `Waiting for ${g.minPlayers - n} more…` : 'Too many players for this game.'} Share the invite link!</div>` : ''}</div>
        <div class="spacer"></div>
        ${isHost ? `<button class="btn primary" data-cmd="start" ${ready ? '' : 'disabled'}>▶ Start game</button>` : '<span class="muted">Waiting for the host to start…</span>'}
      </div>`;
  }

  function gamePanel(r, isHost) {
    const render = renderers[r.gameType];
    let html;
    if (!r.view) {
      html = `<div class="panel"><h2>${r.game.emoji} A game of ${esc(r.game.name)} is in progress</h2><p class="muted">You'll be able to play in the next round. Hang out in the chat!</p></div>`;
    } else {
      html = render(r.view, {
        fresh: (key, val) => { const f = state.freshSeen[key] !== val; state.freshSeen[key] = val; return f; },
        me: state.me, isHost, name: nameOf, avatar, names: r.names,
        crossed: state.crossed,
        guessMode: state.guessMode,
        pickingWild: state.pickingWild,
        roleRevealed: state.roleRevealed,
        narrationFresh: !!(r.view.narration && r.view.narration.id !== state.narrationSeen),
      });
    }
    if (isHost) {
      html += `<div class="panel hostbar row"><span class="muted small">Host controls</span><div class="spacer"></div>
        ${r.state === 'playing' ? '<button class="btn small" data-cmd="advance" title="Use if someone is stuck or AFK">⏭ Force next phase</button>' : ''}
        ${r.state === 'ended' ? '<button class="btn primary small" data-cmd="start">🔁 Play again</button>' : ''}
        <button class="btn small" data-cmd="to-lobby">${r.state === 'ended' ? 'Back to lobby' : '⏹ End game'}</button></div>`;
    }
    return html;
  }

  // Mafia atmosphere: night/day backdrop and a title card whenever the phase changes.
  function updateScene(r) {
    const v = r && r.view;
    const on = !!(v && r.gameType === 'mafia' && r.state !== 'lobby');
    const body = document.body;
    body.classList.toggle('mafia-mode', on);
    body.classList.toggle('scene-night', on && v.phase === 'night');
    body.classList.toggle('scene-day', on && v.phase === 'day');
    body.classList.toggle('scene-over', on && v.phase === 'over');
    if (!on) { state.sceneKey = null; return; }
    const key = `${v.phase}-${v.round}-${v.dayStage || ''}`;
    if (key === state.sceneKey) return;
    state.sceneKey = key;
    let icon, title, sub;
    if (v.phase === 'night') [icon, title, sub] = ['🌙', `Night ${v.round}`, 'The town sleeps…'];
    else if (v.phase === 'over') [icon, title, sub] = [v.winner === 'town' ? '🏘️' : '🔪', v.winner === 'town' ? 'The Town wins' : 'The Mafia win', 'The truth comes out'];
    else if (v.dayStage === 'vote') [icon, title, sub] = ['🗳️', 'The vote', 'Who leaves town?'];
    else [icon, title, sub] = ['☀️', `Day ${v.round}`, 'The town awakens'];
    const el = document.getElementById('phase-overlay');
    el.innerHTML = `<div class="po-icon">${icon}</div><div class="po-title">${esc(title)}</div><div class="po-sub">${esc(sub)}</div>`;
    el.classList.remove('show');
    void el.offsetWidth; // restart the animation
    el.classList.add('show');
  }

  // When a round's clock runs out, send whatever the player has so far.
  function autoSubmit() {
    document.querySelectorAll('[data-deadline]').forEach((el) => {
      const key = el.dataset.autoKey;
      if (!key || state.autoSubmitted.has(key) || Date.now() < Number(el.dataset.deadline) - 600) return;
      if (el.tagName === 'FORM') {
        const input = el.querySelector('input[type=text]');
        if (!input || !input.value.trim()) return;
        state.autoSubmitted.add(key);
        emit('game:action', { type: el.dataset.autoType || 'submit', text: input.value });
      }
      if (el.matches('[data-mr-slider]') && state.sliderTouched === el.id) {
        state.autoSubmitted.add(key);
        emit('game:action', { type: 'guess', value: Number(el.value) });
      }
    });
  }

  function tickCountdowns() {
    autoSubmit();
    document.querySelectorAll('[data-countdown]').forEach((el) => {
      const ms = Math.max(0, Number(el.dataset.countdown) - Date.now());
      const s = Math.ceil(ms / 1000);
      el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      el.style.color = s <= 30 ? 'var(--bad)' : '';
    });
  }
  setInterval(tickCountdowns, 500);

  // ---------------- events ----------------
  document.addEventListener('click', async (e) => {
    const link = e.target.closest('a[data-link]');
    if (link) { e.preventDefault(); navigate(link.getAttribute('href')); return; }

    const actEl = e.target.closest('[data-act]');
    if (actEl && !actEl.disabled) {
      if (actEl.dataset.confirm && !confirm(actEl.dataset.confirm)) return;
      call('game:action', JSON.parse(actEl.dataset.payload));
      return;
    }

    const cmdEl = e.target.closest('[data-cmd]');
    if (!cmdEl || cmdEl.disabled || cmdEl.tagName === 'SELECT' || cmdEl.type === 'checkbox') return;
    const val = cmdEl.dataset.value;
    switch (cmdEl.dataset.cmd) {
      case 'pick-game': {
        state.selectedGame = val;
        document.querySelectorAll('[data-cmd="pick-game"]').forEach((b) => b.classList.toggle('selected', b.dataset.value === val));
        const g = state.games.find((x) => x.id === val);
        document.getElementById('game-desc').textContent = g.description;
        break;
      }
      case 'join':
        if (requireName()) navigate('/room/' + val);
        break;
      case 'set-game': call('room:settings', { gameType: val }); break;
      case 'start': call('room:start'); break;
      case 'advance': if (confirm('Skip ahead? Anyone who has not acted yet will be skipped.')) call('game:advance'); break;
      case 'to-lobby': if (state.room.state === 'ended' || confirm('End the current game for everyone?')) call('room:lobby'); break;
      case 'kick': if (confirm(`Remove ${nameOf(val)} from the lobby?`)) call('room:kick', { id: val }); break;
      case 'leave': navigate('/'); break;
      case 'copy-link': {
        const url = `${location.origin}/room/${state.room.code}`;
        try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch { prompt('Copy this link:', url); }
        break;
      }
      case 'cross':
        if (state.crossed.has(val)) state.crossed.delete(val); else state.crossed.add(val);
        cmdEl.classList.toggle('crossed');
        break;
      case 'mr-lock': {
        const slider = document.querySelector('[data-mr-slider]');
        if (slider) { state.sliderTouched = slider.id; call('game:action', { type: 'guess', value: Number(slider.value) }); }
        break;
      }
      case 'reveal-role':
        state.roleRevealed = !state.roleRevealed;
        updateRoom();
        break;
      case 'lc-wild':
        state.pickingWild = Number(val) || null;
        updateRoom();
        break;
      case 'guess-mode':
        state.guessMode = !state.guessMode;
        updateRoom();
        break;
    }
  });

  document.addEventListener('input', (e) => {
    if (e.target.matches && e.target.matches('[data-mr-slider]')) state.sliderTouched = e.target.id;
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (el.dataset.cmd === 'toggle-public') call('room:settings', { isPublic: el.checked });
    if (el.dataset.cmd === 'set-max') call('room:settings', { maxPlayers: Number(el.value) });
    if (el.dataset.cmd === 'set-option' || el.dataset.cmd === 'set-option-text') call('room:settings', { option: { key: el.dataset.key, value: el.value } });
    if (el.dataset.cmd === 'set-minutes') call('room:settings', { minutes: Number(el.value) });
    if (el.id === 'name-input' && el.value.trim() && state.view === 'home') {
      store.name = el.value.trim().slice(0, 20);
      emit('setName', { name: store.name });
    }
  });

  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('form[data-form]');
    if (!form) return;
    e.preventDefault();
    const v = (id) => (document.getElementById(id) || {}).value || '';
    switch (form.dataset.form) {
      case 'create': {
        if (!requireName()) return;
        const res = await call('room:create', {
          name: v('lobby-name').trim(),
          gameType: state.selectedGame,
          isPublic: document.getElementById('lobby-public').checked,
        });
        if (res.ok) navigate('/room/' + res.code);
        break;
      }
      case 'join': {
        const code = v('join-code').trim().toUpperCase();
        if (!/^[A-Z]{4}$/.test(code)) return toast('Codes are 4 letters.', true);
        if (requireName()) navigate('/room/' + code);
        break;
      }
      case 'name-then-join':
        if (requireName()) route();
        break;
      case 'chat': {
        const input = document.getElementById('chat-input');
        const text = input.value.trim();
        if (!text) return;
        const res = await call('chat', { text });
        if (res.ok) input.value = '';
        break;
      }
      case 'qs-answer': {
        const input = form.querySelector('input[type=text]');
        call('game:action', { type: 'submit', text: input.value });
        break;
      }
      case 'imp-blank': {
        const input = form.querySelector('input[type=text]');
        const res = await call('game:action', { type: 'blankGuess', text: input.value });
        if (res.ok) state.autoSubmitted.add(form.dataset.autoKey);
        break;
      }
      case 'mr-clue': {
        const input = form.querySelector('input[type=text]');
        call('game:action', { type: 'clue', text: input.value });
        break;
      }
      case 'truths': {
        const statements = [0, 1, 2].map((i) => v('stmt-' + i));
        const lie = Number((form.querySelector('input[name=lie]:checked') || {}).value);
        call('game:action', { type: 'submit', statements, lie });
        break;
      }
    }
  });
})();
