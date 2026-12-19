import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=path=>readFileSync(new URL('../public/'+path,import.meta.url),'utf8'),motion=read('motion.js'),html=read('index.html'),css=read('styles.css');
test('motion loads before the app and brings no third-party code',()=>{
  assert.ok(html.indexOf('/motion.js?')>0&&html.indexOf('/motion.js?')<html.indexOf('/app.js?'));
  assert.deepEqual([...motion.matchAll(/https?:\/\/[^'"\s]+/g)].map(m=>m[0]).filter(url=>url!=='http://www.w3.org/2000/svg'),[]);
});
test('every element the scripts look for exists in the page',()=>{
  const dynamic=new Set(['youtube-player']);
  for(const file of ['app.js','motion.js','community.js'])for(const [,id] of read(file).matchAll(/(?:\$|\bnode|getElementById)\('([a-z][a-z-]*)'\)/g))if(!dynamic.has(id))assert.ok(html.includes('id="'+id+'"'),file+': '+id);
});
test('the visitor can stop the movement and the system preference is the default',()=>{
  assert.match(html,/id="motion-toggle"[^>]*aria-label="Pausar movimento"/);assert.doesNotMatch(html,/id="motion-toggle"[^>]*aria-pressed/);assert.match(motion,/prefers-reduced-motion: reduce/);assert.match(motion,/localStorage\.setItem\('ogg-movimento'/);
  assert.match(css,/\.calm \*[^{]*\{animation:none!important;transition:none!important\}/);assert.match(css,/@media\(prefers-reduced-motion:reduce\)/);
});
test('without WebGL the page keeps the colours of the cover',()=>{assert.match(css,/\.no-ink body\{background:[^}]*var\(--glow\)/);assert.match(motion,/classList\.toggle\('no-ink', !ready\)/);});
test('the artwork is never cropped, filtered or covered',()=>{
  for(const [,rule] of css.matchAll(/([^{}]*(?:album-art|played-cover|record-cover|rank-link img)[^{}]*\{[^}]*\})/g))assert.doesNotMatch(rule,/object-fit:cover|[^-]filter:|mix-blend|rotate/,rule);
});
test('motion survives pausing and turning back on, and stays still when paused',()=>{
  assert.match(motion,/splash\(from\) \{.*drops = \[\{ at, age: 0, force: 1 \}\]; \},/,'one drop on restart, never past the uniform array');
  assert.match(motion,/drops\.slice\(-6\)\.forEach/);
  assert.match(motion,/function enter\(item\) \{\n    if \(still\)/,'paused titles appear without animation');
  assert.match(motion,/near = still \|\| touch \? 0 : pointer\.near/);
  assert.match(motion,/function wake\(\) \{ if \(live &&/,'nothing is drawn before app.js is ready');
});
test('the comet never crosses artwork or the video, and covers keep the Spotify mark size',()=>{
  assert.match(motion,/#inline-video-slot, \.cover-image, \.played-cover/);
  assert.match(css,/svg:has\(use\[href="#i-spotify"\]\)\{width:22px;height:22px;color:#fff\}/);
  assert.match(css,/html\.sheet-lock\{overflow:hidden\}/);
});
test('titles wait for a font that really answers and never run past the screen',()=>{
  const app=readFileSync('public/app.js','utf8');
  assert.match(app,/measureWord\('mno', 150\) > measureWord\('mno', 50\) \* 1\.3/,'the fallback font is never measured as the title font');
  assert.match(app,/addEventListener\?\.\('loadingdone', remeasure\)/,'a late font is measured again');
  assert.match(app,/if \(real > width \+ 1\) span\.style\.fontSize/);
  assert.match(motion,/getBoundingClientRect\(\)\.width > item\.width \+ 2/,'the drawn width has the last word');
  assert.match(css,/\.guest-form,\.owner-composer\{display:grid;grid-template-columns:minmax\(0,1fr\)/);
});
test('the online light is green while playing and amber when it stops',()=>{
  const app=readFileSync('public/app.js','utf8');
  assert.match(css,/\.live-dot\{--light:#2bee6b/);assert.match(css,/\.live-dot\.offline\{--light:#ffb02e\}/);
  assert.match(css,/\.live-dot\.offline::before\{animation:none/);
  assert.match(app,/classList\.toggle\('offline', !data\.isPlaying\)/);
});
test('phone details: taps ripple on iPhone, zoom never moves the video, the deck remembers its cover',()=>{
  const app=readFileSync('public/app.js','utf8');
  assert.match(motion,/addEventListener\('pointerup', event => \{ const press = pointer\.press; if \(event\.pointerType === 'touch'/);
  assert.match(app,/visualViewport\?\.height \|\| 0\) \* \(window\.visualViewport\?\.scale \|\| 1\)/);
  assert.match(motion,/item\.uri \+ item\.playedAt === kept/);
  assert.match(css,/--gutter:max\(clamp\(20px,4\.4vw,64px\),env\(safe-area-inset-left\),env\(safe-area-inset-right\)\)/);
});
test('the wall is only fetched when someone comes near it, and at once without observer support',()=>{
  const wall=readFileSync('public/community.js','utf8');
  assert.match(wall,/let near=!\('IntersectionObserver' in window\)/);
  assert.ok(wall.indexOf('if(!near)return;')<wall.indexOf("json('/api/mural?acao=listar"));
  assert.match(wall,/arrival\.disconnect\(\);near=true;refresh\(\)/);
});
