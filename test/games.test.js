'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const ctxFor = (players, extra = {}) => ({
  hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra,
});
const act = (g, s, pid, a, ctx) => g.action(s, pid, a, ctx);

test('mafia: role distribution and a town win', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(8);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  const byRole = (r) => Object.keys(s.roles).filter((id) => s.roles[id] === r);
  assert.strictEqual(byRole('mafia').length, 2);
  assert.strictEqual(byRole('detective').length, 1);
  assert.strictEqual(byRole('doctor').length, 1);

  // Mafia can't see the detective's private data, and villagers don't see the team.
  const villager = byRole('villager')[0];
  assert.strictEqual(g.view(s, villager).team, undefined);
  assert.strictEqual(g.view(s, villager).roles, null);

  // Town votes out mafia each day; doctor always protects the mafia's target.
  let guard = 0;
  while (!s.over && guard++ < 20) {
    if (s.phase === 'night') {
      const town = s.alive.filter((id) => s.roles[id] !== 'mafia');
      const target = town[0];
      for (const m of s.alive.filter((id) => s.roles[id] === 'mafia')) act(g, s, m, { type: 'kill', target }, ctx);
      for (const d of s.alive.filter((id) => s.roles[id] === 'doctor')) act(g, s, d, { type: 'save', target }, ctx);
      for (const d of s.alive.filter((id) => s.roles[id] === 'detective')) act(g, s, d, { type: 'investigate', target: s.alive.find((x) => x !== d) }, ctx);
    } else {
      assert.strictEqual(s.dayStage, 'discuss');
      assert.throws(() => act(g, s, s.alive[0], { type: 'vote', target: 'skip' }, ctx), /not started/);
      act(g, s, s.alive[0], { type: 'callVote' }, ctx);
      const victim = s.alive.find((id) => s.roles[id] === 'mafia');
      for (const v of s.alive.slice()) if (s.phase === 'day') act(g, s, v, { type: 'vote', target: v === victim ? 'skip' : victim }, ctx);
    }
  }
  assert.ok(s.over);
  assert.strictEqual(s.winner, 'town');
});

test('mafia: rejects illegal actions', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(5);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  const villager = Object.keys(s.roles).find((id) => s.roles[id] === 'villager');
  assert.throws(() => act(g, s, villager, { type: 'kill', target: 'p0' }, ctx), /Only the Mafia/);
  assert.throws(() => act(g, s, villager, { type: 'vote', target: 'p0' }, ctx), /not available at night/);
});

test('mafia: absent players do not stall the night', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(6);
  const s = g.init(ps);
  const mafia = Object.keys(s.roles).filter((id) => s.roles[id] === 'mafia');
  const others = ps.map((p) => p.id).filter((id) => !mafia.includes(id));
  const ctx = ctxFor(ps, { present: new Set(mafia.concat(others.filter((id) => s.roles[id] === 'villager'))) });
  act(g, s, mafia[0], { type: 'kill', target: others[0] }, ctx);
  assert.strictEqual(s.phase, 'day');
});

test('mafia: day discussion timer opens voting when it runs out', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(4);
  const s = g.init(ps, { minutes: 1 });
  g.advance(s, ctxFor(ps, { now: 5000 }));
  assert.strictEqual(s.phase, 'day');
  assert.strictEqual(s.endsAt, 5000 + 60 * 1000);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: 6000 })), false);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.dayStage, 'vote');
});

test('imposter: discussion timer, voting, and catching the imposter', () => {
  const g = games.byId.imposter;
  const ps = mkPlayers(4);
  const s = g.init(ps, { now: 1000, minutes: 2 });
  const imp = s.imposter;
  const crew = ps.find((p) => p.id !== imp).id;
  assert.strictEqual(s.endsAt, 1000 + 2 * 60 * 1000);
  assert.notStrictEqual(g.view(s, imp).word, g.view(s, crew).word);
  assert.strictEqual(g.view(s, imp).imposter, undefined, 'imposter identity is hidden until the end');
  assert.throws(() => act(g, s, crew, { type: 'vote', target: imp }, ctxFor(ps, { now: 2000 })), /not started/);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: 2000 })), false);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'vote');
  const ctx = ctxFor(ps, { now: s.endsAt + 1 });
  for (const p of ps) act(g, s, p.id, { type: 'vote', target: p.id === imp ? crew : imp }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.result.caught, true);
});

test('imposter: anyone can start the vote early; ties let the imposter escape', () => {
  const g = games.byId.imposter;
  const ps = mkPlayers(4);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: Date.now() });
  act(g, s, 'p2', { type: 'callVote' }, ctx);
  assert.strictEqual(s.phase, 'vote');
  assert.strictEqual(s.calledBy, 'p2');
  act(g, s, 'p0', { type: 'vote', target: 'p1' }, ctx);
  act(g, s, 'p1', { type: 'vote', target: 'p0' }, ctx);
  act(g, s, 'p2', { type: 'vote', target: 'p3' }, ctx);
  act(g, s, 'p3', { type: 'vote', target: 'p2' }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.result.accused, null);
  assert.strictEqual(s.result.caught, false);
});

test('location: spy guessing and the timer forcing a vote', () => {
  const g = games.byId.location;
  const ps = mkPlayers(4);
  let s = g.init(ps, { now: 1000 });
  assert.strictEqual(g.view(s, s.spy).location, null);
  const town = ps.find((p) => p.id !== s.spy).id;
  assert.strictEqual(g.view(s, town).location, s.location);
  assert.throws(() => act(g, s, town, { type: 'guess', location: s.location }, ctxFor(ps)), /Only the spy/);
  act(g, s, s.spy, { type: 'guess', location: s.location }, ctxFor(ps, { now: 2000 }));
  assert.strictEqual(s.result.winner, 'spy');

  s = g.init(ps, { now: 1000 });
  g.tick(s, ctxFor(ps, { now: s.endsAt + 1 }));
  assert.strictEqual(s.phase, 'vote');
  const ctx = ctxFor(ps, { now: s.endsAt + 2 });
  const someone = ps.find((p) => p.id !== s.spy).id;
  for (const p of ps) act(g, s, p.id, { type: 'vote', target: p.id === s.spy ? someone : s.spy }, ctx);
  assert.strictEqual(s.phase, 'spyGuess');
  const wrong = require('../server/games/data').LOCATIONS.find((l) => l.name !== s.location).name;
  act(g, s, s.spy, { type: 'guess', location: wrong }, ctx);
  assert.strictEqual(s.result.winner, 'town');
});

test('most likely to: scoring and host-only advance', () => {
  const g = games.byId.mostlikely;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  act(g, s, 'p0', { type: 'vote', target: 'p2' }, ctx);
  act(g, s, 'p1', { type: 'vote', target: 'p2' }, ctx);
  act(g, s, 'p2', { type: 'vote', target: 'p0' }, ctx);
  assert.strictEqual(s.phase, 'reveal');
  assert.deepStrictEqual(s.scores, { p0: 1, p1: 1, p2: 0 });
  assert.throws(() => act(g, s, 'p1', { type: 'next' }, ctx), /Only the host/);
  for (let r = 0; r < s.prompts.length; r++) g.advance(s, ctx), g.advance(s, ctx);
  assert.ok(s.over);
});

test('two truths: full round with scoring', () => {
  const g = games.byId.twotruths;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  for (const p of ps) act(g, s, p.id, { type: 'submit', statements: ['a', 'LIE', 'c'], lie: 1 }, ctx);
  assert.strictEqual(s.phase, 'guess');
  const author = s.queue[0];
  const lieAt = s.entries[author].lie;
  assert.strictEqual(s.entries[author].statements[lieAt], 'LIE', 'lie index follows the shuffle');
  const guessers = ps.map((p) => p.id).filter((id) => id !== author);
  assert.throws(() => act(g, s, author, { type: 'guess', index: 0 }, ctx), /own lie/);
  act(g, s, guessers[0], { type: 'guess', index: lieAt }, ctx);
  act(g, s, guessers[1], { type: 'guess', index: (lieAt + 1) % 3 }, ctx);
  assert.strictEqual(s.phase, 'reveal');
  assert.strictEqual(s.scores[guessers[0]], 1);
  assert.strictEqual(s.scores[author], 1);
  assert.strictEqual(g.view(s, guessers[0]).statements.length, 3);
});
