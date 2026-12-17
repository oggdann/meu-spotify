import { cached, ownerNow, publicTrack, readOnly, sendFailure, spotifyGet, SpotifyError } from '../lib/spotify.js';
import { resolveVideo, verifiedVideos } from '../lib/youtube.js';
import { playlistTracks } from '../lib/owner-playlists.js';
import { ownerTopTracks } from '../lib/owner-top.js';

const validId = id => /^[A-Za-z0-9]{22}$/.test(id || '');
const recentTracks = () => cached('video-recent', 60000, async () => {
  const data = await spotifyGet('/me/player/recently-played?limit=50');
  return (data?.items || []).map(row => publicTrack(row.track)).filter(item => item?.type === 'track');
});

// Public requests may only search songs the site already shows: the current
// song, the recent ones, the owner rankings and a public owner playlist.
// Never become an arbitrary search proxy that consumes the owner's quota.
async function collectionTrack(id, playlist) {
  const sources = [
    ...(playlist ? [async () => (await playlistTracks(playlist)).tracks] : []),
    async () => { const now = await ownerNow(); return now.id === id && now.type === 'track' ? [now] : []; },
    recentTracks,
    async () => {
      const top = await ownerTopTracks();
      if (!top.tracks.some(item => item.id === id) && top.error) throw new SpotifyError(top.error.code, 503, top.error.retryAfter);
      return top.tracks;
    }
  ];
  let failure = null;
  for (const [index, source] of sources.entries()) {
    try {
      const track = (await source()).find(item => item?.id === id && item.type === 'track');
      if (track) return track;
    } catch (error) {
      // playlistTracks already refuses private, foreign and unknown playlists.
      if (playlist && index === 0 && error?.code === 'invalid_resource') throw new SpotifyError('invalid_playlist', 400);
      failure ||= error;
    }
  }
  // Unsure because a source failed: report it instead of claiming "not found".
  if (failure) throw failure;
  return null;
}

export default async function handler(req, res) {
  if (!readOnly(req, res)) return;
  const params = new URL(req.url, 'https://oggspotify.vercel.app').searchParams;
  const id = params.get('track'), playlist = params.get('playlist');
  if (!validId(id)) return res.status(400).json({ error: 'invalid_track' });
  if (playlist !== null && !validId(playlist)) { res.setHeader('Cache-Control', 'no-store'); return res.status(400).json({ error: 'invalid_playlist' }); }
  try {
    let result;
    if (verifiedVideos[id]) result = await resolveVideo({ id });
    else if (!process.env.YOUTUBE_API_KEY) result = { videoId: null, reason: 'search_not_configured' };
    else {
      const track = await collectionTrack(id, playlist);
      if (!track) { res.setHeader('Cache-Control', 'no-store'); return res.status(404).json({ error: 'track_not_in_collection' }); }
      result = await resolveVideo(track);
    }
    res.setHeader('Cache-Control', result.videoId ? 'public, max-age=3600, s-maxage=86400' : 'public, max-age=0, s-maxage=60');
    return res.status(200).json({ trackId: id, ...result });
  } catch (error) { return sendFailure(res, error); }
}
