// Trivia game built from everyone's share-code profiles.
import { esc } from './charts.js';
import { decodeProfile, findCodes } from './share.js';

const RANGE = { s: 'last 4 weeks', m: 'last 6 months', l: 'last 12 months' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYPARTS = ['Morning (5am–noon)', 'Afternoon (noon–5pm)', 'Evening (5–10pm)', 'Late night (10pm–5am)'];
const FALLBACK_GENRES = ['k-pop', 'country', 'metal', 'classical', 'reggaeton', 'drum and bass', 'bluegrass', 'emo', 'disco', 'trap'];
const LS = 'wl_players';

// ---------- helpers ----------
const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pickN = (a, n) => shuffle(a).slice(0, n);
const uniq = a => [...new Set(a)];
const fmtN = n => (n ?? 0).toLocaleString();
const pct = x => (x == null ? '—' : Math.round(x * 100) + '%');
const mmss = ms => { const s = Math.round(ms / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const song = t => `“${t[1]}” by ${t[2]}`;
const songOpt = t => `${t[1]} — ${t[2]}`;
const playable = t => !!(t && t[0] && !String(t[0]).startsWith('demo'));
const nice = v => { if (v < 10) return Math.max(1, Math.round(v)); const p = 10 ** (Math.floor(Math.log10(v)) - 1); return Math.round(v / p) * p; };
const sinceLabel = s => `${MONTHS[+s.slice(5, 7) - 1]} ${s.slice(0, 4)}`;

/** Build a question. Returns null if there aren't enough distinct wrong answers. */
function Q(type, about, prompt, correct, wrongs, fact, extra = {}) {
  const w = uniq(wrongs.filter(x => x != null && String(x) !== String(correct)).map(String)).slice(0, 3);
  if (!w.length) return null;
  let options = [String(correct), ...w];
  if (extra.order === 'num') options.sort((a, b) => parseFloat(a.replace(/[^\d.]/g, '')) - parseFloat(b.replace(/[^\d.]/g, '')));
  else if (Array.isArray(extra.order)) options.sort((a, b) => extra.order.indexOf(a) - extra.order.indexOf(b));
  else options = shuffle(options);
  return { type, about, prompt, options, answer: options.indexOf(String(correct)), fact, ...extra };
}
const others = (P, p) => P.filter(x => x !== p);
const otherNames = (P, p) => pickN(others(P, p).map(x => x.name), 3);

// ---------- head-to-head questions ----------
const METRICS = [
  { id: 'liked', get: p => p.lib?.n, best: 'max', prompt: 'Who has the most liked songs?', fmt: fmtN },
  { id: 'hours', get: p => p.lib?.hrs, best: 'max', prompt: 'Whose liked songs would take the longest to play back to back?', fmt: v => `${fmtN(v)} hours` },
  { id: 'artists', get: p => p.lib?.ua, best: 'max', prompt: 'Who has the most different artists in their liked songs?', fmt: fmtN },
  { id: 'night', get: p => p.lib?.night, best: 'max', prompt: 'Who likes the biggest share of their songs between midnight and 5am?', fmt: pct },
  { id: 'fresh', get: p => p.lib?.fresh, best: 'max', prompt: 'Who’s the biggest new-music hunter? (Likes the most songs within a year of release.)', fmt: pct },
  { id: 'digger', get: p => p.lib?.age, best: 'max', prompt: 'Who’s the biggest crate digger? (Likes the oldest music, relative to when they found it.)', fmt: v => `typically ${v.toFixed(1)} yrs old` },
  { id: 'loyal', get: p => p.cons, best: 'max', prompt: 'Whose taste is the most loyal? (Their recent top artists overlap most with their year.)', fmt: v => `${pct(v)} overlap` },
  { id: 'explorer', get: p => p.cons, best: 'min', prompt: 'Who’s been discovering the most new artists lately?', fmt: v => `${pct(v)} overlap with their year` },
  { id: 'explicit', get: p => p.lib?.exp, best: 'max', prompt: 'Whose liked songs are the most explicit?', fmt: pct },
  { id: 'era', get: p => p.era?.m, best: 'min', prompt: 'Whose top songs of the last 6 months are the oldest?', fmt: v => `median year ${v}` },
  { id: 'since', get: p => (p.lib?.since ? +p.lib.since.replace('-', '') : null), best: 'min', prompt: 'Who has been liking songs on Spotify the longest?', fmt: v => `since ${sinceLabel(`${String(v).slice(0, 4)}-${String(v).slice(4)}`)}` },
  { id: 'oldest', get: p => p.lib?.oldest?.[3], best: 'min', prompt: 'Who has the oldest song in their liked songs?', fmt: String, track: p => p.lib.oldest, play: 'reveal' },
  { id: 'longest', get: p => p.lib?.longest?.[4], best: 'max', prompt: 'Who has liked the longest song?', fmt: mmss, track: p => p.lib.longest, play: 'reveal' },
  { id: 'repeat', get: p => p.rec?.rep?.[4], best: 'max', prompt: 'Who played one song the most times in their last 50 plays?', fmt: v => `${v} plays`, track: p => p.rec.rep, play: 'reveal' },
];

function headToHead(P) {
  const out = [];
  if (P.length < 2) return out;

  for (const m of METRICS) {
    const have = P.filter(p => m.get(p) != null);
    if (have.length < 2) continue;
    const sorted = [...have].sort((a, b) => (m.best === 'max' ? m.get(b) - m.get(a) : m.get(a) - m.get(b)));
    if (m.get(sorted[0]) === m.get(sorted[1])) continue; // tie: no clean answer
    const win = sorted[0];
    let fact = sorted.map(p => `${p.name}: ${m.fmt(m.get(p))}`).join(' · ');
    const track = m.track?.(win);
    if (track) fact = `${song(track)}${m.id === 'oldest' ? ` (${track[3]})` : ''}. ${fact}`;
    out.push(Q('m:' + m.id, 'Head to head', m.prompt, win.name, pickN(have.filter(p => p !== win).map(p => p.name), 3), fact,
      track ? { track, play: m.play } : {}));
  }

  for (const p of P) {
    // Whose #1 artist is X?
    for (const r of ['s', 'm', 'l']) {
      const a = p.ta[r]?.[0];
      if (!a || others(P, p).some(o => o.ta[r]?.[0] === a)) continue;
      const alsoHave = others(P, p).filter(o => o.ta[r]?.includes(a)).map(o => `${o.name} has them at #${o.ta[r].indexOf(a) + 1}`);
      out.push(Q('who:topArtist', 'Head to head', `Whose #1 artist of the ${RANGE[r]} is ${a}?`, p.name, otherNames(P, p),
        `${a} is ${p.name}’s #1.${alsoHave.length ? ' ' + alsoHave.join(', ') + '.' : ''}`));
    }
    // Whose #1 song is this? (music plays during the question)
    for (const r of ['s', 'm']) {
      const t = p.tt[r]?.[0];
      if (!t || others(P, p).some(o => o.tt[r]?.[0]?.[0] === t[0])) continue;
      out.push(Q('who:topTrack', 'Head to head', `Whose #1 song of the ${RANGE[r]} is ${song(t)}?`, p.name, otherNames(P, p),
        `It’s ${p.name}’s most-played song of the ${RANGE[r]}.`, { track: t, play: 'ask' }));
    }
    // Who had this on repeat?
    const rep = p.rec?.rep;
    if (rep && rep[4] >= 3) {
      out.push(Q('who:repeat', 'Head to head', `Who recently played ${song(rep)} ${rep[4]} times?`, p.name, otherNames(P, p),
        `${p.name} played it ${rep[4]} times in their last ${p.rec.n} plays.`, { track: rep, play: 'ask' }));
    }
    // Whose top genre?
    const g = p.g?.[0];
    if (g && !others(P, p).some(o => o.g?.[0] === g)) {
      out.push(Q('who:genre', 'Head to head', `Whose top genre right now is ${g}?`, p.name, otherNames(P, p), `${g} leads ${p.name}’s genres, followed by ${p.g.slice(1, 3).join(' and ') || 'nothing close'}.`));
    }
    // Whose most-liked artist?
    const la = p.lib?.top?.[0];
    if (la && !others(P, p).some(o => o.lib?.top?.[0]?.[0] === la[0])) {
      out.push(Q('who:libArtist', 'Head to head', `Who has liked more songs by ${la[0]} than by any other artist?`, p.name, otherNames(P, p), `${p.name} has liked ${la[1]} songs by ${la[0]}.`));
    }
  }

  // Shared artists between pairs
  const allArtists = p => uniq([...(p.ta.s || []), ...(p.ta.m || []), ...(p.ta.l || [])]);
  for (let i = 0; i < P.length; i++) for (let j = i + 1; j < P.length; j++) {
    const a = P[i], b = P[j], A = allArtists(a), B = allArtists(b);
    const common = A.filter(x => B.includes(x));
    if (!common.length) continue;
    const only = [...A.filter(x => !B.includes(x)), ...B.filter(x => !A.includes(x))];
    out.push(Q('shared', 'Head to head', `Which of these artists is in both ${a.name}’s and ${b.name}’s top artists?`, common[0], pickN(only, 3),
      `They share ${common.length} top artist${common.length > 1 ? 's' : ''}: ${common.slice(0, 6).join(', ')}${common.length > 6 ? '…' : ''}.`));
  }
  if (P.length >= 3) {
    const everyone = P.map(allArtists).reduce((acc, s) => acc.filter(x => s.includes(x)));
    if (everyone.length) {
      const pool = uniq(P.flatMap(allArtists)).filter(x => !everyone.includes(x));
      out.push(Q('everyone', 'Head to head', 'Which artist is in everyone’s top artists?', everyone[0], pickN(pool, 3),
        `${everyone.join(', ')} ${everyone.length > 1 ? 'are' : 'is'} in all ${P.length} players’ lists.`));
    }
  }
  return out;
}

// ---------- questions about one person ----------
function aboutOne(P, p) {
  const out = [];
  const about = `About ${p.name}`;
  const n = p.name;

  const a1 = p.ta.l?.[0];
  if (a1) out.push(Q('one:topArtist', about, `Which of these is ${n}’s #1 artist of the last 12 months?`, a1, pickN(p.ta.l.slice(3, 20), 3),
    `${n}’s top three: ${p.ta.l.slice(0, 3).join(', ')}.`));

  const t1 = p.tt.s?.[0];
  if (t1 && p.tt.s.length > 4) out.push(Q('one:topTrack', about, `Which of these is ${n}’s most-played song of the last 4 weeks?`, songOpt(t1), pickN(p.tt.s.slice(3), 3).map(songOpt),
    `${song(t1)} is ${n}’s #1 right now.`, { track: t1, play: 'reveal' }));

  if (p.lib) {
    const L = p.lib;
    const nv = L.n;
    out.push(Q('one:liked', about, `About how many liked songs does ${n} have?`, fmtN(nv), [0.4, 1.7, 2.8].map(f => fmtN(nice(nv * f))),
      `${fmtN(nv)} liked songs${L.since ? `, since ${sinceLabel(L.since)}` : ''}.`, { order: 'num' }));

    if (L.top?.length > 3) out.push(Q('one:libArtist', about, `Which artist has ${n} liked the most songs by?`, L.top[0][0], pickN(L.top.slice(2).map(x => x[0]), 3),
      `${L.top[0][0]}, with ${L.top[0][1]} liked songs. Runner-up: ${L.top[1][0]} (${L.top[1][1]}).`));

    if (L.dec?.length > 1) {
      const top = [...L.dec].sort((a, b) => b[1] - a[1])[0];
      const decs = [top[0] - 30, top[0] - 20, top[0] - 10, top[0] + 10].filter(d => d >= 1950 && d <= 2020);
      out.push(Q('one:decade', about, `Which decade does most of ${n}’s liked music come from?`, `${top[0]}s`, pickN(decs, 3).map(d => `${d}s`),
        `${pct(top[1])} of ${n}’s liked songs are from the ${top[0]}s.`, { order: 'num' }));
    }

    if (L.day) {
      const i = L.day.indexOf(Math.max(...L.day));
      out.push(Q('one:daypart', about, `When does ${n} like the most songs?`, DAYPARTS[i], DAYPARTS.filter((_, k) => k !== i),
        DAYPARTS.map((d, k) => `${d.split(' (')[0]} ${pct(L.day[k])}`).join(' · '), { order: DAYPARTS }));
    }

    const o = L.oldest;
    if (o?.[3]) {
      const y = o[3];
      const opts = [y + 9, y + 18, y - 7, y + 27].filter(v => v >= 1920 && v <= new Date().getFullYear());
      out.push(Q('one:oldest', about, `What year is the oldest song in ${n}’s liked songs from?`, y, opts.slice(0, 3),
        `${song(o)}, from ${y}.`, { order: 'num', track: o, play: 'reveal' }));
    }

    if (L.fresh != null) {
      const f = Math.round(L.fresh * 10) * 10;
      const opts = [f - 40, f - 20, f + 20, f + 40].filter(v => v >= 0 && v <= 100);
      out.push(Q('one:fresh', about, `Roughly what share of ${n}’s liked songs were liked within a year of their release?`, `${f}%`, pickN(opts, 3).map(v => `${v}%`),
        `${pct(L.fresh)} of ${n}’s likes were brand-new songs.`, { order: 'num' }));
    }
  }

  const rep = p.rec?.rep;
  const recentTracks = (p.tt.s || []).filter(t => !rep || t[0] !== rep[0]);
  if (rep && rep[4] >= 2 && recentTracks.length >= 3) {
    out.push(Q('one:repeat', about, `Which song has ${n} had on repeat lately?`, songOpt(rep), pickN(recentTracks, 3).map(songOpt),
      `${n} played ${song(rep)} ${rep[4]} times in their last ${p.rec.n} plays.`, { track: rep, play: 'reveal' }));
  }

  const g = p.g?.[0];
  if (g) {
    const truth = Math.random() < 0.5;
    const fakePool = uniq([...others(P, p).flatMap(o => o.g || []), ...FALLBACK_GENRES]).filter(x => !(p.g || []).includes(x));
    const shown = truth ? g : pickN(fakePool, 1)[0];
    if (shown) out.push(Q('one:genreTF', about, `True or false: ${n}’s top genre is ${shown}.`, truth ? 'True' : 'False', [truth ? 'False' : 'True'],
      `${n}’s top genres: ${p.g.slice(0, 3).join(', ')}.`, { order: ['True', 'False'] }));
  }

  const era = p.era?.m;
  if (era) out.push(Q('one:era', about, `What’s the median release year of ${n}’s top songs of the last 6 months?`, era, [era - 12, era - 6, era + 4].filter(y => y <= new Date().getFullYear()),
    `Half of ${n}’s top songs came out before ${era}, half after.`, { order: 'num' }));

  return out;
}

export function buildGame(P, n) {
  const pool = shuffle([...headToHead(P), ...P.flatMap(p => aboutOne(P, p))].filter(Boolean));
  const chosen = [], perType = {}, cap = Math.max(1, Math.ceil(n / 10));
  const songs = new Set();
  const take = q => {
    if (q.track && songs.has(q.track[0])) return; // don't reuse a song across questions
    if (q.track) songs.add(q.track[0]);
    chosen.push(q); perType[q.type] = (perType[q.type] || 0) + 1;
  };
  // Some music early on, then variety, then fill.
  for (const q of pool) if (chosen.length < Math.ceil(n / 4) && playable(q.track) && !perType[q.type]) take(q);
  for (const pass of [0, 1, 2, 3]) {
    for (const q of pool) {
      if (chosen.length >= n) break;
      if (chosen.includes(q)) continue;
      if (pass < 3 && (perType[q.type] || 0) >= cap * (pass + 1)) continue;
      if (pass < 2 && chosen.length && chosen[chosen.length - 1].about === q.about && P.length > 1) continue;
      take(q);
    }
  }
  return shuffle(chosen);
}

// ---------- state ----------
let players = (() => { try { return JSON.parse(localStorage.getItem(LS)) || []; } catch { return []; } })();
const savePlayers = () => localStorage.setItem(LS, JSON.stringify(players));
let game = null; // { qs, i, revealed, answers: [{ playerName: optionIndex }], open }
let qCount = 10;
let ctx, root;

function addProfile(p) {
  let name = p.name, k = 2;
  const existing = players.findIndex(x => x.name === p.name && x.at === p.at);
  if (existing >= 0) return 'dupe';
  while (players.some(x => x.name === name)) name = `${p.name} (${k++})`;
  players.push({ ...p, name });
  savePlayers();
  return 'ok';
}

// ---------- views ----------
export function renderTrivia(el, context) {
  root = el; ctx = context;
  if (game) return game.i >= game.qs.length ? renderEnd() : renderQuestion();
  renderLobby();
}

function renderLobby(msg = '') {
  const local = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  root.innerHTML = `
  <div class="hero"><h2>Listening trivia</h2>
    <p>Collect share codes from friends, then play a quiz built from everyone’s listening. Some questions play a song preview.</p></div>
  <div class="grid2">
    <section class="card">
      <div class="card-head"><div><h3>1. Invite friends</h3></div></div>
      <p>Send them this link: <code>${esc(ctx.shareUrl)}</code> <button class="linkbtn" id="copyInvite">Copy</button></p>
      <p class="note">They log in with Spotify, check what gets shared, and send you back a share code. Before they log in, add each friend’s Spotify email under <b>User Management</b> in your Spotify developer app (up to 5 people).</p>
      ${local ? '<p class="note"><b>Heads up:</b> this link only works on your own computer. Friends need the app hosted online (see the README).</p>' : ''}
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
      <div class="player"><div class="pname">${esc(p.name)}${p.demo ? ' <span class="chip">demo</span>' : ''}</div>
        <div class="pmeta">${p.ta.m?.[0] ? `#1: ${esc(p.ta.m[0])}` : ''}${p.lib ? ` · ${fmtN(p.lib.n)} liked` : ''}</div>
        <button class="linkbtn rm" data-i="${i}" aria-label="Remove ${esc(p.name)}">Remove</button></div>`).join('')}</div>`
      : '<div class="empty">No players yet. Add share codes above.</div>'}
  </section>
  <section class="card">
    <div class="card-head"><div><h3>3. Play</h3>
      <div class="sub">${players.length === 1 ? 'With one player, every question is about them. Add more people for head-to-head questions.' : 'A mix of head-to-head questions and questions about each person.'}</div></div></div>
    <div style="display:flex;gap:16px;align-items:center;flex-wrap:wrap">
      <div class="seg" style="margin:0" role="group" aria-label="Number of questions">
        ${[10, 15, 20].map(k => `<button data-n="${k}" aria-pressed="${k === qCount}">${k} questions</button>`).join('')}
      </div>
      <button class="primary" id="start" ${players.length ? '' : 'disabled'}>Start game</button>
    </div>
  </section>`;

  const $ = id => document.getElementById(id);
  $('copyInvite').onclick = e => { navigator.clipboard?.writeText(ctx.shareUrl); e.target.textContent = 'Copied'; };
  $('addCodes').onclick = async () => {
    const text = $('codes').value;
    const codes = findCodes(text);
    if (!codes.length) return renderLobby(`<p class="error" style="margin-top:12px">No share codes found. They start with <code>WL1.</code></p>`);
    const res = [];
    for (const c of codes) {
      try { const p = await decodeProfile(c); res.push(addProfile(p) === 'dupe' ? `${esc(p.name)} was already added.` : `Added ${esc(p.name)}.`); }
      catch (e) { res.push(esc(e.message)); }
    }
    renderLobby(`<p class="note" style="margin-top:12px">${res.join('<br>')}</p>`);
  };
  if ($('addMe')) $('addMe').onclick = async () => { const p = await ctx.selfProfile(); renderLobby(`<p class="note" style="margin-top:12px">${addProfile(p) === 'dupe' ? 'You’re already in.' : `Added ${esc(p.name)}.`}</p>`); };
  $('addDemo').onclick = () => { ctx.demoProfiles().forEach(p => addProfile({ ...p, demo: true })); renderLobby(); };
  $('clearPlayers')?.addEventListener('click', () => { players = []; savePlayers(); renderLobby(); });
  root.querySelectorAll('.rm').forEach(b => b.onclick = () => { players.splice(+b.dataset.i, 1); savePlayers(); renderLobby(); });
  root.querySelectorAll('[data-n]').forEach(b => b.onclick = () => { qCount = +b.dataset.n; renderLobby(msg); });
  $('start').onclick = () => {
    game = newGame();
    if (!game.qs.length) { game = null; return renderLobby('<p class="error" style="margin-top:12px">Not enough data to make questions yet.</p>'); }
    renderQuestion();
  };
}

const embed = t => `<div class="embed"><iframe title="Song preview" src="https://open.spotify.com/embed/track/${encodeURIComponent(t[0])}?theme=0" width="100%" height="80" frameborder="0" allow="autoplay; clipboard-write; encrypted-media; fullscreen; picture-in-picture" loading="lazy"></iframe></div>`;

const LETTERS = 'ABCD';
function newGame() {
  const qs = buildGame(players, qCount);
  return { qs, i: 0, revealed: false, answers: qs.map(() => ({})), open: {} };
}

// One point for every correct, revealed answer.
function scores() {
  const s = Object.fromEntries(players.map(p => [p.name, 0]));
  game.qs.forEach((q, j) => {
    if (j > game.i || (j === game.i && !game.revealed)) return;
    for (const [n, a] of Object.entries(game.answers[j])) if (a === q.answer && n in s) s[n]++;
  });
  return Object.entries(s).sort((a, b) => b[1] - a[1]);
}
const scoreboardHtml = () => `<div class="sb">${scores().map(([n, v]) => `<div class="sb-row"><span>${esc(n)}</span><b class="num">${v}</b></div>`).join('')}</div>`;

function answerRow(p, q, A, R) {
  const a = A[p.name], n = esc(p.name);
  if (R) {
    const ok = a === q.answer;
    return `<div class="ans-row"><span class="ans-name">${n}</span>
      <span class="ans-res ${a == null ? 'none' : ok ? 'ok' : 'bad'}">${a == null ? 'No answer' : `${ok ? '✓' : '✗'} ${LETTERS[a]}${ok ? ' · +1' : ''}`}</span></div>`;
  }
  if (a != null && !game.open[p.name]) {
    return `<div class="ans-row"><span class="ans-name">${n}</span><span class="ans-locked">Locked in</span>
      <button class="linkbtn" data-change="${n}">Change</button></div>`;
  }
  return `<div class="ans-row"><span class="ans-name">${n}</span><span class="ans-btns">${q.options.map((_, i) =>
    `<button class="ans-btn" data-p="${n}" data-a="${i}" aria-label="${n} answers ${LETTERS[i]}">${LETTERS[i]}</button>`).join('')}</span></div>`;
}

function renderQuestion() {
  const q = game.qs[game.i];
  root.innerHTML = `
  <div class="game" id="game">
    <section class="card qcard">
      <div class="q-meta"><span>Question ${game.i + 1} of ${game.qs.length}</span><span class="chip">${esc(q.about)}</span>${playable(q.track) && q.play === 'ask' ? '<span class="chip">♪ press play</span>' : ''}</div>
      <h2 class="q-prompt">${esc(q.prompt)}</h2>
      <div id="embedSlot">${playable(q.track) && q.play === 'ask' ? embed(q.track) : ''}</div>
      <div id="opts"></div>
      <div id="factSlot"></div>
      <div class="answers" id="answers"></div>
      <div id="actions"></div>
    </section>
    <aside class="card">
      <div class="card-head"><div><h3>Scores</h3><div class="sub">One point per correct answer</div></div></div>
      <div id="sb"></div>
      <button class="linkbtn" id="quit" style="margin-top:14px">End game</button>
    </aside>
  </div>`;
  document.getElementById('game').addEventListener('click', onGameClick);
  updateQuestion();
}

// Re-renders everything except the song player, so music keeps playing while answers are locked in.
function updateQuestion() {
  const q = game.qs[game.i], A = game.answers[game.i], R = game.revealed;
  const $ = id => document.getElementById(id);
  $('opts').innerHTML = `<div class="q-opts ${q.options.length === 2 ? 'two' : ''}">${q.options.map((o, i) =>
    `<div class="opt ${R ? (i === q.answer ? 'correct' : 'dim') : ''}"><span class="letter">${R && i === q.answer ? '✓' : LETTERS[i]}</span>${esc(o)}</div>`).join('')}</div>`;
  $('factSlot').innerHTML = R ? `<div class="q-fact"><b>${LETTERS[q.answer]}. ${esc(q.options[q.answer])}.</b> ${esc(q.fact)}</div>` : '';
  if (R && playable(q.track) && q.play === 'reveal' && !$('embedSlot').innerHTML) $('embedSlot').innerHTML = embed(q.track);
  const answered = Object.keys(A).length;
  const right = players.filter(p => A[p.name] === q.answer).length;
  $('answers').innerHTML = `<div class="note ans-head">${R
    ? `${right} of ${players.length} got it right`
    : `Lock in everyone’s answers · ${answered} of ${players.length} in`}</div>${players.map(p => answerRow(p, q, A, R)).join('')}`;
  $('actions').innerHTML = R
    ? `<button class="primary" id="next">${game.i + 1 < game.qs.length ? 'Next question' : 'See final scores'}</button>`
    : `<button class="primary" id="reveal">${answered === players.length ? 'Reveal answer' : `Reveal answer (${players.length - answered} still to answer)`}</button>`;
  $('sb').innerHTML = scoreboardHtml();
}

function onGameClick(e) {
  const b = e.target.closest('button');
  if (!b) return;
  const A = game.answers[game.i];
  if (b.dataset.a != null && !game.revealed) {
    A[b.dataset.p] = +b.dataset.a;
    delete game.open[b.dataset.p];
  } else if (b.dataset.change != null && !game.revealed) {
    game.open[b.dataset.change] = true;
  } else if (b.id === 'reveal') {
    game.revealed = true;
  } else if (b.id === 'next') {
    game.i++; game.revealed = false; game.open = {};
    if (game.i >= game.qs.length) renderEnd(); else renderQuestion();
    scrollTo(0, 0);
    return;
  } else if (b.id === 'quit') {
    if (game.revealed) game.i++;
    game.qs = game.qs.slice(0, game.i);
    renderEnd();
    return;
  } else return;
  updateQuestion();
}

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
      <button class="ghost" id="lobby">Back to players</button>
    </div>
  </section>`;
  document.getElementById('again').onclick = () => {
    game = newGame();
    renderQuestion();
  };
  document.getElementById('lobby').onclick = () => { game = null; renderLobby(); };
}
