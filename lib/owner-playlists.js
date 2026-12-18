import { cacheInfo, cached, imageUrl, plainDescription, publicTrack, spotifyGet, SpotifyError } from './spotify.js';
import { readShared, writeShared } from './service-cache.js';
import { OWNER_ID } from './owner-auth.js';
import { featuredPlaylistIds } from './featured-playlists.js';

const validId = id => /^[A-Za-z0-9]{22}$/.test(id || '');
// Spotify renamed the playlist "tracks" object to "items" in February 2026.
// Both names are accepted because older apps were migrated at different times.
const contents = playlist => playlist?.items || playlist?.tracks;

export function ownerPlaylists() {
  // A stale copy (Spotify limited or unavailable) is kept only briefly in memory.
  return cached('owner-playlists', value => value.stale ? 60000 : 300000, async () => {
    const page = await spotifyGet('/me/playlists?limit=50');
    // Only playlists the owner created and left public on the profile.
    const items = (page?.items || []).filter(item => validId(item?.id) && item.public === true && item.owner?.id === OWNER_ID).map(item => ({
      id: item.id, uri: 'spotify:playlist:' + item.id, url: 'https://open.spotify.com/playlist/' + item.id,
      name: String(item.name || 'Playlist').slice(0, 200), image: imageUrl(item.images?.[0]?.url), description: plainDescription(item.description),
      total: Number.isInteger(contents(item)?.total) ? contents(item).total : null, checkedAt: Date.now()
    }));
    const saved = cacheInfo(page);
    return { items, truncated: Boolean(page?.next), stale: Boolean(saved.stale), retryAfter: saved.stale ? saved.retryAfter || 60 : 0 };
  });
}

// The two chosen playlists always come first; the other public ones follow.
export function mergePlaylists(featured, owned) {
  const byId = new Map(owned.map(item => [item.id, item]));
  return [...featured.map(item => {
    const live = byId.get(item.id); byId.delete(item.id);
    return { ...item, featured: true, total: live?.total ?? item.total, description: live?.description || '', image: item.image || live?.image || null };
  }), ...byId.values()];
}

const VERIFIED_TTL = 120000, REFUSED_TTL = 120000;
const LIMIT_CODES = ['rate_limited', 'quota_exceeded'];

// Every playlist, the two chosen ones included, must still be public and the
// owner's before its songs are read with the owner token (it can read private ones).
async function confirmPublicOwned(id) {
  const owned = await ownerPlaylists();
  const listed = owned.items.some(item => item.id === id);
  // A stale copy (Spotify limited) may predate the playlist turning private.
  if (!owned.stale && listed) return true;
  if (!owned.stale && !owned.truncated) return false;
  // Only playlists the site shows may be looked up: an invented ID must never
  // make the owner token ask Spotify about it.
  if (!listed && !featuredPlaylistIds.includes(id)) return false;
  // Not in the first page of a longer list, or only an old copy: ask Spotify
  // about this one playlist. On any doubt or error, refuse.
  return cached('playlist-access:' + id, VERIFIED_TTL, async () => {
    try {
      const playlist = await spotifyGet('/playlists/' + id + '?fields=id,public,owner(id)');
      return playlist?.id === id && playlist.public === true && playlist.owner?.id === OWNER_ID;
    } catch { return false; }
  });
}

// Remember non-limit failures for a while so each visitor does not repeat them.
// Rate limits (429) keep using the Retry-After cooldown in spotify.js.
const refusalKey = id => 'playlist-tracks:refused:' + id;
async function readTracks(id) {
  const refused = await readShared(refusalKey(id));
  if (refused?.until > Date.now()) throw new SpotifyError(refused.code, 503, Math.ceil((refused.until - Date.now()) / 1000));
  try {
    let page;
    try { page = await spotifyGet('/playlists/' + id + '/items?limit=50'); }
    catch (error) {
      // Only an address that does not exist justifies the older one.
      if (error.httpStatus !== 404) throw error;
      page = await spotifyGet('/playlists/' + id + '/tracks?limit=50');
    }
    return page;
  } catch (error) {
    if (!LIMIT_CODES.includes(error.code) && !['authorization_required', 'configuration_required'].includes(error.code)) {
      await writeShared(refusalKey(id), { code: error.code || 'temporarily_unavailable', until: Date.now() + REFUSED_TTL }, REFUSED_TTL / 1000);
    }
    throw error;
  }
}

export async function playlistTracks(id) {
  if (!validId(id)) throw new SpotifyError('invalid_resource', 400);
  // Never read arbitrary or private playlists on behalf of a visitor.
  if (!(await confirmPublicOwned(id))) throw new SpotifyError('invalid_resource', 400);
  return cached('playlist-tracks:' + id, 300000, async () => {
    const page = await readTracks(id);
    const tracks = (page?.items || []).map(row => publicTrack(row?.item || row?.track)).filter(Boolean);
    return { id, tracks, total: Number.isInteger(page?.total) ? page.total : tracks.length, checkedAt: Date.now() };
  });
}
