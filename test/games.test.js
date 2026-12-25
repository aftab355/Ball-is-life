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
  assert.strictEqual(g.view(s, villager, ctx).team, undefined);
  assert.deepStrictEqual(g.view(s, villager, ctx).roles, {});

  // Town votes out mafia each day; doctor always protects the mafia's target.
  let guard = 0;
  while (!s.over && guard++ < 20) {
    if (s.phase === 'night') {
      const town = s.alive.filter((id) => s.roles[id] !== 'mafia');
      const target = town[0];
      for (const m of s.alive.filter((id) => s.roles[id] === 'mafia')) act(g, s, m, { type: 'kill', target }, ctx);
      for (const d of s.alive.filter((id) => s.roles[id] === 'doctor')) act(g, s, d, { type: 'save', target }, ctx);
      for (const d of s.alive.filter((id) => s.roles[id] === 'detective')) act(g, s, d, { type: 'investigate', target: s.alive.find((x) => x !== d) }, ctx);
      for (const v of s.alive.filter((id) => s.roles[id] === 'villager')) if (s.phase === 'night') act(g, s, v, { type: 'suspect', target: s.alive.find((x) => x !== v) }, ctx);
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
  const villagers = others.filter((id) => s.roles[id] === 'villager');
  const ctx = ctxFor(ps, { present: new Set(mafia.concat(villagers)) }); // doctor & detective offline
  act(g, s, mafia[0], { type: 'kill', target: others[0] }, ctx);
  for (const v of villagers) if (s.phase === 'night') act(g, s, v, { type: 'suspect', target: mafia[0] }, ctx);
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
  const imp = Object.keys(s.roles).find((id) => s.roles[id] === 'imposter');
  const crew = ps.find((p) => p.id !== imp).id;
  assert.strictEqual(s.endsAt, 1000 + 2 * 60 * 1000);
  assert.notStrictEqual(g.view(s, imp).word, g.view(s, crew).word);
  assert.strictEqual(g.view(s, imp).roles, undefined, 'roles are hidden until the end');
  assert.throws(() => act(g, s, crew, { type: 'vote', target: imp }, ctxFor(ps, { now: 2000 })), /not started/);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: 2000 })), false);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'vote');
  const ctx = ctxFor(ps, { now: s.endsAt + 1 });
  for (const p of ps) act(g, s, p.id, { type: 'vote', target: p.id === imp ? crew : imp }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.winner, 'crew');
});

test('imposter: a wrong vote knocks out an innocent and the game goes on', () => {
  const g = games.byId.imposter;
  const ps = mkPlayers(5);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now });
  const imp = Object.keys(s.roles).find((id) => s.roles[id] === 'imposter');
  const crew = Object.keys(s.roles).filter((id) => s.roles[id] === 'crew');
  act(g, s, crew[0], { type: 'callVote' }, ctx);
  for (const id of s.alive.slice()) act(g, s, id, { type: 'vote', target: id === crew[0] ? crew[1] : crew[0] }, ctx);
  assert.strictEqual(s.phase, 'result');
  assert.deepStrictEqual(s.lastOut.pid, crew[0]);
  assert.strictEqual(s.alive.length, 4);
  assert.throws(() => act(g, s, crew[0], { type: 'callVote' }, ctx), /not started|Nothing|already|out/);
  assert.throws(() => act(g, s, ps.map((p) => p.id).find((id) => id !== 'p0'), { type: 'next' }, ctx), /Only the host/);
  act(g, s, 'p0', { type: 'next' }, ctx);
  assert.strictEqual(s.phase, 'discuss');
  assert.strictEqual(s.round, 2);
  act(g, s, crew[1], { type: 'callVote' }, ctx);
  assert.throws(() => act(g, s, crew[0], { type: 'vote', target: imp }, ctx), /out of the game/);
  // Another innocent goes: 1 imposter vs 2 crew -> continue; then a third would hand the imposter the win.
  for (const id of s.alive.slice()) act(g, s, id, { type: 'vote', target: id === crew[1] ? crew[2] : crew[1] }, ctx);
  assert.strictEqual(s.phase, 'result');
  act(g, s, 'p0', { type: 'next' }, ctx);
  act(g, s, crew[2], { type: 'callVote' }, ctx);
  for (const id of s.alive.slice()) act(g, s, id, { type: 'vote', target: id === crew[2] ? crew[3] : crew[2] }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.winner, 'imposters');
});

test('imposter: ties knock nobody out', () => {
  const g = games.byId.imposter;
  const ps = mkPlayers(4);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: Date.now() });
  act(g, s, 'p2', { type: 'callVote' }, ctx);
  act(g, s, 'p0', { type: 'vote', target: 'p1' }, ctx);
  act(g, s, 'p1', { type: 'vote', target: 'p0' }, ctx);
  act(g, s, 'p2', { type: 'vote', target: 'p3' }, ctx);
  act(g, s, 'p3', { type: 'vote', target: 'p2' }, ctx);
  assert.strictEqual(s.phase, 'result');
  assert.strictEqual(s.lastOut.pid, null);
  assert.strictEqual(s.alive.length, 4);
});

test('imposter: two imposters, a blank player, and the blank stealing the win', () => {
  const g = games.byId.imposter;
  assert.match(g.validate(4, { imposters: 2, blank: 'off' }), /at least 5/);
  assert.match(g.validate(6, { imposters: 2, blank: 'on' }), /at least 7/);
  assert.strictEqual(g.validate(7, { imposters: 2, blank: 'on' }), null);
  const ps = mkPlayers(7);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now, options: { pack: 'food', imposters: 2, blank: 'on' } });
  const roles = Object.values(s.roles);
  assert.strictEqual(roles.filter((r) => r === 'imposter').length, 2);
  assert.strictEqual(roles.filter((r) => r === 'blank').length, 1);
  assert.ok(['Food', 'Drinks'].includes(s.category));
  const blank = Object.keys(s.roles).find((id) => s.roles[id] === 'blank');
  const bv = g.view(s, blank, ctx);
  assert.strictEqual(bv.word, null);
  assert.strictEqual(bv.isBlank, true);
  assert.strictEqual(bv.category, s.category, 'the blank still sees the category');
  act(g, s, 'p0', { type: 'callVote' }, ctx);
  const other = s.alive.find((id) => id !== blank);
  for (const id of s.alive.slice()) act(g, s, id, { type: 'vote', target: id === blank ? other : blank }, ctx);
  assert.strictEqual(s.phase, 'blankGuess');
  assert.throws(() => act(g, s, other, { type: 'blankGuess', text: 'x' }, ctx), /Only the caught blank/);
  act(g, s, blank, { type: 'blankGuess', text: ` ${s.crewWord.toUpperCase()}!` }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.winner, 'blank');
});

test('imposter: custom words make the host a game master who sees everything', () => {
  const g = games.byId.imposter;
  assert.deepStrictEqual(g.parseCustom('Messi, Ronaldo\nCats vs Dogs\nbad line\nTea / tea'), [['Custom', 'Messi', 'Ronaldo'], ['Custom', 'Cats', 'Dogs']]);
  assert.strictEqual(g.gameMaster({ pack: 'custom' }), true);
  assert.match(g.validate(3, { pack: 'custom', custom: '', imposters: 1 }), /custom word pair/);
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now, gm: 'host', options: { pack: 'custom', custom: 'Messi, Ronaldo', imposters: 1, blank: 'off' } });
  assert.deepStrictEqual([s.crewWord, s.imposterWord].sort(), ['Messi', 'Ronaldo']);
  assert.ok(!s.players.includes('host'), 'the game master is not dealt in');
  const gv = g.view(s, 'host', ctx);
  assert.strictEqual(gv.isGM, true);
  assert.ok(gv.roles && gv.crewWord && gv.imposterWord);
  assert.throws(() => act(g, s, 'host', { type: 'vote', target: 'p1' }, ctx), /not started|out of the game/);
  act(g, s, 'host', { type: 'callVote' }, ctx);
  assert.strictEqual(s.phase, 'vote');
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

test('mafia: everyone has a night move, and night waits for villagers too', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(6);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  const ids = ps.map((p) => p.id);
  const byRole = (r) => ids.filter((id) => s.roles[id] === r);
  const town = ids.filter((id) => s.roles[id] !== 'mafia');
  for (const m of byRole('mafia')) act(g, s, m, { type: 'kill', target: town[0] }, ctx);
  act(g, s, byRole('doctor')[0], { type: 'save', target: town[0] }, ctx);
  act(g, s, byRole('detective')[0], { type: 'investigate', target: byRole('mafia')[0] }, ctx);
  assert.strictEqual(s.phase, 'night', 'still waiting on villagers');
  assert.deepStrictEqual(g.view(s, ids[0], ctx).nightProgress, { done: 3, total: 6 });
  const villagers = byRole('villager');
  assert.throws(() => act(g, s, villagers[0], { type: 'kill', target: town[0] }, ctx), /Only the Mafia/);
  assert.throws(() => act(g, s, villagers[0], { type: 'suspect', target: villagers[0] }, ctx), /yourself/);
  for (const v of villagers) act(g, s, v, { type: 'suspect', target: byRole('mafia')[0] }, ctx);
  assert.strictEqual(s.phase, 'day');
  const text = s.narration.lines.join(' ');
  assert.match(text, /Doctor got there first/);
  assert.match(text, /Whispers around town point at/);
  assert.match(s.narration.title, /Day 1/);
});

test('mafia: narration reveals only public info; dead players do not see hidden roles', () => {
  const g = games.byId.mafia;
  const ps = mkPlayers(5);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  const ids = ps.map((p) => p.id);
  const mafiaId = ids.find((id) => s.roles[id] === 'mafia');
  const narration = JSON.stringify(s.narration);
  for (const p of ps) assert.ok(!narration.includes(p.name), 'night 1 narration names nobody');
  const victim = ids.find((id) => s.roles[id] === 'villager');
  // Make the Mafia kill succeed: everyone acts, doctor protects someone else.
  for (const id of ids) {
    const r = s.roles[id];
    const other = ids.find((x) => x !== id && x !== victim && s.roles[x] !== 'mafia') || ids.find((x) => x !== id);
    if (r === 'mafia') act(g, s, id, { type: 'kill', target: victim }, ctx);
    else if (r === 'doctor') act(g, s, id, { type: 'save', target: id }, ctx);
    else if (r === 'detective') act(g, s, id, { type: 'investigate', target: other }, ctx);
    else if (s.phase === 'night' && id !== victim) act(g, s, id, { type: 'suspect', target: other }, ctx);
    else if (s.phase === 'night') act(g, s, id, { type: 'suspect', target: other }, ctx);
  }
  assert.ok(!s.alive.includes(victim));
  assert.match(s.narration.lines.join(' '), /innocent Villager/);
  const deadView = g.view(s, victim, ctx);
  assert.strictEqual(deadView.roles[mafiaId], undefined, 'dead player cannot see the Mafia');
  assert.strictEqual(deadView.roles[victim], 'Villager', 'eliminated roles are public');
});
