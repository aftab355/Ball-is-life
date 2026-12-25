'use strict';
const test = require('node:test');
const assert = require('node:assert');
const games = require('../server/games');

const mkPlayers = (n) => Array.from({ length: n }, (_, i) => ({ id: 'p' + i, name: 'P' + i }));
const ctxFor = (players, extra = {}) => ({
  hostId: 'p0', now: Date.now(), present: new Set(players.map((p) => p.id)), name: (id) => id, ...extra,
});
const stroke = [{ c: 0, w: 1, p: [10, 10, 200, 200, 400, 120] }];

test('scribble: every chain alternates write/draw/describe and each player works on a different chain', () => {
  const g = games.byId.scribble;
  const ps = mkPlayers(4);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: 0 });
  assert.strictEqual(s.steps, 4);
  for (let step = 0; step < s.steps; step++) {
    const chainsThisStep = new Set();
    for (const p of ps) {
      const v = g.view(s, p.id, ctx);
      assert.strictEqual(v.submitted, false);
      if (step > 0) assert.ok(v.prompt, 'sees the previous entry of its chain');
      if (v.kind === 'draw') {
        assert.strictEqual(v.prompt.kind, 'text');
        g.action(s, p.id, { type: 'submit', strokes: stroke }, ctx);
      } else {
        if (step > 0) assert.strictEqual(v.prompt.kind, 'drawing');
        g.action(s, p.id, { type: 'submit', text: `${p.id} step ${step}` }, ctx);
      }
      chainsThisStep.add(s.chains.findIndex((c) => c.entries[step] && c.entries[step].pid === p.id));
    }
    assert.strictEqual(chainsThisStep.size, 4);
  }
  assert.strictEqual(s.phase, 'reveal');
  for (const chain of s.chains) {
    assert.deepStrictEqual(chain.entries.map((e) => e.kind), ['text', 'drawing', 'text', 'drawing']);
    assert.strictEqual(new Set(chain.entries.map((e) => e.pid)).size, 4, 'four different authors per chain');
    assert.strictEqual(chain.entries[0].pid, chain.owner);
  }
});

test('scribble: rejects double submits, empty drawings and huge drawings; time-outs fill gaps', () => {
  const g = games.byId.scribble;
  const ps = mkPlayers(3);
  const s = g.init(ps, { now: 1000 });
  const ctx = ctxFor(ps, { now: 2000 });
  g.action(s, 'p0', { type: 'submit', text: 'a cat' }, ctx);
  assert.throws(() => g.action(s, 'p0', { type: 'submit', text: 'again' }, ctx), /already sent/);
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), false, 'grace period before forcing');
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt + 4000 })), true);
  assert.strictEqual(s.step, 1);
  assert.ok(s.chains.some((c) => c.entries[0].missing), 'missing entries are filled in');
  const later = ctxFor(ps, { now: s.endsAt - 1000 });
  assert.throws(() => g.action(s, 'p1', { type: 'submit', strokes: [] }, later), /Draw something/);
  const huge = [{ c: 0, w: 0, p: Array.from({ length: 30000 }, (_, i) => i % 700) }];
  assert.throws(() => g.action(s, 'p1', { type: 'submit', strokes: huge }, later), /too detailed/);
  // Out-of-range coordinates and bad colours are clamped or dropped, not trusted.
  g.action(s, 'p1', { type: 'submit', strokes: [{ c: 99, w: 0, p: [1, 1] }, { c: 1, w: 2, p: [-50, 9999] }] }, later);
  const entry = s.chains.flatMap((c) => c.entries).find((e) => e.pid === 'p1' && e.kind === 'drawing');
  assert.deepStrictEqual(entry.strokes, [{ c: 1, w: 2, p: [0, 750] }]);
});

test('scribble: reveal steps through entries, reactions only on revealed ones, favourite at the end', () => {
  const g = games.byId.scribble;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps);
  while (s.phase === 'play') g.advance(s, ctx);
  assert.deepStrictEqual(s.reveal, { chain: 0, upTo: 0 });
  assert.throws(() => g.action(s, 'p1', { type: 'react', chain: 0, step: 1 }, ctx), /revealed/);
  g.action(s, 'p1', { type: 'react', chain: 0, step: 0 }, ctx);
  g.action(s, 'p2', { type: 'react', chain: 0, step: 0 }, ctx);
  assert.strictEqual(g.view(s, 'p1', ctx).reveal.entries[0].laughs, 2);
  assert.strictEqual(g.view(s, 'p1', ctx).reveal.entries[0].laughed, true);
  assert.throws(() => g.action(s, 'p1', { type: 'next' }, ctx), /Only the host/);
  let guard = 0;
  while (!s.over && guard++ < 50) g.action(s, 'p0', { type: 'next' }, ctx);
  const v = g.view(s, 'p0', ctx);
  assert.strictEqual(v.chains.length, 3);
  assert.strictEqual(v.favorite.laughs, 2);
});

test('fake out: fakes, voting, scoring and no voting for your own fake', () => {
  const g = games.byId.fakeout;
  const ps = mkPlayers(3);
  const ctx = ctxFor(ps);
  const s = g.init(ps, { now: ctx.now });
  const real = s.words[0][1];
  assert.throws(() => g.action(s, 'p0', { type: 'fake', text: real.toLowerCase() + '.' }, ctx), /real meaning/);
  g.action(s, 'p0', { type: 'fake', text: 'a small spoon for soup' }, ctx);
  g.action(s, 'p1', { type: 'fake', text: 'A SMALL spoon for soup!' }, ctx); // same fake twice merges
  assert.strictEqual(s.phase, 'write');
  assert.strictEqual(g.view(s, 'p2', ctx).myFake, null);
  g.action(s, 'p2', { type: 'fake', text: 'a type of hat worn by sailors' }, ctx);
  assert.strictEqual(s.phase, 'vote');
  assert.strictEqual(s.options.length, 3, 'two distinct fakes + the real one');
  const v = g.view(s, 'p0', ctx);
  assert.ok(v.options.every((o) => !('real' in o) && !('authors' in o)), 'vote view hides the answer');
  const spoon = s.options.findIndex((o) => o.authors.includes('p0'));
  const realIdx = s.options.findIndex((o) => o.real);
  const hat = s.options.findIndex((o) => o.authors.includes('p2'));
  assert.throws(() => g.action(s, 'p1', { type: 'vote', index: spoon }, ctx), /own fake/);
  g.action(s, 'p0', { type: 'vote', index: realIdx }, ctx);
  g.action(s, 'p1', { type: 'vote', index: hat }, ctx);
  g.action(s, 'p2', { type: 'vote', index: spoon }, ctx);
  assert.strictEqual(s.phase, 'reveal');
  assert.deepStrictEqual(s.scores, { p0: 3, p1: 1, p2: 1 }); // p0: real +2, fooled p2 +1; p1 co-wrote spoon +1; p2 fooled p1 +1
  for (let i = 0; i < 4; i++) g.advance(s, ctx), g.advance(s, ctx), g.advance(s, ctx);
  assert.strictEqual(s.phase, 'reveal');
  g.advance(s, ctx);
  assert.ok(s.over);
});

test('fake out: the timer moves things along', () => {
  const g = games.byId.fakeout;
  const ps = mkPlayers(3);
  const s = g.init(ps, { now: 0 });
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'vote');
  assert.strictEqual(s.options.length, 1, 'only the real meaning when nobody wrote a fake');
  assert.strictEqual(g.tick(s, ctxFor(ps, { now: s.endsAt })), true);
  assert.strictEqual(s.phase, 'reveal');
});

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
