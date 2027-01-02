// The 6ix Tycoon: full-screen 3D client. Shares the party server, identity and rooms.
import { createScene, TOKEN_KINDS, TOKEN_EMOJI, TOKEN_NAMES, CHARACTERS, tileInfo } from './scene.js';
import { sfx } from './audio.js';

const $ui = document.getElementById('ui');
const $ribbon = document.getElementById('ribbon');
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// Icons: drop an icon file in /tycoon/icons/<name>.svg and add its name here, and every place that uses it
// switches from the emoji stand-in to the real icon.
// 'ink' icons are black artwork (shown white on the dark UI), 'line' icons are white outlines
const ICON_SRC = { market: 'market.svg', shares: 'shares.svg', trade: 'trade.svg', bank: 'bank.svg', guide: 'guide.svg', streets: 'streets.svg',
  menu: 'menu.png', close: 'close.png', sound: 'sound.png', mute: 'mute.png', location: 'location.png', home: 'home.png', expand: 'expand.png', settings: 'settings.png', camera: 'camera.png', trend: 'trend.png', refresh: 'refresh.png' };
const ICON_EMOJI = { cash: '💵', worth: '📈', streets: '🏙️', house: '🏠', hotel: '🏨', market: '📈', bank: '🏦', shark: '🦈', guide: '📘', shares: '📊', loan: '💳', frozen: '🏛️', trade: '🤝', close: '✕' };
const ic = (name) => (ICON_SRC[name] ? `<img class="ico ${ICON_SRC[name].endsWith('.svg') ? 'ink' : 'line'}" src="/tycoon/icons/${ICON_SRC[name]}" alt="" draggable="false">` : (ICON_EMOJI[name] || ''));
// chance a piece at "from" lands exactly on "to" on its next turn (doubles give a second roll)
// the living board: spaces on the open ring, and steps along it
const spaceAt = (v, i) => v.board[i] || v.board[0];
function ringStep(v, pos, n) { const r = v && v.ring; if (!r) return (pos + n + 32) % 32; const k = r.indexOf(pos); return k < 0 ? pos : r[((k + n) % r.length + r.length) % r.length]; }
function landChance(from, to, inJail) {
  const r = state.view && state.view.ring;
  const d = r ? (r.indexOf(to) < 0 || r.indexOf(from) < 0 ? -1 : (r.indexOf(to) - r.indexOf(from) + r.length) % r.length) : (to - from + 32) % 32;
  if (d < 0) return 0;
  const two = (k) => (k >= 2 && k <= 12 ? (6 - Math.abs(k - 7)) / 36 : 0);
  if (inJail) return d >= 2 && d <= 12 && d % 2 === 0 ? 1 / 36 : 0;
  let pr = two(d);
  for (let v = 2; v <= 12; v += 2) if (v < d) pr += (1 / 36) * two(d - v);
  return pr;
}
// the Finance Bro edition has its own look: monochrome city, graphite UI, money-green accents
let editionNow = null;
function applyEdition(ed) {
  if (ed === editionNow) return;
  editionNow = ed;
  document.body.classList.toggle('fin', ed === 'finance');
  try { scene.setEdition(ed); } catch { editionNow = null; } // the 3D scene may not exist yet: try again on the next render
}
const $m = (n) => '$' + Math.round(Number(n || 0)).toLocaleString('en-US');
const store = {
  get token() { return localStorage.getItem('pl_token'); },
  set token(v) { localStorage.setItem('pl_token', v); },
  get name() { return localStorage.getItem('pl_name') || ''; },
  set name(v) { localStorage.setItem('pl_name', v); },
};
const GROUP_ORDER = ['brown', 'sky', 'pink', 'orange', 'red', 'yellow', 'green', 'navy'];

const state = {
  me: null, build: null, board: null,
  lobbies: [], room: null, view: null, shown: null,
  chat: [], unread: 0,
  drawer: null, // 'props' | 'trades' | 'log' | 'chat' | 'menu'
  selected: null, tradeWith: null, card: null,
  animating: false,
  money: {}, // money currently displayed per player (animates towards the real value)
  result: null, // the dice result card shown after a roll
  charging: null, // { start } while the roll button is held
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
  onTileClick: (i) => { if (state.view) { state.selected = i; render(); } },
});
// Game updates wait until the board exists (the server sends the board once, here, not with every update).
let boardReadyResolve;
const boardReady = new Promise((r) => { boardReadyResolve = r; });
(async () => {
  try { await Promise.race([Promise.all([document.fonts.load('700 40px Montserrat'), document.fonts.load('800 40px Montserrat')]), new Promise((r) => setTimeout(r, 1500))]); } catch { /* fall back to system font */ }
  for (let attempt = 0; !state.board; attempt++) {
    try { state.board = await (await fetch('/api/tycoon/board')).json(); } catch { await new Promise((r) => setTimeout(r, Math.min(5000, 500 * 2 ** attempt))); }
  }
  scene.build(state.board);
  boardReadyResolve();
})();
scene.setIdle(true);
scene.setTime(localStorage.getItem('cf_time') || 'day');

// (ribbon(), moneyPop() and the moments director live further down, after the pop-up column.)
// Turn new log lines into big moments.
// ---------- BUSTED! ----------
function busted(pid) {
  const me = pid === state.me;
  const el = document.createElement('div');
  el.className = 'strobe';
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 2600);
  ribbon('🚨 BUSTED!', me ? 'You\'re going to The Don Jail!' : `${nameOf(pid)} is going to The Don Jail!`, '#e5484d', { now: true });
  sfx.busted();
  if (me && navigator.vibrate) navigator.vibrate([250, 120, 250, 120, 500]);
}
window.addEventListener('pointerdown', () => sfx.preload(), { once: true });

// ---------- money pop-up cards ----------
// Taxes, rent, Payday and card cash pop up as a big card, so nobody misses money changing hands.
// One column for everything that pops up mid-turn: banner, roll result, Surprise card, money.
const $popstack = document.createElement('div');
$popstack.id = 'popstack';
document.body.appendChild($popstack);
$popstack.appendChild(document.getElementById('ribbon'));
const $money = document.createElement('div');
$money.id = 'moneypop';
$popstack.appendChild($money);
// ---------- moments: what just happened, told one thing at a time in one place ----------
// Premium-feel rules: one card at a time; a banner and the money it moved are ONE card; a burst of the
// same thing (three houses in a row) is one card with a count; the queue speeds up when it grows or
// someone throws the dice; and it waits while you're using a card or menu, so it never covers it.
const momentQ = [];
let momentCur = null;
const overlayOpen = () => !!state.guide || state.selected != null || !!state.tradeWith || !!state.cardPause || state.drawer === 'props' || (state.drawer || '').startsWith('player:');
function moneyOf(e) {
  const mine = e.from === state.me || e.to === state.me;
  const cls = e.from === state.me ? 'loss' : e.to === state.me ? 'gain' : e.from ? 'loss' : 'gain';
  const label = e.from === state.me ? (e.to ? `You paid ${nameOf(e.to)}` : 'You paid')
    : e.to === state.me ? (e.from ? `${nameOf(e.from)} paid you` : 'You collected')
      : e.from ? `${nameOf(e.from)} paid${e.to ? ` ${nameOf(e.to)}` : ''}` : `${nameOf(e.to)} collected`;
  const why = e.why.replace(/^(a|the) /, '');
  return { amount: e.amount, cls, label, mine, why: why.charAt(0).toUpperCase() + why.slice(1), icon: e.icon || '💵' };
}
function momentHtml(m) {
  const n = m.count > 1 ? `<span class="m-count">×${m.count}</span>` : '';
  if (m.title) {
    const amt = m.money ? `<div class="m-amt ${m.money.cls}">${m.money.cls === 'loss' ? '−' : '+'}${$m(m.money.amount)}</div>` : '';
    return `<div class="ribbon-inner moment" style="--rc:${m.color}"><div class="ribbon-title">${esc(m.title)}${n}</div>${m.sub ? `<div class="ribbon-sub">${esc(m.sub)}</div>` : ''}${amt}</div>`;
  }
  const mo = m.money;
  return `<div class="money-pop moment ${mo.cls} ${mo.mine ? '' : 'other'}">
    <div class="mp-icon">${mo.icon}</div><div class="mp-body"><div class="mp-label">${esc(mo.label)}${n}</div>
    <div class="mp-amount">${mo.cls === 'loss' ? '−' : '+'}${$m(mo.amount)}</div>
    <div class="mp-why">${esc(mo.why)}</div></div></div>`;
}
const holdFor = () => (momentQ.length >= 3 ? 950 : momentQ.length >= 1 ? 1350 : m0Hold());
const m0Hold = () => 2000;
function moment(m) {
  m.count = m.count || 1;
  // same thing again while it's still on screen: count it up instead of queueing another card
  if (m.key && momentCur && momentCur.m.key === m.key && !momentCur.leaving) {
    mergeInto(momentCur.m, m);
    $ribbon.firstElementChild.outerHTML = momentHtml(momentCur.m);
    $ribbon.firstElementChild.classList.add('bump');
    holdMoment(1400);
    return;
  }
  const same = m.key && momentQ.find((x) => x.key === m.key);
  if (same) { mergeInto(same, m); return; }
  if (m.now) { momentQ.unshift(m); hurryMoments(); } else momentQ.push(m);
  // never let a backlog build: drop the least important waiting cards first
  while (momentQ.length > 5) { const k = momentQ.findIndex((x) => x.low || !x.money); momentQ.splice(k >= 0 ? k : 0, 1); }
  if (!momentCur) nextMoment();
}
function mergeInto(a, b) {
  a.count += b.count;
  if (a.money && b.money && a.money.cls === b.money.cls) a.money.amount += b.money.amount;
  if (b.sub) a.sub = a.countSub ? a.countSub(a.count) : b.sub;
}
function holdMoment(ms) {
  if (!momentCur) return;
  clearTimeout(momentCur.timer);
  momentCur.timer = setTimeout(leaveMoment, ms);
}
function leaveMoment() {
  if (!momentCur) return;
  momentCur.leaving = true;
  const el = $ribbon.firstElementChild;
  if (el) el.classList.add('out');
  setTimeout(() => { momentCur = null; $ribbon.innerHTML = ''; nextMoment(); }, 240);
}
function nextMoment() {
  if (momentCur) return;
  if (!momentQ.length) return;
  // wait while a card or menu is open (it's what you're looking at); the money counters still update
  if (overlayOpen()) { setTimeout(nextMoment, 300); return; }
  const m = momentQ.shift();
  if (m.low && momentQ.length) { nextMoment(); return; }
  momentCur = { m, leaving: false, timer: null };
  $ribbon.innerHTML = momentHtml(m);
  if (m.sound) sfx[m.sound]?.();
  holdMoment(holdFor());
}
// A new throw: whatever is being told wraps up quickly so the dice have the stage.
function hurryMoments() {
  momentQ.forEach((x) => { x.low = x.low || !x.money; });
  if (momentCur && !momentCur.leaving) holdMoment(250);
}
function ribbon(title, sub, color, extra = {}) { moment({ title, sub, color, ...extra }); }
function moneyPop(e) { const mo = moneyOf(e); moment({ money: mo, key: `cash|${e.why.split(' ')[0]}|${e.from}|${e.to}` }); }

// Log lines that deserve a card, and the money each one moved: told together, once.
const PICKS = [
  [(t) => t.startsWith('🏠'), 'SOLD!', '#18b46b', /^buying /, 'cash'],
  [(t) => t.startsWith('🔨 Sold!'), 'GOING, GOING, GONE!', '#ff9f1c', /^winning /, 'gavel'],
  [(t) => t.startsWith('🔨') && t.includes('auction'), 'AUCTION!', '#ff9f1c', null, 'gavel'],
  [(t) => t.startsWith('💸') && t.includes('rent'), 'RENT PAID', '#ef233c', /rent/, null],
  [(t) => t.startsWith('🏗️'), 'NEW BUILDING!', '#06d6a0', /^building on /, 'build'],
  [(t) => t.startsWith('☕'), 'JACKPOT!', '#ffb703', /Tims Run pot/, 'fanfare'],
  [(t) => t.startsWith('⏱️'), 'OVERTIME!', '#e5484d', null, null],
  [(t) => t.startsWith('💀'), 'BANKRUPT!', '#6b7280', null, null],
  [(t) => t.startsWith('🤝'), 'DEAL!', '#8f6bff', /^a trade$/, 'cash'],
  [(t) => t.startsWith('🙅'), 'TRADE DECLINED', '#6b7280', null, 'pay'],
  [(t) => /withdrew a trade offer/.test(t), 'OFFER WITHDRAWN', '#6b7280', null, null],
  [(t) => t.startsWith('🏆'), 'WINNER!', '#ffb703', null, 'fanfare'],
  [(t) => t.startsWith('📈') && t.includes('in dividends'), 'DIVIDENDS!', '#18b46b', /^dividends/, 'cash'],
  [(t) => t.startsWith('🦈') && t.includes("couldn't repay"), 'THE SHARK CAME TO COLLECT', '#e5484d', null, 'busted'],
  [(t) => t.startsWith('🏦') && t.includes("couldn't repay"), 'FORECLOSED!', '#6b7280', null, 'pay'],
  [(t) => t.startsWith('🏛️ The CRA froze'), 'FROZEN BY THE CRA', '#5b6af5', null, null],
  [(t) => /^📉 Every share price fell/.test(t), 'MARKET CRASH!', '#e5484d', null, 'pay'],
  [(t) => /^📈 Every share price rose/.test(t), 'BULL RUN!', '#18b46b', null, 'fanfare'],
  [(t) => t.startsWith('🏛️') && t.includes('bailout'), 'BAILOUT!', '#5b6af5', /bailout/, 'cash'],
];
// Banknotes fly between the player cards (or to and from the bank at the top) for every payment,
// so it's obvious where money went. More money, more notes (up to 7).
function billFlow(e) {
  const card = (pid) => pid && document.querySelector(`.pcard[data-pid="${pid}"]`);
  const bank = () => document.querySelector('.pot-chip') || null;
  const at = (el, fallbackY) => { if (el) { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height * 0.42 }; } return { x: innerWidth / 2, y: fallbackY }; };
  const fromEl = card(e.from); const toEl = card(e.to);
  if (!fromEl && !toEl) return;
  const a = at(fromEl || bank(), 64); const b = at(toEl || bank(), 64);
  if (Math.hypot(b.x - a.x, b.y - a.y) < 30) return;
  const n = Math.max(2, Math.min(7, Math.round(Math.log10(Math.max(10, e.amount)) * 2.2)));
  const lift = Math.min(160, 60 + Math.abs(b.x - a.x) * 0.25);
  for (let k = 0; k < n; k++) {
    const note = document.createElement('div');
    note.className = 'bill';
    document.body.appendChild(note);
    const jx = (Math.random() - 0.5) * 26; const jy = (Math.random() - 0.5) * 14;
    const mid = { x: (a.x + b.x) / 2 + jx, y: Math.min(a.y, b.y) - lift + jy };
    const spin = (Math.random() - 0.5) * 50;
    const frames = [0, 0.25, 0.5, 0.75, 1].map((t) => {
      const x = (1 - t) ** 2 * a.x + 2 * (1 - t) * t * mid.x + t * t * b.x;
      const y = (1 - t) ** 2 * a.y + 2 * (1 - t) * t * mid.y + t * t * b.y;
      return { transform: `translate(${x - 14}px, ${y - 8}px) rotate(${spin * (t - 0.5) * 2}deg) scale(${t < 0.15 ? 0.6 + t * 2.6 : t > 0.85 ? 1 - (t - 0.85) * 3 : 1})`, opacity: t > 0.92 ? 0 : 1 };
    });
    note.animate(frames, { duration: 900, delay: k * 85, easing: 'cubic-bezier(.45,.05,.35,1)', fill: 'both' }).onfinish = () => note.remove();
  }
  // the card that pays dips, the card that's paid glows
  if (fromEl) fromEl.animate([{ transform: 'none' }, { transform: 'translateY(3px) scale(.985)' }, { transform: 'none' }], { duration: 380 });
  if (toEl) setTimeout(() => toEl.animate([{ boxShadow: '0 0 0 0 rgba(78,226,143,0)' }, { boxShadow: '0 0 0 3px rgba(78,226,143,.85), 0 0 24px rgba(78,226,143,.5)' }, { boxShadow: '0 0 0 0 rgba(78,226,143,0)' }], { duration: 650 }), 800 + (n - 1) * 85);
}
function momentsFor(entries, cash) {
  cash.forEach((c) => { try { billFlow(c); } catch { /* cosmetic only */ } });
  const strip = (t) => t.replace(/^\p{Extended_Pictographic}\uFE0F?\s*/u, '');
  const used = new Set();
  for (const { text } of entries) {
    const pick = PICKS.find(([test]) => test(text));
    if (!pick) continue;
    const [, title, color, re, sound] = pick;
    let sub = strip(text).replace(/^Sold! /, '').replace(/^OVERTIME! Nobody has gone broke in a long time: /, '');
    const e = re && cash.find((c) => !used.has(c) && re.test(c.why));
    if (title === 'DEAL!') cash.filter((c) => c.why === 'a trade').forEach((c) => used.add(c));
    if (e) used.add(e);
    const pid = e ? e.from || e.to : null;
    const m = { title, sub, color, sound, money: e && title !== 'DEAL!' ? moneyOf(e) : null };
    if (title === 'NEW BUILDING!' && pid) { m.key = `build|${pid}`; m.countSub = (n) => `${nameOf(pid)} put up ${n} buildings`; }
    if (title === 'SOLD!' && pid) m.key = `sold|${pid}`;
    moment(m);
  }
  cash.filter((c) => !used.has(c)).forEach(moneyPop);
}

// ---------- socket ----------
// The token goes with every (re)connection so the server knows us before any queued action arrives.
// Connect over plain HTTP first, then upgrade to a WebSocket when the network allows it. Networks that
// block or cut WebSockets (some school/work/public WiFi, some carriers) keep working over HTTP.
const socket = io({ transports: ['polling', 'websocket'], upgrade: true, auth: (cb) => cb({ token: store.token || undefined, name: store.name }) });
// After a reconnect, actions wait until the server knows who we are again (instead of failing).
let helloDone;
let ready = new Promise((r) => { helloDone = r; });
const send = (ev, payload) => new Promise((res) => socket.timeout(8000).emit(ev, payload || {}, (err, r) => res(err ? { ok: false, error: 'The server did not respond.' } : r)));
const emit = async (ev, payload) => {
  if (ev !== 'hello') await Promise.race([ready, new Promise((r) => setTimeout(r, 10000))]);
  return send(ev, payload);
};
async function call(ev, payload) { const r = await emit(ev, payload); if (!r.ok) toast(r.error, true); return r; }
const act = (payload) => call('game:action', payload);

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

socket.on('connect', async () => {
  const res = await emit('hello', { token: store.token, name: store.name });
  if (!res.ok) return toast(res.error, true);
  // A new version was deployed. Never reload in the middle of a game: pick it up once you're out of it.
  if (state.build && res.build !== state.build) {
    if (state.room && state.room.state === 'playing') { state.updateWaiting = true; toast('An update is ready. It applies after this game.'); }
    else return location.reload();
  }
  state.build = res.build;
  store.token = res.token;
  state.me = res.id;
  helloDone();
  route();
});
socket.on('disconnect', () => { ready = new Promise((r) => { helloDone = r; }); });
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

socket.on('lobbies', (list) => { state.lobbies = list.filter((l) => l.game.id === 'tycoon'); if (!state.room) render(); });
// ---------- taking a seat back from another device ----------
async function offerSeat(code) {
  const r = await emit('room:seats', { code });
  if (!r.ok || !r.seats.length) return false;
  const box = document.createElement('div');
  box.className = 'seat-pick';
  box.innerHTML = `<div class="modal-bg"></div><div class="modal glass"><div class="pc-title">🎟️ GAME IN PROGRESS</div>
    <p class="small">On a different phone or browser? Pick your player and the host will be asked to let you back in.</p>
    <div class="stack">${r.seats.map((s) => `<button class="btn green" data-seat="${s.id}">I'm ${esc(s.name)}</button>`).join('')}</div>
    <button class="btn small" data-seat="">Cancel</button></div>`;
  document.body.appendChild(box);
  return new Promise((resolve) => {
    box.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-seat]');
      if (!b) return;
      if (!b.dataset.seat) { box.remove(); resolve(false); return; }
      const q = await emit('room:requestSeat', { code, seatId: b.dataset.seat });
      if (!q.ok) { toast(q.error, true); return; }
      if (q.waiting) box.querySelector('.modal').innerHTML = '<div class="pc-title">⏳ ASKED THE HOST</div><p class="small">Waiting for the host to approve…</p>';
      resolve(true);
    });
  });
}
socket.on('seatResult', (r) => {
  document.querySelectorAll('.seat-pick').forEach((x) => x.remove());
  if (!r.ok) { toast(r.error, true); history.replaceState({}, '', '/tycoon'); route(); return; }
  state.me = r.id;
  toast('🎟️ You\'re back in!');
});
socket.on('seatRequest', ({ reqId, from, seat }) => {
  const yes = confirm(`${from} says they're ${seat} on another device and wants that seat back. Let them in?`);
  emit('room:answerSeat', { reqId, yes });
});

// The server's card list rides along in this browser too (sealed, so it can't be read or changed),
// so if the server restarts and forgets it, this browser gives it back.
socket.on('config:save', ({ data }) => { try { localStorage.setItem('pl_cfg', data); } catch { /* storage blocked */ } });
socket.on('connect', () => { const cfg = localStorage.getItem('pl_cfg'); if (cfg) socket.emit('config:restore', { data: cfg }); });
socket.on('announce', ({ text }) => { ribbon('📢 ANNOUNCEMENT', text, '#5b6af5'); toast(`📢 ${text}`); });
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
  if (room.state === 'lobby') localStorage.removeItem(SNAP + room.code);
  const savedPiece = localStorage.getItem('cf_piece');
  const meP = room.players.find((p) => p.id === state.me);
  if (room.state === 'lobby' && savedPiece && meP && !meP.piece && !room.players.some((p) => p.piece === savedPiece) && !state.pieceTried) {
    state.pieceTried = true;
    emit('room:piece', { piece: savedPiece });
  }
  if (room.state !== 'playing' && state.updateWaiting) { location.reload(); return; }
  if (room.view) queueView(room.view);
  else { if (state.shown) scene.reset(); state.view = null; state.shown = null; scene.setIdle(true); render(); }
});

// ---------- routing ----------
const codeFromPath = () => { const m = location.pathname.match(/^\/tycoon\/room\/([A-Za-z]{4})\/?$/); return m ? m[1].toUpperCase() : null; };
function go(path) { if (location.pathname !== path) history.pushState({}, '', path); route(); }
window.addEventListener('popstate', route);
async function route() {
  if (!state.me) return;
  const code = codeFromPath();
  if (!code && state.updateWaiting && !state.room) { location.reload(); return; }
  if (!code) {
    if (state.room) {
      // back to the menu mid-game just steps away; only the Leave button gives the seat up
      const inGame = state.room.state === 'playing' && state.view && !state.leaving;
      emit(inGame ? 'room:stepAway' : 'room:leave');
      state.leaving = false;
      state.room = null; state.view = null; state.shown = null; state.chat = []; scene.reset();
    }
    scene.setIdle(true);
    emit('lobbies:subscribe');
    return render();
  }
  if (!store.name) return render();
  emit('lobbies:unsubscribe');
  const res = await joinOrRestore(code);
  if (!res.ok && /in progress/.test(res.error || '') && await offerSeat(code)) return;
  if (!res.ok) { toast(res.error, true); history.replaceState({}, '', '/tycoon'); route(); }
}

// ---------- animating game updates ----------
// Each update is replayed in order: dice tumble, pawn hops along the path, money pops, banners, then the HUD.
let queue = Promise.resolve();
// Updates play in order with their animations. If they pile up (the phone slept, the tab was hidden),
// stale ones are skipped and the latest is shown at once, so you're never minutes behind.
let backlog = 0;
let latestView = null;
function queueView(v) {
  latestView = v;
  backlog += 1;
  queue = queue.then(() => boardReady).then(() => {
    backlog -= 1;
    const behind = backlog > 2 || document.hidden;
    if (behind && v !== latestView) return undefined;
    return applyView(v, behind);
  }).catch((e) => { console.error(e); state.animating = false; render(); });
}

async function applyView(v, instant = false) {
  if (!v.board) v.board = state.board;
  let prev = state.shown;
  if (instant && prev && prev.gameId === v.gameId) {
    scene.hideTarget(true);
    state.view = v;
    state.animating = false; state.result = null; state.card = null;
    scene.hideDice();
    scene.sync(v, state.me, (id) => (state.room && state.room.names[id]) || 'Player', pieceOf);
    v.players.forEach((p) => { state.money[p.id] = p.money; });
    state.shown = v;
    return render();
  }
  if (prev && prev.gameId !== v.gameId) { scene.reset(); prev = null; state.card = null; state.money = {}; }
  state.view = v;
  const nameOf = (id) => (state.room && state.room.names[id]) || 'Player';
  if (!prev) {
    scene.setIdle(false);
    scene.sync(v, state.me, nameOf, pieceOf);
    if (v.turn && v.turn.dice && v.turn.stage === 'rolled') scene.showDice(v.turn.dice, v.players.find((x) => x.id === v.turn.pid).pos);
    scene.overview();
    v.players.forEach((p) => { state.money[p.id] = p.money; });
    state.shown = v;
    return render();
  }
  // 1) The throw: dice fly with the thrower's power, then the result card pops up.
  if (v.rollSeq !== prev.rollSeq && v.turn && v.turn.dice) {
    hurryMoments();
    state.animating = 'roll';
    state.result = null;
    render();
    sfx.throwDice();
    const power = v.turn.power ?? 0.5;
    setTimeout(() => sfx.diceLand(power), 500 + power * 500);
    await scene.rollDice(v.turn.dice, power, v.players.find((x) => x.id === v.turn.pid).pos);
    const [a, b] = v.turn.dice;
    const stillJailed = v.turn.stage === 'end' && v.players.find((x) => x.id === v.turn.pid).jail > 0 && !v.turn.pending;
    state.result = { a, b, total: a + b, doubles: a === b, pid: v.turn.pid, kind: v.turn.pending ? v.turn.pending.kind : stillJailed ? 'jailed' : null, seq: v.rollSeq };
    sfx.reveal();
    // show everyone where this roll lands: a marker with the player's piece and the number
    if (v.turn.pending) {
      const roller = v.players.find((x) => x.id === v.turn.pid);
      const dest = v.turn.pending.kind === 'speeding' ? 8 : ringStep(v, roller.pos, v.turn.pending.total);
      scene.showTarget(dest, roller.color, v.turn.pending.kind === 'speeding' ? '🚨' : String(v.turn.pending.total), TOKEN_EMOJI[kindOf(roller.id)], v.turn.pending.kind === 'speeding' ? null : roller.pos, v.turn.pending.kind === 'speeding' ? 0 : v.turn.pending.total);
    }
    if (!v.turn.pending) { const r = state.result; setTimeout(() => { if (state.result === r) { state.result = null; render(); } }, 2600); }
    state.animating = false;
  }
  // 2) GO pressed: the piece hops space by space with a countdown, then lands.
  let landing = null;
  if (v.moveSeq !== prev.moveSeq && v.trace && v.trace.seq === v.moveSeq) {
    state.animating = 'move';
    state.result = null;
    render();
    scene.hideDice();
    const pid = v.trace.pid;
    const segs = v.trace.segs;
    scene.setPayday(v.payday ?? 200);
    let hop = 0;
    for (let k = 0; k < segs.length; k++) {
      const seg = segs[k];
      const n = seg.walk || seg.back;
      if (seg.walk && k > 0 && segs.slice(0, k).some((x) => x.card)) {
        // a card sent the piece somewhere: one quick flight, not a hop across every space
        sfx.card();
        const passes = seg.path ? seg.path.includes(0) : seg.from + seg.walk >= 32;
        await scene.flyTo(pid, seg.path ? seg.path[seg.path.length - 1] : (seg.from + seg.walk) % 32, passes ? (v.payday ?? 200) : 0);
      } else if (n) {
        const kind = kindOf(pid);
        sfx.moveStart(kind, n);
        await scene.walk(pid, seg.from, n, seg.walk ? 1 : -1, (step, total) => {
          sfx.step(kind, hop++);
          if (k === 0 && seg.walk) scene.passStep(step);
          if (total - step > 0) scene.float(pid, String(total - step), '#ffe27a', 'count');
        }, seg.path);
      } else if (seg.jump != null) {
        // BUSTED: you know instantly. Strobe, siren, cruisers, bars, and a helicopter to The Don Jail.
        busted(pid);
        sfx.siren(7);
        await scene.arrest(pid, seg.jump, {
          onBars: () => { sfx.bars(); sfx.cuffs(); },
          onHeli: () => sfx.helicopter(4.8),
          onLand: () => sfx.bars(),
        });
      }
      else if (seg.card) {
        // Stop on the Surprise space, show the card, and only then make the move it causes.
        const more = k < segs.length - 1;
        sfx.land();
        scene.flash(seg.at);
        sfx.card();
        const c = { text: seg.card, pid, n: seg.n };
        state.card = c;
        state.cardN = seg.n;
        state.cardPause = true;
        render();
        await scene.sleep(3200);
        state.cardPause = false;
        if (state.card === c) state.card = null;
        render();
        if (more) await scene.sleep(300);
      }
    }
    scene.hideTarget();
    const p = v.players.find((x) => x.id === pid);
    if (p && segs.length && !segs[segs.length - 1].card) {
      sfx.land();
      scene.flash(p.pos);
      const sp = spaceAt(v, p.pos);
      const owner = v.owner[p.pos];
      const sub = sp.price ? (owner ? (owner === pid ? 'Your own street' : `Owned by ${nameOf(owner)}`) : `For sale · ${$m(sp.price)}`) : '';
      landing = { pid, title: sp.name.toUpperCase(), sub, color: sp.color || '#5b6af5', forSaleMine: pid === state.me && sp.price && !owner };
    }
    state.animating = false;
  }
  for (const p of v.players) {
    const before = prev.players.find((x) => x.id === p.id);
    if (!before) continue;
    const passed = v.trace && v.moveSeq !== prev.moveSeq && v.trace.pid === p.id
      ? v.trace.segs.filter((sg) => sg.walk && (sg.path ? sg.path.includes(0) : sg.from + sg.walk >= 32)).length * (v.payday ?? 200) : 0;
    const delta = p.money - before.money - passed;
    if (delta) scene.float(p.id, `${delta > 0 ? '+' : '−'}${$m(Math.abs(delta))}`, delta > 0 ? '#3ecf8e' : '#ff6b6b');
    if (p.id === state.me && delta > 0) sfx.cash();
    if (p.id === state.me && delta < 0) sfx.pay();
  }
  const lastCash = prev.cash && prev.cash.length ? prev.cash[prev.cash.length - 1].n : 0;
  const cashNew = (v.cash || []).filter((e) => e.n > lastCash);
  cashNew.forEach((e) => scene.cashFlow(e.from, e.to, e.amount));
  const lastN = prev.log.length ? prev.log[prev.log.length - 1].n : 0;
  // where you landed only gets its own card when nothing else tells the story (rent, tax, your buy card)
  if (landing && !landing.forSaleMine && !cashNew.some((e) => e.from === landing.pid)) ribbon(landing.title, landing.sub, landing.color);
  momentsFor(v.log.filter((l) => l.n > lastN), cashNew);
  if (v.lastCard && (!prev.lastCard || v.lastCard.n !== prev.lastCard.n) && v.lastCard.n !== state.cardN) {
    const c = v.lastCard;
    state.card = c;
    setTimeout(() => { if (state.card === c) { state.card = null; render(); } }, 5000);
  }
  scene.sync(v, state.me, nameOf, pieceOf);
  if (v.turn && prev.turn && v.turn.pid !== prev.turn.pid && !v.over) {
    await scene.sleep(700);
    if (scene.follow) scene.overview();
    const nextP = v.players.find((x) => x.id === v.turn.pid);
    if (v.turn.pid === state.me) ribbon('YOUR TURN!', 'Hold ROLL to power up your throw', nextP.color, { key: 'turn', sound: 'fanfare' });
    else ribbon(`${nameOf(v.turn.pid).toUpperCase()}'S TURN`, 'Wait for them to roll', nextP.color, { key: 'turn', low: true });
  }
  // your buy/auction decision: frame the street above the card so it isn't hidden behind it
  if (v.turn && v.turn.pid === state.me && v.turn.stage === 'buy' && !(prev.turn && prev.turn.stage === 'buy')) {
    const meP = v.players.find((x) => x.id === state.me);
    if (meP) scene.frameForCard(meP.pos);
  }
  state.shown = v;
  render();
}

// Money counters roll up and down like a game score.
function tickMoney() {
  const v = state.view;
  // Balances wait until the piece has landed, so the card or money pop-up isn't spoiled.
  if (v && state.animating !== 'move') {
    for (const p of v.players) {
      const cur = state.money[p.id] ?? p.money;
      if (cur === p.money) continue;
      const step = Math.max(1, Math.ceil(Math.abs(p.money - cur) / 12));
      const next = cur < p.money ? Math.min(p.money, cur + step) : Math.max(p.money, cur - step);
      state.money[p.id] = next;
      const el = document.querySelector(`[data-money="${p.id}"]`);
      if (el) { el.textContent = $m(next); el.classList.toggle('up', next < p.money || cur < next); el.classList.toggle('down', cur > next); }
    }
  }
  requestAnimationFrame(tickMoney);
}
requestAnimationFrame(tickMoney);

// ---------- rendering ----------
const nameOf = (id) => (state.room && state.room.names[id]) || 'Player';
const P = (id) => state.view && state.view.players.find((p) => p.id === id);
// each player's chosen piece (or a default by seat order)
const pieceOf = (id) => { const rp = state.room && state.room.players.find((p) => p.id === id); return rp && rp.piece; };
const kindOf = (id) => { const i = state.view ? state.view.players.findIndex((p) => p.id === id) : 0; return pieceOf(id) || TOKEN_KINDS[Math.max(0, i) % TOKEN_KINDS.length]; };
const btn = (label, payload, cls = '', extra = '') => `<button class="btn ${cls}" data-act='${esc(JSON.stringify(payload))}' ${extra}>${label}</button>`;
const logo = (size = '') => `<div class="logo ${size}"><span class="logo-top">${editionNow === 'finance' ? 'Finance Bro Edition' : '🍁 Tycoon'}</span><span class="logo-main">THE 6IX</span></div>`;

function render() {
  const code = codeFromPath();
  if (!code) return renderLanding();
  if (!store.name) return renderNamePrompt(code);
  if (!state.room) { $ui.innerHTML = `<div class="center-card glass">${logo()}<p class="muted">Joining…</p></div>`; return; }
  applyEdition(state.room.state === 'lobby' || !state.view ? (state.room.options && state.room.options.edition) || 'classic' : state.view.edition || 'classic');
  if (state.room.state === 'lobby' || !state.view) return renderWaiting();
  renderGame();
}

function renderLanding() {
  $ui.innerHTML = `
    <div class="landing">
      <div class="glass landing-card">
        ${logo('big')}
        <p class="tagline">Buy up Toronto, from Thorncliffe Park to The Bridle Path. Build hotels on Aftab Tower, bankrupt the crew, run the 6ix.</p>
        <label class="field"><span>Your name</span><input id="name" maxlength="20" value="${esc(store.name)}" placeholder="Nickname" autocomplete="nickname"></label>
        <button class="btn gold big" data-cmd="create">🎲 HOST A GAME</button>
        <label class="row small" style="justify-content:center"><input type="checkbox" id="public" checked> List it publicly</label>
        <form class="row join-row" data-form="join"><input id="code" maxlength="4" placeholder="CODE" style="text-transform:uppercase;letter-spacing:.25em;flex:1"><button class="btn">JOIN</button></form>
        <div class="lobbies"><div class="section-title"><span class="pulse"></span>OPEN GAMES</div>
          ${state.lobbies.length ? state.lobbies.map((l) => `<div class="lobby-row"><div><b>${esc(l.name)}</b><div class="small muted">Host ${esc(l.host)} · ${l.players}/${l.maxPlayers} players · ${l.state === 'lobby' ? 'waiting' : 'in game'}</div></div>
            <button class="btn small ${l.state === 'lobby' ? 'green' : ''}" data-cmd="join" data-value="${l.code}" ${l.state !== 'lobby' || l.players >= l.maxPlayers ? 'disabled' : ''}>${l.state === 'lobby' ? 'JOIN' : 'PLAYING'}</button></div>`).join('')
            : '<div class="small muted" style="padding:8px 0">No open games yet. Be the first to host!</div>'}
        </div>
        <a class="small muted back" href="/">← More party games</a>
      </div>
    </div>`;
}

function renderNamePrompt(code) {
  $ui.innerHTML = `<form class="center-card glass" data-form="name">${logo()}<p>You're invited to game <b>${esc(code)}</b></p>
    <label class="field"><span>Your name</span><input id="name" maxlength="20" placeholder="Nickname" required autofocus></label><button class="btn gold big">JOIN GAME</button></form>`;
}

function optionsHtml(r, isHost) {
  const shown = (r.game.options || []).filter((o) => !o.showIf || Object.entries(o.showIf).every(([k, val]) => String(r.options[k]) === String(val)));
  return shown.map((o) => {
    if (o.type === 'text') {
      const val = r.options[o.key] || '';
      const count = val.split('\n').filter((l) => l.trim()).length;
      return isHost
        ? `<div class="field"><span>${esc(o.label)}${count ? ` · ${count} card${count === 1 ? '' : 's'}` : ''}</span><div id="card-editor-slot"></div>
            <span class="small muted">Write what the card says, then pick what happens. Saved on this device for your next game.</span></div>`
        : (count || val === '(set)' ? `<div class="small"><span class="muted">${esc(o.label)}:</span> <b>${val === '(set)' ? 'added by the host' : `${count} card${count === 1 ? '' : 's'}`}</b></div>` : '');
    }
    const cur = o.choices.find((c) => String(c.value) === String(r.options[o.key])) || o.choices[0];
    if (o.key === 'edition') {
      const fin = cur.value === 'finance';
      return `<div class="edition-pick">${isHost ? `
        <button class="ed-card ${fin ? '' : 'on'}" data-cmd="edition" data-value="classic"><b>Classic</b><small>Buy, build, bankrupt your friends.</small></button>
        <button class="ed-card fin ${fin ? 'on' : ''}" data-cmd="edition" data-value="finance"><b>Finance Bro</b><small>Stocks, loans, a loan shark and a boom-and-bust economy.</small></button>`
        : `<div class="ed-card ${fin ? 'fin' : ''} on"><b>${fin ? 'Finance Bro Edition' : 'Classic'}</b><small>${fin ? 'Stocks, loans, a loan shark and a boom-and-bust economy.' : 'Buy, build, bankrupt your friends.'}</small></div>`}
        ${fin ? `<button class="btn small" data-cmd="guide">${ic('guide')} How the market works</button>` : ''}</div>`;
    }
    return isHost
      ? `<label class="field"><span>${esc(o.label)}</span><select data-option="${o.key}">${o.choices.map((c) => `<option value="${esc(c.value)}" ${c === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('')}</select></label>`
      : `<div class="small"><span class="muted">${esc(o.label)}:</span> <b>${esc(cur.label)}</b></div>`;
  }).join('');
}

function renderWaiting() {
  const r = state.room;
  const isHost = r.hostId === state.me;
  const n = r.players.filter((p) => p.connected).length;
  // keep whatever the host is typing when someone joins and the screen redraws
  const active = document.activeElement && document.activeElement.tagName === 'TEXTAREA' ? { id: document.activeElement.id, value: document.activeElement.value, start: document.activeElement.selectionStart } : null;
  requestAnimationFrame(() => {
    if (!active) return;
    const el = document.getElementById(active.id);
    if (el) { el.value = active.value; el.focus(); el.setSelectionRange(active.start, active.start); }
  });
  const html = `${topButtons()}
    <div class="landing"><div class="glass landing-card">
      ${logo()}
      <div class="row" style="justify-content:center"><span class="code">${r.code}</span><button class="btn small" data-cmd="copy">🔗 Invite link</button></div>
      <div class="section-title">TYCOONS (${n}/${r.maxPlayers})</div>
      <div class="players-list">${r.players.map((p, i) => `<div class="lobby-player"><span class="tok">${TOKEN_EMOJI[p.piece || TOKEN_KINDS[i % TOKEN_KINDS.length]]}</span><b>${esc(p.name)}</b>${p.bot ? ` <span class="bot-tag">${p.bot.toUpperCase()} AI</span>` : ''}${p.id === state.me ? ' <span class="muted">(you)</span>' : ''}${p.id === r.hostId ? ' 👑' : ''}<span class="spacer"></span>
        ${p.connected ? '<span class="ready">READY</span>' : '<span class="muted small">offline</span>'}
        ${isHost && p.id !== state.me ? `<button class="btn tiny" data-cmd="kick" data-value="${p.id}">✕</button>` : ''}</div>`).join('')}</div>
      ${isHost && r.botsAllowed && r.players.length < r.maxPlayers ? `<div class="row bot-row"><span class="small muted">Short on friends?</span><div class="spacer"></div>
        <select id="bot-level"><option value="easy">Easy</option><option value="normal" selected>Normal</option><option value="hard">Hard</option></select>
        <button class="btn small" data-cmd="add-bot">🤖 Add AI player</button></div>` : ''}
      <div class="section-title">YOUR PIECE</div>
      <div class="piece-pick">${(r.players.length > 4 ? TOKEN_KINDS : CHARACTERS).map((k) => { const owner = r.players.find((p) => p.piece === k); const mine = owner && owner.id === state.me;
        return `<button class="piece ${mine ? 'on' : ''}" data-cmd="piece" data-value="${k}" ${owner && !mine ? `disabled title="${esc(owner.name)} has it"` : ''}><span>${TOKEN_EMOJI[k]}</span><small>${esc(TOKEN_NAMES[k])}</small></button>`; }).join('')}</div>
      <div class="stack">${optionsHtml(r, isHost)}</div>
      ${isHost ? `<label class="row small"><input type="checkbox" data-cmd="public" ${r.isPublic ? 'checked' : ''}> Listed publicly</label>
        <button class="btn gold big" data-cmd="start" ${n < 2 ? 'disabled' : ''}>▶ START GAME</button>
        ${n < 2 ? '<div class="small muted center">Waiting for at least one more tycoon. Share the invite link!</div>' : ''}`
        : '<div class="muted center">Waiting for the host to start…</div>'}
    </div></div>${renderDrawerHtml()}${state.guide ? guideHtml() : ''}`;
  // Same lobby still on screen: update it in place, so the settings list doesn't jump back to the top
  // and the dropdown you're using stays open; everything else shows the room's current settings.
  const card = $ui.querySelector('.landing .landing-card');
  if (card && state.lobbyDrawn === r.code) {
    const scrolls = [card, $ui.querySelector('.landing'), document.scrollingElement].filter(Boolean).map((x) => [x, x.scrollTop]);
    const tmp = document.createElement('div');
    tmp.innerHTML = html;
    morphKids($ui, tmp, true);
    scrolls.forEach(([x, t]) => { if (x.scrollTop !== t) x.scrollTop = t; });
  } else $ui.innerHTML = html;
  state.lobbyDrawn = r.code;
  mountLobbyCards(r);
}

// The card editor lives outside the redraws, so typing isn't lost when someone joins.
let lobbyCards = null;
function mountLobbyCards(r) {
  const slot = document.getElementById('card-editor-slot');
  if (!slot || !window.CardEditor) return;
  if (!state.board) { boardReady.then(() => state.room && mountLobbyCards(state.room)); return; }
  if (!lobbyCards || lobbyCards.code !== r.code) {
    const el = document.createElement('div');
    const editor = window.CardEditor.mount(el, {
      value: r.options.customCards || '',
      spaces: state.board.map((s) => s.name),
      onChange: (text) => { localStorage.setItem('cf_custom_cards', text); call('room:settings', { option: { key: 'customCards', value: text } }); },
    });
    lobbyCards = { el, editor, code: r.code };
  }
  slot.appendChild(lobbyCards.el);
}

function topButtons() {
  const r = state.room;
  const isHost = r && r.hostId === state.me;
  const v = state.view;
  // Kept to one row: everything else (leave, properties, sound, room code) lives in the ☰ menu.
  return `<div class="topbar">
    <button class="btn icon" data-cmd="drawer" data-value="menu" title="Menu">${ic('menu')}</button>
    ${v ? logo('mini') : `<button class="btn icon" data-cmd="leave" title="Leave">⬅</button>`}
    ${v && v.endsAt && !v.over ? `<span class="chip">⏱️ <span class="timer" data-countdown="${v.endsAt}">--</span></span>` : ''}
    ${v && v.pot != null ? `<span class="chip pot-chip" title="Tims Run pot: land on Tims Run to scoop it">☕ ${$m(v.pot)}</span>` : ''}
    ${v && v.overtime ? `<span class="chip overtime">⏱️ OVERTIME ×${v.overtimeRent || 2}</span>` : ''}
    ${v && !v.over && v.overtimeIn != null && v.overtimeIn <= 5 ? `<span class="chip warn-chip">⏱️ Overtime in ${v.overtimeIn} round${v.overtimeIn === 1 ? '' : 's'}</span>` : ''}
    <div class="spacer"></div>
    ${netSignal()}
    ${v && v.fin ? `<button class="btn icon ${state.drawer === 'market' ? 'on' : ''}" data-cmd="drawer" data-value="market" title="Market: buy and sell shares">${ic('trend')}</button>
      <button class="btn icon ${state.drawer === 'loans' ? 'on' : ''}" data-cmd="drawer" data-value="loans" title="Loans: the bank and the loan shark">${ic('bank')}${v.fin.loans[state.me] ? '<i class="badge-dot">$</i>' : ''}</button>` : ''}
    ${v ? `<button class="btn icon" data-cmd="drawer" data-value="trades" title="Trades">${ic('trade')}${v.trades.some((t) => t.to === state.me) ? '<i class="badge-dot">!</i>' : ''}</button>` : ''}
    <button class="btn icon" data-cmd="drawer" data-value="chat" title="Chat">💬${state.unread ? `<i class="badge-dot">${state.unread}</i>` : ''}</button>
  </div>${v && v.fin ? tickerHtml(v) : ''}`;
}
// orders waiting for the end of the round (bought on someone else's turn)
function ordersHtml(v) {
  const o = (v.fin && v.fin.orders) || [];
  if (!o.length) return '';
  const what = (a) => (a.type === 'buyShares' ? `${a.n || 1} ${marketName(a.market)} share` : a.type === 'buyBond' ? `${a.n || 1} bond${(a.n || 1) > 1 ? 's' : ''}` : `${a.n || 1} ${nameOf(a.target)} fund units`);
  return `<div class="orders"><span>${ic('trend')} Fills at the end of the round:</span>${o.map((x) => `<button class="order-chip" data-act='${esc(JSON.stringify({ type: 'cancelOrder', id: x.id }))}' title="Cancel this order">${esc(what(x.act))} <i>✕</i></button>`).join('')}</div>`;
}
// player funds: track a rival's wealth (not your own; the leader can't buy)
function fundsHtml(v) {
  const F = v.fin.funds; if (!F) return '';
  const me = P(state.me); const live = me && !me.bankrupt && !v.over;
  const myTurn = v.turn.pid === state.me;
  const lead = v.fin.leader === state.me;
  const rows = v.players.filter((p) => !p.bankrupt && p.id !== state.me).map((p) => {
    const q = F.prices[p.id] || {}; const mine = (F.mine[p.id] || {}).u || 0;
    const price = q.price || 0; const c = q.chg || 0;
    return `<div class="fund-row" style="--c:${p.color}"><i class="fr-dot"></i><span class="fr-name"><b>${esc(nameOf(p.id))}</b><small>worth ${$m(q.worth || 0)} <em class="${c > 0.004 ? 'up' : c < -0.004 ? 'down' : ''}">${c >= 0 ? '▲' : '▼'}${Math.abs(Math.round(c * 100))}%</em></small></span>
      <span class="fr-price">${$m(price)}<small>${mine ? `you: ${mine}` : 'a unit'}</small></span>
      ${live ? `<span class="fr-btns">${btn(`${myTurn ? '+5' : 'ORDER 5'}`, { type: 'buyFund', target: p.id, n: 5 }, 'green small', lead || mine + 5 > F.max || me.money < price * 5 ? 'disabled' : '')}${mine ? btn('SELL', { type: 'sellFund', target: p.id, n: mine }, 'small') : ''}</span>` : ''}</div>`;
  }).join('');
  return `<div class="section-title">PLAYER FUNDS</div><p class="small muted mk-intro">Each unit is 1% of that player's net worth and moves with it. Selling costs ${Math.round(F.fee * 100)}%.</p>${lead ? '<div class="small muted">You lead: the richest player can\'t buy funds.</div>' : ''}<div class="funds">${rows}</div>`;
}
// government bonds: lock today's yield; the price moves against the rate
function bondsHtml(v, live, myTurn, owing) {
  const B = v.fin.bonds; if (!B) return '';
  const me = P(state.me);
  const lots = B.lots.map((x) => `<span class="bond-lot">${x.n} at ${Math.round(x.c * 1000) / 10}% · now ${$m(x.price)} each</span>`).join('');
  return `<div class="loan bonds"><div class="loan-head">🏛️ <b>Government bonds</b><small>$100 each, up to ${B.max}. Bought now, each pays <b>${Math.round(B.yield * 1000) / 10}%</b> at every Payday for good. When rates fall, older bonds are worth more.</small></div>
    ${lots ? `<div class="bond-lots">${lots}</div>` : ''}
    ${live ? `<div class="row">${btn(`${myTurn ? 'BUY' : 'ORDER'} 1 · $100`, { type: 'buyBond', n: 1 }, 'green small', owing || B.units >= B.max || me.money < 100 ? 'disabled' : '')}${btn(`${myTurn ? 'BUY' : 'ORDER'} 5 · $500`, { type: 'buyBond', n: 5 }, 'green small', owing || B.units + 5 > B.max || me.money < 500 ? 'disabled' : '')}${B.units ? btn(`SELL ALL · +${$m(Math.floor(B.value * 0.98))}`, { type: 'sellBond', n: B.units }, 'small') : ''}</div>` : ''}</div>`;
}
// the economy in one line (phase, bank rate, what's signalled next), with the details behind a tap
function econLine(v, compact) {
  const e = v.fin.econ;
  if (!e) return '';
  const cls = e.on ? e.phase : 'steady';
  const next = compact ? (e.next ? `→ ${esc(e.next.label)} ${pct(e.next.p)}` : '') : e.on ? (e.next ? `next: <b>${esc(e.next.label)}</b> ${pct(e.next.p)} likely` : 'no change signalled') : 'no cycle';
  return `<button class="econ-line ${cls} ${compact ? 'compact' : ''}" data-cmd="econ" title="The economy: tap for details"><i class="eco-dot"></i><b>${esc(e.label)}</b><span>rate ${pct(e.rate)}</span>${next ? `<span class="en">${next}</span>` : ''}</button>`;
}
function econDetails(v) {
  const e = v.fin.econ;
  if (!e || !state.econOpen) return '';
  const R = v.fin.rules;
  const spread = e.myRate - e.rate;
  const rows = e.on ? Object.entries(e.phases).map(([k, x]) => `<div class="ed-row ${k === e.phase ? 'on' : ''} ${k}"><i class="eco-dot"></i><b>${esc(x.label)}</b><span>bank rate ${pct(x.rate)}</span><small>${{ expansion: 'demand creeps up', boom: 'demand runs hot, shares pricier', slowdown: 'demand cools', recession: 'demand sags, shares cheaper' }[k]}</small></div>`).join('') : '';
  return `<div class="econ-details">
    ${e.on ? `<div class="ed-stats"><span>Growth <b class="${e.growth >= 0 ? 'up' : 'down'}">${e.growth >= 0 ? '+' : ''}${Math.round(e.growth * 100)}%</b></span><span>Land sold <b>${pct(e.util)}</b></span><span>Board <b>${e.size}</b> spaces</span></div>
    <p><b>Growth</b> is the money changing hands, against the rounds before. Hot growth with land selling fast: a <b>Boom</b> (the bank hikes). Fading: a <b>Slowdown</b>. Falling: a <b>Recession</b> (cheap money).${v.ring ? ' Recessions close 5 spaces.' : ''}</p><div class="ed-rows">${rows}</div>` : '<p>Steady economy: the bank rate stays put and nothing drifts demand.</p>'}
    <p>Bank loans float: interest is charged at the rate on the day you pass Payday. ${spread > 0.001 ? `<b>You pay ${pct(e.myRate)}</b>: +${Math.round(spread * 100)} points because you look ${spread > 0.03 ? 'distressed' : 'stretched'}.` : `You pay the base rate (${pct(e.myRate)}). Riskier borrowers pay +${Math.round((R.spreads || {}).stretched * 100 || 2)} or +${Math.round((R.spreads || {}).distressed * 100 || 4)} points.`}${e.shock ? ` A rate ${e.shock > 0 ? 'hike' : 'cut'} card moved it ${Math.round(Math.abs(e.shock) * 100)} points until the phase changes.` : ''} The loan shark charges ${pct(R.sharkRate)} whatever happens.</p>
  </div>`;
}
// a slim stock ticker under the top bar (tap it for the market)
function tickerHtml(v) {
  return `<div class="ticker">${econLine(v, true)}<span class="tk-label" data-cmd="guide" title="What is this?">RENT DEMAND</span>${v.fin.stocks.map((st) => {
    const c = st.chg || 0; const up = c >= 0;
    return `<span class="tk ${c > 0.004 ? 'up' : c < -0.004 ? 'down' : 'flat'}" style="--g:${marketColor(v, st.key)}" data-cmd="mkt-focus" data-value="${st.key}" title="${esc(marketName(st.key))}: ${mood(st.demand)[0]}. ${esc(st.why || '')} Tap for details"><b>${esc(st.key === 'utility' ? 'UTIL' : st.key.toUpperCase())}</b> <i>${up ? '▲' : '▼'}${Math.abs(Math.round(c * 100))}%</i></span>`;
  }).join('')}</div>`;
}
const pct = (x) => `${Math.round(x * 100)}%`;
const MARKET_NAME = { transit: 'Transit', utility: 'Utilities' };
const marketName = (k) => MARKET_NAME[k] || `${k.charAt(0).toUpperCase()}${k.slice(1)} set`;
const marketColor = (v, k) => (k === 'transit' ? '#cfd6e6' : k === 'utility' ? '#7fe3ff' : v.board.find((b) => b.group === k).color);
const marketKeyOf = (v, i) => v.board[i].group || (['transit', 'utility'].includes(v.board[i].type) ? v.board[i].type : null);
const demandAt = (v, i) => { const k = v.fin && marketKeyOf(v, i); const st = k && v.fin.stocks.find((x) => x.key === k); return st ? st.demand : 1; };
const mortgageOf = (v, i) => (v.fin && v.fin.values && v.fin.values[i] ? v.fin.values[i].mortgage : v.board[i].price / 2);
const unmortgageOf = (v, i) => (v.fin && v.fin.values && v.fin.values[i] ? v.fin.values[i].unmortgage : Math.ceil(v.board[i].price * 0.55));
// demand in plain words: how much players want a set right now (it sets the rent)
const mood = (d) => (d >= 1.35 ? ['Hot', 'hot'] : d >= 1.1 ? ['Warm', 'warm'] : d > 0.9 ? ['Steady', 'steady'] : d > 0.75 ? ['Cool', 'cool'] : ['Cold', 'cold']);
const moodTag = (d) => { const [l, c] = mood(d); return `<b class="mood ${c}">${l}</b>`; };
// the last move in %, with an arrow
const chgTag = (st) => { const c = st.chg || 0; const p = Math.abs(Math.round(c * 100)); return `<small class="chg ${c > 0.004 ? 'up' : c < -0.004 ? 'down' : 'flat'}">${c > 0.004 ? '▲' : c < -0.004 ? '▼' : '•'} ${p}%</small>`; };
// Finance: the book rent already includes the edition's premium, so Market vs Book is demand alone
const bookK = (v) => (v.fin ? (v.fin.rules.premium || 1.25) : 1) * (v.inflation ? v.inflation.level : 1);
const houseOf = (v, sp) => Math.round(sp.house * (v.inflation ? v.inflation.level : 1));
const bookOf = (v, r) => Math.round(r * bookK(v));
const liveK = (v, i) => (v.fin ? demandAt(v, i) : 1);
function liveRent(v, i, r) {
  const k = liveK(v, i);
  if (k === 1) return $m(bookOf(v, r));
  const now = Math.round(bookOf(v, r) * k);
  return `<span class="live-rent ${k >= 1 ? 'up' : 'down'}">${$m(now)}<i>${k >= 1 ? '▲' : '▼'}</i></span>`;
}
function sparkline(hist) {
  const h = hist.length > 1 ? hist : [hist[0], hist[0]];
  const lo = Math.min(...h); const hi = Math.max(...h); const span = hi - lo || 1;
  const pts = h.map((y, k) => `${(k / (h.length - 1)) * 100},${28 - ((y - lo) / span) * 24 - 2}`).join(' ');
  return `<svg class="spark ${h[h.length - 1] >= h[0] ? 'up' : 'down'}" viewBox="0 0 100 28" preserveAspectRatio="none"><polyline points="${pts}"/></svg>`;
}
// The market: company shares (with the odds of a landing next round) and the two kinds of loan.
function marketHtml(v, part = 'market') {
  const f = v.fin; const R = f.rules; const me = P(state.me);
  const live = me && !me.bankrupt && !v.over;
  const owing = v.debts.some((d) => d.pid === state.me);
  const others = v.players.filter((p) => p.id !== state.me && !p.bankrupt);
  const chance = (i) => 1 - others.reduce((a, q) => a * (1 - landChance(q.pos, i, !!q.jail)), 1);
  const RISK = { safe: '🟢 safe', stretched: '🟡 stretched', distressed: '🔴 distressed' };
  const myTurn = v.turn.pid === state.me;
  const listed = f.stocks.filter((st) => st.status === 'public');
  const closed = f.stocks.filter((st) => st.status !== 'public');
  const stocks = listed.map((st) => {
    const mine = st.holders[state.me] || 0;
    // chance at least one other player lands in this market next round
    const c = 1 - others.reduce((a, q) => a * st.spaces.reduce((b, i) => b * (1 - landChance(q.pos, i, !!q.jail)), 1), 1);
    const rentNowTotal = st.spaces.reduce((a, i) => a + (v.owner[i] && !v.mortgaged[i] ? 1 : 0), 0);
    const left = R.maxShares - st.out;
    const buy = Math.ceil(st.price);
    const owners = st.spaces.map((i) => { const o = v.owner[i] && P(v.owner[i]); return `<i class="${o ? 'own' : ''}" style="${o ? `--c:${o.color}` : ''}" title="${esc(v.board[i].name)}${o ? ` · ${esc(nameOf(o.id))}` : ' · for sale'}"></i>`; }).join('');
    const holders = Object.entries(st.holders).filter(([, n]) => n > 0).map(([id, n]) => `<i style="--c:${(P(id) || {}).color || '#888'}" title="${esc(nameOf(id))}: ${n}">${n}</i>`).join('');
    return `<div class="stock ${state.mktFocus === st.key ? 'focus' : ''}" id="mk-${st.key}" style="--g:${marketColor(v, st.key)}">
      <div class="st-top"><span class="st-sw"></span>
        <div class="st-name"><b>${esc(marketName(st.key))}</b><small><span class="set-pips">${owners}</span> ${rentNowTotal}/${st.spaces.length} renting · ${left} of ${R.maxShares} shares left</small></div>
        <div class="st-price" title="Demand: how much players want this set right now. It sets the rent here.">${moodTag(st.demand)}${chgTag(st)}</div></div>
      <div class="st-why ${(st.chg || 0) > 0.004 ? 'up' : (st.chg || 0) < -0.004 ? 'down' : ''}">${ic('trend')}<span>${esc(st.why || '')}</span></div>
      <div class="st-mid">${sparkline(st.hist)}
        <div class="st-stats"><span>Rent here: <b class="${st.demand >= 1 ? 'hot' : 'cold'}">${pct(st.demand)}</b> of the book rent</span><span>Share <b>$${Math.round(st.price)}</b> · earns <b>${st.perLanding ? `≈ ${$m(st.perLanding)}` : '$0'}</b> per rent paid${st.paying ? '' : ' (set broken up)'}</span><span>Expected next round: <b class="${st.nextRound ? 'up' : ''}">≈ ${$m(st.nextRound || 0)}</b> a share</span><span title="Chance at least one other player lands in this market on their next turn">Someone lands here next turn: <b class="${c >= 0.3 ? 'hot' : c < 0.08 ? 'cold' : ''}">${pct(c)}</b></span>
          <span>You own <b>${mine}</b>${mine ? ` (${$m(mine * st.sell)})` : ''}</span>${holders ? `<span class="st-holders">${holders}</span>` : ''}</div></div>
      ${(() => { const o = st.spaces.map((i) => v.owner[i]); const ow = o[0] && o.every((x) => x === o[0]) ? o[0] : null; return ow && f.risk && f.risk[ow] ? `<div class="st-risk">Owner ${esc(nameOf(ow))}: <b>${RISK[f.risk[ow]]}</b>${st.paying ? '' : ' · set broken: no dividends'}</div>` : (!st.paying ? '<div class="st-risk">Set broken up: no dividends until it is whole again</div>' : ''); })()}
      ${live ? `<div class="row st-btns">${btn(`${myTurn ? 'BUY' : 'ORDER'} · $${buy}`, { type: 'buyShares', market: st.key, n: 1 }, 'green small', owing || !left || me.money < buy || mine >= R.perPlayerSet || f.held >= R.perPlayerTotal ? 'disabled' : '')}${btn(`SELL · $${st.sell}`, { type: 'sellShares', market: st.key, n: 1 }, 'small', mine ? '' : 'disabled')}${mine > 1 ? btn('SELL ALL', { type: 'sellShares', market: st.key, n: mine }, 'small') : ''}</div>${v.shorts ? (() => { const sh = v.shorts.mine[st.key]; return `<div class="row st-btns">${btn(`SHORT · +${$m(Math.floor(st.price * R.spread))}`, { type: 'short', market: st.key }, 'small', !myTurn || mine || (sh && sh.n >= v.shorts.perSet) ? 'disabled' : '')}${sh ? btn(`COVER ${sh.n} · ${$m(sh.cover)}`, { type: 'cover', market: st.key }, 'small', me.money < sh.cover ? 'disabled' : '') : ''}${sh ? `<span class="small ${sh.got - sh.cover >= 0 ? 'up' : 'down'}">short ${sh.got - sh.cover >= 0 ? '+' : '-'}${$m(Math.abs(sh.got - sh.cover))}</span>` : ''}</div>`; })() : ''}` : ''}
    </div>`;
  }).join('');
  const L = f.loans[state.me] || {};
  const bank = L.bank; const shark = L.shark;
  const borrow = [100, 250, 500].filter((a) => a <= f.maxBank);
  // pay a loan down a bit at a time: payments clear the interest first, then shrink what the interest is charged on
  const payDown = (kind, loan) => [50, 100, 250].filter((a) => a < loan.owed).map((a) => btn(`PAY ${$m(a)}`, { type: 'repay', kind, amount: a }, 'small', me.money < a ? 'disabled' : '')).join('')
    + btn(`PAY ALL ${$m(loan.owed)}`, { type: 'repay', kind }, 'green small', me.money < loan.owed ? 'disabled' : '');
  const loans = `<div class="loan bank"><div class="loan-head">${ic('bank')} <b>Bank loan</b><small>${pct(f.econ ? f.econ.myRate : R.bankRate)} interest each Payday right now (it floats with the economy) · due in ${R.bankTurns} turns · up to half your net worth</small></div>
      ${bank ? `<div class="loan-owe">You owe <b>${$m(bank.owed)}</b> · due in <b>${bank.dueIn}</b> turn${bank.dueIn === 1 ? '' : 's'} · next interest <b>${$m(Math.round(bank.principal * (f.econ ? f.econ.myRate : R.bankRate)))}</b></div>` : ''}
      ${live ? `<div class="row">${borrow.map((a) => btn(`BORROW ${$m(a)}`, { type: 'loan', kind: 'bank', amount: a }, 'small')).join('')}${f.maxBank >= 50 && !borrow.includes(f.maxBank) ? btn(`MAX ${$m(f.maxBank)}`, { type: 'loan', kind: 'bank', amount: f.maxBank }, 'small') : ''}${!borrow.length && f.maxBank < 50 && !bank ? '<span class="small muted">The bank won\'t lend you anything right now.</span>' : ''}</div>${bank ? `<div class="row paydown">${payDown('bank', bank)}</div>` : ''}` : ''}</div>
    <div class="loan shark"><div class="loan-head">${ic('shark')} <b>Loan shark</b><small>Cash now, no questions. ${pct(R.sharkRate)} interest each Payday, due in ${R.sharkTurns} turns. Miss it: he takes your best street and you go to Jail.</small></div>
      ${shark ? `<div class="loan-owe danger">You owe <b>${$m(shark.owed)}</b> · due in <b>${shark.dueIn}</b> turn${shark.dueIn === 1 ? '' : 's'} · next interest <b>${$m(Math.round(shark.principal * R.sharkRate))}</b></div>` : ''}
      ${live ? `<div class="row">${shark ? payDown('shark', shark) : R.sharkAmounts.map((a) => btn(`TAKE ${$m(a)}`, { type: 'loan', kind: 'shark', amount: a }, 'danger small', `data-confirm="Take ${$m(a)} from the loan shark? You'll owe ${pct(R.sharkRate)} more every Payday."`)).join('')}</div>` : ''}</div>`;
  const debtors = v.players.filter((p) => f.loans[p.id] && p.id !== state.me).map((p) => { const x = f.loans[p.id]; const owed = (x.bank ? x.bank.owed : 0) + (x.shark ? x.shark.owed : 0); return `<span class="who-owes" style="--c:${p.color}">${esc(nameOf(p.id))} owes ${$m(owed)}${x.shark ? ' 🦈' : ''}</span>`; }).join('');
  if (part === 'loans') {
    // your portfolio: what you hold, what you paid, what it's worth now
    const held = f.stocks.filter((st) => st.holders[state.me] > 0);
    let paidAll = 0; let worthAll = 0;
    const signed = (x) => `${x >= 0 ? '+' : '-'}${$m(Math.abs(x))}`;
    const rows = held.map((st) => {
      const n = st.holders[state.me]; const worth = n * st.sell; const paid = (f.paid || {})[st.key] || 0;
      paidAll += paid; worthAll += worth;
      const pl = worth - paid;
      return `<div class="pf-row"><span class="pf-name"><i class="pf-sw" style="--g:${marketColor(v, st.key)}"></i>${esc(marketName(st.key))}</span><span>${n} x $${st.sell}</span><b>${$m(worth)}</b><em class="${pl >= 0 ? 'up' : 'down'}">${signed(pl)}</em></div>`;
    }).join('');
    const plAll = worthAll - paidAll;
    const bondsV = (f.bonds && f.bonds.value) || 0;
    const fundRows = Object.entries((f.funds && f.funds.mine) || {}).map(([t, x]) => { const pl = x.value - x.cost; return `<div class="pf-row"><span class="pf-name"><i class="pf-sw" style="--g:${(P(t) || {}).color || '#888'}"></i>${esc(nameOf(t))} fund</span><span>${x.u} units</span><b>${$m(x.value)}</b><em class="${pl >= 0 ? 'up' : 'down'}">${signed(pl)}</em></div>`; }).join('');
    const fundPl = Object.values((f.funds && f.funds.mine) || {}).reduce((a, x) => a + x.value - x.cost, 0);
    const total = plAll + fundPl + (f.earned || 0) + (f.realised || 0);
    const myDeals = (f.deals || []).filter((d) => d.from === state.me || d.to === state.me).map((d) => `<div class="pf-row"><span class="pf-name">🤝 ${esc(marketName(d.k))}</span><span>${d.from === state.me ? `you pay ${esc(nameOf(d.to))}` : `${esc(nameOf(d.from))} pays you`} ${d.pct}%</span><b>to round ${d.until}</b></div>`).join('');
    const owedAll = (bank ? bank.owed : 0) + (shark ? shark.owed : 0);
    const portfolio = `<div class="loan portfolio"><div class="loan-head">${ic('shares')} <b>Your portfolio</b><small>What your investments would sell for now, against what you paid, plus what they've already made you.</small></div>
      ${held.length || fundRows || bondsV ? `<div class="pf-rows">${rows}${fundRows}${bondsV ? `<div class="pf-row"><span class="pf-name">🏛️ Bonds</span><span>${f.bonds.units} × $100</span><b>${$m(bondsV)}</b><em class="up">+${$m(f.bonds.coupon)}/Payday</em></div>` : ''}</div>` : '<div class="small muted">Nothing yet: shares and player funds are in the Market, bonds below.</div>'}${myDeals ? `<div class="section-title">RENT DEALS</div><div class="pf-rows">${myDeals}</div>` : ''}
      <div class="pf-sum"><span>Held now <b>${$m(worthAll)}</b> <em class="${plAll >= 0 ? 'up' : 'down'}">${signed(plAll)}</em></span><span>Dividends <b class="up">${$m(f.earned || 0)}</b></span><span>From shares sold <b class="${(f.realised || 0) >= 0 ? 'up' : 'down'}">${signed(f.realised || 0)}</b></span><span class="pf-total">Total profit <b class="${total >= 0 ? 'up' : 'down'}">${signed(total)}</b></span>${owedAll ? `<span>Owed <b class="down">${$m(owedAll)}</b></span>` : ''}</div></div>`;
    return `<div class="pc-title">${ic('bank')} BANK <button class="btn tiny" data-cmd="guide">How it works</button></div>${econLine(v)}${econDetails(v)}${ordersHtml(v)}${portfolio}${bondsHtml(v, live, myTurn, owing)}${loans}
      ${debtors ? `<div class="section-title">WHO OWES</div><div class="row">${debtors}</div>` : ''}`;
  }
  return `<div class="pc-title">${ic('trend')} THE MARKET <button class="btn tiny" data-cmd="guide">How it works</button></div>${econLine(v)}${econDetails(v)}
    <p class="small muted mk-intro">A set lists when its owner completes it and takes it public. A share earns a cut of every rent paid there, and its price is roughly what it's expected to earn over the next ${R.priceRounds || 3} rounds. Demand, from Cold to Hot, sets the rent; the line under each name says what moved it.</p>
    <div class="mk-limits small">You hold <b>${f.held}</b>/${R.perPlayerTotal} shares · max ${R.perPlayerSet} per set · ${myTurn ? '<b class="up">your turn: buys fill now</b>' : 'buys now are orders that fill at the end of the round'}</div>
    ${ordersHtml(v)}
    <div class="stocks">${stocks || '<p class="small muted">Nothing listed yet.</p>'}</div>
    ${fundsHtml(v)}
    ${closed.length ? `<div class="section-title">NOT ON THE MARKET</div><div class="mk-closed">${closed.map((st) => `<span class="mk-chip ${state.mktFocus === st.key ? 'focus' : ''}" id="mk-${st.key}" style="--g:${marketColor(v, st.key)}">${esc(marketName(st.key))} <small>${st.status === 'private' ? '🔒 private' : 'lists when completed'}</small> ${moodTag(st.demand)}</span>`).join('')}</div>` : ''}`;
}
function guideHtml() {
  const R = (state.view && state.view.fin && state.view.fin.rules) || { maxShares: 10, bankRate: 0.1, bankTurns: 12, sharkRate: 0.3, sharkTurns: 8, dividend: 0.5, spread: 0.9 };
  return `<div class="modal-bg" data-cmd="guide"></div><div class="modal glass guide">
    <div class="pc-title">💼 FINANCE BRO EDITION</div>
    <p class="small muted">Same board, same streets. Now you can invest and borrow your way back into the game.</p>
    <div class="g-sec"><b>${ic('trend')} Market rent</b><p>Every colour set, the transit lines and the utilities have a <i>demand</i>, shown as Cold, Cool, Steady, Warm or Hot, that sets their rent and the value of their streets (Hot rents can be more than double the deed, Cold ones about three quarters). Each market says in one line why it last moved. Buying shares pushes demand up, selling pulls it down. Pieces heading towards a set (or a full Jail next to it) heat it up, and every round it drifts back towards normal. Deeds show two rents: <b>Book</b> (the printed rent, which in this edition is a quarter higher than Classic) and <b>Market</b> (Book moved by demand).</p></div>
    <div class="g-sec"><b>🔔 Public or private</b><p>Complete a colour set and you choose: <b>go public</b> (free; ${R.maxShares || 5} shares are listed and you get the money for the first ${R.ipoShares || 3}) or <b>go private</b> (${Math.round((R.privateCost || 1.05) * 100)}% of the set's value; no shares ever). Transit and utility shares trade from the start.</p></div>
    <div class="g-sec"><b>${ic('shares')} Shares</b><p>Buy on your own turn, sell any time: at most ${R.perPlayerSet || 3} per set and ${R.perPlayerTotal || 10} in all. Each share takes <b>8%</b> of every rent paid there, out of the owner's pocket: <b>10%</b> if the owner looks stretched, <b>12%</b> if distressed (cash short of the worst rent ahead). A broken-up set pays nothing, and neither does a mortgaged street: lenders come first. A share costs about what it's expected to pay over the next ${R.priceRounds || 3} rounds (from the rent there and how likely others are to land), never less than its floor, and each sold share makes the next dearer. The Market shows what a share earns per rent paid and what to expect next round; your Portfolio shows your total profit, shares already sold included.</p></div>
    <div class="g-sec"><b>${ic('worth')} Read the board</b><p>The Market shows each set's <i>landing chance</i> for next round, worked out from where every piece is. Buy before the traffic arrives, sell after the spike (you get ${Math.round(R.spread * 100)}% of the price). Mortgages pay on today's value: mortgage while a set is hot.</p></div>
    <div class="g-sec"><b>${ic('trend')} The economy</b><p>It follows what everyone does. <b>Growth</b> is the money changing hands each round (rent, sales, building, loans). Land selling fast with hot growth makes a <b>Boom</b>: demand runs hot, shares get pricier, and the central bank hikes (15%) to cool it. Growth fading means a <b>Slowdown</b>, falling activity a <b>Recession</b>: demand sags and money is cheap (5%), until activity picks up again. The Economy line shows growth and what it points to next. With the living board, a recession closes 5 spaces (the Surprises, Land Tax and Tims Run), so pieces land on streets more often.</p></div>
    <div class="g-sec"><b>${ic('bank')} Your tools</b><p><b>Orders</b>: buying on someone else's turn puts in an order that fills at the end of the round. <b>Bonds</b> ($100, up to 10) lock today's yield and pay it every Payday; when rates are cut, older bonds are worth more. <b>Raise cash</b> on any street: sell a 25% stake (the bank takes that share of its rent, no interest) or mortgage it (it keeps earning; variable follows the rate, fixed locks it). <b>Player funds</b> track a rival's net worth (not your own, and not if you lead).</p></div>
    <div class="g-sec"><b>${ic('trade')} Trading</b><p>Trades can include shares and <b>rent deals</b> ("30% of my Orange rent for 5 rounds"). The offer shows both sides at market value with a verdict (Steal, Fair, You overpay), which sets it completes, and your net worth before and after. Each side pays 5% land transfer tax on streets it receives, into the pot. A sale above or below market value moves that set's demand. With <b>buyouts</b> on, you can offer 150%+ for one street a round (not from a complete set, not with buildings; the richest player can't); refusing costs the owner 10% into the pot.</p></div>
    <div class="g-sec"><b>${ic('trend')} Extras (lobby options)</b><p><b>Inflation</b>: every Payday creates money, so rents and building costs creep up (Payday doesn't), and unbuilt streets worth $260+ pay 2% property tax at their owner's Payday. <b>Short selling</b>: bet against a listed set you don't own (2 a set, 4 in all); you pay its dividends each round and a margin call closes you out if your cash drops under half the buy-back cost. <b>Fire sale</b>: a player who goes bankrupt to the bank has their streets auctioned one by one.</p></div>
    <div class="g-sec"><b>${ic('bank')} Bank loan</b><p>Open Loans (bank button). Borrow up to half your net worth. Interest is charged each time you pass Payday at the rate that day (it floats with the economy), plus 2 points if you look stretched or 4 if distressed. Due in ${R.bankTurns} turns. Can't pay? The bank takes your most valuable street.</p></div>
    <div class="g-sec"><b>${ic('shark')} Loan shark</b><p>Instant cash, no checks, ${Math.round(R.sharkRate * 100)}% interest each Payday, due in ${R.sharkTurns} turns. Miss it and he takes your best street <i>and</i> you go to Jail.</p></div>
    <div class="g-sec"><b>${ic('house')} Mortgages</b><p>A mortgaged street still charges rent. The bank collects it into the Tims Run pot.</p></div>
    <div class="g-sec"><b>${ic('frozen')} Market cards</b><p>The Surprise deck adds a CRA freeze on the richest player's best street, tax audits, market crashes, bull runs, bailouts and dividend days.</p></div>
    <button class="btn gold" data-cmd="guide" style="align-self:center">GOT IT</button></div>`;
}
// Connection quality: bars and a colour, with the round-trip time on hover/tap.
const net = { rtt: null, state: 'off' };
function netSignal() {
  const bars = net.state === 'good' ? 3 : net.state === 'ok' ? 2 : net.state === 'bad' ? 1 : 0;
  const tip = net.state === 'off' ? 'Offline: reconnecting…' : `Connected · ${net.rtt} ms`;
  return `<span class="net-sig ${net.state}" id="netsig" title="${tip}" aria-label="${tip}">${[1, 2, 3].map((k) => `<i class="${k <= bars ? 'on' : ''}"></i>`).join('')}</span>`;
}
function setNet(stateName, rtt) {
  net.state = stateName; net.rtt = rtt;
  const el = document.getElementById('netsig');
  if (el) el.outerHTML = netSignal();
}
async function pingNet() {
  if (!socket.connected) { setNet('off', null); return; }
  const t0 = performance.now();
  socket.timeout(4000).emit('net:ping', (err) => {
    if (err) { setNet('bad', 4000); return; }
    const rtt = Math.round(performance.now() - t0);
    setNet(rtt < 160 ? 'good' : rtt < 450 ? 'ok' : 'bad', rtt);
  });
}
setInterval(pingNet, 5000);
socket.on('connect', () => setTimeout(pingNet, 300));
socket.on('disconnect', () => setNet('off', null));
function renderTopButtons() { if (patch('top', topButtons())) return; const tb = document.querySelector('.topbar'); if (tb) tb.outerHTML = topButtons(); }

// Bottom player panels: piece, name, money, and a strip of the colour sets they own.
function playersBar(v) {
  const groups = {};
  v.board.forEach((sp, i) => { if (sp.group) (groups[sp.group] = groups[sp.group] || []).push(i); });
  const transits = v.board.map((sp, i) => (sp.type === 'transit' ? i : -1)).filter((i) => i >= 0);
  const utils = v.board.map((sp, i) => (sp.type === 'utility' ? i : -1)).filter((i) => i >= 0);
  return `<div class="pbar n${Math.min(v.players.length, 5)}">${v.players.map((p) => {
    // One column per set, one slot per street, lit in the set's colour when this player owns it.
    const cols = [...GROUP_ORDER.map((g) => ({ ids: groups[g], color: v.board[groups[g][0]].color })), { ids: transits.slice(0, 2), color: '#f4f6ff' }, { ids: transits.slice(2), color: '#f4f6ff', all: transits }, { ids: utils, color: '#7fe3ff' }];
    const grid = cols.map((c) => {
      const full = (c.all || c.ids).every((i) => v.owner[i] === p.id);
      return `<span class="col ${full ? 'full' : ''}" style="--g:${c.color}">${c.ids.map((i) => {
        const own = v.owner[i] === p.id;
        const h = v.houses[i] || 0;
        return `<i class="${own ? 'own' : ''}${own && v.mortgaged[i] ? ' mort' : ''}${own && h ? (h === 5 ? ' hotel' : ' house') : ''}" data-cmd="select" data-value="${i}" title="${esc(v.board[i].name)}"></i>`;
      }).join('')}</span>`;
    }).join('');
    const turn = v.turn.pid === p.id && !v.over;
    const rp = state.room && state.room.players.find((x) => x.id === p.id);
    const offline = rp && !rp.bot && !rp.connected && !p.bankrupt;
    return `<div class="pcard ${turn ? 'turn' : ''} ${p.bankrupt ? 'out' : ''} ${p.id === state.me ? 'me' : ''} ${offline ? 'offline' : ''}" data-pid="${p.id}" style="--c:${p.color}" data-cmd="drawer" data-value="${p.id === state.me ? 'props' : `player:${p.id}`}">
      ${turn ? '<div class="turn-tag">▶ TURN</div>' : ''}${offline ? '<div class="off-tag">📡 RECONNECTING</div>' : ''}
      <div class="avatar">${TOKEN_EMOJI[kindOf(p.id)]}</div>
      <div class="pinfo"><div class="pname">${esc(nameOf(p.id))}${p.jail ? ' 🚔' : ''}${p.jailCards ? ' 🔑' : ''}</div>
        <div class="pmoney" data-money="${p.id}">${p.bankrupt ? '💀 OUT' : $m(state.money[p.id] ?? p.money)}</div>
        <div class="pgrid">${grid}</div></div>
      ${!p.bankrupt && p.id !== state.me && !v.over && P(state.me) && !P(state.me).bankrupt ? `<button class="btn tiny trade-btn" data-cmd="trade" data-value="${p.id}" title="Trade">${ic('trade')}</button>` : ''}
    </div>`;
  }).join('')}</div>`;
}

const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
// A full title deed, like the card you'd hold: the set it belongs to, every rent and what you'd own.
function deedCard(v, i) {
  const sp = v.board[i];
  const set = v.board.map((b, j) => j).filter((j) => (sp.group ? v.board[j].group === sp.group : v.board[j].type === sp.type));
  const mineIn = set.filter((j) => v.owner[j] === state.me).length;
  const slots = set.map((j) => {
    const o = v.owner[j] && P(v.owner[j]);
    return `<i class="${j === i ? 'this' : ''}" style="${o ? `background:${o.color}` : ''}" title="${esc(v.board[j].name)}${o ? ` · ${esc(nameOf(o.id))}` : ''}"></i>`;
  }).join('');
  let rows = '';
  if (sp.type === 'prop') {
    const lbl = ['Rent', '1 house', '2 houses', '3 houses', '4 houses', 'Hotel'];
    rows = `<div class="dc-rents">${sp.rents.map((r, k) => `<div class="${k ? '' : 'base'}"><span>${lbl[k]}</span><b>${liveRent(v, i, r)}</b></div>`).join('')}</div>
      <div class="dc-foot">Houses ${$m(sp.house)} each · a full set doubles the base rent</div>`;
  } else if (sp.type === 'transit') {
    rows = `<div class="dc-rents">${sp.rents.map((r, k) => `<div><span>${k + 1} stop${k ? 's' : ''}</span><b>${liveRent(v, i, r)}</b></div>`).join('')}</div>`;
  } else if (sp.type === 'utility') {
    rows = '<div class="dc-rents two"><div><span>1 utility</span><b>dice × 4</b></div><div><span>Both</span><b>dice × 10</b></div></div>';
  }
  const setName = sp.group ? `${sp.group.toUpperCase()} SET` : sp.type === 'transit' ? 'TRANSIT' : 'UTILITIES';
  return `<div class="deed-card" style="--c:${sp.color || '#5b6478'}">
    <div class="dc-head"><div class="dc-label">${sp.color ? 'TITLE DEED' : esc(sp.icon || '')}</div><div class="dc-name">${esc(sp.name)}</div></div>
    <div class="dc-set"><span>${setName}</span><span class="dc-slots">${slots}</span><span class="dc-mine">you own ${mineIn}/${set.length}</span></div>
    ${rows}
    <div class="dc-price"><span>Price <b>${$m(sp.price)}</b></span><span>Mortgage <b>${$m(mortgageOf(v, i))}</b></span>${v.fin ? `<span>Demand ${moodTag(demandAt(v, i))}</span>` : ''}</div></div>`;
}

function actionDock(v) {
  const me = P(state.me);
  const t = v.turn;
  const cur = P(t.pid);
  const sp = spaceAt(v, cur.pos);
  if (v.over) return '';
  if (state.room && state.room.paused) return '<div class="dock"><div class="pill">⏸️ Paused by the admin. Hang tight…</div></div>';
  if (state.animating === 'roll') return `<div class="dock"><div class="pill">🎲 ${esc(nameOf(t.pid))} threw the dice…</div></div>`;
  if (state.animating) return `<div class="dock"><div class="pill">${TOKEN_EMOJI[kindOf(t.pid)]} ${esc(nameOf(t.pid))} is on the move…</div></div>`;
  const myDebt = v.debts.find((d) => d.pid === state.me);
  if (myDebt) {
    return `<div class="dock"><div class="panel-card glass warn"><div class="pc-title">💸 YOU OWE ${$m(myDebt.amount)}</div>
      <div class="small">For ${esc(myDebt.why)}. Cash ${$m(me.money)}. Sell buildings or mortgage (🏠) to raise up to ${$m(v.myRaise)}.</div>
      <div class="row center">${btn(`PAY ${$m(myDebt.amount)}`, { type: 'payDebt' }, 'green', me.money < myDebt.amount ? 'disabled' : '')}${btn('💀 BANKRUPT', { type: 'bankrupt' }, 'danger', `data-confirm="${me.money + v.myRaise >= myDebt.amount ? 'You could still raise enough. Really give up?' : 'Declare bankruptcy?'}"`)}</div></div></div>`;
  }
  if (v.debts.length) return `<div class="dock"><div class="pill">⏳ Waiting for ${esc(nameOf(v.debts[0].pid))} to raise ${$m(v.debts[0].amount)}…</div></div>`;
  if (v.fin && v.fin.buyout) {
    const b = v.fin.buyout; const val = v.fin.values[b.i] ? v.fin.values[b.i].value : v.board[b.i].price;
    if (b.to === state.me) return `<div class="dock"><div class="panel-card glass ipo"><div class="pc-title">💼 BUYOUT OFFER FOR ${esc(v.board[b.i].name.toUpperCase())}</div>
      <div class="small">${esc(nameOf(b.from))} offers <b>${$m(b.amount)}</b>: ${Math.round((b.amount / val) * 100)}% of its ${$m(val)} market value. Refusing costs ${$m(Math.round(b.amount * v.fin.buyoutFee))} into the pot. No answer in <span data-countdown="${b.by}">--</span> = refused, free.</div>
      <div class="row center">${btn(`SELL · +${$m(b.amount)}`, { type: 'buyoutReply', accept: true }, 'green')}${btn(`REFUSE · ${$m(Math.round(b.amount * v.fin.buyoutFee))}`, { type: 'buyoutReply', accept: false }, '')}</div></div></div>`;
  }
  if (v.fin && v.fin.ipo) {
    const d = v.fin.ipo; const R = v.fin.rules;
    if (d.pid !== state.me) return `<div class="dock"><div class="pill">🔔 ${esc(nameOf(d.pid))} completed the ${esc(d.k)} set and is deciding: public or private · <span data-countdown="${d.by}">--</span></div></div>`;
    return `<div class="dock"><div class="panel-card glass ipo" style="--g:${marketColor(v, d.k)}"><div class="pc-title">🔔 YOU OWN THE WHOLE ${esc(d.k.toUpperCase())} SET</div>
      <div class="ipo-opts">
        <div class="ipo-opt"><b>📣 Go public</b><small>Free. Full-set rent and building. ${R.maxShares} shares go on the market; you get the money for the first ${R.ipoShares}. Shareholders take ${Math.round(R.cuts[0] * 100)}% of each rent per share (${Math.round(R.cuts[2] * 100)}% if you look broke).</small>${btn('GO PUBLIC', { type: 'goPublic' }, 'green')}</div>
        <div class="ipo-opt"><b>🔒 Go private</b><small>All the rent stays yours, no shares ever. Costs ${Math.round(R.privateCost * 100)}% of the set's value.</small>${btn(`GO PRIVATE · ${$m(d.cost)}`, { type: 'goPrivate' }, 'gold', me.money < d.cost ? 'disabled' : '')}</div>
      </div><div class="small muted center">Goes public by itself in <span data-countdown="${d.by}">--</span></div></div></div>`;
  }
  if (v.auction) {
    const a = v.auction;
    const asp = v.board[a.space];
    const out = a.out || [];
    const iAmOut = out.includes(state.me);
    const can = me && !me.bankrupt && !iAmOut;
    const chips = v.players.filter((p) => !p.bankrupt).map((p) => {
      const st = p.id === a.bidder ? 'top' : out.includes(p.id) ? 'out' : 'in';
      return `<span class="ach ${st}" style="--c:${p.color}">${TOKEN_EMOJI[kindOf(p.id)]} ${esc(nameOf(p.id))}${st === 'top' ? ' 👑' : st === 'out' ? ' ✕' : ''}</span>`;
    }).join('');
    return `<div class="dock"><div class="panel-card glass auction">
      <div class="pc-title">🔨 AUCTION · <span class="timer" data-countdown="${a.endsAt}">--</span></div>${deedCard(v, a.space)}
      <div class="bid"><div class="small muted">${a.bidder ? `Top bid by ${esc(nameOf(a.bidder))}` : 'No bids yet'}</div><div class="bid-amount">${$m(a.high)}</div></div>
      <div class="ach-row">${chips}</div>
      ${can ? `<div class="row center">${[10, 50, 100].map((inc) => btn(`+${inc}`, { type: 'bid', amount: a.high + inc }, 'orange', me.money < a.high + inc ? 'disabled' : '')).join('')}${a.bidder !== state.me ? btn('WITHDRAW', { type: 'withdraw' }, 'danger') : ''}</div>` : ''}
      ${iAmOut ? '<div class="small muted center">You withdrew. Waiting for the others…</div>' : ''}
      ${a.bidder === state.me ? '<div class="small center">You\'re the top bidder: it\'s yours once everyone else withdraws.</div>' : ''}</div></div>`;
  }
  if (t.pid === state.me) {
    if (t.stage === 'roll') {
      if (me.jail) {
        return `<div class="dock"><div class="panel-card glass"><div class="pc-title">🚔 IN JAIL · TRY ${me.jail}/3</div>
          <div class="row center">${btn('🎲 ROLL DOUBLES', { type: 'roll' }, 'gold')}${btn(`PAY ${$m(v.jailFine)}`, { type: 'payJail' }, '', me.money < v.jailFine ? 'disabled' : '')}${me.jailCards ? btn('🔑 USE CARD', { type: 'useJailCard' }, 'green') : ''}</div></div></div>`;
      }
      return `<div class="dock"><div class="roll-wrap"><button class="btn roll-btn" data-hold-roll>
        <span class="dice-ico">🎲</span><span>${t.dice && t.again ? 'AGAIN!' : 'ROLL'}</span></button>
        <div class="roll-hint">Hold to power up · release to throw</div></div></div>`;
    }
    if (t.stage === 'rolled' && t.pending) {
      const steps = t.pending.kind === 'speeding' ? 'TO JAIL' : `${t.pending.total} SPACES`;
      return `<div class="dock"><div class="go-wrap">${btn(`GO ➜ <small>${steps}</small>`, { type: 'go' }, 'green go-btn')}
        <div class="roll-hint">Moves by itself in <span data-countdown="${t.goBy}">--</span></div></div></div>`;
    }
    if (t.stage === 'buy') {
      return `<div class="dock"><div class="panel-card glass buy">${deedCard(v, cur.pos)}
        <div class="row center">${btn(`BUY ${$m(sp.price)}`, { type: 'buy' }, 'green big', me.money < sp.price ? 'disabled' : '')}${btn('AUCTION', { type: 'decline' }, 'orange')}</div></div></div>`;
    }
    if (t.stage === 'end') return `<div class="dock">${btn('END TURN ➜', { type: 'endTurn' }, 'blue big')}</div>`;
  }
  if (t.awaySince) return `<div class="dock"><div class="pill">😴 ${esc(nameOf(t.pid))} seems to be away · skipping their turn in <span data-countdown="${t.awaySince + v.awayGrace}">--</span></div></div>`;
  const what = { roll: 'is about to roll', rolled: `rolled ${t.pending ? t.pending.total : ''}, waiting to GO`, buy: `is deciding on ${esc(sp.name)}`, end: 'is finishing their turn' }[t.stage] || '';
  return `<div class="dock"><div class="pill"><span class="avatar sm" style="--c:${cur.color}">${TOKEN_EMOJI[kindOf(t.pid)]}</span> ${esc(nameOf(t.pid))} ${what}${t.dice ? ` · ${DIE[t.dice[0]]}${DIE[t.dice[1]]}` : ''}</div></div>`;
}

// Why a build/sell/mortgage button can't be used right now (null = allowed). Mirrors the server's rules.
function manageRules(v, i) {
  const sp = v.board[i];
  const me = P(state.me);
  const h = v.houses[i] || 0;
  const set = sp.group ? v.board.map((b, j) => j).filter((j) => v.board[j].group === sp.group) : [i];
  const hs = set.map((j) => v.houses[j] || 0);
  const missing = set.filter((j) => v.owner[j] !== state.me);
  const out = { build: null, sell: null, mortgage: null, unmortgage: null };
  if (sp.type === 'prop') {
    if (v.auction) out.build = 'Wait for the auction to finish.';
    else if (missing.length) out.build = `Own the whole set to build: you still need ${missing.map((j) => v.board[j].name).join(' and ')}.`;
    else if (set.some((j) => v.mortgaged[j])) out.build = 'Unmortgage every street in the set first.';
    else if (h > Math.min(...hs)) out.build = `Build evenly: add to ${v.board[set[hs.indexOf(Math.min(...hs))]].name} first.`;
    else if (v.supply && h < 4 && v.supply.houses <= 0) out.build = 'The bank is out of houses.';
    else if (v.supply && h === 4 && v.supply.hotels <= 0) out.build = 'The bank is out of hotels.';
    else if (me.money < houseOf(v, sp)) out.build = `You need ${$m(houseOf(v, sp))} to build.`;
    if (h > 0 && h < Math.max(...hs)) out.sell = `Sell evenly: sell from ${v.board[set[hs.indexOf(Math.max(...hs))]].name} first.`;
    else if (h === 5 && v.supply && v.supply.houses < 4) out.sell = "The bank doesn't have 4 houses to swap for this hotel.";
  }
  const T = v.transitSets;
  if (sp.type === 'transit' && T) {
    const pr = Object.values(T.pairs).find((x) => x.includes(i)); const ph = pr.map((j) => v.houses[j] || 0);
    const miss = pr.filter((j) => v.owner[j] !== state.me);
    if (miss.length) out.build = `Own both stops to upgrade: you still need ${miss.map((j) => v.board[j].name).join(' and ')}.`;
    else if (pr.some((j) => v.mortgaged[j])) out.build = 'Unmortgage both stops first.';
    else if (h > Math.min(...ph)) out.build = `Upgrade evenly: ${v.board[pr[ph.indexOf(Math.min(...ph))]].name} first.`;
    else if (me.money < T.up) out.build = `You need ${$m(T.up)} to upgrade.`;
    if (h > 0 && h < Math.max(...ph)) out.sell = 'Sell evenly: the other stop first.';
    if (ph.some((x) => x > 0)) out.mortgage = 'Sell the upgrades on this pair before mortgaging.';
  }
  if (sp.group && hs.some((x) => x > 0)) out.mortgage = 'Sell the buildings in this set before mortgaging.';
  if (v.mortgaged[i] && me.money < unmortgageOf(v, i)) out.unmortgage = `You need ${$m(unmortgageOf(v, i))} to unmortgage.`;
  return out;
}

function propertyModal(v, i) {
  const sp = v.board[i];
  const owner = v.owner[i];
  const h = v.houses[i] || 0;
  const mine = owner === state.me;
  const info = { start: 'Collect $200 every time you pass.', jail: 'Just visiting, unless you were sent here.', free: 'Land here to scoop the Tims Run pot of taxes and fines.',
    gotojail: 'Go straight to Jail!', card: 'Draw a Surprise card.', tax: `Pay ${$m(sp.amount)} to the city.` }[sp.type];
  const labels = ['Rent', 'With 1 house', 'With 2 houses', 'With 3 houses', 'With 4 houses', 'With a HOTEL'];
  // Finance: book rent (printed) next to market rent (today's demand and premium), and what the owner keeps
  // after the shareholders' cut, which grows with the owner's risk
  const mkKey = v.fin && marketKeyOf(v, i);
  const mkSt = mkKey && v.fin.stocks.find((x) => x.key === mkKey);
  const k = liveK(v, i);
  let cutPct = 0; let cutNote = '';
  if (mkSt && owner && mkSt.paying) {
    const outside = Object.entries(mkSt.holders).filter(([id, n]) => id !== owner && n > 0);
    const n = outside.reduce((a, [, x]) => a + x, 0);
    const risk = (v.fin.risk && v.fin.risk[owner]) || 'safe';
    const per = v.fin.rules.cuts[{ safe: 0, stretched: 1, distressed: 2 }[risk]];
    cutPct = Math.min(0.5, n * per);
    if (n) cutNote = `Shareholders take <b>${Math.round(cutPct * 100)}%</b> of each rent: ${n} share${n === 1 ? '' : 's'} × ${Math.round(per * 100)}%${risk !== 'safe' ? ` (owner looks ${risk})` : ''} · ${outside.map(([id, x]) => `${esc(nameOf(id))} ${x}`).join(', ')}`;
  }
  const cols = v.fin && k !== 1;
  const bk = (r) => bookOf(v, r);
  const keepCol = cols && cutPct > 0;
  const cells = (r) => (cols ? `<td class="book">${$m(bk(r))}</td><td class="mkt ${k >= 1 ? 'up' : 'down'}">${$m(Math.round(bk(r) * k))}</td>${keepCol ? `<td class="keep">${$m(Math.round(bk(r) * k * (1 - cutPct)))}</td>` : ''}` : `<td>${$m(bk(r))}</td>`);
  const head = cols ? `<tr class="cols"><td></td><td>Book</td><td>Market</td>${keepCol ? '<td>You keep</td>' : ''}</tr>` : '';
  const span = cols ? (keepCol ? 4 : 3) : 2;
  let table = '';
  if (sp.type === 'prop') table = head + sp.rents.map((r, n) => `<tr class="${owner && n === h ? 'cur' : ''}"><td>${labels[n]}</td>${cells(r)}</tr>`).join('')
    + `<tr class="note"><td colspan="${span}">Rent doubles on unbuilt streets when you own the whole set.</td></tr><tr><td>Houses cost</td><td colspan="${span - 1}">${$m(sp.house)} each</td></tr><tr><td>Mortgage value</td><td colspan="${span - 1}">${$m(mortgageOf(v, i))}</td></tr>`;
  const TS = v.transitSets;
  const tPair = TS && sp.type === 'transit' ? Object.entries(TS.pairs).find(([, x]) => x.includes(i)) : null;
  const tLabels = tPair ? ['One stop', `Both ${tPair[0] === 'airports' ? 'airports' : 'rail stops'}`, 'With a Terminal', 'With an Express Line'] : null;
  const tRents = tPair ? TS.rents : sp.rents;
  const tCur = tPair && owner ? (tPair[1].every((j) => v.owner[j] === owner) ? 1 + h : 0) : -1;
  if (sp.type === 'transit') table = head + tRents.map((r, n) => `<tr class="${n === tCur ? 'cur' : ''}"><td>${tLabels ? tLabels[n] : `${n + 1} stop${n ? 's' : ''} owned`}</td>${cells(r)}</tr>`).join('') + (tPair ? `<tr class="note"><td colspan="${span}">A 2-stop set with ${esc(tPair[1].map((j) => v.board[j].name).filter((x) => x !== sp.name).join(''))}. Upgrades cost ${$m(TS.up)} a stop.</td></tr>` : '') + `<tr><td>Mortgage value</td><td colspan="${span - 1}">${$m(mortgageOf(v, i))}</td></tr>`;
  if (sp.type === 'utility') { const u = liveK(v, i) * bookK(v); table = `<tr><td>One utility owned</td><td>dice × ${Math.round(4 * u * 10) / 10}</td></tr><tr><td>Both utilities owned</td><td>dice × ${Math.round(10 * u * 10) / 10}</td></tr>`; }
  const mk = v.fin && marketKeyOf(v, i);
  const stock = mk && v.fin.stocks.find((x) => x.key === mk);
  if (stock) {
    const shares = stock.status === 'public' ? `${v.fin.rules.maxShares - stock.out} shares left` : stock.status === 'private' ? 'private' : 'not listed';
    if (cutNote) table = `<tr class="cut-note"><td colspan="${span}">${cutNote}</td></tr>` + table;
    table = `<tr class="live-head"><td colspan="${span}"><div class="lh"><span class="lh-d">${ic('trend')} Demand ${moodTag(stock.demand)} ${chgTag(stock)}</span><span>Value ${$m(v.fin.values[i].value)}</span><span>${shares}</span></div>${stock.why ? `<div class="lh-why">${esc(stock.why)}</div>` : ''}</td></tr>` + table;
  }
  if (v.inflation && v.inflation.level > 1.001) table += `<tr class="note"><td colspan="${span}">Inflation: prices are up ${Math.round((v.inflation.level - 1) * 100)}% since the start.${sp.type === 'prop' && sp.price >= v.inflation.taxFrom && !h ? ` Unbuilt, this street pays ${Math.round(v.inflation.propTax * 100)}% property tax at its owner's Payday.` : ''}</td></tr>`;
  const mo = v.fin && v.fin.mort && v.fin.mort[i];
  if (mo) table += `<tr class="note"><td colspan="${span}">🏦 Mortgaged (${mo.kind}): ${$m(mo.principal)} owed, ${pct(mo.now)} interest at each Payday. It still earns rent.</td></tr>`;
  const stk = v.fin && v.fin.stakes && v.fin.stakes[i];
  if (stk) table += `<tr class="note"><td colspan="${span}">🧩 The bank holds a ${Math.round(stk * 100)}% stake: it takes ${Math.round(stk * 100)}% of the rent here.</td></tr>`;
  const deals = v.fin ? (v.fin.deals || []).filter((d) => d.from === owner && mkKey === d.k) : [];
  if (deals.length) table += deals.map((d) => `<tr class="note"><td colspan="${span}">🤝 Rent deal: ${d.pct}% of this rent goes to ${esc(nameOf(d.to))} until round ${d.until}.</td></tr>`).join('');
  if (v.fin && v.mortgaged[i]) table += `<tr class="note"><td colspan="${span}">Mortgaged: the bank still collects rent here, into the Tims Run pot.</td></tr>`;
  if (v.fin && v.fin.seized && v.fin.seized.i === i) table += `<tr class="note"><td colspan="${span}">🏛️ Frozen by the CRA: rent goes to the pot this round.</td></tr>`;
  // Same rules as the bank: a button that can't be used right now is greyed out with the reason.
  // phones: the rents as a compact strip of tiles (market big, book small, what the owner keeps), so a deed
  // fits on screen without scrolling; PCs keep the full table
  const levels = sp.type === 'prop' ? ['Rent', '1 🏠', '2 🏠', '3 🏠', '4 🏠', 'Hotel'] : tPair ? ['1 stop', 'Pair', 'Terminal', 'Express'] : sp.type === 'transit' ? ['1 stop', '2 stops', '3 stops', '4 stops'] : null;
  const strip = levels ? `<div class="rent-strip n${levels.length}">${(sp.type === 'transit' ? tRents : sp.rents).map((r, n) => {
    const cur = sp.type === 'prop' ? owner && n === h : tPair ? n === tCur : sp.type === 'transit' && owner && n === v.board.filter((b, j) => b.type === 'transit' && v.owner[j] === owner).length - 1;
    const mkt = Math.round(bk(r) * k);
    return `<div class="rs ${cur ? 'cur' : ''}"><small>${levels[n]}</small><b class="${k > 1 ? 'up' : k < 1 ? 'down' : ''}">${$m(mkt)}</b>${k !== 1 ? `<i>book ${$m(bk(r))}</i>` : ''}${keepCol ? `<em>keep ${$m(Math.round(mkt * (1 - cutPct)))}</em>` : ''}</div>`;
  }).join('')}</div><div class="rs-foot">${mkSt ? `${moodTag(mkSt.demand)} ${chgTag(mkSt)} · ` : ''}${sp.type === 'prop' ? `House ${$m(sp.house)} · ` : ''}Mortgage ${$m(mortgageOf(v, i))}${cutPct ? ` · <b>shareholders take ${Math.round(cutPct * 100)}%</b>` : ''}</div>` : '';
  const why = mine ? manageRules(v, i) : {};
  const stakeNow = (v.fin && v.fin.stakes && v.fin.stakes[i]) || 0;
  const sq = v.fin && v.fin.stakeQuote ? v.fin.stakeQuote[i] : null;
  const bo = v.fin && v.fin.buyouts && owner && !mine ? v.fin.canBuyout[i] : null;
  const buyoutBtn = bo == null ? '' : typeof bo === 'number' ? btn(`BUYOUT OFFER · ${$m(bo)}`, { type: 'buyout', space: i, amount: bo }, 'gold small', P(state.me).money < bo ? 'disabled' : '') : `<div class="small muted center">Buyout: ${esc(bo)}</div>`;
  const b = (label, act, cls, reason) => btn(label, act, cls, reason ? 'disabled' : '');
  const buttons = mine ? [
    sp.type === 'prop' && h < 5 ? b(h === 4 ? `🏨 BUILD HOTEL ${$m(houseOf(v, sp))}` : `🏠 BUILD HOUSE ${$m(houseOf(v, sp))}`, { type: 'build', space: i }, 'green small', why.build) : '',
    sp.type === 'prop' && h > 0 ? b(`SELL +${$m(sp.house / 2)}`, { type: 'sell', space: i }, 'small', why.sell) : '',
    tPair && h < 2 ? b(`🏗️ ${h ? 'EXPRESS LINE' : 'TERMINAL'} ${$m(TS.up)}`, { type: 'build', space: i }, 'green small', why.build) : '',
    tPair && h > 0 ? b(`SELL +${$m(TS.up / 2)}`, { type: 'sell', space: i }, 'small', why.sell) : '',
    v.fin ? '' : !v.mortgaged[i] ? b(`MORTGAGE +${$m(mortgageOf(v, i))}`, { type: 'mortgage', space: i }, 'small', why.mortgage) : b(`UNMORTGAGE ${$m(unmortgageOf(v, i))}`, { type: 'unmortgage', space: i }, 'small', why.unmortgage),
    v.fin && v.mortgaged[i] ? b(`PAY OFF ${$m(unmortgageOf(v, i))}`, { type: 'unmortgage', space: i }, 'small', why.unmortgage) : '',
    v.fin && stakeNow > 0 && sq ? b(`BUY BACK 25% · ${$m(sq.back)}`, { type: 'buyStake', space: i }, 'small', P(state.me).money < sq.back ? 'disabled' : '') : '',
    v.fin && !v.mortgaged[i] ? `<button class="btn small ${state.raiseOpen === i ? 'on' : ''}" data-cmd="raise-open" data-value="${i}">💵 RAISE CASH ${state.raiseOpen === i ? '▴' : '▾'}</button>` : '',
  ].join('') : '';
  const raise = mine && v.fin && state.raiseOpen === i && !v.mortgaged[i] ? `<div class="raise-box">
      <div class="raise-opt"><div><b>Sell a 25% stake · +${$m(sq ? sq.sell : 0)}</b><small>The bank takes 25% of this street's rent until you buy it back. No interest.</small></div>${b('SELL STAKE', { type: 'sellStake', space: i }, 'small', stakeNow >= 0.5 ? 'Already half sold.' : '')}</div>
      <div class="raise-opt"><div><b>Mortgage · +${$m(Math.floor(mortgageOf(v, i) * (1 - stakeNow)))}</b><small>Keeps earning; interest each Payday. Variable follows the bank rate, fixed locks today's.</small></div><span class="ro-btns">${b(`VARIABLE ${pct(v.fin.mortNow.variable)}`, { type: 'mortgage', space: i, kind: 'variable' }, 'small', why.mortgage)}${b(`FIXED ${pct(v.fin.mortNow.fixed)}`, { type: 'mortgage', space: i, kind: 'fixed' }, 'small', why.mortgage)}</span></div>
    </div>` : '';
  const reasons = mine ? [(sp.type === 'prop' && h < 5 || (tPair && h < 2)) && why.build, h > 0 && why.sell, !v.mortgaged[i] ? why.mortgage : why.unmortgage].filter(Boolean) : [];
  const ownerP = owner && P(owner);
  return `<div class="modal-bg" data-cmd="close"></div><div class="modal deed" style="--c:${sp.color || '#5b6478'}">
    <div class="deed-head">${sp.color ? '<div class="deed-label">TITLE DEED</div>' : `<div class="deed-icon">${sp.icon || ''}</div>`}<div class="deed-name">${esc(sp.name)}</div></div>
    <div class="deed-body">
      ${sp.price ? `<div class="deed-owner">${ownerP ? `<span class="avatar sm" style="--c:${ownerP.color}">${TOKEN_EMOJI[kindOf(owner)]}</span> Owned by <b>${esc(nameOf(owner))}</b>${v.mortgaged[i] ? ' · <span class="mort">MORTGAGED</span>' : ''}${h ? ` · ${h === 5 ? '🏨 hotel' : '🏠'.repeat(h)}` : ''}` : `<span class="forsale">FOR SALE · ${$m(sp.price)}</span>`}</div>` : `<div class="center">${info}</div>`}
      ${strip}${table ? `<table class="deed-table ${strip ? 'has-strip' : ''}">${table}</table>` : ''}
      ${buttons ? `<div class="row center">${buttons}</div>` : ''}${raise}${buyoutBtn ? `<div class="row center">${buyoutBtn}</div>` : ''}
      ${reasons.length ? `<div class="why">${reasons.map((r) => `<div>ⓘ ${esc(r)}</div>`).join('')}</div>` : ''}
      <button class="btn small" data-cmd="close" style="align-self:center">CLOSE</button>
    </div></div>`;
}

// Finance extras for one side of a trade: shares it holds, and a rent deal on a market where it owns streets
function finExtras(v, who, side) {
  if (!v.fin) return '';
  const held = v.fin.stocks.filter((st) => (st.holders[who] || 0) > 0);
  const owns = v.fin.stocks.filter((st) => st.spaces.some((i) => v.owner[i] === who));
  if (!held.length && !owns.length) return '';
  const open = (state.txMore || {})[side];
  if (!open) return `<button class="tx-add" data-cmd="tx-more" data-value="${side}">＋ Add ${held.length ? 'shares' : ''}${held.length && owns.length ? ' or ' : ''}${owns.length ? 'a rent deal' : ''}</button>`;
  const opts = (xs, f) => xs.map((x) => `<option value="${x}">${f(x)}</option>`).join('');
  const you = side === 'give';
  return `<div class="tx-box"><button class="tx-x" data-cmd="tx-more" data-value="${side}" title="Remove">✕</button>
    ${held.length ? `<div class="tx-line"><span class="tx-lbl">Shares</span><select id="${side}-sh-k"><option value="">none</option>${held.map((st) => `<option value="${st.key}">${esc(marketName(st.key))}</option>`).join('')}</select><select id="${side}-sh-n" class="sm">${opts([1, 2, 3], (n) => `×${n}`)}</select></div>` : ''}
    ${owns.length ? `<div class="tx-line"><span class="tx-lbl">Rent deal</span><span class="tx-sent">${you ? 'You pay them' : 'They pay you'}</span><select id="${side}-dl-p" class="sm">${opts(v.fin.dealPcts, (x) => `${x}%`)}</select><span class="tx-sent">of ${you ? 'your' : 'their'}</span><select id="${side}-dl-k"><option value="">pick a set</option>${owns.map((st) => `<option value="${st.key}">${esc(marketName(st.key))}</option>`).join('')}</select><span class="tx-sent">rent for</span><select id="${side}-dl-r" class="sm">${opts(v.fin.dealRounds, (x) => `${x} rounds`)}</select></div>` : ''}
  </div>`;
}
// read one side of the trade form
function readSide(side) {
  const props = [...document.querySelectorAll(`#ui input[data-tt="${side}"]:checked`)].map((x) => Number(x.value));
  const val = (id) => (document.getElementById(id) || {}).value || '';
  const out = { money: Number(val(`${side}-money`)) || 0, props };
  if (val(`${side}-sh-k`)) out.shares = { [val(`${side}-sh-k`)]: Number(val(`${side}-sh-n`)) || 1 };
  if (val(`${side}-dl-k`)) out.deal = { k: val(`${side}-dl-k`), pct: Number(val(`${side}-dl-p`)), rounds: Number(val(`${side}-dl-r`)) };
  return out;
}
// what a side is worth at today's market value (streets, shares at selling value, cash, rent deals at expected value)
function sideWorth(v, sd, giver) {
  const f = v.fin;
  let x = sd.money || 0;
  for (const i of sd.props) x += f && f.values[i] ? (v.mortgaged[i] ? f.values[i].value / 2 : f.values[i].value) : v.board[i].price;
  for (const [k, n] of Object.entries(sd.shares || {})) { const st = f.stocks.find((q) => q.key === k); x += n * (st ? st.sell : 0); }
  if (sd.deal && f.rentRound[sd.deal.k]) x += Math.round((f.rentRound[sd.deal.k][giver] || 0) * sd.deal.pct / 100 * sd.deal.rounds);
  return x;
}
// the live value panel: verdict, what it does to the game, net worth before and after
function tradeVerdict(v, me, them, give, get) {
  const out = sideWorth(v, give, me); const inn = sideWorth(v, get, them);
  const tax = Math.round(get.props.reduce((a, i) => a + (v.fin.values[i] ? v.fin.values[i].value : 0), 0) * (v.fin.transferTax || 0.05));
  const r = out ? inn / out : (inn ? 9 : 1);
  const [word, cls] = r >= 1.15 ? ['Steal', 'up'] : r >= 0.9 ? ['Fair', ''] : ['You overpay', 'down'];
  const completes = (who, props) => [...new Set(props.map((i) => v.board[i].group).filter(Boolean))].filter((g) => v.board.every((b, j) => b.group !== g || v.owner[j] === who || props.includes(j)));
  const mineDone = completes(me, get.props); const theirsDone = completes(them, give.props);
  const nw = (P(me) && P(me).worth) ?? null;
  const delta = inn - out - tax;
  if (!out && !inn) return '<span class="muted">Pick what you give and what you get: the value check shows up here.</span>';
  return `<b class="${cls}">${out || inn ? word : 'Empty'}</b><span>${out ? (inn ? `You pay ${Math.round((out / inn) * 100)}% of market value` : 'A gift from you') : 'A gift to you'} · give ${$m(Math.round(out))}, get ${$m(Math.round(inn))}${tax ? ` · tax ${$m(tax)}` : ''}</span>
    ${mineDone.length ? `<span class="up">Completes your ${mineDone.join(', ')} set</span>` : ''}${theirsDone.length ? `<span class="down">Completes ${esc(nameOf(them))}'s ${theirsDone.join(', ')} set</span>` : ''}
    <span>Your net worth ${nw != null ? `${$m(nw)} → ${$m(Math.round(nw + delta))}` : `${delta >= 0 ? '+' : '-'}${$m(Math.abs(Math.round(delta)))}`}</span>`;
}
function refreshVerdict() {
  const el = document.getElementById('trade-verdict'); const v = state.view;
  if (!el || !v || !v.fin || !state.tradeWith) return;
  el.innerHTML = tradeVerdict(v, state.me, state.tradeWith, readSide('give'), readSide('get'));
}
function tradeModal(v, pid) {
  const partner = P(pid);
  const me = P(state.me);
  const tradable = (owner) => Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === owner)
    .filter((i) => { const g = v.board[i].group; return !g || v.board.every((b, j) => b.group !== g || !(v.houses[j] > 0)); });
  const list = (owner, side) => tradable(owner).map((i) => `<label class="check"><input type="checkbox" data-tt="${side}" value="${i}"><span class="sw" style="background:${v.board[i].color || '#5b6478'}"></span>${esc(v.board[i].name)}${v.mortgaged[i] ? ' <span class="muted">(M)</span>' : ''}</label>`).join('') || '<div class="muted small">Nothing tradable</div>';
  return `<div class="modal-bg" data-cmd="close"></div><div class="modal glass">
    <div class="pc-title">${ic('trade')} TRADE WITH ${esc(nameOf(pid).toUpperCase())}</div>
    <div class="trade-cols">
      <div><div class="section-title">YOU GIVE</div>${list(state.me, 'give')}<label class="field"><span>Cash (you have ${$m(me.money)})</span><input id="give-money" inputmode="numeric" placeholder="0"></label>${finExtras(v, state.me, 'give')}</div>
      <div><div class="section-title">YOU GET</div>${list(pid, 'get')}<label class="field"><span>Cash (they have ${$m(partner.money)})</span><input id="get-money" inputmode="numeric" placeholder="0"></label>${finExtras(v, pid, 'get')}</div>
    </div>${v.fin ? '<div id="trade-verdict" class="verdict big"></div>' : ''}
    <div class="row"><span class="small muted">Streets with buildings can't be traded.${v.fin ? ` ${Math.round((v.fin.transferTax || 0.05) * 100)}% transfer tax on streets received.` : ''}</span><div class="spacer"></div><button class="btn" data-cmd="close">CANCEL</button><button class="btn green" data-cmd="send-trade" data-value="${pid}">SEND OFFER</button></div></div>`;
}

const DIE_FACE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
function resultCard(r) {
  const label = { speeding: '🚨 THREE DOUBLES: SPEEDING!', escape: '🔓 DOUBLES! OUT OF JAIL', fine: 'Paid the fine, out of Jail', jailed: '🚔 No doubles. Still in Jail' }[r.kind] || (r.doubles ? '✨ DOUBLES! ROLL AGAIN AFTER' : '');
  return `<div class="result-card ${r.doubles ? 'dbl' : ''}"><div class="rc-who">${esc(nameOf(r.pid))} rolled</div>
    <div class="rc-dice"><span>${DIE_FACE[r.a]}</span><span class="rc-plus">+</span><span>${DIE_FACE[r.b]}</span></div>
    <div class="rc-total">${r.total}</div>${label ? `<div class="rc-tag">${label}</div>` : ''}</div>`;
}

function cardModal(c) {
  return `<div class="surprise" data-cmd="close-card"><div class="surprise-inner">
    <div class="surprise-head">🎁 SURPRISE!</div><div class="surprise-text">${esc(c.text)}</div><div class="small">${esc(nameOf(c.pid))} drew this</div></div></div>`;
}

function overModal(v) {
  const isHost = state.room.hostId === state.me;
  return `<div class="modal-bg"></div><div class="modal glass over">
    <div class="trophy">🏆</div><div class="pc-title">${esc(nameOf(v.winner).toUpperCase())} RUNS THE 6IX!</div>
    <table class="deed-table">${v.standings.map((s, k) => `<tr><td>${['🥇', '🥈', '🥉'][k] || `${k + 1}.`} ${esc(nameOf(s.id))}</td><td>${s.out ? '💀 bankrupt' : $m(s.worth)}</td></tr>`).join('')}</table>
    ${isHost ? `<div class="row center"><button class="btn gold" data-cmd="start">🔁 PLAY AGAIN</button><button class="btn" data-cmd="to-lobby">LOBBY</button></div>` : '<p class="small muted">Waiting for the host…</p>'}</div>`;
}

// ---------- the estate overlay: a clean board map where ownership reads at a glance, the player's sets
// (with what's missing and who holds it), and the selected deed ----------
function rentNow(v, i) {
  const sp = v.board[i]; const o = v.owner[i];
  if (!o) return null;
  const k = (v.fin ? demandAt(v, i) * 1.25 : 1) * (v.inflation ? v.inflation.level : 1);
  const $k = (x) => $m(Math.round(x * k));
  const count = (type) => v.board.filter((b, j) => b.type === type && v.owner[j] === o).length;
  if (sp.type === 'transit' && v.transitSets) { const pr = Object.values(v.transitSets.pairs).find((x) => x.includes(i)); return $k(pr.every((j) => v.owner[j] === o) ? v.transitSets.rents[1 + (v.houses[i] || 0)] : v.transitSets.rents[0]); }
  if (sp.type === 'transit') return $k(25 * 2 ** (count('transit') - 1));
  if (sp.type === 'utility') return `dice ×${Math.round((count('utility') === 2 ? 10 : 4) * k * 10) / 10}`;
  const h = v.houses[i] || 0;
  if (h) return $k(sp.rents[h]);
  const full = v.board.every((b, j) => b.group !== sp.group || v.owner[j] === o);
  return $k(full ? sp.rents[0] * 2 : sp.rents[0]);
}
// short names for the small map cells (full names stay everywhere else)
const MAP_LABEL = { 'Thorncliffe Park': 'Thorncliffe', 'Flemingdon Park': 'Flemingdon', 'Land Transfer Tax': 'Land Tax', 'Union Station': 'Union', 'Kensington Market': 'Kensington',
  'Danforth Avenue': 'Danforth', 'The Don Jail': 'Don Jail', 'Aakif Avenue': 'Aakif Ave', 'Toronto Hydro': 'Hydro', 'Kabir Crescent': 'Kabir Cres', 'Aziz Boulevard': 'Aziz Blvd',
  'The M4 Express': 'M4', 'Queen Street West': 'Queen St W', 'Distillery District': 'Distillery', 'Yonge-Dundas Square': 'Yonge Dundas', 'Billy Bishop Airport': 'Billy Bishop',
  'Eaton Centre': 'Eaton Centre', '401 Speed Trap': '401 Trap', 'Aftab Tower': 'Aftab Tower', 'Lake Ontario Water': 'Lake Water', 'Pearson Airport': 'Pearson',
  'FGTA Centre Court': 'FGTA Court', 'The Bridle Path': 'Bridle Path', 'Harbourfront': 'Harbour front' };
function boardCell(v, i, who) {
  const t = tileInfo(i);
  const col = Math.abs(t.x) > 4 ? (t.x > 0 ? 9 : 1) : 5 + Math.round(t.x);
  const row = Math.abs(t.z) > 4 ? (t.z > 0 ? 9 : 1) : 5 + Math.round(t.z);
  const sp = v.board[i];
  const owner = v.owner[i] && P(v.owner[i]);
  const h = v.houses[i] || 0;
  const here = v.players.filter((p) => !p.bankrupt && p.pos === i);
  const side = Math.floor(i / 8);
  const focus = owner && owner.id === who;
  const frozen = v.fin && v.fin.seized && v.fin.seized.i === i;
  const cls = ['cell', `s${side}`, i % 8 === 0 ? 'corner' : '', sp.price ? 'buyable' : 'special', owner ? 'owned' : '', focus ? 'focus' : owner ? 'other' : '', owner && owner.id === state.me ? 'mine' : '', v.mortgaged[i] ? 'mort' : '', frozen ? 'frozen' : '', (v.closed || []).includes(i) ? 'closed' : '', state.estateSel === i ? 'sel' : ''].filter(Boolean).join(' ');
  const short = MAP_LABEL[sp.name] || sp.name.replace(/^The /, '');
  // the longest word decides the size, so every label fits its cell without being cut off
  const longest = Math.max(...short.split(/\s+/).map((w) => w.length));
  const fit = Math.min(1, (i % 8 === 0 ? 9 : 7.5) / longest);
  return `<button class="${cls}" style="grid-column:${col};grid-row:${row};--g:${sp.color || '#9aa3b8'};--o:${owner ? owner.color : 'transparent'};--fit:${fit.toFixed(2)}" data-cmd="estate-sel" data-value="${i}" title="${esc(sp.name)}${owner ? ` · ${esc(nameOf(owner.id))}` : sp.price ? ' · for sale' : ''}">
    ${sp.color ? '<i class="band"></i>' : `<span class="ic">${sp.icon || ''}</span>`}<span class="nm">${esc(short)}</span>
    ${h ? `<span class="bld">${h === 5 ? '<i class="hotel"></i>' : '<i></i>'.repeat(h)}</span>` : ''}
    ${v.mortgaged[i] ? '<span class="tag-m">M</span>' : ''}
    ${here.length ? `<span class="who">${here.map((p) => `<b style="--c:${p.color}">${TOKEN_EMOJI[kindOf(p.id)]}</b>`).join('')}</span>` : ''}</button>`;
}
function estateSets(v, who) {
  const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === who);
  const groups = [];
  const seen = new Set();
  const order = [...GROUP_ORDER.map((g) => ({ key: g, ids: v.board.map((b, j) => (b.group === g ? j : -1)).filter((j) => j >= 0) })),
    { key: 'transit', ids: v.board.map((b, j) => (b.type === 'transit' ? j : -1)).filter((j) => j >= 0) },
    { key: 'utility', ids: v.board.map((b, j) => (b.type === 'utility' ? j : -1)).filter((j) => j >= 0) }];
  for (const g of order) {
    const have = g.ids.filter((j) => mine.includes(j));
    if (!have.length) continue;
    have.forEach((j) => seen.add(j));
    groups.push({ ...g, have });
  }
  return groups;
}
// a player's debts and holdings, visible to everyone in the Finance Bro Edition
function balanceHtml(v, who) {
  const f = v.fin; const L = f.loans[who] || {};
  const RISK = { safe: '🟢 Safe', stretched: '🟡 Stretched', distressed: '🔴 Distressed' };
  const due = (x) => `due in ${x.dueIn} turn${x.dueIn === 1 ? '' : 's'}`;
  const owes = v.debts.filter((d) => d.pid === who);
  const rows = [
    L.bank ? `<div class="bs-row"><span>${ic('bank')} Bank loan</span><b class="down">${$m(L.bank.owed)}</b><small>${due(L.bank)}</small></div>` : '',
    L.shark ? `<div class="bs-row shark"><span>🦈 Loan shark</span><b class="down">${$m(L.shark.owed)}</b><small>${due(L.shark)}</small></div>` : '',
    ...owes.map((d) => `<div class="bs-row"><span>⚠️ Unpaid</span><b class="down">${$m(d.amount)}</b><small>${esc(d.why)}</small></div>`),
  ].filter(Boolean).join('');
  const held = f.stocks.filter((st) => st.holders[who] > 0).map((st) => `<span class="bs-chip" style="--g:${marketColor(v, st.key)}">${esc(marketName(st.key))} ×${st.holders[who]}</span>`).join('');
  return `<div class="balance"><div class="bs-head"><span>DEBT &amp; RISK</span><b>${RISK[f.risk && f.risk[who]] || '—'}</b></div>
    ${rows || '<div class="bs-none">No loans or unpaid debts</div>'}
    ${held ? `<div class="bs-held"><small>Holds shares in</small>${held}</div>` : ''}</div>`;
}
function estateHtml(v, who = state.me) {
  const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === who).sort((a, b) => a - b);
  if (state.estateWho !== who) { state.estateWho = who; state.estateSel = null; }
  if (state.estateSel == null && mine.length) state.estateSel = mine[0];
  const sel = state.estateSel;
  const me = P(who);
  const isMe = who === state.me;
  const sets = estateSets(v, who).map((g) => {
    const first = v.board[g.ids[0]];
    const color = first.color || (g.key === 'transit' ? '#cfd6e6' : '#7fe3ff');
    const label = first.group ? `${g.key.toUpperCase()}` : g.key === 'transit' ? 'TRANSIT' : 'UTILITIES';
    const full = g.have.length === g.ids.length;
    const pips = g.ids.map((j) => { const o = v.owner[j] && P(v.owner[j]); return `<i class="${o ? 'own' : ''}" style="${o ? `--c:${o.color}` : ''}" title="${esc(v.board[j].name)}${o ? ` · ${esc(nameOf(o.id))}` : ' · for sale'}"></i>`; }).join('');
    const rows = g.have.map((i) => {
      const sp = v.board[i]; const h = v.houses[i] || 0;
      return `<button class="prop-row ${v.mortgaged[i] ? 'mort' : ''} ${sel === i ? 'on' : ''}" data-cmd="estate-sel" data-value="${i}">
        <span class="pr-name">${esc(sp.name)}</span>
        <span class="pr-meta">${h ? (h === 5 ? '<i class="b hotel"></i>' : '<i class="b"></i>'.repeat(h)) : ''}${v.mortgaged[i] ? '<em>MORTGAGED</em>' : `<em>rent ${rentNow(v, i)}</em>`}</span></button>`;
    }).join('');
    return `<div class="set-block ${full ? 'full' : ''}" style="--g:${color}"><div class="set-head"><span class="set-name">${label}</span><span class="set-pips">${pips}</span><span class="set-count">${full ? 'FULL SET' : `${g.have.length}/${g.ids.length}`}</span></div>${rows}</div>`;
  }).join('') || `<p class="muted empty">${isMe ? 'Nothing yet. Land on a street and buy it!' : 'No properties yet.'}</p>`;
  const canTrade = !isMe && me && !me.bankrupt && !v.over && P(state.me) && !P(state.me).bankrupt;
  const shares = v.fin ? v.fin.stocks.reduce((n, st) => n + (st.holders[who] || 0) * st.sell, 0) : 0;
  const L = v.fin && v.fin.loans[who];
  const owed = L ? (L.bank ? L.bank.owed : 0) + (L.shark ? L.shark.owed : 0) : 0;
  const stat = (k, val, cls = '') => `<div class="stat ${cls}"><small>${k}</small><b>${val}</b></div>`;
  const title = isMe ? 'YOUR EMPIRE' : esc(nameOf(who).toUpperCase());
  const deed = sel != null ? propertyModal(v, sel).replace(/^<div class="modal-bg"[^>]*><\/div><div class="modal deed"/, '<div class="deed estate-deed-card"').replace(/<button class="btn small" data-cmd="close"[^>]*>CLOSE<\/button>/, '') : '<p class="muted center pick-hint">Pick a space on the map or a street from the list.</p>';
  const legend = v.players.map((p) => `<button class="lg ${p.id === who ? 'on' : ''} ${p.bankrupt ? 'out' : ''}" data-cmd="estate-who" data-value="${p.id === state.me ? 'props' : `player:${p.id}`}" style="--c:${p.color}"><i></i>${esc(nameOf(p.id))}<small>${Object.values(v.owner).filter((o) => o === p.id).length}</small></button>`).join('');
  return `<div class="estate${state.estateSheet ? ' sheet-open' : ''}">
    <div class="estate-bg" data-cmd="drawer" data-value=""></div>
    <div class="estate-wrap">
      <section class="estate-list glass" style="--c:${me ? me.color : '#5b6af5'}">
        <div class="est-head"><span class="est-avatar">${TOKEN_EMOJI[kindOf(who)]}</span><div><div class="est-title">${title}</div><div class="est-sub">${isMe ? 'Tap a street to manage it' : `${esc(nameOf(who))}'s streets`}</div></div></div>
        <div class="estate-stats">${stat('CASH', me && me.bankrupt ? 'OUT' : $m(me ? me.money : 0))}${me && me.worth != null ? stat('NET WORTH', $m(me.worth)) : ''}${stat('STREETS', mine.length)}
          ${v.fin ? `${stat('SHARES', $m(shares))}${stat('LOANS', owed ? $m(owed) : '—', owed ? 'neg' : '')}` : ''}</div>
        ${v.fin ? balanceHtml(v, who) : ''}
        <div class="estate-rows">${sets}</div>
        ${canTrade ? `<button class="btn green" data-cmd="trade" data-value="${who}">${ic('trade')} TRADE WITH ${esc(nameOf(who).toUpperCase())}</button>` : ''}</section>
      <section class="estate-map"><div class="map-grid">${v.board.map((_, i) => boardCell(v, i, who)).join('')}
        <div class="map-center"><div class="map-logo">THE 6IX</div>${v.fin ? '<div class="map-ed">FINANCE BRO EDITION</div>' : ''}
          <div class="legend">${legend}</div>
          <div class="map-key"><span><i class="k-own" style="--o:${me ? me.color : '#5b6af5'}"></i>${isMe ? 'yours' : 'theirs'}</span><span><i class="k-other"></i>someone else's</span><span><i class="k-free"></i>for sale</span><span><i class="k-mort"></i>mortgaged</span></div>
          ${v.supply ? `<div class="small muted">Bank: ${v.supply.houses} houses · ${v.supply.hotels} hotels left</div>` : ''}</div></div></section>
      <section class="estate-deed"><button class="btn small sheet-x" data-cmd="estate-sheet-close">▾ Back to list</button>${deed}</section>
      <button class="btn icon estate-x" data-cmd="drawer" data-value="" title="Close">${ic('close')}</button>
    </div></div>`;
}
function renderDrawerHtml() {
  const v = state.view;
  if (!state.drawer) return '';
  if (state.drawer === 'props' && v) return estateHtml(v);
  // any player's panel opens the same overlay for that player (with a trade button)
  if (state.drawer && state.drawer.startsWith('player:') && v && P(state.drawer.slice(7))) return estateHtml(v, state.drawer.slice(7));
  let body = '';
  if ((state.drawer === 'market' || state.drawer === 'loans') && v && v.fin) {
    body = marketHtml(v, state.drawer);
  } else if (state.drawer === 'chat') {
    body = `<div class="pc-title">💬 CHAT</div><div class="chat-log">${state.chat.map((m) => (m.system ? `<div class="sys">${esc(m.text)}</div>` : `<div><b>${esc(m.name)}:</b> ${esc(m.text)}</div>`)).join('')}</div>
      <form class="row" data-form="chat"><input id="chat-input" maxlength="300" placeholder="Say something…" autocomplete="off" style="flex:1"><button class="btn">SEND</button></form>`;
  } else if (state.drawer === 'log' && v) {
    body = `<div class="pc-title">📜 WHAT HAPPENED</div><div class="log">${v.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div>`;
  } else if (state.drawer && state.drawer.startsWith('player:') && v && P(state.drawer.slice(7))) {
    const pid = state.drawer.slice(7);
    const p = P(pid);
    const theirs = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === pid).sort((a, b) => a - b);
    body = `<div class="pc-title"><span class="avatar sm" style="--c:${p.color}">${TOKEN_EMOJI[kindOf(pid)]}</span> ${esc(nameOf(pid).toUpperCase())}</div>
      <div class="row"><b class="big-money">${p.bankrupt ? '💀 OUT' : $m(p.money)}</b><span class="muted small">worth ${$m(p.worth)}</span><span class="spacer"></span>
        ${!p.bankrupt && !v.over && P(state.me) && !P(state.me).bankrupt ? `<button class="btn small" data-cmd="trade" data-value="${pid}">🤝 Trade</button>` : ''}</div>
      ${theirs.length ? theirs.map((i) => { const sp = v.board[i]; const h = v.houses[i] || 0;
        return `<button class="prop-row ${v.mortgaged[i] ? 'mort' : ''}" data-cmd="select" data-value="${i}" style="--c:${sp.color || '#5b6478'}"><span class="sw"></span>${esc(sp.name)}<span class="spacer"></span>${h ? (h === 5 ? '🏨' : '🏠'.repeat(h)) : ''}${v.mortgaged[i] ? ' (M)' : ''}</button>`; }).join('')
        : '<p class="muted">No properties yet.</p>'}`;
  } else if (state.drawer === 'props' && v) {
    const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === state.me).sort((a, b) => a - b);
    body = `<div class="pc-title">🏠 YOUR PROPERTIES</div>${mine.length ? mine.map((i) => { const sp = v.board[i]; const h = v.houses[i] || 0;
      return `<button class="prop-row ${v.mortgaged[i] ? 'mort' : ''}" data-cmd="select" data-value="${i}" style="--c:${sp.color || '#5b6478'}"><span class="sw"></span>${esc(sp.name)}<span class="spacer"></span>${h ? (h === 5 ? '🏨' : '🏠'.repeat(h)) : ''}${v.mortgaged[i] ? ' (M)' : ''}</button>`; }).join('')
      + '<p class="small muted">Tap a property (or its tile on the board) to build, sell or mortgage. Own a whole colour set to build.</p>'
      : '<p class="muted">Nothing yet. Land on a street and buy it!</p>'}`;
  } else if (state.drawer === 'trades' && v) {
    const side = (x) => [x.money ? $m(x.money) : null, ...x.props.map((i) => esc(v.board[i].name)), ...Object.entries(x.shares || {}).map(([k, n]) => `${n} ${esc(marketName(k))} share${n === 1 ? '' : 's'}`), x.deal ? `${x.deal.pct}% of the ${esc(marketName(x.deal.k))} rent for ${x.deal.rounds} rounds` : null].filter(Boolean).join(' + ') || 'nothing';
    const inc = v.trades.filter((t) => t.to === state.me);
    const out = v.trades.filter((t) => t.from === state.me);
    // An offer can go stale (cash spent, a street sold or built on): say so instead of letting Accept fail.
    const problem = (t) => {
      const builtSet = (i) => v.board[i].group && v.board.some((b, j) => b.group === v.board[i].group && v.houses[j] > 0);
      if (P(state.me).money < t.get.money) return `You need ${$m(t.get.money)} in cash for this.`;
      if (P(t.from).money < t.give.money) return `${nameOf(t.from)} no longer has ${$m(t.give.money)}.`;
      if (t.give.props.some((i) => v.owner[i] !== t.from) || t.get.props.some((i) => v.owner[i] !== state.me)) return 'Some of these streets changed hands.';
      if ([...t.give.props, ...t.get.props].some(builtSet)) return 'A set in this deal has buildings now.';
      return null;
    };
    // Finance: both sides at today's market value, with a verdict
    const verdict = (t) => {
      if (!v.fin) return '';
      const get = sideWorth(v, t.give, t.from); const give = sideWorth(v, t.get, state.me); const tax = Math.round(t.give.props.reduce((a, i) => a + (v.fin.values[i] ? v.fin.values[i].value : 0), 0) * (v.fin.transferTax || 0.05));
      const r = give ? get / give : 9;
      const word = r >= 1.15 ? ['Steal', 'up'] : r >= 0.9 ? ['Fair', ''] : ['You overpay', 'down'];
      return `<div class="verdict ${word[1]}"><b>${word[0]}</b><span>You get ${$m(Math.round(get))} of market value for ${$m(Math.round(give))}${give ? ` (${Math.round(r * 100)}%)` : ''}${tax ? ` · you'd pay ${$m(tax)} transfer tax` : ''}</span></div>`;
    };
    body = `<div class="pc-title">${ic('trade')} TRADES</div>${inc.map((t) => { const pr = problem(t); return `<div class="offer">${verdict(t)}<b>${esc(nameOf(t.from))}</b> offers <b>${side(t.give)}</b>${t.get.money || t.get.props.length ? ` for your <b>${side(t.get)}</b>` : ' as a gift 🎁'}
        <div class="row">${btn('✅ ACCEPT', { type: 'acceptTrade', id: t.id }, 'green small', pr ? 'disabled' : '')}${btn('DECLINE', { type: 'declineTrade', id: t.id }, 'small')}</div>${pr ? `<div class="small muted">ⓘ ${esc(pr)}</div>` : ''}</div>`; }).join('')}
      ${out.map((t) => `<div class="offer muted">You offered ${esc(nameOf(t.to))} <b>${side(t.give)}</b>${t.get.money || t.get.props.length ? ` for <b>${side(t.get)}</b>` : ''} ${btn('WITHDRAW', { type: 'declineTrade', id: t.id }, 'small')}</div>`).join('')}
      ${!inc.length && !out.length ? '<p class="muted">No offers. Tap 🤝 on a player panel at the bottom to make one.</p>' : ''}`;
  } else if (state.drawer === 'menu') {
    const isHost = state.room && state.room.hostId === state.me;
    const cam = scene.camMode;
    const time = localStorage.getItem('cf_time') || 'day';
    const seg = (cmd, opts, cur) => `<div class="seg">${opts.map(([val, label]) => `<button class="btn small ${cur === val ? 'gold' : ''}" data-cmd="${cmd}" data-value="${val}">${label}</button>`).join('')}</div>`;
    body = `<div class="pc-title">${ic('settings')} MENU</div>
      <div class="row menu-quick">${v ? '<button class="btn small" data-cmd="drawer" data-value="props">🏠 My properties</button>' : ''}
        <button class="btn small" data-cmd="sound">${sfx.muted ? `${ic('mute')} Sound off` : `${ic('sound')} Sound on`}</button>
        ${state.room ? `<button class="btn small" data-cmd="copy-invite">🔗 Invite · ${state.room.code}</button>` : ''}
        ${v && v.fin ? `<button class="btn small" data-cmd="guide">${ic('guide')} Market guide</button>` : ''}
        <button class="btn small danger" data-cmd="leave">⬅ Leave</button></div>
      ${v ? `<div class="section-title">CAMERA</div>${seg('cam', [['follow', '🎥 Follow'], ['free', '🖐️ Free'], ['top', '🗺️ Top-down']], cam)}
      <div class="row"><button class="btn small" data-cmd="findme">${ic('location')} Find my piece</button><button class="btn small" data-cmd="overview">${ic('home')} Whole city</button></div>` : ''}
      ${v ? `<div class="small muted">Round ${v.round || 1}${v.overtime ? ' · ⏱️ OVERTIME is on' : v.overtimeIn != null ? ` · Overtime in ${v.overtimeIn} round${v.overtimeIn === 1 ? '' : 's'} if nobody goes broke` : v.endsAt ? ' · Timed game (no overtime)' : ' · Overtime is off'}</div>` : ''}
      <div class="section-title">TIME OF DAY</div>${seg('time', [['day', '☀️ Day'], ['sunset', '🌅 Sunset'], ['night', '🌙 Night']], time)}
      <div class="section-title">GRAPHICS</div>${seg('gfx', [['high', '✨ High'], ['balanced', '⚖️ Balanced'], ['fast', '⚡ Fast']], scene.quality)}
      <div class="row"><button class="btn small" data-cmd="fullscreen">${ic('expand')} Full screen</button>${v ? '<button class="btn small" data-cmd="drawer" data-value="log">📜 What happened</button>' : ''}</div>
      ${isHost && v ? `<div class="section-title">HOST</div><div class="stack"><button class="btn small" data-cmd="advance">⏭ Force next step (if someone is stuck)</button>
        ${state.room.players.filter((p) => !p.connected && !p.bot && p.inGame && P(p.id) && !P(p.id).bankrupt).map((p) => `<div class="row"><span class="small">😴 ${esc(p.name)} is away</span><span class="spacer"></span><button class="btn small danger" data-cmd="remove-player" data-value="${p.id}">Remove from game</button></div>`).join('')}
        <button class="btn small danger" data-cmd="to-lobby">⏹ End game for everyone</button></div>` : ''}`;
  }
  return `<div class="drawer glass"><button class="btn tiny close-x" data-cmd="drawer" data-value="" title="Close">${ic('close')}</button>${body}</div>`;
}
function renderDrawer() {
  const html = renderDrawerHtml();
  if (!patch('drawer', html)) {
    const d = document.querySelector('.drawer');
    if (d) d.outerHTML = html || '';
    else if (html) $ui.insertAdjacentHTML('beforeend', html);
  }
  const log = document.querySelector('.chat-log');
  if (log) log.scrollTop = log.scrollHeight;
  renderTopButtons();
}

// The game screen is split into regions, and a region is only replaced when its content changed.
// Rebuilding everything on every update made taps get lost (press on the old button, release on
// its replacement) whenever another player was moving.
const REGIONS = ['top', 'dock', 'pbar', 'drawer', 'modal', 'trade', 'result', 'card', 'over'];
const regionHtml = {};
// the properties overlay, whatever extra classes it has (e.g. 'sheet-open' once a street is picked on a phone)
const isEstate = (html) => /^<div class="estate[ "]/.test(html || '');
function patch(name, html) {
  const el = document.getElementById(`r-${name}`);
  if (!el) return false;
  if (regionHtml[name] === html) return true;
  regionHtml[name] = html;
  if (name === 'pbar' && morphChildren(el, html)) return true;
  if (name === 'drawer' && morphEstate(el, html)) return true;
  if (name === 'drawer') document.body.classList.toggle('estate-open', isEstate(html));
  if (LIVE_REGIONS.has(name) && morphSame(el, html)) return true;
  el.innerHTML = html;
  return true;
}
// Panels that stay open while the game moves on (Market, Loans, Trades, chat, a deed, the trade window)
// update in place when it's the same panel: same elements, new numbers. What you typed, picked or
// ticked, where you scrolled and what has focus all survive; only a different panel is rebuilt.
const LIVE_REGIONS = new Set(['drawer', 'trade', 'modal', 'dock']);
function morphSame(el, html) {
  if (!html || el.children.length === 0) return false;
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const a = [...el.children]; const b = [...tmp.children];
  const key = (x) => `${x.nodeName}.${(x.className || '').toString().split(' ')[0]}|${x.querySelector('.pc-title, .deed-name') ? x.querySelector('.pc-title, .deed-name').textContent.slice(0, 24) : ''}`;
  if (a.length !== b.length || a.some((x, k) => key(x) !== key(b[k]))) return false;
  const scrolls = [...el.querySelectorAll('*')].filter((x) => x.scrollTop).map((x) => [x, x.scrollTop]);
  morphKids(el, tmp);
  scrolls.forEach(([x, t]) => { if (x.isConnected && x.scrollTop !== t) x.scrollTop = t; });
  return true;
}
// like morphNode, but never touches what the player is editing (the typed value, a checkbox, a picked option)
function morphKids(a, b, sync) {
  const ac = [...a.childNodes]; const bc = [...b.childNodes];
  bc.forEach((n, k) => {
    const o = ac[k];
    if (!o) { a.appendChild(n); return; }
    if (o.nodeType !== n.nodeType || o.nodeName !== n.nodeName) { o.replaceWith(n); return; }
    if (o.nodeType === 3) { if (o.nodeValue !== n.nodeValue) o.nodeValue = n.nodeValue; return; }
    if (o.nodeType !== 1) return;
    const focused = o === document.activeElement;
    const editing = o.matches('input, select, textarea') && (!sync || focused);
    if (sync && !focused && o.matches('input, textarea')) { [...n.attributes].forEach((x) => { if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value); }); if (o.type === 'checkbox') o.checked = n.hasAttribute('checked'); else if (o.value !== (n.getAttribute('value') ?? '')) o.value = n.getAttribute('value') ?? ''; return; }
    [...o.attributes].forEach((x) => { if (!n.hasAttribute(x.name) && !(editing && x.name === 'value')) o.removeAttribute(x.name); });
    [...n.attributes].forEach((x) => { if (editing && (x.name === 'value' || x.name === 'checked')) return; if (o.getAttribute(x.name) !== x.value) o.setAttribute(x.name, x.value); });
    if (o.nodeName === 'SELECT') {
      const val = o.value;
      if (o.innerHTML !== n.innerHTML) o.innerHTML = n.innerHTML;
      // in the lobby the room's setting wins (unless you're using this dropdown); in forms your pick stays
      const want = sync && !focused ? (n.querySelector('option[selected]') || n.querySelector('option') || {}).value : val;
      if (want != null && o.value !== want) o.value = want;
      return;
    }
    if (o.nodeName === 'TEXTAREA') return;
    if (o.id === 'card-editor-slot') return; // the card editor lives outside the redraws
    morphKids(o, n, sync);
  });
  for (let k = bc.length; k < ac.length; k++) ac[k].remove();
}
// The estate overlay updates in place: it animates in once, then only what changed is swapped (the
// highlights move, the deed crossfades), so picking another street never looks like a reload.
// In-place DOM update: same elements, new attributes/text (keeps scroll positions and avoids replaying
// entrance animations).
function morphNode(a, b) {
  if (a.nodeType !== b.nodeType || a.nodeName !== b.nodeName) { a.replaceWith(b.cloneNode(true)); return; }
  if (a.nodeType === 3) { if (a.nodeValue !== b.nodeValue) a.nodeValue = b.nodeValue; return; }
  if (a.nodeType !== 1) return;
  [...a.attributes].forEach((x) => { if (!b.hasAttribute(x.name)) a.removeAttribute(x.name); });
  [...b.attributes].forEach((x) => { if (a.getAttribute(x.name) !== x.value) a.setAttribute(x.name, x.value); });
  const ac = [...a.childNodes]; const bc = [...b.childNodes];
  bc.forEach((n, k) => { if (k < ac.length) morphNode(ac[k], n); else a.appendChild(n.cloneNode(true)); });
  for (let k = bc.length; k < ac.length; k++) ac[k].remove();
}
function morphEstate(el, html) {
  const cur = el.querySelector(':scope > .estate');
  if (!cur || !isEstate(html)) return false;
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const next = tmp.firstElementChild;
  cur.className = `${next.className} live`;
  const da = cur.querySelector('.estate-deed'); const db = next.querySelector('.estate-deed');
  if (da && db && da.innerHTML !== db.innerHTML) {
    const changed = (da.querySelector('.deed-name') || {}).textContent !== (db.querySelector('.deed-name') || {}).textContent;
    da.innerHTML = db.innerHTML;
    if (changed && da.firstElementChild) da.firstElementChild.classList.add('swap');
  }
  ['.estate-list', '.estate-map'].forEach((sel) => { const a = cur.querySelector(sel); const b = next.querySelector(sel); if (a && b && a.innerHTML !== b.innerHTML) morphNode(a, b); });
  document.body.classList.add('estate-open');
  return true;
}
// The player bar is updated in place (same elements, new contents), so the turn highlight glides from
// one player to the next instead of the whole bar being swapped out.
function morphChildren(el, html) {
  const tmp = document.createElement('div');
  tmp.innerHTML = html;
  const nb = tmp.firstElementChild;
  const ob = el.firstElementChild;
  if (!nb || !ob || ob.tagName !== nb.tagName || ob.children.length !== nb.children.length) return false;
  ob.className = nb.className;
  [...nb.children].forEach((n, k) => {
    const o = ob.children[k];
    if (o.isEqualNode(n)) return;
    [...o.attributes].forEach((a) => { if (!n.hasAttribute(a.name)) o.removeAttribute(a.name); });
    [...n.attributes].forEach((a) => { if (o.getAttribute(a.name) !== a.value) o.setAttribute(a.name, a.value); });
    if (o.innerHTML !== n.innerHTML) o.innerHTML = n.innerHTML;
  });
  return true;
}
// Scroll hints: a panel with more below fades at the bottom and shows a "▼ more" chip (tap to scroll);
// both go away once you reach the end.
function scrollHints() {
  document.querySelectorAll('.drawer, .modal').forEach((el) => {
    const more = el.scrollHeight - el.clientHeight - el.scrollTop > 8;
    el.classList.toggle('has-more', more);
    let chip = el.querySelector(':scope > .more-hint');
    if (more && !chip) {
      chip = document.createElement('button');
      chip.className = 'more-hint';
      chip.type = 'button';
      chip.setAttribute('aria-label', 'Scroll for more');
      chip.addEventListener('click', (e) => { e.stopPropagation(); el.scrollBy({ top: el.clientHeight * 0.7, behavior: 'smooth' }); });
      el.appendChild(chip);
    }
  });
}
document.addEventListener('scroll', (e) => { if (e.target.classList && (e.target.classList.contains('drawer') || e.target.classList.contains('modal'))) scrollHints(); }, true);
window.addEventListener('resize', () => setTimeout(scrollHints, 50));
function renderGame() {
  setTimeout(scrollHints, 0);
  if (overlayOpen() && momentCur && !momentCur.leaving) holdMoment(0);
  const v = state.view;
  const typing = document.activeElement && document.activeElement.id === 'chat-input' ? document.activeElement.value : null;
  const saved = {};
  document.querySelectorAll('#ui input[id], #ui select[id]').forEach((el) => { saved[el.id] = el.type === 'checkbox' ? el.checked : el.value; });
  const checks = [...document.querySelectorAll('#ui input[data-tt]:checked')].map((x) => `${x.dataset.tt}-${x.value}`);
  if (!document.getElementById('r-top')) {
    $ui.innerHTML = REGIONS.map((n) => `<div class="region" id="r-${n}"></div>`).join('');
    REGIONS.forEach((n) => { delete regionHtml[n]; });
    // pop-ups that can show at the same time share one column, so they stack instead of covering each other
    $popstack.querySelectorAll('.region').forEach((el) => el.remove());
    ['result', 'card'].forEach((n) => { const el = document.getElementById(`r-${n}`); if (el) $popstack.insertBefore(el, $money); });
  }
  patch('top', topButtons());
  patch('dock', actionDock(v));
  patch('pbar', playersBar(v));
  patch('drawer', renderDrawerHtml());
  patch('modal', state.guide ? guideHtml() : state.selected != null ? propertyModal(v, state.selected) : '');
  patch('trade', state.tradeWith && P(state.tradeWith) ? tradeModal(v, state.tradeWith) : '');
  if (state.tradeWith) requestAnimationFrame(refreshVerdict);
  patch('result', state.result && !state.animating ? resultCard(state.result) : '');
  patch('card', state.card && (!state.animating || state.cardPause) ? cardModal(state.card) : '');
  patch('over', v.over ? overModal(v) : '');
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
    if (a.classList.contains('sending')) return;
    // the button shows it's on its way (and can't be pressed twice) until the server answers
    a.classList.add('sending');
    const slow = setTimeout(() => a.classList.add('slow'), 450);
    act(JSON.parse(a.dataset.act)).finally(() => { clearTimeout(slow); a.classList.remove('sending', 'slow'); });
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
      const r = await call('room:create', { gameType: 'tycoon', name: `${store.name}'s game`, isPublic: document.getElementById('public').checked });
      if (r.ok) {
        const saved = localStorage.getItem('cf_custom_cards');
        if (saved && saved.trim()) await call('room:settings', { option: { key: 'customCards', value: saved } });
        go(`/tycoon/room/${r.code}`);
      }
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
    case 'leave': {
      const v = state.view;
      const playing = state.room && state.room.state === 'playing' && v && P(state.me) && !P(state.me).bankrupt;
      if (playing && !confirm('Leave this game for good? Your streets go back to the bank and you can\'t rejoin. (To take a break, just close the page: your seat waits.)')) break;
      state.leaving = true;
      go('/tycoon');
      break;
    }
    case 'copy-invite': {
      const link = `${location.origin}/tycoon/room/${state.room.code}`;
      (navigator.share ? navigator.share({ title: 'The 6ix Tycoon', url: link }) : navigator.clipboard.writeText(link).then(() => toast('Invite link copied!'))).catch(() => {});
      break;
    }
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
    case 'estate-sel': state.estateSel = Number(val); state.estateSheet = true; renderDrawer(); break;
    case 'estate-sheet-close': state.estateSheet = false; renderDrawer(); break;
    case 'estate-who': state.drawer = val; renderDrawer(); break;
    case 'close': state.selected = null; state.tradeWith = null; state.guide = false; render(); break;
    case 'guide': state.guide = !state.guide; render(); break;
    case 'raise-open': state.raiseOpen = state.raiseOpen === Number(val) ? null : Number(val); render(); requestAnimationFrame(() => { const x = document.querySelector('.raise-box'); if (x) x.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }); break;
    case 'tx-more': state.txMore = { ...(state.txMore || {}), [val]: !(state.txMore || {})[val] }; render(); break;
    case 'econ': if (state.drawer !== 'market' && state.drawer !== 'loans') { state.drawer = 'market'; state.econOpen = true; } else state.econOpen = !state.econOpen; render(); break;
    case 'mkt-focus': {
      // a ticker tap opens the Market at that set's row and highlights it for a moment
      state.drawer = 'market'; state.mktFocus = val; render();
      requestAnimationFrame(() => { const el = document.getElementById(`mk-${val}`); if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' }); });
      clearTimeout(state.mktFocusT); state.mktFocusT = setTimeout(() => { state.mktFocus = null; if (state.drawer === 'market') renderDrawer(); }, 2200);
      break;
    }
    case 'edition': call('room:settings', { option: { key: 'edition', value: val } }); break;
    case 'close-card': state.card = null; render(); break;
    case 'trade': state.tradeWith = val; state.txMore = {}; state.drawer = null; render(); break;
    case 'send-trade': {
      const r = await act({ type: 'propose', to: val, give: readSide('give'), get: readSide('get') });
      if (r.ok) { state.tradeWith = null; toast('Offer sent!'); render(); }
      break;
    }
    case 'cam': scene.setCamMode(val); renderDrawer(); break;
    case 'time': scene.setTime(val); renderDrawer(); break;
    case 'gfx': scene.setQuality(val); renderDrawer(); break;
    case 'sound': sfx.toggle(); renderTopButtons(); break;
    case 'remove-player': if (confirm(`Remove ${nameOf(val)} from the game? Their streets go back to the bank.`)) call('room:kick', { id: val }); break;
    case 'piece': localStorage.setItem('cf_piece', val); call('room:piece', { piece: val }); break;
    case 'add-bot': call('room:addBot', { level: (document.getElementById('bot-level') || {}).value || 'normal' }); break;
    case 'findme': scene.focusPlayer(state.me); break;
    case 'overview': scene.overview(); break;
    case 'fullscreen':
      if (document.fullscreenElement) document.exitFullscreen();
      else (document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen || (() => toast('Full screen is not supported here. Try "Add to Home Screen".', true))).call(document.documentElement);
      break;
  }
});

document.addEventListener('input', () => refreshVerdict());
document.addEventListener('change', () => refreshVerdict());
document.addEventListener('input', (e) => { if (e.target.id === 'name' && e.target.value.trim()) store.name = e.target.value.trim().slice(0, 20); });

// ---------- hold to roll ----------
// Hold the button (or Space): the dice rattle in your hand while a power ring swings
// between weak and strong. Let go to throw; a stronger throw flies higher and tumbles longer.
const powerAt = (ms) => { const p = (ms % 1600) / 800; return p <= 1 ? p : 2 - p; };
function canRoll() {
  const v = state.view;
  return v && !v.over && !state.animating && v.turn.pid === state.me && v.turn.stage === 'roll' && !v.debts.length && !v.auction;
}
function startCharge() {
  if (state.charging || !canRoll()) return;
  state.charging = { start: performance.now(), power: 0 };
  scene.holdDice(true, 0, P(state.me).pos);
  sfx.startRattle();
  const loop = () => {
    if (!state.charging) return;
    const p = powerAt(performance.now() - state.charging.start);
    state.charging.power = p;
    scene.setHoldPower(p);
    const b = document.querySelector('.roll-btn');
    if (b) { b.style.setProperty('--p', p.toFixed(3)); b.classList.add('charging'); }
    requestAnimationFrame(loop);
  };
  loop();
}
async function releaseCharge() {
  if (!state.charging) return;
  const held = performance.now() - state.charging.start;
  const power = held < 150 ? 0.35 : Math.max(0.1, state.charging.power);
  state.charging = null;
  sfx.stopRattle();
  const r = await act({ type: 'roll', power: Number(power.toFixed(3)) });
  if (!r.ok) scene.holdDice(false);
}
document.addEventListener('pointerdown', (e) => { if (e.target.closest('[data-hold-roll]')) { e.preventDefault(); startCharge(); } });
window.addEventListener('pointerup', releaseCharge);
window.addEventListener('pointercancel', releaseCharge);
document.addEventListener('contextmenu', (e) => { if (e.target.closest('[data-hold-roll]')) e.preventDefault(); });
document.addEventListener('keydown', (e) => {
  // Escape closes whatever is on top: a street card or trade, then the Surprise card, then a side panel
  if (e.key === 'Escape') {
    if (state.selected != null || state.tradeWith) { state.selected = null; state.tradeWith = null; render(); return; }
    if (state.card && !state.cardPause) { state.card = null; render(); return; }
    if (state.drawer) { state.drawer = null; renderDrawer(); return; }
    return;
  }
  if (e.code !== 'Space' || e.repeat || /INPUT|TEXTAREA|SELECT/.test((document.activeElement || {}).tagName || '')) return;
  const v = state.view;
  if (v && v.turn.pid === state.me && v.turn.stage === 'rolled' && !state.animating) { e.preventDefault(); act({ type: 'go' }); return; }
  if (canRoll()) { e.preventDefault(); startCharge(); }
});
document.addEventListener('keyup', (e) => { if (e.code === 'Space') releaseCharge(); });

document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.option) {
    if (el.dataset.option === 'customCards') localStorage.setItem('cf_custom_cards', el.value);
    call('room:settings', { option: { key: el.dataset.option, value: el.value } });
  }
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
