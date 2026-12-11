/* Per-game renderers. Each takes the player's private view of the game and returns HTML.
   Buttons with data-act send a game action; the payload is in data-payload (JSON). */
(function () {
  'use strict';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function actBtn(label, payload, opts = {}) {
    const cls = ['btn', opts.cls || '', opts.selected ? 'selected' : ''].join(' ');
    const confirm = opts.confirm ? ` data-confirm="${esc(opts.confirm)}"` : '';
    return `<button class="${cls}" data-act data-payload="${esc(JSON.stringify(payload))}"${confirm}${opts.disabled ? ' disabled' : ''}>${label}</button>`;
  }

  function playerChoices(ctx, ids, type, selected, exclude = []) {
    return `<div class="choices">${ids
      .filter((id) => !exclude.includes(id))
      .map((id) => actBtn(`${ctx.avatar(id, 22)} ${esc(ctx.name(id))}`, { type, target: id }, { selected: selected === id }))
      .join('')}</div>`;
  }

  function scoreTable(ctx, scores, highlight = []) {
    const rows = Object.entries(scores).sort((a, b) => b[1] - a[1]);
    return `<table class="score-table">${rows
      .map(([id, s], i) => `<tr><td>${i + 1}.</td><td>${ctx.avatar(id, 22)} ${esc(ctx.name(id))}${id === ctx.me ? ' <span class="muted">(you)</span>' : ''}${highlight.includes(id) ? ' <span class="badge live">+1</span>' : ''}</td><td class="num">${s}</td></tr>`)
      .join('')}</table>`;
  }

  function winnerOf(scores) {
    const max = Math.max(...Object.values(scores));
    return Object.keys(scores).filter((id) => scores[id] === max);
  }

  // ---------------- Mafia ----------------
  function mafia(v, ctx) {
    const you = v.you;
    const out = [];
    if (v.over) {
      const won = (v.winner === 'mafia') === (you.team === 'mafia');
      out.push(`<div class="banner ${won ? 'good' : 'bad'}">${v.winner === 'town' ? '🏘️ The Town wins!' : '🔪 The Mafia win!'} ${won ? 'You won.' : 'You lost.'}</div>`);
    }
    out.push(`<div class="card-secret ${you.team === 'mafia' ? 'spy' : ''}">
      <div class="muted small">Your role</div>
      <div class="big">${esc(you.label)}</div>
      <div class="small">${esc(you.blurb)}</div>
      ${v.team ? `<div class="small" style="margin-top:8px">Your fellow Mafia: <b>${v.team.filter((id) => id !== ctx.me).map((id) => esc(ctx.name(id))).join(', ') || 'none, you work alone'}</b></div>` : ''}
      ${!you.alive && !v.over ? '<div class="badge busy" style="margin-top:8px">You have been eliminated. You can watch, but please stay quiet.</div>' : ''}
    </div>`);

    if (!v.over) {
      const phaseTitle = v.phase === 'night' ? `🌙 Night ${v.round}` : `☀️ Day ${v.round}`;
      let body = '';
      if (!you.alive) body = '<p class="muted">Spectating.</p>';
      else if (v.phase === 'night') {
        if (you.role === 'mafia') {
          const votes = Object.entries(v.mafiaVotes || {}).map(([m, t]) => `${esc(ctx.name(m))} → <b>${esc(ctx.name(t))}</b>`).join('<br>');
          body = `<p>Choose who to eliminate tonight. If you disagree, one of your most-voted targets is chosen at random.</p>${playerChoices(ctx, v.alive, 'kill', v.myChoice, v.team)}${votes ? `<p class="small muted">Mafia votes:<br>${votes}</p>` : ''}`;
        } else if (you.role === 'doctor') {
          body = `<p>Choose someone to protect tonight.</p>${playerChoices(ctx, v.alive, 'save', v.myChoice)}`;
        } else if (you.role === 'detective') {
          body = `<p>Choose someone to investigate.</p>${playerChoices(ctx, v.alive, 'investigate', v.myChoice, [ctx.me])}`;
        } else body = '<p class="muted">The night is quiet… wait while the special roles act.</p>';
        if (v.myChoice) body += `<p class="small muted">Locked in: ${esc(ctx.name(v.myChoice))} (you can still change it).</p>`;
      } else {
        const voted = Object.keys(v.dayVotes || {}).length;
        const tally = Object.entries(v.dayVotes || {}).map(([a, t]) => `${esc(ctx.name(a))} → ${t === 'skip' ? '<i>skip</i>' : `<b>${esc(ctx.name(t))}</b>`}`).join('<br>');
        body = `<p>Discuss in the chat, then vote someone out. Most votes is eliminated; a tie means nobody is.</p>
          ${playerChoices(ctx, v.alive, 'vote', v.myChoice, [ctx.me])}
          <div style="margin-top:8px">${actBtn('Skip vote', { type: 'vote', target: 'skip' }, { selected: v.myChoice === 'skip', cls: 'small' })}</div>
          <p class="small muted">${voted}/${v.alive.length} voted${tally ? `<br>${tally}` : ''}</p>`;
      }
      out.push(`<div class="panel"><h2>${phaseTitle}</h2>${body}</div>`);
    }

    if (v.findings && v.findings.length) {
      out.push(`<div class="panel"><h3>🔎 Your investigations</h3>${v.findings.map((f) => `<div>Night ${f.round}: ${esc(ctx.name(f.target))} is <b style="color:${f.isMafia ? 'var(--bad)' : 'var(--good)'}">${f.isMafia ? 'Mafia' : 'not Mafia'}</b></div>`).join('')}</div>`);
    }

    out.push(`<div class="panel"><h3>Players</h3><div class="choices">${v.alive.concat(v.dead).map((id) => {
      const dead = v.dead.includes(id);
      const role = v.roles ? ` · ${esc(v.roles[id])}` : '';
      return `<span class="badge ${dead ? '' : 'live'}">${dead ? '💀' : '🙂'} ${esc(ctx.name(id))}${role}</span>`;
    }).join('')}</div></div>`);

    out.push(`<div class="panel"><h3>Story so far</h3><div class="log">${v.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div></div>`);
    return out.join('');
  }

  // ---------------- Imposter ----------------
  function imposter(v, ctx) {
    const out = [];
    if (v.over) {
      const caught = v.result.caught;
      const amImposter = v.imposter === ctx.me;
      const won = caught !== amImposter;
      out.push(`<div class="banner ${won ? 'good' : 'bad'}">${caught ? `🎯 The imposter, ${esc(ctx.name(v.imposter))}, was caught!` : `🎭 The imposter, ${esc(ctx.name(v.imposter))}, got away!`} ${amImposter ? '(That was you!)' : ''}</div>`);
      out.push(`<div class="panel"><div class="row"><div><div class="muted small">Crew word</div><div style="font-size:22px;font-weight:800">${esc(v.crewWord)}</div></div><div class="spacer"></div><div><div class="muted small">Imposter word</div><div style="font-size:22px;font-weight:800">${esc(v.imposterWord)}</div></div></div>
        <h3 style="margin-top:14px">Votes</h3>${Object.entries(v.result.counts).sort((a, b) => b[1] - a[1]).map(([id, c]) => `<div>${esc(ctx.name(id))}: <b>${c}</b></div>`).join('') || '<p class="muted">No votes.</p>'}</div>`);
    } else {
      out.push(`<div class="card-secret"><div class="muted small">Category: ${esc(v.category)}</div><div class="big">${esc(v.word)}</div>
        <div class="small muted">Everyone has this word… except one player, who has a slightly different word. It could be you.</div></div>`);
    }

    const rounds = [];
    for (let r = 1; r <= v.totalRounds; r++) {
      const cs = v.clues.filter((c) => c.round === r);
      if (!cs.length) continue;
      rounds.push(`<div><div class="muted small">Round ${r}</div>${cs.map((c) => `<div>${ctx.avatar(c.pid, 20)} <b>${esc(ctx.name(c.pid))}</b>: ${esc(c.text)}</div>`).join('')}</div>`);
    }

    if (v.phase === 'clues') {
      const mine = v.current === ctx.me;
      out.push(`<div class="panel stack"><h2>Clue round ${v.round} of ${v.totalRounds}</h2>
        <p class="muted">Give a short clue about your word. Be specific enough to prove you're crew, but vague enough not to give it away.</p>
        ${mine
          ? `<form data-form="clue" class="row"><input id="clue-input" type="text" maxlength="40" placeholder="Your clue (one word or a short phrase)" autocomplete="off" required style="flex:1"><button class="btn primary">Submit clue</button></form>`
          : `<p>⏳ Waiting for <b>${esc(ctx.name(v.current))}</b> to give a clue…</p>`}
        ${rounds.join('') || '<p class="muted small">No clues yet.</p>'}</div>`);
    } else {
      if (v.phase === 'vote') {
        out.push(`<div class="panel stack"><h2>🗳️ Who is the imposter?</h2>
          <p class="muted">Vote for the player whose clues didn't fit. A tie means the imposter escapes.</p>
          ${playerChoices(ctx, v.order, 'vote', v.myVote, [ctx.me])}
          <p class="small muted">${v.votedCount}/${v.order.length} voted</p></div>`);
      }
      out.push(`<div class="panel"><h3>All clues</h3>${rounds.join('') || '<p class="muted">No clues were given.</p>'}</div>`);
    }
    return out.join('');
  }

  // ---------------- Secret Location ----------------
  function location(v, ctx) {
    const out = [];
    if (v.over) {
      const spyWon = v.result.winner === 'spy';
      const won = spyWon === (v.spy === ctx.me);
      out.push(`<div class="banner ${won ? 'good' : 'bad'}">${spyWon ? '🕶️ The spy wins!' : '🏆 The group wins!'} ${esc(v.result.reason)}</div>`);
      out.push(`<div class="panel"><p>The spy was <b>${esc(ctx.name(v.spy))}</b>. The location was <b>${esc(v.location)}</b>.</p>
        ${Object.entries(v.roles).map(([id, r]) => `<div class="small">${esc(ctx.name(id))}: ${esc(r)}</div>`).join('')}</div>`);
      return out.join('');
    }
    out.push(v.isSpy
      ? `<div class="card-secret spy"><div class="muted small">You are</div><div class="big">🕶️ The Spy</div><div class="small">You don't know the location. Listen carefully, blend in, and guess the location before you're found out.</div></div>`
      : `<div class="card-secret"><div class="muted small">Location</div><div class="big">📍 ${esc(v.location)}</div><div class="small">Your role: <b>${esc(v.role)}</b>. One player is the spy and doesn't know where you are.</div></div>`);

    if (v.phase === 'question') {
      out.push(`<div class="panel stack"><div class="row"><h2 style="margin:0">Questioning</h2><div class="spacer"></div><span class="timer" data-countdown="${v.endsAt}">--:--</span></div>
        <p class="muted">Take turns asking each other questions about the location, in the chat or out loud. <b>${esc(ctx.name(v.firstAsker))}</b> asks first, then whoever answers asks next. Don't be so obvious that the spy works it out!</p>
        <div class="row">${actBtn('🚨 Call a vote now', { type: 'callVote' }, { confirm: 'Stop questioning and vote on who the spy is?' })}<span class="muted small">When the timer ends, a vote starts automatically.</span></div></div>`);
    } else if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><h2>🗳️ Who is the spy?</h2>${v.calledBy ? `<p class="muted small">${esc(ctx.name(v.calledBy))} called a vote.</p>` : '<p class="muted small">Time is up!</p>'}
        ${playerChoices(ctx, v.players, 'vote', v.myVote, [ctx.me])}
        <p class="small muted">${v.votedCount} voted. If the group picks the spy, the spy gets one final guess at the location.</p></div>`);
    } else if (v.phase === 'spyGuess') {
      out.push(`<div class="banner neutral">🎯 ${esc(ctx.name(v.accused))} was accused, and they <b>are</b> the spy! ${v.isSpy ? 'Make your one guess below.' : 'They get one guess at the location…'}</div>`);
    }

    const canGuess = v.isSpy && (v.phase === 'question' || v.phase === 'spyGuess');
    out.push(`<div class="panel"><h3>${canGuess ? 'Guess the location (one try only)' : 'Possible locations'}</h3>
      <p class="small muted">${canGuess ? 'A correct guess wins it for you; a wrong guess loses it.' : 'Click to cross locations off while you think.'}</p>
      <div class="loc-grid">${v.locations.map((l) => canGuess
        ? actBtn(esc(l), { type: 'guess', location: l }, { confirm: `Final answer: is the location "${l}"?` })
        : `<button class="btn ${ctx.crossed.has(l) ? 'crossed' : ''}" data-cmd="cross" data-value="${esc(l)}">${esc(l)}</button>`).join('')}</div></div>`);
    return out.join('');
  }

  // ---------------- Most Likely To ----------------
  function mostlikely(v, ctx) {
    const ids = Object.keys(v.scores);
    const out = [];
    if (v.over) {
      const w = winnerOf(v.scores);
      out.push(`<div class="banner good">🏆 ${w.map((id) => esc(ctx.name(id))).join(' & ')} read the room best!</div>`);
      out.push(`<div class="panel"><h3>Final scores</h3>${scoreTable(ctx, v.scores)}</div>`);
      return out.join('');
    }
    out.push(`<div class="card-secret"><div class="muted small">Round ${v.round} of ${v.totalRounds}</div><div class="big" style="font-size:24px">Who is most likely to ${esc(v.prompt)}?</div></div>`);
    if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><p class="muted">Vote for a player. You get a point if you vote with the majority.</p>
        ${playerChoices(ctx, ids, 'vote', v.myVote)}<p class="small muted">${v.votedCount}/${ids.length} voted</p></div>`);
    } else if (v.phase === 'reveal') {
      const r = v.reveal;
      const max = Math.max(1, ...Object.values(r.counts));
      out.push(`<div class="panel stack"><h2>Results</h2>
        ${Object.entries(r.counts).sort((a, b) => b[1] - a[1]).map(([id, c]) => `<div><div class="row"><b>${esc(ctx.name(id))}</b>${r.top.includes(id) ? ' 👑' : ''}<span class="spacer"></span>${c} vote${c === 1 ? '' : 's'}</div><div class="bar" style="width:${(c / max) * 100}%"></div></div>`).join('')}
        <details><summary class="muted small">Who voted for whom</summary>${Object.entries(r.votes).map(([a, t]) => `<div class="small">${esc(ctx.name(a))} → ${esc(ctx.name(t))}</div>`).join('')}</details>
        ${ctx.isHost ? actBtn(v.round >= v.totalRounds ? 'See final scores' : 'Next question →', { type: 'next' }, { cls: 'primary' }) : '<p class="muted small">Waiting for the host to continue…</p>'}</div>`);
    }
    out.push(`<div class="panel"><h3>Scores</h3>${scoreTable(ctx, v.scores, v.reveal ? v.reveal.gained : [])}</div>`);
    return out.join('');
  }

  // ---------------- Two Truths & a Lie ----------------
  function twotruths(v, ctx) {
    const out = [];
    if (v.over) {
      const w = winnerOf(v.scores);
      out.push(`<div class="banner good">🏆 ${w.map((id) => esc(ctx.name(id))).join(' & ')} win${w.length > 1 ? '' : 's'}!</div>`);
      out.push(`<div class="panel"><h3>Final scores</h3>${scoreTable(ctx, v.scores)}</div>`);
      return out.join('');
    }
    if (v.phase === 'write') {
      if (!v.mySubmitted) {
        out.push(`<form class="panel stack" data-form="truths"><h2>✍️ Write two truths and one lie about yourself</h2>
          <p class="muted">Mark which one is the lie. They'll be shown in a random order. The best lies are believable!</p>
          ${[0, 1, 2].map((i) => `<div class="row"><label class="row small" title="This one is the lie"><input type="radio" name="lie" value="${i}" id="lie-${i}" ${i === 2 ? 'checked' : ''}> Lie</label><input id="stmt-${i}" type="text" maxlength="140" placeholder="Statement ${i + 1}" required style="flex:1"></div>`).join('')}
          <button class="btn primary">Submit</button></form>`);
      } else {
        out.push('<div class="banner neutral">✅ Submitted! Waiting for everyone else…</div>');
      }
      const ids = Object.keys(v.scores);
      out.push(`<div class="panel"><h3>Ready</h3><div class="choices">${ids.map((id) => `<span class="badge ${v.submitted.includes(id) ? 'live' : ''}">${v.submitted.includes(id) ? '✓' : '…'} ${esc(ctx.name(id))}</span>`).join('')}</div></div>`);
      return out.join('');
    }
    const mine = v.author === ctx.me;
    out.push(`<div class="card-secret"><div class="muted small">Player ${v.progress.current} of ${v.progress.total}</div><div class="big" style="font-size:24px">${mine ? 'Your statements' : `${esc(ctx.name(v.author))}'s statements`}</div>
      <div class="small muted">${mine ? 'Watch everyone try to spot your lie.' : 'Which one is the lie?'}</div></div>`);
    const r = v.reveal;
    const stmts = v.statements.map((s, i) => {
      if (r) {
        const who = Object.entries(r.guesses).filter(([, g]) => g === i).map(([id]) => esc(ctx.name(id)));
        return `<div class="btn statement ${i === r.lie ? 'lie' : 'truth'}">${i === r.lie ? '🤥 LIE' : '✅ Truth'}: ${esc(s)}${who.length ? `<div class="small muted">Picked by: ${who.join(', ')}</div>` : ''}</div>`;
      }
      if (mine) return `<div class="btn statement">${esc(s)}</div>`;
      return actBtn(esc(s), { type: 'guess', index: i }, { cls: 'statement', selected: v.myGuess === i });
    }).join('');
    out.push(`<div class="panel">${stmts}
      ${r ? `<p>${r.correct.length ? `Spotted the lie: <b>${r.correct.map((id) => esc(ctx.name(id))).join(', ')}</b>.` : 'Nobody spotted the lie!'} ${esc(ctx.name(r.author))} fooled ${r.fooled} player${r.fooled === 1 ? '' : 's'}.</p>
        ${ctx.isHost ? actBtn(v.progress.current >= v.progress.total ? 'See final scores' : 'Next player →', { type: 'next' }, { cls: 'primary' }) : '<p class="muted small">Waiting for the host to continue…</p>'}`
        : `<p class="small muted">${v.guessedCount} guessed</p>`}</div>`);
    out.push(`<div class="panel"><h3>Scores</h3><p class="small muted">+1 for spotting a lie. +1 for each player your lie fools.</p>${scoreTable(ctx, v.scores)}</div>`);
    return out.join('');
  }

  window.GameUI = { esc, renderers: { mafia, imposter, location, mostlikely, twotruths } };
})();
