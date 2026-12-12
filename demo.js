// Generates fake data shaped like Spotify Web API responses, so the dashboard
// can be previewed without logging in. All names are invented.

export function makeDemoData(seedInit = 20261211, name = 'Demo Listener') {
  let seed = seedInit;
  const rnd = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const weighted = (items, w) => {
    const total = items.reduce((s, x) => s + w(x), 0);
    let r = rnd() * total;
    for (const x of items) { r -= w(x); if (r <= 0) return x; }
    return items[items.length - 1];
  };
  const iso = d => d.toISOString().replace(/\.\d+Z$/, 'Z');
  const day = d => d.toISOString().slice(0, 10);
  const now = new Date();

  const A1 = ['Velvet', 'Neon', 'Paper', 'Glass', 'Hollow', 'Silver', 'Static', 'Lunar', 'Golden', 'Quiet', 'Wild', 'Electric', 'Midnight', 'Copper', 'Saint', 'Pale', 'Coral', 'Ivory'];
  const A2 = ['Harbor', 'Foxes', 'Atlas', 'Parade', 'Season', 'Lanterns', 'Machines', 'Rivers', 'Choir', 'Arcade', 'Tides', 'Satellites', 'Orchard', 'Echo', 'Motel', 'Kites', 'Signal'];
  const W1 = ['Summer', 'Falling', 'Golden', 'Late', 'Blue', 'Paper', 'Slow', 'Electric', 'Lost', 'Bright', 'Cold', 'Soft', 'Midnight', 'Wild', 'Little', 'Second', 'Neon', 'Empty'];
  const W2 = ['Hours', 'Lights', 'Signal', 'Hearts', 'Weather', 'Dreams', 'Motion', 'Fever', 'Rain', 'Static', 'Gardens', 'Lines', 'Waves', 'Ghosts', 'Roads', 'Rooms', 'Sky', 'Feeling'];
  const SCENES = [
    ['indie pop', 'bedroom pop', 'dream pop'],
    ['alt r&b', 'neo soul', 'r&b'],
    ['shoegaze', 'dream pop', 'noise pop'],
    ['synthwave', 'synthpop', 'new wave'],
    ['uk garage', 'house', 'electronica'],
    ['jazz rap', 'hip hop', 'lo-fi beats'],
    ['folk', 'indie folk', 'singer-songwriter'],
    ['modern rock', 'garage rock', 'post-punk'],
  ];

  // Artists
  const names = new Set();
  const artists = [];
  for (let i = 0; i < 60; i++) {
    let n; do { n = `${pick(A1)} ${pick(A2)}`; } while (names.has(n));
    names.add(n);
    const scene = pick(SCENES);
    const genres = [...new Set([scene[0], pick(scene), ...(rnd() < 0.4 ? [pick(scene)] : [])])];
    const debut = rnd() < 0.18 ? 1965 + Math.floor(rnd() * 35) : 2004 + Math.floor(rnd() * 21);
    artists.push({
      id: 'demo-artist-' + i, name: n, genres, images: [], type: 'artist',
      _love: rnd() ** 2.5, _recent: rnd() ** 3, _debut: debut,
    });
  }

  // Tracks
  const tracks = [];
  for (const a of artists) {
    const nAlbums = 1 + Math.floor(rnd() * 4);
    for (let k = 0; k < nAlbums; k++) {
      const y = Math.min(2026, a._debut + Math.floor(rnd() * 14));
      const rel = new Date(Date.UTC(y, Math.floor(rnd() * 12), 1 + Math.floor(rnd() * 28)));
      if (rel > now) continue;
      const type = rnd() < 0.55 ? 'album' : rnd() < 0.85 ? 'single' : 'compilation';
      const album = { name: `${pick(W1)} ${pick(W2)}`, album_type: type, release_date: day(rel), release_date_precision: 'day', images: [] };
      const n = type === 'single' ? 1 + Math.floor(rnd() * 2) : 6 + Math.floor(rnd() * 6);
      for (let j = 0; j < n; j++) {
        const feat = rnd() < 0.12 ? [pick(artists)] : [];
        tracks.push({
          id: `demo-track-${tracks.length}`, name: `${pick(W1)} ${pick(W2)}`,
          duration_ms: Math.round((140 + rnd() * 170 + (rnd() < 0.05 ? 300 : 0)) * 1000),
          explicit: rnd() < 0.22, artists: [{ id: a.id, name: a.name }, ...feat.filter(f => f !== a).map(f => ({ id: f.id, name: f.name }))],
          album, _a: a, _rel: rel,
        });
      }
    }
  }
  const clean = t => { const { _a, _rel, ...rest } = t; return rest; };
  const cleanA = a => { const { _love, _recent, _debut, ...rest } = a; return rest; };

  // Liked songs, growing over time, saved mostly in the evenings
  const start = new Date(2019, 2, 1).getTime();
  const liked = [];
  const used = new Set();
  const hourW = h => [1, .5, .3, .2, .1, .1, .3, .8, 1.2, 1.4, 1.5, 1.6, 2, 1.8, 1.6, 1.7, 2, 2.4, 2.8, 3.2, 3.6, 3.6, 3, 2][h];
  for (let i = 0; i < 1150; i++) {
    const t = weighted(tracks, x => 0.05 + x._a._love + (x._rel.getFullYear() >= 2022 ? 0.25 : 0));
    if (used.has(t.id)) continue;
    used.add(t.id);
    const f = Math.sqrt(rnd());
    let added = new Date(start + f * (now - start));
    if (added < t._rel) added = new Date(t._rel.getTime() + rnd() * Math.min(now - t._rel, 200 * 864e5));
    added.setHours(weighted([...Array(24).keys()], hourW), Math.floor(rnd() * 60));
    if ((added.getDay() === 0 || added.getDay() === 6) && rnd() < 0.3) added.setHours(11 + Math.floor(rnd() * 6));
    if (added > now) added = new Date(now - rnd() * 864e5 * 5);
    liked.push({ added_at: iso(added), track: clean(t) });
  }
  liked.sort((a, b) => (a.added_at < b.added_at ? 1 : -1));

  // Top artists and tracks per range
  const score = {
    long_term: a => a._love + rnd() * 0.08,
    medium_term: a => a._love * 0.7 + a._recent * 0.3 + rnd() * 0.08,
    short_term: a => a._love * 0.35 + a._recent * 0.65 + rnd() * 0.12,
  };
  const top = { artists: {}, tracks: {} };
  for (const r of Object.keys(score)) {
    const s = new Map(artists.map(a => [a.id, score[r](a)]));
    top.artists[r] = [...artists].sort((x, y) => s.get(y.id) - s.get(x.id)).slice(0, 50).map(cleanA);
    top.tracks[r] = tracks.map(t => [t, s.get(t._a.id) * (0.4 + rnd())])
      .sort((x, y) => y[1] - x[1]).slice(0, 50).map(([t]) => clean(t));
  }

  // Recently played: 50 plays over the last ~2 days, with some repeats
  const recent = [];
  let at = now.getTime() - 20 * 6e4;
  const pool = top.tracks.short_term.slice(0, 20);
  while (recent.length < 50) {
    const t = rnd() < 0.55 ? pick(pool.slice(0, 8)) : pick(pool);
    recent.push({ played_at: iso(new Date(at)), track: t });
    at -= t.duration_ms + (rnd() < 0.12 ? rnd() * 6 * 3.6e6 : rnd() * 3e4);
  }

  return {
    me: { display_name: name, id: 'demo', images: [], product: 'premium' },
    top, recent, liked, likedTotal: liked.length, fetchedAt: Date.now(),
  };
}
