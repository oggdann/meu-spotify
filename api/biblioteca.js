import { cacheInfo, cached, getToken, imageUrl, publicTrack, readOnly, sendFailure, spotifyGet, spotifyUrl } from '../lib/spotify.js';
import {featuredPlaylists} from '../lib/featured-playlists.js';
import {mergePlaylists,ownerPlaylists} from '../lib/owner-playlists.js';
import {ownerPhoto} from '../lib/owner-photo.js';

export default async function handler(req, res) {
  if (!readOnly(req, res)) return;
  try {
    // A failed owner playlist list is kept for one minute, not five.
    const data = await cached('library', value => value.availability.owned === 'ready' ? 300000 : 60000, async () => {
      const [owner,photo] = await Promise.all([spotifyGet('/me').catch(() => ({id:'dq78sjzflg084c1ibpjuo8gjc',display_name:'ogg',external_urls:{spotify:'https://open.spotify.com/user/dq78sjzflg084c1ibpjuo8gjc'}})),ownerPhoto()]);
      if (!owner?.id) throw new Error('Profile unavailable');
      const profile = { id: owner.id, name: String(owner.display_name || 'Daniel Victor'), image: photo?.image || imageUrl(owner.images?.[0]?.url), url: spotifyUrl(owner.external_urls?.spotify) };
      const [playlists, recent, owned] = await Promise.allSettled([
        featuredPlaylists(),
        (async()=>{const token=await getToken();if(token.scopes&&!token.scopes.has('user-read-recently-played'))throw {code:'permission_required'};return spotifyGet('/me/player/recently-played?limit=50');})(),
        ownerPlaylists()
      ]);
      return { profile, playlists: mergePlaylists(playlists.status === 'fulfilled' ? playlists.value.items : [], owned.status === 'fulfilled' ? owned.value.items : []),
        recent: recent.status === 'fulfilled' ? (recent.value?.items || []).map(row => ({ ...publicTrack(row.track), playedAt: row.played_at })).filter(row => row.id) : [],
        availability: { playlists: playlists.status === 'fulfilled' ? (playlists.value.stale ? 'stale' : 'ready') : playlists.reason?.code || 'temporarily_unavailable', recent: recent.status === 'fulfilled' ? (cacheInfo(recent.value).stale ? 'stale' : 'ready') : recent.reason?.code || 'temporarily_unavailable',
          // The owner's other public playlists (/me/playlists), apart from the two chosen ones.
          owned: owned.status === 'fulfilled' ? (owned.value.stale ? 'stale' : 'ready') : owned.reason?.code || 'temporarily_unavailable' },
        // Recent-history cooldown must not stop automatic playlist cover refresh,
        // but a failed owner playlist list must be asked for again.
        retryAfter: Math.max(playlists.reason?.retryAfter || playlists.value?.retryAfter || 0, owned.status === 'fulfilled' ? owned.value.retryAfter || 0 : owned.reason?.retryAfter || 0),
        playlistsTruncated: owned.status === 'fulfilled' && owned.value.truncated, checkedAt: Date.now() };
    });
    res.setHeader('Cache-Control', data.availability.owned === 'ready' ? 'public, max-age=0, s-maxage=300, stale-while-revalidate=600' : 'public, max-age=0, s-maxage=60, stale-while-revalidate=60');
    return res.status(200).json(data);
  } catch (error) { return sendFailure(res, error); }
}
