import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spotifyRenewal } from '../lib/spotify-renewal.js';
import { prepare, open } from '../tools/reconectar.mjs';
import { createPresenceHandler } from '../lib/presence.js';
import connect from '../api/conectar.js';
import callback from '../api/retorno.js';
import { OWNER_ID } from '../lib/owner-auth.js';

const DAY = 86400000, start = Date.parse('2026-01-01T00:00:00Z');
test('renewal notice follows the 180 day Spotify limit and never guesses a date', () => {
  assert.equal(spotifyRenewal('2026-01-01', start + DAY).status, 'ok');
  assert.deepEqual(spotifyRenewal('2026-01-01', start + 150 * DAY), { status: 'soon', expiresAt: start + 180 * DAY, daysLeft: 30 });
  assert.equal(spotifyRenewal('2026-01-01', start + 180 * DAY).status, 'expired');
  for (const value of ['', undefined, 'ontem', '2027-01-01']) assert.equal(spotifyRenewal(value, start).status, 'unknown');
});
test('visitors never receive the renewal date', async () => {
  process.env.OGG_PRESENCE_SECRET = 'test-only-presence-secret-never-production';
  const res = { setHeader() {}, status() { return this; }, json(body) { this.body = body; return this; } };
  await createPresenceHandler({ store: () => ({}) })({ method: 'GET', url: '/api/presenca?acao=eu', headers: {} }, res);
  assert.equal(res.body.owner, false); assert.equal('spotifyRenewal' in res.body, false);
});
test('the local tool completes the real reconnection flow', async () => {
  const setup = prepare();
  for (const [, name, value] of setup.variables.matchAll(/^(\w+)="([^"]*)"/gm)) process.env[name] = value;
  process.env.SPOTIFY_CLIENT_ID = 'public-test-client'; process.env.SPOTIFY_CLIENT_SECRET = 'test-client-secret';
  const response = () => ({ headers: {}, status(n) { this.code = n; return this; }, setHeader(k, v) { this.headers[k] = v; }, send(b) { this.body = b; return this; }, end() { return this; }, redirect(n, u) { this.location = u; return this; } });
  const first = response(); connect({ method: 'GET', url: setup.link.replace('https://oggspotify.vercel.app', '') }, first);
  const state = new URL(first.location).searchParams.get('state'), original = globalThis.fetch;
  globalThis.fetch = async url => new Response(JSON.stringify(String(url).includes('/api/token') ? { access_token: 'a', refresh_token: 'new-refresh' } : { id: OWNER_ID }));
  try {
    const last = response();
    await callback({ method: 'GET', url: '/api/retorno?code=x&state=' + state, headers: { cookie: first.headers['Set-Cookie'].split(';')[0] } }, last);
    const result = open(last.body.match(/<textarea[^>]*>([^<]+)</)[1], setup.privateKey);
    assert.match(result, /SPOTIFY_REFRESH_TOKEN="new-refresh"/);
    assert.match(result, new RegExp('SPOTIFY_AUTHORIZED_AT="' + new Date().toISOString().slice(0, 10)));
  } finally { globalThis.fetch = original; }
});
test('public page keeps creator access out and uses the light logo', () => {
  const html = readFileSync('public/index.html', 'utf8'), css = readFileSync('public/styles.css', 'utf8');
  assert.doesNotMatch(html, /href="\/criador"|Acesso privado/);
  assert.doesNotMatch(html + readFileSync('public/app.js', 'utf8'), /ogg-orbital\.png/);
  const sizes = [...css.matchAll(/(?:font-size:|font:(?:\d{3} )?)(\d+)px/g)].map(match => Number(match[1]));
  assert.ok(Math.min(...sizes) >= 11);
});
test('the mobile player keeps the YouTube minimum size and one play control per state', () => {
  const css = readFileSync('public/styles.css', 'utf8'), html = readFileSync('public/index.html', 'utf8');
  assert.match(css, /is-floating #youtube-player\{[^}]*width:200px;height:200px/);
  assert.equal(html.split('id="mini-video-play"').length, 2);
});
