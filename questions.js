// Question generators and round definitions for the trivia game.

const RANGE = { s: 'last 4 weeks', m: 'last 6 months', l: 'last 12 months' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYPARTS = ['Morning (5am–noon)', 'Afternoon (noon–5pm)', 'Evening (5–10pm)', 'Late night (10pm–5am)'];
const FALLBACK_GENRES = ['k-pop', 'country', 'metal', 'classical', 'reggaeton', 'drum and bass', 'bluegrass', 'emo', 'disco', 'trap'];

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
  else if (extra.order === 'keep') { /* keep given order */ }
  else if (Array.isArray(extra.order)) options.sort((a, b) => extra.order.indexOf(a) - extra.order.indexOf(b));
  else options = shuffle(options);
  return { kind: 'single', type, about, prompt, options, answer: options.indexOf(String(correct)), fact, ...extra };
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

// ======================================================================
// New question kinds
// ======================================================================
const THIS_YEAR = new Date().getFullYear();
const allArtists = p => uniq([...(p.ta.s || []), ...(p.ta.m || []), ...(p.ta.l || [])]);
const allTracks = p => { const m = new Map(); for (const r of ['s', 'm', 'l']) (p.tt[r] || []).forEach(t => t && m.set(t[0], t)); return [...m.values()]; };
const lc = s => String(s || '').trim().toLowerCase();
const topDecade = p => (p.lib?.dec?.length ? [...p.lib.dec].sort((a, b) => b[1] - a[1])[0] : null);
const daypartIdx = p => (p.lib?.day ? p.lib.day.indexOf(Math.max(...p.lib.day)) : -1);
const dayName = i => DAYPARTS[i].split(' (')[0].toLowerCase();

/** Select-all question. options: strings; correct: subset of options. */
function multi(type, about, prompt, options, correct, fact, extra = {}) {
  options = uniq(options.map(String));
  if (options.length < 3 || options.length > 6) return null;
  const opts = extra.keepOrder ? options : shuffle(options);
  const answer = opts.map((o, i) => (correct.map(String).includes(o) ? i : -1)).filter(i => i >= 0);
  if (!answer.length) return null;
  return { kind: 'multi', type, about, prompt, options: opts, answer, fact, ...extra };
}
/** Closest-wins number question. tol: absolute tolerance for 1 point; tolPct: relative tolerance. */
function num(type, about, prompt, answer, fact, extra = {}) {
  if (answer == null || isNaN(answer)) return null;
  return { kind: 'number', type, about, prompt, answer: Math.round(answer), fact, fmt: fmtN, ...extra };
}
/** Ordering question. items: in the correct order. */
function order(type, about, prompt, items, fact, extra = {}) {
  items = items.map(String);
  if (items.length < 3 || uniq(items).length !== items.length) return null;
  const options = shuffle(items);
  if (options.every((o, i) => o === items[i])) options.reverse();
  return { kind: 'order', type, about, prompt, options, answer: items.map(it => options.indexOf(it)), fact, ...extra };
}

// ---------- Listening round: the song plays first ----------
function listening(P) {
  const out = [];
  const owners = new Map();
  for (const p of P) for (const r of ['s', 'm', 'l']) (p.tt[r] || []).forEach((t, i) => {
    if (!t) return;
    const e = owners.get(t[0]) || { t, who: new Set(), ranks: [] };
    e.who.add(p.name); e.ranks.push([p.name, r, i + 1]); owners.set(t[0], e);
  });
  const entries = [...owners.values()];
  for (const p of P) {
    for (const r of ['s', 'm']) {
      const t = p.tt[r]?.[0];
      if (!t || P.length < 2 || others(P, p).some(o => o.tt[r]?.[0]?.[0] === t[0])) continue;
      out.push(Q('listen:whose1', 'Listening', `Whose #1 song of the ${RANGE[r]} is this?`, p.name, otherNames(P, p),
        `${song(t)} is ${p.name}’s most-played song of the ${RANGE[r]}.`, { track: t, play: 'ask' }));
    }
    const rep = p.rec?.rep;
    if (rep && rep[4] >= 2) {
      out.push(num('listen:plays', 'Listening', `${p.name} has had this one on repeat. How many times did they play it in their last ${p.rec.n} plays?`, rep[4],
        `${p.name} played ${song(rep)} ${rep[4]} times.`, { tol: 1, track: rep, play: 'ask', unit: 'plays' }));
      if (P.length >= 2) out.push(Q('listen:repeat', 'Listening', 'Who has had this song on repeat lately?', p.name, otherNames(P, p),
        `${p.name} played it ${rep[4]} times in their last ${p.rec.n} plays.`, { track: rep, play: 'ask' }));
    }
  }
  for (const e of pickN(entries, 12)) {
    const fact = `${song(e.t)}: ${e.ranks.map(([n, r, k]) => `${n} has it at #${k} (${RANGE[r]})`).join(', ')}.`;
    if (P.length >= 2 && P.length <= 6 && !(e.who.size === P.length && P.length > 2)) {
      out.push(multi('listen:whoHas', 'Listening', 'Who has this song in their top songs? Select everyone who does.', P.map(p => p.name), [...e.who], fact,
        { keepOrder: true, track: e.t, play: 'ask' }));
    }
    if (e.t[3]) out.push(num('listen:year', 'Listening', 'What year was this song released?', e.t[3],
      `${song(e.t)} came out in ${e.t[3]}. It’s in ${[...e.who].join(' and ')}’s top songs.`, { tol: 2, track: e.t, play: 'ask', fmt: String, unit: 'year' }));
  }
  return out;
}

// ---------- Select all that apply ----------
function selectAll(P) {
  const out = [];
  const names = P.map(p => p.name);
  if (P.length >= 2 && P.length <= 6) {
    const counts = new Map();
    P.forEach(p => allArtists(p).forEach(a => counts.set(a, (counts.get(a) || []).concat(p.name))));
    const cands = [...counts].filter(([, who]) => who.length < P.length || P.length >= 3);
    for (const [a, who] of pickN(cands.filter(([, w]) => w.length > 1), 3).concat(pickN(cands, 3))) {
      out.push(multi('sel:artistOwners', 'Select all', `Select everyone who has ${a} in their top artists.`, names, who,
        `${a} is in ${who.join(' and ')}’s top artists.`, { keepOrder: true }));
    }
    const TH = [
      [p => p.lib?.n, v => `Select everyone who has liked more than ${fmtN(v)} songs.`, fmtN],
      [p => p.lib?.ua, v => `Select everyone with more than ${fmtN(v)} different artists in their liked songs.`, fmtN],
      [p => p.era?.m, v => `Select everyone whose top songs of the last 6 months have a median release year after ${v}.`, String],
      [p => p.w?.min, v => `Select everyone whose Wrapped says they listened to more than ${fmtN(v)} minutes this year.`, fmtN],
    ];
    if (P.length >= 3) for (const [get, text, f] of TH) {
      const have = P.filter(p => get(p) != null);
      if (have.length < 3) continue;
      const vals = have.map(get).sort((a, b) => a - b);
      const mid = vals[Math.floor(vals.length / 2) - 1], hi = vals[Math.floor(vals.length / 2)];
      if (mid === hi) continue;
      const thr = mid >= 1900 && mid <= THIS_YEAR ? mid : Math.max(mid, Math.min(hi - 1, nice((mid + hi) / 2)));
      const yes = have.filter(p => get(p) > thr).map(p => p.name);
      out.push(multi('sel:threshold', 'Select all', text(thr), have.map(p => p.name), yes,
        have.map(p => `${p.name}: ${f(get(p))}`).join(' · '), { keepOrder: true }));
    }
  }
  for (const p of P) {
    const mine = allArtists(p);
    const othersArtists = uniq(others(P, p).flatMap(allArtists)).filter(a => !mine.includes(a));
    const real = pickN((p.ta.l || []).slice(0, 25), 2 + Math.floor(Math.random() * 2));
    if (othersArtists.length >= 2 && real.length >= 2) {
      out.push(multi('sel:artists', `About ${p.name}`, `Which of these are in ${p.name}’s top artists? Select all.`, [...real, ...pickN(othersArtists, 5 - real.length)], real,
        `${p.name}’s picks: ${real.join(', ')}.`));
    }
    const g = p.g || [];
    const fakeG = uniq([...others(P, p).flatMap(o => o.g || []), ...FALLBACK_GENRES]).filter(x => !g.includes(x));
    if (g.length >= 3) {
      const realG = pickN(g.slice(0, 6), 2);
      out.push(multi('sel:genres', `About ${p.name}`, `Which of these are among ${p.name}’s top genres? Select all.`, [...realG, ...pickN(fakeG, 3)], realG,
        `${p.name}’s top genres: ${g.slice(0, 5).join(', ')}.`));
    }
    const mineT = allTracks(p), mineIds = new Set(mineT.map(t => t[0]));
    const otherT = uniq(others(P, p).flatMap(allTracks).filter(t => !mineIds.has(t[0])).map(songOpt));
    if (otherT.length >= 2 && mineT.length >= 3) {
      const realT = pickN((p.tt.s || []).concat(p.tt.m || []).filter(Boolean), 2).map(songOpt);
      out.push(multi('sel:songs', `About ${p.name}`, `Which of these songs are in ${p.name}’s top songs right now? Select all.`, [...realT, ...pickN(otherT, 3)], realT,
        `${p.name}’s: ${realT.join('; ')}.`));
    }
  }
  return out;
}

// ---------- Higher or lower ----------
const HL = [
  { get: p => p.lib?.n, a: (n, v) => `${n} has liked ${fmtN(v)} songs.`, q: n => `Has ${n} liked more or fewer?`, o: ['More', 'Fewer'], f: fmtN },
  { get: p => p.lib?.ua, a: (n, v) => `${n} has ${fmtN(v)} different artists in their liked songs.`, q: n => `Does ${n} have more or fewer?`, o: ['More', 'Fewer'], f: fmtN },
  { get: p => p.lib?.hrs, a: (n, v) => `${n}’s liked songs add up to ${fmtN(v)} hours.`, q: n => `Are ${n}’s longer or shorter?`, o: ['Longer', 'Shorter'], f: v => `${fmtN(v)} hours` },
  { get: p => p.era?.m, a: (n, v) => `Half of ${n}’s recent top songs came out before ${v}.`, q: n => `Is ${n}’s middle year newer or older?`, o: ['Newer', 'Older'], f: String },
  { get: p => p.lib?.fresh, a: (n, v) => `${pct(v)} of ${n}’s likes were songs less than a year old.`, q: n => `Is ${n}’s share higher or lower?`, o: ['Higher', 'Lower'], f: pct },
  { get: p => p.lib?.night, a: (n, v) => `${pct(v)} of ${n}’s likes happened between midnight and 5am.`, q: n => `Is ${n}’s share higher or lower?`, o: ['Higher', 'Lower'], f: pct },
  { get: p => p.lib?.exp, a: (n, v) => `${pct(v)} of ${n}’s liked songs are explicit.`, q: n => `Is ${n}’s share higher or lower?`, o: ['Higher', 'Lower'], f: pct },
  { get: p => p.lib?.oldest?.[3], a: (n, v) => `${n}’s oldest liked song is from ${v}.`, q: n => `Is ${n}’s oldest song newer or older?`, o: ['Newer', 'Older'], f: String },
  { get: p => p.w?.min, a: (n, v) => `${n}’s Wrapped says ${fmtN(v)} minutes this year.`, q: n => `Did ${n} listen more or less?`, o: ['More', 'Less'], f: v => `${fmtN(v)} min` },
];
function higherLower(P) {
  const out = [];
  if (P.length < 2) return out;
  for (const m of HL) for (const p of P) for (const o of others(P, p)) {
    const a = m.get(p), b = m.get(o);
    if (a == null || b == null || a === b) continue;
    out.push(Q('hl:' + m.o[0] + m.a.length, 'Higher or lower', `${m.a(p.name, a)} ${m.q(o.name)}`, b > a ? m.o[0] : m.o[1], [b > a ? m.o[1] : m.o[0]],
      `${o.name}: ${m.f(b)}.`, { order: m.o }));
  }
  return out;
}

// ---------- Closest wins ----------
function closest(P) {
  const out = [];
  for (const p of P) {
    const n = p.name, L = p.lib;
    if (L) {
      out.push(num('num:liked', `About ${n}`, `How many songs has ${n} liked?`, L.n, `${n} has ${fmtN(L.n)} liked songs.`, { tolPct: 0.1 }));
      out.push(num('num:artists', `About ${n}`, `How many different artists are in ${n}’s liked songs?`, L.ua, `${fmtN(L.ua)} artists.`, { tolPct: 0.1 }));
      out.push(num('num:hours', `About ${n}`, `How many hours long are all of ${n}’s liked songs, back to back?`, L.hrs, `${fmtN(L.hrs)} hours.`, { tolPct: 0.1, unit: 'hours' }));
      if (L.oldest?.[3]) out.push(num('num:oldest', `About ${n}`, `What year is the oldest song in ${n}’s liked songs from?`, L.oldest[3], `${song(L.oldest)}, from ${L.oldest[3]}.`,
        { tol: 3, fmt: String, unit: 'year', track: L.oldest, play: 'reveal' }));
      if (L.exp != null) out.push(num('num:explicit', `About ${n}`, `What percentage of ${n}’s liked songs are explicit?`, L.exp * 100, `${pct(L.exp)}.`, { tol: 5, unit: '%', fmt: v => v + '%' }));
      if (L.since) out.push(num('num:since', `About ${n}`, `What year did ${n} like their first song on Spotify?`, +L.since.slice(0, 4), `Their first like was in ${sinceLabel(L.since)}.`, { tol: 1, fmt: String, unit: 'year' }));
    }
    if (p.era?.m) out.push(num('num:era', `About ${n}`, `Half of ${n}’s top songs of the last 6 months came out before what year?`, p.era.m, `The middle year is ${p.era.m}.`, { tol: 2, fmt: String, unit: 'year' }));
    if (p.rec?.min) out.push(num('num:recent', `About ${n}`, `${n}’s last ${p.rec.n} plays add up to how many minutes?`, p.rec.min, `${fmtN(p.rec.min)} minutes.`, { tolPct: 0.15, unit: 'minutes' }));
    if (p.w?.min) out.push(num('num:wrapped', `About ${n}`, `How many minutes did ${n} listen to this year, according to their Wrapped?`, p.w.min, `${fmtN(p.w.min)} minutes, about ${fmtN(Math.round(p.w.min / 60))} hours.`, { tolPct: 0.1, unit: 'minutes' }));
  }
  return out;
}

// ---------- Odd one out ----------
function oddOne(P) {
  const out = [];
  for (const p of P) {
    const mine = allArtists(p);
    const foreign = others(P, p).flatMap(o => allArtists(o).filter(a => !mine.includes(a)).map(a => [a, o.name]));
    if (foreign.length && (p.ta.l || []).length >= 6) {
      const [d, owner] = pickN(foreign, 1)[0];
      out.push(Q('odd:artist', `About ${p.name}`, `Three of these are in ${p.name}’s top artists. Which one isn’t?`, d, pickN(p.ta.l.slice(0, 20), 3),
        `${d} belongs to ${owner}’s list, not ${p.name}’s.`));
    }
    const ids = new Set(allTracks(p).map(t => t[0]));
    const foreignT = others(P, p).flatMap(o => allTracks(o).filter(t => !ids.has(t[0])).map(t => [t, o.name]));
    const mineT = (p.tt.m || []).concat(p.tt.s || []).filter(Boolean);
    if (foreignT.length && mineT.length >= 4) {
      const [t, owner] = pickN(foreignT, 1)[0];
      out.push(Q('odd:song', `About ${p.name}`, `Three of these songs are in ${p.name}’s top songs. Which one isn’t?`, songOpt(t), pickN(mineT, 3).map(songOpt),
        `That one is ${owner}’s.`));
    }
    const g = p.g || [];
    const fakeG = uniq(others(P, p).flatMap(o => o.g || [])).filter(x => !g.includes(x));
    if (g.length >= 3 && fakeG.length) out.push(Q('odd:genre', `About ${p.name}`, `Three of these are among ${p.name}’s top genres. Which one isn’t?`, pickN(fakeG, 1)[0], pickN(g.slice(0, 6), 3),
      `${p.name}’s top genres: ${g.slice(0, 5).join(', ')}.`));
  }
  if (P.length >= 3) {
    const ones = uniq(P.map(p => p.ta.m?.[0]).filter(Boolean));
    const lower = uniq(P.flatMap(p => (p.ta.m || []).slice(8, 25))).filter(a => !P.some(p => p.ta.m?.[0] === a));
    if (ones.length >= 3 && lower.length) out.push(Q('odd:ones', 'Head to head', 'Three of these are someone’s #1 artist of the last 6 months. Which one isn’t?', pickN(lower, 1)[0], pickN(ones, 3),
      P.map(p => `${p.name}: ${p.ta.m[0]}`).join(' · ')));
  }
  return out;
}

// ---------- Put them in order ----------
function ordering(P) {
  const out = [];
  for (const p of P) {
    if ((p.ta.l || []).length >= 4) out.push(order('ord:artists4', `About ${p.name}`, `Put ${p.name}’s top 4 artists of the last 12 months in order, #1 first.`, p.ta.l.slice(0, 4),
      p.ta.l.slice(0, 4).map((a, i) => `${i + 1}. ${a}`).join('  ')));
    if ((p.ta.m || []).length >= 15) {
      const idx = [0, 3 + Math.floor(Math.random() * 3), 7 + Math.floor(Math.random() * 3), 12 + Math.floor(Math.random() * 3)];
      out.push(order('ord:artistsSpread', `About ${p.name}`, `These are all in ${p.name}’s top 15 artists of the last 6 months. Order them from highest to lowest.`, idx.map(i => p.ta.m[i]),
        idx.map(i => `#${i + 1} ${p.ta.m[i]}`).join(', ')));
    }
    if ((p.tt.m || []).length >= 4) out.push(order('ord:songs', `About ${p.name}`, `Put ${p.name}’s top 4 songs of the last 6 months in order, #1 first.`, p.tt.m.slice(0, 4).map(songOpt),
      p.tt.m.slice(0, 4).map((t, i) => `${i + 1}. ${t[1]}`).join('  ')));
  }
  if (P.length >= 3) {
    const R = [
      [p => p.lib?.n, 'Rank these players by number of liked songs, most first.', fmtN],
      [p => p.lib?.hrs, 'Rank these players by hours of liked music, most first.', v => `${fmtN(v)} h`],
      [p => (p.era?.m ? -p.era.m : null), 'Rank these players by how old their recent top songs are, oldest first.', v => String(-v)],
      [p => p.w?.min, 'Rank these players by Wrapped minutes listened, most first.', fmtN],
    ];
    for (const [get, prompt, f] of R) {
      const have = pickN(P.filter(p => get(p) != null), 4).sort((a, b) => get(b) - get(a));
      if (have.length < 3 || uniq(have.map(get)).length !== have.length) continue;
      out.push(order('ord:players', 'Head to head', prompt, have.map(p => p.name), have.map(p => `${p.name} ${f(get(p))}`).join(' · ')));
    }
  }
  return out;
}

// ---------- Mystery listener: clues one at a time ----------
function mystery(P) {
  const out = [];
  if (P.length < 2 || P.length > 6) return out;
  for (const p of P) {
    const vague = [], mid = [], final = [];
    if (p.g?.[0]) vague.push(`Their top genre is ${p.g[0]}.`);
    const d = topDecade(p); if (d) vague.push(`Most of their liked music is from the ${d[0]}s.`);
    const di = daypartIdx(p); if (di >= 0) vague.push(`They like the most songs in the ${dayName(di)}.`);
    if (p.lib?.n) vague.push(`They’ve liked about ${fmtN(nice(p.lib.n))} songs.`);
    if (p.era?.m) vague.push(`Half their recent top songs came out before ${p.era.m}.`);
    if (p.ta.l?.[6]) mid.push(`${p.ta.l[4 + Math.floor(Math.random() * 3)]} is in their top 7 artists of the year.`);
    if (p.lib?.top?.[1]) mid.push(`They’ve liked ${p.lib.top[1][1]} songs by ${p.lib.top[1][0]}.`);
    if (p.ta.m?.[0]) final.push(`Their #1 artist of the last 6 months is ${p.ta.m[0]}.`);
    if (p.rec?.rep && p.rec.rep[4] >= 2) final.push(`They recently played ${song(p.rec.rep)} ${p.rec.rep[4]} times.`);
    if (vague.length < 2 || !final.length) continue;
    const clues = [...pickN(vague, 2), ...(mid.length ? pickN(mid, 1) : pickN(vague, 3).slice(2)), ...pickN(final, 1)].filter(Boolean);
    const options = P.map(x => x.name);
    out.push({ kind: 'single', type: 'mystery', about: 'Mystery listener', prompt: 'Who is the mystery listener?', clues, options, answer: options.indexOf(p.name),
      fact: `It’s ${p.name}.` });
  }
  return out;
}

// ---------- Statements (for two truths and a lie, and the lightning round) ----------
function statements(P, p) {
  const n = p.name, S = [];
  const add = (id, t, f) => { if (t && f && t !== f) S.push({ id, t, f }); };
  const ta = p.ta.l || [];
  if (ta[0] && ta.length > 8) add('top', `${n}’s #1 artist of the last 12 months is ${ta[0]}.`, `${n}’s #1 artist of the last 12 months is ${pickN(ta.slice(3, 15), 1)[0]}.`);
  if (p.lib?.n) add('liked', `${n} has liked more than ${fmtN(nice(p.lib.n * 0.75))} songs.`, `${n} has liked more than ${fmtN(nice(p.lib.n * 1.6))} songs.`);
  const d = topDecade(p);
  if (d) { const alt = (p.lib.dec.filter(x => x[0] !== d[0]).sort((a, b) => b[1] - a[1])[0] || [d[0] - 10])[0]; add('decade', `Most of ${n}’s liked music is from the ${d[0]}s.`, `Most of ${n}’s liked music is from the ${alt}s.`); }
  const di = daypartIdx(p);
  if (di >= 0) add('daypart', `${n} likes the most songs in the ${dayName(di)}.`, `${n} likes the most songs in the ${dayName((di + 1 + Math.floor(Math.random() * 3)) % 4)}.`);
  const g = p.g || [];
  const fakeG = uniq([...others(P, p).flatMap(o => o.g || []), ...FALLBACK_GENRES]).filter(x => !g.includes(x));
  if (g[0] && fakeG.length) add('genre', `${g[0]} is ${n}’s top genre.`, `${pickN(fakeG, 1)[0]} is ${n}’s top genre.`);
  const mine = allArtists(p);
  const foreign = uniq(others(P, p).flatMap(allArtists)).filter(a => !mine.includes(a));
  if ((p.ta.m || []).length > 10 && foreign.length) add('inTop', `${pickN(p.ta.m.slice(5, 25), 1)[0]} is in ${n}’s top artists right now.`, `${pickN(foreign, 1)[0]} is in ${n}’s top artists right now.`);
  const o = p.lib?.oldest?.[3];
  if (o) add('oldest', `${n}’s oldest liked song is from ${o}.`, `${n}’s oldest liked song is from ${Math.min(THIS_YEAR - 1, o + 9 + Math.floor(Math.random() * 6))}.`);
  if (p.w?.min) add('wrapMin', `${n}’s Wrapped says ${fmtN(p.w.min)} minutes this year.`, `${n}’s Wrapped says ${fmtN(nice(p.w.min * (Math.random() < 0.5 ? 0.55 : 1.7)))} minutes this year.`);
  if (p.w?.artist && ta.length > 5) { const alt = ta.find(a => lc(a) !== lc(p.w.artist)); add('wrapArtist', `${n}’s Wrapped top artist was ${p.w.artist}.`, `${n}’s Wrapped top artist was ${alt}.`); }
  if (p.rec?.rep && p.rec.rep[4] >= 2) add('repeat', `${n} played ${song(p.rec.rep)} ${p.rec.rep[4]} times recently.`, `${n} played ${song(p.rec.rep)} ${p.rec.rep[4] + 4} times recently.`);
  return S;
}
function truths(P) {
  const out = [];
  for (const p of P) {
    const S = statements(P, p);
    if (S.length < 3) continue;
    for (let k = 0; k < 2; k++) {
      const [lie, ...tr] = pickN(S, 3);
      const options = shuffle([lie.f, tr[0].t, tr[1].t]);
      out.push({ kind: 'single', type: 'truths', about: `About ${p.name}`, prompt: `Two truths and a lie about ${p.name}. Which one is the lie?`, options,
        answer: options.indexOf(lie.f), fact: `The truth: ${lie.t}` });
    }
  }
  return out;
}
function lightning(P) {
  const out = [];
  for (const p of P) for (const s of statements(P, p)) {
    const truth = Math.random() < 0.5;
    out.push(Q('tf:' + s.id, `About ${p.name}`, `True or false: ${truth ? s.t : s.f}`, truth ? 'True' : 'False', [truth ? 'False' : 'True'],
      truth ? 'True.' : `False. ${s.t}`, { order: ['True', 'False'] }));
  }
  return out;
}

// ---------- Wrapped round (from numbers players typed in) ----------
function wrapped(P) {
  const out = [];
  const W = P.filter(p => p.w);
  const uniqueAmong = (p, key) => p.w[key] && !others(W, p).some(o => lc(o.w[key]) === lc(p.w[key]));
  for (const p of W) {
    const n = p.name;
    if (P.length >= 2) {
      if (uniqueAmong(p, 'artist')) out.push(Q('wr:artist', 'Wrapped', `Whose Wrapped top artist this year was ${p.w.artist}?`, n, otherNames(P, p), `${n}’s Wrapped #1 artist.`));
      if (uniqueAmong(p, 'song')) out.push(Q('wr:song', 'Wrapped', `Whose Wrapped #1 song this year was “${p.w.song}”?`, n, otherNames(P, p), `${n}’s Wrapped #1 song.`));
      if (uniqueAmong(p, 'genre')) out.push(Q('wr:genre', 'Wrapped', `Whose Wrapped top genre was ${p.w.genre}?`, n, otherNames(P, p), `${n}’s Wrapped top genre.`));
      if (uniqueAmong(p, 'fun')) out.push(Q('wr:fun', 'Wrapped', `Whose Wrapped said: “${p.w.fun}”?`, n, otherNames(P, p), `That was ${n}.`));
    }
    if (p.w.min) out.push(num('wr:min', 'Wrapped', `How many minutes did ${n} listen to this year, according to Wrapped?`, p.w.min, `${fmtN(p.w.min)} minutes.`, { tolPct: 0.1, unit: 'minutes' }));
    const ta = (p.ta.l || []).filter(a => lc(a) !== lc(p.w.artist));
    if (p.w.artist && ta.length >= 3) out.push(Q('wr:whichArtist', `About ${n}`, `Which of these was ${n}’s Wrapped top artist?`, p.w.artist, pickN(ta.slice(0, 8), 3), `${p.w.artist}.`));
  }
  const withMin = W.filter(p => p.w.min);
  if (withMin.length >= 2) {
    const s = [...withMin].sort((a, b) => b.w.min - a.w.min);
    if (s[0].w.min !== s[1].w.min) out.push(Q('wr:most', 'Wrapped', 'Who listened to the most minutes this year, according to Wrapped?', s[0].name, s.slice(1).map(p => p.name),
      s.map(p => `${p.name}: ${fmtN(p.w.min)}`).join(' · ')));
  }
  return out;
}

// ======================================================================
// Rounds and game building
// ======================================================================
export const ROUNDS = [
  { id: 'warmup', name: 'Warm-up', blurb: 'Classic multiple choice. 1 point each.', gen: P => [...P.flatMap(p => aboutOne(P, p)), ...headToHead(P)] },
  { id: 'listen', name: 'Listening round', blurb: 'Press play first and listen, then answer. Points as marked on each question.', gen: listening },
  { id: 'select', name: 'Select all that apply', blurb: '+1 for each right pick, −1 for each wrong one (never below 0).', gen: selectAll },
  { id: 'hilo', name: 'Higher or lower', blurb: 'One fact, one guess. 1 point each.', gen: higherLower, min: 2 },
  { id: 'closest', name: 'Closest wins', blurb: 'Everyone guesses a number. Closest gets 2 points; anyone else within range gets 1.', gen: closest },
  { id: 'odd', name: 'Odd one out', blurb: 'Three belong, one doesn’t. 1 point each.', gen: oddOne },
  { id: 'order', name: 'Put them in order', blurb: 'Type the letters in order, like BDAC. 1 point for each one in the right spot.', gen: ordering },
  { id: 'mystery', name: 'Mystery listener', blurb: 'Clues come one at a time. Lock in early for more points: 4, 3, 2, then 1. Changing your answer resets your points to the current clue.', gen: mystery, min: 2, per: 2 },
  { id: 'truths', name: 'Two truths and a lie', blurb: 'Spot the lie. 1 point each.', gen: truths },
  { id: 'lightning', name: 'Lightning round', blurb: 'True or false. Go fast. 1 point each.', gen: lightning, per: 6 },
  { id: 'wrapped', name: 'Wrapped round', blurb: 'From the Wrapped numbers people typed in. 1 point each, closest wins for numbers.', gen: wrapped },
];
export const WAGER = { id: 'wager', name: 'Final wager', blurb: 'Bet any of your points before answering. Right: win your bet. Wrong: lose it.' };
export const DEFAULT_ROUNDS = ['warmup', 'listen', 'select', 'closest', 'mystery', 'truths'];

export function roundAvailability(P) {
  return Object.fromEntries(ROUNDS.map(d => [d.id, P.length >= (d.min || 1) ? d.gen(P).filter(Boolean).length : 0]));
}

const qKey = q => q.prompt + '|' + (q.clues ? q.clues.join() : q.options?.join() || '');

function pick(pool, n, asked, used) {
  const fresh = shuffle(pool).sort((a, b) => asked.has(qKey(a)) - asked.has(qKey(b)));
  const out = [], types = new Set();
  const ok = q => !used.prompts.has(q.prompt) && !(q.track && used.tracks.has(q.track[0])) && !out.includes(q);
  const take = q => { out.push(q); types.add(q.type); used.prompts.add(q.prompt); if (q.track) used.tracks.add(q.track[0]); };
  for (const q of fresh) if (out.length < n && ok(q) && !types.has(q.type) && !asked.has(qKey(q))) take(q);
  for (const q of fresh) if (out.length < n && ok(q) && !asked.has(qKey(q))) take(q);
  for (const q of fresh) if (out.length < n && ok(q)) take(q);
  return out;
}

/** cfg: { rounds: [ids], per: number, wager: bool, asked: Set of question keys } */
export function buildGame(P, cfg) {
  const asked = cfg.asked || new Set();
  const used = { prompts: new Set(), tracks: new Set() };
  const qs = [], rounds = [];
  for (const def of ROUNDS) {
    if (!cfg.rounds.includes(def.id) || P.length < (def.min || 1)) continue;
    const picked = pick(def.gen(P).filter(Boolean), def.per || cfg.per, asked, used);
    if (!picked.length) continue;
    rounds.push({ ...def, start: qs.length, count: picked.length });
    picked.forEach(q => qs.push({ ...q, round: def.id }));
  }
  if (cfg.wager && qs.length) {
    const pool = [...headToHead(P), ...P.flatMap(p => aboutOne(P, p))].filter(q => q && q.kind === 'single');
    const [q] = pick(pool, 1, asked, used);
    if (q) { rounds.push({ ...WAGER, start: qs.length, count: 1 }); qs.push({ ...q, round: 'wager', wager: true }); }
  }
  return { qs, rounds, keys: qs.map(qKey) };
}
