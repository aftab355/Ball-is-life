'use strict';
// Fairness checks for dice and deck shuffles. Thresholds are loose (a fair source fails about 1 run in
// 100,000), so these only trip on a real bias, never on bad luck.
const test = require('node:test');
const assert = require('node:assert');
const { d6, shuffle } = require('../server/games/util');

const chi = (obs, exp) => obs.reduce((a, o, i) => a + (o - exp[i]) ** 2 / exp[i], 0);

test('each die face is equally likely', () => {
  const N = 120000; const f = Array(6).fill(0);
  for (let i = 0; i < N; i++) { const v = d6(); assert.ok(v >= 1 && v <= 6 && Number.isInteger(v)); f[v - 1]++; }
  assert.ok(chi(f, Array(6).fill(N / 6)) < 30, `faces ${f}`);
});

test('a roll says nothing about the next one', () => {
  const N = 120000; const t = Array(36).fill(0); let prev = d6();
  for (let i = 0; i < N; i++) { const v = d6(); t[(prev - 1) * 6 + v - 1]++; prev = v; }
  assert.ok(chi(t, Array(36).fill(N / 36)) < 90);
});

test('shuffles put every card in every position equally often', () => {
  const C = 10; const S = 40000; const pos = Array(C * C).fill(0);
  for (let k = 0; k < S; k++) shuffle([...Array(C).keys()]).forEach((c, i) => { pos[c * C + i]++; });
  assert.ok(chi(pos, Array(C * C).fill(S / C)) < 170);
  const d = shuffle([...Array(50).keys()]);
  assert.deepStrictEqual([...d].sort((a, b) => a - b), [...Array(50).keys()]);
});
