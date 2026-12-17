import { cached, getToken, publicTrack, spotifyGet } from './spotify.js';

export const topRanges = ['short_term', 'medium_term', 'long_term'];
// The same addresses /api/estatisticas reads, so both share Spotify snapshots.
export const topPath = (type, range) => '/me/top/' + type + '?time_range=' + range + '&limit=5';

// Songs shown in the owner's three rankings (4 weeks, 6 months, 1 year).
export function ownerTopTracks() {
  return cached('owner-top-tracks', value => value.error ? 60000 : 300000, async () => {
    const token = await getToken();
    if (token.scopes && !token.scopes.has('user-top-read')) return { tracks: [], error: null };
    const jobs = await Promise.allSettled(topRanges.map(range => spotifyGet(topPath('tracks', range))));
    const failed = jobs.find(job => job.status === 'rejected')?.reason;
    return {
      tracks: jobs.flatMap(job => job.status === 'fulfilled' ? (job.value?.items || []).map(publicTrack).filter(item => item?.type === 'track') : []),
      error: failed ? { code: failed.code || 'temporarily_unavailable', retryAfter: failed.retryAfter || 0 } : null
    };
  });
}
