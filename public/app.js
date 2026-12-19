/* OGG / personal frequency. Owner credentials never leave the server. */
const $ = id => document.getElementById(id);
const state = { now: null, library: null, controller: null, spotifyController: null, spotifyReady: false, spotifyUri: null, provider: 'spotify', preferred: 'auto', transitioning: false, unavailable: false, api: null, loadedUri: null, selected: null, follow: true, wantsAudio: true, audible: false, ready: false, pendingPlay: false, retryMs: 8000, failures: 0 };
const calm = () => window.oggMotion ? window.oggMotion.still : matchMedia('(prefers-reduced-motion: reduce)').matches;
const iconNS = 'http://www.w3.org/2000/svg';
let pollTimer, libraryTimer, statsTimer, autoplayTimer, videoBufferTimer, toastTimer, iframeLoading = false, spotifyCreating = false;
let selectionId = 0, youtubeLoading = false, youtubeReady = false, youtubePlayer = null, youtubePlayerReady = false, youtubeAdapter = null, youtubeUri = null, youtubeVideo = null, youtubeStarted = false;
const videoMatches = new Map();
let youtubeVisible = !('IntersectionObserver' in window);
let videoHasBeenVisible = false, miniVideoDismissed = false, videoPlacementQueued = false;

// The iframe stays in one DOM location. Resizing/repositioning the same surface
// avoids the playback reset caused by moving an iframe between containers.
function placeYouTube() {
  const slot = $('inline-video-slot');
  if (state.provider !== 'youtube' || slot.hidden || state.unavailable) {
    slot.classList.remove('is-floating'); document.body.classList.remove('video-floating');
    $('mini-video-toolbar').hidden = true; return;
  }
  const rect = $('cover-image').getBoundingClientRect();
  const width = document.documentElement.clientWidth || window.innerWidth;
  // The whole screen: neither pinch zoom nor the keyboard may move or pause the video.
  const height = Math.max(window.innerHeight || 0, (window.visualViewport?.height || 0) * (window.visualViewport?.scale || 1));
  const visibleWidth = Math.max(0, Math.min(rect.right, width) - Math.max(rect.left, 0));
  const header = document.querySelector?.('.top')?.getBoundingClientRect().bottom || 0;
  const visibleHeight = Math.max(0, Math.min(rect.bottom, height) - Math.max(rect.top, header));
  // Nothing may cover the player: once the cover reaches the sticky header, the video leaves it.
  // The header fades out a little below its edge; coming back asks for a bit more room,
  // so the video doesn't jump back and forth at the limit.
  const fade = !document.documentElement.classList.contains('scrolled') ? -1 : (width <= 820 ? 14 : 34) + (slot.classList.contains('is-floating') ? 16 : 0);
  const coverVisible = rect.width > 0 && rect.height > 0 && rect.top >= header + fade && visibleWidth * visibleHeight >= rect.width * rect.height * .5;
  if (coverVisible) videoHasBeenVisible = true;
  const expanded = !$('player-dock').classList.contains('collapsed');
  const dock = $('player-dock').getBoundingClientRect();
  const bottom = expanded ? Math.max(14, height - dock.top + 12) : 14;
  const floating = !coverVisible && videoHasBeenVisible && !miniVideoDismissed && state.wantsAudio && width >= 228 && height >= bottom + 244;
  slot.classList.toggle('is-floating', floating); document.body.classList.toggle('video-floating', floating);
  $('mini-video-toolbar').hidden = !floating;
  // Page coordinates: in the cover the video scrolls with the page by itself. Moving
  // it by script on every scroll made it tremble on phones.
  const spot = { left: rect.left + (window.scrollX || 0), top: rect.top + (window.scrollY || 0), width: rect.width, height: rect.height };
  for (const [key, value] of Object.entries(spot)) { const next = Math.round(value * 10) / 10 + 'px'; if (slot['spot' + key] !== next) { slot['spot' + key] = next; slot.style.setProperty('--video-' + key, next); } }
  if (slot.spotBottom !== bottom) { slot.spotBottom = bottom; slot.style.setProperty('--floating-bottom', bottom + 'px'); }
  const wasVisible = youtubeVisible;
  youtubeVisible = floating || coverVisible;
  if (wasVisible === youtubeVisible || state.transitioning || state.controller !== youtubeAdapter) return;
  if (!youtubeVisible) {
    state.pendingPlay = state.wantsAudio; state.audible = false; state.controller?.pause();
    $('player-state').textContent = 'Vídeo pausado fora de vista'; updateButton();
  } else if (state.wantsAudio && !document.hidden) attemptPlay();
}
// The open player options never sit on top of the video in the cover.
function placeDock() {
  const dock = $('player-dock'), slot = $('inline-video-slot');
  for (const key of ['left', 'right', 'top', 'bottom', 'width', 'maxHeight']) dock.style[key] = '';
  if (dock.hidden || dock.classList.contains('collapsed') || slot.hidden || state.provider !== 'youtube' || slot.classList.contains('is-floating')) return;
  const video = slot.getBoundingClientRect(), box = dock.getBoundingClientRect(), width = document.documentElement.clientWidth, height = innerHeight;
  if (!video.width || video.bottom <= 0 || video.top >= height || box.left >= video.right || box.right <= video.left || box.top >= video.bottom || box.bottom <= video.top) return;
  const header = document.querySelector?.('.top')?.getBoundingClientRect().bottom || 0, gap = 14;
  const left = video.left - gap * 2, right = width - video.right - gap * 2, below = height - video.bottom - gap * 2, above = video.top - header - gap * 2;
  if (Math.max(left, right) >= 300) Object.assign(dock.style, left >= right ? { left: gap + 'px', right: 'auto', width: Math.min(420, left) + 'px' } : { right: gap + 'px', left: 'auto', width: Math.min(420, right) + 'px' });
  else if (below >= above) Object.assign(dock.style, { top: 'auto', bottom: gap + 'px', maxHeight: Math.max(160, below) + 'px' });
  else Object.assign(dock.style, { top: header + gap + 'px', bottom: 'auto', maxHeight: Math.max(160, above) + 'px' });
}
function scheduleYouTubePlacement() {
  if (videoPlacementQueued) return;
  videoPlacementQueued = true;
  const run = () => { videoPlacementQueued = false; placeYouTube(); placeDock(); };
  if (window.requestAnimationFrame) window.requestAnimationFrame(run); else run();
}

function icon(name) {
  const svg = document.createElementNS(iconNS, 'svg'), use = document.createElementNS(iconNS, 'use');
  svg.setAttribute('aria-hidden', 'true'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg;
}
function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text != null) element.textContent = text;
  return element;
}
function toast(message) {
  clearTimeout(toastTimer); $('toast').textContent = message; $('toast').hidden = false;
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 3500);
}
function safeUrl(value, image = false) {
  try {
    const u = new URL(value);
    if (u.protocol !== 'https:') return null;
    return image ? ((u.hostname.endsWith('.scdn.co') || u.hostname.endsWith('.spotifycdn.com') || u.hostname.endsWith('.cdninstagram.com') || u.hostname.endsWith('.fbcdn.net') || u.hostname === 'platform-lookaside.fbsbx.com') ? u.href : null) : (u.hostname === 'open.spotify.com' ? u.href : null);
  } catch { return null; }
}
function time(ms) {
  const seconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}
function relativeTime(iso) {
  const date = new Date(iso), minutes = Math.max(0, Math.round((Date.now() - date.getTime()) / 60000));
  if (!Number.isFinite(minutes)) return '';
  if (minutes < 1) return 'agora'; if (minutes < 60) return `há ${minutes} min`;
  if (minutes < 1440) return `há ${Math.floor(minutes / 60)} h`;
  return date.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Bahia' });
}
function externalLink(url, label) {
  const a = el('a', '', label); a.href = safeUrl(url) || 'https://open.spotify.com/'; a.target = '_blank'; a.rel = 'noopener noreferrer'; return a;
}
let paletteSource = null;
const palettes = new Map(), rankings = {};
let rankingPeriod = 'mes';
let presenceSession = null, presenceItems = [], presenceBusy = false;
let presenceRefreshId = 0, presenceLimit = 20;
function coverPalette(pixels) {
  const buckets = new Map();
  for (let i = 0; i < pixels.length; i += 4) {
    const rgb = [pixels[i], pixels[i + 1], pixels[i + 2]];
    const max = Math.max(...rgb), min = Math.min(...rgb);
    if (max < 40 || min > 235 || pixels[i + 3] < 128) continue;
    const key = rgb.map(value => value >> 5).join(',');
    const bucket = buckets.get(key) || { count: 0, rgb: [0, 0, 0], saturation: 0 };
    bucket.count++; rgb.forEach((value, j) => { bucket.rgb[j] += value; });
    bucket.saturation += (max - min) / Math.max(1, max);
    buckets.set(key, bucket);
  }
  const colors = [...buckets.values()].sort((a, b) => (b.count + b.saturation * 2) - (a.count + a.saturation * 2)).map(bucket => bucket.rgb.map(value => Math.round(value / bucket.count)));
  const main = colors[0] || [154, 208, 74];
  const second = colors.find(color => color.reduce((sum, value, i) => sum + Math.abs(value - main[i]), 0) > 110) || [main[2], main[0], main[1]];
  const tint = rgb => rgb.map(value => Math.round(165 + value / Math.max(1, ...rgb) * 80));
  const pigment = value => value < .025 ? value : Math.min(Math.max(value * 1.4, .095), .22);
  const third = colors.find(color => [main, second].every(other => color.reduce((sum, value, i) => sum + Math.abs(value - other[i]), 0) > 90)) || second;
  const [, chroma, hue] = toOklch(main), [, chroma2, hue2] = toOklch(second), [, chroma3, hue3] = toOklch(third);
  // Dark yellow reads as mud, so yellow covers get an amber, lighter stage.
  const yellow = chroma > .05 && hue > 76 && hue < 116, light = yellow ? .46 : .4, stageHue = yellow ? 66 : hue;
  // The brightest fold of the ink keeps white text above 4.5:1 (see the tests).
  return { neutral: chroma < .025, accent: tint(main), secondary: tint(second), tone: fromOklch(light, Math.min(chroma * 1.1, .15), stageHue), glow: fromOklch(.56, Math.min(chroma2 * 1.1, .16), hue2), background: fromOklch(.17, Math.min(chroma * .45, .045), stageHue),
    // Body, light, contrast and shadow of the living background.
    // Colourful covers are pushed towards pigment; grey ones stay silver.
    ink: [fromOklch(.43, pigment(chroma), stageHue), fromOklch(.5, pigment(chroma2), hue2), fromOklch(.48, pigment(chroma3), hue3), fromOklch(.2, Math.min(pigment(chroma) * .6, .09), stageHue)] };
}
function toOklch(rgb) {
  const [r, g, b] = rgb.map(value => { const c = value / 255; return c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4; });
  const l = Math.cbrt(.4122214708 * r + .5363325363 * g + .0514459929 * b), m = Math.cbrt(.2119034982 * r + .6806995451 * g + .1073969566 * b), n = Math.cbrt(.0883024619 * r + .2817188376 * g + .6299787005 * b);
  const x = 1.9779984951 * l - 2.428592205 * m + .4505937099 * n, y = .0259040371 * l + .7827717662 * m - .808675766 * n;
  return [.2104542553 * l + .793617785 * m - .0040720468 * n, Math.hypot(x, y), (Math.atan2(y, x) * 180 / Math.PI + 360) % 360];
}
function fromOklch(light, chroma, hue) {
  // Lower the chroma until the colour exists in sRGB, keeping light and hue.
  for (let c = chroma; ; c -= .005) {
    const x = Math.max(0, c) * Math.cos(hue * Math.PI / 180), y = Math.max(0, c) * Math.sin(hue * Math.PI / 180);
    const l = (light + .3963377774 * x + .2158037573 * y) ** 3, m = (light - .1055613458 * x - .0638541728 * y) ** 3, n = (light - .0894841775 * x - 1.291485548 * y) ** 3;
    const rgb = [4.0767416621 * l - 3.3077115913 * m + .2309699292 * n, -1.2684380046 * l + 2.6097574011 * m - .3413193965 * n, -.0041960863 * l - .7034186147 * m + 1.707614701 * n];
    if (c <= 0 || rgb.every(value => value >= -.0005 && value <= 1.0005)) return rgb.map(value => { const v = Math.min(1, Math.max(0, value)); return Math.round(255 * (v <= .0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - .055)); });
  }
}
function applyPalette(style, palette) {
  for (const [name, key] of [['--accent', 'accent'], ['--secondary', 'secondary'], ['--tone', 'tone'], ['--glow', 'glow'], ['--bg', 'background']]) style.setProperty(name, 'rgb(' + palette[key].join(',') + ')');
}
// Colours come from a small sample of the cover. The artwork itself is always
// shown as Spotify delivers it: no crop, blur, rotation or overlay.
function readPalette(url) {
  const source = safeUrl(url, true);
  if (!source) return Promise.resolve(null);
  if (!palettes.has(source)) palettes.set(source, new Promise(resolve => {
    const sample = new Image(); sample.crossOrigin = 'anonymous';
    sample.onerror = () => resolve(null);
    sample.onload = () => {
      try {
        const canvas = document.createElement('canvas'); canvas.width = canvas.height = 24;
        const context = canvas.getContext('2d', { willReadFrequently: true });
        context.drawImage(sample, 0, 0, 24, 24);
        resolve(coverPalette(context.getImageData(0, 0, 24, 24).data));
      } catch { resolve(null); }
    };
    sample.src = source;
  }));
  return palettes.get(source);
}
// Two layers of colour: the song owns the page; a cover the visitor is looking
// at borrows it for a moment.
let songPalette = null, focusId = 0, focusing = false;
function showPalette(palette, change = false) {
  if (!palette) return;
  applyPalette(document.documentElement.style, palette); window.oggMotion?.paint(palette, change);
}
async function setCoverPalette(url) {
  const source = safeUrl(url, true);
  if (!source || source === paletteSource) return;
  paletteSource = source;
  const palette = await readPalette(source);
  if (!palette || source !== paletteSource) return;
  songPalette = palette; if (!focusing) showPalette(palette, true); // a cover being looked at keeps its colour
}
async function focusCover(url, keepNeutral = false) {
  const id = ++focusId, palette = url ? await readPalette(url) : null;
  if (id !== focusId) return;
  const was = focusing; focusing = Boolean(palette && (keepNeutral || !palette.neutral));
  if (focusing || was) showPalette(focusing ? palette : songPalette);
}
function setMusicScene(content) { setCoverPalette(content.albumImageUrl || state.now?.albumImageUrl); }

// The song title is the poster: each line stretches or tightens its letters to
// fill the same width, so every song composes a different page.
const posters = new Map(), wordWidths = new Map(), stretches = [50, 65, 80, 100, 125, 150];
let posterReady = false, ruler;
function setPoster(node, text, options = {}) {
  if (posters.get(node)?.text === text) return;
  for (const old of posters.keys()) if (old.isConnected === false) posters.delete(old);
  window.oggMotion?.leave(node); posters.set(node, { text, options }); node.textContent = text; layoutPoster(node, true);
}
function measureWord(word, stretch) {
  // The ruler lives in a zero-sized box: wider than the screen, it would
  // stretch the mobile viewport and push the player off screen.
  if (!ruler) { const box = el('div', 'poster-ruler'); ruler = el('span'); box.setAttribute('aria-hidden', 'true'); box.append(ruler); document.body.append(box); }
  if (ruler.textContent !== word) ruler.textContent = word;
  ruler.style.fontStretch = stretch + '%'; return ruler.getBoundingClientRect().width / 100;
}
function wordWidth(word) {
  if (!wordWidths.has(word)) wordWidths.set(word, stretches.map(stretch => measureWord(word, stretch)));
  return wordWidths.get(word);
}
function splitLines(words, count) {
  if (count === 1) return [[words]];
  const result = [];
  for (let i = 1; i <= words.length - count + 1; i++) for (const rest of splitLines(words.slice(i), count - 1)) result.push([words.slice(0, i), ...rest]);
  return result;
}
function layoutPoster(node, animate = false) {
  const { text, options = {} } = posters.get(node) || {};
  // A fluid name must still fit when its panel is the narrow one.
  const width = node.clientWidth * (options.fluid && innerWidth > 820 ? .74 : 1);
  if (!posterReady || !text || !width) return;
  const parts = options.lines ? null : /^(.{2,}?)(\s[-–—]\s.+|\s[([].+)$/.exec(text);
  // A lone "/" or "&" stays with the word before it instead of opening a line.
  const words = (parts ? parts[1] : text).trim().replace(/\s+([/&+|–—-])(?=\s)/g, '\u00a0$1').split(/ +|\t+|\n+/), tail = parts ? parts[2].trim() : '';
  const maxHeight = (options.maxHeight?.() || 300) - (tail ? 34 : 0), maxSize = options.maxSize || 210, leading = .9;
  const space = wordWidth('n n').map((value, i) => value - 2 * wordWidth('n')[i]);
  let best = null;
  const candidates = options.lines ? [options.lines.map(line => line.split(' '))] : Array.from({ length: Math.min(words.length, 4) }, (_, i) => splitLines(words.slice(0, 14).concat(words.length > 14 ? [words.slice(14).join(' ')] : []), i + 1)).flat();
  for (const lines of candidates) {
    const widths = lines.map(line => stretches.map((_, i) => line.reduce((sum, word) => sum + wordWidth(word)[i], 0) + space[i] * (line.length - 1)));
    const size = Math.min(maxSize, maxHeight / (lines.length * leading), ...widths.map(item => width * .985 / item[2]));
    const fill = widths.reduce((sum, item) => sum + Math.min(1, item[5] * size / width), 0) / widths.length;
    const score = size * (.3 + .7 * fill);
    if (!best || score > best.score) best = { lines, widths, size, score };
  }
  const spans = best.lines.map((line, i) => {
    const target = width * .985 / best.size, sizes = best.widths[i], found = sizes.findIndex(value => value >= target), at = found < 0 ? 5 : Math.max(1, found);
    const stretch = stretches[at - 1] + (stretches[at] - stretches[at - 1]) * (target - sizes[at - 1]) / (sizes[at] - sizes[at - 1] || 1);
    const span = el('span', 'poster-line', line.join(' ').replaceAll('\u00a0', ' '));
    span.style.fontSize = best.size.toFixed(1) + 'px'; span.dataset.stretch = Math.max(50, Math.min(150, stretch)).toFixed(1) + '%';
    span.style.fontStretch = span.dataset.stretch; return span;
  });
  node.replaceChildren(...spans.flatMap((span, i) => i ? [document.createTextNode(' '), span] : [span]), ...(tail ? [document.createTextNode(' '), el('span', 'poster-tail', tail)] : []));
  // Last word to the real thing: a name never runs past its column.
  for (const span of spans) { const real = span.getBoundingClientRect().width; if (real > width + 1) span.style.fontSize = (parseFloat(span.style.fontSize) * width * .985 / real).toFixed(1) + 'px'; }
  window.oggMotion?.letters(node, animate);
}
// iPhones announce the font before they measure with it. Its letters get wider
// with the stretch; those of the fallback don't, and measuring them cut the titles.
const fontAnswers = () => measureWord('mno', 150) > measureWord('mno', 50) * 1.3;
function startPosters() {
  if (posterReady) return;
  posterReady = true;
  let pageWidth = innerWidth;
  const sizes = new Map(), observer = new ResizeObserver(entries => { for (const { target } of entries) { if (!posters.has(target)) { observer.unobserve(target); sizes.delete(target); continue; } const width = target.clientWidth; if (sizes.get(target) !== width && !(posters.get(target)?.options.fluid && sizes.has(target) && pageWidth === innerWidth)) { const first = !sizes.has(target); sizes.set(target, width); layoutPoster(target, first); } } pageWidth = innerWidth; });
  window.watchPoster = node => observer.observe(node);
  for (const node of posters.keys()) observer.observe(node);
}
// A late font, or a late alphabet of it, changes the widths: measure again.
function remeasure() {
  if (!posterReady) { if (fontAnswers()) startPosters(); return; }
  const before = [...wordWidths]; wordWidths.clear();
  if (!before.some(([word, old]) => wordWidth(word).some((value, i) => Math.abs(value - old[i]) > .02))) return;
  window.oggMotion?.forget(); for (const node of posters.keys()) layoutPoster(node);
}
function awaitFont(tries = 0) { if (posterReady) return; if (fontAnswers() || tries > 40) startPosters(); else setTimeout(awaitFont, 120, tries + 1); }
document.fonts?.load('800 100px Anybody').then(() => awaitFont(), () => awaitFont());
document.fonts?.addEventListener?.('loadingdone', remeasure);
function poster(node, text, options) { setPoster(node, text, options); window.watchPoster?.(node); }
// The address bar of a phone comes and goes; the title keeps the size of the smaller screen.
let smallScreen = [0, 0];
const screenHeight = () => { if (smallScreen[0] === innerWidth && document.activeElement?.matches?.('input, textarea, select')) return smallScreen[1]; /* the keyboard is not a smaller screen */ if (smallScreen[0] !== innerWidth || innerHeight < smallScreen[1]) smallScreen = [innerWidth, innerHeight]; return smallScreen[1]; };
const stageHeight = { get maxSize() { return innerWidth <= 820 ? 130 : 330; }, maxHeight: () => innerWidth <= 820 ? Math.min(196, screenHeight() * .24) : innerHeight * .28 };
function setArtwork(url) {
  const source = safeUrl(url, true), image = $('album-art');
  image.hidden = !source;
  if (!source) { image.removeAttribute('src'); return; }
  // The same request feeds the picture and its colours, so both change together.
  const load = () => { if (image.wanted !== source) return; image.crossOrigin = 'anonymous'; image.src = source; image.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: calm() ? 0 : 420, easing: 'ease-out' }); };
  image.wanted = source; if (!image.src) load(); else readPalette(source).then(load);
  if (state.follow || !state.selected) setCoverPalette(source);
}
$('album-art').addEventListener('error', () => { const image = $('album-art'); if (image.crossOrigin) { image.removeAttribute('crossorigin'); image.src = image.wanted; } else image.hidden = true; });

function updateButton() {
  const last = state.view?.last ? state.view : null, guest = Boolean(state.view?.guest), canFollow = Boolean(state.now?.hasTrack || last || guest);
  $('listen').disabled = !canFollow;
  const playingLive = state.audible && (guest || last ? state.loadedUri === state.view.uri : state.follow && state.loadedUri === state.now?.uri);
  $('listen-icon').setAttribute('href', playingLive ? '#i-pause' : '#i-play');
  $('listen-label').textContent = playingLive ? 'Pausar' : last ? 'Ouvir essa' : (state.follow || guest ? (state.unavailable ? 'Escolher player' : state.transitioning ? 'Preparando som…' : state.ready && state.wantsAudio ? 'Ativar som' : guest ? 'Ouvir essa' : 'Ouvir junto') : 'Voltar ao som do OGG');
  document.body.classList.toggle('is-audible', state.audible);
  // The dock steps aside only while the stage controls the same song.
  document.body.classList.toggle('stage-owns', !state.selected || state.selected.uri === state.view?.uri);
  for (const node of document.querySelectorAll('[data-uri]')) node.classList.toggle('is-playing', state.selected?.uri === node.getAttribute('data-uri'));
  const here = Boolean(deckTrack && state.audible && state.selected?.uri === deckTrack.uri);
  $('deck-play-icon').setAttribute('href', here ? '#i-pause' : '#i-play'); $('deck-play-label').textContent = here ? 'Pausar' : 'Ouvir essa';
  $('dock-track').textContent = $('mini-video-title').textContent = state.selected?.title || 'Preparando o som…';
  $('mini-video-artist').textContent = state.selected?.artist || state.selected?.primaryArtist || '';
  $('dock-play').disabled = $('open-player').hidden = !state.selected;
  $('dock-play').setAttribute('aria-label', state.audible ? 'Pausar música' : 'Tentar ouvir música');
  $('dock-play-icon').setAttribute('href', state.audible ? '#i-pause' : '#i-play');
  $('mini-video-play').setAttribute('aria-label', state.audible ? 'Pausar música' : 'Tentar ouvir música');
  $('mini-video-play-icon').setAttribute('href', state.audible ? '#i-pause' : '#i-play');
  scheduleYouTubePlacement();
}
// Songs that ended while this page was open enter the list right away; the
// Spotify history replaces them when it catches up.
const heard = [];
function recentSongs() {
  const recent = state.library?.recent || [], newest = Date.parse(recent[0]?.playedAt) || 0;
  return [...heard.filter(song => Date.parse(song.playedAt) > newest && !recent.slice(0, 3).some(item => item.uri === song.uri)), ...recent];
}
// Between songs the stage keeps the last one played instead of going blank.
// What the visitor picks takes the stage; the status line keeps the owner's song.
function stageTrack(data) {
  const last = data?.hasTrack ? null : recentSongs()[0], view = last ? { ...last, last: true } : data, own = state.selected;
  return own?.title && !state.follow && own.uri !== view?.uri ? { ...own, hasTrack: false, last: false, guest: true } : view;
}
function renderNow(data) {
  const previous = state.now;
  const ended = previous?.hasTrack && previous.uri !== data.uri && (previous.type || 'track') === 'track' && previous.progressMs + (previous.isPlaying ? Date.now() - previous.checkedAt : 0) > 30000;
  if (ended) { heard.unshift({ ...previous, hasTrack: false, playedAt: new Date().toISOString() }); heard.length = Math.min(heard.length, 10); }
  state.now = data; state.failures = 0; state.retryMs = 8000;
  paintStage();
  const view = state.view;
  // Without a live song, wait a moment for the last one instead of flashing a placeholder.
  if (hasStageSong(view) || state.library) document.body.classList.remove('booting');
  if (state.follow && data.hasTrack) {
    if (data.uri !== previous?.uri || (data.isPlaying && !previous?.isPlaying)) {
      selectContent(data, { follow: true, play: state.wantsAudio, automatic: true });
    }
  }
  if (view.last && !state.selected) $('audio-note').textContent = 'Quando eu der play, esta página muda na hora.';
  // Follow song changes, but keep the visitor's own audio controls independent
  // of the owner's pauses. Never override a visitor who deliberately paused.
  if (ended && state.library) renderRecent();
  updateProgress(); updateButton();
}
const hasStageSong = view => Boolean(view?.hasTrack || view?.last || view?.guest);
function paintStage() {
  const data = state.now, previousView = state.view, view = state.view = stageTrack(data), hasSong = hasStageSong(view);
  document.body.classList.toggle('is-live', Boolean(data.isPlaying));
  $('live-dot').classList.toggle('offline', !data.isPlaying); $('back-live').hidden = !view.guest || !data.hasTrack;
  $('owner-status').textContent = view.guest ? (data.hasTrack ? (data.isPlaying ? '@oggdann tá ouvindo ' : '@oggdann pausou em ') + data.title : 'Escolhida por ti na coleção do OGG') : data.isPlaying ? '@oggdann tá ouvindo agora' : (data.hasTrack ? '@oggdann pausou aqui' : view.last ? 'Última que @oggdann ouviu, ' + relativeTime(view.playedAt) : 'Nada tocando agora');
  poster($('track-title'), hasSong ? view.title : 'O próximo som vem aí', stageHeight);
  $('track-link').href = (hasSong && safeUrl(view.songUrl)) || 'https://open.spotify.com/user/dq78sjzflg084c1ibpjuo8gjc';
  $('track-artist').textContent = hasSong ? view.artist : 'Enquanto isso, escolhe uma playlist aqui embaixo.';
  const playlistUrl = !view.guest && data.hasTrack && data.playlist?.id && /^[A-Za-z0-9]{22}$/.test(data.playlist.id) ? safeUrl(data.playlist.url) : null;
  $('owner-playlist').hidden = !playlistUrl;
  $('owner-playlist-name').textContent = playlistUrl ? data.playlist.name : '';
  if (playlistUrl) {
    $('owner-playlist-link').href = playlistUrl;
    $('owner-playlist-cover-link').href = playlistUrl;
    $('owner-playlist-cover').src = safeUrl(data.playlist.image, true) || '/assets/ogg-orbital.webp';
  }
  else $('owner-playlist-link').removeAttribute('href');
  $('cover-caption').textContent = hasSong ? view.album || '' : '';
  if (view.albumImageUrl !== previousView?.albumImageUrl) {
    setArtwork(view.albumImageUrl);
    $('album-art').alt = hasSong ? `Capa de ${view.album || view.title}` : 'Capa do álbum';
  }
}
let seeking = null;
// What the visitor hears wins; otherwise the orbit follows the owner's Spotify.
function playhead() {
  if (state.selected && state.ready && state.controller && !state.unavailable) {
    const video = state.provider === 'youtube' && state.controller === youtubeAdapter;
    const position = video ? (youtubePlayer?.getCurrentTime?.() || 0) * 1000 : state.positionMs || 0;
    const duration = video ? (youtubePlayer?.getDuration?.() || 0) * 1000 : state.playbackDurationMs || 0;
    // After a seek the player takes a moment to catch up; hold the chosen point.
    const held = seeking && Date.now() < seeking.until && Math.abs(position - seeking.to) > 2000 ? seeking.to : position;
    if (duration > 0 && (held > 0 || state.audible)) return { position: held, duration, mine: true };
  }
  if (state.view?.guest) return { position: 0, duration: state.selected?.durationMs || 0, mine: false };
  const track = state.now, elapsed = track?.isPlaying ? Math.max(0, Date.now() - track.checkedAt) : 0;
  // A finished song leaves the lap complete.
  return { position: Math.min(track?.durationMs || 0, (track?.progressMs || 0) + elapsed), duration: track?.hasTrack ? track.durationMs || 0 : 0, mine: false, full: Boolean(state.view?.last) };
}
function showClock(position, duration, mine) {
  $('stage-clock').hidden = !duration; $('progress-time').textContent = time(position); $('duration-time').textContent = time(duration);
  const percent = duration ? Math.min(100, Math.round(position / duration * 100)) : 0;
  $('owner-progress').setAttribute('aria-valuenow', String(percent)); $('owner-progress').setAttribute('aria-label', mine ? 'Posição da música no teu player' : 'Posição da música no Spotify do OGG');
  $('orbit-handle').setAttribute('aria-valuenow', String(percent)); $('orbit-handle').setAttribute('aria-valuetext', time(position) + ' de ' + time(duration));
}
function updateProgress() { if (window.oggMotion?.dragging?.()) return; const head = playhead(); showClock(head.position, head.duration, head.mine); window.oggMotion?.tick(); }
function previewSeek(ratio) { const { duration } = playhead(); showClock(duration * ratio, duration, true); }
function seekTo(ratio) {
  const head = playhead(); if (!head.mine) return;
  const seconds = head.duration * ratio / 1000; seeking = { to: seconds * 1000, until: Date.now() + 2500 };
  if (state.provider === 'youtube') youtubePlayer?.seekTo?.(seconds, true); else { state.controller?.seek?.(Math.round(seconds)); state.positionMs = seconds * 1000; }
  showClock(seconds * 1000, head.duration, true);
}

function ensureIframe() {
  if (state.api) return createController();
  if (iframeLoading) return;
  iframeLoading = true;
  const script = document.createElement('script'); script.src = 'https://open.spotify.com/embed/iframe-api/v1'; script.async = true;
  script.onerror = () => { iframeLoading = false; $('player-state').textContent = 'Player indisponível'; $('audio-note').textContent = 'O Spotify não carregou. Tenta novamente ou abre a faixa no app.'; };
  document.body.append(script);
}
window.onSpotifyIframeApiReady = api => { state.api = api; createController(); };
function createController() {
  if (state.spotifyController || spotifyCreating || !state.selected || !state.api || state.provider !== 'spotify' || state.transitioning || state.unavailable) return;
  spotifyCreating = true;
  const initialUri = state.selected.uri;
  state.api.createController($('spotify-embed'), { uri: initialUri, width: '100%', height: 152 }, controller => {
    state.spotifyController = controller; state.spotifyUri = initialUri;
    if (state.provider === 'spotify' && !state.transitioning && !state.unavailable) { state.controller = controller; state.loadedUri = initialUri; }
    controller.addListener('ready', () => {
      state.spotifyReady = true;
      if (state.provider !== 'spotify' || state.controller !== controller || state.transitioning || state.unavailable) { controller.pause(); return; }
      state.ready = true;
      if (state.selected?.uri !== state.spotifyUri) useSpotify(state.selected, state.wantsAudio);
      else if (state.pendingPlay && state.wantsAudio) attemptPlay();
      updateButton();
    });
    controller.addListener('playback_started', () => { if (state.provider !== 'spotify' || state.controller !== controller || state.transitioning || state.unavailable) { controller.pause(); return; } clearTimeout(autoplayTimer); state.audible = true; $('player-state').textContent = 'Som ligado'; $('audio-note').textContent = state.follow ? 'Mesma faixa. Acompanhando as próximas trocas do OGG.' : 'Curtindo uma faixa da coleção.'; updateButton(); });
    controller.addListener('playback_update', event => {
      if (state.provider !== 'spotify' || state.controller !== controller || state.transitioning || state.unavailable) return;
      const playback = event.data; if (!playback) return;
      state.positionMs = Number(playback.position) || 0; state.playbackDurationMs = Number(playback.duration) || 0;
      if (state.audible && playback.isPaused && !playback.isBuffering) state.wantsAudio = false;
      state.audible = !playback.isPaused && !playback.isBuffering;
      if (state.audible) { clearTimeout(autoplayTimer); $('player-state').textContent = 'Som ligado'; }
      else if (playback.isBuffering) $('player-state').textContent = 'Carregando som…';
      else $('player-state').textContent = state.wantsAudio ? 'Toque em Play para ouvir' : 'Som pausado';
      updateButton();
    });
  });
}
function attemptPlay() {
  if (state.transitioning || state.unavailable || !state.wantsAudio) return;
  state.pendingPlay = true;
  if (!state.controller || !state.ready || (state.provider === 'youtube' && !youtubeVisible)) return;
  state.pendingPlay = false;
  state.controller.play();
  clearTimeout(autoplayTimer);
  autoplayTimer = setTimeout(() => {
    if (state.audible || !state.wantsAudio) return;
    $('player-state').textContent = 'Toque em Play para ouvir';
    $('audio-note').textContent = `O navegador pediu um toque para liberar o som. Usa “Ativar som” ou o Play do ${state.provider === 'youtube' ? 'YouTube' : 'Spotify'}.`;
    updateButton();
  }, 3500);
}
function detachController() {
  const old = state.controller;
  state.controller = null; state.audible = false; state.ready = false; state.loadedUri = null;
  old?.pause(); clearTimeout(autoplayTimer); clearTimeout(videoBufferTimer);
}
function showProvider(provider) {
  detachController(); state.provider = provider; state.unavailable = false;
  $('player-unavailable').hidden = true;
  $('spotify-player').hidden = provider !== 'spotify'; $('youtube-player').hidden = provider !== 'youtube';
  $('spotify-access').hidden = provider !== 'spotify';
  $('inline-video-slot').hidden = provider !== 'youtube';
  $('cover-card').classList.toggle('has-video', provider === 'youtube');
  $('cover-card').setAttribute('role', provider === 'youtube' ? 'group' : 'button');
  $('cover-card').setAttribute('aria-label', provider === 'youtube' ? 'Vídeo da faixa selecionada' : 'Alternar modo palco');
  $('player-dock').classList.toggle('youtube-active', provider === 'youtube');
  document.body.classList.toggle('has-youtube', provider === 'youtube');
  $('provider-label').textContent = provider === 'youtube' ? 'YouTube · sem conta do Spotify' : 'Player oficial do Spotify';
  $('player-disclaimer').textContent = provider === 'youtube' ? 'Reprodução pelo YouTube. A disponibilidade varia por faixa e região; o navegador pode pedir um toque para liberar o som.' : 'Reprodução pelo Spotify. Faixa completa ou prévia conforme a tua sessão.';
  placeYouTube();
}
function useSpotify(content, play, note = '') {
  state.transitioning = false; state.unavailable = false; $('player-unavailable').hidden = true;
  if (state.provider !== 'spotify') showProvider('spotify');
  $('spotify-access').hidden = false;
  state.controller = state.spotifyController; state.ready = state.spotifyReady; state.loadedUri = content.uri;
  if (note) $('audio-note').textContent = note;
  if (state.controller) {
    if (state.spotifyUri !== content.uri) {
      state.audible = false; state.spotifyUri = content.uri;
      if (typeof state.controller.loadEntity === 'function') state.controller.loadEntity(content.uri);
      else state.controller.loadUri(content.uri);
      setTimeout(() => { if (state.provider === 'spotify' && state.loadedUri === content.uri && state.wantsAudio && play) attemptPlay(); }, 500);
    } else if (play && state.wantsAudio) attemptPlay();
  } else ensureIframe();
  $('provider-label').textContent = 'Player oficial do Spotify';
  $('player-disclaimer').textContent = 'Reprodução pelo Spotify. Faixa completa ou prévia conforme a tua sessão.';
  updateButton();
}
function ensureYouTube() {
  if (youtubeReady) return startYouTube();
  if (youtubeLoading) return;
  youtubeLoading = true;
  const script = document.createElement('script'); script.src = 'https://www.youtube.com/iframe_api'; script.async = true;
  script.onerror = () => { youtubeLoading = false; youtubeFailure(); };
  document.body.append(script);
}
window.onYouTubeIframeAPIReady = () => { youtubeReady = true; startYouTube(); };
function unavailableYouTube(message) {
  state.transitioning = false;
  showProvider('youtube');
  state.unavailable = true; state.pendingPlay = false;
  $('youtube-player').hidden = true; $('spotify-player').hidden = true; $('inline-video-slot').hidden = true; $('cover-card').classList.remove('has-video');
  $('cover-card').setAttribute('role', 'button'); $('cover-card').setAttribute('aria-label', 'Alternar modo palco');
  $('player-unavailable').hidden = false; $('player-unavailable-note').textContent = message;
  $('spotify-access').hidden = false;
  $('provider-label').textContent = 'YouTube · indisponível para esta faixa';
  $('player-state').textContent = 'Escolha outro player'; $('audio-note').textContent = message;
  $('player-disclaimer').textContent = 'O Spotify continua disponível como outra opção de reprodução.';

  document.body.classList.remove('has-youtube');
  updateButton();
}
function youtubeFailure() {
  if (state.provider !== 'youtube' || !state.selected || state.transitioning || state.unavailable) return;
  const content = state.selected;
  $('player-state').textContent = 'YouTube indisponível';
  if (state.preferred === 'auto') useSpotify(content, state.wantsAudio, 'Essa versão não abriu no YouTube. O modo Automático tentou o Spotify.');
  else unavailableYouTube('O YouTube não conseguiu abrir esta faixa. Você pode tentar outra música ou escolher Spotify.');
}
function youtubeState(event) {
  if (state.provider !== 'youtube' || state.controller !== youtubeAdapter || state.transitioning || state.unavailable) return;
  clearTimeout(videoBufferTimer);
  if (event.data === 1 && !youtubeVisible) {
    state.audible = false; state.pendingPlay = state.wantsAudio; youtubePlayer?.pauseVideo?.(); updateButton(); return;
  }
  if (event.data === 1) {
    youtubeStarted = true; state.audible = true; state.wantsAudio = true; clearTimeout(autoplayTimer);
    $('player-state').textContent = 'Som ligado';
    $('audio-note').textContent = state.follow ? 'Mesma faixa pelo YouTube. Acompanhando as próximas trocas do OGG.' : 'Curtindo pelo YouTube, sem conta do Spotify.';
  } else {
    const wasAudible = state.audible; state.audible = false;
    if (event.data === 2 && wasAudible && youtubeStarted) state.wantsAudio = false;
    if (event.data === 0) { state.wantsAudio = false; $('player-state').textContent = 'Faixa terminou'; }
    else $('player-state').textContent = event.data === 3 ? 'Carregando som…' : (state.wantsAudio ? 'Ativar som' : 'Som pausado');
    if (event.data === 3) {
      const uri = state.loadedUri;
      videoBufferTimer = setTimeout(() => {
        if (state.provider === 'youtube' && state.loadedUri === uri && state.wantsAudio && !state.audible) youtubeFailure();
      }, 15000);
    }
  }
  updateButton();
}
function startYouTube() {
  if (!youtubeReady || state.provider !== 'youtube' || !youtubeVideo || state.transitioning || state.unavailable) return;
  if (!youtubePlayer) {
    const initialVideo = youtubeVideo;
    youtubeAdapter = { play: () => { youtubePlayer?.playVideo?.(); }, pause: () => { youtubePlayer?.pauseVideo?.(); } };
    state.controller = youtubeAdapter;
    youtubePlayer = new YT.Player('youtube-embed', { host: 'https://www.youtube-nocookie.com', width: '100%', height: '270', videoId: youtubeVideo,
      playerVars: { autoplay: state.wantsAudio && youtubeVisible ? 1 : 0, controls: 1, playsinline: 1, rel: 0, origin: location.origin },
      events: {
        onReady: () => {
          youtubePlayerReady = true;
          if (state.provider !== 'youtube' || state.controller !== youtubeAdapter || state.transitioning || state.unavailable) { youtubePlayer.pauseVideo(); return; }
          state.ready = true;
          if (youtubeVideo !== initialVideo) {
            if (state.pendingPlay && state.wantsAudio && youtubeVisible) youtubePlayer.loadVideoById(youtubeVideo);
            else youtubePlayer.cueVideoById(youtubeVideo);
          } else if (state.pendingPlay && state.wantsAudio) attemptPlay();
          else youtubePlayer.pauseVideo();
          updateButton();
        },
        onStateChange: youtubeState,
        onError: youtubeFailure,
        onAutoplayBlocked: () => { if (state.provider !== 'youtube' || state.controller !== youtubeAdapter || state.transitioning || state.unavailable) return; $('player-state').textContent = 'Ativar som'; $('audio-note').textContent = 'O navegador pediu um toque para liberar o som.'; updateButton(); }
      }
    });
  } else {
    state.controller = youtubeAdapter; state.ready = youtubePlayerReady;
    if (!youtubePlayerReady) return;
    if (youtubeUri !== state.selected.uri) {
      youtubeStarted = false;
      if (state.wantsAudio && state.pendingPlay && youtubeVisible) youtubePlayer.loadVideoById(youtubeVideo);
      else youtubePlayer.cueVideoById(youtubeVideo);
    } else if (state.pendingPlay && state.wantsAudio) attemptPlay();
  }
  youtubeUri = state.selected.uri;
}
async function findVideo(content) {
  const id = /^spotify:track:([A-Za-z0-9]{22})$/.exec(content.uri)?.[1];
  if (!id) return null;
  const from = /^[A-Za-z0-9]{22}$/.test(content.playlistId || '') ? content.playlistId : '', key = id + from;
  if (!videoMatches.has(key) || videoMatches.get(key).expires <= Date.now()) {
    const entry = { expires: Infinity };
    entry.task = getJson('/api/video?track=' + encodeURIComponent(id) + (from ? '&playlist=' + from : ''), 25000).catch(error => ({ videoId: null, reason: error.code || 'unavailable', retryAfter: error.retryAfter })).then(result => {
      entry.expires = Date.now() + (result.videoId ? 86400000 : Math.max(60000, (result.retryAfter || 0) * 1000));
      return result;
    });
    videoMatches.set(key, entry);
  }
  return videoMatches.get(key).task;
}
function youtubeUnavailableMessage(reason) {
  if (reason === 'youtube_rate_limited') return 'O YouTube limitou as consultas agora. A busca vai tentar de novo depois da pausa; isso não significa que a faixa não existe lá. Tu também pode escolher o Spotify.';
  if (reason === 'youtube_quota_exceeded') return 'A busca do YouTube atingiu o limite de uso. Isso não significa que a música não existe lá. Usa o Spotify enquanto a busca se recupera.';
  if (['quota_exceeded', 'rate_limited'].includes(reason)) return 'O Spotify limitou a consulta desta faixa. O YouTube continua disponível, mas não consegui confirmar a música agora.';
  if (['search_unavailable', 'search_not_configured', 'unavailable', 'temporarily_unavailable'].includes(reason)) return 'A busca do YouTube está indisponível agora. Tenta mais tarde ou escolhe o Spotify.';
  if (reason === 'track_not_in_collection') return 'Essa faixa não está entre as que o site pode buscar no YouTube. Ela toca pelo Spotify.';
  return 'Ainda não encontrei uma versão compatível desta faixa no YouTube. Escolha outra música ou use o Spotify.';
}
async function selectContent(content, { follow = false, play = true, automatic = false } = {}) {
  if (!/^spotify:(track|episode|playlist):[A-Za-z0-9]{22}$/.test(content?.uri || '')) return;
  // Detach before pausing so late iframe events cannot change the new intent.
  detachController(); state.transitioning = true; state.unavailable = false;
  $('player-unavailable').hidden = true;
  $('youtube-search-link').href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent((content.title || '') + ' ' + (content.artist || content.primaryArtist || ''));
  $('youtube-search-link').hidden = true;
  state.selected = content; state.follow = follow; $('follow').checked = follow;
  state.positionMs = 0; state.playbackDurationMs = content.durationMs || 0; seeking = null;
  setMusicScene(content); if (state.now) paintStage();
  const entity = content.uri.split(':');
  $('spotify-login-link').href = 'https://accounts.spotify.com/login?continue=' + encodeURIComponent('https://open.spotify.com/' + entity[1] + '/' + entity[2]);
  $('spotify-access').hidden = true;
  if (!automatic) state.wantsAudio = play;
  if (!automatic) { videoHasBeenVisible = true; miniVideoDismissed = false; }
  state.pendingPlay = play;
  const requestId = ++selectionId;
  $('player-dock').hidden = false; document.body.classList.add('has-player');
  $('player-context').textContent = follow ? 'Ouvindo com o OGG' : 'Da coleção do OGG';
  $('selected-track').textContent = `No player: ${content.title || 'Playlist'}${content.artist ? ` · ${content.artist}` : ''}`;
  $('player-state').textContent = 'Preparando som…'; $('provider-label').textContent = 'Conferindo a faixa…';
  $('audio-note').textContent = 'Buscando esta faixa para ouvir junto…';
  updateButton();
  let match = null;
  if (state.preferred !== 'spotify' && content.uri.startsWith('spotify:track:')) match = await findVideo(content);
  if (requestId !== selectionId) return;
  state.transitioning = false;
  if (/^[\w-]{11}$/.test(match?.videoId || '')) {
    showProvider('youtube');
    state.loadedUri = content.uri; youtubeVideo = match.videoId;

    ensureYouTube();
  } else if (state.preferred === 'youtube') unavailableYouTube(content.uri.startsWith('spotify:playlist:') ? 'Esta playlist abre no Spotify. Para ouvir pelo YouTube, escolha uma faixa da lista de recentes.' : youtubeUnavailableMessage(match?.reason));
  else useSpotify(content, play, match?.reason ? youtubeUnavailableMessage(match.reason) : '');
  $('youtube-search-link').hidden = Boolean(match?.videoId) || !content.uri.startsWith('spotify:track:');
  if (!automatic) {
    toast(follow ? 'Na mesma frequência do OGG.' : `No player: ${content.title || 'playlist'}`);
  }
  updateButton();
}
$('listen').addEventListener('click', () => {
  window.oggMotion?.launch();
  if (state.unavailable && (state.follow || state.view?.guest)) { setDockExpanded(true); $('player-source').focus(); toast('Escolha Spotify ou outra faixa disponível no YouTube.'); return; }
  if (state.audible && state.follow && state.loadedUri === state.now?.uri) {
    state.wantsAudio = false; state.pendingPlay = false; clearTimeout(autoplayTimer); state.controller?.pause(); state.audible = false;
    $('audio-note').textContent = 'Som pausado por aqui. O Spotify do OGG continua normalmente.'; updateButton(); return;
  }
  if (state.view?.last || state.view?.guest) { if (state.selected?.uri === state.view.uri) togglePlayback(); else selectContent(state.view); }
  else if (state.now?.hasTrack) { state.wantsAudio = true; selectContent(state.now, { follow: true }); }
});
$('back-live').addEventListener('click', () => { if (!state.now?.hasTrack) return; window.oggMotion?.launch(); state.wantsAudio = true; selectContent(state.now, { follow: true }); $('listen').focus({ preventScroll: true }); });
$('follow').addEventListener('change', event => {
  state.follow = event.target.checked;
  if (state.follow && state.now?.hasTrack) selectContent(state.now, { follow: true, play: state.wantsAudio });
  else $('player-context').textContent = 'Explorando a coleção';
  updateButton();
});
$('player-source').addEventListener('change', event => {
  state.preferred = event.target.value;
  if (state.selected) selectContent(state.selected, { follow: state.follow, play: state.wantsAudio });
});
$('use-spotify').addEventListener('click', () => {
  state.preferred = 'spotify'; $('player-source').value = 'spotify';
  if (state.selected) selectContent(state.selected, { follow: state.follow, play: true });
});
$('spotify-retry').addEventListener('click', () => {
  if (!state.selected) return;
  // A fresh Embed can recognize the visitor's new Spotify browser session.
  // Owner authorization and the visitor's login are independent.
  detachController();
  const previous = state.spotifyController;
  state.spotifyController = null; state.spotifyReady = false; state.spotifyUri = null; spotifyCreating = false;
  previous?.destroy?.();
  const container = el('div'); container.id = 'spotify-embed';
  $('spotify-player').replaceChildren(container);
  state.preferred = 'spotify'; $('player-source').value = 'spotify';
  selectContent(state.selected, { follow: state.follow, play: true });
});
// Real user interaction can unlock audio in browsers that refused autoplay.
// Never synthesize gestures or restart audio after the visitor paused it.
function unlockOnInteraction(event) {
  if (!event.isTrusted || !state.wantsAudio || state.audible || !state.ready || !state.selected) return;
  if (event.type === 'keydown' && !['Enter', ' '].includes(event.key)) return;
  const control = event.target instanceof Element ? event.target.closest('button, a, input, label') : null;
  if (control?.id === 'listen' || control?.id === 'dock-play' || control?.id === 'mini-video-play' || control?.id === 'spotify-retry' || control?.matches('.playlist-play, .recent-play, a[target="_blank"]')) return;
  attemptPlay();
}
document.addEventListener('click', unlockOnInteraction);
document.addEventListener('keydown', unlockOnInteraction);
function setDockExpanded(expanded) {
  const collapsed = !expanded;
  $('player-dock').classList.toggle('collapsed', collapsed);
  document.body.classList.toggle('player-collapsed', collapsed);
  $('collapse-player').setAttribute('aria-expanded', String(expanded));
  $('collapse-player').setAttribute('aria-label', expanded ? 'Recolher controles de música' : 'Abrir controles de música');
  scheduleYouTubePlacement();
}
setDockExpanded(false);
$('collapse-player').addEventListener('click', () => setDockExpanded($('player-dock').classList.contains('collapsed')));
function togglePlayback() {
  if (!state.selected) return;
  if (state.unavailable) { setDockExpanded(true); $('player-source').focus(); return; }
  if (state.audible) {
    state.wantsAudio = false; state.pendingPlay = false; clearTimeout(autoplayTimer);
    state.controller?.pause(); state.audible = false; $('player-state').textContent = 'Som pausado'; updateButton();
  } else {
    state.wantsAudio = true;
    if (state.provider === 'youtube') { videoHasBeenVisible = true; miniVideoDismissed = false; placeYouTube(); }
    attemptPlay();
  }
}
$('dock-play').addEventListener('click', togglePlayback);
$('mini-video-play').addEventListener('click', togglePlayback);
$('mini-video-options').addEventListener('click', () => setDockExpanded($('player-dock').classList.contains('collapsed')));
$('mini-video-close').addEventListener('click', () => {
  miniVideoDismissed = true; state.wantsAudio = false; state.pendingPlay = false; state.audible = false;
  clearTimeout(autoplayTimer); state.controller?.pause(); $('player-state').textContent = 'Som pausado';
  placeYouTube(); updateButton();
});

function cover(src, name, className = '', size = 300) {
  const img = el('img', className); if (safeUrl(src, true)) img.crossOrigin = 'anonymous'; img.src = safeUrl(src, true) || '/assets/ogg-orbital.webp'; img.alt = name; img.width = img.height = size; img.loading = 'lazy'; img.decoding = 'async';
  if (!safeUrl(src, true)) img.classList.add('fallback');
  img.addEventListener('error', () => {
    if (img.crossOrigin) { img.removeAttribute('crossorigin'); img.src = safeUrl(src, true); return; } // CDN without CORS: picture still shows
    if (!img.classList.contains('fallback')) { img.classList.add('fallback'); img.src = '/assets/ogg-orbital.webp'; }
  });
  return img;
}
const songCount = total => Number.isInteger(total) ? (total === 1 ? '1 música' : total.toLocaleString('pt-BR') + ' músicas') : 'Playlist do OGG';
function actionButton(label, name, onClick, className = 'btn') {
  const button = el('button', className); if (name) button.append(icon(name)); button.append(document.createTextNode(label)); button.type = 'button'; button.addEventListener('click', () => onClick(button)); return button;
}
function renderPlaylists() {
  const grid = $('playlists-grid'), items = state.library?.playlists || [];
  const signature = JSON.stringify(items.map(p => [p.id, p.name, p.image, p.total]));
  if (items.length && signature === playlistsShown) return;
  playlistsShown = signature; grid.replaceChildren();
  if (!items.length) { grid.append(el('p', 'empty-state', 'As playlists não carregaram agora. Elas continuam no meu perfil do Spotify.')); return; }
  const main = el('div', 'records'), rest = el('div', 'records-more'); grid.append(main); if (items.some(p => !p.featured)) grid.append(rest);
  for (const p of items) {
    const name = p.name.trim(), card = el('article', p.featured ? 'record' : 'record record-small'), art = el('button', 'record-cover');
    art.type = 'button'; art.setAttribute('aria-label', 'Ver as músicas de ' + name); art.append(cover(p.image, '')); art.addEventListener('click', () => openSheet(p, art));
    const info = el('div', 'record-info'), heading = el('h3', p.featured ? 'poster' : ''); info.append(heading); const side = p.featured ? el('div', 'record-side') : info; side.append(el('p', 'note', songCount(p.total)));
    if (p.featured) {
      const actions = el('div', 'actions'), link = externalLink(p.url, 'Spotify'); link.className = 'btn'; link.prepend(icon('spotify')); link.setAttribute('aria-label', 'Abrir ' + name + ' no Spotify');
      actions.append(actionButton('Ver músicas', '', button => openSheet(p, button), 'btn btn-main'), link); side.append(actions); info.append(side);
    }
    card.append(art, info); (p.featured ? main : rest).append(card);
    card.addEventListener('pointerenter', () => window.oggMotion?.look(p.image)); card.addEventListener('focusin', event => { if (event.target.matches(':focus-visible')) window.oggMotion?.look(p.image); });
    for (const event of ['pointerleave', 'focusout']) card.addEventListener(event, () => window.oggMotion?.look(null));
    if (p.featured) poster(heading, name, { fluid: true, maxHeight: () => innerWidth <= 820 ? 84 : 112, maxSize: 124 }); else heading.textContent = name;
    // Black and white covers follow the colour of the current song instead.
    readPalette(p.image).then(palette => { if (palette && !palette.neutral) applyPalette(card.style, palette); });
  }
}
let sheetOpener = null, sheetRequest = 0;
async function openSheet(playlist, opener) {
  const request = ++sheetRequest, name = playlist.name.trim(), list = $('sheet-tracks');
  sheetOpener = opener; $('sheet-title').textContent = name; $('sheet-meta').textContent = songCount(playlist.total);
  $('sheet-cover').src = safeUrl(playlist.image, true) || '/assets/ogg-orbital.webp'; $('sheet-link').href = safeUrl(playlist.url) || 'https://open.spotify.com/';
  $('sheet-play').onclick = () => selectContent({ uri: playlist.uri, title: name, artist: 'Playlist do OGG', albumImageUrl: playlist.image, songUrl: playlist.url });
  list.replaceChildren(...Array.from({ length: 6 }, () => el('li', 'song-skeleton')));
  $('sheet').hidden = $('sheet-scrim').hidden = false; document.body.classList.add('sheet-open'); document.documentElement.classList.add('sheet-lock');
  for (const node of document.querySelectorAll('main, .top, .foot')) node.inert = true;
  $('sheet-title').focus({ preventScroll: true });
  readPalette(playlist.image).then(palette => { if (request !== sheetRequest) return; $('sheet').removeAttribute('style'); if (palette && !palette.neutral) applyPalette($('sheet').style, palette); });
  try {
    const data = await getJson('/api/playlist?id=' + encodeURIComponent(playlist.id));
    if (request !== sheetRequest) return;
    if (!data.tracks.length) throw new Error('empty');
    $('sheet-meta').textContent = songCount(data.total);
    list.replaceChildren(...data.tracks.map(track => songRow({ ...track, playlistId: playlist.id }, time(track.durationMs))));
    if (data.total > data.tracks.length) list.append(el('li', 'note', 'Aqui vão as ' + data.tracks.length + ' primeiras. O resto tá no Spotify.'));
    updateButton();
  } catch { if (request === sheetRequest) list.replaceChildren(el('li', 'empty-state', 'A lista não carregou agora. Tu ainda pode ouvir a playlist inteira ou abrir no Spotify.')); }
}
function closeSheet() {
  if ($('sheet').hidden || !document.body.classList.contains('sheet-open')) return;
  sheetRequest++; document.body.classList.remove('sheet-open'); document.documentElement.classList.remove('sheet-lock');
  const leave = (node, frames) => { const done = () => { if (!document.body.classList.contains('sheet-open')) node.hidden = true; }; if (window.oggMotion) window.oggMotion.close(node, frames, done); else done(); };
  leave($('sheet'), innerWidth <= 820 ? [{ transform: 'none' }, { transform: 'translateY(100%)' }] : [{ transform: 'none' }, { transform: 'translateX(100%)' }]); leave($('sheet-scrim'), [{ opacity: 1 }, { opacity: 0 }]);
  for (const node of document.querySelectorAll('main, .top, .foot')) node.inert = false;
  sheetOpener?.focus?.({ preventScroll: true });
}
$('sheet-close').addEventListener('click', closeSheet); $('sheet-scrim').addEventListener('click', closeSheet);
function songRow(track, detail) {
  const row = el('li', 'song'), play = el('button', 'song-play'), copy = el('span', 'song-copy'); row.setAttribute('data-uri', track.uri);
  play.type = 'button'; play.setAttribute('aria-label', 'Ouvir ' + track.title + ', de ' + track.artist);
  copy.append(el('strong', '', track.title), el('span', '', track.artist));
  play.append(cover(track.albumImageUrl, '', '', 48), copy, el('span', 'song-detail', detail)); play.addEventListener('click', () => playTrack(track));
  const link = externalLink(track.songUrl, ''); link.className = 'song-link'; link.setAttribute('aria-label', 'Abrir ' + track.title + ' no Spotify'); link.append(icon('spotify'));
  row.append(play, link); return row;
}
let recentShown = '', deckTrack = null, playlistsShown = '';
function showDeckSong(track) {
  if (!track) return;
  deckTrack = track; $('deck-when').textContent = track.playedAt ? 'Tocou ' + relativeTime(track.playedAt) : ''; $('deck-when').title = track.playedAt ? new Date(track.playedAt).toLocaleString('pt-BR', { timeZone: 'America/Bahia' }) : '';
  poster($('deck-title'), track.title, { maxHeight: () => innerWidth <= 820 ? 104 : 108, maxSize: 104 });
  $('deck-artist').textContent = track.artist; $('deck-link').href = safeUrl(track.songUrl) || 'https://open.spotify.com/'; $('deck-info').hidden = false; updateButton();
}
function playTrack(track) {
  window.oggMotion?.launch();
  if (state.selected?.uri === track.uri) togglePlayback(); else selectContent(track);
}
$('deck-play').addEventListener('click', () => { if (deckTrack) playTrack(deckTrack); });
function renderRecent() {
  const list = $('recent-list'), items = recentSongs(), signature = items.map(track => track.uri + track.playedAt).join();
  // Same songs: refresh only the time, keeping the visitor's place.
  if (signature && signature === recentShown) { if (deckTrack) showDeckSong(deckTrack); return; }
  const focused = list.contains?.(document.activeElement) ? document.activeElement.closest('[data-uri]')?.getAttribute('data-uri') : null;
  recentShown = signature; list.replaceChildren();
  if (!items.length) { $('deck-info').hidden = true; list.append(el('li', 'empty-state', 'As últimas músicas não carregaram agora. Enquanto isso, vai de playlist.')); return; }
  items.forEach((track, index) => {
    const card = el('li', 'played'), play = el('button', 'played-cover'); card.setAttribute('data-uri', track.uri);
    play.type = 'button'; play.setAttribute('aria-label', 'Ouvir ' + track.title + ', de ' + track.artist); play.append(cover(track.albumImageUrl, '', '', 420));
    play.addEventListener('click', () => { window.oggMotion?.deck.go(index); playTrack(track); }); card.append(play); list.append(card);
  });
  if (window.oggMotion) window.oggMotion.deck.set(items); else showDeckSong(items[0]);
  if (focused) [...list.children].find(card => card.getAttribute('data-uri') === focused)?.firstElementChild.focus({ preventScroll: true });
  updateButton();
}
for (const [id, direction] of [['rail-prev', -1], ['rail-next', 1]]) $(id).addEventListener('click', () => { if (window.oggMotion) window.oggMotion.deck.step(direction); else $('recent-list').scrollBy({ left: direction * 260 }); });
function renderLibrary(data) {
  if (state.library) {
    data = { ...data, availability: { ...data.availability } };
    for (const key of ['playlists', 'recent']) if (!['ready', 'stale'].includes(data.availability[key]) && state.library[key]?.length) {
      data[key] = state.library[key]; data.availability[key] = 'stale';
    }
    // If only the list of the other public playlists failed, keep the ones already shown.
    const extra = state.library.playlists?.filter(item => !item.featured) || [];
    if (data.availability.owned && data.availability.owned !== 'ready' && extra.length && !data.playlists?.some(item => !item.featured)) data.playlists = [...(data.playlists || []), ...extra];
  }
  const photo = state.library?.profile?.image; state.library = data;
  if (state.now && !state.now.hasTrack) renderNow(state.now);
  $('profile-link').href = safeUrl(data.profile.url) || 'https://open.spotify.com/';
  if (safeUrl(data.profile.image, true)) $('profile-image').src = data.profile.image;
  const stale = data.availability?.playlists === 'stale';
  $('playlists-note').hidden = !stale && !data.playlistsTruncated;
  $('playlists-note').textContent = stale ? 'Mostrando a última versão que o Spotify entregou. Atualiza sozinho quando ele liberar.' : 'Tem mais playlists no meu perfil.';
  renderPlaylists(); renderRecent(); if (photo !== data.profile?.image) window.oggCommunity?.render();
}
async function getJson(url, timeout = 12000, options = {}) {
  const response = await fetch(url, { ...options, signal: AbortSignal.timeout(timeout) });
  if (!response.ok) {
    let body; try { body = await response.json(); } catch {}
    const error = new Error('unavailable'); error.code = body?.error; error.retryAfter = Math.max(0, Number(response.headers.get('Retry-After')) || body?.retryAfter || 0); throw error;
  }
  return response.json();
}
async function pollNow() {
  clearTimeout(pollTimer);
  if (document.hidden) return;
  try { renderNow(await getJson('/api/musica')); }
  catch (error) {
    state.failures++; state.retryMs = Math.max((error.retryAfter || 0) * 1000, Math.min(60000, 8000 * 2 ** Math.min(state.failures, 3)));
    $('owner-status').textContent = 'Reconectando ao Spotify'; $('live-dot').classList.add('offline');
    $('audio-note').textContent = 'A conexão oscilou. Vou tentar de novo em instantes.';
    if (!state.now) { poster($('track-title'), 'O som volta já', stageHeight); $('track-artist').textContent = 'As playlists continuam aqui embaixo.'; }
  } finally { pollTimer = setTimeout(pollNow, state.retryMs); }
}
const periods = {
  mes: { button: 'stats-month', text: 'Ranking oficial do Spotify nas últimas 4 semanas. Quanto maior o nome, mais tocou.' },
  semestre: { button: 'stats-half', text: 'Ranking oficial do Spotify nos últimos 6 meses. Quanto maior o nome, mais tocou.' },
  ano: { button: 'stats-year', text: 'Ranking oficial do Spotify no último ano. Quanto maior o nome, mais tocou.' }
};
const usable = top => ['ready', 'stale'].includes(top?.availability);
function renderStats(data) {
  // A temporary failure must not erase a ranking that is already on screen.
  if (usable(data.top) || !rankings.mes) rankings.mes = data.top; else if (usable(rankings.mes)) rankings.mes = { ...rankings.mes, availability: 'stale' };
  if (rankingPeriod === 'mes') renderRanking();
}
let rankingShown = '';
function renderRanking() {
  const signature = rankingPeriod + JSON.stringify(rankings[rankingPeriod]);
  if (signature === rankingShown) return; rankingShown = signature;
  if (window.oggMotion) window.oggMotion.flip($('rankings'), '.rank', drawRanking); else drawRanking();
}
function drawRanking() {
  const top = rankings[rankingPeriod], ready = usable(top);
  for (const [key, period] of Object.entries(periods)) $(period.button).setAttribute('aria-pressed', String(key === rankingPeriod));
  $('stats-context').textContent = ready ? periods[rankingPeriod].text + (top.availability === 'stale' ? ' Esta é a última atualização disponível.' : '') : 'O Spotify não liberou esse ranking agora.';
  for (const type of ['artists', 'tracks']) {
    const list = $('stats-' + type); list.replaceChildren();
    const entries = ready ? top[type] || [] : [];
    for (const item of entries) {
      const row = el('li', 'rank'), image = item.albumImageUrl || item.image, link = externalLink(item.songUrl || item.url, ''), copy = el('span', 'rank-copy');
      copy.append(el('strong', '', item.title || item.name)); if (item.artist) copy.append(el('span', '', item.artist));
      link.className = 'rank-link'; link.append(cover(item.albumImageUrl || item.image, '', '', 88), copy); row.append(link);
      row.setAttribute('data-key', item.uri || item.url || item.name);
      row.addEventListener('pointerenter', () => window.oggMotion?.look(image)); row.addEventListener('focusin', event => { if (event.target.matches(':focus-visible')) window.oggMotion?.look(image); });
      for (const event of ['pointerleave', 'focusout']) row.addEventListener(event, () => window.oggMotion?.look(null));
      if (item.uri) { row.setAttribute('data-uri', item.uri); const play = el('button', 'icon-btn'); play.type = 'button'; play.setAttribute('aria-label', 'Ouvir ' + item.title + ', de ' + item.artist); play.append(icon('play')); play.addEventListener('click', () => playTrack(item)); row.append(play); }
      const spotify = externalLink(item.songUrl || item.url, ''); spotify.className = 'song-link'; spotify.setAttribute('aria-label', 'Abrir ' + (item.title || item.name) + ' no Spotify'); spotify.append(icon('spotify')); row.append(spotify);
      list.append(row);
    }
    if (!entries.length) list.append(el('li', 'empty-state', ready ? 'Ainda não tem registro nesse período.' : 'Dados temporariamente indisponíveis.'));
  }
  updateButton();
}
async function showRanking(period) {
  rankingPeriod = period;
  for (const [key, item] of Object.entries(periods)) $(item.button).setAttribute('aria-pressed', String(key === period));
  if (usable(rankings[period])) { $('rankings').removeAttribute('aria-busy'); return renderRanking(); }
  $('rankings').setAttribute('aria-busy', 'true');
  try { rankings[period] = (await getJson('/api/estatisticas' + (period === 'mes' ? '' : '?periodo=' + period))).top; } catch { rankings[period] = null; }
  if (rankingPeriod !== period) return;
  $('rankings').removeAttribute('aria-busy'); renderRanking();
}
for (const [key, period] of Object.entries(periods)) $(period.button).addEventListener('click', () => showRanking(key));
async function pollStats() {
  clearTimeout(statsTimer); if (document.hidden) return;
  let retry = 300000;
  try { const data = await getJson('/api/estatisticas'); retry = Math.max(retry, (data.retryAfter || 0) * 1000); renderStats(data); }
  catch (error) { retry = Math.max(retry, (error.retryAfter || 0) * 1000); renderStats({}); }
  finally { statsTimer = setTimeout(pollStats, Math.min(retry, 2147483647)); }
}
function presenceCard(person) {
    let guestUrl = null;
    if (person.source === 'guest' && person.url) { try { const parsed = new URL(person.url); if (parsed.protocol === 'https:' && !parsed.username && !parsed.password) guestUrl = parsed.href; } catch {} }
    const link = person.source === 'guest' ? el(guestUrl ? 'a' : 'div') : person.url ? externalLink(person.url, '') : el('div');
    if (guestUrl) { link.href = guestUrl; link.target = '_blank'; link.rel = 'noopener noreferrer nofollow ugc'; }
    link.className = 'presence-person';
    const avatar = el('span', 'presence-avatar', (person.name || '?').slice(0, 1).toUpperCase());
    const previews=person.previews||[],instagram=previews.find(p=>p.url===person.instagramUrl&&p.provider==='Instagram'),spotify=previews.find(p=>p.url===person.spotifyUrl&&p.provider==='Spotify');
    const candidates=[...new Set([person.instagramUrl?person.instagramImage:null,instagram?.image,spotify?.type==='profile'?spotify.image:null,spotify?.type==='playlist'?spotify.creator?.image:null,...(person.imageCandidates||[]),person.image,spotify?.type==='playlist'?spotify.image:null].map(value=>safeUrl(value,true)).filter(Boolean))];
    const image=el('img');image.alt='';image.width=image.height=40;image.loading='lazy';image.referrerPolicy='no-referrer';
    let avatarIndex=0;const nextAvatar=()=>{image.src=candidates[avatarIndex++]||'/assets/visitor-avatar.svg';if(avatarIndex>candidates.length)image.onerror=null;};
    image.onerror=nextAvatar;nextAvatar();avatar.replaceChildren(image);
    const copy = el('span', 'presence-person-copy'); copy.append(el('strong', '', person.name));
    const postedAt = new Date(person.presentAt);
    if (Number.isFinite(postedAt.getTime())) {
      const fullDate = postedAt.toLocaleString('pt-BR', {day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit',hour12:false,timeZone:'America/Bahia'});
      const stamp = el('time', 'presence-date', Date.now() - postedAt.getTime() < 86400000 ? relativeTime(person.presentAt) : fullDate);
      stamp.dateTime = postedAt.toISOString(); stamp.title = fullDate + ' · horário da Bahia'; copy.append(stamp);
    }
    link.append(avatar, copy); if (person.source === 'guest' ? guestUrl : person.url) link.append(icon('arrow'));
    const entry = el('article', 'presence-entry'); entry.append(link);
    if (person.creator) copy.append(el('small', 'creator-badge', 'OGG | Criador')); else if (person.source === 'guest') copy.append(el('small', '', 'Visitante · perfil informado'));
    if (person.comment) entry.append(el('p', 'presence-comment', person.comment));
    if (person.source === 'guest' || person.creator) {
      const links = el('div', 'presence-socials');
      for (const [value, label, host] of [[person.instagramUrl,'Instagram ↗','www.instagram.com'],[person.spotifyUrl,person.spotifyUrl?.includes('/playlist/') ? 'Playlist ↗' : 'Spotify ↗','open.spotify.com']]) {
        try { const parsed = new URL(value); if (parsed.protocol !== 'https:' || parsed.hostname !== host || parsed.username || parsed.password) continue;
          const social = el('a', '', label); social.href = parsed.href; social.target = '_blank'; social.rel = 'noopener noreferrer nofollow ugc'; links.append(social);
        } catch {}
      }
      entry.append(links);
      for (const preview of (person.compact ? [] : person.previews || []).slice(0, 2)) {
        if (![person.instagramUrl, person.spotifyUrl].includes(preview.url) || !/^https:\/\/(?:www\.instagram\.com\/|open\.spotify\.com\/)/.test(preview.url)) continue;
        const card = el('a', 'presence-preview'); card.href = preview.url; card.target = '_blank'; card.rel = 'noopener noreferrer nofollow ugc';
        const imageUrl = safeUrl(preview.image, true);
        if (imageUrl) { const image = el('img'); image.src = imageUrl; image.alt = ''; image.width = image.height = 52; image.loading = 'lazy'; image.referrerPolicy = 'no-referrer'; image.addEventListener('error', () => { image.hidden = true; }, {once:true}); card.append(image); }
        const text = el('span'); text.append(el('small', '', preview.provider + (preview.type === 'playlist' ? ' · Playlist' : ' · Perfil')), el('strong', '', preview.title));
        if (preview.description) text.append(el('span', 'presence-preview-description', preview.description));
        const facts=[], detail=preview.details||{};
        if (detail.author) facts.push('Por '+detail.author);
        if (Number.isSafeInteger(detail.trackCount)) facts.push(detail.trackCount.toLocaleString('pt-BR')+' faixas');
        if (Number.isSafeInteger(detail.followers)) facts.push(detail.followers.toLocaleString('pt-BR')+' seguidores');
        else if(detail.followersDisplay)facts.push(detail.followersDisplay+' seguidores');
        if(Number.isSafeInteger(detail.following))facts.push(detail.following.toLocaleString('pt-BR')+' seguindo');else if(detail.followingDisplay)facts.push(detail.followingDisplay+' seguindo');
        if(Number.isSafeInteger(detail.posts))facts.push(detail.posts.toLocaleString('pt-BR')+' publicações');else if(detail.postsDisplay)facts.push(detail.postsDisplay+' publicações');
        if (detail.durationSeconds>0) { const hours=Math.floor(detail.durationSeconds/3600),minutes=Math.floor(detail.durationSeconds%3600/60); facts.push(hours?hours+' h '+minutes+' min':minutes?minutes+' min':detail.durationSeconds+' s'); }
        if (facts.length) text.append(el('small','presence-preview-facts',facts.join(' · ')));
        card.append(text); entry.append(card);
      }
    }
    return entry;
}
function renderPresence(items) {
  presenceItems = items || [];
  if (window.oggCommunity) { window.oggCommunity.refresh(); updateGuestControls(); return; }
  const wall = $('presence-wall'); wall.replaceChildren();
  for (const person of presenceItems.slice(0, presenceLimit)) {
    wall.append(presenceCard(person));

  }
  if (!presenceItems.length) wall.append(el('p', 'presence-empty', 'O mural tá aberto. O próximo nome pode ser o teu.'));
  $('more-presences').hidden = presenceItems.length <= presenceLimit;
  const mine = presenceItems.some(item => item.id === presenceSession?.profile?.id);
  updateGuestControls();
  $('presence-remove').hidden = !mine;
  $('presence-mark').textContent = mine ? 'Minha presença tá marcada' : 'Marcar minha presença';
}
async function pollPresence() {
  if (window.oggCommunity) return window.oggCommunity.refresh();
  if (document.hidden) return;
  const requestId = ++presenceRefreshId;
  const jobs = await Promise.allSettled([getJson('/api/presenca?acao=lista', 12000, {cache:'no-store',credentials:'same-origin'}), getJson('/api/presenca?acao=eu', 12000, {cache:'no-store',credentials:'same-origin'})]);
  if (requestId !== presenceRefreshId) return;
  const accountReady = jobs[1].status === 'fulfilled';
  if (accountReady) {
    presenceSession = jobs[1].value;
    updateGuestControls();
    const signedIn = Boolean(presenceSession.profile);
    $('presence-login').hidden = signedIn || !presenceSession.enabled;
    $('presence-session').hidden = !signedIn;
    if (signedIn) {
      $('presence-greeting').textContent = 'Conta conectada: ' + presenceSession.profile.name;
      const image = safeUrl(presenceSession.profile.image, true);
      $('presence-user-image').hidden = !image;
      if (image) $('presence-user-image').src = image;
    }
  }
  if (jobs[0].status === 'fulfilled' && jobs[0].value.availability === 'ready') {
    renderPresence(jobs[0].value.items);
  }
  const code = new URLSearchParams(location.search || '').get('presenca');
  const messages = {
    'spotify-limite':'O Spotify atingiu o limite de consultas do app e pausou novos logins. Tenta de novo depois que liberar. Tua conta não foi rejeitada.',
    'perfil-recusado':'O Spotify recusou o acesso ao perfil usado neste login. Confere a conta na próxima tela. Se for a conta certa, ela precisa ter acesso liberado a este site.',
    'conta-nao-liberada':'O Spotify recusou o acesso ao perfil usado neste login. Confere a conta na próxima tela. Se for a conta certa, ela precisa ter acesso liberado a este site.',
    'conexao-expirada':'O login expirou ou voltou para outro navegador. Começa de novo por aqui e termina o login neste mesmo navegador.',
    'permissao-recusada':'A autorização não foi concluída. Para entrar, confirma a leitura do teu perfil na tela do Spotify.',
    'conectado':'O Spotify autorizou, mas este navegador não manteve a sessão. Permite os cookies deste site e tenta novamente.',
    'conexao-negada':'Não consegui confirmar o perfil no Spotify. Confere a conta e autoriza de novo.',
    'indisponivel':'O Spotify não respondeu agora. Tenta entrar novamente em instantes.'
  };
  const waitSeconds = Number(new URLSearchParams(location.search || '').get('aguarde'));
  if (code === 'spotify-limite' && waitSeconds > 0 && waitSeconds < 604800) {
    const when = new Date(Date.now() + waitSeconds * 1000).toLocaleString('pt-BR', { dateStyle:'short', timeStyle:'short' });
    messages['spotify-limite'] += ' Próxima tentativa indicada pelo Spotify: ' + when + '.';
  }
  const signedIn = Boolean(presenceSession?.profile);
  $('presence-login-help').hidden = signedIn || !code;
  $('presence-login-label').textContent = code && !signedIn ? 'Conferir conta no Spotify' : 'Entrar com Spotify';
  if (signedIn) {
    $('presence-feedback').textContent = presenceItems.some(item => item.id === presenceSession.profile.id) ? 'Tua presença já tá no mural.' : 'Conectou. Agora toca em “Marcar minha presença” para aparecer no mural.';
  } else if (!accountReady) $('presence-feedback').textContent = 'Não consegui conferir teu login agora. Atualiza a página e tenta novamente.';
  else $('presence-feedback').textContent = messages[code] || (code ? 'O login não terminou. Confere a conta e tenta novamente.' : '');
  if (jobs[0].status === 'fulfilled' && jobs[0].value.availability !== 'ready') $('presence-feedback').textContent = 'O mural está reconectando. Teu login pode continuar; tenta marcar a presença daqui a pouco.';
  // Consume callback feedback once. A restored Chrome/iOS page must not replay
  // an old denial after a newer, valid session has already been confirmed.
  if (accountReady && code && typeof history !== 'undefined' && typeof location.href === 'string') {
    const url = new URL(location.href); url.searchParams.delete('presenca'); url.searchParams.delete('aguarde');
    history.replaceState(history.state, '', url.pathname + url.search + url.hash);
  }
}
async function presenceAction(action) {
  if (presenceBusy || !presenceSession?.csrf) return;
  presenceRefreshId++;
  presenceBusy = true;
  $('presence-mark').disabled = $('presence-remove').disabled = $('presence-logout').disabled = true;
  try {
    const response = await fetch('/api/presenca?acao=' + action, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({csrf:presenceSession.csrf}),signal:AbortSignal.timeout(12000)});
    if (!response.ok) throw Error('unavailable');
    const data = await response.json();
    if (data.items) renderPresence(data.items);
    if (action === 'sair') { presenceSession = null; await pollPresence(); }
    $('presence-feedback').textContent = action === 'marcar' ? 'Presença marcada. Tu tá no mural do OGG.' : action === 'remover' ? 'Teu perfil saiu do mural.' : 'Tu saiu da conta. A presença pode ser removida antes de sair.';
  } catch { $('presence-feedback').textContent = 'Não consegui confirmar agora. Entra de novo e tenta mais uma vez.'; }
  finally { presenceBusy = false; $('presence-mark').disabled = $('presence-remove').disabled = $('presence-logout').disabled = false; }
}
function normalizeGuestInput(value, kind) {
  let text = String(value || '').trim();
  if (/^(?:www\.)?instagram\.com\//i.test(text) || /^open\.spotify\.com\//i.test(text)) return 'https://' + text;
  if (kind === 'instagram' && /^@?[A-Za-z0-9._]{1,30}$/.test(text)) return 'https://www.instagram.com/' + text.replace(/^@/, '') + '/';
  if (kind === 'spotify') {
    if (/^spotify:(?:user|playlist):[A-Za-z0-9._-]+$/.test(text)) return 'https://open.spotify.com/' + text.slice(8).replace(':', '/');
    if (/^(?:user|playlist)\/[A-Za-z0-9._-]+$/.test(text)) return 'https://open.spotify.com/' + text;
    if (/^@?[A-Za-z0-9._-]{1,64}$/.test(text)) return 'https://open.spotify.com/user/' + text.replace(/^@/, '');
  }
  return text;
}
for (const [id, kind] of [['guest-url','instagram'],['guest-spotify-url','spotify']]) $(id).addEventListener('blur', () => { $(id).value = normalizeGuestInput($(id).value, kind); });
let guestBusy = false;
function updateGuestControls() {
  const marked = presenceItems.some(item => item.id === presenceSession?.guest?.id);
  $('guest-submit').disabled = guestBusy || marked || !presenceSession?.guest;
  $('guest-submit').textContent = marked ? 'Teu salve já tá no mural' : 'Deixar meu salve';
  $('guest-remove').hidden = !marked; $('guest-remove').disabled = guestBusy;
  for (const id of ['guest-name','guest-comment','guest-url','guest-spotify-url']) $(id).disabled = marked || guestBusy;
}
async function guestAction(remove = false) {
  if (guestBusy || (!remove && presenceItems.some(item => item.id === presenceSession?.guest?.id))) return;
  guestBusy = true; $('guest-submit').disabled = $('guest-remove').disabled = true; $('guest-submit').textContent = 'Publicando…';
  try {
    if (!presenceSession?.guest) await pollPresence();
    if (!presenceSession?.guest) throw new Error('session');
    const body = { csrf:presenceSession.guest.csrf, name:$('guest-name').value, comment:$('guest-comment').value, instagramUrl:normalizeGuestInput($('guest-url').value,'instagram'), spotifyUrl:normalizeGuestInput($('guest-spotify-url').value,'spotify'), website:$('guest-website').value };
    const response = await fetch('/api/presenca?acao=' + (remove ? 'remover-convidado' : 'convidado'), { method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json'}, body:JSON.stringify(body), signal:AbortSignal.timeout(18000) });
    if (!response.ok) throw Object.assign(new Error('unavailable'), {status:response.status});
    const data = await response.json(); renderPresence(data.items);
    $('guest-feedback').textContent = remove ? 'Teu salve saiu do mural.' : 'Teu salve tá no mural. Valeu por colar!';
    if (!remove) { $('guest-comment').value = ''; window.oggMotion?.burst($('guest-submit')); }
  } catch (error) {
    $('guest-feedback').textContent = error.status === 429 ? 'Muitos envios por agora. Tenta de novo mais tarde.' : error.status === 409 ? 'Esse perfil já deixou presença no mural. Não vou duplicar o mesmo perfil.' : error.status === 400 ? 'Confere teu nome e os links completos do Instagram ou Spotify. O comentário pode ter até 280 caracteres.' : 'Não consegui salvar agora. Atualiza a página e tenta novamente.';
  } finally { guestBusy = false; updateGuestControls(); }
}
$('more-presences').addEventListener('click', () => { if (window.oggCommunity) return; presenceLimit += 20; renderPresence(presenceItems); });
$('guest-form').addEventListener('submit', event => { event.preventDefault(); guestAction(); });
$('guest-remove').addEventListener('click', () => guestAction(true));
$('presence-mark').addEventListener('click', () => presenceAction('marcar'));
$('presence-remove').addEventListener('click', () => presenceAction('remover'));
$('presence-logout').addEventListener('click', () => presenceAction('sair'));
window.addEventListener('pageshow', event => { if (event.persisted) return pollPresence(); });
async function pollLibrary() {
  clearTimeout(libraryTimer); if (document.hidden) return;
  let retry = 300000;
  try { const data = await getJson('/api/biblioteca'); retry = Math.min(900000, Math.max(retry, (data.retryAfter || 0) * 1000)); renderLibrary(data); }
  catch (error) { retry = Math.max(retry, (error.retryAfter || 0) * 1000); if (!state.library) { renderPlaylists(); renderRecent(); } }
  finally { libraryTimer = setTimeout(pollLibrary, Math.min(retry, 2147483647)); }
}
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearTimeout(pollTimer); clearTimeout(libraryTimer); clearTimeout(statsTimer);
    if (state.provider === 'youtube') { state.pendingPlay = state.wantsAudio; state.audible = false; state.controller?.pause(); updateButton(); }
  }
  else { pollNow(); pollLibrary(); pollStats(); pollPresence(); placeYouTube(); if (state.provider === 'youtube' && state.wantsAudio) attemptPlay(); }
});
setInterval(() => {
  if (document.hidden) return;
  updateProgress();
  let position = state.positionMs || 0, duration = state.playbackDurationMs || 0;
  if (state.provider === 'youtube' && state.ready && state.controller === youtubeAdapter) {
    position = (youtubePlayer?.getCurrentTime?.() || 0) * 1000;
    duration = (youtubePlayer?.getDuration?.() || 0) * 1000;
  }
  const percent = duration ? Math.min(100, Math.max(0, position / duration * 100)) : 0;
  $('inline-video-slot').style.setProperty('--song-position', percent + '%');
}, 1000);
$('share').addEventListener('click', async () => {
  try {
    const text = state.now?.hasTrack ? `O @oggdann tá ouvindo ${state.now.title}, de ${state.now.artist}. Cola junto:` : state.view?.last ? `O @oggdann acabou de ouvir ${state.view.title}, de ${state.view.artist}. Cola no som:` : 'Cola no som do @oggdann:';
    if (navigator.share) await navigator.share({ title: 'OGG: meu som, sem filtro', text, url: 'https://oggspotify.vercel.app/' });
    else { await navigator.clipboard.writeText(text + ' https://oggspotify.vercel.app/'); toast('Link copiado.'); }
  } catch (error) { if (error.name !== 'AbortError') toast('Compartilha: oggspotify.vercel.app'); }
});
function toggleImmersive(force) {
  const enabled = typeof force === 'boolean' ? (document.body.classList.toggle('immersive', force), force) : document.body.classList.toggle('immersive');
  $('immersive').setAttribute('aria-pressed', String(enabled)); $('immersive').setAttribute('aria-label', enabled ? 'Sair do modo palco' : 'Ativar modo palco');
  layoutPoster($('track-title')); if (enabled) window.scrollTo({ top: 0, behavior: 'auto' });
}
const swapStage = force => { if (window.oggMotion) window.oggMotion.swap(() => toggleImmersive(force)); else toggleImmersive(force); };
$('immersive').addEventListener('click', () => swapStage());
$('cover-card').addEventListener('click', () => { if (state.provider !== 'youtube' || state.unavailable) swapStage(); });
$('cover-card').addEventListener('keydown', event => {
  if (['Enter', ' '].includes(event.key) && (state.provider !== 'youtube' || state.unavailable)) { event.preventDefault(); swapStage(); }
});
document.addEventListener('keydown', event => { if (event.key !== 'Escape') return; if (!$('sheet').hidden) closeSheet(); else if (document.body.classList.contains('immersive')) swapStage(false); });
$('open-player').addEventListener('click', () => setDockExpanded($('player-dock').classList.contains('collapsed')));
poster($('foot-slogan'), 'Meu som. Sem filtro.', { lines: ['Meu som.', 'Sem filtro.'], maxHeight: () => 760, maxSize: 400 });
for (const heading of document.querySelectorAll('[data-poster]')) poster(heading, heading.textContent, { maxSize: 84, maxHeight: () => innerWidth <= 820 ? 108 : heading.id === 'presence-heading' ? 190 : 84 });
setTimeout(() => document.body.classList.remove('booting'), 2600);
if ('IntersectionObserver' in window) {
  const observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      for (const link of document.querySelectorAll('.nav-link')) link.classList.toggle('active', link.hash === `#${entry.target.id}`);
      window.oggMotion?.section(entry.target.id);
    }
  }, { rootMargin: '-15% 0px -65% 0px' });
  for (const id of ['agora', 'recentes', 'playlists', 'numeros', 'presenca', 'fim']) observer.observe($(id));
  // The stage has its own controls, so the dock waits until they scroll away.
  new IntersectionObserver(([entry]) => document.body.classList.toggle('on-stage', entry.isIntersecting), { rootMargin: '-72px 0px 0px' }).observe($('stage-actions'));
}
// Warm YouTube while the current song loads. Spotify loads only when selected
// or when there is no matching YouTube version, so two players never start.
ensureYouTube(); pollNow(); pollLibrary(); pollStats(); pollPresence();

// The stage header gets its backdrop as soon as the page moves.
const markScroll = () => document.documentElement.classList.toggle('scrolled', (window.scrollY || 0) > 8); markScroll();
window.addEventListener('scroll', () => { scheduleYouTubePlacement(); markScroll(); }, {passive:true});
window.addEventListener('resize', scheduleYouTubePlacement, {passive:true});
window.visualViewport?.addEventListener('resize', scheduleYouTubePlacement, {passive:true});
window.visualViewport?.addEventListener('scroll', scheduleYouTubePlacement, {passive:true});
if ('ResizeObserver' in window) {
  const videoLayout = new ResizeObserver(scheduleYouTubePlacement);
  videoLayout.observe($('cover-image')); videoLayout.observe($('agora'));
}
document.fonts?.ready.then(scheduleYouTubePlacement);
