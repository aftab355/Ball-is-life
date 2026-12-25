// Tycoon Town: full-screen 3D client. Shares the party server, identity and rooms.
import { createScene } from './scene.js';

const $ui = document.getElementById('ui');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $m = (n) => '$' + Math.round(Number(n || 0)).toLocaleString('en-US');
const store = {
  get token() { return localStorage.getItem('pl_token'); },
  set token(v) { localStorage.setItem('pl_token', v); },
  get name() { return localStorage.getItem('pl_name') || ''; },
  set name(v) { localStorage.setItem('pl_name', v); },
};

const state = {
  me: null, build: null, catalog: null,
  lobbies: [], room: null, view: null, shown: null,
  chat: [], unread: 0,
  drawer: null, // 'props' | 'trades' | 'log' | 'chat' | 'menu'
  selected: null, tradeWith: null, card: null,
  animating: false,
};

function toast(msg, isErr) {
  const el = document.createElement('div');
  el.className = 'toast' + (isErr ? ' err' : '');
  el.textContent = msg;
  document.getElementById('toasts').appendChild(el);
  setTimeout(() => el.remove(), 3500);
}

// ---------- 3D scene ----------
const scene = createScene(document.getElementById('stage'), document.getElementById('floats'), {
  onTileClick: (i) => { state.selected = i; render(); },
});
fetch('/api/tycoon/board').then((r) => r.json()).then((b) => scene.build(b));
scene.setIdle(true);

// ---------- socket ----------
const socket = io({ transports: ['websocket', 'polling'] });
const emit = (ev, payload) => new Promise((res) => socket.timeout(8000).emit(ev, payload || {}, (err, r) => res(err ? { ok: false, error: 'The server did not respond.' } : r)));
async function call(ev, payload) { const r = await emit(ev, payload); if (!r.ok) toast(r.error, true); return r; }
const act = (payload) => call('game:action', payload);

socket.on('connect', async () => {
  const res = await emit('hello', { token: store.token, name: store.name });
  if (!res.ok) return toast(res.error, true);
  if (state.build && res.build !== state.build) return location.reload();
  state.build = res.build;
  store.token = res.token;
  state.me = res.id;
  route();
});
socket.on('disconnect', () => toast('Connection lost. Reconnecting…', true));
socket.on('lobbies', (list) => { state.lobbies = list.filter((l) => l.game.id === 'tycoon'); if (!state.room) render(); });
socket.on('kicked', () => { toast('The host removed you from the game.', true); go('/tycoon'); });
socket.on('chat', (m) => {
  state.chat.push(m);
  if (state.chat.length > 150) state.chat.shift();
  if (state.drawer !== 'chat' && !m.system) state.unread += 1;
  if (state.drawer === 'chat') renderDrawer(); else renderTopButtons();
});
socket.on('room', (room) => {
  if (room.code !== codeFromPath()) return;
  if (room.gameType !== 'tycoon') { location.href = `/room/${room.code}`; return; }
  state.room = room;
  if (room.view) queueView(room.view);
  else { if (state.shown) scene.reset(); state.view = null; state.shown = null; render(); }
});

// ---------- routing ----------
const codeFromPath = () => { const m = location.pathname.match(/^\/tycoon\/room\/([A-Za-z]{4})\/?$/); return m ? m[1].toUpperCase() : null; };
function go(path) { if (location.pathname !== path) history.pushState({}, '', path); route(); }
window.addEventListener('popstate', route);
async function route() {
  if (!state.me) return;
  const code = codeFromPath();
  if (!code) {
    if (state.room) { emit('room:leave'); state.room = null; state.view = null; state.shown = null; state.chat = []; }
    scene.setIdle(true);
    emit('lobbies:subscribe');
    return render();
  }
  if (!store.name) return render();
  emit('lobbies:unsubscribe');
  const res = await emit('room:join', { code });
  if (!res.ok) { toast(res.error, true); history.replaceState({}, '', '/tycoon'); route(); }
}

// ---------- animating game updates ----------
// Each update is replayed in order: dice tumble, pawn hops along the path, money pops, then the HUD.
let queue = Promise.resolve();
function queueView(v) { queue = queue.then(() => applyView(v)).catch((e) => { console.error(e); state.animating = false; render(); }); }

async function applyView(v) {
  let prev = state.shown;
  if (prev && prev.gameId !== v.gameId) { scene.reset(); prev = null; state.card = null; }
  state.view = v;
  const nameOf = (id) => (state.room && state.room.names[id]) || 'Player';
  if (!prev) {
    scene.setIdle(false);
    scene.sync(v, state.me, nameOf);
    if (v.turn && v.turn.dice) scene.showDice(v.turn.dice);
    scene.overview();
    state.shown = v;
    return render();
  }
  if (v.rollSeq !== prev.rollSeq && v.turn && v.turn.dice && v.trace && v.trace.seq === v.rollSeq) {
    state.animating = true;
    render();
    await scene.rollDice(v.turn.dice);
    const pid = v.trace.pid;
    for (const seg of v.trace.segs) {
      if (seg.walk) await scene.walk(pid, seg.from, seg.walk, 1);
      else if (seg.back) await scene.walk(pid, seg.from, seg.back, -1);
      else if (seg.jump != null) await scene.jump(pid, seg.jump);
    }
    const p = v.players.find((x) => x.id === pid);
    if (p && v.trace.segs.length) scene.flash(p.pos);
    state.animating = false;
  }
  // Money changes pop up over the pawns.
  for (const p of v.players) {
    const before = prev.players.find((x) => x.id === p.id);
    if (!before) continue;
    const passed = v.trace && v.trace.seq !== prev.rollSeq && v.trace.pid === p.id
      ? v.trace.segs.filter((sg) => sg.walk && sg.from + sg.walk >= 32).length * 200 : 0;
    const delta = p.money - before.money - passed; // Payday pops already played during the walk
    if (delta) scene.float(p.id, `${delta > 0 ? '+' : '−'}${$m(Math.abs(delta))}`, delta > 0 ? '#3ecf8e' : '#ff6b6b');
  }
  if (v.lastCard && (!prev.lastCard || v.lastCard.n !== prev.lastCard.n)) {
    const c = v.lastCard;
    state.card = c;
    // The card floats over the board without blocking anyone, then tidies itself away.
    setTimeout(() => { if (state.card === c) { state.card = null; render(); } }, 5000);
  }
  scene.sync(v, state.me, nameOf);
  if (v.turn && prev.turn && v.turn.pid !== prev.turn.pid && !v.over) {
    await scene.sleep(500);
    if (scene.follow) scene.overview();
  }
  state.shown = v;
  render();
}

// ---------- rendering ----------
const nameOf = (id) => (state.room && state.room.names[id]) || 'Player';
const P = (id) => state.view && state.view.players.find((p) => p.id === id);
const btn = (label, payload, cls = '', extra = '') => `<button class="btn ${cls}" data-act='${esc(JSON.stringify(payload))}' ${extra}>${label}</button>`;

function render() {
  const code = codeFromPath();
  if (!code) return renderLanding();
  if (!store.name) return renderNamePrompt(code);
  if (!state.room) { $ui.innerHTML = '<div class="center-card glass"><h2>Joining…</h2></div>'; return; }
  if (state.room.state === 'lobby' || !state.view) return renderWaiting();
  renderGame();
}

function renderLanding() {
  $ui.innerHTML = `
    <div class="landing">
      <div class="glass landing-card">
        <div class="brand">🏙️ Tycoon Town</div>
        <p class="muted">The 3D property-trading game for friends. Roll, buy, build, trade and bankrupt each other. The website is the bank.</p>
        <label class="field"><span>Your name</span><input id="name" maxlength="20" value="${esc(store.name)}" placeholder="Nickname" autocomplete="nickname"></label>
        <div class="row">
          <button class="btn primary big" data-cmd="create">🎲 Host a game</button>
          <label class="row small"><input type="checkbox" id="public" checked> Public</label>
        </div>
        <form class="row" data-form="join"><input id="code" maxlength="4" placeholder="CODE" style="text-transform:uppercase;letter-spacing:.2em;width:120px"><button class="btn">Join</button></form>
        <div class="lobbies"><div class="small muted"><span class="pulse"></span>Open games</div>
          ${state.lobbies.length ? state.lobbies.map((l) => `<div class="lobby-row"><div><b>${esc(l.name)}</b><div class="small muted">Host ${esc(l.host)} · ${l.players}/${l.maxPlayers} · ${l.state === 'lobby' ? 'waiting' : 'in game'}</div></div>
            <button class="btn small ${l.state === 'lobby' ? 'primary' : ''}" data-cmd="join" data-value="${l.code}" ${l.state !== 'lobby' || l.players >= l.maxPlayers ? 'disabled' : ''}>${l.state === 'lobby' ? 'Join' : 'Playing'}</button></div>`).join('')
            : '<div class="small muted" style="padding:8px 0">No open games yet. Host one!</div>'}
        </div>
        <a class="small muted" href="/">← Back to Party Lobby games</a>
      </div>
    </div>`;
}

function renderNamePrompt(code) {
  $ui.innerHTML = `<form class="center-card glass" data-form="name"><div class="brand">🏙️ Tycoon Town</div><p>Joining game <b>${esc(code)}</b></p>
    <label class="field"><span>Your name</span><input id="name" maxlength="20" placeholder="Nickname" required autofocus></label><button class="btn primary big">Join game</button></form>`;
}

function optionsHtml(r, isHost) {
  return (r.game.options || []).map((o) => {
    const cur = o.choices.find((c) => String(c.value) === String(r.options[o.key])) || o.choices[0];
    return isHost
      ? `<label class="field"><span>${esc(o.label)}</span><select data-option="${o.key}">${o.choices.map((c) => `<option value="${esc(c.value)}" ${c === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>`
      : `<div class="small"><span class="muted">${esc(o.label)}:</span> <b>${esc(cur.label)}</b></div>`;
  }).join('');
}

function renderWaiting() {
  const r = state.room;
  const isHost = r.hostId === state.me;
  const n = r.players.filter((p) => p.connected).length;
  $ui.innerHTML = `${topButtons()}
    <div class="landing"><div class="glass landing-card">
      <div class="brand">🏙️ ${esc(r.name)}</div>
      <div class="row"><span class="code">${r.code}</span><button class="btn small" data-cmd="copy">🔗 Copy invite link</button></div>
      <div class="players-list">${r.players.map((p) => `<div class="row"><span class="dot" style="background:${p.connected ? '#3ecf8e' : '#777'}"></span>${esc(p.name)}${p.id === state.me ? ' <span class="muted">(you)</span>' : ''}${p.id === r.hostId ? ' 👑' : ''}
        ${isHost && p.id !== state.me ? `<button class="btn tiny" data-cmd="kick" data-value="${p.id}">✕</button>` : ''}</div>`).join('')}</div>
      <div class="stack">${optionsHtml(r, isHost)}</div>
      ${isHost ? `<label class="row small"><input type="checkbox" data-cmd="public" ${r.isPublic ? 'checked' : ''}> Listed publicly</label>
        <button class="btn primary big" data-cmd="start" ${n < 2 ? 'disabled' : ''}>▶ Start game (${n} player${n === 1 ? '' : 's'})</button>
        ${n < 2 ? '<div class="small muted">Waiting for at least one more player. Share the invite link!</div>' : ''}`
        : '<div class="muted">Waiting for the host to start…</div>'}
    </div></div>${renderDrawerHtml()}`;
}

function topButtons() {
  const r = state.room;
  const isHost = r && r.hostId === state.me;
  return `<div class="topbar">
    <button class="btn icon" data-cmd="leave" title="Leave">⬅</button>
    ${r ? `<span class="code small-code">${r.code}</span>` : ''}
    <div class="spacer"></div>
    ${state.view ? `<button class="btn icon" data-cmd="drawer" data-value="props" title="Your properties">🏠</button>
      <button class="btn icon" data-cmd="drawer" data-value="trades" title="Trades">🤝${state.view.trades.some((t) => t.to === state.me) ? '<i class="badge-dot"></i>' : ''}</button>
      <button class="btn icon" data-cmd="drawer" data-value="log" title="What happened">📜</button>` : ''}
    <button class="btn icon" data-cmd="drawer" data-value="chat" title="Chat" id="chat-btn">💬${state.unread ? `<i class="badge-dot">${state.unread}</i>` : ''}</button>
    ${state.view ? `<button class="btn icon ${scene.follow ? 'on' : ''}" data-cmd="follow" title="Camera follows the action">🎥</button>
      <button class="btn icon" data-cmd="findme" title="Find my pawn">📍</button>
      <button class="btn icon" data-cmd="overview" title="Whole board">🗺️</button>` : ''}
    <button class="btn icon" data-cmd="fullscreen" title="Full screen">⛶</button>
    ${isHost && state.view ? '<button class="btn icon" data-cmd="drawer" data-value="menu" title="Host menu">⚙️</button>' : ''}
  </div>`;
}
function renderTopButtons() { const tb = document.querySelector('.topbar'); if (tb) tb.outerHTML = topButtons(); }

function playersBar(v) {
  return `<div class="players-bar">${v.players.map((p) => `
    <div class="pcard ${v.turn.pid === p.id && !v.over ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === state.me ? 'me' : ''}" style="--c:${p.color}">
      <span class="pdot"></span><div><div class="pname">${esc(nameOf(p.id))}${p.jail ? ' 🚔' : ''}</div>
      <div class="pmoney">${p.bankrupt ? '💀 out' : $m(p.money)}</div></div>
      ${!p.bankrupt && p.id !== state.me && !v.over && P(state.me) && !P(state.me).bankrupt ? `<button class="btn tiny" data-cmd="trade" data-value="${p.id}" title="Trade">🤝</button>` : ''}
    </div>`).join('')}</div>`;
}

const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function actionPanel(v) {
  const me = P(state.me);
  const t = v.turn;
  const cur = P(t.pid);
  const sp = v.board[cur.pos];
  if (v.over) return '';
  if (state.animating) return `<div class="action glass"><div class="muted">🎲 ${esc(nameOf(t.pid))} is moving…</div></div>`;
  const header = `<div class="turn-line"><span class="pdot" style="--c:${cur.color}"></span>${t.pid === state.me ? '<b>Your turn</b>' : `<b>${esc(nameOf(t.pid))}</b>'s turn`}${t.dice ? ` <span class="dice-txt">${DIE[t.dice[0]]}${DIE[t.dice[1]]}</span>` : ''}</div>`;
  let body = '';
  const myDebt = v.debts.find((d) => d.pid === state.me);
  if (myDebt) {
    body = `<div class="alert">You owe <b>${$m(myDebt.amount)}</b> for ${esc(myDebt.why)}. Cash ${$m(me.money)}. You can raise up to ${$m(v.myRaise)} by selling buildings or mortgaging (🏠 button).</div>
      <div class="row">${btn(`Pay ${$m(myDebt.amount)}`, { type: 'payDebt' }, 'primary', me.money < myDebt.amount ? 'disabled' : '')}${btn('💀 Go bankrupt', { type: 'bankrupt' }, 'danger', `data-confirm="${me.money + v.myRaise >= myDebt.amount ? 'You could still raise enough. Really give up?' : 'Declare bankruptcy?'}"`)}</div>`;
  } else if (v.debts.length) {
    body = `<div class="muted">⏳ Waiting for ${esc(nameOf(v.debts[0].pid))} to raise ${$m(v.debts[0].amount)}…</div>`;
  } else if (v.auction) {
    const a = v.auction;
    const can = me && !me.bankrupt;
    body = `<div class="alert">🔨 <b>Auction: ${esc(v.board[a.space].name)}</b> <span class="muted small">(list ${$m(v.board[a.space].price)})</span><br>
      ${a.bidder ? `Top bid <b>${$m(a.high)}</b> by ${esc(nameOf(a.bidder))}` : 'No bids yet'} · <span class="timer" data-countdown="${a.endsAt}">--</span></div>
      ${can ? `<div class="row">${[10, 50, 100].map((inc) => btn(`+${inc} → ${$m(a.high + inc)}`, { type: 'bid', amount: a.high + inc }, 'small', me.money < a.high + inc ? 'disabled' : '')).join('')}</div>` : ''}`;
  } else if (t.pid === state.me) {
    if (t.stage === 'roll') {
      body = me.jail
        ? `<div class="small">🚔 In Jail (try ${me.jail} of 3)</div><div class="row">${btn('🎲 Roll for doubles', { type: 'roll' }, 'primary big')}${btn(`Pay ${$m(v.jailFine)}`, { type: 'payJail' }, '', me.money < v.jailFine ? 'disabled' : '')}${me.jailCards ? btn('🔑 Use card', { type: 'useJailCard' }) : ''}</div>`
        : `<div class="row">${btn(t.dice && t.again ? '🎲 Doubles! Roll again' : '🎲 Roll the dice', { type: 'roll' }, 'primary big roll')}</div>`;
    } else if (t.stage === 'buy') {
      body = `<div class="buy-card" style="--c:${sp.color || '#888'}"><div class="buy-bar"></div><div class="buy-name">${esc(sp.name)}</div><div class="small muted">${sp.type === 'prop' ? `Rent from ${$m(sp.rents[0])}` : sp.type === 'transit' ? 'Transit stop' : 'Utility'}</div></div>
        <div class="row">${btn(`Buy for ${$m(sp.price)}`, { type: 'buy' }, 'primary big', me.money < sp.price ? 'disabled' : '')}${btn('Auction it', { type: 'decline' })}</div>`;
    } else if (t.stage === 'end') {
      body = `<div class="row">${btn('End turn ➡', { type: 'endTurn' }, 'primary big')}</div>`;
    }
  } else {
    const what = { roll: 'to roll', buy: `to decide on ${esc(sp.name)}`, end: 'to finish their turn' }[t.stage] || '';
    body = `<div class="muted">Waiting for ${esc(nameOf(t.pid))} ${what}…</div>`;
  }
  return `<div class="action glass">${header}${body}</div>`;
}

function propertyModal(v, i) {
  const sp = v.board[i];
  const owner = v.owner[i];
  const h = v.houses[i] || 0;
  const mine = owner === state.me;
  const info = { start: 'Collect $200 every time you pass.', jail: 'Just visiting, unless you were sent here.', free: 'Land here to scoop the Chill Zone pot.',
    gotojail: 'Go straight to Jail!', card: 'Draw a Surprise card.', tax: `Pay ${$m(sp.amount)}.` }[sp.type];
  const labels = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
  let table = '';
  if (sp.type === 'prop') table = sp.rents.map((r, k) => `<tr class="${owner && k === h ? 'cur' : ''}"><td>${labels[k]}${k === 0 ? ' <span class="muted">(×2 full set)</span>' : ''}</td><td>${$m(r)}</td></tr>`).join('') + `<tr><td>House cost</td><td>${$m(sp.house)}</td></tr>`;
  if (sp.type === 'transit') table = sp.rents.map((r, k) => `<tr><td>${k + 1} stop${k ? 's' : ''} owned</td><td>${$m(r)}</td></tr>`).join('');
  if (sp.type === 'utility') table = '<tr><td>Dice × 4 (× 10 with both)</td><td></td></tr>';
  const buttons = mine ? [
    sp.type === 'prop' && h < 5 ? btn(h === 4 ? `🏨 Hotel ${$m(sp.house)}` : `🏠 House ${$m(sp.house)}`, { type: 'build', space: i }, 'small') : '',
    sp.type === 'prop' && h > 0 ? btn(`Sell +${$m(sp.house / 2)}`, { type: 'sell', space: i }, 'small') : '',
    !v.mortgaged[i] ? btn(`🏦 Mortgage +${$m(sp.price / 2)}`, { type: 'mortgage', space: i }, 'small') : btn(`Unmortgage ${$m(Math.ceil(sp.price * 0.55))}`, { type: 'unmortgage', space: i }, 'small'),
  ].join('') : '';
  return `<div class="modal-bg" data-cmd="close"></div><div class="modal glass deed" style="--c:${sp.color || '#666'}">
    <div class="deed-bar">${sp.color ? '' : `<span style="font-size:28px">${sp.icon || ''}</span>`}<div>${esc(sp.name)}</div></div>
    <div class="deed-body">
      ${sp.price ? `<div class="small">${owner ? `Owned by <b>${esc(nameOf(owner))}</b>${v.mortgaged[i] ? ' · mortgaged (no rent)' : ''}${h ? ` · ${h === 5 ? 'hotel' : `${h} house${h > 1 ? 's' : ''}`}` : ''}` : `For sale · ${$m(sp.price)}`}</div>` : `<div>${info}</div>`}
      ${table ? `<table class="deed-table">${table}</table>` : ''}
      ${buttons ? `<div class="row">${buttons}</div>` : ''}
      <div class="row"><div class="spacer"></div><button class="btn small" data-cmd="close">Close</button></div>
    </div></div>`;
}

function tradeModal(v, pid) {
  const partner = P(pid);
  const me = P(state.me);
  const tradable = (owner) => Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === owner)
    .filter((i) => { const g = v.board[i].group; return !g || v.board.every((b, j) => b.group !== g || !(v.houses[j] > 0)); });
  const list = (owner, side) => tradable(owner).map((i) => `<label class="check"><input type="checkbox" data-tt="${side}" value="${i}"><span class="sw" style="background:${v.board[i].color || '#666'}"></span>${esc(v.board[i].name)}${v.mortgaged[i] ? ' <span class="muted">(M)</span>' : ''}</label>`).join('') || '<div class="muted small">Nothing tradable</div>';
  return `<div class="modal-bg" data-cmd="close"></div><div class="modal glass">
    <h3>🤝 Trade with ${esc(nameOf(pid))}</h3>
    <div class="trade-cols">
      <div><b>You give</b>${list(state.me, 'give')}<label class="field"><span>Cash (you have ${$m(me.money)})</span><input id="give-money" inputmode="numeric" placeholder="0"></label></div>
      <div><b>You get</b>${list(pid, 'get')}<label class="field"><span>Cash (they have ${$m(partner.money)})</span><input id="get-money" inputmode="numeric" placeholder="0"></label></div>
    </div>
    <div class="row"><span class="small muted">Streets with buildings can't be traded.</span><div class="spacer"></div><button class="btn" data-cmd="close">Cancel</button><button class="btn primary" data-cmd="send-trade" data-value="${pid}">Send offer</button></div></div>`;
}

function cardModal(c) {
  return `<div class="surprise" data-cmd="close-card"><div class="surprise-inner">
    <div class="surprise-head">🎁 SURPRISE!</div><div class="surprise-text">${esc(c.text)}</div><div class="small">${esc(nameOf(c.pid))} drew this · tap to close</div></div></div>`;
}

function overModal(v) {
  const isHost = state.room.hostId === state.me;
  return `<div class="modal-bg"></div><div class="modal glass over">
    <div class="brand">🏆 ${esc(nameOf(v.winner))} wins!</div><p class="muted">The Tycoon of the Town.</p>
    <table class="deed-table">${v.standings.map((s, k) => `<tr><td>${k + 1}. ${esc(nameOf(s.id))}${s.out ? ' 💀' : ''}</td><td>${s.out ? 'bankrupt' : $m(s.worth)}</td></tr>`).join('')}</table>
    ${isHost ? `<div class="row"><button class="btn primary" data-cmd="start">🔁 Play again</button><button class="btn" data-cmd="to-lobby">Back to lobby</button></div>` : '<p class="small muted">Waiting for the host…</p>'}</div>`;
}

function renderDrawerHtml() {
  const v = state.view;
  if (!state.drawer) return '';
  let body = '';
  if (state.drawer === 'chat') {
    body = `<h3>💬 Chat</h3><div class="chat-log">${state.chat.map((m) => (m.system ? `<div class="sys">${esc(m.text)}</div>` : `<div><b>${esc(m.name)}:</b> ${esc(m.text)}</div>`)).join('')}</div>
      <form class="row" data-form="chat"><input id="chat-input" maxlength="300" placeholder="Say something…" autocomplete="off" style="flex:1"><button class="btn">Send</button></form>`;
  } else if (state.drawer === 'log' && v) {
    body = `<h3>📜 What happened</h3><div class="log">${v.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>`;
  } else if (state.drawer === 'props' && v) {
    const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === state.me).sort((a, b) => a - b);
    body = `<h3>🏠 Your properties</h3>${mine.length ? mine.map((i) => { const sp = v.board[i]; const h = v.houses[i] || 0;
      return `<button class="prop-row ${v.mortgaged[i] ? 'mort' : ''}" data-cmd="select" data-value="${i}"><span class="sw" style="background:${sp.color || '#666'}"></span>${esc(sp.name)}<span class="spacer"></span>${h ? (h === 5 ? '🏨' : '🏠'.repeat(h)) : ''}${v.mortgaged[i] ? ' (M)' : ''}</button>`; }).join('')
      + '<p class="small muted">Tap a property (or its tile) to build, sell or mortgage. Own a whole colour set to build.</p>'
      : '<p class="muted">Nothing yet. Land on a street and buy it!</p>'}`;
  } else if (state.drawer === 'trades' && v) {
    const side = (x) => [x.money ? $m(x.money) : null, ...x.props.map((i) => esc(v.board[i].name))].filter(Boolean).join(' + ') || 'nothing';
    const inc = v.trades.filter((t) => t.to === state.me);
    const out = v.trades.filter((t) => t.from === state.me);
    body = `<h3>🤝 Trades</h3>${inc.map((t) => `<div class="offer"><b>${esc(nameOf(t.from))}</b> offers <b>${side(t.give)}</b>${t.get.money || t.get.props.length ? ` for your <b>${side(t.get)}</b>` : ' as a gift 🎁'}
        <div class="row">${btn('✅ Accept', { type: 'acceptTrade', id: t.id }, 'primary small')}${btn('Decline', { type: 'declineTrade', id: t.id }, 'small')}</div></div>`).join('')}
      ${out.map((t) => `<div class="offer muted">You offered ${esc(nameOf(t.to))} <b>${side(t.give)}</b>${t.get.money || t.get.props.length ? ` for <b>${side(t.get)}</b>` : ''} ${btn('Withdraw', { type: 'declineTrade', id: t.id }, 'small')}</div>`).join('')}
      ${!inc.length && !out.length ? '<p class="muted">No offers. Tap 🤝 next to a player at the top to make one.</p>' : ''}`;
  } else if (state.drawer === 'menu') {
    body = `<h3>⚙️ Host</h3><div class="stack"><button class="btn" data-cmd="advance">⏭ Force next step (if someone is stuck)</button><button class="btn danger" data-cmd="to-lobby">⏹ End game for everyone</button></div>`;
  }
  return `<div class="drawer glass"><button class="btn tiny close-x" data-cmd="drawer" data-value="">✕</button>${body}</div>`;
}
function renderDrawer() {
  const d = document.querySelector('.drawer');
  const html = renderDrawerHtml();
  if (d) d.outerHTML = html || '';
  else if (html) $ui.insertAdjacentHTML('beforeend', html);
  const log = document.querySelector('.chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  renderTopButtons();
}

function renderGame() {
  const v = state.view;
  const typing = document.activeElement && document.activeElement.id === 'chat-input' ? document.activeElement.value : null;
  const saved = {};
  document.querySelectorAll('#ui input[id]').forEach((el) => { saved[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
  const checks = [...document.querySelectorAll('#ui input[data-tt]:checked')].map((x) => `${x.dataset.tt}-${x.value}`);
  $ui.innerHTML = `${topButtons()}${playersBar(v)}
    ${v.endsAt && !v.over ? `<div class="clock glass">⏱️ <span class="timer" data-countdown="${v.endsAt}">--</span></div>` : ''}
    ${v.pot ? `<div class="pot glass">🛋️ Pot ${$m(v.pot)}</div>` : ''}
    ${actionPanel(v)}
    ${renderDrawerHtml()}
    ${state.selected != null ? propertyModal(v, state.selected) : ''}
    ${state.tradeWith && P(state.tradeWith) ? tradeModal(v, state.tradeWith) : ''}
    ${state.card && !state.animating ? cardModal(state.card) : ''}
    ${v.over ? overModal(v) : ''}`;
  for (const [id, val] of Object.entries(saved)) { const el = document.getElementById(id); if (el) { if (el.type === 'checkbox') el.checked = val; else el.value = val; } }
  checks.forEach((k) => { const [side, val] = k.split('-'); const el = document.querySelector(`#ui input[data-tt="${side}"][value="${val}"]`); if (el) el.checked = true; });
  if (typing != null) { const el = document.getElementById('chat-input'); if (el) { el.value = typing; el.focus(); } }
  const log = document.querySelector('.chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  tickTimers();
}

function tickTimers() {
  document.querySelectorAll('[data-countdown]').forEach((el) => {
    const s = Math.max(0, Math.ceil((Number(el.dataset.countdown) - Date.now()) / 1000));
    el.textContent = s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s}s`;
  });
}
setInterval(tickTimers, 500);

// ---------- events ----------
document.addEventListener('click', async (e) => {
  const a = e.target.closest('[data-act]');
  if (a && !a.disabled) {
    if (a.dataset.confirm && !confirm(a.dataset.confirm)) return;
    act(JSON.parse(a.dataset.act));
    return;
  }
  const c = e.target.closest('[data-cmd]');
  if (!c || c.disabled || c.tagName === 'SELECT' || c.type === 'checkbox') return;
  const val = c.dataset.value;
  switch (c.dataset.cmd) {
    case 'create': {
      const name = document.getElementById('name').value.trim();
      if (!name) return toast('Pick a name first.', true);
      store.name = name.slice(0, 20);
      await emit('setName', { name: store.name });
      const r = await call('room:create', { gameType: 'tycoon', name: `${store.name}'s Tycoon Town`, isPublic: document.getElementById('public').checked });
      if (r.ok) go(`/tycoon/room/${r.code}`);
      break;
    }
    case 'join': {
      const name = (document.getElementById('name') || {}).value || store.name;
      if (!name.trim()) return toast('Pick a name first.', true);
      store.name = name.trim().slice(0, 20);
      await emit('setName', { name: store.name });
      go(`/tycoon/room/${val}`);
      break;
    }
    case 'leave': go('/tycoon'); break;
    case 'copy': {
      const url = `${location.origin}/tycoon/room/${state.room.code}`;
      try { await navigator.clipboard.writeText(url); toast('Invite link copied!'); } catch { prompt('Copy this link:', url); }
      break;
    }
    case 'kick': if (confirm('Remove this player?')) call('room:kick', { id: val }); break;
    case 'start': call('room:start'); break;
    case 'to-lobby': if (confirm('End the game and go back to the lobby?')) { state.drawer = null; call('room:lobby'); } break;
    case 'advance': call('game:advance'); break;
    case 'drawer': state.drawer = val && state.drawer !== val ? val : null; if (state.drawer === 'chat') state.unread = 0; render(); break;
    case 'select': state.selected = Number(val); render(); break;
    case 'close': state.selected = null; state.tradeWith = null; render(); break;
    case 'close-card': state.card = null; render(); break;
    case 'trade': state.tradeWith = val; render(); break;
    case 'send-trade': {
      const props = (side) => [...document.querySelectorAll(`#ui input[data-tt="${side}"]:checked`)].map((x) => Number(x.value));
      const cash = (id) => Number((document.getElementById(id) || {}).value || 0) || 0;
      const r = await act({ type: 'propose', to: val, give: { money: cash('give-money'), props: props('give') }, get: { money: cash('get-money'), props: props('get') } });
      if (r.ok) { state.tradeWith = null; toast('Offer sent!'); render(); }
      break;
    }
    case 'follow': scene.setFollow(!scene.follow); renderTopButtons(); break;
    case 'findme': scene.focusPlayer(state.me); break;
    case 'overview': scene.overview(); break;
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen();
      else (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen || (() => toast('Full screen is not supported here. Try "Add to Home Screen".', true))).call(document.documentElement);
      break;
  }
});

document.addEventListener('input', (e) => { if (e.target.id === 'name' && e.target.value.trim()) store.name = e.target.value.trim().slice(0, 20); });

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.option) call('room:settings', { option: { key: el.dataset.option, value: el.value } });
  if (el.dataset.cmd === 'public') call('room:settings', { isPublic: el.checked });
});

document.addEventListener('submit', async (e) => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'join') {
    const code = document.getElementById('code').value.trim().toUpperCase();
    if (!/^[A-Z]{4}$/.test(code)) return toast('Codes are 4 letters.', true);
    const name = document.getElementById('name').value.trim();
    if (!name) return toast('Pick a name first.', true);
    store.name = name.slice(0, 20);
    await emit('setName', { name: store.name });
    go(`/tycoon/room/${code}`);
  } else if (f.dataset.form === 'name') {
    store.name = document.getElementById('name').value.trim().slice(0, 20);
    await emit('setName', { name: store.name });
    route();
  } else if (f.dataset.form === 'chat') {
    const input = document.getElementById('chat-input');
    if (!input.value.trim()) return;
    const r = await call('chat', { text: input.value });
    if (r.ok) input.value = '';
  }
});
