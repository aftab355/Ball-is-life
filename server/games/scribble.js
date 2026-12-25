'use strict';
const { shuffle, assert, cleanText } = require('./util');
const { SCRIBBLE_PROMPTS } = require('./data');

// Drawing telephone: write a phrase, the next player draws it, the next guesses the drawing,
// and so on. Everyone works on a different chain at the same time; the reveal is the payoff.
const STEP_MS = { write: 45000, draw: 80000, describe: 40000 };
const GRACE_MS = 3500; // lets clients auto-submit what they have when the clock runs out
const MAX_STEPS = 8;
const PALETTE_SIZE = 10;
const WIDTHS = 3;
const W = 1000;
const H = 750;
const MAX_POINTS = 12000;

const kindAt = (step) => (step === 0 ? 'write' : step % 2 === 1 ? 'draw' : 'describe');

function init(players, settings = {}) {
  const order = shuffle(players.map((p) => p.id));
  const suggest = {};
  for (const id of order) suggest[id] = shuffle(SCRIBBLE_PROMPTS).slice(0, 6);
  return {
    phase: 'play',
    order,
    steps: Math.min(order.length, MAX_STEPS),
    step: 0,
    endsAt: (settings.now || Date.now()) + STEP_MS.write,
    chains: order.map((owner) => ({ owner, entries: [] })),
    suggest,
    reactions: {}, // "chain-step" -> [playerIds]
    reveal: null,
    over: false,
  };
}

function chainIndexFor(s, pid, step = s.step) {
  const n = s.order.length;
  return (s.order.indexOf(pid) - step + n * 2) % n;
}

function cleanStrokes(raw) {
  assert(Array.isArray(raw), 'Your drawing could not be read.');
  let points = 0;
  const out = [];
  for (const st of raw.slice(0, 800)) {
    if (!st || !Array.isArray(st.p)) continue;
    const c = Number(st.c);
    const w = Number(st.w);
    if (!Number.isInteger(c) || c < 0 || c >= PALETTE_SIZE || !Number.isInteger(w) || w < 0 || w >= WIDTHS) continue;
    const p = [];
    for (let i = 0; i + 1 < st.p.length; i += 2) {
      const x = Math.round(Number(st.p[i]));
      const y = Math.round(Number(st.p[i + 1]));
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      p.push(Math.max(0, Math.min(W, x)), Math.max(0, Math.min(H, y)));
    }
    if (!p.length) continue;
    points += p.length / 2;
    assert(points <= MAX_POINTS, 'That drawing is too detailed. Try fewer scribbles.');
    out.push({ c, w, p });
  }
  return out;
}

function action(s, pid, act, ctx) {
  assert(!s.over, 'The game is over.');
  if (act.type === 'submit') {
    assert(s.phase === 'play', 'Drawing time is over.');
    const chain = s.chains[chainIndexFor(s, pid)];
    assert(chain.entries.length === s.step, 'You already sent this one.');
    const kind = kindAt(s.step);
    if (kind === 'draw') {
      const strokes = cleanStrokes(act.strokes);
      assert(strokes.length > 0, 'Draw something first!');
      chain.entries.push({ pid, kind: 'drawing', strokes });
    } else {
      const text = cleanText(act.text, 80);
      assert(text.length > 0, kind === 'write' ? 'Write a phrase first.' : 'Write your guess first.');
      chain.entries.push({ pid, kind: 'text', text });
    }
  } else if (act.type === 'next') {
    assert(s.phase === 'reveal', 'Wait for the reveal.');
    assert(pid === ctx.hostId, 'Only the host can move the reveal along.');
    nextReveal(s);
  } else if (act.type === 'react') {
    assert(s.phase === 'reveal' || s.phase === 'over', 'Reactions open at the reveal.');
    const c = Number(act.chain);
    const st = Number(act.step);
    const chain = s.chains[c];
    assert(chain && chain.entries[st], 'Nothing to react to.');
    if (s.phase === 'reveal') {
      const shown = c < s.reveal.chain || (c === s.reveal.chain && st <= s.reveal.upTo);
      assert(shown, "That hasn't been revealed yet.");
    }
    const key = `${c}-${st}`;
    const list = s.reactions[key] || [];
    s.reactions[key] = list.includes(pid) ? list.filter((x) => x !== pid) : list.concat(pid);
  } else {
    assert(false, 'Unknown action.');
  }
  check(s, ctx);
}

function finishStep(s, ctx) {
  const kind = kindAt(s.step);
  for (const id of s.order) {
    const chain = s.chains[chainIndexFor(s, id)];
    if (chain.entries.length > s.step) continue;
    chain.entries.push(kind === 'draw'
      ? { pid: id, kind: 'drawing', strokes: [], missing: true }
      : { pid: id, kind: 'text', text: '(ran out of time)', missing: true });
  }
  s.step += 1;
  if (s.step >= s.steps) {
    s.phase = 'reveal';
    s.reveal = { chain: 0, upTo: 0 };
    s.endsAt = null;
  } else {
    s.endsAt = ctx.now + STEP_MS[kindAt(s.step)];
  }
}

function nextReveal(s) {
  const chain = s.chains[s.reveal.chain];
  if (s.reveal.upTo < chain.entries.length - 1) s.reveal.upTo += 1;
  else if (s.reveal.chain < s.chains.length - 1) s.reveal = { chain: s.reveal.chain + 1, upTo: 0 };
  else { s.phase = 'over'; s.over = true; }
}

function progress(s, ctx) {
  const needed = s.order.filter((id) => ctx.present.has(id));
  return { done: needed.filter((id) => s.chains[chainIndexFor(s, id)].entries.length > s.step).length, total: needed.length };
}

function check(s, ctx) {
  if (s.phase !== 'play') return;
  const p = progress(s, ctx);
  if (p.done === p.total || ctx.now >= s.endsAt + GRACE_MS) finishStep(s, ctx);
}

function tick(s, ctx) {
  const before = `${s.phase}${s.step}`;
  check(s, ctx);
  return `${s.phase}${s.step}` !== before;
}

function advance(s, ctx) {
  if (s.phase === 'play') finishStep(s, ctx);
  else if (s.phase === 'reveal') nextReveal(s);
}

function entryView(s, c, st, pid) {
  const e = s.chains[c].entries[st];
  const r = s.reactions[`${c}-${st}`] || [];
  return { ...e, chain: c, step: st, laughs: r.length, laughed: r.includes(pid) };
}

function view(s, pid, ctx) {
  const v = { phase: s.phase, step: s.step, steps: s.steps, over: s.over, totalChains: s.chains.length };
  if (s.phase === 'play') {
    const c = chainIndexFor(s, pid);
    const chain = s.chains[c];
    Object.assign(v, {
      kind: kindAt(s.step),
      endsAt: s.endsAt,
      submitted: chain.entries.length > s.step,
      progress: progress(s, ctx),
      prompt: s.step > 0 ? chain.entries[s.step - 1] : null,
      suggestions: s.step === 0 ? s.suggest[pid] : null,
    });
  } else if (s.phase === 'reveal') {
    const { chain, upTo } = s.reveal;
    Object.assign(v, {
      reveal: {
        chain, upTo, owner: s.chains[chain].owner, length: s.chains[chain].entries.length,
        entries: Array.from({ length: upTo + 1 }, (_, i) => entryView(s, chain, i, pid)),
      },
    });
  } else {
    let best = null;
    const chains = s.chains.map((ch, c) => ({
      owner: ch.owner,
      entries: ch.entries.map((_, i) => {
        const e = entryView(s, c, i, pid);
        if (e.laughs > 0 && (!best || e.laughs > best.laughs)) best = e;
        return e;
      }),
    }));
    Object.assign(v, { chains, favorite: best });
  }
  return v;
}

module.exports = {
  id: 'scribble',
  name: 'Scribble Chain',
  emoji: '🖍️',
  description: 'Drawing telephone. Write a silly phrase, the next player draws it, the next guesses the drawing, and so on down the chain. Then watch how it all went wrong.',
  minPlayers: 3,
  maxPlayers: 12,
  init, action, check, tick, advance, view,
};
