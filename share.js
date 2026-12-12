// Builds a compact "trivia profile" from someone's stats and packs it into a
// share code (deflate-compressed JSON, base64url, prefixed with WL1.).
// The profile holds only what the trivia game needs: no email, no account id.

const PREFIX = 'WL1.';

const year = t => { const y = parseInt(t?.album?.release_date); return y >= 1900 ? y : null; };
const T = t => [t.id, t.name, (t.artists || []).map(a => a.name).join(', '), year(t)];
const r2 = x => (x == null || isNaN(x) ? null : Math.round(x * 100) / 100);

export function buildProfile(D, A, name, wrapped = null) {
  const keys = { short_term: 's', medium_term: 'm', long_term: 'l' };
  const ta = {}, tt = {}, era = {};
  for (const [r, k] of Object.entries(keys)) {
    ta[k] = (D.top.artists[r] || []).slice(0, 25).map(a => a.name);
    tt[k] = (D.top.tracks[r] || []).slice(0, 15).map(T);
    era[k] = A.ranges[r].medianYear;
  }
  const genres = (A.ranges.medium_term.genres.length ? A.ranges.medium_term : A.ranges.long_term).genres.slice(0, 8).map(g => g.label);

  let lib = null;
  if (A.likedAnalysed) {
    const hours = Array(24).fill(0);
    A.saveHeat.forEach(row => row.forEach((v, h) => { hours[h] += v; }));
    const total = hours.reduce((a, b) => a + b, 0) || 1;
    const share = (from, to) => { let s = 0; for (let h = from; h !== to; h = (h + 1) % 24) s += hours[h]; return s / total; };
    lib = {
      n: A.likedCount,
      ua: A.uniqueArtists,
      top: A.libArtists.slice(0, 8).map(a => [a.name, a.n]),
      hrs: Math.round(A.totalHours),
      exp: r2(A.explicitRate),
      fresh: r2(A.freshRate),
      age: r2(A.medianAgeAtSave),
      med: A.likedMedianYear,
      dec: A.likedDecades.map(d => [d.decade, r2(d.share)]),
      oldest: A.oldest ? T(A.oldest.t) : null,
      longest: A.longest ? [...T(A.longest.t), A.longest.t.duration_ms] : null,
      night: r2(share(0, 5)),
      // morning 5-12, afternoon 12-17, evening 17-22, late night 22-5
      day: [share(5, 12), share(12, 17), share(17, 22), share(22, 5)].map(r2),
      since: A.firstLiked ? A.firstLiked.toISOString().slice(0, 7) : null,
      oneHit: r2(A.oneHitShare),
    };
  }

  const rep = A.repeats[0];
  return {
    v: 1, name: String(name || 'Anonymous').slice(0, 40), at: D.fetchedAt,
    ta, tt, era, g: genres, lib,
    rec: A.recent.length ? { n: A.recent.length, min: Math.round(A.recentMinutes), rep: rep ? [...T(rep.t), rep.n] : null } : null,
    cons: r2(A.consistency),
    w: cleanWrapped(wrapped),
  };
}

/** Optional numbers a player typed in from their Spotify Wrapped. */
function cleanWrapped(w) {
  if (!w) return undefined;
  const str = v => (String(v || '').trim().slice(0, 80) || undefined);
  const min = parseInt(String(w.min || '').replace(/[^\d]/g, ''), 10);
  const out = { min: min > 0 && min < 600000 ? min : undefined, artist: str(w.artist), song: str(w.song), genre: str(w.genre), fun: str(w.fun) };
  return Object.values(out).some(v => v !== undefined) ? out : undefined;
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function fromB64url(str) {
  const b = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(b, c => c.charCodeAt(0));
}
async function pipe(bytes, stream) {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());
}

export async function encodeProfile(p) {
  const packed = await pipe(new TextEncoder().encode(JSON.stringify(p)), new CompressionStream('deflate-raw'));
  return PREFIX + toB64url(packed);
}

export async function decodeProfile(code) {
  code = code.trim();
  if (!code.startsWith(PREFIX)) throw new Error('That doesn’t look like a Wavelength share code.');
  let p;
  try {
    const raw = await pipe(fromB64url(code.slice(PREFIX.length)), new DecompressionStream('deflate-raw'));
    p = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    throw new Error('That share code is damaged or incomplete. Ask for it again and copy the whole thing.');
  }
  if (p?.v !== 1 || !p.name || !p.ta) throw new Error('That share code is from an unsupported version.');
  return p;
}

/** Pull every share code out of a blob of pasted text. */
export function findCodes(text) {
  return (text.match(/WL1\.[A-Za-z0-9_-]+/g) || []);
}
