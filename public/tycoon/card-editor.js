// A friendly editor for custom Surprise cards: one row per card with its text, what happens, and how much.
// It reads and writes the simple line format the server understands ("card text | effect").
(function () {
  const TYPES = [
    ['bank+', '💰 Get $ from the bank'],
    ['bank-', '💸 Pay $ to the bank'],
    ['each+', '🤝 Get $ from every player'],
    ['each-', '🎁 Pay $ to every player'],
    ['jail', '🚔 Go to jail'],
    ['back', '↩️ Go back spaces'],
    ['go', '📍 Go to a space'],
    ['none', '💬 Just a message'],
  ];
  const esc = (t) => String(t == null ? '' : t).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function parseLine(line) {
    const [rawText, rawEff = ''] = line.split('|');
    const text = rawText.trim();
    const e = rawEff.trim().toLowerCase();
    let m;
    if ((m = e.match(/^each\s*([+-])\s*\$?(\d+)/))) return { text, type: m[1] === '+' ? 'each+' : 'each-', amount: +m[2] };
    if ((m = e.match(/^([+-])\s*\$?(\d+)/))) return { text, type: m[1] === '+' ? 'bank+' : 'bank-', amount: +m[2] };
    if (e === 'jail') return { text, type: 'jail' };
    if ((m = e.match(/^back\s*(\d+)/))) return { text, type: 'back', amount: +m[1] };
    if ((m = rawEff.trim().match(/^go\s+(.+)/i))) return { text, type: 'go', space: m[1].trim() };
    if (e === 'none') return { text, type: 'none' };
    // no effect written: use a $ amount in the text, like the server does
    if ((m = text.match(/\$\s?(\d+)|(\d+)\s?\$/))) return { text, type: /\b(pay|lose|lost|owe|fine)\b/i.test(text) ? 'bank-' : 'bank+', amount: +(m[1] || m[2]) };
    return { text, type: 'none' };
  }
  function toLine(c) {
    const text = String(c.text || '').replace(/\|/g, '/').replace(/\n/g, ' ').trim();
    if (!text) return '';
    const n = Math.max(1, Math.floor(Number(c.amount) || 0));
    const eff = { 'bank+': `+${n}`, 'bank-': `-${n}`, 'each+': `each +${n}`, 'each-': `each -${n}`, jail: 'jail', back: `back ${Math.min(12, n)}`, go: `go ${c.space || 'Payday'}`, none: 'none' }[c.type] || 'none';
    return `${text} | ${eff}`;
  }

  // mount(el, { value, spaces, onChange }) -> { get value(), set(value) }
  function mount(el, { value = '', spaces = [], onChange = () => {} } = {}) {
    let cards = String(value).split('\n').map((l) => l.trim()).filter(Boolean).map(parseLine);
    const serial = () => cards.map(toLine).filter(Boolean).join('\n');
    let last = serial();
    const commit = () => { const v = serial(); if (v !== last) { last = v; onChange(v); } };
    const row = (c, i) => {
      const needsAmount = ['bank+', 'bank-', 'each+', 'each-', 'back'].includes(c.type);
      return `<div class="ce-card" data-i="${i}">
        <input class="ce-text" data-f="text" maxlength="150" placeholder="What the card says, e.g. M4 sues you for Popeyes" value="${esc(c.text)}">
        <div class="ce-row">
          <select class="ce-type" data-f="type">${TYPES.map(([v, l]) => `<option value="${v}" ${v === c.type ? 'selected' : ''}>${l}</option>`).join('')}</select>
          ${needsAmount ? `<span class="ce-amt">${c.type === 'back' ? '' : '$'}<input type="number" inputmode="numeric" min="1" max="${c.type === 'back' ? 12 : 2000}" data-f="amount" value="${esc(c.amount || (c.type === 'back' ? 3 : 50))}">${c.type === 'back' ? ' spaces' : ''}</span>` : ''}
          ${c.type === 'go' ? `<select data-f="space">${spaces.map((s) => `<option ${s === c.space ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>` : ''}
          <button type="button" class="ce-del" data-del="${i}" title="Delete card">✕</button>
        </div></div>`;
    };
    const render = () => {
      el.innerHTML = `<div class="ce-list">${cards.map(row).join('') || '<div class="ce-empty">No cards yet.</div>'}</div>
        <button type="button" class="ce-add">＋ Add a card</button>`;
    };
    el.addEventListener('input', (e) => {
      const box = e.target.closest('.ce-card');
      if (!box || !e.target.dataset.f) return;
      const c = cards[+box.dataset.i];
      c[e.target.dataset.f] = e.target.value;
      if (e.target.tagName === 'SELECT') {
        if (e.target.dataset.f === 'type' && c.type === 'go' && !c.space) c.space = spaces[0];
        render();
        commit();
      }
    });
    el.addEventListener('change', (e) => { if (e.target.tagName === 'INPUT') commit(); });
    el.addEventListener('click', (e) => {
      if (e.target.closest('.ce-add')) {
        cards.push({ text: '', type: 'bank+', amount: 50 });
        render();
        const inputs = el.querySelectorAll('.ce-text');
        inputs[inputs.length - 1].focus();
      } else if (e.target.dataset.del != null) {
        cards.splice(+e.target.dataset.del, 1);
        render();
        commit();
      }
    });
    render();
    return {
      get value() { return serial(); },
      set(v) { cards = String(v || '').split('\n').map((l) => l.trim()).filter(Boolean).map(parseLine); last = serial(); render(); },
      get count() { return cards.filter((c) => String(c.text).trim()).length; },
    };
  }

  // shared look, injected once
  const css = `.ce-list{display:grid;gap:8px}.ce-card{background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.14);border-radius:10px;padding:8px;display:grid;gap:6px}
  .ce-card input,.ce-card select{font:500 13px Montserrat,system-ui,sans-serif;color:#fff;background:rgba(0,0,0,.25);border:1px solid rgba(255,255,255,.16);border-radius:8px;padding:7px 8px}
  .ce-card select option{color:#111}.ce-text{width:100%}.ce-row{display:flex;gap:6px;align-items:center;flex-wrap:wrap}.ce-type{flex:1;min-width:150px}
  .ce-amt{display:inline-flex;align-items:center;gap:3px;font-weight:700}.ce-amt input{width:78px}
  .ce-del{background:rgba(229,72,77,.25);border:1px solid rgba(229,72,77,.5);color:#fff;border-radius:8px;width:32px;height:32px;cursor:pointer}
  .ce-add{margin-top:8px;width:100%;padding:9px;border-radius:10px;border:1px dashed rgba(255,255,255,.35);background:transparent;color:#fff;font:700 12px Montserrat,system-ui,sans-serif;letter-spacing:.06em;cursor:pointer}
  .ce-empty{color:#aab3cc;font-size:13px}`;
  const st = document.createElement('style');
  st.textContent = css;
  document.head.appendChild(st);
  window.CardEditor = { mount, parseLine, toLine };
})();
