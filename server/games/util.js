'use strict';

const crypto = require('crypto');

// Dice and decks use the operating system's cryptographic random source: uniform, and unpredictable
// even to someone who has watched every roll so far (Math.random could in theory be worked out).
const rigged = []; // tests only: queued dice values (never used by the game itself)
const d6 = () => (rigged.length ? rigged.shift() : crypto.randomInt(1, 7));
d6.rig = (values) => { rigged.length = 0; rigged.push(...values); };

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function pick(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

// votes: { voterId: targetId }. Returns counts, the top targets and the max count.
function tally(votes) {
  const counts = {};
  for (const target of Object.values(votes)) {
    if (target == null) continue;
    counts[target] = (counts[target] || 0) + 1;
  }
  let max = 0;
  for (const c of Object.values(counts)) max = Math.max(max, c);
  const top = Object.keys(counts).filter((k) => counts[k] === max && max > 0);
  return { counts, top, max };
}

class GameError extends Error {}

function assert(cond, msg) {
  if (!cond) throw new GameError(msg);
}

function cleanText(s, max) {
  return String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, max);
}

module.exports = { d6, shuffle, pick, tally, assert, GameError, cleanText };
