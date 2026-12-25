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
  const ROLE_LABEL = { crew: 'Crew', imposter: 'Imposter', blank: 'Blank' };
  const ROLE_BADGE = { crew: 'live', imposter: 'dead', blank: 'busy' };

  function imposterOut(ctx, v) {
    if (!v.eliminated.length) return '';
    return `<div class="panel"><h3>Out so far</h3><div class="choices">${v.eliminated.map((e) =>
      `<span class="badge ${ROLE_BADGE[e.role]}">💀 ${esc(ctx.name(e.pid))} · ${ROLE_LABEL[e.role]} <span class="muted">(round ${e.round})</span></span>`).join('')}</div></div>`;
  }

  function imposter(v, ctx) {
    const out = [];
    const names = (ids) => ids.map((id) => esc(ctx.name(id))).join(', ');
    if (v.over) {
      const myRole = v.roles[ctx.me];
      const banners = {
        crew: '🎯 The crew caught every infiltrator!',
        imposters: `🎭 The ${v.infiltrators > 1 ? 'infiltrators win' : 'imposter wins'}! The crew got outnumbered.`,
        blank: `🃏 The blank player guessed the word “${esc(v.blankGuess && v.blankGuess.text)}” and steals the win!`,
      };
      const won = v.isGM ? null : v.winner === 'crew' ? myRole === 'crew' : v.winner === 'blank' ? myRole === 'blank' : myRole !== 'crew';
      out.push(`<div class="banner ${won === false ? 'bad' : 'good'}">${banners[v.winner]} ${won === null ? '' : won ? 'You won.' : 'You lost.'}</div>`);
      out.push(`<div class="panel"><div class="row"><div><div class="muted small">Crew word</div><div style="font-size:22px;font-weight:800">${esc(v.crewWord)}</div></div><div class="spacer"></div><div><div class="muted small">Imposter word</div><div style="font-size:22px;font-weight:800">${esc(v.imposterWord)}</div></div></div>
        <h3 style="margin-top:14px">Who was who</h3><div class="choices">${Object.entries(v.roles).map(([id, r]) => `<span class="badge ${ROLE_BADGE[r]}">${esc(ctx.name(id))} · ${ROLE_LABEL[r]}</span>`).join('')}</div></div>`);
      out.push(imposterOut(ctx, v));
      return out.join('');
    }

    // Secret card
    if (v.isGM) {
      const imps = Object.keys(v.roles).filter((id) => v.roles[id] === 'imposter');
      const blank = Object.keys(v.roles).filter((id) => v.roles[id] === 'blank');
      out.push(`<div class="card-secret"><div class="muted small">🎬 You are the game master. Keep a straight face!</div>
        <div class="row" style="justify-content:center;gap:28px;margin-top:6px"><div><div class="muted small">Crew word</div><div class="big">${esc(v.crewWord)}</div></div>
        <div><div class="muted small">Imposter word</div><div class="big">${esc(v.imposterWord)}</div></div></div>
        <div class="small">Imposter${imps.length > 1 ? 's' : ''}: <b>${names(imps)}</b>${blank.length ? ` · Blank: <b>${names(blank)}</b>` : ''}</div></div>`);
    } else if (v.isBlank) {
      out.push(`<div class="card-secret spy"><div class="muted small">Category: ${esc(v.category)}</div><div class="big">🃏 You're the Blank</div>
        <div class="small">You have <b>no word</b>. Listen closely, bluff your way through, and if you get voted out you get one guess at the crew's word to win.</div></div>`);
    } else if (v.inGame) {
      out.push(`<div class="card-secret"><div class="muted small">Category: ${esc(v.category)}</div><div class="big">${esc(v.word)}</div>
        <div class="small muted">Everyone has this word except ${v.imposterCount > 1 ? 'the 2 imposters, who have' : 'the imposter, who has'} a slightly different one. It could be you.${v.hasBlank ? ' One more player has no word at all.' : ''}</div></div>`);
    }
    if (v.inGame && !v.amAlive) out.push('<div class="banner neutral">💀 You were voted out. Watch the rest quietly!</div>');

    const order = `<div class="small"><span class="muted">Asking order:</span> ${v.order.map((id, i) => `${i === 0 ? '<b>' : ''}${esc(ctx.name(id))}${i === 0 ? '</b>' : ''}`).join(' → ')}</div>`;
    if (v.phase === 'discuss') {
      out.push(discussPanel(`🗣️ Round ${v.round}: discuss`, v.endsAt,
        `<p class="muted">Take turns asking each other questions about the word, out loud. Answer well enough to prove you're crew, but vaguely enough that the imposter can't guess it. <b>${esc(ctx.name(v.order[0]))}</b> asks first.</p>${order}`,
        'End the discussion and start voting now?', v.isGM || v.amAlive));
    } else if (v.phase === 'vote') {
      out.push(`<div class="panel stack"><h2>🗳️ Round ${v.round}: who is an imposter?</h2>
        ${v.calledBy ? `<p class="muted small">${esc(ctx.name(v.calledBy))} started the vote.</p>` : '<p class="muted small">Time is up!</p>'}
        ${v.amAlive ? playerChoices(ctx, v.alive, 'vote', v.myVote, [ctx.me]) : '<p class="muted">The players still in are voting…</p>'}
        <p class="small muted">${v.votedCount}/${v.alive.length} voted. Most votes is out; a tie means nobody is.</p></div>`);
    } else if (v.phase === 'blankGuess') {
      const blankId = v.lastOut.pid;
      out.push(`<div class="banner neutral">🃏 ${esc(ctx.name(blankId))} was voted out, and they're the <b>Blank</b>! They get one guess at the crew's word…</div>`);
      if (blankId === ctx.me) {
        out.push(`<form class="panel stack" data-form="imp-blank" data-deadline="${v.endsAt}" data-auto-key="ib-${v.round}" data-auto-type="blankGuess">
          <div class="row"><h2 style="margin:0">What's the crew's word?</h2><div class="spacer"></div><span class="timer" data-countdown="${v.endsAt}">--:--</span></div>
          <div class="row"><input id="imp-blank-${v.round}" type="text" maxlength="30" autocomplete="off" placeholder="Your one guess" style="flex:1" required><button class="btn primary">Guess</button></div></form>`);
      }
    } else if (v.phase === 'result') {
      const lo = v.lastOut;
      const bg = v.blankGuess && lo.role === 'blank' ? (v.blankGuess.text ? ` They guessed “${esc(v.blankGuess.text)}”, which was wrong!` : ' They ran out of time to guess.') : '';
      out.push(`<div class="banner ${lo.pid && lo.role !== 'crew' ? 'good' : 'neutral'}">${lo.pid
        ? `${esc(ctx.name(lo.pid))} was voted out. They were <b>${ROLE_LABEL[lo.role]}</b>.${lo.role === 'crew' ? ' 😬 An innocent!' : ' 🎯'}${bg}`
        : '🤝 The vote was tied, so nobody was voted out.'}</div>`);
      const left = v.alive.length;
      out.push(`<div class="panel row"><span>The hunt continues with ${left} players. ${v.eliminated.filter((e) => e.role !== 'crew').length < v.infiltrators ? 'At least one infiltrator is still among you…' : ''}</span><div class="spacer"></div>
        ${ctx.isHost ? actBtn('Next round →', { type: 'next' }, { cls: 'primary' }) : '<span class="muted small">Waiting for the host…</span>'}</div>`);
    }
    out.push(imposterOut(ctx, v));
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
  const timerChip = (endsAt) => (endsAt ? `<span class="timer" data-countdown="${endsAt}">--:--</span>` : '');
  const nameList = (ctx, ids) => ids.map((id) => esc(ctx.name(id))).join(', ');
  function finalScores(ctx, scores, emoji) {
    const w = winnerOf(scores);
    return `<div class="banner good">${emoji} ${w.map((id) => esc(ctx.name(id))).join(' & ')} win${w.length > 1 ? '' : 's'}!</div>
      <div class="panel"><h3>Final scores</h3>${scoreTable(ctx, scores)}</div>`;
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

  // ---------------- shared: one-vote imposter endings ----------------
  function voteBlock(ctx, v, ids, question) {
    return `<div class="panel stack"><h2>🗳️ ${question}</h2>
      ${v.calledBy ? `<p class="muted small">${esc(ctx.name(v.calledBy))} started the vote.</p>` : '<p class="muted small">Time is up!</p>'}
      ${playerChoices(ctx, ids, 'vote', v.myVote, [ctx.me])}
      <p class="small muted">${v.votedCount}/${ids.length} voted. A tie means the imposter escapes.</p></div>`;
  }
  function caughtBanner(ctx, v) {
    const me = v.imposter === ctx.me;
    const won = v.result.caught !== me;
    return `<div class="banner ${won ? 'good' : 'bad'}">${v.result.caught ? `🎯 Caught! The imposter was ${esc(ctx.name(v.imposter))}.` : `🎭 ${esc(ctx.name(v.imposter))} was the imposter and got away!`} ${me ? '(That was you!)' : ''}</div>`;
  }
  function votesList(ctx, votes) {
    return Object.entries(votes).map(([a, t]) => `<div class="small">${esc(ctx.name(a))} → <b>${esc(ctx.name(t))}</b></div>`).join('') || '<p class="muted small">No votes.</p>';
  }

  // ---------------- Question Swap ----------------
  function questionswap(v, ctx) {
    const out = [];
    const answers = () => `<div class="panel"><h3>Everyone's answers</h3><div class="qs-answers">${v.players.map((id) => `
      <div class="qs-answer ${v.over && id === v.imposter ? 'is-imp' : ''}">${ctx.avatar(id, 26)} <div><div class="muted small">${esc(ctx.name(id))}</div><div class="qs-text">${esc(v.answers[id])}</div></div></div>`).join('')}</div></div>`;
    if (v.phase === 'answer') {
      out.push(`<div class="card-secret"><div class="row"><span class="muted small">Your secret question</span><div class="spacer"></div><span class="timer" data-countdown="${v.endsAt}">--:--</span></div>
        <div class="big" style="font-size:26px">${esc(v.question)}</div>
        <div class="small muted">Everyone has this question… except one player, whose question is slightly different. It could be you.</div></div>`);
      out.push(`<form class="panel stack" data-form="qs-answer" data-deadline="${v.endsAt}" data-auto-key="qs-answer">
        <p class="muted small">Answer honestly. All answers are revealed at the same time.</p>
        <div class="row"><input id="qs-answer" type="text" maxlength="60" autocomplete="off" placeholder="Your answer" style="flex:1" required>
          <button class="btn primary">${v.myAnswer ? 'Update' : 'Lock in'}</button></div>
        ${v.myAnswer ? `<p class="small">✓ Locked in: <b>${esc(v.myAnswer)}</b> <span class="muted">(you can change it until everyone's in)</span></p>` : ''}
        <div class="choices">${v.players.map((id) => `<span class="badge ${v.answeredIds.includes(id) ? 'live' : ''}">${v.answeredIds.includes(id) ? '✓' : '…'} ${esc(ctx.name(id))}</span>`).join('')}</div></form>`);
      return out.join('');
    }
    if (v.over) {
      out.push(caughtBanner(ctx, v));
      out.push(`<div class="panel"><div class="muted small">Everyone else answered</div><div style="font-size:20px;font-weight:700">${esc(v.realQuestion)}</div>
        <div class="muted small" style="margin-top:10px">${esc(ctx.name(v.imposter))} actually answered</div><div style="font-size:20px;font-weight:700;color:var(--accent2)">${esc(v.impQ)}</div></div>`);
      out.push(answers());
      out.push(`<div class="panel"><h3>Votes</h3>${votesList(ctx, v.votes)}</div>`);
      return out.join('');
    }
    out.push(`<div class="card-secret"><div class="muted small">The question was</div><div class="big" style="font-size:26px">${esc(v.realQuestion)}</div></div>`);
    if (v.myQuestionDiffered) {
      out.push(`<div class="banner bad">🤫 Your question was different: “${esc(v.question)}”. You're the imposter, so bluff! Explain your answer as if it fits.</div>`);
    }
    out.push(answers());
    if (v.phase === 'discuss') {
      out.push(discussPanel('🗣️ Explain yourselves', v.endsAt,
        '<p class="muted">Go round the room: everyone explains their answer out loud. Whose answer doesn\'t quite fit the question?</p>',
        'End the discussion and start voting now?'));
    } else {
      out.push(voteBlock(ctx, v, v.players, 'Who had a different question?'));
    }
    return out.join('');
  }

  // ---------------- Remember When? ----------------
  function memoryCard(v, details, extraCls = '') {
    return `<div class="card-secret memory ${extraCls}"><div class="muted small">📸 A memory you all share</div>
      <div class="big" style="font-size:26px">${esc(v.title)}</div><p class="memory-setup">${esc(v.setup)}</p>
      <div class="memory-details">${details.map((d) => `<div class="memory-detail"><span class="muted small">${esc(d.label)}</span><b>${esc(d.value)}</b></div>`).join('')}</div></div>`;
  }

  function rememberwhen(v, ctx) {
    const out = [];
    if (v.over) {
      out.push(caughtBanner(ctx, v));
      out.push(`<div class="panel"><h3>${esc(v.title)}: how it really went</h3><table class="memory-compare">
        <tr><td></td><td class="muted small">Everyone else</td><td class="muted small">${esc(ctx.name(v.imposter))} remembered</td></tr>
        ${v.crew.map((d, i) => `<tr class="${v.changed.includes(i) ? 'diff' : ''}"><td class="muted small">${esc(d.label)}</td><td>${esc(d.value)}</td><td>${esc(v.imp[i].value)}${v.changed.includes(i) ? ' ❗' : ''}</td></tr>`).join('')}
      </table></div>`);
      out.push(`<div class="panel"><h3>Votes</h3>${votesList(ctx, v.votes)}</div>`);
      return out.join('');
    }
    out.push(memoryCard(v, v.details));
    if (v.phase === 'reminisce') {
      out.push(discussPanel('🗣️ Reminisce', v.endsAt,
        `<p class="muted">Take turns saying “Remember when…” and bring up details to prove you were there. One of you remembers two details differently and doesn't know it. Be careful: say too much and they'll quietly copy your version. <b>${esc(ctx.name(v.starter))}</b> starts.</p>`,
        'Stop reminiscing and start voting now?'));
    } else {
      out.push(voteBlock(ctx, v, v.players, "Whose memory doesn't add up?"));
    }
    return out.join('');
  }

  // ---------------- Tycoon Town ----------------
  const DIE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
  const $m = (n) => '$' + Number(n || 0).toLocaleString('en-US');
  function cellPos(i) {
    if (i === 0) return [9, 9];
    if (i < 8) return [9, 9 - i];
    if (i === 8) return [9, 1];
    if (i < 16) return [9 - (i - 8), 1];
    if (i === 16) return [1, 1];
    if (i < 24) return [1, 1 + (i - 16)];
    if (i === 24) return [1, 9];
    return [1 + (i - 24), 9];
  }

  function tycoonCenter(v, ctx, P, me) {
    const t = v.turn;
    const cur = P(t.pid);
    const sp = v.board[cur.pos];
    const out = [];
    const fresh = ctx.fresh('ty-dice', v.rollSeq);
    out.push(`<div class="ty-dice ${fresh ? 'shake' : ''}">${t.dice ? `<span>${DIE[t.dice[0]]}</span><span>${DIE[t.dice[1]]}</span>` : '<span class="muted" style="font-size:15px">🎲 🎲</span>'}</div>`);
    if (v.over) {
      out.push(`<div class="ty-big">🏆 ${esc(ctx.name(v.winner))} wins!</div>`);
      return out.join('');
    }
    out.push(`<div class="ty-turn"><span class="ty-token" style="background:${cur.color}">${esc(ctx.name(cur.id)[0] || '?')}</span> <b>${t.pid === ctx.me ? 'Your turn' : `${esc(ctx.name(t.pid))}'s turn`}</b></div>`);

    const myDebt = v.debts.find((d) => d.pid === ctx.me);
    if (myDebt) {
      out.push(`<div class="ty-alert">You owe <b>${$m(myDebt.amount)}</b> for ${esc(myDebt.why)}.<br><span class="small">Cash ${$m(me.money)} · you could raise up to ${$m(v.myRaise)} by selling or mortgaging (tap your properties).</span>
        <div class="row" style="justify-content:center;margin-top:6px">${actBtn(`Pay ${$m(myDebt.amount)}`, { type: 'payDebt' }, { cls: 'primary small', disabled: me.money < myDebt.amount })}
        ${actBtn('💀 Go bankrupt', { type: 'bankrupt' }, { cls: 'danger small', confirm: me.money + v.myRaise >= myDebt.amount ? 'You could still raise enough money. Really give up?' : 'Declare bankruptcy and leave the game?' })}</div></div>`);
      return out.join('');
    }
    if (v.debts.length) {
      const d = v.debts[0];
      out.push(`<div class="ty-alert">⏳ Waiting for ${esc(ctx.name(d.pid))} to raise ${$m(d.amount)}…</div>`);
      return out.join('');
    }
    if (v.auction) {
      const a = v.auction;
      const asp = v.board[a.space];
      const can = me && !me.bankrupt;
      out.push(`<div class="ty-alert"><div>🔨 <b>Auction: ${esc(asp.name)}</b> <span class="muted small">(list ${$m(asp.price)})</span></div>
        <div style="margin:4px 0">${a.bidder ? `Top bid <b>${$m(a.high)}</b> by ${esc(ctx.name(a.bidder))}` : 'No bids yet'} · <span class="timer" data-countdown="${a.endsAt}" style="font-size:15px">--</span></div>
        ${can ? `<div class="row" style="justify-content:center">${[10, 50, 100].map((inc) => actBtn(`+${inc} → ${$m(a.high + inc)}`, { type: 'bid', amount: a.high + inc }, { cls: 'small', disabled: me.money < a.high + inc })).join('')}</div>` : ''}</div>`);
      return out.join('');
    }
    if (t.pid === ctx.me) {
      if (t.stage === 'roll') {
        out.push(me.jail
          ? `<div class="small">🚔 You're in Jail (try ${me.jail} of 3).</div><div class="row" style="justify-content:center">${actBtn('🎲 Roll for doubles', { type: 'roll' }, { cls: 'primary' })}
              ${actBtn(`Pay ${$m(v.jailFine)}`, { type: 'payJail' }, { cls: 'small', disabled: me.money < v.jailFine })}
              ${me.jailCards ? actBtn('Use Get Out of Jail card', { type: 'useJailCard' }, { cls: 'small' }) : ''}</div>`
          : `<div class="row" style="justify-content:center">${actBtn(t.dice && t.again ? '🎲 Doubles! Roll again' : '🎲 Roll the dice', { type: 'roll' }, { cls: 'primary ty-roll' })}</div>`);
      } else if (t.stage === 'buy') {
        out.push(`<div class="ty-alert">You landed on <b>${esc(sp.name)}</b>.<div class="row" style="justify-content:center;margin-top:6px">
          ${actBtn(`Buy for ${$m(sp.price)}`, { type: 'buy' }, { cls: 'primary', disabled: me.money < sp.price })}
          ${actBtn('Auction it', { type: 'decline' }, { cls: 'small' })}</div></div>`);
      } else if (t.stage === 'end') {
        out.push(`<div class="row" style="justify-content:center">${actBtn('End turn ➡', { type: 'endTurn' }, { cls: 'primary' })}</div>`);
      }
    } else {
      const what = { roll: 'to roll', buy: `to decide on ${esc(sp.name)}`, end: 'to finish their turn' }[t.stage] || '';
      out.push(`<div class="muted small">Waiting for ${esc(ctx.name(t.pid))} ${what}…</div>`);
    }
    if (v.lastCard && v.log.length && v.log[v.log.length - 1].n - v.lastCard.n < 4) {
      out.push(`<div class="ty-card">🎁 ${esc(v.lastCard.text)}</div>`);
    }
    return out.join('');
  }

  function tycoonSpace(v, ctx, i, P) {
    const sp = v.board[i];
    const owner = v.owner[i];
    const h = v.houses[i] || 0;
    const mine = owner === ctx.me;
    const rows = [];
    if (sp.type === 'prop') {
      const labels = ['Rent', 'With 1 house', 'With 2 houses', 'With 3 houses', 'With 4 houses', 'With a hotel'];
      rows.push(sp.rents.map((r, k) => `<tr class="${owner && k === h ? 'cur' : ''}"><td>${labels[k]}${k === 0 ? ' (×2 with the full set)' : ''}</td><td class="num">${$m(r)}</td></tr>`).join(''));
      rows.push(`<tr><td>Each house / hotel costs</td><td class="num">${$m(sp.house)}</td></tr>`);
    } else if (sp.type === 'transit') {
      rows.push(sp.rents.map((r, k) => `<tr><td>Owner has ${k + 1} transit stop${k ? 's' : ''}</td><td class="num">${$m(r)}</td></tr>`).join(''));
    } else if (sp.type === 'utility') {
      rows.push('<tr><td>Rent: dice roll × 4, or × 10 if one player owns both</td><td></td></tr>');
    }
    const info = { start: 'Collect $200 every time you pass.', jail: 'Just visiting, unless you were sent here.', free: 'Land here to collect the Chill Zone pot (taxes & fines).',
      gotojail: 'Go straight to Jail!', card: 'Draw a Surprise card.', tax: `Pay ${$m(sp.amount)}.` }[sp.type];
    const buttons = mine ? [
      sp.type === 'prop' && h < 5 ? actBtn(h === 4 ? `🏨 Build hotel (${$m(sp.house)})` : `🏠 Build house (${$m(sp.house)})`, { type: 'build', space: i }, { cls: 'small' }) : '',
      sp.type === 'prop' && h > 0 ? actBtn(`Sell a building (+${$m(sp.house / 2)})`, { type: 'sell', space: i }, { cls: 'small' }) : '',
      !v.mortgaged[i] ? actBtn(`🏦 Mortgage (+${$m(sp.price / 2)})`, { type: 'mortgage', space: i }, { cls: 'small' })
        : actBtn(`Unmortgage (${$m(Math.ceil(sp.price * 0.55))})`, { type: 'unmortgage', space: i }, { cls: 'small' }),
    ].join('') : '';
    return `<div class="panel stack ty-detail"><div class="row">${sp.color ? `<span class="ty-swatch" style="background:${sp.color}"></span>` : `<span style="font-size:22px">${sp.icon || ''}</span>`}
        <h3 style="margin:0">${esc(sp.name)}</h3><div class="spacer"></div><button class="btn small" data-cmd="ty-select" data-value="">✕</button></div>
      ${sp.price ? `<div class="small">Price ${$m(sp.price)} · ${owner ? `Owned by <b>${esc(ctx.name(owner))}</b>${v.mortgaged[i] ? ' (mortgaged: no rent)' : ''}${h ? ` · ${h === 5 ? 'hotel' : `${h} house${h > 1 ? 's' : ''}`}` : ''}` : 'For sale'}</div>` : `<div class="small">${info}</div>`}
      ${rows.length ? `<table class="ty-rents">${rows.join('')}</table>` : ''}
      ${buttons ? `<div class="row">${buttons}</div>` : ''}</div>`;
  }

  function tycoonTrade(v, ctx, P, me, partnerId) {
    const partner = P(partnerId);
    const tradableOf = (pid) => Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === pid)
      .filter((i) => { const g = v.board[i].group; return !g || v.board.every((b, j) => b.group !== g || !(v.houses[j] > 0)); });
    const list = (pid, side) => tradableOf(pid).map((i) => `<label class="ty-check"><input type="checkbox" id="tt-${side}-${partnerId}-${i}" data-tt="${side}" value="${i}">
      ${v.board[i].color ? `<span class="ty-swatch" style="background:${v.board[i].color}"></span>` : v.board[i].icon} ${esc(v.board[i].name)}${v.mortgaged[i] ? ' <span class="muted small">(mortgaged)</span>' : ''}</label>`).join('') || '<div class="muted small">Nothing tradable</div>';
    return `<div class="panel stack"><div class="row"><h3 style="margin:0">🤝 Trade with ${esc(ctx.name(partnerId))}</h3><div class="spacer"></div><button class="btn small" data-cmd="ty-trade" data-value="">Cancel</button></div>
      <div class="grid cols-2">
        <div class="stack"><b>You give</b>${list(ctx.me, 'give')}<label class="field"><span>Cash (you have ${$m(me.money)})</span><input type="text" inputmode="numeric" id="tt-give-money-${partnerId}" placeholder="0"></label></div>
        <div class="stack"><b>You get</b>${list(partnerId, 'get')}<label class="field"><span>Cash (they have ${$m(partner.money)})</span><input type="text" inputmode="numeric" id="tt-get-money-${partnerId}" placeholder="0"></label></div>
      </div>
      <div class="row"><span class="muted small">Streets with buildings can't be traded until the buildings are sold.</span><div class="spacer"></div><button class="btn primary" data-cmd="ty-send-trade" data-value="${partnerId}">Send offer</button></div></div>`;
  }

  function tycoon(v, ctx) {
    const P = (id) => v.players.find((p) => p.id === id);
    const me = P(ctx.me);
    const out = [];
    if (v.over) {
      out.push(`<div class="banner good">🏆 ${esc(ctx.name(v.winner))} is the Tycoon of the Town!</div>`);
      out.push(`<div class="panel"><h3>Final standings</h3><table class="score-table">${v.standings.map((st, k) => `<tr><td>${k + 1}.</td><td>${esc(ctx.name(st.id))}${st.out ? ' <span class="muted small">(bankrupt)</span>' : ''}</td><td class="num">${st.out ? '💀' : $m(st.worth)}</td></tr>`).join('')}</table></div>`);
    } else if (v.endsAt || v.pot != null) {
      out.push(`<div class="panel row ty-status">${v.endsAt ? `<span>⏱️ Game ends in <span class="timer" data-countdown="${v.endsAt}" style="font-size:16px">--</span></span>` : '<span>🥊 Knockout: last player standing wins</span>'}<div class="spacer"></div>${v.pot != null ? `<span>🛋️ Chill Zone pot: <b>${$m(v.pot)}</b></span>` : ''}</div>`);
    }
    // Board
    const cells = v.board.map((sp, i) => {
      const [r, c] = cellPos(i);
      const owner = v.owner[i] && P(v.owner[i]);
      const h = v.houses[i] || 0;
      const here = v.players.filter((p) => !p.bankrupt && p.pos === i);
      const corner = i % 8 === 0;
      return `<button class="ty-cell ${corner ? 'corner' : ''} ${v.mortgaged[i] ? 'mort' : ''} ${ctx.tySelected === i ? 'sel' : ''} ${v.turn && P(v.turn.pid).pos === i ? 'landed' : ''}"
        style="grid-row:${r};grid-column:${c};${owner ? `--owner:${owner.color};` : ''}" data-cmd="ty-select" data-value="${i}" title="${esc(sp.name)}">
        ${sp.color ? `<div class="ty-bar" style="background:${sp.color}">${h ? `<span>${h === 5 ? '🏨' : '■'.repeat(h)}</span>` : ''}</div>` : `<div class="ty-icon">${sp.icon || ''}</div>`}
        <div class="ty-name">${esc(sp.name)}</div>
        ${sp.price && !owner && !here.length ? `<div class="ty-price">${$m(sp.price)}</div>` : ''}
        ${owner ? '<div class="ty-owned"></div>' : ''}
        <div class="ty-tokens">${here.map((p) => `<span class="ty-token" style="background:${p.color}" title="${esc(ctx.name(p.id))}">${esc(ctx.name(p.id)[0] || '?')}</span>`).join('')}</div>
      </button>`;
    }).join('');
    out.push(`<div class="ty-board">${cells}<div class="ty-center">${tycoonCenter(v, ctx, P, me)}</div></div>`);

    if (ctx.tySelected != null && v.board[ctx.tySelected]) out.push(tycoonSpace(v, ctx, ctx.tySelected, P));

    // Trade offers involving me
    const incoming = v.trades.filter((t) => t.to === ctx.me);
    const outgoing = v.trades.filter((t) => t.from === ctx.me);
    const side = (x) => [x.money ? $m(x.money) : null, ...x.props.map((i) => esc(v.board[i].name))].filter(Boolean).join(' + ') || 'nothing';
    if (incoming.length || outgoing.length) {
      out.push(`<div class="panel stack"><h3 style="margin:0">📨 Trade offers</h3>
        ${incoming.map((t) => `<div class="ty-offer"><b>${esc(ctx.name(t.from))}</b> offers <b>${side(t.give)}</b> ${t.get.money || t.get.props.length ? `for your <b>${side(t.get)}</b>` : 'as a gift 🎁'}
          <div class="row">${actBtn('✅ Accept', { type: 'acceptTrade', id: t.id }, { cls: 'primary small' })}${actBtn('Decline', { type: 'declineTrade', id: t.id }, { cls: 'small' })}</div></div>`).join('')}
        ${outgoing.map((t) => `<div class="ty-offer muted">You offered ${esc(ctx.name(t.to))} <b>${side(t.give)}</b>${t.get.money || t.get.props.length ? ` for <b>${side(t.get)}</b>` : ''}, waiting… ${actBtn('Withdraw', { type: 'declineTrade', id: t.id }, { cls: 'small' })}</div>`).join('')}</div>`);
    }
    if (!v.over && ctx.tyTrade && P(ctx.tyTrade) && me && !me.bankrupt) out.push(tycoonTrade(v, ctx, P, me, ctx.tyTrade));

    // Players
    out.push(`<div class="panel"><h3>Players</h3>${v.players.map((p) => {
      const props = Object.keys(v.owner).filter((i) => v.owner[i] === p.id).length;
      return `<div class="ty-player ${p.bankrupt ? 'offline' : ''} ${v.turn.pid === p.id && !v.over ? 'active' : ''}">
        <span class="ty-token" style="background:${p.color}">${esc(ctx.name(p.id)[0] || '?')}</span>
        <div><b>${esc(ctx.name(p.id))}</b>${p.id === ctx.me ? ' <span class="muted">(you)</span>' : ''}
          <div class="small muted">${p.bankrupt ? '💀 Bankrupt' : `${props} propert${props === 1 ? 'y' : 'ies'} · worth ${$m(p.worth)}${p.jail ? ' · 🚔 in Jail' : ''}${p.jailCards ? ' · 🔑 jail card' : ''}`}</div></div>
        <div class="spacer"></div><b class="ty-cash">${p.bankrupt ? '' : $m(p.money)}</b>
        ${!v.over && me && !me.bankrupt && !p.bankrupt && p.id !== ctx.me ? `<button class="btn small" data-cmd="ty-trade" data-value="${p.id}">🤝 Trade</button>` : ''}</div>`;
    }).join('')}</div>`);

    // My properties
    if (me && !me.bankrupt) {
      const mine = Object.keys(v.owner).map(Number).filter((i) => v.owner[i] === ctx.me).sort((a, b) => a - b);
      out.push(`<div class="panel"><h3>Your properties</h3>${mine.length ? `<div class="choices">${mine.map((i) => {
        const sp = v.board[i];
        const h = v.houses[i] || 0;
        return `<button class="btn small ty-mine ${v.mortgaged[i] ? 'mort' : ''}" data-cmd="ty-select" data-value="${i}">${sp.color ? `<span class="ty-swatch" style="background:${sp.color}"></span>` : sp.icon} ${esc(sp.name)}${h ? ` ${h === 5 ? '🏨' : '🏠'.repeat(h)}` : ''}${v.mortgaged[i] ? ' (M)' : ''}</button>`;
      }).join('')}</div><p class="small muted">Tap a property to build, sell or mortgage. Own a whole colour set to build houses.</p>` : '<p class="muted small">None yet. Land on a street and buy it!</p>'}</div>`);
    }
    out.push(`<div class="panel"><h3>What happened</h3><div class="log">${v.log.slice().reverse().map((l) => `<div>${esc(l.text)}</div>`).join('')}</div></div>`);
    return out.join('');
  }

  window.GameUI = {
    esc,
    renderers: { mafia, imposter, questionswap, rememberwhen, location, mostlikely, twotruths, mindreader, tycoon },
  };
})();
