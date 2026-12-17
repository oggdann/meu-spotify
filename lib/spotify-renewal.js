// Spotify expires refresh tokens 180 days after the owner authorizes the app.
// Refreshing does not extend it, and the API does not expose the issue date.
const DAY = 86400000;
export function spotifyRenewal(value = process.env.SPOTIFY_AUTHORIZED_AT, now = Date.now()) {
  const start = /^\d{4}-\d{2}-\d{2}$/.test(value || '') ? Date.parse(value + 'T00:00:00Z') : NaN;
  if (!Number.isFinite(start) || start > now + DAY) return { status: 'unknown' };
  const expiresAt = start + 180 * DAY, daysLeft = Math.ceil((expiresAt - now) / DAY);
  return { status: daysLeft <= 0 ? 'expired' : daysLeft <= 30 ? 'soon' : 'ok', expiresAt, daysLeft: Math.max(0, daysLeft) };
}
