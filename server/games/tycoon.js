'use strict';
const { d6, shuffle, assert, GameError } = require('./util');

// The 6ix Tycoon: an original property-trading board game set in Toronto, with streets named after the crew. Roll, buy, collect rent, build,
// trade and auction; the website is the bank. Knockout: last player standing wins
// (or the richest player when the host sets a time limit).

const GROUPS = {
  brown: { color: '#9c6644', house: 50 }, sky: { color: '#3fc5f0', house: 50 },
  pink: { color: '#ff4fa3', house: 100 }, orange: { color: '#ff9f1c', house: 100 },
  red: { color: '#ef233c', house: 150 }, yellow: { color: '#ffd23f', house: 150 },
  green: { color: '#06d6a0', house: 200 }, navy: { color: '#3a5bff', house: 200 },
};

const SPACES = [
  { type: 'start', name: 'Payday', icon: '💰' },
  { type: 'prop', name: 'Thorncliffe Park', group: 'brown', price: 60 },
  { type: 'card', name: 'Surprise!', icon: '🎁' },
  { type: 'prop', name: 'Flemingdon Park', group: 'brown', price: 60 },
  { type: 'tax', name: 'Land Transfer Tax', icon: '🧾', amount: 100 },
  { type: 'transit', name: 'Union Station', icon: '🚉', price: 200 },
  { type: 'prop', name: 'Kensington Market', group: 'sky', price: 100 },
  { type: 'prop', name: 'Danforth Avenue', group: 'sky', price: 120 },
  { type: 'jail', name: 'The Don Jail', icon: '🚔' },
  { type: 'prop', name: 'Aakif Avenue', group: 'pink', price: 140 },
  { type: 'utility', name: 'Toronto Hydro', icon: '⚡', price: 150 },
  { type: 'prop', name: 'Kabir Crescent', group: 'pink', price: 140 },
  { type: 'prop', name: 'Aziz Boulevard', group: 'pink', price: 160 },
  { type: 'transit', name: 'The M4 Express', icon: '🚄', price: 200 },
  { type: 'prop', name: 'High Park', group: 'orange', price: 180 },
  { type: 'prop', name: 'Queen Street West', group: 'orange', price: 200 },
  { type: 'free', name: 'Tims Run', icon: '☕' },
  { type: 'prop', name: 'Distillery District', group: 'red', price: 220 },
  { type: 'card', name: 'Surprise!', icon: '🎁' },
  { type: 'prop', name: 'Yonge-Dundas Square', group: 'red', price: 220 },
  { type: 'prop', name: 'Harbourfront', group: 'red', price: 240 },
  { type: 'transit', name: 'Billy Bishop Airport', icon: '🛩️', price: 200 },
  { type: 'prop', name: 'Eaton Centre', group: 'yellow', price: 260 },
  { type: 'prop', name: 'CN Tower', group: 'yellow', price: 280 },
  { type: 'gotojail', name: '401 Speed Trap', icon: '🚨' },
  { type: 'prop', name: 'Yorkville', group: 'green', price: 300 },
  { type: 'prop', name: 'Aftab Tower', group: 'green', price: 320 },
  { type: 'utility', name: 'Lake Ontario Water', icon: '💧', price: 150 },
  { type: 'transit', name: 'Pearson Airport', icon: '✈️', price: 200 },
  { type: 'prop', name: 'FGTA Centre Court', group: 'navy', price: 350 },
  { type: 'card', name: 'Surprise!', icon: '🎁' },
  { type: 'prop', name: 'The Bridle Path', group: 'navy', price: 400 },
];
const N = SPACES.length;
// The living board (Finance, with the business cycle): in an expansion 8 pop-up lots open beside the board
// (40 spaces), in a recession 5 spaces close (27). Coloured streets, transit, utilities and the corners
// never change. Positions stay space ids; movement follows the open ring.
const POPUPS = [
  { host: 3, name: 'Night Market', price: 100, rent: 30 }, { host: 6, name: 'Food Truck Row', price: 110, rent: 34 },
  { host: 11, name: 'Pop-up Patio', price: 120, rent: 38 }, { host: 14, name: 'Film Shoot', price: 130, rent: 42 },
  { host: 19, name: 'Rooftop Bar', price: 140, rent: 46 }, { host: 22, name: 'Crypto Kiosk', price: 150, rent: 50 },
  { host: 27, name: 'Tech Meetup Loft', price: 160, rent: 54 }, { host: 30, name: 'Condo Pre-sale', price: 170, rent: 58 },
].map((x, j) => ({ ...x, id: N + j, type: 'popup', icon: '🎪' }));
const CLOSABLE = [2, 4, 16, 18, 30]; // Surprise x3, Land Transfer Tax, Tims Run
const BASE_RING = SPACES.map((_, i) => i);
const spaceOf = (i) => (i < N ? SPACES[i] : POPUPS[i - N]);
const ringOf = (s) => (s && s.ring) || BASE_RING;
function ringFor(size) {
  if (size === 'small') return BASE_RING.filter((i) => !CLOSABLE.includes(i));
  if (size === 'big') return BASE_RING.flatMap((i) => [i, ...POPUPS.filter((x) => x.host === i).map((x) => x.id)]);
  return BASE_RING;
}
// the space k steps from pos along the open ring (a piece on a space that just closed counts from the one before)
function stepFrom(s, pos, k) {
  const r = ringOf(s); const L = r.length;
  let at = r.indexOf(pos);
  if (at < 0) { const base = pos >= N ? POPUPS[pos - N].host : pos; for (let j = 0; j < N && at < 0; j++) at = r.indexOf((base - j + N) % N); }
  return r[(((at + k) % L) + L) % L];
}
function ringDist(s, from, to) {
  const r = ringOf(s); const a = r.indexOf(from); const b = r.indexOf(to);
  if (b < 0) return -1;
  if (a < 0) return ringDist(s, stepFrom(s, from, 0), to);
  return (b - a + r.length) % r.length;
}
const JAIL = 8;
const START_PAY = 200;
const JAIL_FINE = 50;
const AUCTION_MS = 12000;
const BID_EXTEND_MS = 7000;
const COLORS = ['#ff595e', '#ffca3a', '#8ac926', '#1982c4', '#c77dff', '#ff924c', '#2ec4b6', '#f15bb5'];

// The deck lives in its own easy-to-edit file. Hosts can add their own cards per game in the lobby.
const CARDS = require('./tycoon-cards');

// Custom cards typed by the host, one per line:  text | effect
// effects: +50, -50, each +20 (everyone pays you), each -20 (you pay everyone), jail, back 3,
// go <space name>. With no "| effect", a dollar amount in the text is used ("pay" or "lose" makes it a cost).
function parseCustomCards(text) {
  const out = [];
  for (const raw of String(text || '').split('\n')) {
    const line = raw.trim();
    if (!line) continue;
    const [msg, eff = ''] = line.split('|').map((x) => x.trim());
    if (!msg) continue;
    const e = eff.toLowerCase();
    let fx = {};
    let m;
    if ((m = e.match(/^each\s*([+-])\s*\$?(\d+)/))) fx = m[1] === '+' ? { collectEach: Math.min(500, +m[2]) } : { payEach: Math.min(500, +m[2]) };
    else if ((m = e.match(/^([+-])\s*\$?(\d+)/))) fx = { money: (m[1] === '+' ? 1 : -1) * Math.min(2000, +m[2]) };
    else if (e === 'jail') fx = { jail: true };
    else if (e === 'none') fx = {};
    else if ((m = e.match(/^back\s*(\d+)/))) fx = { back: Math.max(1, Math.min(12, +m[1])) };
    else if ((m = e.match(/^go\s+(.+)/))) {
      const want = m[1].trim();
      const i = SPACES.findIndex((sp) => sp.name.toLowerCase() === want) >= 0 ? SPACES.findIndex((sp) => sp.name.toLowerCase() === want) : SPACES.findIndex((sp) => sp.name.toLowerCase().includes(want));
      if (i >= 0) fx = { moveTo: i };
    } else if (!eff && (m = msg.match(/\$\s?(\d+)|(\d+)\s?\$/))) {
      const amount = Math.min(2000, Number(m[1] || m[2]));
      fx = { money: /\b(pay|lose|lost|owe|fine)\b/i.test(msg) ? -amount : amount };
    }
    out.push({ text: msg.slice(0, 160), fx, custom: true });
    if (out.length >= 60) break;
  }
  return out;
}
const JAIL_CARD = CARDS.findIndex((c) => c.fx.jailCard);
const jailCardIndex = (s) => { const k = (s.cards || CARDS).findIndex((c) => c.fx.jailCard); return k >= 0 ? k : JAIL_CARD; };

const options = [
  { key: 'edition', label: 'Edition', default: 'classic', choices: [
    { value: 'classic', label: 'Classic' },
    { value: 'finance', label: '6ix Finance Bro Edition: stocks, loans and a boom-and-bust economy' },
  ] },
  { key: 'economy', label: 'Economy', default: 'cycle', showIf: { edition: 'finance' }, choices: [
    { value: 'cycle', label: 'Business cycle: booms and recessions move rates and demand (announced a round ahead)' },
    { value: 'steady', label: 'Steady: a fixed 10% bank rate, no cycle' },
  ] },
  { key: 'livingBoard', label: 'Living board', default: 'on', showIf: { edition: 'finance', economy: 'cycle' }, choices: [
    { value: 'on', label: 'On: booms open 8 pop-up lots (40 spaces), recessions close 5 (27)' },
    { value: 'off', label: 'Off: always 32 spaces' },
  ] },
  { key: 'buyouts', label: 'Buyout offers', default: 'off', showIf: { edition: 'finance' }, choices: [
    { value: 'off', label: 'Off' },
    { value: 'on', label: 'On: once a round, offer 150%+ of value for a street; refusing costs the owner 10% (into the pot)' },
  ] },
  { key: 'transitSets', label: 'Transit sets', default: 'off', choices: [
    { value: 'off', label: 'Off: transit rent grows with how many of the 4 stops you own' },
    { value: 'on', label: 'On: Airports (Billy Bishop + Pearson) and Rail (Union + M4) are 2-stop sets you can upgrade' },
  ] },
  { key: 'inflation', label: 'Inflation & property tax', default: 'off', choices: [
    { value: 'off', label: 'Off' },
    { value: 'on', label: 'On: every Payday creates money, so rents and building costs creep up; unbuilt expensive streets pay 2% tax at Payday' },
  ] },
  { key: 'shorts', label: 'Short selling', default: 'off', showIf: { edition: 'finance' }, choices: [
    { value: 'off', label: 'Off' },
    { value: 'on', label: 'On: bet against a listed set (at most 2 a set, 4 in all, with a margin call)' },
  ] },
  { key: 'fireSale', label: 'Bankrupt to the bank', default: 'bank', choices: [
    { value: 'auction', label: 'Fire sale: their streets are auctioned one by one' },
    { value: 'bank', label: 'Their streets simply go back on sale' },
  ] },
  { key: 'deckMode', label: 'Surprise deck', default: 'mix', choices: [
    { value: 'mix', label: 'Standard cards + your own' }, { value: 'custom', label: 'Only your own cards' },
  ] },
  { key: 'customCards', label: 'Your own Surprise cards', type: 'text', maxLength: 4000,
    placeholder: 'One per line:  card text | effect\nYara Yara UNC stole your court | -50\nUmair gave you a lift in his Prius | +50\nAziz is late again | each +10\nCaught speeding on the 401 | jail' },
  { key: 'length', label: 'Game length', default: 'knockout', choices: [
    { value: 'knockout', label: 'Knockout: last player standing' },
    { value: 30, label: '30 minutes, then richest wins' },
    { value: 60, label: '60 minutes, then richest wins' },
    { value: 90, label: '90 minutes, then richest wins' },
  ] },
  { key: 'cash', label: 'Starting cash', default: 1500, choices: [
    { value: 1000, label: '$1,000 (fast & brutal)' }, { value: 1500, label: '$1,500' }, { value: 2000, label: '$2,000 (long game)' },
  ] },
  { key: 'pot', label: 'Tims Run pot', default: 'on', choices: [
    { value: 'on', label: 'On: taxes & fines pile up for whoever lands there' }, { value: 'off', label: 'Off' },
  ] },
  { key: 'doubleGo', label: 'Land exactly on Payday', default: 'on', choices: [
    { value: 'on', label: 'Double pay: $400' }, { value: 'off', label: 'Normal: $200' },
  ] },
  { key: 'jailRent', label: 'Rent while in Jail', default: 'on', choices: [
    { value: 'on', label: 'Owners in Jail still collect rent' }, { value: 'off', label: 'No rent while in Jail' },
  ] },
  { key: 'overtime', label: 'Overtime (knockout games)', default: 'on', showIf: { length: 'knockout' }, choices: [
    { value: 'on', label: 'On: a long stalemate turns up the heat' }, { value: 'off', label: 'Off: play until someone goes bankrupt, however long' },
  ] },
  { key: 'overtimeRounds', label: 'Overtime starts after', default: 25, showIf: { length: 'knockout', overtime: 'on' }, choices: [
    { value: 10, label: '10 rounds with nobody going broke' }, { value: 15, label: '15 rounds with nobody going broke' }, { value: 25, label: '25 rounds with nobody going broke' }, { value: 40, label: '40 rounds with nobody going broke' },
  ] },
  { key: 'overtimePayday', label: 'Payday in overtime', default: 'none', showIf: { length: 'knockout', overtime: 'on' }, choices: [
    { value: 'none', label: 'Closed: no money for passing Payday' }, { value: 'half', label: 'Half: $100 for passing Payday' }, { value: 'full', label: 'Normal: still $200 for passing Payday' },
  ] },
  { key: 'overtimeRent', label: 'Rent in overtime', default: 2, showIf: { length: 'knockout', overtime: 'on' }, choices: [
    { value: 1.5, label: '× 1.5' }, { value: 2, label: '× 2 (double)' }, { value: 3, label: '× 3 (triple)' },
  ] },
  { key: 'auctions', label: 'Auctions', default: 'on', choices: [
    { value: 'on', label: 'On: skipped streets go to auction' }, { value: 'off', label: 'Off: skipped streets stay unsold' },
  ] },
  { key: 'supply', label: 'Bank building supply', default: 'limited', choices: [
    { value: 'limited', label: 'Limited: 32 houses, 12 hotels' }, { value: 'unlimited', label: 'Unlimited' },
  ] },
];
const HOUSE_SUPPLY = 32;
const HOTEL_SUPPLY = 12;
const GO_WAIT_MS = 20000; // the roller has this long to press GO before the piece moves by itself
const AWAY_GRACE_MS = 60000; // a disconnected player's turn waits this long before it's skipped
// Knockout games can stall forever once everything is bought and built: Payday keeps adding cash and
// nothing takes it out. After this many full rounds with no bankruptcy (and every street owned),
// Overtime starts: Payday and the pot close and rents double, so the game heads for a finish.
const OVERTIME_ROUNDS = 25;
const overtimeRule = (s, key, fallback) => (s.rules && s.rules[key] != null ? s.rules[key] : fallback);
// What passing Payday pays right now (overtime can close it, halve it, or leave it alone).
const paydayAmount = (s) => (!s.overtime ? START_PAY : { none: 0, half: START_PAY / 2, full: START_PAY }[overtimeRule(s, 'overtimePayday', 'none')]);

// ---------- money & property helpers ----------
const groupSpaces = (g) => SPACES.map((sp, i) => (sp.group === g ? i : -1)).filter((i) => i >= 0);
const buyable = (i) => ['prop', 'transit', 'utility'].includes(SPACES[i].type);
const P = (s, id) => s.players.find((p) => p.id === id);
const nm = (s, id) => s.names[id] || 'Someone';
const money = (n) => `$${n.toLocaleString('en-US')}`;

// ---------- 6ix Finance Bro Edition: market rent ----------
// Every colour set, the transit lines and the utilities are markets. Each has a demand index (x0.5 to x2.0)
// that multiplies its rent and moves the value of its streets. Demand follows what players do (buying and
// selling shares), where the pieces are heading (forecast traffic, so a crowded Jail heats up the sets just
// past it), and how built-up a set is; every round it drifts back towards normal. Anyone can buy shares in
// any market: each share takes a cut of every rent paid there, out of the owner's pocket, so investing in a
// leader's set is a real way to catch up. Players can also borrow from the bank (fair) or the loan shark
// (fast, brutal), and fully mortgaged streets still charge rent: the bank collects it into the pot.
const MARKETS = [...Object.keys(GROUPS), 'transit', 'utility'];
const marketOf = (i) => SPACES[i].group || (SPACES[i].type === 'transit' || SPACES[i].type === 'utility' ? SPACES[i].type : null);
const marketSpaces = (k) => SPACES.map((sp, i) => (marketOf(i) === k ? i : -1)).filter((i) => i >= 0);
const FIN = {
  maxShares: 5, // per market, all players together
  perPlayerSet: 3, perPlayerTotal: 10, // nobody corners a set or the market
  privateCost: 1.05, // going private costs 105% of the set's value
  ipoShares: 3, // the owner gets the money for the first 3 shares sold
  priceStep: 1.15, // each share already sold makes the next 15% dearer
  ipoMs: 20000, // time to decide public or private (then it goes public)
  cutSafe: 0.08, cutStretched: 0.1, cutDistressed: 0.12, cutCap: 0.5,
  rentCut: 0.08, // each share takes 8% of every rent paid in its market, out of the owner's rent
  minD: 0.6, maxD: 2.0,
  rentPremium: 1.25, // higher stakes than Classic, so the money moving to investors doesn't stall the game
  revert: 0.1, // each round demand moves 10% of the way back to x1.0
  flowK: 0.03, // demand change per share bought (or sold) this round
  trafficK: 0.03, trafficBase: 0.94, // market squares get about 94% of the board-average traffic (measured over 200 bot games) // demand change per unit of above/below-average forecast traffic (steady state: about ±45% at most)
  priceRounds: 3, // a share is priced at the dividends it's expected to pay over the next 3 rounds
  nudge: 0.02, // instant demand move per share traded
  transferTax: 0.05, tradeNudge: 0.05, dealPcts: [10, 20, 30, 50], dealRounds: [3, 5, 8],
  buyoutMin: 1.5, buyoutFee: 0.1, buyoutMs: 25000, // trades: 5% land transfer tax on streets received; a sale moves its set's demand by up to 5%
  spread: 0.9,
  bankRate: 0.1, bankTurns: 12, bankShare: 0.5,
  sharkRate: 0.3, sharkTurns: 8, sharkAmounts: [200, 400],
};
// The business cycle: Expansion -> Boom -> Slowdown -> Recession, a few rounds each. Each phase sets the bank
// rate (the central bank raises it in a boom and cuts it in a recession), nudges demand on every set, and
// moves investor mood (share prices). The next phase is announced a round ahead with an honest probability,
// and the forecast can miss (the current phase then runs on). Over a full cycle the drifts cancel out.
const ECON = {
  expansion: { label: 'Expansion', rate: 0.1, drift: 0.01, mood: 1.05, next: 'boom', why: 'Expansion: spending is up, so every set heats up a little.', signalTo: { boom: 'land is selling fast, a Boom and a rate hike are coming', slowdown: 'growth is stalling, a Slowdown is coming' } },
  boom: { label: 'Boom', rate: 0.15, drift: 0.025, mood: 1.1, next: 'slowdown', why: 'Boom: money is everywhere and demand runs hot.', signalTo: { slowdown: 'the boom is cooling, a Slowdown is coming' } },
  slowdown: { label: 'Slowdown', rate: 0.1, drift: -0.01, mood: 0.95, next: 'recession', why: 'Slowdown: spending is cooling across the board.', signalTo: { recession: 'activity is falling, a Recession and rate cuts are coming', expansion: 'activity is picking up, a new Expansion is coming' } },
  recession: { label: 'Recession', rate: 0.05, drift: -0.025, mood: 0.9, next: 'expansion', why: 'Recession: everyone is tightening their belts, so demand sags.', signalTo: { expansion: 'recovery signs, an Expansion is coming' } },
};
const ECON_SPREAD = { safe: 0, stretched: 0.02, distressed: 0.04 }; // riskier borrowers pay a little more (the shark doesn't care)
function initEcon(mode) {
  if (mode === 'steady') return { mode: 'steady', phase: null, left: 0, fc: null, shock: 0 };
  // every game opens in an Expansion (the land rush); what follows depends on how players play
  return { mode: 'cycle', phase: 'expansion', age: 0, hist: [], fc: null, shock: 0 };
}
const econOn = (s) => !!(s.fin && s.fin.econ && s.fin.econ.mode === 'cycle');
const baseRate = (s) => Math.max(0.02, (econOn(s) ? ECON[s.fin.econ.phase].rate : FIN.bankRate) + ((s.fin && s.fin.econ && s.fin.econ.shock) || 0));
const bankRateFor = (s, pid) => Math.round((baseRate(s) + ECON_SPREAD[riskOf(s, pid)]) * 1000) / 1000;
const econMood = (s) => (econOn(s) ? ECON[s.fin.econ.phase].mood : 1);
// one round of the cycle: count down, announce the next phase a round ahead, then move (or miss)
// The cycle follows what players do. Activity is the money changing hands each round (rent, purchases,
// building, loans, trades; not Payday). Growth compares the last two rounds with the three before.
// Land selling fast and growth running hot tips Expansion into a Boom, and the central bank hikes to cool
// it; growth fading turns it into a Slowdown, and falling activity into a Recession with cheap money,
// until activity picks up again. What's signalled next comes from the same numbers.
const GROWTH_HOT = 0.12; const GROWTH_COLD = -0.08; const GROWTH_RECOVER = 0.05;
function econStats(s) {
  const e = (s.fin && s.fin.econ) || {}; const h = e.hist || [];
  const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
  const g = h.length >= 5 ? (avg(h.slice(-2)) / Math.max(1, avg(h.slice(-5, -2)))) - 1 : 0;
  const lots = SPACES.map((_, i) => i).filter(buyable);
  return { g: Math.round(g * 1000) / 1000, util: lots.filter((i) => s.owner[i]).length / lots.length };
}
const sizeFor = (phase) => ({ expansion: 'big', boom: 'big', slowdown: 'normal', recession: 'small' }[phase]);
function econRound(s) {
  if (!econOn(s)) return 0;
  const e = s.fin.econ;
  (e.hist || (e.hist = [])).push(s.fin.act || 0);
  if (e.hist.length > 8) e.hist.shift();
  s.fin.act = 0;
  const { g, util } = econStats(s);
  e.growth = g; e.age = (e.age || 0) + 1;
  e.up = g >= GROWTH_HOT ? (e.up || 0) + 1 : 0;
  e.down = g <= GROWTH_COLD ? (e.down || 0) + 1 : 0;
  e.rec = g >= GROWTH_RECOVER ? (e.rec || 0) + 1 : 0;
  const ph = e.phase;
  let to = null;
  if (ph === 'expansion') { if (e.up >= 2 && util >= 0.5) to = 'boom'; else if (e.down >= 2) to = 'slowdown'; }
  else if (ph === 'boom') { if ((e.age >= 2 && g < 0.03) || e.age >= 6) to = 'slowdown'; }
  else if (ph === 'slowdown') { if (e.down >= 2) to = 'recession'; else if (e.up >= 2) to = 'expansion'; else if (e.age >= 5) to = g < 0.03 ? 'recession' : 'expansion'; }
  else if (ph === 'recession') { if (e.rec >= 2 || e.age >= 5) to = 'expansion'; }
  if (to) {
    e.phase = to; e.age = 0; e.shock = 0; e.fc = null; e.up = 0; e.down = 0; e.rec = 0;
    const why = { boom: 'land is selling fast and growth is running hot', slowdown: 'growth is fading', recession: 'activity is falling', expansion: 'activity is picking up' }[to];
    log(s, `${to === 'boom' || to === 'expansion' ? '📈' : '📉'} ${ECON[to].label}: ${why} (growth ${g >= 0 ? '+' : ''}${Math.round(g * 100)}%). The bank rate is now ${Math.round(baseRate(s) * 100)}%.`);
    if (s.rules && s.rules.livingBoard) resizeBoard(s, sizeFor(to));
  } else {
    // what the numbers point to next, and how strongly
    const near = (x, lim) => Math.min(0.85, 0.55 + Math.abs(x - lim) * 1.5);
    let fc = null;
    if (ph === 'expansion') { if (e.up === 1 && util >= 0.5) fc = { to: 'boom', p: near(g, GROWTH_HOT) }; else if (e.down === 1) fc = { to: 'slowdown', p: near(g, GROWTH_COLD) }; }
    else if (ph === 'boom') { if (g < 0.08 || e.age >= 5) fc = { to: 'slowdown', p: e.age >= 5 ? 0.85 : near(g, 0.08) }; }
    else if (ph === 'slowdown') { if (e.down === 1) fc = { to: 'recession', p: near(g, GROWTH_COLD) }; else if (e.up === 1) fc = { to: 'expansion', p: near(g, GROWTH_HOT) }; else if (e.age >= 4) fc = { to: g < 0.03 ? 'recession' : 'expansion', p: 0.7 }; }
    else if (ph === 'recession') { if (e.rec === 1 || e.age >= 4) fc = { to: 'expansion', p: e.age >= 4 ? 0.85 : near(g, GROWTH_RECOVER) }; }
    if (fc && (!e.fc || e.fc.to !== fc.to)) log(s, `🏦 Growth ${g >= 0 ? '+' : ''}${Math.round(g * 100)}%: ${ECON[ph].signalTo[fc.to]} (${Math.round(fc.p * 100)}% likely next round).`);
    e.fc = fc;
  }
  return ECON[e.phase].drift;
}
const FIN_CARDS = [
  { text: 'The CRA froze the richest player\'s best street. Its rent goes to the pot for a round.', fx: { seize: true } },
  { text: 'Tax audit! Pay 10% of your cash into the pot.', fx: { audit: 0.1 } },
  { text: 'Surprise rate cut! Bank loans are 3 points cheaper until the economy changes phase.', fx: { rateShock: -0.03 } },
  { text: 'Surprise rate hike! Bank loans are 3 points dearer until the economy changes phase.', fx: { rateShock: 0.03 } },
  { text: 'Government bailout: the poorest player gets $150.', fx: { bailout: 150 } },
  { text: 'Dividend day: the bank pays every shareholder $10 a share.', fx: { dividendDay: 10 } },
];
function initFin() {
  const stocks = {};
  for (const k of MARKETS) {
    const sp = marketSpaces(k);
    const start = Math.round(sp.reduce((a, i) => a + SPACES[i].price, 0) / sp.length / 10);
    // colour sets list only when completed and taken public; transit and utilities trade from the start
    const open = k === 'transit' || k === 'utility';
    stocks[k] = { start, price: start, demand: 1, flow: 0, holders: {}, hist: [1], status: open ? 'public' : 'none', ipoLeft: open ? 0 : FIN.ipoShares, ipoOwner: null };
  }
  return { stocks, loans: {}, seized: null, paid: {}, earned: {}, realised: {}, ipo: null, econ: initEcon('cycle') };
}
// Games saved by an older version (station-only shares, or markets without the public/private status)
// are brought up to date when they're loaded: loans and cash carry over, the share market starts afresh.
function upgradeFin(s) {
  if (!s || !s.fin) return;
  const fresh = initFin();
  const old = s.fin.stocks || {};
  const stocks = {};
  for (const k of MARKETS) {
    const o = old[k];
    stocks[k] = o && o.status ? o : { ...fresh.stocks[k], holders: o && o.holders ? o.holders : {}, demand: o && o.demand ? o.demand : 1 };
    if (!stocks[k].status) stocks[k].status = fresh.stocks[k].status;
  }
  // a colour set that was already complete counts as public, so its shares keep paying
  for (const k of Object.keys(GROUPS)) if (!(old[k] && old[k].status) && marketSpaces(k).every((i) => s.owner[i] && s.owner[i] === s.owner[marketSpaces(k)[0]])) { stocks[k].status = 'public'; stocks[k].ipoOwner = s.owner[marketSpaces(k)[0]]; }
  s.fin.stocks = stocks;
  s.fin.paid = s.fin.paid || {}; s.fin.earned = s.fin.earned || {}; s.fin.loans = s.fin.loans || {}; s.fin.realised = s.fin.realised || {};
  if (!s.fin.econ) s.fin.econ = initEcon('steady'); // games from before the cycle keep the fixed rate
  if (s.fin.ipo === undefined) s.fin.ipo = null;
  for (const k of MARKETS) if (s.fin.stocks[k].price == null) setDemand(s.fin.stocks[k], s.fin.stocks[k].demand || 1);
}
const demandOf = (s, i) => (s.fin && marketOf(i) ? s.fin.stocks[marketOf(i)].demand : 1);
// a street's value floats with demand; mortgages pay on today's value (within limits, so it can't be farmed)
const valueOf = (s, i) => Math.round(SPACES[i].price * demandOf(s, i));
const mortgageValue = (s, i) => Math.round((SPACES[i].price / 2) * Math.min(1.5, demandOf(s, i)));
const unmortgageCost = (s, i) => (s.fin && s.fin.mort && s.fin.mort[i] ? s.fin.mort[i].principal : Math.ceil(SPACES[i].price * 0.55 * Math.max(0.8, demandOf(s, i))));
// what each player paid for the shares they still hold, and the dividends they've collected
const addPaid = (s, pid, k, x) => { const m = s.fin.paid || (s.fin.paid = {}); const mine = m[pid] || (m[pid] = {}); mine[k] = Math.max(0, (mine[k] || 0) + x); };
const addEarned = (s, pid, x) => { const m = s.fin.earned || (s.fin.earned = {}); m[pid] = (m[pid] || 0) + x; };
const sharesOut = (st) => Object.values(st.holders).reduce((a, b) => a + b, 0);
const sellValue = (st) => Math.floor(st.price * FIN.spread);
function setDemand(st, d) {
  st.demand = Math.round(Math.max(FIN.minD, Math.min(FIN.maxD, d)) * 1000) / 1000;
  st.price = Math.round(st.start * st.demand * 100) / 100;
}
// ---------- the economist's tools (Finance) ----------
// Orders: buying shares, bonds or funds on someone else's turn puts in an order that fills at the end of
// the round (at that moment's price), so there's no race to tap first.
let FILLING = false;
const ORDER_TYPES = ['buyShares', 'buyBond', 'buyFund'];
const ORDER_MAX = 3;
function queueOrder(s, pid, act) {
  const mine = (s.fin.orders || []).filter((o) => o.pid === pid);
  assert(mine.length < ORDER_MAX, `At most ${ORDER_MAX} orders waiting at a time.`);
  (s.fin.orders || (s.fin.orders = [])).push({ id: (s.fin.orderSeq = (s.fin.orderSeq || 0) + 1), pid, act: { type: act.type, market: act.market, n: act.n, target: act.target } });
}
function fillOrders(s) {
  const orders = s.fin.orders || [];
  s.fin.orders = [];
  FILLING = true;
  try {
    for (const o of orders) {
      if (!P(s, o.pid) || P(s, o.pid).bankrupt) continue;
      try { finAction(s, o.pid, o.act); } catch (e) { if (!(e instanceof GameError)) throw e; log(s, `📋 ${nm(s, o.pid)}'s order didn't fill: ${e.message}`); }
    }
  } finally { FILLING = false; }
}
// Government bonds: $100 each, at most 10. Each locks in today's yield (the bank rate less 3 points) and pays
// it at every Payday. The resale price moves against the rate: bought when rates are high, they gain
// when the central bank cuts.
const BOND = { face: 100, max: 10, under: 0.03, fee: 0.02 };
const bondYield = (s) => Math.max(0.01, Math.round((baseRate(s) - BOND.under) * 1000) / 1000);
const bondPrice = (s, c) => Math.round(Math.max(60, Math.min(180, BOND.face * c / bondYield(s))));
const bondsOf = (s, pid) => ((s.fin && s.fin.bonds) || {})[pid] || [];
const bondUnits = (s, pid) => bondsOf(s, pid).reduce((a, x) => a + x.n, 0);
const bondsValue = (s, pid) => bondsOf(s, pid).reduce((a, x) => a + x.n * bondPrice(s, x.c), 0);
const bondCoupon = (s, pid) => Math.round(bondsOf(s, pid).reduce((a, x) => a + x.n * BOND.face * x.c, 0));
// Mortgages (Finance): the street keeps earning, you pay interest at every Payday. A mortgage is secured,
// so it's cheaper than a bank loan: variable follows the bank rate less 3 points, fixed locks today's rate
// less 2 points until you pay it off.
const mortOf = (s, i) => (s.fin && s.fin.mort && s.fin.mort[i]) || null;
const mortRate = (s, m) => (m.kind === 'fixed' ? m.rate : Math.max(0.02, Math.round((baseRate(s) - 0.03) * 1000) / 1000));
// Stakes: sell 25% of a street's rent to the bank for cash (up to 50%), and buy it back later at the
// street's value then. You keep earning, just less; no interest to pay.
const stakeOf = (s, i) => (s.fin && s.fin.stakes && s.fin.stakes[i]) || 0;
const stakeCash = (s, i) => Math.floor(0.25 * valueOf(s, i) * 0.9);
const stakeBack = (s, i) => Math.ceil(0.25 * valueOf(s, i));
// Player funds: track a rival's wealth. A unit costs 1% of their net worth (at least $5) and moves with it;
// selling costs 3%. Nobody can buy their own fund, the leader can't buy any, and a bankrupt player's fund
// is worth nothing.
const FUND = { maxUnits: 20, fee: 0.03 };
const fundsOf = (s, pid) => ((s.fin && s.fin.funds) || {})[pid] || {};
const fundPrice = (s, t) => Math.max(5, Math.round(coreWorth(s, t) / 100));
const fundsValue = (s, pid) => Object.entries(fundsOf(s, pid)).reduce((a, [t, x]) => a + (P(s, t) && !P(s, t).bankrupt ? x.u * fundPrice(s, t) : 0), 0);
function toolAction(s, pid, act) {
  const me = P(s, pid);
  if (!FILLING && act.type !== 'cancelOrder') me.mktTurn = me.turns;
  const owing = s.debts.some((d) => d.pid === pid);
  if (act.type === 'cancelOrder') { s.fin.orders = (s.fin.orders || []).filter((o) => !(o.pid === pid && o.id === Number(act.id))); return; }
  if (act.type === 'buyBond') {
    const n = Math.max(1, Math.min(BOND.max, Math.floor(Number(act.n) || 1)));
    assert(!owing, 'Settle your debt first.');
    assert(bondUnits(s, pid) + n <= BOND.max, `You can hold at most ${BOND.max} bonds.`);
    const cost = n * BOND.face;
    assert(me.money >= cost, `That costs ${money(cost)}.`);
    me.money -= cost; cashEv(s, pid, null, cost, 'government bonds', '🏛️');
    const c = bondYield(s);
    const lots = (s.fin.bonds || (s.fin.bonds = {}))[pid] || (s.fin.bonds[pid] = []);
    const lot = lots.find((x) => x.c === c); if (lot) lot.n += n; else lots.push({ n, c });
    log(s, `🏛️ ${nm(s, pid)} bought ${n} government bond${n === 1 ? '' : 's'} at ${Math.round(c * 1000) / 10}% a Payday.`);
    return;
  }
  if (act.type === 'sellBond') {
    let n = Math.max(1, Math.floor(Number(act.n) || 1));
    assert(bondUnits(s, pid) >= n, 'You don\'t have that many bonds.');
    let got = 0;
    // sell the lowest-paying bonds first
    for (const lot of bondsOf(s, pid).sort((a, b) => a.c - b.c)) { const k = Math.min(n, lot.n); got += k * bondPrice(s, lot.c); lot.n -= k; n -= k; if (!n) break; }
    s.fin.bonds[pid] = bondsOf(s, pid).filter((x) => x.n > 0);
    got = Math.floor(got * (1 - BOND.fee));
    me.money += got; cashEv(s, null, pid, got, 'selling bonds', '🏛️');
    log(s, `🏛️ ${nm(s, pid)} sold bonds for ${money(got)}.`);
    return;
  }
  if (act.type === 'sellStake' || act.type === 'buyStake') {
    const i = Number(act.space);
    assertOwner(s, pid, i);
    assert(i < N && buyable(i), 'Pick one of your streets.');
    const st = s.fin.stakes || (s.fin.stakes = {});
    if (act.type === 'sellStake') {
      assert(!s.mortgaged[i], 'Not on a mortgaged street.');
      assert(stakeOf(s, i) < 0.5, 'The bank already holds half of this street.');
      const cash = stakeCash(s, i);
      st[i] = stakeOf(s, i) + 0.25;
      me.money += cash; cashEv(s, null, pid, cash, `a stake in ${SPACES[i].name}`, '🧩');
      log(s, `🧩 ${nm(s, pid)} sold a 25% stake in ${SPACES[i].name} for ${money(cash)} (the bank now takes ${Math.round(st[i] * 100)}% of its rent).`);
    } else {
      assert(stakeOf(s, i) > 0, 'The bank holds no stake there.');
      const cost = stakeBack(s, i);
      assert(me.money >= cost, `Buying it back costs ${money(cost)}.`);
      me.money -= cost; cashEv(s, pid, null, cost, `buying back a stake in ${SPACES[i].name}`, '🧩');
      st[i] = stakeOf(s, i) - 0.25; if (st[i] <= 0) delete st[i];
      log(s, `🧩 ${nm(s, pid)} bought back a 25% stake in ${SPACES[i].name} for ${money(cost)}.`);
    }
    return;
  }
  if (act.type === 'buyFund' || act.type === 'sellFund') {
    const t = act.target; const tp = P(s, t);
    assert(tp && !tp.bankrupt, 'Pick a player still in the game.');
    assert(t !== pid, 'You can\'t invest in yourself.');
    const f = (s.fin.funds || (s.fin.funds = {}))[pid] || (s.fin.funds[pid] = {});
    const have = f[t] || { u: 0, cost: 0 };
    const price = fundPrice(s, t);
    if (act.type === 'buyFund') {
      const n = Math.max(1, Math.min(FUND.maxUnits, Math.floor(Number(act.n) || 1)));
      assert(!owing, 'Settle your debt first.');
      assert(leaderId(s) !== pid, 'The richest player can\'t buy player funds.');
      assert(have.u + n <= FUND.maxUnits, `At most ${FUND.maxUnits} units of one fund.`);
      assert(me.money >= n * price, `That costs ${money(n * price)}.`);
      me.money -= n * price; cashEv(s, pid, null, n * price, `${nm(s, t)}'s fund`, '📊');
      f[t] = { u: have.u + n, cost: have.cost + n * price };
      log(s, `📊 ${nm(s, pid)} bought ${n} unit${n === 1 ? '' : 's'} of ${nm(s, t)}'s fund at ${money(price)}.`);
    } else {
      const n = Math.max(1, Math.min(have.u, Math.floor(Number(act.n) || have.u)));
      assert(have.u >= n && n > 0, 'You don\'t hold that fund.');
      const got = Math.floor(n * price * (1 - FUND.fee));
      const basis = Math.round(have.cost * n / have.u);
      me.money += got; cashEv(s, null, pid, got, `selling ${nm(s, t)}'s fund`, '📊');
      const real = s.fin.realised || (s.fin.realised = {}); real[pid] = (real[pid] || 0) + got - basis;
      if (have.u === n) delete f[t]; else f[t] = { u: have.u - n, cost: have.cost - basis };
      log(s, `📊 ${nm(s, pid)} sold ${n} unit${n === 1 ? '' : 's'} of ${nm(s, t)}'s fund for ${money(got)}.`);
    }
  }
}
function portfolio(s, pid) {
  if (!s.fin) return 0;
  return MARKETS.reduce((n, k) => { const h = s.fin.stocks[k].holders[pid] || 0; return n + (h ? h * Math.floor(sharePrice(s, k, sharesOut(s.fin.stocks[k]) - 1) * FIN.spread) : 0); }, 0);
}
function loanOwed(s, pid) {
  const L = s.fin && s.fin.loans[pid];
  return L ? (L.bank ? L.bank.owed : 0) + (L.shark ? L.shark.owed : 0) : 0;
}
// chance a piece at "from" lands exactly on "to" on its next turn (doubles give a second roll)
function landChance(from, to, inJail, s) {
  const d = s ? ringDist(s, from, to) : (to - from + N) % N;
  if (d < 0) return 0;
  const two = (k) => (k >= 2 && k <= 12 ? (6 - Math.abs(k - 7)) / 36 : 0);
  if (inJail) return d >= 2 && d <= 12 && d % 2 === 0 ? 1 / 36 : 0;
  let pr = two(d);
  for (let v = 2; v <= 12; v += 2) if (v < d) pr += (1 / 36) * two(d - v);
  return pr;
}
// expected landings in a market next round, from where every piece is now
function forecast(s, k) {
  const sp = marketSpaces(k);
  return s.players.filter((q) => !q.bankrupt).reduce((a, q) => a + sp.reduce((b, i) => b + landChance(q.pos, i, !!q.jail, s), 0), 0);
}
function maxBankLoan(s, pid) {
  if (!s.fin) return 0;
  const L = s.fin.loans[pid] || {};
  const cap = Math.floor((netWorth(s, pid) * FIN.bankShare) / 50) * 50;
  return Math.max(0, cap - (L.bank ? L.bank.principal : 0));
}
// expected landings on a space per player per round at the board average (about 1 in 28)
const AVG_LAND = (() => { let t = 0; for (let d = 1; d < N; d++) t += landChance(0, d, false); return t / N; })();
// landings that pay rent on space i (everyone but its owner): round 1 from where the pieces stand, later
// rounds at the board average, so prices follow traffic without a crowd passing by making them jump
function payingLandings(s, i, rounds) {
  const others = s.players.filter((q) => !q.bankrupt && q.id !== s.owner[i]);
  return others.reduce((a, q) => a + landChance(q.pos, i, !!q.jail, s), 0) + Math.max(0, rounds - 1) * others.length * AVG_LAND * N / ringOf(s).length;
}
// what one share earns each time someone pays rent on space i (nothing if unowned, mortgaged or the set is broken)
function perLanding(s, i) {
  const o = s.owner[i];
  if (!o || s.mortgaged[i] || !paying(s, marketOf(i))) return 0;
  return rentFor(s, i, 7) * cutFor(s, o);
}
// for the market card: what one share earns per rent paid (averaged over the streets that pay) and next round
function shareEarnings(s, k) {
  const sp = marketSpaces(k).filter((i) => perLanding(s, i) > 0);
  const per = sp.length ? sp.reduce((a, i) => a + perLanding(s, i), 0) / sp.length : 0;
  return { perLanding: Math.round(per), nextRound: Math.round(expectedDividends(s, k, 1)) };
}
const expectedDividends = (s, k, rounds) => marketSpaces(k).reduce((a, i) => a + perLanding(s, i) * payingLandings(s, i, rounds), 0);
// A share is priced at the dividends it's expected to pay over the next few rounds (never below its
// starting price moved by demand), and each share already sold makes the next one dearer.
function sharePrice(s, k, out) {
  const st = s.fin.stocks[k];
  return Math.max(st.start * st.demand, expectedDividends(s, k, FIN.priceRounds)) * econMood(s) * FIN.priceStep ** (out == null ? sharesOut(st) : out);
}
const heldBy = (s, pid) => MARKETS.reduce((a, k) => a + (s.fin.stocks[k].holders[pid] || 0), 0);
// how exposed a player is: the worst rent they could land on next turn against the cash they hold
function riskOf(s, pid) {
  const p = P(s, pid);
  let worst = 0;
  for (let d = 2; d <= 12; d++) {
    const i = stepFrom(s, p.pos, d);
    if (i >= N) { const pu = s.popups && s.popups[i]; if (pu && pu.owner && pu.owner !== pid) worst = Math.max(worst, popupRent(s, i)); continue; }
    if (buyable(i) && s.owner[i] && s.owner[i] !== pid && !s.mortgaged[i]) worst = Math.max(worst, rentFor(s, i, 7));
  }
  if (!worst || p.money >= worst) return 'safe';
  return p.money >= worst / 2 ? 'stretched' : 'distressed';
}
const cutFor = (s, owner) => ({ safe: FIN.cutSafe, stretched: FIN.cutStretched, distressed: FIN.cutDistressed }[riskOf(s, owner)]);
// a colour set pays shareholders only while one player owns all of it (a broken set is the investors' risk)
const paying = (s, k) => { if (k === 'transit' || k === 'utility') return true; const o = marketSpaces(k).map((i) => s.owner[i]); return !!o[0] && o.every((x) => x === o[0]); };
// when someone completes a colour set they choose: public (free, shares listed) or private (105% of its value)
function checkSets(s, now) {
  if (!s.fin || s.fin.ipo || s.over) return;
  for (const k of Object.keys(GROUPS)) {
    const st = s.fin.stocks[k];
    if (st.status !== 'none' || !paying(s, k)) continue;
    const pid = s.owner[marketSpaces(k)[0]];
    s.fin.ipo = { k, pid, by: (now || Date.now()) + FIN.ipoMs, cost: Math.ceil(marketSpaces(k).reduce((a, i) => a + valueOf(s, i), 0) * FIN.privateCost) };
    log(s, `🔔 ${nm(s, pid)} owns the whole ${k} set: public or private?`);
    return;
  }
}
function decideIpo(s, pid, goPrivate) {
  const d = s.fin.ipo;
  const st = s.fin.stocks[d.k];
  const p = P(s, pid);
  if (goPrivate) {
    assert(p.money >= d.cost, `Going private costs ${money(d.cost)}.`);
    p.money -= d.cost;
    cashEv(s, pid, null, d.cost, `taking the ${d.k} set private`, '🔒');
    st.status = 'private';
    log(s, `🔒 ${nm(s, pid)} took the ${d.k} set private for ${money(d.cost)}: no shares, all the rent.`);
  } else {
    st.status = 'public';
    st.ipoOwner = pid;
    log(s, `📣 ${nm(s, pid)} took the ${d.k} set public: ${FIN.maxShares} shares are on the market.`);
  }
  s.fin.ipo = null;
}

// shareholders take their cut of a rent that was just paid to the owner
function payRentDividends(s, owner, i, rent) {
  const k = marketOf(i);
  const st = s.fin.stocks[k];
  if (!paying(s, k)) return;
  const cut = cutFor(s, owner);
  const holders = Object.entries(st.holders).filter(([id, n]) => id !== owner && n > 0 && !P(s, id).bankrupt);
  const shares = holders.reduce((a, [, n]) => a + n, 0);
  const scale = shares * cut > FIN.cutCap ? FIN.cutCap / (shares * cut) : 1;
  const cuts = holders.map(([id, n]) => [id, Math.floor(rent * cut * n * scale)]).filter(([, x]) => x > 0);
  if (!cuts.length) return;
  const o = P(s, owner);
  for (const [id, x] of cuts) {
    const pay = Math.min(x, o.money);
    if (pay <= 0) break;
    o.money -= pay;
    P(s, id).money += pay;
    addEarned(s, id, pay);
    cashEv(s, owner, id, pay, `dividends on ${SPACES[i].name}`, '📈');
  }
  log(s, `📈 Shareholders took ${money(cuts.reduce((a, [, x]) => a + x, 0))} (${Math.round(cut * 100)}% a share${cut > FIN.cutSafe ? `: ${nm(s, owner)} looks ${riskOf(s, owner)}` : ''}) out of ${nm(s, owner)}'s rent at ${SPACES[i].name}.`);
}
// Why a market moved: every push on demand (trades, market cards, and each part of the end-of-round update)
// is noted, and the biggest ones become a one-line explanation players can learn from.
function noteMove(st, m) { (st.moves || (st.moves = [])).push(m); }
function moveSummary(s, st, parts, chg) {
  const rel = chg / (st.demand - chg || 1);
  if (Math.abs(rel) < 0.005) return 'Quiet: nothing pushed it much either way.';
  const dir = Math.sign(chg);
  const sorted = parts.filter((x) => Math.abs(x.d) >= 0.004).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
  const lead = sorted.find((x) => Math.sign(x.d) === dir);
  if (!lead) return `Drifted ${dir > 0 ? 'up' : 'down'} a little: no single big reason.`;
  return lead.t;
}
function tradeText(s, buys, sells) {
  const who = (m) => { const ids = Object.keys(m); return ids.length === 1 ? nm(s, ids[0]) : 'Investors'; };
  const nb = Object.values(buys).reduce((a, x) => a + x, 0); const ns = Object.values(sells).reduce((a, x) => a + x, 0);
  if (nb === ns) return 'Shares changed hands, but buying and selling evened out.';
  if (nb > ns) return `${who(buys)} bought ${nb - ns} share${nb - ns === 1 ? '' : 's'}: more buyers than sellers lifts demand.`;
  return `${who(sells)} sold ${ns - nb} share${ns - nb === 1 ? '' : 's'}: selling pushes demand down.`;
}
function tradeParts(s, st, extra = 0) {
  const buys = {}; const sells = {}; let d = extra; const out = [];
  for (const m of st.moves || []) {
    if (m.k === 'buy') { buys[m.pid] = (buys[m.pid] || 0) + m.n; d += m.d; }
    else if (m.k === 'sell') { sells[m.pid] = (sells[m.pid] || 0) + m.n; d += m.d; }
    else if (m.k === 'sale') out.push({ d: m.d, t: m.ratio >= 1 ? `A street here sold for ${Math.round(m.ratio * 100)}% of market value: buyers will pay up.` : `A fire sale here (${Math.round(m.ratio * 100)}% of market value) dragged values down.` });
    else if (m.k === 'card') out.push({ d: m.d, t: m.d > 0 ? 'Bull run card: every set jumped.' : 'Bay Street crash card: every set fell.' });
  }
  if (Object.keys(buys).length || Object.keys(sells).length) out.push({ d, t: tradeText(s, buys, sells) });
  return out;
}
// the live explanation between rounds (only trades and cards can move demand then)
function liveWhy(s, st) {
  const base = st.hist[st.hist.length - 1];
  const chg = st.demand - base;
  return { chg: base ? chg / base : 0, why: `Just now: ${moveSummary(s, st, tradeParts(s, st), chg)}`, live: true };
}
function finRound(s) {
  if (!s.fin) return;
  if (!s.fin.econ) s.fin.econ = initEcon('steady');
  fillOrders(s);
  const nh = s.fin.nwHist || (s.fin.nwHist = {});
  for (const q of s.players) if (!q.bankrupt) { (nh[q.id] || (nh[q.id] = [])).push(coreWorth(s, q.id)); if (nh[q.id].length > 6) nh[q.id].shift(); }
  const drift = econRound(s);
  shortRound(s);
  // traffic is measured against the board average, not against the other markets, so the whole board
  // isn't pushed below normal when pieces bunch up
  const f = Object.fromEntries(MARKETS.map((k) => [k, forecast(s, k) / marketSpaces(k).length]));
  const avg = s.players.filter((q) => !q.bankrupt).length * AVG_LAND * (N / ringOf(s).length) * FIN.trafficBase || 1;
  for (const k of MARKETS) {
    const st = s.fin.stocks[k];
    const before = st.hist[st.hist.length - 1];
    let d = st.demand;
    const revert = (1 - d) * FIN.revert;
    const flow = st.flow * FIN.flowK;
    const traffic = (Math.min(2.5, f[k] / avg) - 1) * FIN.trafficK;
    d += revert + flow + traffic + drift;
    setDemand(st, d);
    st.flow = 0;
    // how much of the traffic comes from players sitting in Jail (they all leave by the same few squares)
    const jailed = s.players.filter((q) => !q.bankrupt && q.jail).reduce((a, q) => a + marketSpaces(k).reduce((b, i) => b + landChance(q.pos, i, true, s), 0), 0);
    const fromJail = traffic > 0 && jailed > forecast(s, k) * 0.4;
    const parts = [
      ...tradeParts(s, st, flow),
      ...(drift ? [{ d: drift, t: ECON[s.fin.econ.phase].why }] : []),
      { d: revert, t: revert < 0 ? 'The hype is fading back towards normal.' : 'Bouncing back towards normal after a dip.' },
      { d: traffic, t: traffic > 0 ? (fromJail ? 'Players leaving Jail roll right past here: more landings, more rent.' : 'Pieces are heading this way: more landings mean more rent.') : 'Few pieces are close: fewer landings expected soon.' },
    ];
    st.why = { chg: before ? (st.demand - before) / before : 0, why: moveSummary(s, st, parts, st.demand - before) };
    st.moves = [];
    st.hist.push(st.demand);
    if (st.hist.length > 16) st.hist.shift();
  }
  if (s.fin.deals && s.fin.deals.length) {
    for (const d of s.fin.deals.filter((x) => (s.round || 1) >= x.until)) log(s, `🤝 ${nm(s, d.from)}'s rent deal with ${nm(s, d.to)} (${d.pct}% of ${d.k} rent) has ended.`);
    s.fin.deals = s.fin.deals.filter((x) => (s.round || 1) < x.until);
  }
  if (s.fin.seized && s.round >= s.fin.seized.until) { log(s, `🏛️ ${SPACES[s.fin.seized.i].name} is unfrozen.`); s.fin.seized = null; }
}
function accrueInterest(s, p) {
  if (s.fin) {
    const due = Object.entries(s.fin.mort || {}).filter(([i]) => s.owner[i] === p.id).reduce((a, [, m]) => a + Math.round(m.principal * mortRate(s, m)), 0);
    if (due) charge(s, p.id, null, due, 'mortgage interest');
    const c = bondCoupon(s, p.id);
    if (c) { p.money += c; cashEv(s, null, p.id, c, 'bond interest', '🏛️'); }
  }
  const L = s.fin && s.fin.loans[p.id];
  if (!L) return;
  for (const [kind, rate, who] of [['bank', bankRateFor(s, p.id), 'the bank'], ['shark', FIN.sharkRate, 'the loan shark']]) {
    if (!L[kind]) continue;
    const add = Math.round(L[kind].principal * rate);
    L[kind].owed += add;
    log(s, `${kind === 'shark' ? '🦈' : '🏦'} Interest: ${nm(s, p.id)} now owes ${who} ${money(L[kind].owed)} (+${money(add)}).`);
  }
}
// the most valuable street a player owns, taken by the bank (its whole set's buildings go too)
function seizeBest(s, pid) {
  const mine = SPACES.map((_, i) => i).filter((i) => s.owner[i] === pid);
  if (!mine.length) return null;
  const val = (i) => (s.mortgaged[i] ? valueOf(s, i) / 2 : valueOf(s, i));
  const i = mine.sort((a, b) => val(b) - val(a))[0];
  let v = val(i);
  const sp = SPACES[i];
  for (const j of buildSet(s, i)) { if (s.houses[j]) { v += (s.houses[j] * buildCost(s, j)) / 2; s.houses[j] = 0; } }
  delete s.owner[i]; delete s.mortgaged[i];
  if (s.fin.mort) delete s.fin.mort[i];
  if (s.fin.stakes) delete s.fin.stakes[i];
  return { i, v: Math.floor(v) };
}
function collectLoan(s, p, kind) {
  const L = s.fin.loans[p.id];
  const loan = L[kind];
  delete L[kind];
  if (!L.bank && !L.shark) delete s.fin.loans[p.id];
  const who = kind === 'shark' ? 'the loan shark' : 'the bank';
  let owed = loan.owed;
  const paid = Math.min(p.money, owed);
  p.money -= paid;
  owed -= paid;
  if (paid) cashEv(s, p.id, null, paid, kind === 'shark' ? 'the loan shark' : 'the bank loan', kind === 'shark' ? '🦈' : '🏦');
  if (!owed) { log(s, `${kind === 'shark' ? '🦈' : '🏦'} ${nm(s, p.id)}'s loan was due: ${money(paid)} repaid to ${who}.`); return; }
  const taken = [];
  while (owed > 0) { const r = seizeBest(s, p.id); if (!r) break; owed -= r.v; taken.push(SPACES[r.i].name); }
  log(s, `${kind === 'shark' ? '🦈' : '🏦'} ${nm(s, p.id)} couldn't repay ${who}${taken.length ? `, who took ${taken.join(', ')}` : ''}.`);
  if (owed > 0) charge(s, p.id, null, Math.ceil(owed), kind === 'shark' ? 'the loan shark' : 'the bank loan');
  if (kind === 'shark' && !p.jail) sendToJail(s, p);
}
function onTurnStart(s, p) {
  p.turns = (p.turns || 0) + 1;
  const L = s.fin && s.fin.loans[p.id];
  if (!L) return;
  for (const kind of ['shark', 'bank']) if (L[kind] && p.turns >= L[kind].due) collectLoan(s, p, kind);
}
// Short selling (lobby option): sell a borrowed share now, buy it back later. While short you pay the
// dividends a share would earn each round; if your cash falls under half the cost of buying back, the
// broker closes the position for you (a margin call).
const SHORT = { perSet: 2, total: 4, margin: 0.5 };
const shortsOf = (s, pid) => ((s.fin.shorts || {})[pid] || {});
const shortTotal = (s, pid) => Object.values(shortsOf(s, pid)).reduce((a, x) => a + x.n, 0);
const coverCost = (s, k, n) => n * Math.ceil(sharePrice(s, k, sharesOut(s.fin.stocks[k])));
const shortLiability = (s, pid) => (s.fin ? Object.entries(shortsOf(s, pid)).reduce((a, [k, x]) => a + coverCost(s, k, x.n), 0) : 0);
function cover(s, pid, k, forced) {
  const x = shortsOf(s, pid)[k];
  const cost = coverCost(s, k, x.n);
  delete s.fin.shorts[pid][k];
  const real = s.fin.realised || (s.fin.realised = {});
  real[pid] = (real[pid] || 0) + x.got - cost;
  if (forced) charge(s, pid, null, cost, `a margin call on ${k} shorts`);
  else { P(s, pid).money -= cost; cashEv(s, pid, null, cost, `covering ${k} shorts`, '📉'); }
  log(s, `📉 ${nm(s, pid)} ${forced ? 'got a margin call and' : ''} bought back ${x.n} ${k} share${x.n === 1 ? '' : 's'} for ${money(cost)} (${x.got - cost >= 0 ? 'made' : 'lost'} ${money(Math.abs(x.got - cost))}).`);
}
function shortRound(s) {
  if (!s.fin || !s.fin.shorts) return;
  for (const [pid, m] of Object.entries(s.fin.shorts)) {
    const p = P(s, pid);
    if (!p || p.bankrupt) { delete s.fin.shorts[pid]; continue; }
    for (const k of Object.keys(m)) {
      const fee = Math.round(expectedDividends(s, k, 1) * m[k].n);
      if (fee) charge(s, pid, null, Math.min(fee, p.money), `borrowing ${k} shares`);
    }
    if (p.money < shortLiability(s, pid) * SHORT.margin) for (const k of Object.keys(m)) cover(s, pid, k, true);
  }
}
function finAction(s, pid, act) {
  assert(s.fin, 'That needs the Finance Bro edition.');
  if (act.type === 'buyBond' || act.type === 'buyFund') return toolAction(s, pid, act);
  const me = P(s, pid);
  if (act.type === 'short' || act.type === 'cover') {
    assert(s.rules && s.rules.shorts, 'Short selling is off in this game.');
    const k = act.market; const st = s.fin.stocks[k];
    assert(st, 'That isn\'t a market.');
    if (act.type === 'cover') { assert(shortsOf(s, pid)[k], 'You have no short there.'); assert(me.money >= coverCost(s, k, shortsOf(s, pid)[k].n), `Buying back costs ${money(coverCost(s, k, shortsOf(s, pid)[k].n))}.`); cover(s, pid, k); return; }
    assert(st.status === 'public', 'You can only short a listed set.');
    assert(s.turn.pid === pid, 'Short on your own turn.');
    assert(!s.debts.some((d) => d.pid === pid), 'Settle your debt first.');
    assert(!(st.holders[pid] > 0), 'Sell your own shares there first.');
    assert(!marketSpaces(k).some((i) => s.owner[i] === pid) || k === 'transit' || k === 'utility', 'You can\'t short a set you own.');
    const cur = shortsOf(s, pid)[k];
    assert((cur ? cur.n : 0) < SHORT.perSet && shortTotal(s, pid) < SHORT.total, `At most ${SHORT.perSet} short a set and ${SHORT.total} in all.`);
    const got = Math.floor(sharePrice(s, k, sharesOut(st)) * FIN.spread);
    assert(me.money + got >= (shortLiability(s, pid) + coverCost(s, k, 1)) * SHORT.margin, 'Not enough cash for the margin.');
    const m = (s.fin.shorts || (s.fin.shorts = {}))[pid] || (s.fin.shorts[pid] = {});
    m[k] = { n: (cur ? cur.n : 0) + 1, got: (cur ? cur.got : 0) + got };
    me.money += got; cashEv(s, null, pid, got, `shorting ${k}`, '📉');
    const d0 = st.demand; setDemand(st, st.demand - FIN.nudge); noteMove(st, { k: 'sell', pid, n: 1, d: st.demand - d0 }); st.flow -= 1;
    log(s, `📉 ${nm(s, pid)} shorted a ${k} share for ${money(got)}.`);
    return;
  }
  const owing = s.debts.some((d) => d.pid === pid);
  if (act.type === 'buyShares' || act.type === 'sellShares') {
    const k = MARKETS.includes(act.market) ? act.market : marketOf(Number(act.space));
    const st = k && s.fin.stocks[k];
    assert(st, 'That isn\'t a market.');
    const label = k === 'transit' ? 'Transit' : k === 'utility' ? 'Utilities' : `the ${k} set`;
    const n = Math.max(1, Math.min(FIN.maxShares, Math.floor(Number(act.n) || 1)));
    const have = st.holders[pid] || 0;
    me.mktTurn = me.turns;
    if (act.type === 'buyShares') {
      assert(!owing, 'Settle your debt before buying shares.');
      assert(st.status === 'public', st.status === 'private' ? `${label} is private: no shares.` : `${label} isn't listed yet: it lists when someone completes it and takes it public.`);
      if (s.turn.pid !== pid && !FILLING) { queueOrder(s, pid, act); return; }
      const left = FIN.maxShares - sharesOut(st);
      assert(n <= left, left ? `Only ${left} share${left === 1 ? '' : 's'} left in ${label}.` : `${label} is sold out.`);
      assert(have + n <= FIN.perPlayerSet, `You can hold at most ${FIN.perPlayerSet} shares of one set.`);
      assert(heldBy(s, pid) + n <= FIN.perPlayerTotal, `You can hold at most ${FIN.perPlayerTotal} shares in all.`);
      let cost = 0;
      for (let j = 0; j < n; j++) cost += Math.ceil(sharePrice(s, k, sharesOut(st) + j));
      assert(me.money >= cost, `That costs ${money(cost)}.`);
      me.money -= cost;
      // the first shares of a newly public set pay its owner (the IPO); after that, the bank
      const ipoN = Math.min(n, st.ipoLeft || 0);
      const owner = st.ipoOwner && P(s, st.ipoOwner) && !P(s, st.ipoOwner).bankrupt && st.ipoOwner !== pid ? st.ipoOwner : null;
      if (ipoN && owner) { const to = Math.round((cost * ipoN) / n); P(s, owner).money += to; cashEv(s, pid, owner, to, `IPO shares of ${label}`, '📣'); st.ipoLeft -= ipoN; }
      { const d0 = st.demand; setDemand(st, st.demand + FIN.nudge * n); noteMove(st, { k: 'buy', pid, n, d: st.demand - d0 }); }
      st.flow += n;
      addPaid(s, pid, k, cost);
      st.holders[pid] = have + n;
      log(s, `📈 ${nm(s, pid)} bought ${n} share${n > 1 ? 's' : ''} of ${label} for ${money(cost)}.`);
    } else {
      assert(have >= n, `You only have ${have} share${have === 1 ? '' : 's'} of ${label}.`);
      let got = 0;
      for (let j = 0; j < n; j++) got += Math.floor(sharePrice(s, k, sharesOut(st) - 1 - j) * FIN.spread);
      { const d0 = st.demand; setDemand(st, st.demand - FIN.nudge * n); noteMove(st, { k: 'sell', pid, n, d: st.demand - d0 }); }
      me.money += got;
      st.flow -= n;
      const paid = ((s.fin.paid || {})[pid] || {})[k] || 0;
      const basis = have === n ? paid : Math.round((paid * n) / have);
      addPaid(s, pid, k, -basis);
      const real = s.fin.realised || (s.fin.realised = {});
      real[pid] = (real[pid] || 0) + got - basis;
      if (have === n) delete st.holders[pid]; else st.holders[pid] = have - n;
      log(s, `📉 ${nm(s, pid)} sold ${n} share${n > 1 ? 's' : ''} of ${label} for ${money(got)}.`);
    }
    return;
  }
  if (act.type === 'loan') {
    const L = s.fin.loans[pid] || (s.fin.loans[pid] = {});
    if (act.kind === 'shark') {
      assert(!L.shark, 'The shark wants his first loan back before he lends again.');
      const amount = FIN.sharkAmounts.includes(Number(act.amount)) ? Number(act.amount) : FIN.sharkAmounts[0];
      L.shark = { principal: amount, owed: amount, due: (me.turns || 0) + FIN.sharkTurns };
      me.money += amount;
      cashEv(s, null, pid, amount, 'a loan shark loan', '🦈');
      log(s, `🦈 ${nm(s, pid)} took ${money(amount)} from the loan shark. ${FIN.sharkRate * 100}% interest every Payday, due in ${FIN.sharkTurns} turns.`);
    } else {
      const amount = Math.floor(Number(act.amount) / 50) * 50;
      const max = maxBankLoan(s, pid);
      assert(amount >= 50, 'Borrow at least $50.');
      assert(amount <= max, max ? `The bank will lend you up to ${money(max)} more.` : 'The bank won\'t lend you any more right now.');
      if (L.bank) { L.bank.principal += amount; L.bank.owed += amount; } else L.bank = { principal: amount, owed: amount, due: (me.turns || 0) + FIN.bankTurns };
      L.bank.taken = me.turns || 0;
      me.money += amount;
      cashEv(s, null, pid, amount, 'a bank loan', '🏦');
      log(s, `🏦 ${nm(s, pid)} borrowed ${money(amount)} from the bank (${Math.round(bankRateFor(s, pid) * 100)}% interest every Payday right now; the rate floats with the economy).`);
    }
    return;
  }
  if (act.type === 'repay') {
    const L = s.fin.loans[pid];
    const kind = act.kind === 'shark' ? 'shark' : 'bank';
    assert(L && L[kind], 'You don\'t have that loan.');
    const amount = Math.min(L[kind].owed, Math.floor(Number(act.amount) || L[kind].owed));
    assert(amount > 0 && me.money >= amount, `You need ${money(amount)} to repay that.`);
    me.money -= amount;
    L[kind].owed -= amount;
    L[kind].principal = Math.min(L[kind].principal, L[kind].owed);
    cashEv(s, pid, null, amount, kind === 'shark' ? 'repaying the loan shark' : 'repaying the bank', kind === 'shark' ? '🦈' : '🏦');
    if (L[kind].owed <= 0) delete L[kind];
    if (!L.bank && !L.shark) delete s.fin.loans[pid];
    log(s, `✅ ${nm(s, pid)} repaid ${money(amount)} to ${kind === 'shark' ? 'the loan shark' : 'the bank'}.`);
  }
}

// Transit sets (lobby option): two 2-stop sets, each upgradable twice (Terminal, then Express Line).
// Rent stays mid-strength: well below a colour-set hotel.
const TRANSIT_PAIRS = { airports: [21, 28], rail: [5, 13] };
const TRANSIT_RENTS = [25, 50, 110, 220]; // one stop, the pair, Terminal, Express Line
const TRANSIT_UP = 100; // per upgrade, per stop
const transitSets = (s) => !!(s.rules && s.rules.transitSets);
const pairOf = (i) => Object.values(TRANSIT_PAIRS).find((x) => x.includes(i)) || null;
// what a building (or a transit upgrade) on a space cost
const buildCost = (s, i) => (SPACES[i].group ? GROUPS[SPACES[i].group].house : SPACES[i].type === 'transit' && transitSets(s) ? TRANSIT_UP : 0);
// the spaces that have to be built evenly together (a colour set, or a transit pair)
const buildSet = (s, i) => (SPACES[i].group ? groupSpaces(SPACES[i].group) : SPACES[i].type === 'transit' && transitSets(s) ? pairOf(i) : [i]);
const maxLevel = (s, i) => (SPACES[i].type === 'transit' ? 2 : 5);
// Inflation (lobby option): each Payday creates money, nudging the price level up 0.5% (at most +60%).
// Rents and building costs follow it; Payday itself doesn't, so cash sitting still loses value.
const INFL_STEP = 0.005; const INFL_MAX = 1.6;
const PROP_TAX = 0.02; const PROP_TAX_MIN = 260; // unbuilt streets priced $260+ pay 2% of value at the owner's Payday
const inflation = (s) => (s.rules && s.rules.inflation ? s.infl || 1 : 1);
const houseCost = (s, g) => Math.round(GROUPS[g].house * inflation(s));
function propRents(i) {
  const base = Math.max(2, Math.round(SPACES[i].price * 0.08));
  return [base, base * 5, base * 14, base * 35, base * 45, base * 55];
}

// Buildings still in the bank (only matters with the limited-supply rule).
function supply(s) {
  let houses = 0;
  let hotels = 0;
  for (const [i, h] of Object.entries(s.houses)) { if (SPACES[i].type !== 'prop') continue; if (h === 5) hotels += 1; else houses += h || 0; }
  return { houses: HOUSE_SUPPLY - houses, hotels: HOTEL_SUPPLY - hotels };
}

function ownsSet(s, pid, g) { return groupSpaces(g).every((i) => s.owner[i] === pid) && !(s.fin && s.fin.stocks[g].status === 'none'); }
const countOwned = (s, pid, type) => SPACES.reduce((n, sp, i) => n + (sp.type === type && s.owner[i] === pid ? 1 : 0), 0);

function rentFor(s, i, dice) {
  return Math.round(baseRent(s, i, dice) * inflation(s) * (s.fin ? demandOf(s, i) * FIN.rentPremium : 1) * (s.overtime ? overtimeRule(s, 'overtimeRent', 2) : 1));
}
function baseRent(s, i, dice) {
  const sp = SPACES[i];
  const o = s.owner[i];
  if (sp.type === 'transit' && transitSets(s)) { const pr = pairOf(i); return pr.every((j) => s.owner[j] === o) ? TRANSIT_RENTS[1 + (s.houses[i] || 0)] : TRANSIT_RENTS[0]; }
  if (sp.type === 'transit') return 25 * 2 ** (countOwned(s, o, 'transit') - 1);
  if (sp.type === 'utility') return dice * (countOwned(s, o, 'utility') === 2 ? 10 : 4);
  const h = s.houses[i] || 0;
  const r = propRents(i);
  if (h > 0) return r[h];
  return ownsSet(s, o, sp.group) ? r[0] * 2 : r[0];
}

// everything a player owns, less what they owe (player funds aside: a fund tracks this number)
function coreWorth(s, pid) {
  const p = P(s, pid);
  let w = p.money;
  SPACES.forEach((sp, i) => {
    if (s.owner[i] !== pid) return;
    const m = mortOf(s, i);
    w += (s.mortgaged[i] ? (m ? valueOf(s, i) - m.principal : valueOf(s, i) / 2) : valueOf(s, i)) * (1 - stakeOf(s, i));
    w += (s.houses[i] || 0) * buildCost(s, i);
  });
  for (const [id, pu] of Object.entries(s.popups || {})) if (pu.owner === pid) w += Math.round((pu.paid || POPUPS[id - N].price) / 2);
  return Math.round(w + portfolio(s, pid) + (s.fin ? bondsValue(s, pid) : 0) - loanOwed(s, pid) - (s.fin && s.fin.shorts ? shortLiability(s, pid) : 0));
}
const netWorth = (s, pid) => coreWorth(s, pid) + (s.fin && s.fin.funds ? fundsValue(s, pid) : 0);

// How much a player could raise right now by selling every building and mortgaging everything.
function raisable(s, pid) {
  let r = 0;
  SPACES.forEach((sp, i) => {
    if (s.owner[i] !== pid) return;
    r += ((s.houses[i] || 0) * buildCost(s, i)) / 2;
    if (!s.mortgaged[i]) r += mortgageValue(s, i);
  });
  return Math.floor(r + portfolio(s, pid) + (s.fin ? bondsValue(s, pid) * (1 - BOND.fee) + fundsValue(s, pid) * (1 - FUND.fee) : 0));
}

function log(s, text) {
  s.logSeq += 1;
  s.log.push({ n: s.logSeq, text });
  if (s.log.length > 60) s.log.shift();
}

// Money events (taxes, rent, Payday, card cash) that the board pops up as cards for everyone.
function cashEv(s, from, to, amount, why, icon) {
  if (!amount) return;
  if (s.fin && why !== 'passing Payday') s.fin.act = (s.fin.act || 0) + amount;
  s.cashSeq = (s.cashSeq || 0) + 1;
  s.cash.push({ n: s.cashSeq, from: from || null, to: to || null, amount, why, icon });
  if (s.cash.length > 20) s.cash.shift();
}

function credit(s, to, amount, toPot) {
  if (to) P(s, to).money += amount;
  else if (toPot && s.usePot && !s.overtime) s.pot += amount;
}

// Take money from a player. If they can't cover it, it becomes a debt they must settle
// (by selling, mortgaging or trading) before play continues, or declare bankruptcy.
function charge(s, from, to, amount, why, toPot) {
  if (amount <= 0) return;
  const p = P(s, from);
  if (p.bankrupt) return;
  if (p.money >= amount) {
    p.money -= amount;
    credit(s, to, amount, toPot);
    cashEv(s, from, to, amount, why, why.startsWith('rent') ? '🏠' : /Surprise|birthday|bet|repairs/.test(why) ? '🎁' : /jail/.test(why) ? '🚔' : '🧾');
    log(s, `💸 ${nm(s, from)} paid ${money(amount)} ${to ? `to ${nm(s, to)} ` : ''}for ${why}.`);
  } else {
    s.debts.push({ pid: from, to, amount, why, toPot: !!toPot });
    log(s, `⚠️ ${nm(s, from)} owes ${money(amount)} for ${why} but only has ${money(p.money)}. Time to raise cash!`);
  }
}

// ---------- setup ----------
function buildCards(opts) {
  const custom = parseCustomCards(opts.customCards);
  if (opts.deckMode === 'custom' && custom.length) return custom;
  // standard deck + cards an admin added for everyone + the host's own cards for this game
  return CARDS.concat(parseCustomCards(opts.adminCards), custom, opts.edition === 'finance' ? FIN_CARDS : []);
}

function init(players, settings = {}) {
  const opts = settings.options || {};
  const now = settings.now ?? Date.now();
  const order = shuffle(players.map((p) => p.id));
  const cash = Number(opts.cash) || 1500;
  const s = {
    id: Math.random().toString(36).slice(2, 10),
    names: Object.fromEntries(players.map((p) => [p.id, p.name])),
    players: order.map((id, i) => ({ id, money: cash, pos: 0, jail: 0, jailCards: 0, bankrupt: false, turns: i === 0 ? 1 : 0, color: COLORS[i % COLORS.length] })),
    fin: opts.edition === 'finance' ? { ...initFin(), econ: initEcon(opts.economy) } : null,
    ring: opts.edition === 'finance' && opts.economy !== 'steady' && opts.livingBoard !== 'off' ? ringFor('big') : null,
    owner: {}, houses: {}, mortgaged: {},
    cards: buildCards(opts),
    deck: null,
    discard: [],
    pot: 0,
    usePot: opts.pot !== 'off',
    rules: { livingBoard: opts.edition === 'finance' && opts.economy !== 'steady' && opts.livingBoard !== 'off', inflation: opts.inflation === 'on', shorts: opts.edition === 'finance' && opts.shorts === 'on', fireSale: opts.fireSale === 'auction', transitSets: opts.transitSets === 'on', buyouts: opts.edition === 'finance' && opts.buyouts === 'on', doubleGo: opts.doubleGo !== 'off', jailRent: opts.jailRent !== 'off', auctions: opts.auctions !== 'off', limited: opts.supply !== 'unlimited', overtime: opts.overtime !== 'off',
      overtimeRounds: [10, 15, 25, 40].includes(Number(opts.overtimeRounds)) ? Number(opts.overtimeRounds) : 25,
      overtimePayday: ['none', 'half', 'full'].includes(opts.overtimePayday) ? opts.overtimePayday : 'none',
      overtimeRent: [1.5, 2, 3].includes(Number(opts.overtimeRent)) ? Number(opts.overtimeRent) : 2 },
    moveSeq: 0,
    turn: { pid: order[0], stage: 'roll', doubles: 0, dice: null, again: false },
    rollSeq: 0,
    auction: null,
    debts: [],
    trades: [],
    tradeSeq: 1,
    cash: [],
    cashSeq: 0,
    lastCard: null,
    log: [],
    logSeq: 0,
    outOrder: [],
    round: 1,
    calmRounds: 0,
    overtime: false,
    endsAt: !opts.length || opts.length === 'knockout' ? null : now + Number(opts.length) * 60000,
    phase: 'play',
    over: false,
    winner: null,
    standings: null,
  };
  s.deck = shuffle(s.cards.map((_, k) => k));
  log(s, s.fin ? `💼 Welcome to the 6ix, Finance Bro Edition! Everyone starts with ${money(cash)}. ${nm(s, order[0])} rolls first.` : `🏙️ Welcome to the 6ix! Everyone starts with ${money(cash)}. ${nm(s, order[0])} rolls first.`);
  return s;
}

// ---------- movement & landing ----------
function passStart(s, p) {
  accrueInterest(s, p);
  if (s.rules && s.rules.inflation) {
    s.infl = Math.min(INFL_MAX, Math.round(((s.infl || 1) + INFL_STEP) * 1000) / 1000);
    const taxed = SPACES.map((sp, i) => i).filter((i) => s.owner[i] === p.id && SPACES[i].type === 'prop' && SPACES[i].price >= PROP_TAX_MIN && !s.houses[i] && !s.mortgaged[i]);
    const tax = Math.round(taxed.reduce((a, i) => a + (s.fin ? valueOf(s, i) : SPACES[i].price), 0) * PROP_TAX);
    if (tax) charge(s, p.id, null, tax, `property tax on ${taxed.length} unbuilt street${taxed.length === 1 ? '' : 's'}`, true);
  }
  const pay = paydayAmount(s);
  if (!pay) return;
  p.money += pay;
  cashEv(s, null, p.id, pay, 'passing Payday', '💰');
  log(s, `💰 ${nm(s, p.id)} passed Payday and collected ${money(pay)}.`);
}

// Each roll records the exact path taken (walks, steps back, jumps to jail) so the 3D board can replay it.
function trace(s, seg) { if (s.trace && s.trace.pid === seg.pid) s.trace.segs.push(seg); }

function buyPopup(s, pid, i) {
  const pu = POPUPS[i - N]; const me = P(s, pid);
  const price = Math.round(pu.price * inflation(s));
  assert(me.money >= price, `You need ${money(price)}.`);
  me.money -= price;
  cashEv(s, pid, null, price, `a lease on the ${pu.name} pop-up`, '🎪');
  s.popups[i] = { owner: pid, paid: price };
  log(s, `🎪 ${nm(s, pid)} leased the ${pu.name} pop-up for ${money(price)}: ${money(popupRent(s, i))} a landing until the boom ends.`);
}
// the board changes size with the economy: pieces on closing spaces step to the next open one
function resizeBoard(s, size) {
  const was = ringOf(s);
  const next = ringFor(size);
  if (was.length === next.length) return;
  if (was.some((i) => i >= N) && !next.some((i) => i >= N)) {
    for (const [id, pu] of Object.entries(s.popups || {})) {
      if (pu.owner && P(s, pu.owner) && !P(s, pu.owner).bankrupt) { const back = Math.round((pu.paid || POPUPS[id - N].price) / 2); P(s, pu.owner).money += back; cashEv(s, null, pu.owner, back, `closing the ${POPUPS[id - N].name} pop-up`, '🎪'); }
    }
    s.popups = {};
  }
  s.ring = next;
  for (const p of s.players) if (!p.bankrupt && !next.includes(p.pos)) p.pos = p.pos >= N ? POPUPS[p.pos - N].host : stepFrom(s, p.pos, 0);
  log(s, size === 'big' ? `🏗️ The boom opens 8 pop-up lots beside the board (${next.length} spaces): cheap leases, solid rent, until the economy turns.`
    : size === 'small' ? `🏚️ The recession closes ${CLOSABLE.length} spaces (${next.length} left): pieces land on streets more often.`
      : `🏙️ The board is back to ${next.length} spaces${was.length > N ? ': the pop-ups closed and paid back half their lease' : ''}.`);
}
function moveBy(s, p, steps) {
  const path = Array.from({ length: steps }, (_, k) => stepFrom(s, p.pos, k + 1));
  trace(s, { pid: p.id, walk: steps, from: p.pos, path });
  p.pos = path[path.length - 1];
  if (path.includes(0)) passStart(s, p);
}

function moveTo(s, p, target) {
  if (!ringOf(s).includes(target)) target = stepFrom(s, target, 1);
  const steps = ringDist(s, p.pos, target) || ringOf(s).length;
  const path = Array.from({ length: steps }, (_, k) => stepFrom(s, p.pos, k + 1));
  trace(s, { pid: p.id, walk: steps, from: p.pos, path });
  if (path.includes(0)) passStart(s, p);
  p.pos = target;
}

function sendToJail(s, p) {
  trace(s, { pid: p.id, jump: JAIL, from: p.pos });
  p.pos = JAIL;
  p.jail = 1;
  if (s.turn.pid === p.id) { s.turn.again = false; s.turn.stage = 'end'; }
  log(s, `🚔 ${nm(s, p.id)} was sent to Jail!`);
}

// pop-up lots: cheap short leases with a solid flat rent; they close (paying back half) when the boom ends
const popupRent = (s, i) => Math.round(POPUPS[i - N].rent * inflation(s) * (s.overtime ? overtimeRule(s, 'overtimeRent', 2) : 1));
function land(s, p, dice) {
  const i = p.pos;
  if (i >= N) {
    const pu = (s.popups || (s.popups = {}))[i] || (s.popups[i] = {});
    if (!pu.owner) { s.turn.stage = 'buy'; return; }
    if (pu.owner !== p.id) charge(s, p.id, pu.owner, popupRent(s, i), `rent at the ${POPUPS[i - N].name} pop-up`);
    return;
  }
  const sp = SPACES[i];
  if (buyable(i)) {
    const o = s.owner[i];
    if (o == null) { s.turn.stage = 'buy'; return; }
    if (o === p.id) return;
    if (s.fin && s.mortgaged[i] && mortOf(s, i) && !(s.fin.seized && s.fin.seized.i === i)) {
      charge(s, p.id, o, rentFor(s, i, dice), `rent at ${sp.name}`);
      return; // lenders come first: no dividends from a mortgaged street
    }
    if (s.fin && (s.mortgaged[i] || (s.fin.seized && s.fin.seized.i === i))) {
      // Finance Bro: the bank owns mortgaged land, and frozen streets pay the government: rent goes to the pot
      charge(s, p.id, null, rentFor(s, i, dice), `rent at ${sp.name} (${s.mortgaged[i] ? 'mortgaged: the bank collects' : 'frozen by the CRA'})`, true);
      return;
    }
    if (s.mortgaged[i]) { log(s, `${sp.name} is mortgaged, so ${nm(s, p.id)} pays no rent.`); return; }
    if (s.rules && !s.rules.jailRent && P(s, o).jail) { log(s, `${nm(s, o)} is in Jail, so ${nm(s, p.id)} stays at ${sp.name} for free.`); return; }
    const rent = rentFor(s, i, dice);
    const debts = s.debts.length;
    charge(s, p.id, o, rent, `rent at ${sp.name}`);
    if (s.fin && s.debts.length === debts) {
      payRentDividends(s, o, i, rent); payRentDeals(s, o, i, rent);
      const f = stakeOf(s, i); const take = Math.min(Math.floor(rent * f), P(s, o).money);
      if (take > 0) { P(s, o).money -= take; cashEv(s, o, null, take, `the bank's stake in ${sp.name}`, '🧩'); }
    }
  } else if (sp.type === 'card') {
    drawCard(s, p, dice);
  } else if (sp.type === 'tax') {
    charge(s, p.id, null, sp.amount, sp.name, true);
  } else if (sp.type === 'gotojail') {
    sendToJail(s, p);
  } else if (sp.type === 'start' && s.rules && s.rules.doubleGo && paydayAmount(s) > 0) {
    p.money += START_PAY;
    cashEv(s, null, p.id, START_PAY, 'landing right on Payday', '💰');
    log(s, `💰 ${nm(s, p.id)} landed right on Payday: double pay, another ${money(START_PAY)}!`);
  } else if (sp.type === 'free' && s.usePot && s.pot > 0) {
    log(s, `☕ ${nm(s, p.id)} grabbed a double-double at Tims Run and scooped the ${money(s.pot)} pot!`);
    p.money += s.pot;
    cashEv(s, null, p.id, s.pot, 'the Tims Run pot', '☕');
    s.pot = 0;
  }
}

function drawCard(s, p, dice) {
  if (!s.deck.length) { s.deck = shuffle(s.discard); s.discard = []; }
  const idx = s.deck.shift();
  const c = (s.cards || CARDS)[idx];
  const fx = c.fx;
  s.lastCard = { text: c.text, pid: p.id, n: s.logSeq + 1 };
  // The board stops on the Surprise space to show the card before any move it causes.
  trace(s, { pid: p.id, card: c.text, at: p.pos, n: s.lastCard.n });
  log(s, `🎁 ${nm(s, p.id)} drew: “${c.text}”`);
  if (!fx.jailCard) s.discard.push(idx);
  const others = s.players.filter((q) => q.id !== p.id && !q.bankrupt);
  if (fx.money > 0) { p.money += fx.money; cashEv(s, null, p.id, fx.money, 'a Surprise card', '🎁'); }
  else if (fx.money < 0) charge(s, p.id, null, -fx.money, 'a Surprise card', true);
  else if (fx.collectEach) others.forEach((q) => charge(s, q.id, p.id, fx.collectEach, `${nm(s, p.id)}'s birthday`));
  else if (fx.payEach) others.forEach((q) => charge(s, p.id, q.id, fx.payEach, 'a lost bet'));
  else if (fx.moveTo != null) { moveTo(s, p, fx.moveTo); land(s, p, dice); }
  else if (fx.nearest) {
    let t = p.pos;
    do { t = stepFrom(s, t, 1); } while (spaceOf(t).type !== fx.nearest);
    moveTo(s, p, t);
    land(s, p, dice);
  } else if (fx.jail) sendToJail(s, p);
  else if (fx.jailCard) p.jailCards += 1;
  else if (fx.back) { const path = Array.from({ length: fx.back }, (_, k) => stepFrom(s, p.pos, -(k + 1))); trace(s, { pid: p.id, back: fx.back, from: p.pos, path }); p.pos = path[path.length - 1]; land(s, p, dice); }
  else if (fx.seize) {
    const rich = s.players.filter((q) => !q.bankrupt).sort((a, b) => netWorth(s, b.id) - netWorth(s, a.id))[0];
    const best = rich && SPACES.map((_, i) => i).filter((i) => s.owner[i] === rich.id && !s.mortgaged[i]).sort((a, b) => rentFor(s, b, 7) - rentFor(s, a, 7))[0];
    if (best != null && s.fin) { s.fin.seized = { i: best, until: (s.round || 1) + 1 }; log(s, `🏛️ The CRA froze ${SPACES[best].name} (${nm(s, rich.id)}): its rent goes to the pot until next round.`); } else log(s, 'Nothing to freeze this time.');
  } else if (fx.audit) charge(s, p.id, null, Math.floor(p.money * fx.audit), 'a tax audit', true);
  else if (fx.rateShock && s.fin) { s.fin.econ.shock = (s.fin.econ.shock || 0) + fx.rateShock; log(s, `🏦 The bank rate is now ${Math.round(baseRate(s) * 100)}%.`); }
  else if (fx.market && s.fin) { MARKETS.forEach((k) => { const st = s.fin.stocks[k]; const d0 = st.demand; setDemand(st, st.demand * (1 + fx.market)); noteMove(st, { k: 'card', d: st.demand - d0 }); }); log(s, `${fx.market < 0 ? '📉' : '📈'} Every share price ${fx.market < 0 ? 'fell' : 'rose'} ${Math.abs(fx.market * 100)}%: demand and rents moved with it.`); }
  else if (fx.bailout) {
    const poor = s.players.filter((q) => !q.bankrupt).sort((a, b) => netWorth(s, a.id) - netWorth(s, b.id))[0];
    poor.money += fx.bailout; cashEv(s, null, poor.id, fx.bailout, 'a government bailout', '🏛️'); log(s, `🏛️ ${nm(s, poor.id)} got a ${money(fx.bailout)} bailout.`);
  } else if (fx.dividendDay && s.fin) {
    for (const q of s.players) {
      if (q.bankrupt) continue;
      const n = MARKETS.reduce((a, k) => a + (s.fin.stocks[k].holders[q.id] || 0), 0);
      if (n) { q.money += n * fx.dividendDay; addEarned(s, q.id, n * fx.dividendDay); cashEv(s, null, q.id, n * fx.dividendDay, 'dividend day', '📈'); }
    }
  } else if (fx.repairs) {
    let cost = 0;
    SPACES.forEach((sp, i) => {
      if (s.owner[i] !== p.id) return;
      const h = s.houses[i] || 0;
      cost += h === 5 ? fx.repairs[1] : h * fx.repairs[0];
    });
    if (cost) charge(s, p.id, null, cost, 'home repairs', true);
    else log(s, `${nm(s, p.id)} has no buildings, so no repairs to pay.`);
  }
}

function afterLanding(s) {
  const t = s.turn;
  if (t.stage === 'buy' || t.stage === 'auction') return;
  const p = P(s, t.pid);
  t.stage = t.again && !p.jail && !p.bankrupt ? 'roll' : 'end';
}

// Rolling and moving are separate: the dice land, everyone sees the number, and the
// piece only moves when the roller presses GO (or after GO_WAIT_MS, so nobody stalls).
function rollDice(s, pid, power, now) {
  const t = s.turn;
  const p = P(s, pid);
  const d1 = d6();
  const d2 = d6();
  t.dice = [d1, d2];
  t.power = Math.max(0, Math.min(1, Number(power) || 0.5));
  s.rollSeq += 1;
  const doubles = d1 === d2;
  const total = d1 + d2;
  let kind = 'move';
  if (p.jail) {
    if (doubles) {
      p.jail = 0;
      t.again = false;
      kind = 'escape';
      log(s, `🎲 ${nm(s, pid)} rolled ${d1}+${d2}, doubles! Out of Jail.`);
    } else if (p.jail >= 3) {
      p.jail = 0;
      t.again = false;
      kind = 'fine';
      log(s, `🎲 ${nm(s, pid)} rolled ${d1}+${d2}. Third try, so they pay the ${money(JAIL_FINE)} fine and leave Jail.`);
      charge(s, pid, null, JAIL_FINE, 'the jail fine', true);
    } else {
      p.jail += 1;
      t.stage = 'end';
      t.pending = null;
      log(s, `🎲 ${nm(s, pid)} rolled ${d1}+${d2}, no doubles. Still in Jail.`);
      return;
    }
  } else {
    if (doubles) t.doubles += 1;
    if (t.doubles >= 3) {
      kind = 'speeding';
      log(s, `🎲 ${nm(s, pid)} rolled doubles three times in a row. Speeding!`);
    } else {
      t.again = doubles;
      log(s, `🎲 ${nm(s, pid)} rolled ${d1}+${d2} = ${total}${doubles ? ', doubles! Roll again after this move.' : '.'}`);
    }
  }
  t.pending = { total, doubles, kind };
  t.stage = 'rolled';
  t.goBy = now + GO_WAIT_MS;
}

function doMove(s) {
  const t = s.turn;
  const p = P(s, t.pid);
  const pend = t.pending;
  t.pending = null;
  t.goBy = null;
  s.moveSeq += 1;
  s.trace = { seq: s.moveSeq, pid: p.id, from: p.pos, segs: [] };
  if (!pend) { afterLanding(s); return; }
  if (pend.kind === 'speeding') {
    sendToJail(s, p);
    return;
  }
  moveBy(s, p, pend.total);
  log(s, `📍 ${nm(s, p.id)} landed on ${spaceOf(p.pos).name}.`);
  t.stage = 'landed';
  land(s, p, pend.total);
  afterLanding(s);
}

// ---------- auctions ----------
function startAuction(s, now, fire) {
  const i = fire != null ? fire : P(s, s.turn.pid).pos;
  s.auction = { space: i, high: 0, bidder: null, endsAt: now + AUCTION_MS, out: [], fire: fire != null };
  s.turn.stage = 'auction';
  log(s, `🔨 ${SPACES[i].name} is up for auction! Anyone can bid.`);
}

// The auction ends early once nobody but the top bidder is still in (everyone else withdrew,
// went bankrupt or left), or once everyone has withdrawn without a bid.
function auctionSettled(s, ctx) {
  const a = s.auction;
  const stillIn = s.players.filter((p) => !p.bankrupt && p.id !== a.bidder && !a.out.includes(p.id) && ctx.present.has(p.id));
  return stillIn.length === 0;
}

function closeAuction(s) {
  const a = s.auction;
  s.auction = null;
  const sp = SPACES[a.space];
  const b = a.bidder && P(s, a.bidder);
  if (b && !b.bankrupt && b.money >= a.high) {
    b.money -= a.high;
    cashEv(s, b.id, null, a.high, `winning ${sp.name}`, '🔨');
    s.owner[a.space] = b.id;
    log(s, `🔨 Sold! ${nm(s, b.id)} won ${sp.name} for ${money(a.high)}.`);
  } else {
    log(s, `🔨 No winning bid. ${sp.name} stays with the bank.`);
  }
  if (a.fire) { s.turn.stage = 'roll'; return; }
  s.turn.stage = 'landed';
  afterLanding(s);
}

// ---------- bankruptcy & turns ----------
function finish(s, why) {
  const alive = s.players.filter((p) => !p.bankrupt).sort((a, b) => netWorth(s, b.id) - netWorth(s, a.id));
  s.standings = alive.map((p) => ({ id: p.id, worth: netWorth(s, p.id) }))
    .concat(s.outOrder.slice().reverse().map((id) => ({ id, worth: 0, out: true })));
  s.winner = alive[0] ? alive[0].id : null;
  s.over = true;
  s.phase = 'over';
  s.auction = null;
  log(s, `🏆 ${why} ${nm(s, s.winner)} runs the 6ix!`);
}

function nextTurn(s) {
  const n = s.players.length;
  const idx = s.players.findIndex((p) => p.id === s.turn.pid);
  for (let k = 1; k <= n; k++) {
    const j = (idx + k) % n;
    const q = s.players[j];
    if (!q.bankrupt) {
      if (j <= idx) newRound(s);
      s.turn = { pid: q.id, stage: 'roll', doubles: 0, dice: null, again: false, pending: null };
      onTurnStart(s, q);
      return;
    }
  }
}

function newRound(s) {
  s.round = (s.round || 1) + 1;
  s.calmRounds = (s.calmRounds || 0) + 1;
  finRound(s);
  if (s.overtime || s.endsAt || (s.rules && s.rules.overtime === false)) return;
  const after = overtimeRule(s, 'overtimeRounds', OVERTIME_ROUNDS);
  if (s.calmRounds >= after) {
    s.overtime = true;
    const pay = { none: 'Payday is closed', half: 'Payday pays half', full: 'Payday still pays' }[overtimeRule(s, 'overtimePayday', 'none')];
    const x = overtimeRule(s, 'overtimeRent', 2);
    log(s, `⏱️ OVERTIME! Nobody has gone broke in a long time: ${pay}, the pot is closed and every rent is ×${x} until someone wins.`);
  }
}

// A player who leaves the game for good (or is removed by the host) retires: their streets go back
// to the bank and the game stops waiting for them.
function playerLeft(s, pid) {
  const p = P(s, pid);
  if (!p || p.bankrupt || s.over) return;
  goBankrupt(s, pid, 'left');
}

function goBankrupt(s, pid, how = 'bankrupt') {
  const p = P(s, pid);
  if (s.fin) {
    p.money += portfolio(s, pid);
    MARKETS.forEach((k) => { delete s.fin.stocks[k].holders[pid]; });
    delete s.fin.loans[pid];
    p.money += bondsValue(s, pid) + fundsValue(s, pid);
    if (s.fin.bonds) delete s.fin.bonds[pid];
    if (s.fin.funds) { delete s.fin.funds[pid]; for (const f of Object.values(s.fin.funds)) delete f[pid]; }
    s.fin.orders = (s.fin.orders || []).filter((o) => o.pid !== pid);
    for (const [id, pu] of Object.entries(s.popups || {})) if (pu.owner === pid) delete s.popups[id];
    if (s.fin.shorts) delete s.fin.shorts[pid];
    s.fin.deals = (s.fin.deals || []).filter((d) => d.from !== pid && d.to !== pid);
    if (s.fin.buyout && (s.fin.buyout.from === pid || s.fin.buyout.to === pid)) s.fin.buyout = null;
  }
  const debt = s.debts.find((d) => d.pid === pid);
  const to = debt ? debt.to : null;
  SPACES.forEach((sp, i) => {
    if (s.owner[i] !== pid) return;
    if (s.houses[i]) { p.money += (s.houses[i] * buildCost(s, i)) / 2; s.houses[i] = 0; }
    if (to) s.owner[i] = to;
    else { delete s.owner[i]; delete s.mortgaged[i]; if (s.fin) { if (s.fin.mort) delete s.fin.mort[i]; if (s.fin.stakes) delete s.fin.stakes[i]; } if (s.rules && s.rules.fireSale && s.rules.auctions) (s.fireSale || (s.fireSale = [])).push(i); }
  });
  if (to) {
    const c = P(s, to);
    c.money += p.money;
    c.jailCards += p.jailCards;
  } else {
    for (let k = 0; k < p.jailCards; k++) s.discard.push(jailCardIndex(s));
  }
  p.money = 0;
  p.jailCards = 0;
  p.bankrupt = true;
  s.outOrder.push(pid);
  s.calmRounds = 0;
  s.debts = s.debts.filter((d) => d.pid !== pid && d.to !== pid);
  s.trades = s.trades.filter((t) => t.from !== pid && t.to !== pid);
  if (s.auction && s.auction.bidder === pid) { s.auction.bidder = null; s.auction.high = 0; }
  if (how === 'left') log(s, `🚪 ${nm(s, pid)} left the game${to ? `; everything goes to ${nm(s, to)}` : ', and their streets went back to the bank'}.`);
  else log(s, `💀 ${nm(s, pid)} went bankrupt${to ? ` and everything goes to ${nm(s, to)}` : ''}!`);
  const alive = s.players.filter((q) => !q.bankrupt);
  if (alive.length <= 1) return finish(s, 'Last one standing!');
  if (s.turn.pid === pid) { if (s.auction) s.auction = null; nextTurn(s); }
}

// ---------- building & mortgages ----------
function assertOwner(s, pid, i) {
  assert(Number.isInteger(i) && i >= 0 && i < N && buyable(i), 'Pick one of your properties.');
  assert(s.owner[i] === pid, "You don't own that.");
}

function build(s, pid, i) {
  assertOwner(s, pid, i);
  const sp = SPACES[i];
  if (sp.type === 'transit' && transitSets(s)) return upgradeTransit(s, pid, i);
  assert(sp.type === 'prop', 'You can only build on coloured streets.');
  assert(ownsSet(s, pid, sp.group), 'You need the whole colour set to build.');
  const set = groupSpaces(sp.group);
  assert(set.every((j) => !s.mortgaged[j]), 'Unmortgage the whole set before building.');
  const h = s.houses[i] || 0;
  assert(h < 5, 'That already has a hotel.');
  assert(h <= Math.min(...set.map((j) => s.houses[j] || 0)), 'Build evenly: add to the other streets in the set first.');
  if (s.rules && s.rules.limited) {
    const sup = supply(s);
    if (h < 4) assert(sup.houses > 0, 'The bank is out of houses! Wait for someone to sell, or build a hotel.');
    else assert(sup.hotels > 0, 'The bank is out of hotels!');
  }
  const cost = houseCost(s, sp.group);
  const p = P(s, pid);
  assert(p.money >= cost, `A building costs ${money(cost)}.`);
  p.money -= cost;
  cashEv(s, pid, null, cost, `building on ${sp.name}`, '🏗️');
  s.houses[i] = h + 1;
  log(s, `🏗️ ${nm(s, pid)} built ${h + 1 === 5 ? 'a hotel' : `house #${h + 1}`} on ${sp.name}.`);
}

const TRANSIT_LEVELS = ['', 'Terminal', 'Express Line'];
function upgradeTransit(s, pid, i) {
  const pr = pairOf(i); const h = s.houses[i] || 0;
  assert(pr.every((j) => s.owner[j] === pid), `Own both ${pr.map((j) => SPACES[j].name).join(' and ')} to upgrade.`);
  assert(pr.every((j) => !s.mortgaged[j]), 'Unmortgage both stops first.');
  assert(h < 2, 'That already has an Express Line.');
  assert(h <= Math.min(...pr.map((j) => s.houses[j] || 0)), 'Upgrade evenly: do the other stop first.');
  const p = P(s, pid);
  assert(p.money >= TRANSIT_UP, `An upgrade costs ${money(TRANSIT_UP)}.`);
  p.money -= TRANSIT_UP;
  cashEv(s, pid, null, TRANSIT_UP, `upgrading ${SPACES[i].name}`, '🏗️');
  s.houses[i] = h + 1;
  log(s, `🏗️ ${nm(s, pid)} built ${h === 0 ? 'a Terminal' : 'an Express Line'} at ${SPACES[i].name}.`);
}
function sellBuilding(s, pid, i) {
  assertOwner(s, pid, i);
  const sp = SPACES[i];
  const h = s.houses[i] || 0;
  if (sp.type === 'transit' && transitSets(s) && h > 0) {
    const pr = pairOf(i);
    assert(h >= Math.max(...pr.map((j) => s.houses[j] || 0)), 'Sell evenly: the other stop first.');
    s.houses[i] = h - 1; P(s, pid).money += TRANSIT_UP / 2;
    cashEv(s, null, pid, TRANSIT_UP / 2, `selling an upgrade at ${sp.name}`, '🏚️');
    log(s, `🏚️ ${nm(s, pid)} sold the ${TRANSIT_LEVELS[h]} at ${sp.name} for ${money(TRANSIT_UP / 2)}.`);
    return;
  }
  assert(sp.type === 'prop' && h > 0, 'There is nothing built there.');
  const set = groupSpaces(sp.group);
  assert(h >= Math.max(...set.map((j) => s.houses[j] || 0)), 'Sell evenly: sell from the busier streets first.');
  if (h === 5 && s.rules && s.rules.limited) assert(supply(s).houses >= 4, "The bank doesn't have 4 houses to break this hotel down into.");
  s.houses[i] = h - 1;
  P(s, pid).money += GROUPS[sp.group].house / 2;
  cashEv(s, null, pid, GROUPS[sp.group].house / 2, `selling a building on ${sp.name}`, '🏚️');
  log(s, `🏚️ ${nm(s, pid)} sold a building on ${sp.name} for ${money(GROUPS[sp.group].house / 2)}.`);
}

function mortgage(s, pid, i, kind) {
  assertOwner(s, pid, i);
  const sp = SPACES[i];
  assert(!s.mortgaged[i], 'Already mortgaged.');
  if (sp.group || sp.type === 'transit') assert(buildSet(s, i).every((j) => !s.houses[j]), 'Sell the buildings in this set first.');
  const value = Math.floor(mortgageValue(s, i) * (1 - stakeOf(s, i)));
  s.mortgaged[i] = true;
  if (s.fin) {
    const k = kind === 'fixed' ? 'fixed' : 'variable';
    (s.fin.mort || (s.fin.mort = {}))[i] = { principal: value, kind: k, rate: k === 'fixed' ? Math.max(0.03, Math.round((baseRate(s) - 0.02) * 1000) / 1000) : null };
  }
  P(s, pid).money += value;
  cashEv(s, null, pid, value, `mortgaging ${sp.name}`, '🏦');
  const m = mortOf(s, i);
  log(s, `🏦 ${nm(s, pid)} mortgaged ${sp.name} for ${money(value)}${m ? ` (${m.kind}, ${Math.round(mortRate(s, m) * 100)}% a Payday${m.kind === 'variable' ? ' for now' : ''})` : ''}.`);
}

function unmortgage(s, pid, i) {
  assertOwner(s, pid, i);
  const sp = SPACES[i];
  assert(s.mortgaged[i], "That isn't mortgaged.");
  const cost = unmortgageCost(s, i);
  const p = P(s, pid);
  assert(p.money >= cost, `Unmortgaging costs ${money(cost)}.`);
  p.money -= cost;
  cashEv(s, pid, null, cost, `unmortgaging ${sp.name}`, '🏦');
  delete s.mortgaged[i];
  if (s.fin && s.fin.mort) delete s.fin.mort[i];
  log(s, `🏦 ${nm(s, pid)} paid ${money(cost)} to unmortgage ${sp.name}.`);
}

// ---------- trades ----------
function cleanSide(side) {
  const m = Math.max(0, Math.floor(Number(side && side.money) || 0));
  const props = Array.isArray(side && side.props) ? [...new Set(side.props.map(Number))] : [];
  const out = { money: m, props };
  // Finance: shares ({ market: n }) and a rent deal (this side pays pct of its rent in a market for some rounds)
  const sh = side && side.shares && typeof side.shares === 'object' ? side.shares : {};
  const shares = {};
  for (const [k, n] of Object.entries(sh)) if (MARKETS.includes(k) && Math.floor(Number(n)) > 0) shares[k] = Math.min(FIN.maxShares, Math.floor(Number(n)));
  if (Object.keys(shares).length) out.shares = shares;
  const d = side && side.deal;
  if (d && MARKETS.includes(d.k) && FIN.dealPcts.includes(Number(d.pct)) && FIN.dealRounds.includes(Number(d.rounds))) out.deal = { k: d.k, pct: Number(d.pct), rounds: Number(d.rounds) };
  return out;
}
const sideEmpty = (x) => !x.money && !x.props.length && !x.shares && !x.deal;
// can this player give these shares and this rent deal (and can the other side take the shares)?
function finSideOk(s, giver, taker, side) {
  if (!side.shares && !side.deal) return;
  assert(s.fin, 'Shares and rent deals need the Finance Bro edition.');
  for (const [k, n] of Object.entries(side.shares || {})) {
    const st = s.fin.stocks[k];
    assert((st.holders[giver] || 0) >= n, `${nm(s, giver)} doesn't hold ${n} ${k} share${n === 1 ? '' : 's'}.`);
    assert((st.holders[taker] || 0) + n <= FIN.perPlayerSet, `${nm(s, taker)} can hold at most ${FIN.perPlayerSet} shares of one set.`);
  }
  const moving = Object.values(side.shares || {}).reduce((a, x) => a + x, 0);
  assert(heldBy(s, taker) + moving <= FIN.perPlayerTotal, `${nm(s, taker)} can hold at most ${FIN.perPlayerTotal} shares in all.`);
  if (side.deal) assert(marketSpaces(side.deal.k).some((i) => s.owner[i] === giver), `${nm(s, giver)} owns no streets there to share the rent of.`);
}
// expected rent a player collects in a market each round (for pricing rent deals)
const rentPerRound = (s, pid, k) => marketSpaces(k).reduce((a, i) => a + (s.owner[i] === pid && !s.mortgaged[i] ? rentFor(s, i, 7) * payingLandings(s, i, 1) : 0), 0);
const dealValue = (s, giver, d) => Math.round(rentPerRound(s, giver, d.k) * (d.pct / 100) * d.rounds);

function tradable(s, pid, props) {
  for (const i of props) {
    assertOwner(s, pid, i);
    const g = SPACES[i].group;
    if (g) assert(groupSpaces(g).every((j) => !s.houses[j]), `Sell the buildings on the ${g} set before trading it.`);
    if (SPACES[i].type === 'transit') assert(buildSet(s, i).every((j) => !s.houses[j]), 'Sell the transit upgrades before trading it.');
  }
}

function proposeTrade(s, pid, act) {
  const to = act.to;
  if (P(s, pid)) P(s, pid).tradeTurn = P(s, pid).turns;
  const partner = P(s, to);
  assert(partner && !partner.bankrupt && to !== pid, 'Pick another player still in the game.');
  const give = cleanSide(act.give);
  const get = cleanSide(act.get);
  assert(!sideEmpty(give) || !sideEmpty(get), 'Add something to the trade.');
  tradable(s, pid, give.props);
  tradable(s, to, get.props);
  finSideOk(s, pid, to, give); finSideOk(s, to, pid, get);
  assert(P(s, pid).money >= give.money, "You don't have that much cash.");
  s.trades = s.trades.filter((t) => !(t.from === pid && t.to === to));
  s.trades.push({ id: s.tradeSeq++, from: pid, to, give, get });
  log(s, `📨 ${nm(s, pid)} sent ${nm(s, to)} a trade offer.`);
}

// Finance: a trade's market value (cash + streets at today's value, mortgaged at half)
const sideValue = (s, side, giver) => side.money + side.props.reduce((a, i) => a + (s.mortgaged[i] ? (mortOf(s, i) ? valueOf(s, i) - mortOf(s, i).principal : valueOf(s, i) / 2) : valueOf(s, i)) * (1 - stakeOf(s, i)), 0)
  + Object.entries(side.shares || {}).reduce((a, [k, n]) => a + n * Math.floor(sharePrice(s, k, Math.max(0, sharesOut(s.fin.stocks[k]) - 1)) * FIN.spread), 0)
  + (side.deal && giver ? dealValue(s, giver, side.deal) : 0);
// Finance: trades move the market. Each side pays a 5% land transfer tax on the streets it receives (into the
// pot, or the bank), the sale price is recorded, and a sale above or below market value nudges that set's
// demand (at most 5% a trade, so friends can't pump a set by trading at silly prices).
function moveFinSide(s, giver, taker, side) {
  for (const [k, n] of Object.entries(side.shares || {})) {
    const st = s.fin.stocks[k];
    const have = st.holders[giver] || 0;
    const value = n * Math.floor(sharePrice(s, k, sharesOut(st) - 1) * FIN.spread);
    const paid = ((s.fin.paid || {})[giver] || {})[k] || 0;
    const basis = have === n ? paid : Math.round((paid * n) / have);
    addPaid(s, giver, k, -basis);
    const real = s.fin.realised || (s.fin.realised = {});
    real[giver] = (real[giver] || 0) + value - basis;
    addPaid(s, taker, k, value);
    if (have === n) delete st.holders[giver]; else st.holders[giver] = have - n;
    st.holders[taker] = (st.holders[taker] || 0) + n;
  }
  if (side.deal) {
    const deals = s.fin.deals || (s.fin.deals = []);
    deals.push({ id: (s.fin.dealSeq = (s.fin.dealSeq || 0) + 1), from: giver, to: taker, k: side.deal.k, pct: side.deal.pct, until: (s.round || 1) + side.deal.rounds });
  }
}
// a rent deal pays its share of a rent the owner just collected
function payRentDeals(s, owner, i, rent) {
  for (const d of (s.fin.deals || [])) {
    if (d.from !== owner || d.k !== marketOf(i) || !P(s, d.to) || P(s, d.to).bankrupt) continue;
    const x = Math.min(Math.floor((rent * d.pct) / 100), P(s, owner).money);
    if (x <= 0) continue;
    P(s, owner).money -= x; P(s, d.to).money += x;
    cashEv(s, owner, d.to, x, `a rent deal on ${SPACES[i].name}`, '🤝');
  }
}
function tradeMarket(s, t) {
  for (const [side, other, buyer] of [[t.give, t.get, t.to], [t.get, t.give, t.from]]) {
    if (!side.props.length) continue;
    const val = sideValue(s, { money: 0, props: side.props });
    const paid = sideValue(s, other, other === t.give ? t.from : t.to);
    const tax = Math.round(val * FIN.transferTax);
    if (tax) charge(s, buyer, null, tax, 'land transfer tax on a trade', s.usePot);
    const ratio = val ? paid / val : 1;
    const lastSale = s.fin.lastSale || (s.fin.lastSale = {});
    for (const i of side.props) lastSale[i] = { ratio: Math.round(ratio * 100) / 100, round: s.round || 1 };
    const d = Math.max(-FIN.tradeNudge, Math.min(FIN.tradeNudge, (ratio - 1) * 0.1));
    for (const k of new Set(side.props.map(marketOf))) {
      const st = s.fin.stocks[k];
      const d0 = st.demand; setDemand(st, st.demand * (1 + d));
      if (Math.abs(st.demand - d0) > 0.0005) noteMove(st, { k: 'sale', d: st.demand - d0, ratio });
    }
    log(s, `🧾 ${side.props.map((i) => SPACES[i].name).join(' + ')} sold for ${Math.round(ratio * 100)}% of market value${tax ? ` (${money(tax)} land transfer tax)` : ''}.`);
  }
}
// Buyout offers (lobby option): once a round, offer at least 150% of a street's value. No buildings in its
// set, and it can't break up a complete set. The net-worth leader can't make them. The owner accepts, or
// refuses by paying 10% of the offer into the pot (not to the bidder, so spraying offers earns nothing).
// No answer in time counts as a refusal with no fee.
const leaderId = (s) => { const a = s.players.filter((q) => !q.bankrupt).sort((x, y) => netWorth(s, y.id) - netWorth(s, x.id)); return a.length > 1 ? a[0].id : null; };
const buyoutMinFor = (s, i) => Math.ceil(valueOf(s, i) * FIN.buyoutMin);
function buyoutBlock(s, pid, i) {
  if (!s.fin || !s.rules.buyouts) return 'Buyout offers are off in this game.';
  const o = s.owner[i]; const sp = SPACES[i];
  if (!o || o === pid) return 'Pick a street another player owns.';
  if (s.fin.buyout) return 'Another buyout offer is waiting for an answer.';
  if (leaderId(s) === pid) return 'The richest player can\'t make buyout offers.';
  if (P(s, pid).buyoutRound === s.round) return 'One buyout offer a round.';
  if (sp.group && groupSpaces(sp.group).some((j) => s.houses[j])) return 'Not while its set has buildings.';
  if (sp.group && groupSpaces(sp.group).every((j) => s.owner[j] === o)) return 'It would break up a complete set.';
  return null;
}
function makeBuyout(s, pid, act, now) {
  const i = Number(act.space);
  const why = buyoutBlock(s, pid, i);
  assert(!why, why || '');
  const amount = Math.max(buyoutMinFor(s, i), Math.floor(Number(act.amount) || 0));
  assert(P(s, pid).money >= amount, `That needs ${money(amount)} in cash.`);
  P(s, pid).buyoutRound = s.round;
  s.fin.buyout = { from: pid, to: s.owner[i], i, amount, by: (now || Date.now()) + FIN.buyoutMs };
  log(s, `💼 ${nm(s, pid)} offered ${nm(s, s.owner[i])} ${money(amount)} (${Math.round((amount / valueOf(s, i)) * 100)}% of value) for ${SPACES[i].name}.`);
}
function answerBuyout(s, pid, accept, timedOut) {
  const b = s.fin.buyout;
  assert(b && (timedOut || b.to === pid), 'There is no buyout offer for you.');
  s.fin.buyout = null;
  if (s.owner[b.i] !== b.to || P(s, b.from).money < b.amount) { log(s, `💼 The buyout of ${SPACES[b.i].name} fell through.`); return; }
  if (accept) {
    const t = { from: b.from, to: b.to, give: { money: b.amount, props: [] }, get: { money: 0, props: [b.i] } };
    tradeMarket(s, t);
    P(s, b.from).money -= b.amount; P(s, b.to).money += b.amount;
    cashEv(s, b.from, b.to, b.amount, `buying ${SPACES[b.i].name}`, '💼');
    s.owner[b.i] = b.from;
    log(s, `💼 ${nm(s, b.to)} accepted: ${SPACES[b.i].name} now belongs to ${nm(s, b.from)}.`);
  } else if (timedOut) log(s, `💼 ${nm(s, b.to)} didn't answer: the buyout of ${SPACES[b.i].name} lapsed.`);
  else {
    const fee = Math.min(Math.round(b.amount * FIN.buyoutFee), P(s, b.to).money);
    if (fee) charge(s, b.to, null, fee, `refusing a buyout of ${SPACES[b.i].name}`, true);
    log(s, `💼 ${nm(s, b.to)} refused the buyout of ${SPACES[b.i].name}${fee ? ` and paid ${money(fee)} into the pot` : ''}.`);
  }
}
function acceptTrade(s, pid, id) {
  const t = s.trades.find((x) => x.id === id);
  assert(t && t.to === pid, 'That offer is gone.');
  tradable(s, t.from, t.give.props);
  tradable(s, t.to, t.get.props);
  finSideOk(s, t.from, t.to, t.give); finSideOk(s, t.to, t.from, t.get);
  const a = P(s, t.from);
  const b = P(s, t.to);
  assert(a.money >= t.give.money, `${nm(s, t.from)} no longer has enough cash.`);
  assert(b.money >= t.get.money, "You don't have enough cash for this.");
  if (t.give.money) cashEv(s, t.from, t.to, t.give.money, 'a trade', '🤝');
  if (t.get.money) cashEv(s, t.to, t.from, t.get.money, 'a trade', '🤝');
  a.money += t.get.money - t.give.money;
  b.money += t.give.money - t.get.money;
  if (s.fin) tradeMarket(s, t);
  t.give.props.forEach((i) => { s.owner[i] = t.to; });
  t.get.props.forEach((i) => { s.owner[i] = t.from; });
  if (s.fin) { moveFinSide(s, t.from, t.to, t.give); moveFinSide(s, t.to, t.from, t.get); }
  s.trades = s.trades.filter((x) => x.id !== id);
  const describe = (side) => [side.money ? money(side.money) : null, ...side.props.map((i) => SPACES[i].name), ...Object.entries(side.shares || {}).map(([k, n]) => `${n} ${k} share${n === 1 ? '' : 's'}`), side.deal ? `${side.deal.pct}% of their ${side.deal.k} rent for ${side.deal.rounds} rounds` : null].filter(Boolean).join(' + ') || 'nothing';
  log(s, `🤝 Deal! ${nm(s, t.from)} gave ${describe(t.give)} for ${nm(s, t.to)}'s ${describe(t.get)}.`);
}

// ---------- actions ----------
function action(s, pid, act, ctx) {
  actionInner(s, pid, act, ctx);
  if (s.fin) checkSets(s, ctx.now);
}
function actionInner(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  const me = P(s, pid);
  assert(me, "You're not in this game.");
  assert(!me.bankrupt, "You're bankrupt, so you can only watch.");
  const t = s.turn;
  const myTurn = t.pid === pid;
  const blocked = s.debts.length > 0 || !!(s.fin && s.fin.ipo && ['roll', 'go', 'endTurn'].includes(act.type));
  const i = Number(act.space);
  switch (act.type) {
    case 'roll':
      assert(myTurn && t.stage === 'roll', "It's not your roll.");
      assert(!blocked, 'Settle the debts first.');
      rollDice(s, pid, act.power, ctx.now);
      break;
    case 'go':
      assert(myTurn && t.stage === 'rolled', 'Roll the dice first.');
      assert(!blocked, 'Settle the debts first.');
      doMove(s);
      break;
    case 'payJail':
      assert(myTurn && t.stage === 'roll' && me.jail, "You're not in Jail.");
      assert(me.money >= JAIL_FINE, `You need ${money(JAIL_FINE)}.`);
      me.money -= JAIL_FINE;
      credit(s, null, JAIL_FINE, true);
      cashEv(s, pid, null, JAIL_FINE, 'the jail fine', '🚔');
      me.jail = 0;
      log(s, `🔓 ${nm(s, pid)} paid ${money(JAIL_FINE)} to get out of Jail.`);
      break;
    case 'useJailCard':
      assert(myTurn && t.stage === 'roll' && me.jail && me.jailCards > 0, "You can't use that now.");
      me.jailCards -= 1;
      me.jail = 0;
      s.discard.push(jailCardIndex(s));
      log(s, `🔓 ${nm(s, pid)} used a Get Out of Jail Free card.`);
      break;
    case 'buy': {
      assert(myTurn && t.stage === 'buy', 'Nothing to buy right now.');
      const pos = me.pos;
      if (pos >= N) { buyPopup(s, pid, pos); t.stage = 'landed'; afterLanding(s); break; }
      const sp = SPACES[pos];
      assert(me.money >= sp.price, `You need ${money(sp.price)}. Mortgage something, or send it to auction.`);
      me.money -= sp.price;
      cashEv(s, pid, null, sp.price, `buying ${sp.name}`, '🏠');
      s.owner[pos] = pid;
      log(s, `🏠 ${nm(s, pid)} bought ${sp.name} for ${money(sp.price)}.`);
      t.stage = 'landed';
      afterLanding(s);
      break;
    }
    case 'decline':
      assert(myTurn && t.stage === 'buy', 'Nothing to decline.');
      if (me.pos >= N) { log(s, `${nm(s, pid)} passed on the ${POPUPS[me.pos - N].name} pop-up.`); t.stage = 'landed'; afterLanding(s); break; }
      if (s.rules && !s.rules.auctions) {
        log(s, `${nm(s, pid)} passed on ${SPACES[me.pos].name}. It stays unsold.`);
        t.stage = 'landed';
        afterLanding(s);
      } else startAuction(s, ctx.now);
      break;
    case 'bid': {
      const a = s.auction;
      assert(a, 'Too late: that auction just ended.');
      assert(!a.out.includes(pid), 'You withdrew from this auction.');
      const amount = Math.floor(Number(act.amount));
      assert(amount > a.high, `Bid more than ${money(a.high)}.`);
      assert(amount <= me.money, "You don't have that much cash.");
      a.high = amount;
      a.bidder = pid;
      a.endsAt = Math.max(a.endsAt, ctx.now + BID_EXTEND_MS);
      log(s, `🙋 ${nm(s, pid)} bid ${money(amount)}.`);
      break;
    }
    case 'withdraw': {
      const a = s.auction;
      assert(a, 'Too late: that auction just ended.');
      assert(a.bidder !== pid, "You're the top bidder, so you can't withdraw.");
      assert(!a.out.includes(pid), 'You already withdrew.');
      a.out.push(pid);
      log(s, `🚪 ${nm(s, pid)} withdrew from the auction.`);
      break;
    }
    case 'endTurn':
      assert(myTurn && t.stage === 'end', t.stage === 'roll' ? 'Roll first!' : "You can't end your turn yet.");
      assert(!blocked, 'Settle the debts first.');
      nextTurn(s);
      break;
    case 'build': assert(!s.auction, 'Wait for the auction to finish.'); build(s, pid, i); break;
    case 'sell': sellBuilding(s, pid, i); break;
    case 'mortgage': mortgage(s, pid, i, act.kind); break;
    case 'unmortgage': unmortgage(s, pid, i); break;
    case 'payDebt': {
      const d = s.debts.find((x) => x.pid === pid);
      assert(d, "You don't owe anything.");
      assert(me.money >= d.amount, `You need ${money(d.amount)}. Sell buildings, mortgage or trade to raise it.`);
      me.money -= d.amount;
      credit(s, d.to, d.amount, d.toPot);
      cashEv(s, pid, d.to, d.amount, d.why, '💸');
      s.debts = s.debts.filter((x) => x !== d);
      log(s, `✅ ${nm(s, pid)} paid off ${money(d.amount)} for ${d.why}.`);
      break;
    }
    case 'bankrupt':
      assert(s.debts.some((x) => x.pid === pid), 'You can only go bankrupt when you owe money you can\'t pay.');
      goBankrupt(s, pid);
      break;
    case 'buyShares': case 'sellShares': case 'loan': case 'repay': finAction(s, pid, act); break;
    case 'buyBond': case 'sellBond': case 'sellStake': case 'buyStake': case 'buyFund': case 'sellFund': case 'cancelOrder':
      assert(s.fin, 'That needs the Finance Bro edition.');
      if ((act.type === 'buyBond' || act.type === 'buyFund') && s.turn.pid !== pid) { queueOrder(s, pid, act); break; }
      toolAction(s, pid, act); break;
    case 'goPublic': case 'goPrivate':
      assert(s.fin && s.fin.ipo && s.fin.ipo.pid === pid, 'Nothing to decide.');
      decideIpo(s, pid, act.type === 'goPrivate');
      break;
    case 'propose': proposeTrade(s, pid, act); break;
    case 'acceptTrade': acceptTrade(s, pid, Number(act.id)); break;
    case 'buyout': makeBuyout(s, pid, act, ctx.now); break;
    case 'short': case 'cover': finAction(s, pid, act); break;
    case 'buyoutReply': answerBuyout(s, pid, !!act.accept); break;
    case 'declineTrade': {
      const tr = s.trades.find((x) => x.id === Number(act.id));
      assert(tr && (tr.to === pid || tr.from === pid), 'That offer is gone.');
      s.trades = s.trades.filter((x) => x !== tr);
      log(s, tr.from === pid ? `${nm(s, pid)} withdrew a trade offer.` : `🙅 ${nm(s, pid)} turned down ${nm(s, tr.from)}'s offer.`);
      break;
    }
    default:
      assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

// ---------- admin edits (from the password-locked control panel) ----------
function adminAction(s, act, ctx) {
  const who = (pid) => { const p = P(s, pid); assert(p && !p.bankrupt, 'Pick a player still in the game.'); return p; };
  const space = (i) => { const n = Number(i); assert(Number.isInteger(n) && n >= 0 && n < N, 'Pick a space.'); return n; };
  switch (act.type) {
    case 'money': {
      const p = who(act.pid);
      const delta = Math.round(Number(act.delta) || 0);
      assert(delta, 'Enter an amount.');
      p.money = Math.max(0, p.money + delta);
      cashEv(s, delta < 0 ? p.id : null, delta > 0 ? p.id : null, Math.abs(delta), 'the admin', '🛠️');
      log(s, `🛠️ Admin ${delta > 0 ? 'gave' : 'took'} ${money(Math.abs(delta))} ${delta > 0 ? 'to' : 'from'} ${nm(s, p.id)}.`);
      break;
    }
    case 'move': {
      const p = who(act.pid);
      p.pos = space(act.space);
      if (p.jail && p.pos !== JAIL) p.jail = 0;
      log(s, `🛠️ Admin moved ${nm(s, p.id)} to ${SPACES[p.pos].name}.`);
      break;
    }
    case 'jail': {
      const p = who(act.pid);
      if (act.on) { const was = s.turn; sendToJail(s, p); if (was.pid !== p.id) s.turn = was; } else { p.jail = 0; log(s, `🛠️ Admin let ${nm(s, p.id)} out of Jail.`); }
      break;
    }
    case 'owner': {
      const i = space(act.space);
      assert(buyable(i), 'That space can\'t be owned.');
      if (act.pid) { who(act.pid); s.owner[i] = act.pid; } else { delete s.owner[i]; delete s.mortgaged[i]; }
      if (SPACES[i].group) groupSpaces(SPACES[i].group).forEach((j) => { if (!ownsSet(s, s.owner[j], SPACES[i].group)) s.houses[j] = 0; });
      log(s, `🛠️ Admin gave ${SPACES[i].name} to ${act.pid ? nm(s, act.pid) : 'the bank'}.`);
      break;
    }
    case 'houses': {
      const i = space(act.space);
      const n = Math.max(0, Math.min(5, Math.floor(Number(act.n) || 0)));
      assert(SPACES[i].type === 'prop' && s.owner[i], 'Pick an owned coloured street.');
      assert(!n || ownsSet(s, s.owner[i], SPACES[i].group), 'The owner needs the whole set for buildings.');
      s.houses[i] = n;
      if (n) delete s.mortgaged[i];
      log(s, `🛠️ Admin set ${SPACES[i].name} to ${n === 5 ? 'a hotel' : n ? `${n} house${n > 1 ? 's' : ''}` : 'no buildings'}.`);
      break;
    }
    case 'turn': {
      const p = who(act.pid);
      if (s.auction) s.auction = null;
      s.turn = { pid: p.id, stage: 'roll', doubles: 0, dice: null, again: false, pending: null };
      log(s, `🛠️ Admin made it ${nm(s, p.id)}'s turn.`);
      break;
    }
    case 'endAuction':
      assert(s.auction, 'There is no auction right now.');
      closeAuction(s);
      log(s, '🛠️ Admin closed the auction.');
      break;
    case 'overtime':
      s.overtime = !!act.on;
      if (act.on) s.calmRounds = 0;
      log(s, act.on ? '⏱️ OVERTIME! The admin started overtime.' : '🛠️ Admin ended overtime.');
      break;
    default:
      throw new GameError('Unknown admin action.');
  }
  check(s, ctx);
}
// A compact summary for the admin panel.
function adminView(s) {
  return {
    players: s.players.map((p) => ({ id: p.id, name: nm(s, p.id), money: p.money, pos: p.pos, space: spaceOf(p.pos).name, jail: p.jail, bankrupt: p.bankrupt })),
    turn: s.turn && s.turn.pid, stage: s.turn && s.turn.stage, auction: !!s.auction, overtime: !!s.overtime, over: !!s.over,
    owned: Object.keys(s.owner).map(Number).sort((a, b) => a - b).map((i) => ({ space: i, name: SPACES[i].name, owner: s.owner[i], houses: s.houses[i] || 0, mortgaged: !!s.mortgaged[i] })),
    spaces: SPACES.map((sp, i) => ({ i, name: sp.name, buyable: buyable(i), street: sp.type === 'prop' })),
  };
}

// A player who owes money and has been away for a minute would freeze the game. The bank settles for
// them: sells buildings (busiest streets first), mortgages streets, pays if that covers it, and otherwise
// declares them bankrupt so play carries on.
function autoSettle(s, d) {
  const p = P(s, d.pid);
  const mine = () => SPACES.map((sp, i) => i).filter((i) => s.owner[i] === p.id);
  if (s.fin) for (const k of MARKETS) { const n = s.fin.stocks[k].holders[p.id] || 0; if (n && p.money < d.amount) finAction(s, p.id, { type: 'sellShares', market: k, n }); }
  for (let guard = 0; p.money < d.amount && guard < 200; guard++) {
    const built = mine().filter((i) => (s.houses[i] || 0) > 0).sort((a, b) => s.houses[b] - s.houses[a]);
    let sold = false;
    for (const i of built) { try { sellBuilding(s, p.id, i); sold = true; break; } catch { /* uneven or no houses in the bank: try the next */ } }
    if (sold) continue;
    const free = mine().filter((i) => !s.mortgaged[i] && !(SPACES[i].group && groupSpaces(SPACES[i].group).some((j) => s.houses[j])));
    if (!free.length) break;
    mortgage(s, p.id, free[0]);
  }
  if (p.money >= d.amount) {
    p.money -= d.amount;
    credit(s, d.to, d.amount, d.toPot);
    cashEv(s, p.id, d.to, d.amount, d.why, '💸');
    s.debts = s.debts.filter((x) => x !== d);
    log(s, `🏦 ${nm(s, p.id)} was away, so the bank raised the money and paid ${money(d.amount)} for ${d.why}.`);
  } else {
    log(s, `🏦 ${nm(s, p.id)} was away and couldn't cover ${money(d.amount)} for ${d.why}.`);
    goBankrupt(s, p.id);
  }
}

// After a server restart: timers resume where they left off, with a little breathing room.
function restore(s, now, gap) {
  upgradeFin(s);
  if (s.endsAt) s.endsAt += gap;
  const t = s.turn;
  if (t) { if (t.goBy) t.goBy = Math.max(t.goBy + gap, now + 8000); t.awaySince = null; }
  (s.debts || []).forEach((d) => { d.awaySince = null; });
  if (s.auction) s.auction.endsAt = Math.max(s.auction.endsAt + gap, now + 8000);
}

function check(s, ctx) {
  if (s.fin && !s.fin.stocks[MARKETS[0]]) upgradeFin(s);
  if (s.over) return;
  if (s.endsAt && ctx.now >= s.endsAt) return finish(s, "Time's up!");
  if (s.auction && (ctx.now >= s.auction.endsAt || auctionSettled(s, ctx))) closeAuction(s);
  // fire sale: a bankrupt player's streets go under the hammer one by one, between turns
  if (!s.auction && s.fireSale && s.fireSale.length && s.turn.stage === 'roll' && !s.debts.length && !s.over) {
    const i = s.fireSale.shift();
    if (!s.owner[i]) { startAuction(s, ctx.now, i); log(s, `🔥 Fire sale from a bankruptcy: ${SPACES[i].name}.`); }
  }
  if (s.fin) { checkSets(s, ctx.now); if (s.fin.ipo && ctx.now >= s.fin.ipo.by) decideIpo(s, s.fin.ipo.pid, false); if (s.fin.buyout && ctx.now >= s.fin.buyout.by) answerBuyout(s, null, false, true); }
  const t = s.turn;
  if (t.stage === 'rolled' && !s.debts.length && ctx.now >= t.goBy) doMove(s);
  // debts owed by someone who has gone away: give them a minute, then the bank settles
  for (const d of [...s.debts]) {
    if (s.over) break;
    if (ctx.present.has(d.pid)) { d.awaySince = null; continue; }
    if (!d.awaySince) d.awaySince = ctx.now;
    else if (ctx.now - d.awaySince >= AWAY_GRACE_MS) autoSettle(s, d);
  }
  if (s.over) return;
  // Everyone waits their turn. Only if the current player has really gone (disconnected
  // for a full minute) is their turn skipped, so a phone briefly in the background is fine.
  if (!ctx.present.has(t.pid) && !s.auction && !s.debts.length) {
    if (!t.awaySince) t.awaySince = ctx.now;
    else if (ctx.now - t.awaySince >= AWAY_GRACE_MS) {
      log(s, `⏭️ ${nm(s, t.pid)} has been away for a minute, so their turn was skipped.`);
      nextTurn(s);
    }
  } else if (t.awaySince) t.awaySince = null;
}

function tick(s, ctx) {
  const before = `${s.logSeq}|${s.over}`;
  check(s, ctx);
  return `${s.logSeq}|${s.over}` !== before;
}

// Host's "force next phase": unstick whatever the game is waiting on.
function advance(s, ctx) {
  if (s.over) return;
  const t = s.turn;
  if (s.auction) closeAuction(s);
  else if (s.debts.length) goBankrupt(s, s.debts[0].pid);
  else if (t.stage === 'roll') rollDice(s, t.pid, 0.5, ctx.now);
  else if (t.stage === 'rolled') doMove(s);
  else if (t.stage === 'buy') { log(s, `⏭️ The host skipped buying ${SPACES[P(s, t.pid).pos].name}.`); t.stage = 'landed'; afterLanding(s); }
  else nextTurn(s);
  check(s, ctx);
}

// ---------- AI players ----------
// Returns the next action an AI player wants to take, or null to wait.
const BOT = {
  easy: { reserve: 60, greed: 0.85, build: 2.6, accept: 0.95 },
  normal: { reserve: 150, greed: 1.0, build: 2.0, accept: 1.1 },
  hard: { reserve: 220, greed: 1.2, build: 1.5, accept: 1.25 },
  // balance sims only: plays the property game like 'normal' but ignores the market (no shares, no loans unless broke)
  simple: { reserve: 150, greed: 1.0, build: 2.0, accept: 1.1, simple: true },
};
function propValue(s, pid, i) {
  const sp = SPACES[i];
  let v = sp.price;
  if (sp.group) {
    const set = groupSpaces(sp.group);
    const mine = set.filter((j) => s.owner[j] === pid).length;
    const theirs = new Set(set.map((j) => s.owner[j]).filter((o) => o && o !== pid));
    if (mine === set.length - 1 && !s.owner[i]) v *= 1.9; // completes my set
    else if (mine > 0) v *= 1.35;
    if (theirs.size === 1 && set.filter((j) => s.owner[j] && s.owner[j] !== pid).length === set.length - 1) v *= 1.5; // blocks a rival's set
  } else if (sp.type === 'transit' && transitSets(s)) {
    const other = pairOf(i).find((j) => j !== i);
    if (s.owner[other] === pid) v *= s.owner[i] ? 1.35 : 1.9; // completes my pair
    else if (s.owner[other]) v *= 1.5; // blocks a rival's pair
  } else if (sp.type === 'transit') v *= 1 + 0.3 * countOwned(s, pid, 'transit');
  return v;
}
function botAct(s, pid, ctx, level = 'normal') {
  if (s.over) return null;
  const me = P(s, pid);
  if (!me || me.bankrupt) return null;
  const cfg = BOT[level] || BOT.normal;
  const mineList = Object.keys(s.owner).map(Number).filter((i) => s.owner[i] === pid);

  const debt = s.debts.find((d) => d.pid === pid);
  if (debt) {
    if (me.money >= debt.amount) return { type: 'payDebt' };
    const built = mineList.filter((i) => s.houses[i] > 0).sort((a, b) => (s.houses[b] - s.houses[a]) || (SPACES[a].price - SPACES[b].price));
    for (const i of built) {
      const set = buildSet(s, i);
      // A hotel can only be broken down if the bank has 4 houses to give back.
      if (s.houses[i] === 5 && s.rules && s.rules.limited && supply(s).houses < 4) continue;
      if (s.houses[i] >= Math.max(...set.map((j) => s.houses[j] || 0))) return { type: 'sell', space: i };
    }
    if (s.fin) { const held = MARKETS.find((k) => s.fin.stocks[k].holders[pid]); if (held) return { type: 'sellShares', market: held, n: s.fin.stocks[held].holders[pid] }; }
    if (s.fin && bondUnits(s, pid)) return { type: 'sellBond', n: bondUnits(s, pid) };
    if (s.fin) { const t = Object.keys(fundsOf(s, pid))[0]; if (t) return { type: 'sellFund', target: t, n: fundsOf(s, pid)[t].u }; }
    // a stake keeps most of the rent coming, a mortgage adds interest: try the stake first
    if (s.fin && !cfg.simple) { const st = mineList.filter((i) => !s.mortgaged[i] && stakeOf(s, i) < 0.5).sort((a, b) => valueOf(s, b) - valueOf(s, a))[0]; if (st != null && stakeCash(s, st) >= Math.min(60, debt.amount - me.money)) return { type: 'sellStake', space: st }; }
    const canMortgage = mineList.filter((i) => !s.mortgaged[i] && buildSet(s, i).every((j) => !s.houses[j]))
      .sort((a, b) => propValue(s, pid, a) - propValue(s, pid, b));
    if (canMortgage.length) {
      // lock the rate if it's low or a hike is coming, float it if cuts are coming
      const e = s.fin && s.fin.econ; const fc = e && e.fc;
      const kind = !s.fin ? undefined : fc && ECON[fc.to].rate > baseRate(s) ? 'fixed' : fc && ECON[fc.to].rate < baseRate(s) ? 'variable' : baseRate(s) <= 0.08 ? 'fixed' : 'variable';
      return { type: 'mortgage', space: canMortgage[0], kind };
    }
    if (s.fin) { const need = Math.ceil((debt.amount - me.money) / 50) * 50; if (need <= maxBankLoan(s, pid)) return { type: 'loan', kind: 'bank', amount: need }; }
    return { type: 'bankrupt' };
  }
  if (s.debts.length) return null;
  if (s.fin && s.fin.buyout && s.fin.buyout.to === pid) {
    const b = s.fin.buyout;
    const keep = propValue(s, pid, b.i) * cfg.accept * (leaderId(s) === b.from ? 2 : 1);
    return { type: 'buyoutReply', accept: b.amount >= keep || me.money < b.amount * FIN.buyoutFee };
  }
  if (s.fin && s.fin.ipo) {
    if (s.fin.ipo.pid !== pid) return null;
    if (cfg.simple) return { type: 'goPublic' };
    const rich = me.money - s.fin.ipo.cost >= cfg.reserve * 2 + GROUPS[s.fin.ipo.k].house * 3;
    return { type: rich && GROUPS[s.fin.ipo.k].house >= 100 ? 'goPrivate' : 'goPublic' };
  }

  const offer = s.trades.find((t) => t.to === pid);
  if (offer) {
    const val = (side, giver) => side.money + side.props.reduce((n, i) => n + propValue(s, pid, i), 0) + (s.fin ? sideValue(s, { money: 0, props: [], shares: side.shares, deal: side.deal }, giver) : 0);
    // an offer that's gone stale (cash spent, a street gone or built on, shares sold): decline it
    const stale = (() => { try { tradable(s, offer.from, offer.give.props); tradable(s, pid, offer.get.props); if (s.fin) { finSideOk(s, offer.from, pid, offer.give); finSideOk(s, pid, offer.from, offer.get); } return P(s, offer.from).money < offer.give.money; } catch (e) { return true; } })();
    if (stale) return { type: 'declineTrade', id: offer.id };
    const getting = val(offer.give, offer.from);
    // no kingmaking: selling the leader the street that completes a set costs double
    const completes = offer.get.props.some((i) => SPACES[i].group && groupSpaces(SPACES[i].group).every((j) => j === i || s.owner[j] === offer.from));
    const giving = val(offer.get, pid) * cfg.accept * (completes && leaderId(s) === offer.from ? 2 : 1);
    return getting >= giving && me.money >= offer.get.money ? { type: 'acceptTrade', id: offer.id } : { type: 'declineTrade', id: offer.id };
  }

  if (s.auction) {
    const a = s.auction;
    if (a.bidder === pid || a.out.includes(pid)) return null;
    const max = Math.min(propValue(s, pid, a.space) * cfg.greed, me.money - cfg.reserve * 0.5);
    const inc = a.high < 100 ? 10 : Math.random() < 0.5 ? 10 : 50;
    if (a.high + 10 > max) return { type: 'withdraw' }; // too rich for them: drop out so nobody waits
    if (a.high + inc <= max && Math.random() < 0.7) return { type: 'bid', amount: a.high + inc };
    return null;
  }

  const t = s.turn;
  if (t.pid !== pid) return null;
  if (t.stage === 'roll') {
    if (me.jail) {
      if (me.jailCards) return { type: 'useJailCard' };
      if (me.money > 400 && me.jail === 1 && level !== 'easy') return { type: 'payJail' };
    }
    return { type: 'roll', power: 0.3 + Math.random() * 0.7 };
  }
  if (t.stage === 'rolled') return { type: 'go' };
  if (t.stage === 'buy') {
    const i = me.pos;
    if (i >= N) { // a pop-up lease pays off only if the boom has a while to run
      const e = s.fin && s.fin.econ; const ending = e && e.fc && e.fc.to === 'slowdown';
      return me.money - POPUPS[i - N].price * inflation(s) >= cfg.reserve && !ending ? { type: 'buy' } : { type: 'decline' };
    }
    const price = SPACES[i].price;
    const value = propValue(s, pid, i) * cfg.greed;
    const left = me.money - price;
    if (left >= 0 && (left >= cfg.reserve || value >= price * 1.8)) return { type: 'buy' };
    return { type: 'decline' };
  }
  if (t.stage === 'end') {
    // Build on complete sets while keeping a safety cushion.
    const sets = [...new Set(mineList.map((i) => SPACES[i].group).filter(Boolean))].filter((g) => ownsSet(s, pid, g) && groupSpaces(g).every((j) => !s.mortgaged[j]));
    sets.sort((a, b) => GROUPS[b].house - GROUPS[a].house);
    for (const g of sets) {
      const set = groupSpaces(g);
      const low = Math.min(...set.map((j) => s.houses[j] || 0));
      if (low >= 5) continue;
      const cost = GROUPS[g].house;
      if (me.money - cost < cfg.reserve * cfg.build) continue;
      if (s.rules && s.rules.limited) { const sup = supply(s); if ((low < 4 && sup.houses <= 0) || (low === 4 && sup.hotels <= 0)) continue; }
      return { type: 'build', space: set.find((j) => (s.houses[j] || 0) === low) };
    }
    if (transitSets(s)) for (const pr of Object.values(TRANSIT_PAIRS)) {
      if (!pr.every((j) => s.owner[j] === pid && !s.mortgaged[j])) continue;
      const low = Math.min(...pr.map((j) => s.houses[j] || 0));
      if (low < 2 && me.money - TRANSIT_UP >= cfg.reserve * cfg.build) return { type: 'build', space: pr.find((j) => (s.houses[j] || 0) === low) };
    }
    if (s.fin && !cfg.simple) { const f = botFinance(s, pid, me, cfg); if (f) return f; }
    if (!cfg.simple) { const d = botDeal(s, pid, me, cfg); if (d) return d; }
    const mort = mineList.filter((i) => s.mortgaged[i]).sort((a, b) => propValue(s, pid, b) - propValue(s, pid, a));
    if (mort.length && me.money - Math.ceil(SPACES[mort[0]].price * 0.55) > cfg.reserve * 3) return { type: 'unmortgage', space: mort[0] };
    return { type: 'endTurn' };
  }
  return null;
}

// AI players and the market: repay loans when flush, take profits, and buy into the company the
// other pieces are most likely to land on next round.
function botFinance(s, pid, me, cfg) {
  const L = s.fin.loans[pid];
  const e = s.fin.econ || {};
  const fc = econOn(s) && e.fc;
  // dear money (a boom, or a hike on the way): pay loans back sooner
  const dear = econOn(s) && (baseRate(s) >= 0.12 || (fc && ECON[fc.to].rate > baseRate(s)));
  if (L) for (const kind of ['shark', 'bank']) if (L[kind] && L[kind].taken !== me.turns && me.money - L[kind].owed >= cfg.reserve * (dear ? 1 : 2)) return { type: 'repay', kind };
  // cheap money: borrow to build on a complete set when cash is what's holding it back
  if (econOn(s) && baseRate(s) <= 0.1 && !(L && L.shark) && (!L || !L.bank || (L.bank.principal < 400 && L.bank.taken !== me.turns)) && !dear) {
    const sup = supply(s);
    const canBuild = (k) => { const low = Math.min(...groupSpaces(k).map((j) => s.houses[j] || 0)); return low < 5 && (!(s.rules && s.rules.limited) || (low < 4 ? sup.houses > 0 : sup.hotels > 0)); };
    const g = Object.keys(GROUPS).find((k) => ownsSet(s, pid, k) && groupSpaces(k).every((j) => !s.mortgaged[j]) && canBuild(k));
    if (g && me.money < GROUPS[g].house + cfg.reserve * cfg.build && maxBankLoan(s, pid) >= 250 && GROUPS[g].house * 3 <= 600) return { type: 'loan', kind: 'bank', amount: 250 };
  }
  if (me.mktTurn === me.turns || s.turn.pid !== pid) return null; // one trade per turn, on its own turn
  // bonds: lock a high yield before the bank cuts, cash in when the price has run up
  const bl = bondsOf(s, pid);
  if (bl.some((x) => bondPrice(s, x.c) >= 130)) return { type: 'sellBond', n: bl.filter((x) => bondPrice(s, x.c) >= 130).reduce((a, x) => a + x.n, 0) };
  if (bondYield(s) >= 0.08 && bondUnits(s, pid) < BOND.max && me.money - 200 >= cfg.reserve * 2.5 && !(fc && ECON[fc.to].rate > baseRate(s))) return { type: 'buyBond', n: 2 };
  // funds: ride a growing leader when behind, get out when they start losing
  const lead = leaderId(s);
  for (const [t, x] of Object.entries(fundsOf(s, pid))) { const h = (s.fin.nwHist || {})[t] || []; if (!P(s, t) || P(s, t).bankrupt || (h.length >= 2 && h[h.length - 1] < h[h.length - 2] * 0.92) || riskOf(s, t) === 'distressed') return { type: 'sellFund', target: t, n: x.u }; }
  if (lead && lead !== pid) {
    const h = (s.fin.nwHist || {})[lead] || []; const have = (fundsOf(s, pid)[lead] || {}).u || 0;
    const price = fundPrice(s, lead);
    if (h.length >= 3 && h[h.length - 1] > h[h.length - 3] * 1.05 && h[h.length - 1] >= h[h.length - 2] && have + 5 <= FUND.maxUnits && me.money - price * 5 >= cfg.reserve * 3) return { type: 'buyFund', target: lead, n: 5 };
  }
  // buy back stakes and pay off variable mortgages when flush (sooner if a hike is coming)
  const back = Object.keys(s.fin.stakes || {}).map(Number).find((i) => s.owner[i] === pid && me.money - stakeBack(s, i) >= cfg.reserve * 3);
  if (back != null) return { type: 'buyStake', space: back };
  for (const k of MARKETS) {
    const st = s.fin.stocks[k];
    const have = st.holders[pid] || 0;
    // take profits when a set is hot, get out when it broke up or its traffic dried up
    if (have && (st.demand >= 1.55 || !paying(s, k) || (st.demand > 1.15 && forecast(s, k) < 0.15))) return { type: 'sellShares', market: k, n: have };
    // a downturn is announced: take profits on hot sets before the mood turns
    if (have && fc && ECON[fc.to].mood < econMood(s) && fc.p >= 0.7 && st.demand >= 1.1) return { type: 'sellShares', market: k, n: have };
  }
  if (s.rules && s.rules.shorts) {
    for (const [k] of Object.entries(shortsOf(s, pid))) if (!(fc && ECON[fc.to].mood < econMood(s)) && s.fin.stocks[k].demand <= 1.0 && me.money >= coverCost(s, k, shortsOf(s, pid)[k].n)) return { type: 'cover', market: k };
    if (fc && fc.p >= 0.75 && ECON[fc.to].mood < econMood(s) && shortTotal(s, pid) < SHORT.total) {
      const k = MARKETS.find((x) => s.fin.stocks[x].status === 'public' && s.fin.stocks[x].demand >= 1.15 && !(s.fin.stocks[x].holders[pid] > 0) && !marketSpaces(x).some((i) => s.owner[i] === pid) && (!shortsOf(s, pid)[x] || shortsOf(s, pid)[x].n < SHORT.perSet));
      if (k && me.money > cfg.reserve * 2) return { type: 'short', market: k };
    }
  }
  if (heldBy(s, pid) >= FIN.perPlayerTotal) return null;
  const canBuy = (k) => { const st = s.fin.stocks[k]; return st.status === 'public' && paying(s, k) && sharesOut(st) < FIN.maxShares && (st.holders[pid] || 0) < FIN.perPlayerSet; };
  // defend: if others are skimming my own set, buy its shares myself
  for (const k of MARKETS) {
    const st = s.fin.stocks[k];
    const mine = marketSpaces(k).filter((i) => s.owner[i] === pid).length;
    if (mine >= 2 && canBuy(k) && sharesOut(st) - (st.holders[pid] || 0) >= 2 && me.money - sharePrice(s, k) > cfg.reserve * 2) return { type: 'buyShares', market: k, n: 1 };
  }
  // invest where traffic, rent and the owner's risk (a bigger cut) come together; the return must beat the price
  // a share bought now and sold later gets back about 78% of its price, so the dividends over the time it's
  // held (about 8 rounds) have to cover the rest with room to spare
  const pick = MARKETS.filter(canBuy).map((k) => ({ k, price: sharePrice(s, k), ret: expectedDividends(s, k, 8) }))
    .filter((x) => x.ret > x.price * (fc && ECON[fc.to].mood > econMood(s) ? 0.35 : fc && ECON[fc.to].mood < econMood(s) ? 0.6 : 0.45) && me.money - x.price > cfg.reserve * 2.5).sort((a, b) => b.ret / b.price - a.ret / a.price)[0];
  if (pick) return { type: 'buyShares', market: pick.k, n: 1 };
  return null;
}

// AI trading: every few turns, try to buy the one street missing from a set (priced at what the owner is
// likely to accept, capped at what completing the set is worth); with buyouts on, use one instead.
function botDeal(s, pid, me, cfg) {
  if ((me.turns || 0) % 3 !== 0 || me.tradeTurn === me.turns || s.trades.some((x) => x.from === pid) || leaderId(s) === pid) return null;
  const sets = [...Object.keys(GROUPS).map(groupSpaces), ...(transitSets(s) ? Object.values(TRANSIT_PAIRS) : [])];
  const want = sets.map((set) => { const miss = set.filter((j) => s.owner[j] !== pid); return miss.length === 1 && s.owner[miss[0]] && set.every((j) => !s.houses[j]) && !s.mortgaged[miss[0]] ? miss[0] : null; }).filter((i) => i != null)[0];
  if (want == null) return null;
  const seller = s.owner[want];
  const base = s.fin ? valueOf(s, want) : SPACES[want].price;
  const ask = propValue(s, seller, want) * BOT.normal.accept * 1.05;
  const cap = base * 3;
  if (s.fin && s.rules.buyouts && !buyoutBlock(s, pid, want)) {
    const amt = Math.max(buyoutMinFor(s, want), Math.round(ask / 10) * 10);
    if (amt <= cap && me.money - amt >= cfg.reserve) return { type: 'buyout', space: want, amount: amt };
  }
  const price = Math.ceil(ask / 10) * 10;
  if (price > cap || me.money - price < cfg.reserve) return null;
  return { type: 'propose', to: seller, give: { money: price, props: [] }, get: { money: 0, props: [want] } };
}

// How long the room should pause after an AI move so everyone can watch it play out.
function botPause(s, act) {
  if (act.type === 'roll') return 3200;
  if (act.type === 'go') return 1800 + ((s.turn && s.trace && s.trace.segs) ? s.trace.segs.reduce((n, g) => n + (g.card ? 9 : g.walk || g.back || 3), 0) * 420 : 3000);
  if (act.type === 'bid') return 900 + Math.random() * 1500;
  if (act.type === 'withdraw') return 700 + Math.random() * 900;
  if (act.type === 'endTurn') return 900;
  return 1300;
}

const BOARD = SPACES.map((sp, i) => ({
  ...sp,
  color: sp.group ? GROUPS[sp.group].color : null,
  house: sp.group ? GROUPS[sp.group].house : null,
  rents: sp.type === 'prop' ? propRents(i) : sp.type === 'transit' ? [25, 50, 100, 200] : null,
}));

function view(s, pid) {
  if (s.fin && (!s.fin.stocks[MARKETS[0]] || !s.fin.stocks[MARKETS[0]].status)) upgradeFin(s);
  return {
    gameId: s.id,
    players: s.players.map((p) => ({ ...p, worth: netWorth(s, p.id) })),
    owner: s.owner,
    houses: s.houses,
    mortgaged: s.mortgaged,
    turn: s.turn,
    rollSeq: s.rollSeq,
    moveSeq: s.moveSeq,
    trace: s.trace || null,
    rules: s.rules,
    supply: s.rules && s.rules.limited ? supply(s) : null,
    auction: s.auction,
    debts: s.debts,
    trades: s.trades.filter((t) => t.from === pid || t.to === pid),
    pot: s.usePot ? s.pot : null,
    lastCard: s.lastCard,
    cash: s.cash,
    log: s.log.slice(-30),
    endsAt: s.endsAt,
    myRaise: P(s, pid) ? raisable(s, pid) : 0,
    jailFine: JAIL_FINE,
    awayGrace: AWAY_GRACE_MS,
    overtime: !!s.overtime,
    // how many more rounds until overtime (null when it can't happen: timed game, switched off, already on)
    overtimeIn: s.overtime || s.endsAt || (s.rules && s.rules.overtime === false) ? null : Math.max(0, overtimeRule(s, 'overtimeRounds', OVERTIME_ROUNDS) - (s.calmRounds || 0)),
    overtimeRent: overtimeRule(s, 'overtimeRent', 2),
    payday: paydayAmount(s),
    round: s.round || 1,
    edition: s.fin ? 'finance' : 'classic',
    ring: s.ring || null,
    popups: s.ring && s.ring.some((i) => i >= N) ? POPUPS.map((x) => ({ ...x, owner: (s.popups && s.popups[x.id] && s.popups[x.id].owner) || null, price: Math.round(x.price * inflation(s)), rentNow: popupRent(s, x.id) })) : null,
    closed: s.ring ? CLOSABLE.filter((i) => !s.ring.includes(i)) : [],
    inflation: s.rules && s.rules.inflation ? { level: inflation(s), propTax: PROP_TAX, taxFrom: PROP_TAX_MIN } : null,
    shorts: s.fin && s.rules && s.rules.shorts ? { mine: Object.fromEntries(Object.entries(shortsOf(s, pid)).map(([k, x]) => [k, { n: x.n, got: x.got, cover: coverCost(s, k, x.n) }])), perSet: SHORT.perSet, total: SHORT.total } : null,
    transitSets: transitSets(s) ? { pairs: TRANSIT_PAIRS, rents: TRANSIT_RENTS, up: TRANSIT_UP } : null,
    fin: s.fin ? {
      stocks: MARKETS.map((k) => { const st = s.fin.stocks[k]; const out = sharesOut(st); return { key: k, spaces: marketSpaces(k), price: Math.ceil(sharePrice(s, k, out)), start: st.start, demand: st.demand, sell: out ? Math.floor(sharePrice(s, k, out - 1) * FIN.spread) : 0, out, holders: st.holders, hist: st.hist, status: st.status, paying: paying(s, k), ipoLeft: st.ipoLeft, forecast: Math.round(forecast(s, k) * 1000) / 1000, ...shareEarnings(s, k), ...((st.moves || []).length ? liveWhy(s, st) : st.why || { chg: 0, why: 'New market: no moves yet.' }) }; }),
      ipo: s.fin.ipo,
      risk: Object.fromEntries(s.players.filter((q) => !q.bankrupt).map((q) => [q.id, riskOf(s, q.id)])),
      held: P(s, pid) ? heldBy(s, pid) : 0,
      loans: Object.fromEntries(Object.entries(s.fin.loans).map(([id, L]) => [id, Object.fromEntries(Object.entries(L).map(([k, x]) => [k, { owed: x.owed, principal: x.principal, dueIn: Math.max(0, x.due - (P(s, id).turns || 0)) }]))])),
      seized: s.fin.seized,
      paid: (s.fin.paid || {})[pid] || {},
      earned: (s.fin.earned || {})[pid] || 0,
      realised: (s.fin.realised || {})[pid] || 0,
      lastSale: s.fin.lastSale || {}, transferTax: FIN.transferTax,
      orders: (s.fin.orders || []).filter((o) => o.pid === pid),
      bonds: { lots: bondsOf(s, pid).map((x) => ({ n: x.n, c: x.c, price: bondPrice(s, x.c) })), yield: bondYield(s), units: bondUnits(s, pid), max: BOND.max, value: bondsValue(s, pid), coupon: bondCoupon(s, pid) },
      mort: Object.fromEntries(Object.entries(s.fin.mort || {}).map(([i, m]) => [i, { ...m, now: mortRate(s, m) }])),
      mortNow: { variable: Math.max(0.02, Math.round((baseRate(s) - 0.03) * 1000) / 1000), fixed: Math.max(0.03, Math.round((baseRate(s) - 0.02) * 1000) / 1000) },
      stakes: s.fin.stakes || {}, stakeQuote: P(s, pid) ? Object.fromEntries(SPACES.map((_, i) => i).filter((i) => s.owner[i] === pid).map((i) => [i, { sell: stakeCash(s, i), back: stakeBack(s, i) }])) : {},
      funds: { mine: Object.fromEntries(Object.entries(fundsOf(s, pid)).map(([t, x]) => [t, { ...x, value: P(s, t) && !P(s, t).bankrupt ? x.u * fundPrice(s, t) : 0 }])), prices: Object.fromEntries(s.players.filter((q) => !q.bankrupt).map((q) => { const h = (s.fin.nwHist || {})[q.id] || []; const now = coreWorth(s, q.id); return [q.id, { price: fundPrice(s, q.id), chg: h.length ? (now - h[h.length - 1]) / Math.max(1, Math.abs(h[h.length - 1])) : 0, worth: now }]; })), max: FUND.maxUnits, fee: FUND.fee },
      deals: s.fin.deals || [], buyout: s.fin.buyout || null, buyouts: !!(s.rules && s.rules.buyouts), buyoutMin: FIN.buyoutMin, buyoutFee: FIN.buyoutFee, dealPcts: FIN.dealPcts, dealRounds: FIN.dealRounds,
      leader: leaderId(s), canBuyout: P(s, pid) && s.rules && s.rules.buyouts ? Object.fromEntries(SPACES.map((_, i) => i).filter((i) => s.owner[i] && s.owner[i] !== pid).map((i) => [i, buyoutBlock(s, pid, i) || buyoutMinFor(s, i)])) : {},
      rentRound: Object.fromEntries(MARKETS.map((k) => [k, Object.fromEntries(s.players.filter((q) => !q.bankrupt).map((q) => [q.id, Math.round(rentPerRound(s, q.id, k))]))])),
      econ: (() => { const e = s.fin.econ || { mode: 'steady' }; return { on: econOn(s), growth: e.growth || 0, util: Math.round(econStats(s).util * 100) / 100, size: ringOf(s).length, phase: e.phase, label: e.phase ? ECON[e.phase].label : 'Steady', rate: baseRate(s), myRate: P(s, pid) ? bankRateFor(s, pid) : baseRate(s), next: e.fc ? { to: e.fc.to, label: ECON[e.fc.to].label, p: e.fc.p } : null, shock: e.shock || 0, phases: econOn(s) ? Object.fromEntries(Object.entries(ECON).map(([k, x]) => [k, { label: x.label, rate: x.rate }])) : null }; })(),
      maxBank: P(s, pid) ? maxBankLoan(s, pid) : 0,
      rules: { perPlayerSet: FIN.perPlayerSet, perPlayerTotal: FIN.perPlayerTotal, privateCost: FIN.privateCost, ipoShares: FIN.ipoShares, cuts: [FIN.cutSafe, FIN.cutStretched, FIN.cutDistressed], maxShares: FIN.maxShares, bankRate: baseRate(s), spreads: ECON_SPREAD, bankTurns: FIN.bankTurns, sharkRate: FIN.sharkRate, sharkTurns: FIN.sharkTurns, sharkAmounts: FIN.sharkAmounts, rentCut: FIN.rentCut, premium: FIN.rentPremium, priceRounds: FIN.priceRounds, spread: FIN.spread, minD: FIN.minD, maxD: FIN.maxD },
      values: s.fin ? Object.fromEntries(SPACES.map((sp, i) => (sp.price ? [i, { value: valueOf(s, i), mortgage: mortgageValue(s, i), unmortgage: unmortgageCost(s, i) }] : null)).filter(Boolean)) : null,
    } : null,
    over: s.over,
    winner: s.winner,
    standings: s.standings,
  };
}

module.exports = {
  id: 'tycoon',
  name: 'The 6ix Tycoon',
  emoji: '🏙️',
  description: 'The 3D property-trading board game set in Toronto, from Thorncliffe Park to The Bridle Path. Roll, buy, build hotels, trade and auction. The website is the bank. Bankrupt your friends: last one standing wins.',
  minPlayers: 2,
  maxPlayers: 8,
  ownPage: '/tycoon',
  validate: (n, opts) => (opts && opts.deckMode === 'custom' && parseCustomCards(opts.customCards).length < 5 ? 'Add at least 5 of your own Surprise cards, or use the standard deck too.' : null),
  options,
  init, action, check, tick, advance, view, restore, playerLeft, adminAction, adminView,
  BOARD,
  supportsBots: true,
  botAct,
  botPause,
  // exported for tests
  SPACES, GROUPS, CARDS, rentFor, netWorth, parseCustomCards, MARKETS, FIN, landChance, finRound, marketOf,
  forecast, AVG_LAND, bondPrice, bondYield, coreWorth, fundPrice, POPUPS, CLOSABLE, ringFor, resizeBoard, stepFrom, ECON, sideValue, leaderId, TRANSIT_PAIRS, shortLiability, bankRateFor, baseRate, sharePrice, expectedDividends, payingLandings, marketSpaces,
};
