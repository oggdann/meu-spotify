import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';

const MINE = 'dq78sjzflg084c1ibpjuo8gjc', NEW = 'a'.repeat(22), HIDDEN = 'b'.repeat(22), OTHER = 'c'.repeat(22), FEATURED = '306AubstP6UatfIUhynAX8', SONG = 'd'.repeat(22);
const list = JSON.stringify({ items: [
  { id: NEW, name: 'Nova do OGG', public: true, owner: { id: MINE }, images: [], items: { total: 12 } },
  { id: FEATURED, name: 'SUPRASSUMO', public: true, owner: { id: MINE }, images: [], tracks: { total: 40 } },
  { id: HIDDEN, name: 'segredo', public: false, owner: { id: MINE }, images: [] },
  { id: OTHER, name: 'de outra pessoa', public: true, owner: { id: 'alguem' }, images: [] }
] });
const song = JSON.stringify({ type: 'track', id: SONG, name: 'Som', artists: [{ id: 'e'.repeat(22), name: 'Artista' }], album: { name: 'Disco', images: [] }, external_urls: {}, duration_ms: 1000 });
function scenario(body) {
  const code = `process.env.SPOTIFY_CLIENT_ID='id';process.env.SPOTIFY_CLIENT_SECRET='never-public-secret';process.env.SPOTIFY_REFRESH_TOKEN='never-public-refresh';
    const calls=[],json=(data,status=200)=>new Response(JSON.stringify(data),{status});const response=()=>({code:200,headers:{},setHeader(){},status(n){this.code=n;return this},json(data){this.body=data;return this}});
    const list=${list},song=${song};const base=url=>url.includes('/oembed?')?json({title:'Escolhida'}):url.includes('/api/token')?json({access_token:'x',expires_in:3600,scope:'user-read-recently-played user-top-read'}):url.includes('/me/playlists')?json(list):url.endsWith('/me')?json({id:'${MINE}',display_name:'ogg'}):null;` + body;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); return JSON.parse(r.stdout);
}
test('new public playlists appear after the chosen ones; private and foreign ones never do', () => {
  const r = scenario(`globalThis.fetch=async u=>base(String(u))||json({items:[]});const {default:h}=await import('./api/biblioteca.js');const r=response();await h({method:'GET'},r);console.log(JSON.stringify(r.body));`);
  assert.deepEqual(r.playlists.map(p => p.id), [FEATURED, '5Q6OaPkyTIu8CaZSg4fwVr', NEW]);
  assert.equal(r.playlists[0].total, 40); assert.equal(r.playlists[2].total, 12);
  assert.doesNotMatch(JSON.stringify(r), /segredo|outra pessoa|never-public/);
});
test('playlist songs read the new "items" format and the previous "tracks" one', () => {
  const run = fetcher => scenario(`globalThis.fetch=async u=>{u=String(u);calls.push(u);${fetcher}return base(u)||json({items:[]})};const {default:h}=await import('./api/playlist.js');const r=response();await h({method:'GET',url:'/api/playlist?id=${NEW}'},r);console.log(JSON.stringify(r));`);
  const current = run(`if(u.includes('/items?'))return json({total:1,items:[{item:song}]});`);
  const legacy = run(`if(u.includes('/items?'))return json({},404);if(u.includes('/tracks?'))return json({total:1,items:[{track:song}]});`);
  for (const r of [current, legacy]) { assert.equal(r.code, 200); assert.equal(r.body.tracks[0].title, 'Som'); assert.equal(r.body.total, 1); }
});
test('visitors cannot read private or arbitrary playlists through the site', () => {
  for (const id of [HIDDEN, OTHER, 'x', '']) {
    const r = scenario(`globalThis.fetch=async u=>{u=String(u);calls.push(u);return base(u)||json({items:[{item:song}]})};const {default:h}=await import('./api/playlist.js');const r=response();await h({method:'GET',url:'/api/playlist?id=${id}'},r);console.log(JSON.stringify({code:r.code,calls}));`);
    assert.equal(r.code, 400); assert.ok(r.calls.every(url => !/\/playlists\/[^?]+\/(items|tracks)/.test(url)));
  }
});
test('longer rankings use the official Spotify ranges and ignore unknown ones', () => {
  const run = period => scenario(`globalThis.fetch=async u=>{u=String(u);calls.push(u);return base(u)||json({items:[]})};const {default:h}=await import('./api/estatisticas.js');const r=response();await h({method:'GET',url:'/api/estatisticas?periodo=${period}'},r);console.log(JSON.stringify({body:r.body,calls}));`);
  assert.equal(run('semestre').calls.filter(url => url.includes('medium_term')).length, 2);
  assert.equal(run('ano').calls.filter(url => url.includes('long_term')).length, 2);
  assert.equal(run('toString').body.top.period, 'last_four_weeks');
});
const SECOND = '5Q6OaPkyTIu8CaZSg4fwVr';
const playlistRun = (fetcher, id, extra = '') => scenario(`globalThis.fetch=async u=>{u=String(u);calls.push(u);${fetcher}return base(u)||json({items:[]})};const {default:h}=await import('./api/playlist.js');const r=response();await h({method:'GET',url:'/api/playlist?id=${id}'},r);${extra}console.log(JSON.stringify({code:r.code,body:r.body,calls}));`);
const trackReads = calls => calls.filter(url => /\/playlists\/[^/?]+\/(items|tracks)/.test(url));
test('chosen playlists are confirmed too: a chosen playlist turned private is never read with the owner token', () => {
  const hidden = JSON.stringify({ items: [{ id: FEATURED, name: 'SUPRASSUMO', public: false, owner: { id: MINE }, images: [] }] });
  for (const [fetcher, id] of [[`if(u.includes('/me/playlists'))return json(${hidden});`, FEATURED], ['', SECOND]]) {
    const r = playlistRun(fetcher + `if(u.includes('/items?'))return json({total:1,items:[{item:song}]});`, id);
    assert.equal(r.code, 400); assert.equal(r.body.error, 'invalid_resource'); assert.deepEqual(trackReads(r.calls), []);
  }
});
test('a truncated owner list confirms the playlist directly and refuses on doubt or error', () => {
  const truncated = `if(u.includes('/me/playlists'))return json({...list,next:'https://api.spotify.com/v1/me/playlists?offset=50'});`;
  const run = check => playlistRun(truncated + `if(u.includes('/playlists/${SECOND}?'))return ${check};if(u.includes('/items?'))return json({total:1,items:[{item:song}]});`, SECOND,
    `const again=response();await h({method:'GET',url:'/api/playlist?id=${SECOND}'},again);`);
  const ok = run(`json({id:'${SECOND}',public:true,owner:{id:'${MINE}'}})`);
  assert.equal(ok.code, 200); assert.equal(ok.body.tracks[0].title, 'Som');
  const checks = ok.calls.filter(url => url.includes('/playlists/' + SECOND + '?'));
  assert.equal(checks.length, 1, 'verification is cached'); assert.match(checks[0], /fields=id%2Cpublic%2Cowner%28id%29|fields=id,public,owner\(id\)/);
  for (const check of [`json({id:'${SECOND}',public:false,owner:{id:'${MINE}'}})`, `json({id:'${SECOND}',public:true,owner:{id:'alguem'}})`, `json({id:'${SECOND}',owner:{id:'${MINE}'}})`, `json({},404)`, `json({},500)`]) {
    const r = run(check);
    assert.equal(r.code, 400, check); assert.equal(r.body.error, 'invalid_resource'); assert.deepEqual(trackReads(r.calls), []);
  }
});
test('an invented playlist ID never makes the owner token ask Spotify about it', () => {
  const RANDOM = 'z'.repeat(22);
  const truncated = `if(u.includes('/me/playlists'))return json({...list,next:'https://api.spotify.com/v1/me/playlists?offset=50'});`;
  const r = playlistRun(truncated + `if(u.includes('/playlists/${RANDOM}?'))return json({id:'${RANDOM}',public:true,owner:{id:'${MINE}'}});`, RANDOM);
  assert.equal(r.code, 400); assert.equal(r.body.error, 'invalid_resource');
  assert.deepEqual(r.calls.filter(url => url.includes(RANDOM)), [], 'no Spotify call carries the invented ID');
});
test('the older "tracks" address is tried only when "items" does not exist', () => {
  for (const status of [403, 500, 502]) {
    const r = playlistRun(`if(u.includes('/items?'))return json({},${status});if(u.includes('/tracks?'))return json({total:1,items:[{track:song}]});`, NEW);
    assert.equal(r.code, 503, String(status)); assert.equal(trackReads(r.calls).length, 1); assert.ok(trackReads(r.calls).every(url => url.includes('/items?')));
  }
  const timeout = playlistRun(`if(u.includes('/items?'))throw new DOMException('timeout','TimeoutError');if(u.includes('/tracks?'))return json({total:1,items:[{track:song}]});`, NEW);
  assert.equal(timeout.code, 503); assert.equal(trackReads(timeout.calls).length, 1);
  const r = scenario(`globalThis.fetch=async u=>{u=String(u);if(u.includes('/items?'))return json({},404);return base(u)||json({})};const {spotifyGet,SpotifyError}=await import('./lib/spotify.js');let e;try{await spotifyGet('/playlists/${NEW}/items?limit=50')}catch(error){e=error}const plain=new SpotifyError('x',400);console.log(JSON.stringify({code:e.code,status:e.status,httpStatus:e.httpStatus,plain:plain.httpStatus}));`);
  assert.equal(r.code, 'temporarily_unavailable'); assert.equal(r.status, 503); assert.equal(r.httpStatus, 404); assert.equal(r.plain, 0);
});
test('a refused playlist is remembered for two minutes instead of being retried for every visitor', () => {
  const r = scenario(`let clock=Date.parse('2026-12-17T12:00:00Z');Date.now=()=>clock;globalThis.fetch=async u=>{u=String(u);calls.push(u);if(u.includes('/items?'))return json({},403);return base(u)||json({items:[]})};const {default:h}=await import('./api/playlist.js');const visit=async()=>{const r=response();await h({method:'GET',url:'/api/playlist?id=${NEW}'},r);return {code:r.code,error:r.body.error,reads:calls.filter(u=>/\\/playlists\\/[^/?]+\\/(items|tracks)/.test(u)).length}};const a=await visit(),b=await visit();clock+=121000;const c=await visit();console.log(JSON.stringify({a,b,c}));`);
  assert.equal(r.a.code, 503); assert.equal(r.a.reads, 1);
  assert.equal(r.b.code, 503); assert.equal(r.b.error, r.a.error); assert.equal(r.b.reads, 1);
  assert.equal(r.c.reads, 2);
});
test('an old copy of the owner list is not enough: the playlist is confirmed again before its songs are read', () => {
  const run = check => scenario(`let clock=1000;Date.now=()=>clock;let limited=false;globalThis.fetch=async u=>{u=String(u);calls.push(u);if(u.includes('/me/playlists')&&limited)return json({error:'limited'},429,{'Retry-After':'30'});if(u.includes('/playlists/${NEW}?'))return ${check};if(u.includes('/items?'))return json({total:1,items:[{item:song}]});return base(u)||json({items:[]})};const {ownerPlaylists}=await import('./lib/owner-playlists.js');await ownerPlaylists();clock+=900001;limited=true;calls.length=0;const {default:h}=await import('./api/playlist.js');const r=response();await h({method:'GET',url:'/api/playlist?id=${NEW}'},r);console.log(JSON.stringify({code:r.code,body:r.body,calls}));`);
  const ok = run(`json({id:'${NEW}',public:true,owner:{id:'${MINE}'}})`);
  assert.equal(ok.code, 200); assert.equal(ok.calls.filter(url => url.includes('/playlists/' + NEW + '?')).length, 1);
  const hidden = run(`json({id:'${NEW}',public:false,owner:{id:'${MINE}'}})`);
  assert.equal(hidden.code, 400); assert.deepEqual(trackReads(hidden.calls), []);
});
