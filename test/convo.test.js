'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'Name' + i }));
const ctxFor = (players, extra = {}) => ({
  hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra,
});

test('question swap: different question for the imposter, answers hidden until everyone is in', () => {
  const g = games.byId.questionswap;
  const ps = mkPlayers(4);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now, minutes: 2 });
  const imp = s.imposter;
  const crew = ps.map((p) => p.id).filter((id) => id !== imp);
  assert.notStrictEqual(g.view(s, imp, ctx).question, g.view(s, crew[0], ctx).question);
  g.action(s, crew[0], { type: 'submit', text: 'seven' }, ctx);
  const early = g.view(s, crew[1], ctx);
  assert.strictEqual(early.answers, undefined, 'no peeking at answers');
  assert.strictEqual(early.realQuestion, undefined);
  assert.throws(() => g.action(s, crew[0], { type: 'callVote' }, ctx), /once the answers are out/);
  for (const id of [crew[1], crew[2], imp]) g.action(s, id, { type: 'submit', text: 'about 8' }, ctx);
  assert.strictEqual(s.phase, 'discuss');
  const v = g.view(s, crew[0], ctx);
  assert.strictEqual(v.realQuestion, s.crewQ);
  assert.strictEqual(v.myQuestionDiffered, false);
  assert.strictEqual(g.view(s, imp, ctx).myQuestionDiffered, true);
  assert.strictEqual(v.imposter, undefined);
  assert.throws(() => g.action(s, imp, { type: 'submit', text: 'changed' }, ctx), /locked in/);
  g.action(s, crew[0], { type: 'callVote' }, ctx);
  for (const p of ps) g.action(s, p.id, { type: 'vote', target: p.id === imp ? crew[0] : imp }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.result.caught, true);
});

test('question swap: timers fill missing answers and open the vote', () => {
  const g = games.byId.questionswap;
  const ps = mkPlayers(3);
  const s = g.init(ps, { now: 0, minutes: 1 });
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'discuss');
  assert.ok(Object.values(s.answers).every((a) => a === '(no answer)'));
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'vote');
});

test('remember when: imposter remembers exactly two details differently, using real names', () => {
  const g = games.byId.rememberwhen;
  for (let i = 0; i < 40; i++) {
    const ps = mkPlayers(4);
    const ctx = ctxFor(ps);
    const s = g.init(ps, { now: ctx.now });
    const crewV = g.view(s, s.players.find((id) => id !== s.imposter), ctx).details;
    const impV = g.view(s, s.imposter, ctx).details;
    const diffs = crewV.filter((d, k) => d.value !== impV[k].value).length;
    assert.strictEqual(diffs, 2, `${s.title}: ${JSON.stringify(crewV)} vs ${JSON.stringify(impV)}`);
    for (const d of crewV.concat(impV)) assert.ok(!d.value.includes('@player'), 'player placeholders are filled');
    assert.ok(JSON.stringify(crewV).match(/Name\d/), 'the memory stars someone in the room');
    assert.strictEqual(g.view(s, 'p0', ctx).imposter, undefined);
  }
});

test('remember when: vote and reveal both versions', () => {
  const g = games.byId.rememberwhen;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: 0, minutes: 2 });
  assert.strictEqual(s.endsAt, 2 * 60 * 1000);
  assert.throws(() => g.action(s, 'p0', { type: 'vote', target: 'p1' }, ctx), /not started/);
  g.action(s, 'p1', { type: 'callVote' }, ctx);
  const someoneElse = ps.find((p) => p.id !== s.imposter).id;
  for (const p of ps) g.action(s, p.id, { type: 'vote', target: p.id === someoneElse ? s.imposter : someoneElse }, ctx);
  assert.ok(s.over);
  assert.strictEqual(s.result.caught, false, 'the innocent got the most votes');
  const v = g.view(s, 'p0', ctx);
  assert.strictEqual(v.changed.length, 2);
  assert.ok(v.crew && v.imp);
});
