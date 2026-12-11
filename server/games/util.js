'use strict';

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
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

module.exports = { shuffle, pick, tally, assert, GameError, cleanText };
