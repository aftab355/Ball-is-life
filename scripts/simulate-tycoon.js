// Full-game soak test for The 6ix Tycoon (run: node scripts/simulate-tycoon.js seed=1 [bots=0..3] [length=knockout|30|60] [restart=400] [quiet=1]): a real server, 4 socket players using every feature,
// fast-forwarded timers, disconnects, a server restart mid-game, and rule checks after every step.
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const { io: Client } = require(path.join(ROOT, 'node_modules/socket.io-client'));
const { createApp } = require(path.join(ROOT, 'server'));
const T = require(path.join(ROOT, 'server/games/tycoon'));

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split('=')));
const SEED = Number(args.seed || 1);
const BOTS = Number(args.bots || 0);
const LENGTH = args.length || 'knockout';
const CASH = Number(args.cash || 1000);
const MAX_STEPS = Number(args.steps || 9000);
const RESTART_AT = Number(args.restart || 400);
const PORT = Number(args.port || 3190);
const QUIET = !!args.quiet;

// deterministic randomness for the simulated players (the server keeps its own dice)
let seed = SEED * 9301 + 49297;
const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
const pick = (a) => a[Math.floor(rnd() * a.length)];

// fake clock: lets the sim fast-forward timers (GO wait, auctions, away grace, time limit)
const realNow = Date.now;
let offset = 0;
Date.now = () => realNow() + offset;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const findings = { serverErrors: [], invariant: new Map(), rejections: new Map(), notes: [] };
const origErr = console.error;
console.error = (...a) => { findings.serverErrors.push(a.map((x) => (x && x.stack) || String(x)).join(' ')); };
const origLog = console.log;
console.log = (...a) => { if (!QUIET && !String(a[0]).startsWith('Restored')) origLog(...a); else if (String(a[0]).startsWith('Restored')) findings.notes.push(a.join(' ')); };
const note = (k, map = findings.invariant) => map.set(k, (map.get(k) || 0) + 1);

let app = null;
async function boot() {
  app = createApp({ snapshotSecret: 'sim' });
  await new Promise((r) => app.server.listen(PORT, r));
}
async function shutdown() {
  app.prepareForShutdown();
  await sleep(50);
  app.io.close();
  await new Promise((r) => app.server.close(() => r()));
}

function mkClient(name) {
  const c = { name, token: null, pid: null, view: null, room: null, saves: null, online: true, code: null };
  const connect = () => {
    const s = Client(`http://localhost:${PORT}`, { transports: ['websocket'], forceNew: true, reconnectionDelay: 50, reconnectionDelayMax: 200, auth: (cb) => cb({ token: c.token || undefined, name }) });
    c.s = s;
    s.on('connect', async () => {
      const h = await call(c, 'hello', { name, token: c.token });
      c.token = h.token; c.pid = h.id;
      if (c.code) {
        let r = await call(c, 'room:join', { code: c.code });
        if (!r.ok && c.saves) r = await call(c, 'room:restore', { data: c.saves.data });
        if (!r.ok) note(`rejoin failed: ${r.error}`, findings.invariant);
      }
      c.ready = true;
    });
    s.on('room', (room) => { c.room = room; c.view = room.view; if (c.view) c.view.board = T.BOARD; });
    s.on('disconnect', () => { c.ready = false; });
    s.on('snapshot', (snap) => { c.saves = snap; });
  };
  c.connect = connect;
  connect();
  return c;
}
const call = (c, ev, payload) => new Promise((res) => c.s.timeout(4000).emit(ev, payload || {}, (err, r) => res(err ? { ok: false, error: 'timeout' } : r)));

// ---------- rule checks on the server's real state ----------
function checkInvariants(s, where) {
  const bad = (m) => note(`${m}`);
  const P = (id) => s.players.find((p) => p.id === id);
  for (const p of s.players) {
    if (!(p.money >= 0)) bad(`negative/NaN money (${where})`);
    if (p.bankrupt && Object.values(s.owner).includes(p.id)) bad('bankrupt player still owns property');
    if (p.pos < 0 || p.pos >= 32 || !Number.isInteger(p.pos)) bad('bad position');
  }
  for (const [i, o] of Object.entries(s.owner)) {
    if (!P(o)) bad('owner is not a player'); else if (P(o).bankrupt) bad('owner is bankrupt');
    if (!['prop', 'transit', 'utility'].includes(T.SPACES[i].type)) bad('owned space is not buyable');
  }
  const groups = {};
  T.SPACES.forEach((sp, i) => { if (sp.group) (groups[sp.group] = groups[sp.group] || []).push(i); });
  let houses = 0, hotels = 0;
  for (const [g, ids] of Object.entries(groups)) {
    const hs = ids.map((i) => s.houses[i] || 0);
    if (hs.some((h) => h > 0)) {
      const o = s.owner[ids[0]];
      if (!ids.every((i) => s.owner[i] === o)) bad('buildings on an incomplete set');
      if (ids.some((i) => s.mortgaged[i])) bad('buildings in a set with a mortgage');
      if (Math.max(...hs) - Math.min(...hs) > 1) bad('uneven building');
    }
    hs.forEach((h) => { if (h === 5) hotels++; else houses += h; if (h < 0 || h > 5) bad('house count out of range'); });
  }
  if (s.rules && s.rules.limited && (houses > 32 || hotels > 12)) bad('building supply exceeded');
  if (s.pot < 0) bad('negative pot');
  if (!s.over) {
    const t = s.turn;
    if (!t || !P(t.pid) || P(t.pid).bankrupt) bad('turn belongs to a missing/bankrupt player');
    if (t && t.stage === 'auction' && !s.auction) bad('auction stage without an auction');
    if (s.auction && t.stage !== 'auction') bad('auction running outside the auction stage');
    if (t && !['roll', 'rolled', 'buy', 'auction', 'end', 'landed'].includes(t.stage)) bad(`unknown stage ${t.stage}`);
    if (t && t.stage === 'landed') bad('stuck in the transient "landed" stage');
  }
  for (const d of s.debts) if (!P(d.pid) || P(d.pid).bankrupt) bad('debt owed by missing/bankrupt player');
  if (s.log.length > 60 || (s.cash && s.cash.length > 20)) bad('unbounded log');
}

function manageRules(v, i, pid) {
  const sp = v.board[i];
  const me = v.players.find((p) => p.id === pid);
  const h = v.houses[i] || 0;
  const set = sp.group ? v.board.map((b, j) => j).filter((j) => v.board[j].group === sp.group) : [i];
  const hs = set.map((j) => v.houses[j] || 0);
  const missing = set.filter((j) => v.owner[j] !== pid);
  const out = { build: null, sell: null, mortgage: null, unmortgage: null };
  if (sp.type === 'prop') {
    if (v.auction) out.build = 'auction';
    else if (missing.length) out.build = 'missing';
    else if (set.some((j) => v.mortgaged[j])) out.build = 'mortgaged';
    else if (h > Math.min(...hs)) out.build = 'uneven';
    else if (v.supply && h < 4 && v.supply.houses <= 0) out.build = 'no houses';
    else if (v.supply && h === 4 && v.supply.hotels <= 0) out.build = 'no hotels';
    else if (me.money < sp.house) out.build = 'cash';
    if (h > 0 && h < Math.max(...hs)) out.sell = 'uneven';
    else if (h === 5 && v.supply && v.supply.houses < 4) out.sell = 'no houses';
  }
  if (sp.group && hs.some((x) => x > 0)) out.mortgage = 'buildings';
  if (v.mortgaged[i] && me.money < Math.ceil(sp.price * 0.55)) out.unmortgage = 'cash';
  return out;
}
function tradeProblem(v, t, pid) {
  const P = (id) => v.players.find((p) => p.id === id);
  const builtSet = (i) => v.board[i].group && v.board.some((b, j) => b.group === v.board[i].group && v.houses[j] > 0);
  if (P(pid).money < t.get.money) return 'cash';
  if (P(t.from).money < t.give.money) return 'their cash';
  if (t.give.props.some((i) => v.owner[i] !== t.from) || t.get.props.some((i) => v.owner[i] !== pid)) return 'changed hands';
  if ([...t.give.props, ...t.get.props].some(builtSet)) return 'buildings';
  return null;
}

// ---------- what a player would press, judged only from their own view (like the real UI) ----------
function decide(c) {
  const v = c.view;
  if (!v || v.over || !c.online || !c.ready) return null;
  const me = v.players.find((p) => p.id === c.pid);
  if (!me || me.bankrupt) return null;
  const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === c.pid);
  const B = v.board;
  const setOf = (i) => B.map((b, j) => j).filter((j) => B[j].group && B[j].group === B[i].group);
  const t = v.turn;

  // 1) debts first
  const debt = v.debts.find((d) => d.pid === c.pid);
  if (debt) {
    if (me.money >= debt.amount) return { type: 'payDebt' };
    const built = mine.filter((i) => v.houses[i] > 0 && !manageRules(v, i, c.pid).sell);
    if (built.length && rnd() < 0.8) return { type: 'sell', space: pick(built) };
    const free = mine.filter((i) => !v.mortgaged[i] && !(B[i].group && setOf(i).some((j) => v.houses[j] > 0)));
    if (free.length) return { type: 'mortgage', space: pick(free) };
    if (v.myRaise + me.money < debt.amount || rnd() < 0.2) return { type: 'bankrupt' };
    return built.length ? { type: 'sell', space: pick(built) } : { type: 'bankrupt' };
  }
  // 2) answer trade offers
  const offer = v.trades.find((x) => x.to === c.pid);
  if (offer && rnd() < 0.6) return { type: rnd() < 0.45 && !tradeProblem(v, offer, c.pid) ? 'acceptTrade' : 'declineTrade', id: offer.id };
  const mineOut = v.trades.find((x) => x.from === c.pid);
  if (mineOut && rnd() < 0.05) return { type: 'declineTrade', id: mineOut.id }; // withdraw
  // 3) auctions (anyone)
  if (v.auction) {
    const a = v.auction;
    if (a.bidder === c.pid || (a.out || []).includes(c.pid)) return null;
    const r = rnd();
    const inc = pick([10, 10, 50, 100]);
    if (r < 0.4 && me.money >= a.high + inc) return { type: 'bid', amount: a.high + inc };
    if (r < 0.75) return { type: 'withdraw' };
    return null;
  }
  // 4) trades at any time (rarely)
  if (rnd() < 0.01) {
    const others = v.players.filter((p) => !p.bankrupt && p.id !== c.pid);
    const partner = others.length && pick(others);
    if (partner) {
      const tradable = (owner) => Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === owner && !(B[i].group && setOf(i).some((j) => v.houses[j] > 0)));
      const give = { money: rnd() < 0.5 ? Math.floor(rnd() * Math.min(me.money, 200)) : 0, props: tradable(c.pid).filter(() => rnd() < 0.3) };
      const get = { money: rnd() < 0.3 ? Math.floor(rnd() * 100) : 0, props: tradable(partner.id).filter(() => rnd() < 0.3) };
      if (give.money || give.props.length || get.money || get.props.length) return { type: 'propose', to: partner.id, give, get };
    }
  }
  if (v.debts.length) return null;
  if (!t || t.pid !== c.pid) return null;
  // 5) my turn
  if (t.stage === 'roll') {
    if (me.jail) {
      const r = rnd();
      if (me.jailCards && r < 0.5) return { type: 'useJailCard' };
      if (me.money >= v.jailFine && r < 0.3) return { type: 'payJail' };
    }
    return { type: 'roll', power: Math.round(rnd() * 1000) / 1000 };
  }
  if (t.stage === 'rolled') return rnd() < 0.9 ? { type: 'go' } : { wait: 21000, why: 'let the piece move by itself' };
  if (t.stage === 'buy') {
    const price = B[me.pos].price;
    return me.money >= price && rnd() < 0.7 ? { type: 'buy' } : { type: 'decline' };
  }
  if (t.stage === 'end') {
    const r = rnd();
    // what the property card's buttons offer: build if mine & < hotel, sell if houses, (un)mortgage
    if (r < 0.25 && mine.length) {
      const i = pick(mine);
      const sp = B[i];
      const why = manageRules(v, i, c.pid);
      const opts = [];
      if (sp.type === 'prop' && (v.houses[i] || 0) < 5 && !why.build) opts.push({ type: 'build', space: i });
      if (sp.type === 'prop' && v.houses[i] > 0 && !why.sell) opts.push({ type: 'sell', space: i });
      if (v.mortgaged[i] ? !why.unmortgage : !why.mortgage) opts.push(v.mortgaged[i] ? { type: 'unmortgage', space: i } : { type: 'mortgage', space: i });
      if (opts.length) return pick(opts);
    }
    // build sensibly on full sets
    if (r < 0.6) {
      const full = mine.filter((i) => B[i].type === 'prop' && setOf(i).every((j) => v.owner[j] === c.pid && !v.mortgaged[j]));
      const low = full.filter((i) => (v.houses[i] || 0) < 5 && !manageRules(v, i, c.pid).build);
      if (low.length && me.money > 300) return { type: 'build', space: pick(low) };
    }
    if (r < 0.65) {
      const m = mine.filter((i) => v.mortgaged[i] && me.money > B[i].price);
      if (m.length) return { type: 'unmortgage', space: pick(m) };
    }
    return { type: 'endTurn' };
  }
  return null;
}

async function main() {
  await boot();
  const names = ['Aftab', 'Joe', 'Kabir', 'Aziz'].slice(0, 4 - BOTS);
  const cs = names.map(mkClient);
  await sleep(200);
  const host = cs[0];
  const created = await call(host, 'room:create', { gameType: 'tycoon', isPublic: false });
  const code = created.code;
  cs.forEach((c) => { c.code = code; });
  for (const c of cs.slice(1)) await call(c, 'room:join', { code });
  for (let k = 0; k < BOTS; k++) await call(host, 'room:addBot', { level: ['hard', 'easy', 'normal'][k % 3] });
  for (const [key, value] of Object.entries({ length: LENGTH, cash: String(CASH), doubleGo: 'on', jailRent: 'off', auctions: 'on', supply: 'limited', pot: 'on' })) {
    const r = await call(host, 'room:settings', { option: { key, value } });
    if (!r.ok) findings.notes.push(`option ${key}=${value}: ${r.error}`);
  }
  const st = await call(host, 'room:start');
  if (!st.ok) throw new Error('start failed: ' + st.error);
  await sleep(100);

  const stats = { actions: 0, ok: 0, rejected: 0, jumps: 0, restarts: 0, disconnects: 0, chats: 0, types: {} };
  let idle = 0;
  let lastSig = '';
  let stalls = 0;
  let offline = null;
  for (let step = 0; step < MAX_STEPS; step++) {
    const g = app.rooms.get(code) && app.rooms.get(code).game;
    if (!g) { note('room vanished'); break; }
    if (g.over) break;
    checkInvariants(g, `step ${step}`);

    // scripted events
    if (step === RESTART_AT) {
      stats.restarts++;
      await shutdown();
      await sleep(150);
      await boot();
      for (let k = 0; k < 60 && !(app.rooms.get(code)); k++) await sleep(50);
      await sleep(300);
      if (!app.rooms.get(code)) { note('game NOT restored after restart'); break; }
      const g2 = app.rooms.get(code).game;
      if (g2.players.map((p) => p.money).join() !== g.players.map((p) => p.money).join()) note('restored game differs from before the restart');
      continue;
    }
    if (step % 700 === 350 && !offline) {
      // a player's phone drops off for a while (on their turn if possible)
      offline = cs.find((c) => c.pid === g.turn.pid) || pick(cs.slice(1));
      if (offline) { offline.online = false; offline.s.disconnect(); stats.disconnects++; offline.back = step + 40; }
    }
    if (offline && step >= offline.back) { offline.online = true; offline.s.connect(); offline = null; await sleep(120); }
    if (step % 97 === 13) { await call(pick(cs.filter((c) => c.online)), 'chat', { text: 'gg ' + step }); stats.chats++; }

    // let every player who has something to press do it, in random order
    let acted = false;
    for (const c of [...cs].sort(() => rnd() - 0.5)) {
      const a = decide(c);
      if (!a) continue;
      if (a.wait) { offset += a.wait; stats.jumps++; await sleep(1150); acted = true; break; }
      stats.actions++;
      stats.types[a.type] = (stats.types[a.type] || 0) + 1;
      const r = await call(c, 'game:action', a);
      if (r.ok) stats.ok++; else { stats.rejected++; note(`${a.type}: ${r.error}`, findings.rejections); if (/hello/.test(r.error) && findings.notes.length < 12) findings.notes.push(`hello-first at step ${step} by ${c.name} connected=${c.s.connected} ready=${c.ready} online=${c.online}`); }
      acted = true;
      await sleep(6);
      break;
    }
    if (!acted) {
      // nobody can act: time passes (auctions run out, AI players think, away players get skipped)
      idle++;
      const sig = JSON.stringify([g.turn, g.auction, g.debts, g.players.map((p) => [p.money, p.pos])]);
      if (sig === lastSig) stalls++; else stalls = 0;
      lastSig = sig;
      if (stalls > 30) { note(`STALL: nothing changes (stage ${g.turn.stage}, debts ${g.debts.length}, auction ${!!g.auction}, turn ${g.turn.pid})`); break; }
      offset += BOTS ? 3500 : 13000;
      stats.jumps++;
      await sleep(BOTS ? 1100 : 1100);
    }
  }
  const g = app.rooms.get(code) && app.rooms.get(code).game;
  const result = g ? { over: !!g.over, winner: g.winner && (g.names[g.winner] || g.winner), turns: g.logSeq, rounds: g.round, overtime: !!g.overtime, why: g.log.slice(-1)[0] && g.log.slice(-1)[0].text,
    money: g.players.map((p) => (p.bankrupt ? 'out' : p.money)), totalCash: g.players.reduce((a, p) => a + p.money, 0) } : null;
  // client-side sanity: every human ended with the same final view
  const views = cs.map((c) => c.view && c.view.over);
  if (g && g.over && views.some((x) => !x)) note('a client never saw the game end');
  console.log = origLog;
  origLog(JSON.stringify({ seed: SEED, bots: BOTS, length: LENGTH, result, stats, serverErrors: findings.serverErrors.slice(0, 5), invariants: [...findings.invariant], rejections: [...findings.rejections].sort((a, b) => b[1] - a[1]), notes: findings.notes }, null, 1));
  cs.forEach((c) => c.s.close());
  app.io.close();
  app.server.close();
  setTimeout(() => process.exit(0), 100);
}
main().catch((e) => { origErr('SIM FAILED', e); process.exit(1); });
