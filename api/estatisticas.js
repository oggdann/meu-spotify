import { cacheInfo, cached, getToken, imageUrl, publicTrack, readOnly, sendFailure, spotifyGet, spotifyUrl } from '../lib/spotify.js';
import { topPath } from '../lib/owner-top.js';

export function summarizeRecent(items, now = Date.now()) {
  const unique = new Map();
  for (const item of items || []) {
    const track = publicTrack(item.track), at = Date.parse(item.played_at);
    if (!track || !Number.isFinite(at) || at > now) continue;
    unique.set(track.id + ':' + at, { track, at, artists: item.track.artists || [] });
  }
  return [7, 30].map(days => {
    const rows = [...unique.values()].filter(row => row.at >= now - days * 86400000);
    const tracks = new Map(), artists = new Map();
    for (const row of rows) {
      const song = tracks.get(row.track.id) || { ...row.track, count: 0 };
      song.count++; tracks.set(song.id, song);
      for (const artist of row.artists) {
        if (!/^[A-Za-z0-9]{22}$/.test(artist.id || '')) continue;
        const entry = artists.get(artist.id) || { id: artist.id, name: String(artist.name || 'Artista'), url: 'https://open.spotify.com/artist/' + artist.id, count: 0 };
        entry.count++; artists.set(entry.id, entry);
      }
    }
    return { days, plays: rows.length, trackCount: tracks.size, artistCount: artists.size, minutes: null, sampleOnly: true,
      oldestRecord: rows.length ? new Date(Math.min(...rows.map(row => row.at))).toISOString() : null,
      artists: [...artists.values()].sort((a, b) => b.count - a.count).slice(0, 5),
      tracks: [...tracks.values()].sort((a, b) => b.count - a.count).slice(0, 5) };
  });
}
const ranges = { semestre: 'medium_term', ano: 'long_term' };
async function topRanking(range, token) {
  if (token.scopes && !token.scopes.has('user-top-read')) return { availability: 'permission_required', retryAfter: 0, artists: [], tracks: [] };
  const jobs = await Promise.allSettled(['artists', 'tracks'].map(type => spotifyGet(topPath(type, range))));
  const failed = jobs.find(job => job.status === 'rejected');
  return {
    availability: failed ? failed.reason?.code || 'temporarily_unavailable' : jobs.some(job => cacheInfo(job.value).stale) ? 'stale' : 'ready',
    retryAfter: Math.max(...jobs.map(job => job.reason?.retryAfter || cacheInfo(job.value).retryAfter || 0)),
    artists: failed ? [] : (jobs[0].value?.items || []).filter(item => /^[A-Za-z0-9]{22}$/.test(item.id || '')).map(item => ({ id: item.id, name: String(item.name || 'Artista'), image: imageUrl(item.images?.[0]?.url), url: spotifyUrl(item.external_urls?.spotify) })),
    tracks: failed ? [] : (jobs[1].value?.items || []).map(publicTrack).filter(Boolean)
  };
}
export default async function handler(req, res) {
  if (!readOnly(req, res)) return;
  try {
    const period = new URL(req.url || '/', 'https://oggspotify.vercel.app').searchParams.get('periodo');
    if (Object.hasOwn(ranges, period || '')) {
      const top = await cached('top:' + period, 300000, async () => topRanking(ranges[period], await getToken()));
      res.setHeader('Cache-Control', top.availability === 'ready' ? 'public, max-age=0, s-maxage=3600, stale-while-revalidate=7200' : 'no-store');
      return res.status(200).json({ period, top });
    }
    const data = await cached('listening-stats', 300000, async () => {
      const token = await getToken();
      const [recentJob, topJob] = await Promise.allSettled([spotifyGet('/me/player/recently-played?limit=50'), topRanking('short_term', token)]);
      const recent = recentJob, top = { period: 'last_four_weeks', ...topJob.value };
      const now = Date.now();
      return { sampleSize: recent.status === 'fulfilled' ? recent.value?.items?.length || 0 : 0,
        periods: summarizeRecent(recent.status === 'fulfilled' ? recent.value?.items : [], now),
        recentAvailability: recent.status === 'fulfilled' ? (cacheInfo(recent.value).stale ? 'stale' : 'ready') : recent.reason?.code || 'temporarily_unavailable',
        retryAfter: Math.max(recent.reason?.retryAfter || cacheInfo(recent.value).retryAfter || 0, top.retryAfter || 0),
        exactMinutesAvailability: 'not_provided_by_spotify_api', top, checkedAt: now };
    });
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(data);
  } catch (error) { return sendFailure(res, error); }
}
