// Trivia game screens: lobby, round intros, questions, scoring.
import { esc } from './charts.js';
import { decodeProfile, findCodes } from './share.js';
import { ROUNDS, WAGER, DEFAULT_ROUNDS, roundAvailability, buildGame } from './questions.js';

const LS = 'wl_players', LS_CFG = 'wl_cfg', LS_ASKED = 'wl_asked';
const L = 'ABCDEF';
const fmtN = n => (n ?? 0).toLocaleString();
const playable = t => !!(t && t[0] && !String(t[0]).startsWith('demo'));
const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };

let players = load(LS, []);
const savePlayers = () => localStorage.setItem(LS, JSON.stringify(players));
let cfg = { rounds: DEFAULT_ROUNDS, per: 4, wager: true, ...load(LS_CFG, {}) };
const saveCfg = () => localStorage.setItem(LS_CFG, JSON.stringify(cfg));
let game = null;
let ctx, root;

function addProfile(p) {
  if (players.some(x => x.name === p.name && x.at === p.at)) return 'dupe';
  let name = p.name, k = 2;
  while (players.some(x => x.name === name)) name = `${p.name} (${k++})`;
  players.push({ ...p, name });
  savePlayers();
  return 'ok';
}

export function renderTrivia(el, context) {
  root = el; ctx = { ...ctx, ...context };
  if (!game) return renderLobby();
  if (game.i >= game.qs.length) return renderEnd();
  game.phase === 'intro' ? renderIntro() : renderQuestion();
}

// ---------- lobby ----------
function renderLobby(msg = '') {
  const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  const avail = roundAvailability(players);
  const chosen = ROUNDS.filter(r => cfg.rounds.includes(r.id) && avail[r.id]);
  const estimate = chosen.reduce((s, r) => s + Math.min(r.per || cfg.per, avail[r.id]), 0) + (cfg.wager && chosen.length ? 1 : 0);
  const needTwo = r => (r.min || 1) > players.length;

  root.innerHTML = `
  <div class="hero"><h2>Listening trivia</h2>
    <p>Collect share codes from friends, pick your rounds, and play a quiz built from everyone’s listening.</p></div>
  <div class="grid2">
    <section class="card">
      <div class="card-head"><div><h3>1. Invite friends</h3></div></div>
      <p>Send them this link: <code>${esc(ctx.shareUrl)}</code> <button class="linkbtn" id="copyInvite">Copy</button></p>
      <p class="note">They log in with Spotify, optionally add a few numbers from their Wrapped, and send you back a share code. Before they log in, add each friend’s Spotify email under <b>User Management</b> in your Spotify developer app (up to 5 people).</p>
      ${local ? '<p class="note"><b>Heads up:</b> this link only works on your own computer.</p>' : ''}
    </section>
    <section class="card">
      <div class="card-head"><div><h3>2. Add share codes</h3><div class="sub">Paste one or several at once</div></div></div>
      <textarea id="codes" class="codebox" rows="4" placeholder="WL1.…"></textarea>
      <div style="display:flex;gap:8px;align-items:center;margin-top:10px;flex-wrap:wrap">
        <button class="primary" id="addCodes">Add players</button>
        ${ctx.canShareSelf ? '<button class="ghost" id="addMe">Add myself</button>' : ''}
        <button class="linkbtn" id="addDemo">or add 3 demo players</button>
      </div>
      <div id="codeMsg">${msg}</div>
    </section>
  </div>
  <section class="card">
    <div class="card-head"><div><h3>Players (${players.length})</h3></div>
      ${players.length ? '<div class="tools"><button class="ghost tbl-toggle" id="clearPlayers">Remove all</button></div>' : ''}</div>
    ${players.length ? `<div class="players">${players.map((p, i) => `
      <div class="player"><div class="pname">${esc(p.name)}${p.demo ? ' <span class="chip">demo</span>' : ''}${p.w ? ' <span class="chip">Wrapped</span>' : ''}</div>
        <div class="pmeta">${p.ta.m?.[0] ? `#1: ${esc(p.ta.m[0])}` : ''}${p.lib ? ` · ${fmtN(p.lib.n)} liked` : ''}</div>
        <button class="linkbtn rm" data-i="${i}" aria-label="Remove ${esc(p.name)}">Remove</button></div>`).join('')}</div>`
      : '<div class="empty">No players yet. Add share codes above.</div>'}
  </section>
  <section class="card">
    <div class="card-head"><div><h3>3. Pick your rounds</h3><div class="sub">Rounds play in this order. Games skip questions you’ve already played where they can.</div></div></div>
    <div class="round-pick">${ROUNDS.map(r => {
      const off = !avail[r.id];
      const on = cfg.rounds.includes(r.id) && !off;
      return `<button class="round-chip" data-round="${r.id}" aria-pressed="${on}" ${off ? 'disabled' : ''}>
        <b>${esc(r.name)}</b><span>${off ? (!players.length ? 'Add players first' : needTwo(r) ? 'Needs 2+ players' : 'Not enough data') : esc(r.blurb)}</span></button>`;
    }).join('')}
      <button class="round-chip" id="wagerChip" aria-pressed="${cfg.wager}"><b>${WAGER.name}</b><span>${esc(WAGER.blurb)}</span></button>
    </div>
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap;margin-top:18px">
      <div class="seg" style="margin:0" role="group" aria-label="Questions per round">
        ${[3, 4, 5].map(k => `<button data-per="${k}" aria-pressed="${k === cfg.per}">${k} per round</button>`).join('')}
      </div>
      <button class="primary" id="start" ${players.length && chosen.length ? '' : 'disabled'}>Start game</button>
      <span class="note">${chosen.length ? `${chosen.length + (cfg.wager ? 1 : 0)} rounds, about ${estimate} questions` : 'Pick at least one round'}</span>
    </div>
  </section>`;

  const $ = id => document.getElementById(id);
  $('copyInvite').onclick = e => { navigator.clipboard?.writeText(ctx.shareUrl); e.target.textContent = 'Copied'; };
  $('addCodes').onclick = async () => {
    const codes = findCodes($('codes').value);
    if (!codes.length) return renderLobby('<p class="error" style="margin-top:12px">No share codes found. They start with <code>WL1.</code></p>');
    const res = [];
    for (const c of codes) {
      try { const p = await decodeProfile(c); res.push(addProfile(p) === 'dupe' ? `${esc(p.name)} was already added.` : `Added ${esc(p.name)}.`); }
      catch (e) { res.push(esc(e.message)); }
    }
    renderLobby(`<p class="note" style="margin-top:12px">${res.join('<br>')}</p>`);
  };
  $('addMe')?.addEventListener('click', async () => { const p = await ctx.selfProfile(); renderLobby(`<p class="note" style="margin-top:12px">${addProfile(p) === 'dupe' ? 'You’re already in.' : `Added ${esc(p.name)}.`}</p>`); });
  $('addDemo').onclick = () => { ctx.demoProfiles().forEach(p => addProfile({ ...p, demo: true })); renderLobby(); };
  $('clearPlayers')?.addEventListener('click', () => { players = []; savePlayers(); renderLobby(); });
  root.querySelectorAll('.rm').forEach(b => b.onclick = () => { players.splice(+b.dataset.i, 1); savePlayers(); renderLobby(); });
  root.querySelectorAll('[data-round]').forEach(b => b.onclick = () => {
    const id = b.dataset.round;
    cfg.rounds = cfg.rounds.includes(id) ? cfg.rounds.filter(x => x !== id) : [...cfg.rounds, id];
    saveCfg(); renderLobby(msg);
  });
  $('wagerChip').onclick = () => { cfg.wager = !cfg.wager; saveCfg(); renderLobby(msg); };
  root.querySelectorAll('[data-per]').forEach(b => b.onclick = () => { cfg.per = +b.dataset.per; saveCfg(); renderLobby(msg); });
  $('start').onclick = startGame;
}

function startGame() {
  const asked = load(LS_ASKED, []);
  const g = buildGame(players, { ...cfg, asked: new Set(asked) });
  if (!g.qs.length) return renderLobby('<p class="error" style="margin-top:12px">Not enough data to make questions yet.</p>');
  localStorage.setItem(LS_ASKED, JSON.stringify([...asked, ...g.keys].slice(-800)));
  game = { ...g, i: 0, phase: 'intro', revealed: false, answers: g.qs.map(() => ({})), open: {}, draft: {}, typing: {}, clue: 0 };
  renderIntro();
}

// ---------- scoring ----------
const tolerance = q => (q.tolPct ? Math.max(1, Math.round(Math.abs(q.answer) * q.tolPct)) : (q.tol ?? 0));
function points(j, name) {
  const q = game.qs[j], a = game.answers[j][name];
  if (!a) return 0;
  switch (q.kind) {
    case 'single': {
      const ok = a.a === q.answer;
      if (q.wager) return ok ? a.w : -a.w;
      if (q.clues) return ok ? q.clues.length - a.clue : 0;
      return ok ? 1 : 0;
    }
    case 'multi': {
      const hits = a.a.filter(i => q.answer.includes(i)).length;
      return Math.max(0, hits - (a.a.length - hits));
    }
    case 'number': {
      const best = Math.min(...Object.values(game.answers[j]).map(x => Math.abs(x.a - q.answer)));
      const d = Math.abs(a.a - q.answer);
      return d === best ? 2 : d <= tolerance(q) ? 1 : 0;
    }
    case 'order': return a.a.filter((x, k) => x === q.answer[k]).length;
  }
  return 0;
}
const counted = j => j < game.i || (j === game.i && game.revealed);
function scoreOf(name, upTo = Infinity) {
  let s = 0;
  game.qs.forEach((_, j) => { if (j < upTo && counted(j)) s += points(j, name); });
  return s;
}
function scores() { return players.map(p => [p.name, scoreOf(p.name)]).sort((a, b) => b[1] - a[1]); }
const scoreboardHtml = () => `<div class="sb">${scores().map(([n, v]) => `<div class="sb-row"><span>${esc(n)}</span><b class="num">${v}</b></div>`).join('')}</div>`;
const roundOf = i => game.rounds.find(r => i >= r.start && i < r.start + r.count);
const aside = () => `<aside class="card">
  <div class="card-head"><div><h3>Scores</h3></div></div>
  <div id="sb">${scoreboardHtml()}</div>
  <button class="linkbtn" id="quit" style="margin-top:14px">End game</button></aside>`;

// ---------- round intro ----------
function renderIntro() {
  const r = roundOf(game.i), k = game.rounds.indexOf(r);
  root.innerHTML = `<div class="game"><section class="card qcard intro">
      <div class="q-meta"><span>Round ${k + 1} of ${game.rounds.length}</span></div>
      <h2 class="round-title">${esc(r.name)}</h2>
      <p class="round-blurb">${esc(r.blurb)}</p>
      <p class="note">${r.count} question${r.count > 1 ? 's' : ''}</p>
      <button class="primary" id="go">Start round</button>
    </section>${aside()}</div>`;
  document.getElementById('go').onclick = () => { game.phase = 'q'; renderQuestion(); };
  document.getElementById('quit').onclick = quit;
}

// ---------- question ----------
const embed = t => playable(t)
  ? `<div class="embed"><iframe title="Song preview" src="https://open.spotify.com/embed/track/${encodeURIComponent(t[0])}?theme=0" width="100%" height="80" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe></div>`
  : '<div class="embed demo-embed">♪ A song preview plays here. (Demo songs aren’t real, so nothing plays.)</div>';

function renderQuestion() {
  const q = game.qs[game.i], r = roundOf(game.i);
  const showChip = q.about && (q.about.startsWith('About ') || q.about === 'Head to head');
  root.innerHTML = `
  <div class="game" id="game">
    <section class="card qcard">
      <div class="q-meta"><span>${esc(r.name)} · ${game.i - r.start + 1} of ${r.count}</span>${showChip ? `<span class="chip">${esc(q.about)}</span>` : ''}${q.track && q.play === 'ask' ? '<span class="chip">♪ Press play first</span>' : ''}${q.wager ? '<span class="chip">Wager</span>' : ''}</div>
      <h2 class="q-prompt">${esc(q.prompt)}</h2>
      <div id="embedSlot">${q.track && q.play === 'ask' ? embed(q.track) : ''}</div>
      <div id="clues"></div>
      <div id="opts"></div>
      <div id="factSlot"></div>
      <div class="answers" id="answers"></div>
      <div id="actions"></div>
    </section>${aside()}
  </div>`;
  const g = document.getElementById('game');
  g.addEventListener('click', onClick);
  g.addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.dataset.in) lock(e.target.dataset.in); });
  g.addEventListener('input', e => {
    if (e.target.dataset.in) { game.typing[e.target.dataset.in] = e.target.value; e.target.classList.remove('invalid'); }
    if (e.target.dataset.wager) game.typing['$' + e.target.dataset.wager] = e.target.value;
  });
  update();
}

function hint(q) {
  if (q.kind === 'multi') return 'Pick every answer that fits, then lock in.';
  if (q.kind === 'order') return `Type the letters in order, like ${L.slice(0, q.options.length).split('').reverse().join('')}.`;
  if (q.kind === 'number') return `Type each guess. Closest gets 2 points; anyone within ${q.tolPct ? Math.round(q.tolPct * 100) + '%' : '±' + fmtN(q.tol)} gets 1.`;
  if (q.clues) return `Lock in now for ${q.clues.length - game.clue} point${q.clues.length - game.clue > 1 ? 's' : ''}.`;
  if (q.wager) return 'Type each player’s bet, then tap their answer.';
  return '';
}

function update() {
  const q = game.qs[game.i], A = game.answers[game.i], R = game.revealed;
  const $ = id => document.getElementById(id);

  $('clues').innerHTML = q.clues ? `<ol class="clues">${q.clues.slice(0, R ? q.clues.length : game.clue + 1).map((c, k) =>
    `<li class="${k > game.clue ? 'late' : ''}"><span class="clue-n">Clue ${k + 1}</span>${esc(c)}</li>`).join('')}</ol>` : '';

  if (q.kind === 'number') {
    $('opts').innerHTML = R ? `<div class="big-answer">${esc(q.fmt(q.answer))}${q.unit && q.unit !== 'year' && q.unit !== '%' ? ` <span>${esc(q.unit)}</span>` : ''}</div>` : '';
  } else {
    const correct = i => (q.kind === 'multi' ? q.answer.includes(i) : q.kind === 'order' ? false : i === q.answer);
    $('opts').innerHTML = `<div class="q-opts ${q.options.length === 2 ? 'two' : ''}">${q.options.map((o, i) =>
      `<div class="opt ${R && q.kind !== 'order' ? (correct(i) ? 'correct' : 'dim') : ''}"><span class="letter">${R && correct(i) ? '✓' : L[i]}</span>${esc(o)}</div>`).join('')}</div>`;
  }

  let fact = '';
  if (R) {
    if (q.kind === 'order') fact = `<b>Correct order: ${q.answer.map(i => L[i]).join(' ')}.</b> ${esc(q.fact)}`;
    else if (q.kind === 'multi') fact = `<b>Answer: ${q.answer.map(i => L[i]).join(', ')}.</b> ${esc(q.fact)}`;
    else if (q.kind === 'number') fact = esc(q.fact);
    else fact = `<b>${L[q.answer]}. ${esc(q.options[q.answer])}.</b> ${esc(q.fact)}`;
  }
  $('factSlot').innerHTML = fact ? `<div class="q-fact">${fact}</div>` : '';
  if (R && q.track && q.play === 'reveal' && !$('embedSlot').innerHTML) $('embedSlot').innerHTML = embed(q.track);

  const n = players.filter(p => A[p.name] || parseAnswer(q, p.name)).length;
  const scored = players.filter(p => points(game.i, p.name) > 0).length;
  $('answers').innerHTML = `<div class="note ans-head">${R ? `${scored} of ${players.length} scored` : `${hint(q)} ${n} of ${players.length} locked in.`}</div>
    ${players.map(p => answerRow(p, q)).join('')}`;

  const moreClues = q.clues && !R && game.clue < q.clues.length - 1;
  $('actions').innerHTML = R
    ? `<button class="primary" id="next">${game.i + 1 >= game.qs.length ? 'See final scores' : roundOf(game.i + 1) !== roundOf(game.i) ? 'Next round' : 'Next question'}</button>`
    : `${moreClues ? `<button class="ghost" id="clue">Show clue ${game.clue + 2}</button> ` : ''}<button class="primary" id="reveal">${n === players.length ? 'Reveal answer' : `Reveal answer (${players.length - n} still to answer)`}</button>`;
  $('sb').innerHTML = scoreboardHtml();
}

function answerRow(p, q) {
  const A = game.answers[game.i], a = A[p.name], R = game.revealed, n = esc(p.name);
  const name = `<span class="ans-name" title="${n}">${n}</span>`;
  if (R) return `<div class="ans-row">${name}${result(q, p.name)}</div>`;
  if (a && !game.open[p.name]) {
    return `<div class="ans-row">${name}<span class="ans-locked">Locked in${q.clues ? ` on clue ${a.clue + 1}` : ''}${q.wager ? `, bet ${a.w}` : ''}</span>
      <button class="linkbtn" data-change="${n}">Change</button></div>`;
  }
  const typed = esc(game.typing[p.name] ?? '');
  const lockBtn = `<button class="ghost lock" data-lock="${n}">Lock in</button>`;
  switch (q.kind) {
    case 'multi': {
      const d = game.draft[p.name] || [];
      return `<div class="ans-row">${name}<span class="ans-btns">${q.options.map((_, i) =>
        `<button class="ans-btn" data-p="${n}" data-a="${i}" aria-pressed="${d.includes(i)}">${L[i]}</button>`).join('')}</span>${lockBtn}</div>`;
    }
    case 'number':
      return `<div class="ans-row">${name}<input class="ans-in" type="text" inputmode="decimal" autocomplete="off" data-in="${n}" value="${typed}" placeholder="${esc(q.unit || 'guess')}" aria-label="${n}’s guess">${lockBtn}</div>`;
    case 'order':
      return `<div class="ans-row">${name}<input class="ans-in" data-in="${n}" value="${typed}" maxlength="${q.options.length}" placeholder="${L.slice(0, q.options.length)}" autocapitalize="characters" autocomplete="off" aria-label="${n}’s order">${lockBtn}</div>`;
    default: {
      const max = Math.max(0, scoreOf(p.name, game.i));
      const bet = q.wager ? `<input class="ans-in wager" type="number" min="0" max="${max}" data-wager="${n}" value="${esc(game.typing['$' + p.name] ?? '')}" placeholder="Bet 0–${max}" aria-label="${n}’s bet">` : '';
      return `<div class="ans-row">${name}${bet}<span class="ans-btns">${q.options.map((_, i) =>
        `<button class="ans-btn" data-p="${n}" data-a="${i}" aria-label="${n} answers ${L[i]}">${L[i]}</button>`).join('')}</span></div>`;
    }
  }
}

function result(q, name) {
  const a = game.answers[game.i][name];
  if (!a) return '<span class="ans-res none">No answer</span>';
  const pts = points(game.i, name);
  let what;
  switch (q.kind) {
    case 'multi': what = a.a.map(i => `${q.answer.includes(i) ? '✓' : '✗'}${L[i]}`).join(' '); break;
    case 'number': what = `${q.fmt(a.a)} (off by ${fmtN(Math.abs(a.a - q.answer))})`; break;
    case 'order': what = `${a.a.map(i => L[i]).join('')}, ${pts} in place`; break;
    default: what = `${a.a === q.answer ? '✓' : '✗'} ${L[a.a]}${q.clues ? `, clue ${a.clue + 1}` : ''}${q.wager ? `, bet ${a.w}` : ''}`;
  }
  return `<span class="ans-res ${pts > 0 ? 'ok' : 'bad'}">${esc(what)} · ${pts > 0 ? '+' : ''}${pts}</span>`;
}

// Turn what was typed or picked into an answer, or null if it isn't valid yet.
function parseAnswer(q, name) {
  if (q.kind === 'multi') {
    const d = game.draft[name] || [];
    return d.length ? { a: [...d].sort((x, y) => x - y) } : null;
  }
  const raw = String(game.typing[name] ?? '').trim();
  if (!raw) return null;
  if (q.kind === 'number') {
    const m = raw.toLowerCase().replace(/[,\s%]/g, '').match(/^(-?\d*\.?\d+)(k)?$/);
    return m ? { a: parseFloat(m[1]) * (m[2] ? 1000 : 1) } : null;
  }
  if (q.kind === 'order') {
    const idx = raw.toUpperCase().replace(/[^A-F]/g, '').split('').map(c => L.indexOf(c));
    const ok = idx.length === q.options.length && new Set(idx).size === idx.length && idx.every(i => i >= 0 && i < q.options.length);
    return ok ? { a: idx } : null;
  }
  return null;
}

function lock(name) {
  const q = game.qs[game.i];
  const ans = parseAnswer(q, name);
  if (!ans) {
    const input = root.querySelector(`[data-in="${CSS.escape(name)}"]`);
    input?.classList.add('invalid'); input?.focus();
    return;
  }
  game.answers[game.i][name] = ans;
  delete game.open[name];
  delete game.typing[name];
  update();
}

// On reveal, count anything typed or picked that wasn't locked in yet.
function lockPending() {
  const q = game.qs[game.i], A = game.answers[game.i];
  for (const p of players) {
    if (A[p.name] && !game.open[p.name]) continue;
    const ans = parseAnswer(q, p.name);
    if (ans) { A[p.name] = ans; delete game.open[p.name]; }
  }
}

function onClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const q = game.qs[game.i], A = game.answers[game.i];
  if (b.dataset.a != null && !game.revealed) {
    const name = b.dataset.p, i = +b.dataset.a;
    if (q.kind === 'multi') {
      const d = game.draft[name] || [];
      game.draft[name] = d.includes(i) ? d.filter(x => x !== i) : [...d, i];
      b.setAttribute('aria-pressed', String(game.draft[name].includes(i)));
      return;
    }
    const max = Math.max(0, scoreOf(name, game.i));
    const w = q.wager ? Math.min(max, Math.max(0, parseInt(game.typing['$' + name]) || 0)) : 0;
    A[name] = { a: i, clue: game.clue, w };
    delete game.open[name];
  } else if (b.dataset.lock != null && !game.revealed) {
    return lock(b.dataset.lock);
  } else if (b.dataset.change != null && !game.revealed) {
    const name = b.dataset.change, a = A[name];
    game.open[name] = true;
    if (q.kind === 'multi') game.draft[name] = [...a.a];
    if (q.kind === 'number') game.typing[name] = String(a.a);
    if (q.kind === 'order') game.typing[name] = a.a.map(i => L[i]).join('');
    if (q.wager) game.typing['$' + name] = String(a.w);
    delete A[name];
  } else if (b.id === 'clue') {
    game.clue++;
  } else if (b.id === 'reveal') {
    lockPending();
    game.revealed = true;
  } else if (b.id === 'next') {
    const prevRound = roundOf(game.i);
    game.i++; game.revealed = false; game.open = {}; game.draft = {}; game.typing = {}; game.clue = 0;
    if (game.i >= game.qs.length) renderEnd();
    else if (roundOf(game.i) !== prevRound) { game.phase = 'intro'; renderIntro(); }
    else renderQuestion();
    scrollTo(0, 0);
    return;
  } else if (b.id === 'quit') {
    return quit();
  } else return;
  update();
}

function quit() {
  if (game.revealed) game.i++;
  game.qs = game.qs.slice(0, game.i);
  game.i = game.qs.length;
  renderEnd();
}

// ---------- end ----------
function renderEnd() {
  const s = scores();
  const top = s[0]?.[1] ?? 0;
  const winners = s.filter(([, v]) => v === top && top > 0).map(([n]) => n);
  root.innerHTML = `
  <section class="card end">
    <h2 class="q-prompt">${winners.length ? `${esc(winners.join(' & '))} ${winners.length > 1 ? 'tie' : 'wins'}!` : 'Game over'}</h2>
    <div class="sb big">${s.map(([n, v], i) => `<div class="sb-row"><span>${i + 1}. ${esc(n)}</span><b class="num">${v} point${v === 1 ? '' : 's'}</b></div>`).join('')}</div>
    <div style="display:flex;gap:10px;margin-top:20px">
      <button class="primary" id="again">Play again</button>
      <button class="ghost" id="lobby">Change rounds or players</button>
    </div>
  </section>`;
  document.getElementById('again').onclick = startGame;
  document.getElementById('lobby').onclick = () => { game = null; renderLobby(); };
}

// Read-only access for the local test pages in tests/.
export const _testState = { get game() { return game; } };
