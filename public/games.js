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

  // Countdown header with an early "start the vote" button.
  function discussPanel(title, endsAt, body, confirmText, canCall = true) {
    return `<div class="panel stack"><div class="row"><h2 style="margin:0">${title}</h2><div class="spacer"></div><span class="timer" data-countdown="${endsAt}">--:--</span></div>
      ${body}
      <div class="row">${canCall ? actBtn('🗳️ Start the vote now', { type: 'callVote' }, { confirm: confirmText }) : ''}<span class="muted small">Voting opens automatically when the timer ends.</span></div></div>`;
  }

  function winnerOf(scores) {
    const max = Math.max(...Object.values(scores));
    return Object.keys(scores).filter((id) => scores[id] === max);
  }

  // ---------------- Mafia ----------------
  const NIGHT_PROMPT = {
    mafia: { verb: 'kill', title: 'Choose your victim', help: 'If the Mafia disagree, one of your most-picked targets is chosen at random.' },
    doctor: { verb: 'save', title: 'Choose someone to protect', help: 'If the Mafia pick them, they survive. You may protect yourself.' },
    detective: { verb: 'investigate', title: 'Choose someone to investigate', help: "You'll learn whether they're Mafia when morning comes." },
    villager: { verb: 'suspect', title: 'Who do you suspect?', help: 'Anonymous suspicions are whispered by the narrator in the morning.' },
  };

  function narratorCard(n, ctx) {
    if (!n) return '';
    return `<div class="narrator ${ctx.narrationFresh ? 'fresh' : ''}">
      <div class="row narrator-head"><span>📜 Narrator</span><div class="spacer"></div>
        <span class="badge">${ctx.isHost ? '🎙️ You are the host: read this aloud' : 'The host reads this aloud'}</span></div>
      <div class="narrator-title">${esc(n.title)}</div>
      ${n.lines.map((l, i) => `<p style="animation-delay:${0.25 + i * 0.45}s">${esc(l)}</p>`).join('')}
    </div>`;
  }

  function roleCard(v, ctx) {
    const you = v.you;
    if (!ctx.roleRevealed) {
      return `<button class="role-card hidden-face" data-cmd="reveal-role">
        <div class="role-back">🂠</div>
        <div class="big">Tap to see your secret role</div>
        <div class="small muted">Everyone taps here. Shield your screen first!</div>
      </button>`;
    }
    const mates = v.team ? v.team.filter((id) => id !== ctx.me) : null;
    return `<div class="role-card revealed ${you.team === 'mafia' ? 'is-mafia' : ''}">
      <div class="row"><span class="muted small">Your secret role</span><div class="spacer"></div><button class="btn small" data-cmd="reveal-role">🙈 Hide</button></div>
      <div class="role-icon">${you.icon}</div>
      <div class="big">${esc(you.label)}</div>
      <div class="small">${esc(you.blurb)}</div>
      ${mates ? `<div class="small" style="margin-top:8px">Your fellow Mafia: <b>${mates.map((id) => esc(ctx.name(id))).join(', ') || 'none, you work alone'}</b></div>` : ''}
      ${!you.alive && !v.over ? '<div class="badge busy" style="margin-top:10px">💀 You have been eliminated. Watch, but stay silent.</div>' : ''}
    </div>`;
  }

  function mafia(v, ctx) {
    const you = v.you;
    const out = [];
    if (v.over) {
      const won = (v.winner === 'mafia') === (you.team === 'mafia');
      out.push(`<div class="banner ${won ? 'good' : 'bad'}">${v.winner === 'town' ? '🏘️ The Town wins!' : '🔪 The Mafia win!'} ${won ? 'You won.' : 'You lost.'}</div>`);
    }
    out.push(narratorCard(v.narration, ctx));
    out.push(roleCard(v, ctx));

    if (!v.over) {
      if (v.phase === 'night') {
        const prog = v.nightProgress ? `<p class="small muted">${v.nightProgress.done}/${v.nightProgress.total} players have made their move.</p>` : '';
        if (!you.alive) {
          out.push(`<div class="panel"><h2>🌙 Night ${v.round}</h2><p class="muted">The living are making their moves…</p>${prog}</div>`);
        } else if (!ctx.roleRevealed) {
          out.push(`<div class="panel"><h2>🌙 Your secret move</h2><p class="muted">Reveal your role above to make your move.</p>${prog}</div>`);
        } else {
          const p = NIGHT_PROMPT[you.role];
          const exclude = you.role === 'mafia' ? v.team : you.role === 'doctor' ? [] : [ctx.me];
          const votes = you.role === 'mafia' ? Object.entries(v.mafiaVotes || {}).map(([m, t]) => `${esc(ctx.name(m))} → <b>${esc(ctx.name(t))}</b>`).join('<br>') : '';
          out.push(`<div class="panel stack"><h2>🌙 Your secret move: ${esc(p.title)}</h2>
            <p class="muted small">${esc(p.help)}</p>
            ${playerChoices(ctx, v.alive, p.verb, v.myChoice, exclude)}
            ${v.myChoice ? `<p class="small">✓ Locked in: <b>${esc(ctx.name(v.myChoice))}</b>. You can change it until morning.</p>` : ''}
            ${votes ? `<p class="small muted">Mafia picks:<br>${votes}</p>` : ''}
            ${prog}</div>`);
        }
      } else if (v.dayStage === 'discuss') {
        out.push(discussPanel(`☀️ Day ${v.round}: discussion`, v.endsAt,
          you.alive
            ? '<p class="muted">Talk it out in person: who is acting suspicious? When the timer runs out, everyone alive votes here.</p>'
            : '<p class="muted">You are out, so listen in but stay silent.</p>',
          'End the discussion and start voting now?', you.alive));
      } else {
        const voted = Object.keys(v.dayVotes || {}).length;
        const tallyHtml = Object.entries(v.dayVotes || {}).map(([a, t]) => `${esc(ctx.name(a))} → ${t === 'skip' ? '<i>skip</i>' : `<b>${esc(ctx.name(t))}</b>`}`).join('<br>');
        out.push(`<div class="panel stack"><h2>🗳️ Day ${v.round}: the vote</h2>
          ${you.alive
            ? `<p>Who should leave town? Most votes is eliminated; a tie means nobody is.</p>
               ${playerChoices(ctx, v.alive, 'vote', v.myChoice, [ctx.me])}
               <div>${actBtn('Skip vote', { type: 'vote', target: 'skip' }, { selected: v.myChoice === 'skip', cls: 'small' })}</div>`
            : '<p class="muted">The living are voting…</p>'}
          <p class="small muted">${voted}/${v.alive.length} voted${tallyHtml ? `<br>${tallyHtml}` : ''}</p></div>`);
      }
    }

    if (v.findings && v.findings.length) {
      out.push(`<div class="panel"><h3>🔎 Your investigations</h3>${v.findings.map((f) => `<div>Night ${f.round}: ${esc(ctx.name(f.target))} is <b style="color:${f.isMafia ? 'var(--bad)' : 'var(--good)'}">${f.isMafia ? 'Mafia' : 'not Mafia'}</b></div>`).join('')}</div>`);
    }

    out.push(`<div class="panel"><h3>The townsfolk</h3><div class="choices">${v.alive.concat(v.dead).map((id) => {
      const dead = v.dead.includes(id);
      const role = v.roles[id] ? ` · ${esc(v.roles[id])}` : '';
      return `<span class="badge ${dead ? 'dead' : 'live'}">${dead ? '💀' : '🙂'} ${esc(ctx.name(id))}${role}</span>`;
    }).join('')}</div></div>`);

    out.push(`<details class="panel"><summary><b>Story so far</b></summary><div class="log" style="margin-top:8px">${v.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div></details>`);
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
        <h3 style="margin-top:14px">Votes</h3>${Object.entries(v.votes).map(([a, t]) => `<div class="small">${esc(ctx.name(a))} → <b>${esc(ctx.name(t))}</b></div>`).join('') || '<p class="muted">No votes.</p>'}</div>`);
      return out.join('');
    }
    out.push(`<div class="card-secret"><div class="muted small">Category: ${esc(v.category)}</div><div class="big">${esc(v.word)}</div>
      <div class="small muted">Everyone has this word… except one player, who has a slightly different word. It could be you.</div></div>`);

    const order = `<div class="small"><span class="muted">Asking order:</span> ${v.order.map((id, i) => `${i === 0 ? '<b>' : ''}${esc(ctx.name(id))}${i === 0 ? '</b>' : ''}`).join(' → ')}</div>`;
    if (v.phase === 'discuss') {
      out.push(discussPanel('🗣️ Discuss', v.endsAt,
        `<p class="muted">Take turns asking each other questions about the word, out loud. Answer well enough to prove you're crew, but vaguely enough that the imposter can't guess it. <b>${esc(ctx.name(v.order[0]))}</b> asks first.</p>${order}`,
        'End the discussion and start voting now?'));
    } else if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><h2>🗳️ Who is the imposter?</h2>
        ${v.calledBy ? `<p class="muted small">${esc(ctx.name(v.calledBy))} started the vote.</p>` : '<p class="muted small">Time is up!</p>'}
        ${playerChoices(ctx, v.order, 'vote', v.myVote, [ctx.me])}
        <p class="small muted">${v.votedCount}/${v.order.length} voted. A tie means the imposter escapes.</p></div>`);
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
      out.push(discussPanel('🗣️ Questioning', v.endsAt,
        `<p class="muted">Take turns asking each other questions about the location, out loud. <b>${esc(ctx.name(v.firstAsker))}</b> asks first, then whoever answers asks next. Don't be so obvious that the spy works it out!</p>`,
        'Stop questioning and vote on who the spy is?'));
    } else if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><h2>🗳️ Who is the spy?</h2>${v.calledBy ? `<p class="muted small">${esc(ctx.name(v.calledBy))} called a vote.</p>` : '<p class="muted small">Time is up!</p>'}
        ${playerChoices(ctx, v.players, 'vote', v.myVote, [ctx.me])}
        <p class="small muted">${v.votedCount} voted. If the group picks the spy, the spy gets one final guess at the location.</p></div>`);
    } else if (v.phase === 'spyGuess') {
      out.push(`<div class="banner neutral">🎯 ${esc(ctx.name(v.accused))} was accused, and they <b>are</b> the spy! ${v.isSpy ? 'Make your one guess below.' : 'They get one guess at the location…'}</div>`);
    }

    const crossBtn = (l) => `<button class="btn ${ctx.crossed.has(l) ? 'crossed' : ''}" data-cmd="cross" data-value="${esc(l)}">${esc(l)}</button>`;
    if (v.isSpy) {
      const canGuess = v.phase === 'question' || v.phase === 'spyGuess';
      const guessing = canGuess && (ctx.guessMode || v.phase === 'spyGuess');
      out.push(`<div class="panel"><div class="row"><h3 style="margin:0">${guessing ? '🎯 Make your guess (one try only)' : 'Possible locations'}</h3><div class="spacer"></div>
          ${canGuess && v.phase !== 'spyGuess' ? `<button class="btn small ${guessing ? '' : 'primary'}" data-cmd="guess-mode">${guessing ? '← Back to notes' : "🎯 I'm ready to guess"}</button>` : ''}</div>
        <p class="small muted">${guessing
          ? 'Tap the location you think it is. A correct guess wins the game for you; a wrong guess loses it.'
          : 'Tap to cross off places the answers rule out. This only changes your screen.'}</p>
        <div class="loc-grid">${v.locations.map((l) => guessing
          ? actBtn(esc(l), { type: 'guess', location: l }, { confirm: `Final answer: is the location "${l}"?`, cls: ctx.crossed.has(l) ? 'crossed' : '' })
          : crossBtn(l)).join('')}</div></div>`);
    } else {
      out.push(`<div class="panel"><h3>The spy's list</h3>
        <p class="small muted">The spy is guessing from these locations. Ask and answer so your group can tell you know the place, but without narrowing it down to <b>${esc(v.location)}</b> for the spy.</p>
        <div class="loc-grid">${v.locations.map((l) => `<div class="btn ${l === v.location ? 'selected' : ''}" style="cursor:default">${l === v.location ? '📍 ' : ''}${esc(l)}</div>`).join('')}</div></div>`);
    }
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

  // ---------------- shared bits for the newer games ----------------
  // Drawing palette and brush sizes (in the 1000x750 drawing space). Shared with app.js.
  const PALETTE = ['#1b1b1f', '#ffffff', '#e63946', '#f4a261', '#ffd60a', '#2a9d8f', '#4cc9f0', '#3a0ca3', '#8338ec', '#8d5524'];
  const BRUSHES = [5, 12, 28];
  const drawings = {}; // canvas id -> strokes; app.js paints these after each render
  let drawSeq = 0;
  function drawingHtml(strokes, cls = '') {
    const id = 'd' + (drawSeq++);
    drawings[id] = strokes || [];
    return `<canvas class="drawing ${cls}" width="800" height="600" data-drawing="${id}"></canvas>`;
  }
  const timerChip = (endsAt) => (endsAt ? `<span class="timer" data-countdown="${endsAt}">--:--</span>` : '');
  const nameList = (ctx, ids) => ids.map((id) => esc(ctx.name(id))).join(', ');
  function finalScores(ctx, scores, emoji) {
    const w = winnerOf(scores);
    return `<div class="banner good">${emoji} ${w.map((id) => esc(ctx.name(id))).join(' & ')} win${w.length > 1 ? '' : 's'}!</div>
      <div class="panel"><h3>Final scores</h3>${scoreTable(ctx, scores)}</div>`;
  }

  // ---------------- Scribble Chain ----------------
  function scribbleEntry(ctx, e, isNew) {
    const who = `${ctx.avatar(e.pid, 22)} <b>${esc(ctx.name(e.pid))}</b>`;
    const body = e.kind === 'drawing'
      ? `<div class="muted small">${who} drew:</div>${e.missing ? '<div class="muted">(nothing, they ran out of time)</div>' : drawingHtml(e.strokes)}`
      : `<div class="muted small">${who} ${e.step === 0 ? 'started with' : 'guessed'}:</div><div class="sc-phrase">“${esc(e.text)}”</div>`;
    return `<div class="sc-entry ${isNew ? 'pop' : ''}">${body}
      <div class="row" style="margin-top:6px">${actBtn(`😂 ${e.laughs || ''}`, { type: 'react', chain: e.chain, step: e.step }, { cls: 'small', selected: e.laughed })}</div></div>`;
  }

  function scribble(v, ctx) {
    const out = [];
    if (v.phase === 'play') {
      const labels = { write: '✍️ Write a phrase', draw: '🎨 Draw it', describe: '🤔 What is this?' };
      out.push(`<div class="panel"><div class="row"><h2 style="margin:0">${labels[v.kind]}</h2><div class="spacer"></div>${timerChip(v.endsAt)}</div>
        <div class="muted small">Step ${v.step + 1} of ${v.steps} · ${v.progress.done}/${v.progress.total} players done</div></div>`);
      if (v.submitted) {
        out.push(`<div class="banner neutral">✅ Sent! Waiting for ${v.progress.total - v.progress.done} more…</div>`);
        return out.join('');
      }
      const key = `sc-${v.step}`;
      if (v.kind === 'draw') {
        const phrase = v.prompt && !v.prompt.missing ? v.prompt.text : null;
        out.push(`<div class="panel stack">
          <div class="sc-task">Draw this: <b>${phrase ? `“${esc(phrase)}”` : '(the last player ran out of time, so draw anything!)'}</b></div>
          <canvas id="draw-canvas" class="draw-canvas" width="800" height="600" data-key="${key}" data-deadline="${v.endsAt}" data-auto-key="${key}"></canvas>
          <div class="draw-tools row">
            ${PALETTE.map((c, i) => `<button class="swatch ${ctx.drawTool.color === i ? 'selected' : ''}" style="background:${c}" data-cmd="draw-color" data-value="${i}" title="${i === 1 ? 'White / eraser' : 'Colour'}"></button>`).join('')}
            <span class="spacer"></span>
            ${BRUSHES.map((b, i) => `<button class="brush ${ctx.drawTool.size === i ? 'selected' : ''}" data-cmd="draw-size" data-value="${i}" title="Brush size"><span style="width:${6 + i * 6}px;height:${6 + i * 6}px"></span></button>`).join('')}
            <button class="btn small" data-cmd="draw-undo">↶ Undo</button>
            <button class="btn small" data-cmd="draw-clear">🗑 Clear</button>
          </div>
          <div class="row"><span class="muted small">No letters or words in your drawing! When time runs out, whatever you've drawn is sent.</span><div class="spacer"></div>
            <button class="btn primary" data-cmd="sc-send-drawing">Done ✓</button></div></div>`);
      } else {
        const write = v.kind === 'write';
        out.push(`<form class="panel stack" data-form="sc-text" data-deadline="${v.endsAt}" data-auto-key="${key}">
          ${write
            ? '<p class="muted">Write something fun for the next player to draw. Weird is good!</p>'
            : `<p class="muted">What do you think this drawing shows?</p>${v.prompt.missing ? '<div class="muted">(nothing was drawn, so take a wild guess!)</div>' : drawingHtml(v.prompt.strokes)}`}
          <div class="row"><input id="sc-text-${v.step}" type="text" maxlength="80" autocomplete="off" placeholder="${write ? 'e.g. a penguin wearing sunglasses' : 'Your guess'}" style="flex:1" required>
            <button class="btn primary">Send</button></div>
          ${write && v.suggestions ? `<div class="choices"><span class="muted small">Stuck? Tap one:</span>${v.suggestions.map((t) => `<button type="button" class="btn small" data-cmd="sc-suggest" data-target="sc-text-${v.step}" data-value="${esc(t)}">${esc(t)}</button>`).join('')}</div>` : ''}
        </form>`);
      }
      return out.join('');
    }
    if (v.phase === 'reveal') {
      const r = v.reveal;
      const lastInChain = r.upTo >= r.length - 1;
      const lastChain = r.chain >= v.totalChains - 1;
      out.push(`<div class="panel"><div class="muted small">Chain ${r.chain + 1} of ${v.totalChains}</div>
        <h2 style="margin:4px 0 0">${esc(ctx.name(r.owner))}'s chain</h2></div>`);
      out.push(r.entries.map((e, i) => scribbleEntry(ctx, e, i === r.upTo)).join(''));
      out.push(`<div class="panel row">${ctx.isHost
        ? actBtn(!lastInChain ? 'Reveal next ▶' : lastChain ? 'Finish 🏁' : 'Next chain ▶', { type: 'next' }, { cls: 'primary' })
        : '<span class="muted">The host reveals the next step. Tap 😂 on your favourites!</span>'}
        <div class="spacer"></div><span class="muted small">${r.upTo + 1}/${r.length}</span></div>`);
      return out.join('');
    }
    // over
    if (v.favorite) {
      out.push(`<div class="banner good">🏆 Crowd favourite: ${esc(ctx.name(v.favorite.pid))} with ${v.favorite.laughs} 😂</div>`);
      out.push(scribbleEntry(ctx, v.favorite, false));
    } else {
      out.push('<div class="banner good">🏁 That\'s every chain!</div>');
    }
    out.push(v.chains.map((ch, c) => `<details class="panel"><summary><b>${esc(ctx.name(ch.owner))}'s chain</b> <span class="muted small">(${ch.entries.length} steps)</span></summary>
      <div class="stack" style="margin-top:10px">${ch.entries.map((e) => scribbleEntry(ctx, e, false)).join('')}</div></details>`).join(''));
    return out.join('');
  }

  // ---------------- Fake Out ----------------
  function fakeout(v, ctx) {
    const out = [];
    if (v.over) return finalScores(ctx, v.scores, '📖');
    out.push(`<div class="card-secret"><div class="row"><span class="muted small">Round ${v.round} of ${v.totalRounds}</span><div class="spacer"></div>${timerChip(v.endsAt)}</div>
      <div class="muted small" style="margin-top:6px">What does this word really mean?</div><div class="big fo-word">${esc(v.word)}</div></div>`);
    if (v.phase === 'write') {
      out.push(`<form class="panel stack" data-form="fo-fake" data-deadline="${v.endsAt}" data-auto-key="fo-${v.round}" data-auto-type="fake">
        <h2 style="margin:0">✍️ Write a fake meaning</h2>
        <p class="muted small">Make it sound like a real dictionary definition so others pick yours. If you actually know the word, write a fake anyway!</p>
        <div class="row"><input id="fo-input-${v.round}" type="text" maxlength="120" autocomplete="off" placeholder="e.g. A small spoon used for eating soup" style="flex:1" required>
          <button class="btn primary">${v.myFake ? 'Update' : 'Submit'}</button></div>
        ${v.myFake ? `<p class="small">✓ Your fake: <i>${esc(v.myFake)}</i> <span class="muted">(you can change it until voting starts)</span></p>` : ''}
        <div class="choices">${v.players.map((id) => `<span class="badge ${v.submitted.includes(id) ? 'live' : ''}">${v.submitted.includes(id) ? '✓' : '…'} ${esc(ctx.name(id))}</span>`).join('')}</div>
      </form>`);
    } else if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><h2 style="margin:0">🗳️ Which meaning is real?</h2>
        <p class="muted small">+2 for finding the real one. You can't pick your own fake.</p>
        ${v.options.map((o, i) => o.mine
          ? `<div class="btn statement" style="opacity:.55;cursor:default">${esc(o.text)} <span class="muted small">(your fake)</span></div>`
          : actBtn(esc(o.text), { type: 'vote', index: i }, { cls: 'statement', selected: v.myVote === i })).join('')}
        <p class="small muted">${v.votedCount} voted</p></div>`);
    } else if (v.phase === 'reveal') {
      const r = v.reveal;
      out.push(`<div class="panel stack"><h2 style="margin:0">The truth about “${esc(v.word)}”</h2>
        ${r.options.slice().sort((a, b) => (b.real ? 1 : 0) - (a.real ? 1 : 0)).map((o) => `<div class="btn statement ${o.real ? 'truth fo-real' : 'lie'}" style="cursor:default">
          ${o.real ? '✅ <b>REAL:</b> ' : '🃏 '}${esc(o.text)}
          <div class="small muted">${o.real ? '' : `Fake by ${nameList(ctx, o.authors)} · `}${o.voters.length ? `${o.real ? 'Found by' : 'Fooled'}: ${nameList(ctx, o.voters)}` : (o.real ? 'Nobody found it!' : 'Fooled nobody')}</div></div>`).join('')}
        ${ctx.isHost ? actBtn(v.round >= v.totalRounds ? 'See final scores' : 'Next word →', { type: 'next' }, { cls: 'primary' }) : '<p class="muted small">Waiting for the host to continue…</p>'}</div>`);
    }
    out.push(`<div class="panel"><h3>Scores</h3>${scoreTable(ctx, v.scores, v.reveal ? Object.keys(v.reveal.gained) : [])}</div>`);
    return out.join('');
  }

  // ---------------- Mind Reader ----------------
  function meter(v, { showTarget, markers = [], slider = null }) {
    const [left, right] = v.spectrum;
    const bands = showTarget ? v.zones.slice().reverse().map(([w, pts]) =>
      `<div class="mr-band b${pts}" style="left:${Math.max(0, v.target - w)}%;width:${Math.min(100, v.target + w) - Math.max(0, v.target - w)}%"></div>`).join('')
      + `<div class="mr-target" style="left:${v.target}%"></div>` : '';
    return `<div class="mr-meter">
      <div class="mr-ends"><span>⬅ ${esc(left)}</span><span>${esc(right)} ➡</span></div>
      <div class="mr-track">${bands}${markers.map((m) => `<div class="mr-marker" style="left:${m.value}%" title="${esc(m.label)}"><span>${esc(m.label)}</span></div>`).join('')}</div>
      ${slider || ''}
    </div>`;
  }

  function mindreader(v, ctx) {
    const out = [];
    if (v.over) return finalScores(ctx, v.scores, '🔮');
    const psy = esc(ctx.name(v.psychic));
    out.push(`<div class="panel"><div class="row"><span class="muted small">Round ${v.round} of ${v.totalRounds}</span><div class="spacer"></div>${timerChip(v.endsAt)}</div>
      <h2 style="margin:6px 0 0">🔮 ${v.isPsychic ? 'You are the mind reader!' : `${psy} is the mind reader`}</h2></div>`);
    if (v.phase === 'clue') {
      if (v.isPsychic) {
        out.push(`<form class="panel stack" data-form="mr-clue" data-deadline="${v.endsAt}" data-auto-key="mrc-${v.round}" data-auto-type="clue">
          <p>The secret spot is marked below. Give a clue that belongs <b>right there</b> between the two ends.</p>
          ${meter(v, { showTarget: true })}
          <p class="muted small">Example: for “${esc(v.spectrum[0])} ↔ ${esc(v.spectrum[1])}”, name a thing or idea that sits at that point. One word or a short phrase works best.</p>
          <div class="row"><input id="mr-clue-${v.round}" type="text" maxlength="40" autocomplete="off" placeholder="Your clue" style="flex:1" required><button class="btn primary">Give clue</button></div>
        </form>`);
      } else {
        out.push(`<div class="panel stack">${meter(v, { showTarget: false })}<p class="muted">⏳ ${psy} can see a secret spot on this scale and is thinking of a clue…</p></div>`);
      }
    } else if (v.phase === 'guess') {
      out.push(`<div class="card-secret"><div class="muted small">${psy}'s clue</div><div class="big">“${esc(v.clue)}”</div></div>`);
      if (v.isPsychic) {
        out.push(`<div class="panel stack">${meter(v, { showTarget: true })}<p class="muted">Watch them squirm. ${v.guessedCount}/${v.guessersTotal} have locked in.</p></div>`);
      } else {
        const id = `mr-slider-${v.round}`;
        const slider = `<input type="range" class="mr-slider" id="${id}" data-mr-slider data-deadline="${v.endsAt}" data-auto-key="mr-${v.round}" min="0" max="100" value="${v.myGuess != null ? v.myGuess : 50}">`;
        out.push(`<div class="panel stack"><p>Where on the scale does <b>“${esc(v.clue)}”</b> belong? Drag the slider.</p>
          ${meter(v, { showTarget: false, slider })}
          <div class="row"><button class="btn primary" data-cmd="mr-lock">${v.myGuess != null ? '🔒 Lock in again' : '🔒 Lock in my guess'}</button>
            <span class="muted small">${v.myGuess != null ? `✓ Locked. You can move it and lock again.` : 'Closer = more points.'} ${v.guessedCount}/${v.guessersTotal} locked in.</span></div></div>`);
      }
    } else if (v.phase === 'reveal') {
      const r = v.reveal;
      if (r.skipped) {
        out.push(`<div class="banner neutral">🤐 ${psy} didn't give a clue in time. Nobody scores this round.</div>`);
      } else {
        const markers = Object.entries(r.guesses).map(([id, value]) => ({ value, label: ctx.name(id) }));
        out.push(`<div class="card-secret"><div class="muted small">${psy}'s clue</div><div class="big">“${esc(v.clue)}”</div></div>`);
        out.push(`<div class="panel stack"><h3 style="margin:0">The secret spot was ${r.target}</h3>${meter(v, { showTarget: true, markers })}
          ${Object.entries(r.points).sort((a, b) => b[1] - a[1]).map(([id, p]) => `<div class="small">${esc(ctx.name(id))}: guessed ${r.guesses[id]} → <b>+${p}</b>${p === 4 ? ' 🎯' : ''}</div>`).join('') || '<p class="muted">Nobody guessed.</p>'}
          <div class="small">🔮 ${psy} (mind reader): <b>+${r.psychicPoints}</b> (the average of everyone's points)</div></div>`);
      }
      out.push(`<div class="panel">${ctx.isHost ? actBtn(v.round >= v.totalRounds ? 'See final scores' : 'Next round →', { type: 'next' }, { cls: 'primary' }) : '<span class="muted small">Waiting for the host to continue…</span>'}</div>`);
    }
    out.push(`<div class="panel"><h3>Scores</h3><p class="small muted">🎯 within 4 = 4 pts · within 10 = 3 · within 17 = 2</p>${scoreTable(ctx, v.scores)}</div>`);
    return out.join('');
  }

  window.GameUI = {
    esc, PALETTE, BRUSHES, drawings,
    resetDrawings() { for (const k of Object.keys(drawings)) delete drawings[k]; },
    renderers: { mafia, imposter, location, mostlikely, twotruths, scribble, fakeout, mindreader },
  };
})();
