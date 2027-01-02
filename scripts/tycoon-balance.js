// Balance sims for The 6ix Tycoon: bot-only games, no server, no timers.
//   node scripts/tycoon-balance.js [games=200] [players=4,6] [editions=classic,finance] [skill=1] [opts='{"key":"value"}']
// Reports per edition and player count: median / p90 rounds, the average demand over each game (Finance),
// how often the player in last place at the halfway point goes on to win, and trades made.
// skill=1 adds the skill check: one strategic bot (hard) against simple bots that ignore the market.
'use strict';
const path = require('path');
const g = require(path.join(__dirname, '../server/games')).byId.tycoon;

const args = Object.fromEntries(process.argv.slice(2).map((a) => a.split(/=(.*)/s).slice(0, 2)));
const GAMES = Number(args.games || 200);
const PLAYERS = String(args.players || '4,6').split(',').map(Number);
const EDITIONS = String(args.editions || 'classic,finance').split(',');
const EXTRA = args.opts ? JSON.parse(args.opts) : {};
const MAX_STEPS = 120000;

function play(edition, n, levels) {
  const ps = Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
  const ctx = { hostId: 'p0', now: 0, present: new Set(ps.map((p) => p.id)), name: (x) => x };
  const s = g.init(ps, { now: 0, options: { length: 'knockout', cash: 1500, pot: 'on', edition, ...EXTRA } });
  const last = {}; // round -> id of the poorest player still in
  const counts = { trades: 0, shares: 0, loans: 0, actions: 0 };
  let dSum = 0; let dN = 0; let round = s.round;
  for (let step = 0; step < MAX_STEPS && !s.over; step++) {
    let acted = false;
    for (const p of s.players) {
      const a = g.botAct(s, p.id, ctx, levels[p.id] || 'normal');
      if (!a) continue;
      counts.actions++;
      if (a.type === 'acceptTrade') counts.trades++;
      if (a.type === 'buyShares' || a.type === 'sellShares') counts.shares++;
      if (a.type === 'loan') counts.loans++;
      try { g.action(s, p.id, a, ctx); } catch (e) { if (!(e instanceof Error) || !e.message) throw e; if (a.type === 'proposeTrade' || a.type === 'acceptTrade') { try { g.action(s, p.id, { type: a.type === 'acceptTrade' ? 'declineTrade' : 'endTurn', id: a.id }, ctx); } catch (e2) { /* fine */ } } else throw new Error(`${a.type}: ${e.message}`); }
      acted = true;
      break;
    }
    if (!acted) { ctx.now += 30000; g.check(s, ctx); }
    if (s.round !== round) {
      round = s.round;
      const alive = s.players.filter((p) => !p.bankrupt);
      if (alive.length > 1) last[round] = alive.sort((a, b) => g.netWorth(s, a.id) - g.netWorth(s, b.id))[0].id;
      if (s.fin) for (const k of Object.keys(s.fin.stocks)) { dSum += s.fin.stocks[k].demand; dN++; }
    }
  }
  const half = last[Math.max(2, Math.floor(s.round / 2))];
  return { rounds: s.round, winner: s.winner, over: s.over, comeback: !!half && s.winner === half, demand: dN ? dSum / dN : null, perRound: counts.actions / s.round, ...counts };
}

const med = (a) => { const b = [...a].sort((x, y) => x - y); return b[b.length >> 1]; };
const p90 = (a) => { const b = [...a].sort((x, y) => x - y); return b[Math.floor(b.length * 0.9)]; };
const avg = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
const out = {};
for (const ed of EDITIONS) for (const n of PLAYERS) {
  const R = Array.from({ length: GAMES }, () => play(ed, n, {}));
  const r = {
    median: med(R.map((x) => x.rounds)), mean: Math.round(avg(R.map((x) => x.rounds))), p90: p90(R.map((x) => x.rounds)),
    unfinished: R.filter((x) => !x.over).length, comeback: `${Math.round(avg(R.map((x) => (x.comeback ? 1 : 0))) * 100)}%`,
    demand: R[0].demand == null ? '-' : avg(R.map((x) => x.demand)).toFixed(3),
    tradesPerGame: avg(R.map((x) => x.trades)).toFixed(1), sharesPerGame: avg(R.map((x) => x.shares)).toFixed(1), actionsPerRound: avg(R.map((x) => x.perRound)).toFixed(1),
  };
  out[`${ed} ${n}p`] = r;
  console.log(`${ed.padEnd(8)} ${n}p  median ${r.median}  mean ${r.mean}  p90 ${r.p90}  unfinished ${r.unfinished}  last-at-half won ${r.comeback}  avg demand ${r.demand}  trades/game ${r.tradesPerGame}  share trades/game ${r.sharesPerGame}  actions/round ${r.actionsPerRound}`);
}
if (args.skill) {
  for (const ed of EDITIONS) {
    const R = Array.from({ length: Math.max(GAMES, 200) }, () => play(ed, 4, { p0: 'hard', p1: 'simple', p2: 'simple', p3: 'simple' }));
    const win = avg(R.map((x) => (x.winner === 'p0' ? 1 : 0)));
    console.log(`skill ${ed.padEnd(8)} 4p  strategic bot won ${Math.round(win * 100)}% (25% = luck)  median ${med(R.map((x) => x.rounds))} rounds  last-at-half won ${Math.round(avg(R.map((x) => (x.comeback ? 1 : 0))) * 100)}%`);
  }
}
