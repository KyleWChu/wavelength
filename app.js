import { columnChart, hBars, heatmap, esc, tt } from './charts.js';
import { makeDemoData } from './demo.js';
import { CLIENT_ID } from './config.js';
import { buildProfile, encodeProfile } from './share.js';
import { renderTrivia } from './trivia.js';

// Spotify rejects "localhost" redirect URIs; use the loopback IP instead.
if (location.hostname === 'localhost') location.replace(location.href.replace('//localhost', '//127.0.0.1'));

const SCOPES = 'user-top-read user-read-recently-played user-library-read user-read-private';
// Works at the site root or under a subpath (e.g. GitHub Pages /repo/).
const BASE = location.origin + location.pathname.replace(/[^/]*$/, '');
const REDIRECT_URI = BASE;
const clientId = () => CLIENT_ID || localStorage.getItem('wl_client_id') || '';
const LIKED_CAP = 5000;
const RANGES = { short_term: 'Last 4 weeks', medium_term: 'Last 6 months', long_term: 'Last 12 months' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const $app = document.getElementById('app');
const state = { data: null, A: null, range: 'medium_term', demo: false, allArtists: false, allTracks: false };

// ---------- helpers ----------
const fmtN = n => (n ?? 0).toLocaleString();
const pct = x => (x == null || isNaN(x) ? '—' : Math.round(x * 100) + '%');
const mmss = ms => { const s = Math.round((ms || 0) / 1000); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const sleep = ms => new Promise(r => setTimeout(r, ms));
const sum = a => a.reduce((x, y) => x + y, 0);
const mean = a => (a.length ? sum(a) / a.length : null);
const median = a => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y), h = s.length >> 1; return s.length % 2 ? s[h] : (s[h - 1] + s[h]) / 2; };
const monthName = d => `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
const hourLabel = h => (h % 12 || 12) + (h < 12 ? 'am' : 'pm');
const artistNames = t => (t.artists || []).map(a => a.name).join(', ');
const plural = (n, w) => `${fmtN(n)} ${w}${n === 1 ? '' : 's'}`;
function ago(d) {
  const s = (Date.now() - d) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + 'm ago';
  if (s < 86400) return Math.floor(s / 3600) + 'h ago';
  return Math.floor(s / 86400) + 'd ago';
}
function pickImg(images, size = 160) {
  if (!images?.length) return null;
  const sorted = [...images].sort((a, b) => (a.width || 0) - (b.width || 0));
  return (sorted.find(i => (i.width || 0) >= size) || sorted[sorted.length - 1]).url;
}
function pic(images, name, size) {
  const url = pickImg(images, size);
  if (url) return `<img src="${esc(url)}" alt="" loading="lazy">`;
  const initials = String(name || '?').split(/\s+/).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  return `<div class="ph">${esc(initials)}</div>`;
}
function relDate(t) {
  const s = t?.album?.release_date;
  if (!s) return null;
  const [y, m = '7', d = '1'] = s.split('-');
  if (+y < 1900) return null;
  const dt = new Date(+y, +m - 1, +d);
  return isNaN(dt) ? null : dt;
}
function decades(years) {
  if (!years.length) return [];
  const c = new Map();
  for (const y of years) { const d = Math.floor(y / 10) * 10; c.set(d, (c.get(d) || 0) + 1); }
  const lo = Math.min(...c.keys()), hi = Math.max(...c.keys()), out = [];
  for (let d = lo; d <= hi; d += 10) out.push({ decade: d, value: c.get(d) || 0, share: (c.get(d) || 0) / years.length });
  return out;
}

// ---------- auth (Authorization Code + PKCE, no server needed) ----------
class AuthError extends Error {}
const getTokens = () => { try { return JSON.parse(localStorage.getItem('wl_tokens')); } catch { return null; } };
const clearTokens = () => localStorage.removeItem('wl_tokens');

function rand(n) {
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(n)), b => chars[b % chars.length]).join('');
}
async function challenge(v) {
  const h = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(v));
  return btoa(String.fromCharCode(...new Uint8Array(h))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
async function login(clientId) {
  if (!CLIENT_ID) localStorage.setItem('wl_client_id', clientId);
  localStorage.setItem('wl_after', location.hash);
  const verifier = rand(64), st = rand(16);
  localStorage.setItem('wl_verifier', verifier);
  localStorage.setItem('wl_state', st);
  const q = new URLSearchParams({
    response_type: 'code', client_id: clientId, scope: SCOPES, redirect_uri: REDIRECT_URI,
    code_challenge_method: 'S256', code_challenge: await challenge(verifier), state: st,
  });
  location.assign('https://accounts.spotify.com/authorize?' + q);
}
async function tokenRequest(params) {
  const r = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(j.error_description || j.error || `Token request failed (${r.status})`);
  const old = getTokens() || {};
  localStorage.setItem('wl_tokens', JSON.stringify({
    access_token: j.access_token, refresh_token: j.refresh_token || old.refresh_token,
    expires_at: Date.now() + (j.expires_in - 60) * 1000,
  }));
}
async function exchangeCode(code, st) {
  if (st !== localStorage.getItem('wl_state')) throw new Error('Login state did not match. Please try again.');
  await tokenRequest({
    client_id: clientId(), grant_type: 'authorization_code', code,
    redirect_uri: REDIRECT_URI, code_verifier: localStorage.getItem('wl_verifier'),
  });
  localStorage.removeItem('wl_verifier');
  localStorage.removeItem('wl_state');
}
async function refreshToken() {
  const t = getTokens();
  if (!t?.refresh_token) throw new AuthError('Please log in.');
  try {
    await tokenRequest({ grant_type: 'refresh_token', refresh_token: t.refresh_token, client_id: clientId() });
  } catch {
    clearTokens();
    throw new AuthError('Your session expired. Please log in again.');
  }
}
async function api(path, tries = 0) {
  let t = getTokens();
  if (!t) throw new AuthError('Please log in.');
  if (Date.now() > t.expires_at) { await refreshToken(); t = getTokens(); }
  const url = path.startsWith('http') ? path : 'https://api.spotify.com/v1' + path;
  const r = await fetch(url, { headers: { Authorization: 'Bearer ' + t.access_token } });
  if (r.status === 401 && tries < 1) { await refreshToken(); return api(path, tries + 1); }
  if (r.status === 429 && tries < 6) {
    const wait = +(r.headers.get('Retry-After') || 3);
    await sleep(Math.min(wait, 30) * 1000);
    return api(path, tries + 1);
  }
  if (r.status === 403) {
    throw new Error('Spotify refused access (403). If you are not the owner of the Spotify developer app, ask the owner to add your account under User Management. Development-mode apps also need the owner to have Premium.');
  }
  if (!r.ok) throw new Error(`Spotify API error ${r.status} on ${path.split('?')[0]}`);
  return r.json();
}

// ---------- data loading ----------
async function fetchAll(progress) {
  progress('Reading your profile…');
  const me = await api('/me');
  progress('Fetching your top artists and tracks…');
  const top = { artists: {}, tracks: {} };
  await Promise.all(Object.keys(RANGES).flatMap(r => [
    api(`/me/top/artists?time_range=${r}&limit=50`).then(j => { top.artists[r] = j.items || []; }),
    api(`/me/top/tracks?time_range=${r}&limit=50`).then(j => { top.tracks[r] = j.items || []; }),
  ]));
  progress('Fetching recently played…');
  let recent = [];
  try { recent = (await api('/me/player/recently-played?limit=50')).items || []; } catch (e) { if (e instanceof AuthError) throw e; console.warn(e); }

  const liked = [];
  let likedTotal = 0, url = '/me/tracks?limit=50';
  try {
    while (url && liked.length < LIKED_CAP) {
      const j = await api(url);
      likedTotal = j.total;
      liked.push(...(j.items || []).filter(i => i.track));
      url = j.next;
      progress(`Reading your liked songs… ${fmtN(liked.length)} of ${fmtN(Math.min(likedTotal, LIKED_CAP))}`, liked.length / Math.max(1, Math.min(likedTotal, LIKED_CAP)));
    }
  } catch (e) { if (e instanceof AuthError) throw e; console.warn(e); }
  return { me, top, recent, liked, likedTotal, fetchedAt: Date.now() };
}

// ---------- analysis ----------
export function analyze(D) {
  const A = {};
  const liked = D.liked.map(i => ({ t: i.track, added: new Date(i.added_at), rel: relDate(i.track) }));
  A.likedCount = D.likedTotal || liked.length;
  A.likedAnalysed = liked.length;

  if (liked.length) {
    // Library growth by month
    const byMonth = new Map();
    let lo = Infinity, hi = -Infinity;
    for (const l of liked) {
      const k = l.added.getFullYear() * 12 + l.added.getMonth();
      byMonth.set(k, (byMonth.get(k) || 0) + 1);
      lo = Math.min(lo, k); hi = Math.max(hi, k);
    }
    A.months = [];
    for (let k = lo; k <= hi; k++) A.months.push({ y: Math.floor(k / 12), m: k % 12, value: byMonth.get(k) || 0 });
    A.busiestMonth = A.months.reduce((a, b) => (b.value > a.value ? b : a));
    A.firstLiked = liked.reduce((a, b) => (b.added < a.added ? b : a)).added;

    // When you save music (weekday x hour, local time)
    A.saveHeat = Array.from({ length: 7 }, () => Array(24).fill(0));
    for (const l of liked) A.saveHeat[(l.added.getDay() + 6) % 7][l.added.getHours()]++;

    // Release eras of the library
    const withRel = liked.filter(l => l.rel);
    A.likedDecades = decades(withRel.map(l => l.rel.getFullYear()));
    A.likedMedianYear = withRel.length ? Math.round(median(withRel.map(l => l.rel.getFullYear()))) : null;
    const ages = withRel.map(l => (l.added - l.rel) / 864e5);
    A.freshRate = ages.length ? ages.filter(a => a <= 365).length / ages.length : null;
    A.medianAgeAtSave = ages.length ? median(ages) / 365.25 : null;
    A.oldest = withRel.length ? withRel.reduce((a, b) => (b.rel < a.rel ? b : a)) : null;

    // Artists in the library
    const credited = new Map(), primary = new Map();
    for (const l of liked) {
      (l.t.artists || []).forEach((ar, i) => {
        const k = ar.id || ar.name;
        const e = credited.get(k) || { name: ar.name, n: 0 };
        e.n++; credited.set(k, e);
        if (i === 0) primary.set(k, (primary.get(k) || 0) + 1);
      });
    }
    A.libArtists = [...credited.values()].sort((a, b) => b.n - a.n);
    A.uniqueArtists = credited.size;
    A.top10Share = sum([...primary.values()].sort((a, b) => b - a).slice(0, 10)) / liked.length;
    A.oneHitShare = [...credited.values()].filter(a => a.n === 1).length / credited.size;

    // Character of the library
    const durs = liked.map(l => l.t.duration_ms).filter(Boolean);
    A.avgDur = mean(durs);
    A.totalHours = sum(durs) / 3.6e6;
    A.longest = liked.reduce((a, b) => ((b.t.duration_ms || 0) > (a.t.duration_ms || 0) ? b : a));
    A.explicitRate = liked.filter(l => l.t.explicit).length / liked.length;
    const types = new Map();
    for (const l of liked) { const k = l.t.album?.album_type || 'unknown'; types.set(k, (types.get(k) || 0) + 1); }
    A.albumTypes = [...types].map(([k, v]) => ({ label: k[0].toUpperCase() + k.slice(1), value: v })).sort((a, b) => b.value - a.value);
  }

  // Per time range
  A.ranges = {};
  for (const r of Object.keys(RANGES)) {
    const arts = D.top.artists[r] || [], trks = D.top.tracks[r] || [];
    const g = new Map();
    arts.forEach((a, i) => (a.genres || []).forEach(x => {
      const e = g.get(x) || { label: x, value: 0, artists: [] };
      e.value += 50 - i; e.artists.push(a.name); g.set(x, e);
    }));
    const years = trks.map(t => relDate(t)?.getFullYear()).filter(Boolean);
    const pops = trks.map(t => t.popularity).filter(p => typeof p === 'number');
    A.ranges[r] = {
      artists: arts, tracks: trks,
      genres: [...g.values()].sort((a, b) => b.value - a.value).slice(0, 12),
      eraDecades: decades(years),
      medianYear: years.length ? Math.round(median(years)) : null,
      avgDur: mean(trks.map(t => t.duration_ms).filter(Boolean)),
      popularity: pops.length ? mean(pops) : null,
    };
  }

  // Taste drift: compare short- vs long-term top artists
  const ids = r => (D.top.artists[r] || []).map(a => a.id);
  const S = ids('short_term'), M = ids('medium_term'), L = ids('long_term');
  const byId = new Map();
  Object.values(D.top.artists).flat().forEach(a => byId.set(a.id, a));
  A.staples = L.filter(id => S.includes(id) && M.includes(id))
    .map(id => ({ a: byId.get(id), from: L.indexOf(id) + 1, to: S.indexOf(id) + 1 }))
    .sort((x, y) => (x.from + x.to) - (y.from + y.to)).slice(0, 8);
  A.rising = S.filter(id => !L.includes(id)).slice(0, 8).map(id => ({ a: byId.get(id), to: S.indexOf(id) + 1 }));
  A.fading = L.filter(id => !S.includes(id)).slice(0, 8).map(id => ({ a: byId.get(id), from: L.indexOf(id) + 1 }));
  A.consistency = S.length && L.length ? S.filter(id => L.includes(id)).length / Math.min(S.length, L.length) : null;

  // Recently played
  const rec = D.recent.map(i => ({ t: i.track, at: new Date(i.played_at) })).sort((a, b) => b.at - a.at);
  A.recent = rec;
  A.recentHours = Array(24).fill(0);
  rec.forEach(p => A.recentHours[p.at.getHours()]++);
  A.recentMinutes = sum(rec.map(p => p.t.duration_ms || 0)) / 6e4;
  const plays = new Map();
  rec.forEach(p => { const e = plays.get(p.t.id) || { t: p.t, n: 0 }; e.n++; plays.set(p.t.id, e); });
  A.repeats = [...plays.values()].filter(e => e.n > 1).sort((a, b) => b.n - a.n);
  A.recentArtists = new Set(rec.flatMap(p => (p.t.artists || []).map(a => a.name))).size;

  // A one-line listener profile
  const t1 = A.freshRate == null ? null
    : A.freshRate >= 0.45 ? ['new-music hunter', 'you tend to save songs within a year of release']
    : A.medianAgeAtSave >= 8 ? ['crate digger', 'most of what you save is years older than the day you found it']
    : ['era-hopper', 'you mix fresh releases with older catalogue'];
  const t2 = A.consistency == null ? null
    : A.consistency >= 0.6 ? ['loyalist', 'this month’s favourites are mostly long-time favourites']
    : A.consistency <= 0.3 ? ['explorer', 'your recent favourites barely overlap with your year']
    : ['steady wanderer', 'about half of your recent favourites are long-time ones'];
  A.profile = [t1, t2].filter(Boolean);
  return A;
}

// ---------- screens ----------
function showSetup(err = '') {
  const cid = clientId();
  const forShare = location.hash === '#/share';
  $app.innerHTML = `
  <main class="center"><div class="setup-card">
    <h1 class="brand">Wave<span>length</span></h1>
    <p class="lede">${forShare
      ? 'Log in with Spotify to make your share code for the trivia game. You’ll see exactly what gets shared before you send anything.'
      : 'Log in with Spotify to see your top artists, how your taste is shifting, when you listen and what your library says about you.'}</p>
    ${err ? `<div class="error">${esc(err)}</div>` : ''}
    ${CLIENT_ID ? `
      <button class="primary" id="login">Log in with Spotify</button>
      <p class="fine">This app is in Spotify’s development mode, so the person running it has to add your Spotify email to it before you can log in. If Spotify says you’re not registered, ask them to add you. Your data goes straight from Spotify to this browser tab; nothing is stored on a server.</p>`
    : `
    <ol class="steps">
      <li>Open the <a href="https://developer.spotify.com/dashboard" target="_blank" rel="noopener">Spotify developer dashboard</a> and create an app (any name and description). Under <b>Which API/SDKs</b>, tick <b>Web API</b>.</li>
      <li>Add this exact Redirect URI: <code>${esc(REDIRECT_URI)}</code> <button class="linkbtn" id="copy">Copy</button></li>
      <li>Paste the app’s <b>Client ID</b> below. It is not a secret and is stored only in this browser.</li>
    </ol>
    <label class="field">Client ID<input id="cid" value="${esc(cid)}" placeholder="e.g. 3f9c…" autocomplete="off" spellcheck="false"></label>
    <button class="primary" id="login" ${cid ? '' : 'disabled'}>Log in with Spotify</button>
    <p class="fine">Development-mode Spotify apps need the app owner to have Premium. To let someone else use it, add their Spotify email under the app’s <b>User Management</b> (up to 5 people). Your data goes straight from Spotify to this browser tab; nothing is stored on a server.</p>`}
    <p class="fine"><a href="?demo">Preview the dashboard with demo data →</a> &nbsp; <a href="#/trivia">Host a trivia game →</a></p>
  </div></main>`;
  const input = document.getElementById('cid'), btn = document.getElementById('login');
  if (input) {
    input.addEventListener('input', () => { btn.disabled = !/^[0-9a-f]{32}$/i.test(input.value.trim()); });
    input.dispatchEvent(new Event('input'));
  }
  btn.addEventListener('click', () => login(input ? input.value.trim() : CLIENT_ID));
  document.getElementById('copy')?.addEventListener('click', e => {
    navigator.clipboard?.writeText(REDIRECT_URI);
    e.target.textContent = 'Copied';
  });
}

function showLoading(msg, frac) {
  let el = document.getElementById('loadmsg');
  if (!el) {
    $app.innerHTML = `<main class="center"><div class="loader"><div class="spinner"></div><div id="loadmsg"></div><div class="progress" id="loadbar" hidden><div></div></div></div></main>`;
    el = document.getElementById('loadmsg');
  }
  el.textContent = msg;
  const bar = document.getElementById('loadbar');
  if (frac != null) { bar.hidden = false; bar.firstChild.style.width = Math.round(frac * 100) + '%'; }
}

function showError(msg) {
  $app.innerHTML = `<main class="center"><div class="setup-card">
    <h1 class="brand">Wave<span>length</span></h1>
    <div class="error">${esc(msg)}</div>
    <button class="primary" id="retry">Try again</button> <button class="ghost" id="logout">Log out</button>
  </div></main>`;
  document.getElementById('retry').onclick = loadAndRender;
  document.getElementById('logout').onclick = logout;
}

function logout() {
  clearTokens();
  state.data = null;
  state.A = null;
  history.replaceState(null, '', BASE);
  showSetup();
}

async function loadAndRender() {
  showLoading('Connecting to Spotify…');
  try {
    const data = await fetchAll(showLoading);
    start(data, false);
  } catch (e) {
    console.error(e);
    if (e instanceof AuthError) { clearTokens(); return showSetup(e.message); }
    showError(e.message);
  }
}

function start(data, demo) {
  state.data = data;
  state.demo = demo;
  state.A = analyze(data);
  route();
}

// ---------- dashboard ----------
let mounts = [];
function chartSlot(fn) {
  const id = 'c' + mounts.length;
  mounts.push([id, fn]);
  return `<div class="chart" id="${id}"></div>`;
}
function card(title, sub, body, { table, cls = '' } = {}) {
  const tid = table ? 't' + Math.random().toString(36).slice(2, 8) : null;
  return `<section class="card ${cls}">
    <div class="card-head"><div><h3>${esc(title)}</h3>${sub ? `<div class="sub">${sub}</div>` : ''}</div>
      ${table ? `<div class="tools"><button class="ghost tbl-toggle" data-t="${tid}" aria-pressed="false">Table</button></div>` : ''}
    </div>
    <div class="card-body">${body}</div>
    ${table ? `<div class="tblwrap" id="${tid}" hidden>${tableHtml(table)}</div>` : ''}
  </section>`;
}
function tableHtml({ head, rows }) {
  return `<table class="datatable"><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
    <tbody>${rows.map(r => `<tr>${r.map(c => `<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;
}
const tile = (k, v, s, small) => `<div class="tile"><div class="k">${esc(k)}</div><div class="v ${small ? 'small' : ''}" title="${esc(v)}">${esc(v)}</div><div class="s">${s}</div></div>`;
const stat = (k, v, s = '') => `<div class="stat"><div class="k">${esc(k)}</div><div class="v" title="${esc(v)}">${esc(v)}</div><div class="s">${s}</div></div>`;

function render() {
  const { A, data: D } = state;
  const R = A.ranges[state.range];
  const rangeName = RANGES[state.range].toLowerCase();
  mounts = [];
  const me = D.me || {};

  const header = headerHtml('dash');

  const first = (me.display_name || 'there').split(' ')[0];
  const hero = `<div class="hero">
    <h2>Hi ${esc(first)}.</h2>
    <p>${A.profile.length
      ? 'Your listening says you’re ' + A.profile.map(([n, why]) => `a <b>${esc(n)}</b> (${esc(why)})`).join(', and ') + '.'
      : 'Here’s what your listening looks like.'}</p>
  </div>`;

  const topArtist = R.artists[0];
  const tiles = `<div class="tiles">
    ${tile('Liked songs', fmtN(A.likedCount), A.firstLiked ? `since ${monthName(A.firstLiked)}` : 'none saved yet')}
    ${tile('Artists in your library', A.uniqueArtists ? fmtN(A.uniqueArtists) : '—', A.top10Share != null ? `top 10 make up ${pct(A.top10Share)} of your likes` : '')}
    ${tile(`#1 artist, ${rangeName}`, topArtist?.name || '—', topArtist?.genres?.length ? esc(topArtist.genres.slice(0, 2).join(' · ')) : '&nbsp;', true)}
    ${tile('Taste consistency', pct(A.consistency), 'of your 4-week top artists are also in your 12-month top 50')}
    ${tile('Your music’s era', R.medianYear ?? '—', `median release year of your top tracks, ${rangeName}`)}
    ${tile('Fresh-find rate', pct(A.freshRate), 'of liked songs saved within a year of release')}
  </div>`;

  // Top artists
  const shownArtists = R.artists.slice(0, 10);
  const restArtists = R.artists.slice(10);
  const artistsBody = R.artists.length ? `
    <div class="artist-grid">${shownArtists.map((a, i) => `
      <div class="artist"><div class="pic">${pic(a.images, a.name, 300)}<span class="rank">#${i + 1}</span></div>
      <div class="name" title="${esc(a.name)}">${esc(a.name)}</div>
      <div class="meta">${esc((a.genres || []).slice(0, 2).join(' · ')) || '&nbsp;'}</div></div>`).join('')}
    </div>
    ${restArtists.length ? `${state.allArtists ? `<div class="rows cols2" style="margin-top:16px">${restArtists.map((a, i) => `
      <div class="row"><div class="r">${i + 11}</div><div class="art">${pic(a.images, a.name, 64)}</div>
      <div class="t"><div class="a">${esc(a.name)}</div><div class="b">${esc((a.genres || []).slice(0, 3).join(' · '))}</div></div><div></div></div>`).join('')}</div>` : ''}
      <button class="ghost more" id="moreArtists">${state.allArtists ? 'Show fewer' : `Show all ${R.artists.length}`}</button>` : ''}`
    : '<div class="empty">Spotify has no top artists for this period yet. Listen a bit more and check back.</div>';

  // Top tracks
  const nTracks = state.allTracks ? R.tracks.length : 10;
  const tracksBody = R.tracks.length ? `
    <div class="rows cols2">${R.tracks.slice(0, nTracks).map((t, i) => `
      <div class="row"><div class="r">${i + 1}</div><div class="art">${pic(t.album?.images, t.name, 64)}</div>
      <div class="t"><div class="a" title="${esc(t.name)}">${esc(t.name)}</div><div class="b">${esc(artistNames(t))} · ${esc(t.album?.name || '')}</div></div>
      <div class="x">${mmss(t.duration_ms)}</div></div>`).join('')}</div>
    ${R.tracks.length > 10 ? `<button class="ghost more" id="moreTracks">${state.allTracks ? 'Show fewer' : `Show all ${R.tracks.length}`}</button>` : ''}`
    : '<div class="empty">No top tracks for this period yet.</div>';

  // Drift
  const driftRow = (a, right) => a ? `<div class="row"><div class="art">${pic(a.images, a.name, 64)}</div>
    <div class="t"><div class="a">${esc(a.name)}</div><div class="b">${esc((a.genres || [])[0] || '')}</div></div><div class="x">${right}</div></div>` : '';
  const driftCol = (title, hint, items) => `<div class="drift-col"><h4>${title}</h4><div class="hint">${hint}</div>
    <div class="rows">${items.length ? items.join('') : '<div class="note">Nobody here right now.</div>'}</div></div>`;
  const drift = card('Taste drift', 'How your last 4 weeks compare with your last 12 months', `<div class="grid3">
    ${driftCol('Ride or die', 'In your top 50 across all three periods',
      A.staples.map(s => driftRow(s.a, s.to < s.from ? `<span class="delta-up">#${s.from} → #${s.to}</span>` : `<span class="delta-down">#${s.from} → #${s.to}</span>`)))}
    ${driftCol('Rising', 'In your 4-week top 50, but not your 12-month top 50',
      A.rising.map(s => driftRow(s.a, `<span class="delta-up">new · #${s.to}</span>`)))}
    ${driftCol('Fading', 'In your 12-month top 50, missing from the last 4 weeks',
      A.fading.map(s => driftRow(s.a, `<span class="delta-down">was #${s.from}</span>`)))}
  </div>`);

  // Genres + era
  const genresCard = card('Your genres', `Weighted by artist rank, ${rangeName}`,
    R.genres.length ? chartSlot(el => hBars(el, R.genres, {
      fmt: (v, d) => plural(d.artists.length, 'artist'),
      tipHtml: d => tt(d.label, [['Artists', d.artists.slice(0, 5).join(', ') + (d.artists.length > 5 ? ` +${d.artists.length - 5}` : '')]]),
    })) : '<div class="empty">Spotify didn’t return genre tags for your artists. Spotify has stopped providing some artist data to development-mode apps.</div>',
    R.genres.length ? { table: { head: ['Genre', 'Artists', 'Weight'], rows: R.genres.map(g => [g.label, g.artists.length, g.value]) } } : {});

  const eraCard = card('When your top tracks were released', R.medianYear ? `Top 50 tracks by decade, ${rangeName}. Median year: ${R.medianYear}` : '',
    R.eraDecades.length ? chartSlot(el => columnChart(el, R.eraDecades, {
      height: 240, ariaLabel: 'Top tracks by release decade',
      xLabel: d => `${String(d.decade).slice(2)}s`,
      tipHtml: d => tt(`${d.decade}s`, [['Tracks', d.value], ['Share', pct(d.share)]]),
    })) : '<div class="empty">No release dates available.</div>',
    { table: { head: ['Decade', 'Tracks'], rows: R.eraDecades.map(d => [`${d.decade}s`, d.value]) } });

  // Library
  let library = '';
  if (A.likedAnalysed) {
    const span = A.months.length;
    const growth = card('Your library over time', `Songs liked per month${A.busiestMonth ? ` · busiest: ${MONTHS[A.busiestMonth.m]} ${A.busiestMonth.y} (${plural(A.busiestMonth.value, 'song')})` : ''}`,
      chartSlot(el => columnChart(el, A.months, {
        height: 220, ariaLabel: 'Songs liked per month',
        xLabel: d => (span > 30 ? (d.m === 0 ? String(d.y) : null) : (d.m % 3 === 0 ? `${MONTHS[d.m]} ${String(d.y).slice(2)}` : null)),
        tipHtml: d => tt(`${MONTHS[d.m]} ${d.y}`, [['Songs liked', d.value]]),
      })),
      { table: { head: ['Month', 'Songs liked'], rows: A.months.map(d => [`${MONTHS[d.m]} ${d.y}`, d.value]) } });

    const heat = card('When you hit like', 'Liked songs by weekday and hour, your local time',
      chartSlot(el => heatmap(el, A.saveHeat, {
        rowLabels: DAYS, ariaLabel: 'Liked songs by weekday and hour',
        colLabel: c => (c % 6 === 0 ? hourLabel(c) : null),
        tipHtml: (v, r, c) => tt(`${DAYS[r]}, ${hourLabel(c)}–${hourLabel((c + 1) % 24)}`, [['Songs liked', v]]),
      })),
      { table: { head: ['Day', 'Peak hour', 'Songs liked'], rows: A.saveHeat.map((row, r) => [DAYS[r], hourLabel(row.indexOf(Math.max(...row))), sum(row)]) } });

    const decadesCard = card('Your library by release decade',
      A.medianAgeAtSave != null ? `A typical song was ${A.medianAgeAtSave < 1 ? 'less than a year' : plural(Math.round(A.medianAgeAtSave), 'year')} old when you liked it` : '',
      chartSlot(el => columnChart(el, A.likedDecades, {
        height: 240, ariaLabel: 'Liked songs by release decade',
        xLabel: d => `${String(d.decade).slice(2)}s`,
        tipHtml: d => tt(`${d.decade}s`, [['Songs', fmtN(d.value)], ['Share', pct(d.share)]]),
      })),
      { table: { head: ['Decade', 'Songs'], rows: A.likedDecades.map(d => [`${d.decade}s`, d.value]) } });

    const hoard = A.libArtists.slice(0, 12).map(a => ({ label: a.name, value: a.n }));
    const hoardCard = card('Artists you’ve liked the most', `${pct(A.oneHitShare)} of the artists in your library appear on just one liked song`,
      chartSlot(el => hBars(el, hoard, { fmt: fmtN, tipHtml: d => tt(d.label, [['Liked songs', fmtN(d.value)], ['Share of library', pct(d.value / A.likedAnalysed)]]) })),
      { table: { head: ['Artist', 'Liked songs'], rows: hoard.map(d => [d.label, d.value]) } });

    const L = A.longest?.t;
    const charCard = card('Library character', '', `
      <div class="stats">
        ${stat('Total runtime', `${fmtN(Math.round(A.totalHours))} hours`, `${(A.totalHours / 24).toFixed(1)} days of non-stop music`)}
        ${stat('Average song length', mmss(A.avgDur), R.avgDur ? `top tracks, ${rangeName}: ${mmss(R.avgDur)}` : '')}
        ${stat('Explicit', pct(A.explicitRate), 'of liked songs')}
        ${stat('Oldest song', A.oldest ? String(A.oldest.rel.getFullYear()) : '—', A.oldest ? esc(`${A.oldest.t.name} · ${artistNames(A.oldest.t)}`) : '')}
        ${stat('Longest song', L ? mmss(L.duration_ms) : '—', L ? esc(`${L.name} · ${artistNames(L)}`) : '')}
        ${R.popularity != null ? stat('Mainstream score', `${Math.round(R.popularity)}/100`, 'average Spotify popularity of your top tracks') : stat('Songs per artist', (A.likedAnalysed / A.uniqueArtists).toFixed(1), 'average across your library')}
      </div>
      <div class="note" style="margin-bottom:8px">Where your liked songs come from</div>
      ${chartSlot(el => hBars(el, A.albumTypes, { fmt: fmtN, tipHtml: d => tt(d.label, [['Songs', fmtN(d.value)], ['Share', pct(d.value / A.likedAnalysed)]]) }))}`);

    const capNote = A.likedCount > A.likedAnalysed ? `<p class="note">Analysing your ${fmtN(A.likedAnalysed)} most recent liked songs (of ${fmtN(A.likedCount)}).</p>` : '';
    library = `<div class="section-title">Your library</div>${capNote}${growth}
      <div class="grid2">${heat}${decadesCard}</div>
      <div class="grid2">${hoardCard}${charCard}</div>`;
  }

  // Recently played
  let recent = '';
  if (A.recent.length) {
    const first = A.recent[A.recent.length - 1].at;
    const repeatIds = new Map(A.repeats.map(r => [r.t.id, r.n]));
    const hours = A.recentHours.map((v, h) => ({ h, value: v }));
    recent = `<div class="section-title">Recently played</div>
    <div class="grid2">
      ${card('When you listened', `Your last ${A.recent.length} plays (since ${ago(first)}) by hour of day`, `
        <div class="stats">
          ${stat('Listening time', `${fmtN(Math.round(A.recentMinutes))} min`, `across ${plural(A.recent.length, 'play')}`)}
          ${stat('Different artists', fmtN(A.recentArtists), '')}
          ${stat('On repeat', A.repeats[0] ? A.repeats[0].t.name : 'Nothing', A.repeats[0] ? `${A.repeats[0].n} plays · ${esc(artistNames(A.repeats[0].t))}` : 'no track played twice')}
          ${stat('Peak hour', hourLabel(A.recentHours.indexOf(Math.max(...A.recentHours))), '')}
        </div>
        ${chartSlot(el => columnChart(el, hours, {
          height: 170, ariaLabel: 'Recent plays by hour',
          xLabel: d => (d.h % 6 === 0 ? hourLabel(d.h) : null),
          tipHtml: d => tt(`${hourLabel(d.h)}–${hourLabel((d.h + 1) % 24)}`, [['Plays', d.value]]),
        }))}`, { table: { head: ['Hour', 'Plays'], rows: hours.map(d => [hourLabel(d.h), d.value]) } })}
      ${card('Play history', 'Most recent first', `<div class="rows scroll">${A.recent.map(p => `
        <div class="row" style="grid-template-columns:40px minmax(0,1fr) auto"><div class="art">${pic(p.t.album?.images, p.t.name, 64)}</div>
        <div class="t"><div class="a">${esc(p.t.name)}${repeatIds.get(p.t.id) > 1 ? `<span class="chip">×${repeatIds.get(p.t.id)}</span>` : ''}</div><div class="b">${esc(artistNames(p.t))}</div></div>
        <div class="x" title="${esc(p.at.toLocaleString())}">${ago(p.at)}</div></div>`).join('')}</div>`)}
    </div>`;
  }

  $app.innerHTML = `${header}<main class="dash">
    ${hero}
    ${tiles}
    ${card('Top artists', RANGES[state.range], artistsBody)}
    ${card('Top tracks', RANGES[state.range], tracksBody)}
    ${drift}
    <div class="grid2">${genresCard}${eraCard}</div>
    ${library}
    ${recent}
    <footer>${state.demo ? 'Demo data, generated in your browser. Connect Spotify to see your own.' : `Data from Spotify, fetched ${new Date(D.fetchedAt).toLocaleString()}.`} Spotify’s “last 12 months” range is approximate.</footer>
  </main>`;

  mountAll();
  wire();
}

function mountAll() {
  for (const [id, fn] of mounts) { const el = document.getElementById(id); if (el) fn(el); }
}

function wire() {
  document.querySelectorAll('[data-range]').forEach(b => b.addEventListener('click', () => {
    state.range = b.dataset.range;
    const y = scrollY;
    render();
    scrollTo(0, y);
  }));
  document.getElementById('moreArtists')?.addEventListener('click', () => { state.allArtists = !state.allArtists; const y = scrollY; render(); scrollTo(0, y); });
  document.getElementById('moreTracks')?.addEventListener('click', () => { state.allTracks = !state.allTracks; const y = scrollY; render(); scrollTo(0, y); });
  wireHeader();
  document.querySelectorAll('.tbl-toggle').forEach(b => b.addEventListener('click', () => {
    const t = document.getElementById(b.dataset.t);
    const body = b.closest('.card').querySelector('.card-body');
    const on = t.hidden;
    t.hidden = !on;
    body.hidden = on;
    b.setAttribute('aria-pressed', String(on));
    b.textContent = on ? 'Chart' : 'Table';
  }));
}

let resizeTimer;
addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => { if (state.A) mountAll(); }, 150);
});

// ---------- header, share page, trivia ----------
function headerHtml(active) {
  const me = state.data?.me || {};
  const nav = [['#/', 'Dashboard', 'dash'], ['#/share', 'Share for trivia', 'share'], ['#/trivia', 'Trivia', 'trivia']];
  return `<header class="top">
    <h1 class="brand">Wave<span>length</span></h1>
    ${state.demo ? '<span class="badge">Demo data</span>' : ''}
    <nav class="nav">${nav.map(([h, l, k]) => `<a href="${h}" ${k === active ? 'aria-current="page"' : ''}>${l}</a>`).join('')}</nav>
    ${active === 'dash' ? `<div class="seg" role="group" aria-label="Time range">
      ${Object.entries(RANGES).map(([k, v]) => `<button data-range="${k}" aria-pressed="${k === state.range}">${v}</button>`).join('')}
    </div>` : '<span style="margin-left:auto"></span>'}
    ${state.data ? `<div class="who">${me.images?.length ? `<img src="${esc(pickImg(me.images, 40))}" alt="">` : ''}<span>${esc(me.display_name || '')}</span></div>` : ''}
    ${state.demo ? `<a class="ghost" href="${esc(BASE)}" style="text-decoration:none">Connect Spotify</a>`
      : state.data ? '<button class="ghost" id="refresh">Refresh</button><button class="ghost" id="logout">Log out</button>'
      : '<a class="ghost" href="#/" style="text-decoration:none">Log in</a>'}
  </header>`;
}
function wireHeader() {
  document.getElementById('logout')?.addEventListener('click', logout);
  document.getElementById('refresh')?.addEventListener('click', () => { state.A = null; loadAndRender(); });
}

function showShare() {
  const me = state.data.me || {};
  const defName = (me.display_name || '').split(' ')[0] || 'Me';
  $app.innerHTML = headerHtml('share') + `<main class="dash">
    <div class="hero"><h2>Share your stats for trivia</h2>
      <p>Make a share code and send it to whoever is hosting the game. They paste it in to add you as a player.</p></div>
    <div class="grid2">
      <section class="card">
        <div class="card-head"><div><h3>Your share code</h3></div></div>
        <label class="field">Your name in the game<input id="pname" value="${esc(defName)}" maxlength="40" autocomplete="off"></label>
        <textarea id="code" class="codebox" rows="6" readonly aria-label="Share code"></textarea>
        <div style="display:flex;gap:10px;margin-top:10px;align-items:center">
          <button class="primary" id="copyCode">Copy code</button><span class="note" id="codeInfo"></span></div>
        <p class="fine">Paste it into a message to the host. Hosting the game yourself? Open <a href="#/trivia">Trivia</a> and press <b>Add myself</b>.</p>
      </section>
      <section class="card">
        <div class="card-head"><div><h3>What’s in the code</h3><div class="sub">Only what the trivia questions need</div></div></div>
        <ul class="incl">
          <li>Your top 25 artists and top 15 songs for each time range</li>
          <li>Your top genres, and the median release year of your top songs</li>
          <li>Library totals: liked songs, artists, hours, and when you started</li>
          <li>Your 8 most-liked artists, and your oldest and longest liked songs</li>
          <li>When you tend to like songs (by time of day) and how much is new or explicit</li>
          <li>The song you’ve had on repeat in your last 50 plays</li>
        </ul>
        <p class="note">Not included: your email, Spotify username or account ID, playlists, or your play history.</p>
      </section>
    </div>
    <section class="card">
      <div class="card-head"><div><h3>Add your Wrapped (optional)</h3>
        <div class="sub">Open your Spotify Wrapped and copy a few things in. They unlock the Wrapped round, and anything left blank is skipped.</div></div></div>
      <div class="wrap-grid">
        <label class="field">Minutes listened<input id="w_min" inputmode="numeric" placeholder="e.g. 48,213" autocomplete="off"></label>
        <label class="field">Top artist<input id="w_artist" placeholder="Your #1 artist" autocomplete="off"></label>
        <label class="field">Top song<input id="w_song" placeholder="Your #1 song" autocomplete="off"></label>
        <label class="field">Top genre<input id="w_genre" placeholder="e.g. indie pop" autocomplete="off"></label>
        <label class="field wide">One fun thing from your Wrapped<input id="w_fun" maxlength="80" placeholder="Something memorable it said about you" autocomplete="off"></label>
      </div>
      <p class="fine">Your code above updates as you type.</p>
    </section></main>`;
  wireHeader();
  const $ = id => document.getElementById(id);
  let timer;
  const W = ['min', 'artist', 'song', 'genre', 'fun'];
  const saved = getWrapped();
  W.forEach(k => { $('w_' + k).value = saved[k] || ''; });
  const gen = async () => {
    const w = Object.fromEntries(W.map(k => [k, $('w_' + k).value]));
    localStorage.setItem('wl_wrapped', JSON.stringify(w));
    const code = await encodeProfile(buildProfile(state.data, state.A, $('pname').value.trim() || defName, w));
    $('code').value = code;
    $('codeInfo').textContent = `${(code.length / 1000).toFixed(1)}k characters`;
  };
  [$('pname'), ...W.map(k => $('w_' + k))].forEach(el => el.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(gen, 250); }));
  $('copyCode').onclick = async e => { await navigator.clipboard?.writeText($('code').value); e.target.textContent = 'Copied'; setTimeout(() => { e.target.textContent = 'Copy code'; }, 1500); };
  $('code').addEventListener('focus', e => e.target.select());
  gen();
}

function getWrapped() { try { return JSON.parse(localStorage.getItem('wl_wrapped')) || {}; } catch { return {}; } }

function showTrivia() {
  $app.innerHTML = headerHtml('trivia') + '<main class="dash" id="view"></main>';
  wireHeader();
  renderTrivia(document.getElementById('view'), {
    shareUrl: BASE + '#/share',
    canShareSelf: !!state.A,
    selfProfile: async () => buildProfile(state.data, state.A, (state.data.me?.display_name || 'Me').split(' ')[0], getWrapped()),
    demoProfiles: () => [['Alex', 11], ['Sam', 22], ['Jordan', 33]].map(([n, seed]) => {
      const d = makeDemoData(seed, n), A = analyze(d);
      const fun = { Alex: 'Your Listening Place: Lisbon', Sam: 'You were in the top 2% of listeners for Coral Season', Jordan: 'Your year as a book: The Midnight Arcade' }[n];
      return buildProfile(d, A, n, {
        min: 20000 + seed * 1170, artist: d.top.artists.long_term[1]?.name, song: d.top.tracks.long_term[0]?.name,
        genre: A.ranges.long_term.genres[1]?.label, fun,
      });
    }),
  });
}

function route() {
  const h = location.hash;
  if (h === '#/trivia') return showTrivia();
  if (state.A) return h === '#/share' ? showShare() : render();
  if (getTokens()) return loadAndRender();
  showSetup();
}
addEventListener('hashchange', () => { scrollTo(0, 0); route(); });

// ---------- boot ----------
async function boot() {
  const p = new URLSearchParams(location.search);
  if (p.has('demo')) return start(makeDemoData(), true);
  if (p.get('error')) {
    history.replaceState(null, '', BASE + (localStorage.getItem('wl_after') || ''));
    return showSetup(p.get('error') === 'access_denied' ? 'You cancelled the Spotify login.' : `Spotify returned an error: ${p.get('error')}`);
  }
  if (p.get('code')) {
    showLoading('Finishing login…');
    const after = localStorage.getItem('wl_after') || '';
    localStorage.removeItem('wl_after');
    try { await exchangeCode(p.get('code'), p.get('state')); }
    catch (e) { history.replaceState(null, '', BASE + after); return showSetup(e.message); }
    history.replaceState(null, '', BASE + after);
  }
  route();
}
boot();
