'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const ctxFor = (players, extra = {}) => ({
  hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra,
});
const stroke = [{ c: 0, w: 1, p: [10, 10, 200, 200, 400, 120] }];

test('mind reader: only the psychic sees the target; scoring by distance', () => {
  const g = games.byId.mindreader;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now });
  assert.strictEqual(s.psychics.length, 6, 'small groups get two turns each');
  const psy = s.psychics[0];
  const others = ps.map((p) => p.id).filter((id) => id !== psy);
  assert.strictEqual(g.view(s, psy, ctx).target, s.target);
  assert.strictEqual(g.view(s, others[0], ctx).target, null);
  assert.throws(() => g.action(s, others[0], { type: 'clue', text: 'x' }, ctx), /not the mind reader/);
  assert.throws(() => g.action(s, others[0], { type: 'guess', value: 50 }, ctx), /not open/);
  g.action(s, psy, { type: 'clue', text: 'lukewarm soup' }, ctx);
  assert.throws(() => g.action(s, psy, { type: 'guess', value: 50 }, ctx), /know the answer/);
  g.action(s, others[0], { type: 'guess', value: s.target }, ctx); // bullseye: 4
  g.action(s, others[1], { type: 'guess', value: s.target > 50 ? s.target - 30 : s.target + 30 }, ctx); // miss: 0
  assert.strictEqual(s.phase, 'reveal');
  assert.strictEqual(s.scores[others[0]], 4);
  assert.strictEqual(s.scores[others[1]], 0);
  assert.strictEqual(s.scores[psy], 2, 'psychic gets the average');
  g.action(s, 'p0', { type: 'next' }, ctx);
  assert.strictEqual(s.phase, 'clue');
  assert.notStrictEqual(s.psychics[1], psy);
});

test('mind reader: a silent psychic skips the round', () => {
  const g = games.byId.mindreader;
  const ps = mkPlayers(3);
  const s = g.init(ps, { now: 0 });
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.reveal.skipped, true);
});
