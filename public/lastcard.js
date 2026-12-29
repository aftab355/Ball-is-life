/* Last Card: the table, the cards, and the animations.
   The renderer returns HTML like every other game. before()/after() wrap each re-render so cards can
   fly from where they were to where they are now, and events from the server (view.fx) get their splash. */
(function () {
  'use strict';
  const { esc, actBtn, renderers } = window.GameUI;

  // name, suit, main colour (for particles)
  const COLORS = { r: ['Red', '♦', '#ff3b57'], y: ['Yellow', '★', '#ffc928'], g: ['Green', '♣', '#1fc977'], b: ['Blue', '●', '#3385ff'] };
  // Drawn as SVG: the text symbol turns into an emoji on some phones.
  const NO = '<svg class="lc-no" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M6 18 18 6"/></svg>';
  // symbol on the card, spoken name
  const FACES = {
    skip: [NO, 'Skip'], rev: ['⇄', 'Reverse'], d2: ['+2', 'Draw 2'], d4: ['+4', 'Draw 4'], all: ['ALL', 'Discard All'], skipall: [NO + NO, 'Skip Everyone'],
    wild: ['✦', 'Wild'], wd4: ['+4', 'Wild Draw 4'], wrd4: ['⇄+4', 'Wild Reverse Draw 4'], wd6: ['+6', 'Wild Draw 6'], wd10: ['+10', 'Wild Draw 10'], roul: ['?', 'Colour Roulette'],
  };
  const WILDS = ['wild', 'wd4', 'wrd4', 'wd6', 'wd10', 'roul'];
  const tilt = (id) => ((id * 47) % 23) - 11;

  function card(c, { attrs = '', cls = '', style = '', button = false, disabled = false } = {}) {
    const [face, name] = FACES[c.k] || [c.k, c.k];
    const title = c.c ? `${COLORS[c.c][0]} ${name}` : name;
    const tag = button ? 'button' : 'div';
    const corner = `${face}<i>${c.c ? COLORS[c.c][1] : ''}</i>`;
    return `<${tag} class="lc-card ${c.c ? 'lc-' + c.c : 'lc-w'} ${cls}" data-cid="${c.id}" title="${esc(title)}" aria-label="${esc(title)}" style="${style}" ${button ? 'type="button"' : 'role="img"'} ${attrs}${disabled ? ' disabled' : ''}>
      <span class="lc-corner">${corner}</span><b class="${(face.length > 2 && c.k !== 'skip') ? 'long' : ''}">${face}</b><span class="lc-corner end">${corner}</span>${FACES[c.k] ? `<span class="lc-name">${name}</span>` : ''}</${tag}>`;
  }
  const BACK = '<div class="lc-card lc-back" aria-hidden="true"><b>LC</b></div>';

  function wheel(payload) {
    return `<div class="lc-wheel">${Object.entries(COLORS).map(([c, [name, suit]]) => actBtn(`<span>${suit}<small>${name}</small></span>`, { ...payload, color: c }, { cls: `lc-pick lc-${c}` })).join('')}</div>`;
  }

  // Opponents sit on an arc over the table, in playing order from the left.
  // Spaced evenly along the arc itself, not by angle, so big tables don't bunch up at the ends.
  const ARC = (() => {
    const pts = [[-1, 0, 0]];
    for (let k = 1; k <= 200; k++) {
      const a = Math.PI * (1 - k / 200); const x = Math.cos(a); const y = Math.sin(a);
      const [px, py, d] = pts[k - 1];
      pts.push([x, y, d + Math.hypot((x - px) * 2.3, y - py)]);
    }
    return pts;
  })();
  function seatPos(i, n) {
    const want = ARC[200][2] * (n === 1 ? 0.5 : i / (n - 1));
    const [x, y] = ARC.find((p) => p[2] >= want - 1e-9);
    return `--x:${(50 + 43 * x).toFixed(1)}%;--y:${(60 - 44 * y).toFixed(1)}%`;
  }
  // Phones, either way up: seats in a strip along the top instead of around the table.
  const compact = window.matchMedia('(max-width: 700px), (max-height: 560px)');

  function handHtml(v, wildId) {
    const n = v.hand.length;
    const per = window.innerWidth < 700 ? 8 : 13;
    const rows = Math.max(1, Math.ceil(n / per));
    const size = Math.ceil(n / rows);
    let html = '';
    for (let r = 0; r < rows; r++) {
      const row = v.hand.slice(r * size, (r + 1) * size);
      const spread = rows > 1 ? 0.8 : Math.min(4, 26 / row.length);
      html += `<div class="lc-row" style="--n:${row.length}">${row.map((c, i) => {
        const ok = v.playable.includes(c.id);
        const off = i - (row.length - 1) / 2;
        const needsColor = !c.c && c.k !== 'roul';
        const why = v.pending ? `Only a +${v.pending.min} or higher can go on this.` : v.drawn ? 'Play the card you just drew.'
          : c.k === 'wd4' ? 'Wild +4 is only for when you have no card of the current colour.' : 'That card doesn\'t match the colour, number or symbol.';
        const attrs = !ok ? (v.myTurn && v.phase === 'play' ? `aria-disabled="true" data-lc-why="${esc(why)}"` : 'disabled') : needsColor ? `data-cmd="lc-wild" data-value="${c.id}"` : `data-act data-payload="${esc(JSON.stringify({ type: 'play', card: c.id, move: v.move }))}"`;
        return card(c, {
          button: true, attrs,
          style: `--rot:${(off * spread).toFixed(2)}deg;--drop:${(off * off * (rows > 1 ? 0.15 : row.length > 9 ? 0.25 : 0.6)).toFixed(1)}px`,
          cls: `${ok ? 'ok' : ''} ${v.myTurn && v.phase === 'play' && !ok ? 'dim' : ''} ${c.id === v.drawn ? 'drawn' : ''} ${wildId === c.id ? 'picking' : ''}`,
        });
      }).join('')}</div>`;
    }
    return html;
  }

  const RULES = {
    normal: ['Match the colour, number or symbol. If you can\'t or don\'t want to, draw one; you may play it straight away.', '+2 and Wild +4: the next player draws and loses their turn. No stacking.', 'Wild +4 is only allowed when you have no card of the current colour.', 'With two players, Reverse acts like Skip.'],
    nomercy: ['Match the colour, number or symbol. If you can\'t, draw until you can, then play that card.', 'Any draw card can be stacked with one of equal or higher value, whatever its colour. Whoever can\'t stack takes the lot and loses their turn.', '7: swap hands with someone. 0: everyone passes their hand along.', 'Discard All dumps every card of that colour. Skip Everyone gives you another turn.', 'Wild Reverse +4 turns play around first. With two players it hits you, unless you stack.', 'Colour Roulette: the next player names a colour and draws until it shows up.', '25 cards and you\'re out. Win by emptying your hand or being the last one left.'],
  };

  function lastcard(v, ctx) {
    const nm = (id) => esc(ctx.name(id));
    // Seats in order starting from me.
    const at = Math.max(0, v.seats.findIndex((x) => x.id === ctx.me));
    const [me, ...others] = [...v.seats.slice(at), ...v.seats.slice(0, at)];
    const wild = v.myTurn && v.hand.find((c) => c.id === ctx.pickingWild && v.playable.includes(c.id));

    const seat = (x, i) => {
      const minis = Math.min(x.count, 9);
      return `<div class="lc-seat ${x.id === v.turn && !v.over ? 'turn' : ''} ${x.out ? 'out' : ''}" data-seat="${x.id}" style="${seatPos(i, others.length)}">
      <div class="lc-face">${ctx.avatar(x.id, 46)}<span class="lc-count ${v.mercy && x.count >= 18 ? 'hot' : ''}">${x.out ? '💀' : x.count}</span></div>
      <div class="lc-seat-name">${nm(x.id)}</div>
      ${x.out ? `<div class="lc-tag">${x.out === 'mercy' ? 'knocked out' : 'left'}</div>`
        : `<div class="lc-mini" aria-hidden="true">${Array.from({ length: minis }, (_, k) => `<i style="--k:${k - (minis - 1) / 2}"></i>`).join('')}</div>`}
      ${x.called && x.count === 1 ? '<div class="lc-tag call">Last card!</div>' : ''}
      ${x.catchable && !v.amOut ? actBtn('Catch!', { type: 'catch', target: x.id }, { cls: 'lc-catch' }) : ''}</div>`;
    };

    let head = '';
    let modal = '';
    if (v.over) {
      const how = v.seats.every((x) => x.id === v.winner || x.out) ? 'Last one standing' : 'Out of cards';
      modal = `<div class="lc-modal win"><div class="lc-trophy">🏆</div><h2>${v.winner === ctx.me ? 'You win!' : `${nm(v.winner)} wins!`}</h2><p>${how}</p>
        ${ctx.isHost ? '<button class="btn primary" data-cmd="start">Play again</button>' : '<p class="small">The host can start another round.</p>'}</div>`;
    } else if (v.amOut) head = `💀 You hit ${v.mercy} cards. You're out, but you can watch.`;
    else if (!v.myTurn) {
      const doing = v.phase === 'swap' ? 'is choosing who to swap with' : v.phase === 'roulette' ? 'is spinning the roulette' : v.pending ? `is facing a +${v.pending.n}` : 'is playing';
      head = `${nm(v.turn)} ${doing}…`;
    } else if (v.phase === 'swap') {
      head = 'Choose who to swap hands with';
      modal = `<div class="lc-modal"><h2>Swap your whole hand with…</h2><div class="choices">${others.filter((x) => !x.out).map((x) => actBtn(`${ctx.avatar(x.id, 26)} ${nm(x.id)} · ${x.count}`, { type: 'swap', target: x.id, move: v.move })).join('')}</div></div>`;
    } else if (v.phase === 'roulette') {
      head = 'Colour Roulette';
      modal = `<div class="lc-modal"><h2>Colour Roulette</h2><p>Name a colour. You draw until you hit it.</p>${wheel({ type: 'color', move: v.move })}</div>`;
    } else if (wild) {
      head = 'Pick a colour';
      modal = `<div class="lc-modal"><h2>Pick a colour</h2>${wheel({ type: 'play', card: wild.id, move: v.move })}<button class="btn small" data-cmd="lc-wild" data-value="">Cancel</button></div>`;
    } else if (v.pending) head = v.playable.length ? `Stack +${v.pending.min} or higher` : `You can't stack. Take ${v.pending.n}`;
    else if (v.drawn) head = v.canPass ? 'Play the card you drew, or keep it' : 'Play the card you drew';
    else head = v.playable.length ? 'Your turn' : 'Nothing to play. Draw!';

    // The deck only ever draws. Taking a stacked penalty you could answer is a separate, explicit button.
    const canStack = v.pending && v.playable.length > 0;
    const deckLabel = v.pending ? `Take ${v.pending.n}` : 'Draw';
    const drawAct = esc(JSON.stringify({ type: 'draw', move: v.move }));
    const deckWhy = !v.myTurn || v.phase !== 'play' ? '' : canStack ? `Stack a card, or press “Take ${v.pending.n}”.` : v.drawn ? 'You already drew. Play that card.' : !v.canDraw ? 'You have a card you can play.' : '';
    const deck = deckWhy
      ? `<button type="button" class="lc-deck" id="lc-deck" data-lc-why="${esc(deckWhy)}" aria-label="Deck">${BACK}${BACK}${BACK}</button>`
      : v.canDraw
      ? `<button type="button" class="lc-deck live ${v.playable.length ? '' : 'must'}" id="lc-deck" data-act data-payload="${drawAct}" aria-label="${deckLabel}">${BACK}${BACK}${BACK}<span class="lc-deck-label">${deckLabel}</span></button>`
      : `<div class="lc-deck" id="lc-deck">${BACK}${BACK}${BACK}</div>`;

    return `<div class="lc-stage ${v.myTurn ? 'mine' : ''}">
      <div class="lc-bar"><span class="lc-ruleset">${v.mode === 'nomercy' ? '💀 No Mercy' : 'Normal rules'}</span>
        <span class="lc-spacer"></span>${v.endsAt && !v.over ? `<span class="timer" data-countdown="${v.endsAt}">--:--</span>` : ''}
        <button type="button" class="lc-icon" data-lc-cmd="rules" aria-label="Rules" title="Rules">?</button>
        <button type="button" class="lc-icon" data-lc-cmd="mute" aria-label="Sound on or off" title="Sound on or off">${muted() ? '🔇' : '🔊'}</button></div>
      <div class="lc-table">
      <div class="lc-seats ${others.length > 5 ? 'many' : ''}">${others.map(seat).join('')}</div>
      <div class="lc-center">
        <svg class="lc-ring ${v.dir === 1 ? '' : 'ccw'}" viewBox="0 0 200 200" aria-hidden="true"><g>${[0, 120, 240].map((a) => `<g transform="rotate(${a} 100 100)"><path d="M100 10 A90 90 0 0 1 169 42" /><path class="tip" d="M182 56 L160 48 L176 32 Z"/></g>`).join('')}</g></svg>
        ${deck}
        <div class="lc-discard" id="lc-discard">${v.under.map((c) => card(c, { style: `--rot:${tilt(c.id)}deg` })).join('')}${card(v.top, { cls: 'top', style: `--rot:${tilt(v.top.id)}deg` })}</div>
        ${v.pending ? `<div class="lc-pending" style="--heat:${Math.min(1, v.pending.n / 20)}">+${v.pending.n}</div>` : ''}
        <div class="lc-color ${v.color ? 'lc-' + v.color : ''}">${v.color ? `${COLORS[v.color][1]} ${COLORS[v.color][0]}` : 'Which colour?'}</div>
      </div></div>
      <div class="lc-feed" aria-live="polite">${v.log.slice(-3).map((l) => `<div>${esc(l)}</div>`).join('')}</div>
      <div class="lc-me ${v.myTurn ? 'turn' : ''}" data-seat="${ctx.me}">
        <div class="lc-prompt"><span class="lc-head">${head}</span>
          ${canStack ? actBtn(`Take ${v.pending.n}`, { type: 'draw', move: v.move }, { cls: 'lc-take' }) : ''}
          ${v.canPass ? actBtn('Keep it', { type: 'pass', move: v.move }, { cls: 'lc-pass' }) : ''}
          ${v.canCall ? actBtn('LAST CARD!', { type: 'call' }, { cls: 'lc-call' }) : ''}
          ${v.amOut || v.over ? '' : `<span class="lc-mycount ${v.mercy && me.count >= 18 ? 'hot' : ''}">${me.count}${v.mercy ? ` / ${v.mercy}` : ''} cards</span>`}</div>
        <div class="lc-hand">${handHtml(v, wild && wild.id)}</div>
      </div>
      ${modal ? `<div class="lc-veil">${modal}</div>` : ''}
      <div class="lc-rules" ${rulesOpen ? '' : 'hidden'}><h3>${v.mode === 'nomercy' ? '💀 No Mercy' : 'Normal'} rules</h3><ul>${RULES[v.mode].map((x) => `<li>${esc(x)}</li>`).join('')}<li>Down to one card? Hit “Last card!” before the next player moves, or anyone can catch you for +2.</li></ul><button type="button" class="btn small" data-lc-cmd="rules">Close</button></div>
    </div>`;
  }
  renderers.lastcard = lastcard;

  // ---------------- sound (synthesised, no files) ----------------
  let rulesOpen = false;
  let audio = null;
  function muted() { try { return localStorage.getItem('lc_muted') === '1'; } catch { return false; } }
  // Browsers only allow sound after a tap.
  document.addEventListener('pointerdown', () => {
    try { audio = audio || new (window.AudioContext || window.webkitAudioContext)(); if (audio.state === 'suspended') audio.resume(); } catch { /* no sound */ }
  });
  function tone(from, to, dur, { type = 'triangle', vol = 0.12, at = 0 } = {}) {
    if (!audio || audio.state !== 'running' || muted() || !document.body.classList.contains('lc-mode')) return;
    const t = audio.currentTime + at;
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.type = type;
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(audio.destination);
    o.start(t); o.stop(t + dur);
  }
  const SOUND = {
    play: () => tone(420, 160, 0.09, { vol: 0.2 }),
    draw: (at) => tone(900, 500, 0.05, { type: 'square', vol: 0.03, at }),
    turn: () => { tone(660, 660, 0.12); tone(990, 990, 0.2, { at: 0.1 }); },
    whoosh: () => tone(200, 900, 0.3, { type: 'sine' }),
    hit: (n) => tone(180, 40, 0.5, { type: 'sawtooth', vol: Math.min(0.3, 0.12 + n / 100) }),
    call: () => [523, 659, 784].forEach((f, i) => tone(f, f, 0.18, { at: i * 0.08 })),
    out: () => [400, 300, 200, 90].forEach((f, i) => tone(f, f * 0.9, 0.25, { type: 'sawtooth', at: i * 0.16, vol: 0.1 })),
    win: () => [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, f, 0.3, { at: i * 0.11 })),
  };

  // While a finger or mouse button is down on the table, new states wait (briefly) for the click to land.
  let pressing = 0;
  let held = null;
  function release() {
    pressing = 0;
    if (held) { const f = held; held = null; f(); }
  }
  function hold(fn) {
    if (!pressing) return false;
    held = fn; // only the newest state matters
    return true;
  }
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('.lc-stage')) return;
    clearTimeout(pressing);
    pressing = setTimeout(release, 700);
  }, true);
  for (const ev of ['pointerup', 'pointercancel']) document.addEventListener(ev, () => { if (pressing) { clearTimeout(pressing); pressing = setTimeout(release, 30); } }, true);

  document.addEventListener('click', (e) => {
    const whyEl = e.target.closest('[data-lc-why]');
    if (whyEl) { api.toast(whyEl.dataset.lcWhy); return; }
    const b = e.target.closest('[data-lc-cmd]');
    if (!b) return;
    if (b.dataset.lcCmd === 'mute') {
      try { localStorage.setItem('lc_muted', muted() ? '0' : '1'); } catch { /* ignore */ }
      b.textContent = muted() ? '🔇' : '🔊';
    } else {
      rulesOpen = !rulesOpen;
      document.querySelector('.lc-rules').hidden = !rulesOpen;
    }
  });

  // Cards in hand tip towards the pointer, and their sheen follows it.
  document.addEventListener('pointermove', (e) => {
    const el = e.pointerType === 'mouse' && e.target.closest && e.target.closest('.lc-hand .lc-card');
    if (!el) return;
    const b = el.getBoundingClientRect();
    const x = (e.clientX - b.left) / b.width - 0.5; const y = (e.clientY - b.top) / b.height - 0.5;
    el.style.setProperty('--ry', `${(x * 34).toFixed(1)}deg`);
    el.style.setProperty('--rx', `${(-y * 26).toFixed(1)}deg`);
    el.style.setProperty('--sheen', `${(50 + x * 90).toFixed(0)}%`);
  });

  // ---------------- animation ----------------
  const calm = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let prev = null; // { gid, fxN, myTurn } of the last render
  let rects = new Map(); // where each hand card was before this render
  let layer = null; // lives outside the room, so re-renders don't cut animations short

  // The 3D table (lastcard3d.js) loads the first time a game is shown. Until then, or if WebGL is missing,
  // the flat table underneath is what you see, so the game always works.
  let gl = null;
  let glLoading = false;
  let latest = null; // last view shown, for when the 3D table arrives or the window changes size
  function load3d() {
    if (gl || glLoading) return;
    glLoading = true;
    import('/lastcard3d.js').then((m) => m.create()).then((x) => { gl = x; sync3d(); }).catch((err) => console.warn('3D table unavailable, using the flat one.', err));
  }
  const describe = (c) => ({ card: c, label: (FACES[c.k] || [c.k])[0], name: FACES[c.k] ? FACES[c.k][1] : '' });
  function sync3d() {
    const stage = document.querySelector('.lc-stage');
    const on = !!(gl && !gl.failed && stage && latest);
    document.body.classList.toggle('lc-3d', on);
    if (!on) return;
    try { gl.sync(stage, latest, describe, compact.matches); } catch (err) { gl.failed = true; document.body.classList.remove('lc-3d'); console.warn(err); }
  }
  const in3d = () => !!(gl && !gl.failed && document.body.classList.contains('lc-3d'));
  window.addEventListener('resize', () => sync3d());
  // Turning the phone changes the layout: lay the hand out again and bring the table back into view.
  window.matchMedia('(orientation: portrait)').addEventListener('change', () => {
    const stage = document.querySelector('.lc-stage');
    if (stage && !/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) setTimeout(() => { api.rerender(); document.querySelector('.lc-stage').scrollIntoView({ block: 'start' }); sync3d(); }, 150);
  });

  // Add an element to the effects layer, animate it, then remove it.
  function fling(el, frames, opts) {
    if (!layer) { layer = document.createElement('div'); layer.id = 'lc-fx'; layer.setAttribute('aria-hidden', 'true'); document.body.appendChild(layer); }
    layer.appendChild(el);
    el.animate(frames, { fill: 'both', ...opts }).onfinish = () => el.remove();
  }
  const mid = (r) => ({ x: r.left + r.width / 2, y: r.top + r.height / 2 });
  const rectOf = (sel) => { const el = document.querySelector(sel); return el ? el.getBoundingClientRect() : null; };
  const seatRect = (id) => rectOf(`.lc-stage [data-seat="${id}"]`);

  function backCard(from, to, delay, dur = 420) {
    if (in3d()) { gl.fly(from, to, { delay, dur: dur * 1.2 }); return; }
    const el = document.createElement('div');
    el.className = 'lc-fly';
    el.innerHTML = BACK;
    const a = mid(from); const b = mid(to);
    fling(el, [
      { transform: `translate(${a.x}px,${a.y}px) rotate(0deg)`, opacity: 1 },
      { transform: `translate(${(a.x + b.x) / 2}px,${(a.y + b.y) / 2 - 50}px) scale(.85) rotate(140deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${b.x}px,${b.y}px) scale(.45) rotate(300deg)`, opacity: 0.6 },
    ], { duration: dur, delay, easing: 'cubic-bezier(.3,.6,.3,1)' });
  }

  // One splash at a time, even when turns fly by; if they back up, the oldest news is dropped.
  let splashFree = 0;
  function splash(text, cls) {
    const at = Math.max(Date.now() + 200, splashFree);
    if (at > Date.now() + 2000) return;
    const delay = at - Date.now();
    splashFree = at + 850;
    const s = rectOf('.lc-stage');
    if (!s) return;
    const el = document.createElement('div');
    el.className = `lc-splash ${cls}`;
    el.textContent = text;
    el.style.left = `${s.left + s.width / 2}px`;
    el.style.top = `${Math.min(window.innerHeight * 0.42, s.top + s.height * 0.42)}px`;
    const pos = 'translate(-50%,-50%)';
    fling(el, calm() ? [{ transform: pos, opacity: 1 }, { transform: pos, opacity: 1, offset: 0.8 }, { transform: pos, opacity: 0 }] : [
      { transform: `${pos} scale(3) rotate(-14deg)`, opacity: 0 },
      { transform: `${pos} scale(.92) rotate(-5deg)`, opacity: 1, offset: 0.2 },
      { transform: `${pos} scale(1) rotate(-5deg)`, opacity: 1, offset: 0.7 },
      { transform: `${pos} scale(1.25) rotate(-3deg)`, opacity: 0 },
    ], { duration: 900, delay, easing: 'ease-out' });
  }

  function shake(power) {
    const el = document.querySelector('.lc-stage');
    if (!el || calm()) return;
    el.animate([0, -1, 0.8, -0.6, 0.4, -0.2, 0].map((k, i) => ({ transform: `translate(${k * power}px,${(i % 2 ? 1 : -1) * k * power * 0.6}px)` })), { duration: 450, delay: 300 });
  }

  function burst(at, colors, n, spread, dur = 800) {
    if (calm()) return;
    for (let i = 0; i < n; i++) {
      const el = document.createElement('div');
      el.className = 'lc-bit';
      el.style.background = colors[i % colors.length];
      const a = Math.random() * Math.PI * 2;
      const d = spread * (0.35 + Math.random() * 0.65);
      const x = at.x + Math.cos(a) * d; const y = at.y + Math.sin(a) * d;
      fling(el, [
        { transform: `translate(${at.x}px,${at.y}px)`, opacity: 0 },
        { transform: `translate(${at.x}px,${at.y}px)`, opacity: 1, offset: 0.02 },
        { transform: `translate(${x}px,${y}px) rotate(${d * 3}deg)`, opacity: 1, offset: 0.5 },
        { transform: `translate(${x}px,${y + spread * 0.7}px) rotate(${d * 6}deg) scale(.3)`, opacity: 0 },
      ], { duration: dur * (0.7 + Math.random() * 0.6), delay: 320, easing: 'cubic-bezier(.1,.7,.3,1)' });
    }
  }
  const CONFETTI = Object.values(COLORS).map((c) => c[2]);

  // Called just before the room re-renders: remember where my cards are.
  function before(r) {
    rects = new Map();
    if (!r || r.gameType !== 'lastcard') return;
    document.querySelectorAll('.lc-hand [data-cid]').forEach((el) => rects.set(el.dataset.cid, el.getBoundingClientRect()));
  }

  // My cards slide to their new places; new ones come off the deck (or from whoever I swapped with).
  function moveHand(events, fresh, me, deck) {
    const swap = events.find((e) => e.t === 'swap' && (e.a === me || e.b === me));
    const source = (swap && seatRect(swap.a === me ? swap.b : swap.a)) || deck;
    let k = 0;
    // Measure everything first: starting an animation moves the card.
    const els = [...document.querySelectorAll('.lc-hand [data-cid]')].map((el) => ({ el, now: mid(el.getBoundingClientRect()) }));
    for (const { el, now } of els) {
      const old = fresh ? null : rects.get(el.dataset.cid);
      const from = old || source;
      if (!from) continue;
      const dx = mid(from).x - now.x; const dy = mid(from).y - now.y;
      if (old && Math.hypot(dx, dy) < 2) continue;
      const base = getComputedStyle(el).transform; // the fan angle
      const rest = base === 'none' ? '' : base;
      el.animate([{ transform: `translate(${dx}px,${dy}px) ${rest}`, opacity: old ? 1 : 0 }, { opacity: 1, offset: 0.2 }, { transform: `translate(0px,0px) ${rest}`, opacity: 1 }],
        { duration: old ? 260 : 420, delay: old ? 0 : k * 55, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' });
      if (!old) { SOUND.draw(k * 0.055); k += 1; }
    }
  }

  // The played card flies from the player to the discard pile.
  function flyPlayed(e, v, me) {
    const el = document.querySelector('#lc-discard .top');
    const mine = e.p === me && rects.get(String(v.top.id));
    const from = mine || seatRect(e.p);
    if (!el || !from) return;
    if (in3d()) { gl.fly(from, null, { info: describe(v.top), toPile: true }); return; }
    const to = mid(el.getBoundingClientRect()); const a = mid(from);
    const dx = a.x - to.x; const dy = a.y - to.y;
    el.animate([
      { transform: `translate(${dx}px,${dy}px) rotate(${mine ? -20 : 200}deg) scale(${mine ? 1 : 0.5})` },
      { transform: `translate(${dx * 0.25}px,${dy * 0.25 - 30}px) rotate(20deg) scale(1.35)`, offset: 0.65 },
      { transform: `translate(0px,0px) rotate(${tilt(v.top.id)}deg) scale(1)` },
    ], { duration: 380, easing: 'cubic-bezier(.3,.7,.3,1)' });
  }

  function after(r, me, nameOf) {
    const v = r && r.gameType === 'lastcard' && r.state !== 'lobby' ? r.view : null;
    document.body.classList.toggle('lc-mode', !!v);
    if (!v) { prev = null; latest = null; document.body.classList.remove('lc-3d'); if (gl) gl.clear(); if (layer) layer.replaceChildren(); delete document.body.dataset.lcColor; return; }
    document.body.dataset.lcColor = v.color || '';
    const fresh = !prev || prev.gid !== v.gid;
    // A new deal: bring the table into view (the lobby may have been scrolled down). Before anything is measured.
    if (fresh) document.querySelector('.lc-stage').scrollIntoView({ block: 'start' });
    const events = fresh ? [] : v.fx.filter((e) => e.n > prev.fxN);
    const deck = rectOf('#lc-deck');
    latest = v;
    load3d();
    sync3d();

    if (!calm()) {
      moveHand(events, fresh, me, deck);
      const lastPlay = events.filter((e) => e.t === 'play').pop();
      if (lastPlay) flyPlayed(lastPlay, v, me);
      if (fresh && deck) v.seats.filter((x) => x.id !== me).forEach((x, i) => { const to = seatRect(x.id); if (to) for (let c = 0; c < 4; c++) backCard(deck, to, i * 60 + c * 110); });
    }

    // Someone else's update shouldn't replay the pop-up's entrance.
    const veil = document.querySelector('.lc-veil');
    const veilKey = veil ? `${v.phase}${v.over}` : '';
    if (veil && prev && prev.veilKey === veilKey) veil.classList.add('still');
    // Never cover the colour picker, the swap list or the result.
    const busy = !!document.querySelector('.lc-veil');
    if (busy && layer) { layer.querySelectorAll('.lc-splash').forEach((el) => el.remove()); splashFree = 0; }
    const say = (text, cls) => { if (!busy) splash(text, cls); };
    for (const e of events) {
      const you = e.p === me;
      if (e.t === 'play') {
        SOUND.play();
        const at = rectOf('#lc-discard');
        const wildcard = WILDS.includes(e.k);
        if (at && (wildcard || e.sum || e.k === 'all')) burst(mid(at), wildcard ? CONFETTI : [COLORS[e.color][2], '#fff'], wildcard ? 36 : 22, 90 + Math.min(e.sum, 20) * 9);
        if (e.sum) { say(`+${e.sum}`, e.sum >= 10 ? 'huge' : 'hurt'); shake(3 + Math.min(e.sum, 24)); SOUND.hit(e.sum); }
        const title = { rev: 'Reverse', all: 'Discard all', skipall: 'Skip everyone', roul: 'Roulette' }[e.k];
        if (title) { say(title, 'cool'); SOUND.whoosh(); }
      } else if (e.t === 'skip') say(you ? 'Skipped!' : 'Skip', you ? 'hurt' : 'cool');
      else if (e.t === 'draw') {
        const to = !you && deck && !calm() && seatRect(e.p);
        for (let i = 0; to && i < Math.min(e.c, 12); i++) { backCard(deck, to, i * 70); SOUND.draw(i * 0.07); }
      } else if (e.t === 'swap') {
        say('Hand swap', 'cool'); SOUND.whoosh();
        const a = seatRect(e.a); const b = seatRect(e.b);
        if (a && b && !calm()) for (let i = 0; i < 5; i++) { backCard(a, b, i * 60, 600); backCard(b, a, i * 60, 600); }
      } else if (e.t === 'pass') {
        say('Pass hands', 'cool'); SOUND.whoosh();
        const live = v.seats.filter((x) => !x.out);
        if (!calm()) live.forEach((x, i) => { const a = seatRect(x.id); const b = seatRect(live[(i + e.dir + live.length) % live.length].id); if (a && b) for (let k = 0; k < 3; k++) backCard(a, b, k * 70, 650); });
      } else if (e.t === 'call') { say('Last card!', 'call'); SOUND.call(); } else if (e.t === 'caught') {
        say(you ? 'Caught! +2' : `${nameOf(e.p)} got caught`, 'hurt'); SOUND.hit(2);
      } else if (e.t === 'out' && e.why === 'mercy') {
        say(you ? 'You\'re out' : `${nameOf(e.p)} is out`, 'huge'); shake(18); SOUND.out();
        const at = seatRect(e.p);
        if (at) burst(mid(at), ['#ff3b57', '#222', '#888'], 40, 160);
      } else if (e.t === 'win') {
        SOUND.win();
        const s = rectOf('.lc-stage');
        if (s) for (let i = 0; i < 4; i++) setTimeout(() => burst({ x: s.left + s.width * (0.2 + 0.2 * i), y: s.top + s.height * 0.3 }, CONFETTI, 40, 260, 1800), i * 220);
      }
    }
    if (v.myTurn && (fresh || !prev.myTurn)) SOUND.turn();
    prev = { gid: v.gid, fxN: v.fx.length ? v.fx[v.fx.length - 1].n : 0, myTurn: v.myTurn, veilKey };
  }

  const api = { before, after, hold, toast: () => {}, rerender: () => {} };
  window.LastCard = api;
})();
