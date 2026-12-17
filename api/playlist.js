import { readOnly, sendFailure } from '../lib/spotify.js';
import { playlistTracks } from '../lib/owner-playlists.js';

export default async function handler(req, res) {
  if (!readOnly(req, res)) return;
  try {
    const data = await playlistTracks(new URL(req.url, 'https://oggspotify.vercel.app').searchParams.get('id'));
    res.setHeader('Cache-Control', 'public, max-age=0, s-maxage=300, stale-while-revalidate=600');
    return res.status(200).json(data);
  } catch (error) { return sendFailure(res, error); }
}
