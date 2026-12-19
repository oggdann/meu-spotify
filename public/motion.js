/* OGG motion: the living ink behind the page, the elastic letters, the orbit and
   the deck of recent songs. It is an enhancement: app.js works without it, and
   people who ask for less motion get the same page, still. */
window.oggMotion = (() => {
  // The system setting is the default; the visitor's own choice wins. Windows
  // turns it on for "best performance", so the page offers the switch in view.
  const system = matchMedia('(prefers-reduced-motion: reduce)');
  let choice = null; try { choice = localStorage.getItem('ogg-movimento'); } catch {}
  let still = choice ? choice === 'nao' : system.matches;
  document.documentElement.classList.toggle('calm', still); document.documentElement.classList.toggle('moving', !still);
  const node = id => document.getElementById(id);
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const smooth = t => t * t * (3 - 2 * t), out = t => 1 - (1 - t) ** 4;
  const spring = 'cubic-bezier(.2,.8,.2,1)';
  // Phones: fingers scroll, they don't hover. Nothing follows the finger there,
  // and continuous effects stay on the compositor instead of in layout.
  const touch = matchMedia('(hover: none), (pointer: coarse)').matches;
  document.documentElement.classList.toggle('touch', touch);
  // Covers follow the swipe in the browser itself where it can (Chrome, Safari 26).
  const native = Boolean(window.CSS?.supports?.('animation-timeline: view()') && CSS.supports('animation-range: cover'));
  const pointer = { x: innerWidth / 2, y: innerHeight * .4, near: 0, over: false, lastX: 0, lastY: 0, press: null };
  let live = false, viewW = document.documentElement.clientWidth, viewH = innerHeight, energy = .4, section = 'agora';

  /* ---- Ink: four colours of the cover flowing in a low resolution canvas ---- */
  const ink = (() => {
    const canvas = node('ink'), linear = value => ((value / 255) ** 2.2);
    const dims = { agora: 0, recentes: .12, playlists: .5, numeros: .62, presenca: .66, fim: .1 };
    let gl, at = {}, high = 1, scale = .5, time = 40, dim = 0, lost = false;
    let base = new Float32Array(12).fill(.012), target = base.slice(), back = new Float32Array(3).fill(.005), backTarget = back.slice();
    let waves = [], drops = [], hot = [0, 0, 0];
    const fragment = `precision highp float;
uniform vec2 R;uniform float T,M,S;uniform vec3 A[4],B[4],C[4],G,H;uniform vec4 P,Q,D[6];
float h(vec2 p){p=fract(p*vec2(.1031,.1030));p+=dot(p,p.yx+33.33);return fract((p.x+p.y)*p.y*37.);}
float n(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*f*(f*(f*6.-15.)+10.);return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y);}
float b(vec2 p){float v=0.,a=.54;for(int i=0;i<3;i++){v+=a*n(p);p=mat2(.8,-.6,.6,.8)*p*2.04+17.;a*=.46;}return v;}
vec3 mixed(vec3 c0,vec3 c1,vec3 c2,vec3 c3,float f,float g,float r){
  vec3 c=mix(c3,c0,smoothstep(.16,.56,f));c=mix(c,c1,smoothstep(.44,.82,g)*.92);c=mix(c,c2,smoothstep(.5,.9,f*g*2.2)*.8);
  return c*(.4+.68*r)+c1*pow(r,7.)*.12;}
void main(){
  float m=min(R.x,R.y);vec2 p=(gl_FragCoord.xy-.5*R)/m,o=p;
  for(int i=0;i<6;i++){vec2 d=o-D[i].xy;float l=length(d)+1e-4,a=D[i].z;p-=d/l*exp(-pow((l-a*.75)*5.5,2.))*D[i].w*exp(-a*1.9)*.2;}
  float dp=distance(o,P.xy),dq=distance(o,Q.xy),k=n(o*3.2+T*.12)*.22;
  float ep=P.z*P.w-k,eq=Q.z*Q.w-k;
  p-=normalize(o-P.xy+1e-4)*exp(-pow((dp-ep)*5.,2.))*.12*P.w*step(.001,P.z);
  vec2 q=p*.92+vec2(0.,S);float t=T*.055;
  float a=b(q+vec2(t,-t*.7)),c=b(q*1.25+a*1.9+vec2(4.2-t,1.3+t*.8)),f=b(q*.9+vec2(a,c)*1.7+vec2(t*.6,t));
  float r=.5+.5*sin(f*17.+c*6.+t*3.);r=r*r*(3.-2.*r);
  vec3 col=mixed(A[0],A[1],A[2],A[3],f,c,r);
  float w=smoothstep(.05,-.05,dp-ep)*step(.001,P.z);col=mix(col,mixed(B[0],B[1],B[2],B[3],f,c,r),w);
  col+=B[1]*exp(-pow((dp-ep)*13.,2.))*1.6*step(.001,P.z)*(1.-smoothstep(.55,1.,P.z));
  w=smoothstep(.05,-.05,dq-eq)*step(.001,Q.z);col=mix(col,mixed(C[0],C[1],C[2],C[3],f,c,r),w);
  col+=C[1]*exp(-pow((dq-eq)*13.,2.))*1.6*step(.001,Q.z)*(1.-smoothstep(.55,1.,Q.z));
  col*=1.+H.z*1.2*exp(-dot(o-H.xy,o-H.xy)*16.);
  col=mix(col,G,M*(.82+.18*r));
  col=pow(max(col,0.),vec3(.4545))+(h(gl_FragCoord.xy+fract(T))-.5)/255.;
  gl_FragColor=vec4(col,1.);}`;
    function setup() {
      gl = canvas?.getContext('webgl', { alpha: false, antialias: false, depth: false, powerPreference: 'low-power' });
      if (!gl) return false;
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, 'attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}'], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type); gl.shaderSource(shader, source); gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) { console.warn('OGG ink', gl.getShaderInfoLog(shader)); return false; }
        gl.attachShader(program, shader);
      }
      gl.linkProgram(program); gl.useProgram(program);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      const v = gl.getAttribLocation(program, 'v'); gl.enableVertexAttribArray(v); gl.vertexAttribPointer(v, 2, gl.FLOAT, false, 0, 0);
      for (const name of ['R', 'T', 'M', 'S', 'A', 'B', 'C', 'G', 'H', 'P', 'Q', 'D']) at[name] = gl.getUniformLocation(program, name);
      return true;
    }
    function resize() {
      if (!gl) return;
      // The canvas is as tall as the screen without the address bar, so the bar
      // coming and going never redraws the background from scratch.
      high = canvas.clientHeight || viewH;
      const width = Math.max(2, Math.round(Math.min(960, viewW * scale))), height = Math.max(2, Math.round(width * high / viewW));
      if (canvas.width !== width || canvas.height !== height) { canvas.width = width; canvas.height = height; gl.viewport(0, 0, width, height); if (live) this.draw(0); }
    }
    const space = (x, y) => { const m = Math.min(viewW, high); return [(x - viewW / 2) / m, (high / 2 - y) / m]; };
    const reach = ([x, y]) => { const m = Math.min(viewW, high); return Math.hypot(Math.abs(x) + viewW / 2 / m, Math.abs(y) + high / 2 / m) + .35; };
    const lerp = (from, to, k) => { for (let i = 0; i < from.length; i++) from[i] += (to[i] - from[i]) * k; };
    const ready = Boolean(canvas) && setup();
    document.documentElement.classList.toggle('no-ink', !ready);
    canvas?.addEventListener('webglcontextlost', event => { event.preventDefault(); lost = true; });
    canvas?.addEventListener('webglcontextrestored', () => { lost = !setup(); canvas.width = 0; api.resize(); });
    const api = {
      ready, resize,
      lower() { scale = Math.max(.22, scale * .66); this.resize(); },
      paint(palette, origin) {
        target = Float32Array.from(palette.ink.flat().map(linear)); backTarget = Float32Array.from(palette.background.map(linear));
        if (still || !origin) { if (still) { waves = []; drops = []; } return; } // only a fade
        if (waves.length === 2) base = waves.shift().colors;
        const from = space(origin.x, origin.y); waves.push({ colors: target.slice(), from, reach: reach(from), p: 0 });
      },
      splash(from) { waves = []; const at = space(from.x, from.y); waves.push({ colors: target.slice(), from: at, reach: reach(at), p: 0 }); drops = [{ at, age: 0, force: 1 }]; },
      rest() { waves = []; drops = []; },
      drop(x, y, force) { drops.push({ at: space(x, y), age: 0, force }); while (drops.length > 6) drops.shift(); },
      light(x, y, power) { hot = [...space(x, y), power]; },
      get fading() { return ready && !lost && base.some((value, i) => Math.abs(value - target[i]) > .0012); },
      draw(dt) {
        if (!ready || lost) return;
        if (!still) time += dt * (.5 + energy * 1.5);
        lerp(waves.length ? waves[waves.length - 1].colors : base, target, 1 - Math.exp(-dt * 4.2)); lerp(back, backTarget, 1 - Math.exp(-dt * 4.2));
        for (const wave of waves) wave.p += dt / 1.55;
        while (waves[0]?.p >= 1) base = waves.shift().colors;
        for (const drop of drops) drop.age += dt;
        drops = drops.filter(drop => drop.age < 2.6);
        dim += ((dims[section] ?? .5) - dim) * (still ? 1 : 1 - Math.exp(-dt * 3));
        const [one, two] = waves, wave = item => item ? [...item.from, smooth(item.p) || .002, item.reach] : [0, 0, 0, 1];
        gl.uniform2f(at.R, canvas.width, canvas.height); gl.uniform1f(at.T, time); gl.uniform1f(at.M, dim); gl.uniform1f(at.S, -Math.max(0, scrollY) / high * .55);
        gl.uniform3fv(at.A, base); gl.uniform3fv(at.B, one?.colors || base); gl.uniform3fv(at.C, two?.colors || base);
        gl.uniform3fv(at.G, back); gl.uniform3fv(at.H, hot); gl.uniform4fv(at.P, wave(one)); gl.uniform4fv(at.Q, wave(two));
        const list = new Float32Array(24); drops.slice(-6).forEach((drop, i) => list.set([...drop.at, drop.age, drop.force], i * 4)); gl.uniform4fv(at.D, list);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
    };
    return api;
  })();

  /* ---- Elastic letters: the line keeps its width, the letters share it ---- */
  const widths = new Map(), steps = [50, 57, 65, 72, 80, 90, 100, 112, 125, 137, 150], kinetic = new Map();
  const seen = 'IntersectionObserver' in window ? new IntersectionObserver(entries => { for (const entry of entries) { const item = kinetic.get(entry.target); if (item) { item.visible = entry.isIntersecting; if (entry.isIntersecting && item.waiting) enter(item); } } }) : null;
  const sized = new ResizeObserver(entries => { for (const entry of entries) { const item = kinetic.get(entry.target); if (item && item.width !== entry.contentRect.width) { item.width = entry.contentRect.width; item.rest = false; wake(); } } });
  function measure(text) {
    const missing = [...new Set(text)].filter(char => !widths.has(char));
    if (!missing.length) return;
    const box = document.createElement('div'); box.className = 'poster-ruler'; box.setAttribute('aria-hidden', 'true');
    const cells = missing.map(char => steps.map(step => { const cell = document.createElement('span'); cell.className = 'ltr'; cell.textContent = char; cell.style.fontStretch = step + '%'; box.append(cell); return cell; }));
    document.body.append(box);
    cells.forEach((row, i) => widths.set(missing[i], row.map(cell => cell.getBoundingClientRect().width / 100)));
    box.remove();
  }
  function widthAt(table, stretch) {
    let i = 0; while (i < steps.length - 2 && stretch >= steps[i + 1]) i++;
    const slope = (table[i + 1] - table[i]) / (steps[i + 1] - steps[i]); return [table[i] + slope * (stretch - steps[i]), slope];
  }
  function letters(host, animate) {
    const rows = [...host.querySelectorAll('.poster-line')]; if (!rows.length) return;
    animate ||= Boolean(kinetic.get(host)?.waiting);
    const texts = rows.map(row => row.textContent); measure(texts.join(''));
    const copy = document.createElement('span'); copy.className = 'sr-only'; copy.textContent = texts.join(' '); host.prepend(copy);
    const lines = rows.map((row, i) => {
      const chars = [...texts[i]], size = parseFloat(row.style.fontSize), spans = chars.map(char => { const span = document.createElement('span'); span.className = 'ltr'; span.textContent = char; return span; });
      row.setAttribute('aria-hidden', 'true'); row.replaceChildren(...spans);
      return { row, size, spans, tables: chars.map(char => widths.get(char)), stretch: parseFloat(row.dataset.stretch) || 100, shown: [], max: 0 };
    });
    for (const line of lines) line.max = line.tables.reduce((sum, table) => sum + table[table.length - 1], 0);
    for (const old of kinetic.keys()) if (!old.isConnected) { kinetic.delete(old); seen?.unobserve(old); sized.unobserve(old); }
    const item = { host, lines, width: host.clientWidth, visible: true, waiting: false, start: 0, check: true, again: false, hold: host.nextElementSibling?.classList.contains('poster-ghost') ? 300 : 0 };
    kinetic.set(host, item); seen?.observe(host); sized.observe(host); host.classList.remove('is-waiting');
    if (animate && !still) {
      const rect = host.getBoundingClientRect();
      if (rect.bottom < 0 || rect.top > viewH) { item.waiting = true; host.classList.add('is-waiting'); } else enter(item);
    }
    settle(item, 0, 0); wake();
  }
  function enter(item) {
    if (still) { item.waiting = false; item.hold = 0; item.start = 0; item.host.classList.remove('is-waiting'); return; }
    const hold = item.hold; item.hold = 0; item.rest = false; item.waiting = false; item.start = performance.now() + hold; item.host.classList.remove('is-waiting');
    item.lines.forEach((line, i) => {
      line.row.classList.add('is-entering');
      line.spans.forEach((span, j) => span.animate([{ transform: 'translateY(118%)' }, { transform: 'none' }], { duration: 760, delay: hold + i * 70 + j * 20, easing: spring, fill: 'backwards' }));
      setTimeout(() => line.row.classList.remove('is-entering'), 900 + hold + i * 70 + line.spans.length * 20);
    });
    item.host.querySelector('.poster-tail')?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: hold + 500, fill: 'backwards' });
  }
  // The previous title leaves upwards while the next one arrives.
  function leave(host) {
    const item = kinetic.get(host); if (still || !item || !item.visible || item.waiting || !host.offsetParent) return;
    const look = getComputedStyle(host), ghost = host.cloneNode(true); ghost.removeAttribute('id'); ghost.setAttribute('aria-hidden', 'true'); ghost.classList.add('poster-ghost');
    Object.assign(ghost.style, { display: look.display, alignContent: look.alignContent, left: host.offsetLeft + 'px', top: host.offsetTop + 'px', width: host.offsetWidth + 'px', height: host.offsetHeight + 'px' });
    host.after(ghost);
    ghost.querySelectorAll('.poster-line').forEach((row, i) => { row.classList.add('is-entering'); [...row.children].forEach((span, j) => span.animate([{ transform: 'none' }, { transform: 'translateY(-118%)' }], { duration: 420, delay: i * 30 + j * 9, easing: 'cubic-bezier(.6,0,.8,.3)', fill: 'forwards' })); });
    setTimeout(() => ghost.remove(), 900);
  }
  // What the browser drew has the last word over what was measured.
  function fits(item) {
    const over = item.lines.filter(line => line.row.getBoundingClientRect().width > item.width + 2); if (!over.length) return true;
    if (!item.again) {
      item.again = true; widths.clear(); measure(item.lines.map(line => line.spans.map(span => span.textContent).join('')).join(''));
      for (const line of item.lines) { line.tables = line.spans.map(span => widths.get(span.textContent)); line.max = line.tables.reduce((sum, table) => sum + table[table.length - 1], 0); }
    } else for (const line of over) { const real = line.row.getBoundingClientRect().width; line.size *= item.width * .985 / real; line.row.style.fontSize = line.size.toFixed(1) + 'px'; }
    return false;
  }
  function settle(item, now, wave) {
    const rect = item.rect, grow = item.start ? clamp((now - item.start) / 1150, 0, 1) : 1;
    if (grow === 1 && item.start) { item.start = 0; item.check = true; }
    const full = item.width * .985 * (.62 + .38 * out(grow));
    item.lines.forEach((line, row) => {
      const goal = Math.min(full / line.size, line.max), near = still || touch ? 0 : pointer.near, reach = line.size * 1.25;
      const y = rect ? rect.top + (row + .5) * line.size * .9 : 0, dy = (pointer.y - y) / (line.size * .95);
      let x = rect ? rect.left : 0; const gains = [];
      line.spans.forEach((span, i) => {
        const wide = widthAt(line.tables[i], line.shown[i] || line.stretch)[0] * line.size, center = x + wide / 2; x += wide;
        const dx = (pointer.x - center) / reach, pull = near > .01 ? near * 1.5 * Math.exp(-dx * dx - dy * dy) : 0;
        gains.push(1 + pull + wave * Math.sin(center / line.size * 1.05 - now * .0021 + row * 1.9));
      });
      let stretch = line.stretch;
      for (let turn = 0; turn < 4; turn++) {
        let sum = 0, slope = 0;
        gains.forEach((gain, i) => { const value = clamp(stretch * gain, 50, 150), [wide, rise] = widthAt(line.tables[i], value); sum += wide; if (value > 50 && value < 150) slope += rise * gain; });
        if (Math.abs(goal - sum) < .006) break;
        if (!slope) { stretch = sum > goal ? 90 : 110; continue; } // every letter at its limit: start over
        stretch = clamp(stretch + (goal - sum) / slope, 15, 320);
      }
      line.stretch = stretch;
      gains.forEach((gain, i) => { const value = Math.round(clamp(stretch * gain, 50, 150)); if (value !== line.shown[i]) { line.shown[i] = value; line.spans[i].style.fontStretch = value + '%'; } });
    });
    if (grow === 1 && item.check && item.width) { item.tries = (item.tries || 0) + 1; item.check = !fits(item) && item.tries < 5; }
  }

  /* ---- Orbit: one lap is one song; the star can be dragged ---- */
  const orbit = (() => {
    const canvas = node('orbit'), handle = node('orbit-handle'), context = canvas?.getContext('2d');
    let size = 0, cover = 0, angle = -.22, squash = .73, wide = 1, shown = 0, trail = [], dragging = null, accent = '#fff', visible = true, star = { x: 0, y: 0 }, reads = 0, room = 0;
    const dust = Array.from({ length: 46 }, (_, i) => ({ a: i * 2.399, r: .9 + (i * .618 % 1) * .36, s: .35 + (i * .414 % 1) * .9, v: .02 + (i * .732 % 1) * .06 }));
    const point = (a, r = 1) => { const x = Math.cos(a) * cover * r * wide, y = Math.sin(a) * cover * r * squash; return [x * Math.cos(angle) - y * Math.sin(angle), x * Math.sin(angle) + y * Math.cos(angle)]; };
    const turn = p => -Math.PI / 2 + p * Math.PI * 2;
    function resize() {
      if (!canvas) return;
      const art = node('cover-image').getBoundingClientRect(); if (cover === art.width && room === viewW) return; // same place, nothing to redraw
      room = viewW; cover = art.width;
      // On a phone the whole lap fits the screen, around the cover and never over it.
      wide = cover ? Math.min(1, (viewW / 2 - 20) / cover) : 1; size = Math.min(Math.round(cover * 2.7), Math.round(cover * wide * 2.9));
      const ratio = Math.min(2, devicePixelRatio || 1); canvas.style.width = canvas.style.height = size + 'px'; canvas.width = canvas.height = Math.round(size * ratio);
      context.setTransform(ratio, 0, 0, ratio, canvas.width / 2, canvas.height / 2);
    }
    function path(x, y, r, spin) {
      context.beginPath();
      for (let i = 0; i < 4; i++) { const a = spin + i * Math.PI / 2, b = a + Math.PI / 4; context[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * r, y + Math.sin(a) * r); context.quadraticCurveTo(x + Math.cos(b) * r * .16, y + Math.sin(b) * r * .16, x + Math.cos(a + Math.PI / 2) * r, y + Math.sin(a + Math.PI / 2) * r); }
      context.fill();
    }
    function ratioAt(event) {
      const rect = canvas.getBoundingClientRect(), x = event.clientX - rect.left - rect.width / 2, y = event.clientY - rect.top - rect.height / 2;
      const px = (x * Math.cos(-angle) - y * Math.sin(-angle)) / wide, py = (x * Math.sin(-angle) + y * Math.cos(-angle)) / squash;
      return ((Math.atan2(py, px) + Math.PI / 2) / (Math.PI * 2) + 1) % 1;
    }
    handle?.addEventListener('pointerdown', event => { event.preventDefault(); handle.focus({ preventScroll: true }); handle.setPointerCapture(event.pointerId); dragging = ratioAt(event); wake(); });
    handle?.addEventListener('pointermove', event => {
      if (dragging == null) return; let next = ratioAt(event);
      if (Math.abs(next - dragging) > .5) next = dragging > .5 ? .999 : 0; // no jump across the start
      dragging = next; previewSeek(next); wake();
    });
    for (const name of ['pointerup', 'pointercancel']) handle?.addEventListener(name, event => { if (dragging == null) return; const to = dragging; dragging = null; if (event.type === 'pointerup') { shown = to; seekTo(to); } updateProgress(); });
    handle?.addEventListener('keydown', event => {
      const move = { ArrowRight: 5, ArrowUp: 5, ArrowLeft: -5, ArrowDown: -5, PageUp: 30, PageDown: -30 }[event.key]; if (!move) return;
      event.preventDefault(); const head = playhead(); if (head.duration) seekTo(clamp((head.position + move * 1000) / head.duration, 0, .999));
    });
    if (canvas && 'IntersectionObserver' in window) new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; }).observe(canvas);
    return {
      resize, get star() { return star; }, get dragging() { return dragging != null; },
      draw(dt, now) {
        if (!canvas || !visible || !cover) return;
        const head = playhead(), goal = dragging ?? (head.duration ? head.position / head.duration : head.full ? 1 : 0);
        const gap = goal - shown; shown = dragging != null || still || Math.abs(gap) < .004 ? goal : shown + gap * (1 - Math.exp(-dt * 4));
        const tight = wide < 1, rest = tight ? -.1 : -.22;
        const tilt = touch ? Math.sin(now * .00035) * .07 : (pointer.x / viewW - .5) * .22, lean = touch ? 0 : (pointer.y / viewH - .5) * .1;
        angle += (rest + tilt - angle) * (1 - Math.exp(-dt * 3)); squash += ((tight ? .77 : .74) + lean - squash) * (1 - Math.exp(-dt * 3));
        if (still) { angle = rest; squash = tight ? .77 : .73; }
        if (++reads % 6 === 1 || still) accent = getComputedStyle(document.documentElement).getPropertyValue('--accent') || '#fff';
        const c = context, at = turn(shown); c.clearRect(-size, -size, size * 2, size * 2);
        const ring = (r, from, to, steps) => { c.beginPath(); for (let i = 0; i <= steps; i++) { const [x, y] = point(from + (to - from) * i / steps, r); i ? c.lineTo(x, y) : c.moveTo(x, y); } };
        c.lineWidth = 1; c.strokeStyle = 'rgba(255,255,255,.26)'; ring(1, 0, Math.PI * 2, 96); c.stroke();
        c.strokeStyle = 'rgba(255,255,255,.1)'; ring(1.14, 0, Math.PI * 2, 96); c.stroke();
        c.fillStyle = accent;
        for (const grain of dust) { if (!still) grain.a += dt * grain.v * (.4 + energy * 2.4); const [x, y] = point(grain.a, grain.r + .05); c.globalAlpha = .16 + .5 * Math.abs(Math.sin(grain.a * 3 + now * .0006)); c.beginPath(); c.arc(x, y, grain.s * 1.5, 0, 7); c.fill(); }
        c.globalAlpha = 1; c.strokeStyle = accent; c.lineWidth = 2.4; c.lineCap = 'round'; ring(1, turn(0), at, Math.max(2, Math.round(shown * 120))); if (shown > .002) c.stroke();
        const [x, y] = point(at); star = { x, y };
        trail.unshift([x, y]); trail.length = Math.min(trail.length, 14);
        if (!still) trail.forEach(([tx, ty], i) => { c.globalAlpha = (1 - i / 14) * .35; path(tx, ty, cover * .05 * (1 - i / 16), now * .0004); });
        c.globalAlpha = 1; c.fillStyle = '#fff'; const pulse = still ? 1 : 1 + Math.sin(now * .0024) * .1 * energy; path(x, y, cover * (dragging != null ? .125 : tight ? .078 : .092) * pulse, still ? 0 : now * .0004);
        if (handle) { const away = !head.mine && document.activeElement !== handle, off = String(!head.mine); if (handle.hidden !== away) handle.hidden = away; if (handle.getAttribute('aria-disabled') !== off) handle.setAttribute('aria-disabled', off); handle.style.transform = `translate(${x}px,${y}px)`; }
      }
    };
  })();

  /* ---- Deck: the cover in front sets the colour of the page ---- */
  const deck = (() => {
    const list = node('recent-list');
    let items = [], cards = [], pitch = 0, big = 0, front = -1, visible = false, dirty = true, drag = null, offset = 0, release = 0, calmDown = 0, kept = '';
    function resize() {
      if (!cards.length) return;
      pitch = cards[0].offsetWidth; big = cards[0].firstElementChild.offsetWidth; offset = cards[0].offsetLeft + pitch / 2 - list.clientWidth / 2; dirty = true;
    }
    const left = index => index * pitch + offset;
    function go(index, behavior = 'smooth') { list.scrollTo({ left: left(clamp(index, 0, cards.length - 1)), behavior: still ? 'auto' : behavior }); }
    function draw() {
      if (!visible || !dirty || !pitch) return;
      dirty = false; const spot = (list.scrollLeft - offset) / pitch, gap = pitch * .5 + big * .5 + pitch * .1;
      const free = native && !still, reach = Math.max(5, Math.ceil(list.clientWidth / pitch / 2) + 1); // a wide screen shows more covers
      cards.forEach((card, i) => {
        const o = i - spot, d = Math.abs(o), close = d <= reach, layer = String(Math.max(1, 20 - Math.round(d)));
        if (card.isNear !== close) { card.isNear = close; card.classList.toggle('is-near', close); }
        if (!close) return;
        if (card.style.zIndex !== layer) card.style.zIndex = layer;
        if (free) { if (card.placed) { card.placed = false; card.firstElementChild.style.transform = ''; card.style.removeProperty('--near'); } return; }
        card.placed = true;
        const near = smooth(clamp(1 - d, 0, 1)), place = d <= 1 ? d * gap : gap + (d - 1) * pitch;
        const face = card.firstElementChild; face.style.transform = `translateX(${(Math.sign(o) * place - o * pitch).toFixed(1)}px) scale(${(pitch * .88 / big + (1 - pitch * .88 / big) * near).toFixed(4)})`;
        card.style.setProperty('--near', near.toFixed(3));
      });
      const index = clamp(Math.round(spot), 0, cards.length - 1);
      if (index !== front) { const first = front < 0; front = index; kept = items[front] ? items[front].uri + items[front].playedAt : ''; cards.forEach((card, i) => { card.classList.toggle('is-front', i === index); card.firstElementChild.tabIndex = i === index ? 0 : -1; }); 
        // A fling passes many covers: name and colour wait for the one it settles on.
        const name = () => { if (items[front]) { showDeckSong(items[front]); look(); } };
        clearTimeout(calmDown); if (first) name(); else calmDown = setTimeout(name, 110);
      }
    }
    list?.addEventListener('scroll', () => { dirty = true; wake(); }, { passive: true });
    if (list && 'IntersectionObserver' in window) new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; dirty = true; wake(); }, { rootMargin: '200px' }).observe(list);
    list?.addEventListener('pointerdown', event => { if (event.pointerType !== 'mouse' || event.button) return; clearTimeout(release); drag = { x: event.clientX, from: list.scrollLeft, speed: 0, last: event.clientX, at: performance.now(), moved: false }; });
    addEventListener('pointermove', event => {
      if (!drag) return; const dx = event.clientX - drag.x;
      if (!drag.moved && Math.abs(dx) > 6) { drag.moved = true; list.classList.add('is-dragging'); }
      if (!drag.moved) return;
      const now = performance.now(); drag.speed = drag.speed * .7 + (event.clientX - drag.last) / Math.max(1, now - drag.at) * .3; drag.last = event.clientX; drag.at = now; list.scrollLeft = drag.from - dx;
    }, { passive: true });
    addEventListener('pointerup', () => {
      if (!drag) return; const { moved } = drag, speed = performance.now() - drag.at > 80 ? 0 : drag.speed; drag = null; if (!moved) return;
      const to = Math.round((list.scrollLeft - offset - speed * 220) / pitch); go(to);
      addEventListener('click', event => { if (list.contains(event.target)) { event.preventDefault(); event.stopPropagation(); } }, { capture: true, once: true });
      release = setTimeout(() => list.classList.remove('is-dragging'), 520);
    });
    list?.addEventListener('dragstart', event => event.preventDefault());
    list?.addEventListener('keydown', event => { const move = { ArrowRight: 1, ArrowLeft: -1, Home: -999, End: 999 }[event.key]; if (!move) return; event.preventDefault(); go(front + move); if (event.target !== list) cards[clamp(front + move, 0, cards.length - 1)].firstElementChild.focus({ preventScroll: true }); });
    list?.addEventListener('focusin', event => { const index = cards.indexOf(event.target.closest?.('.played')); if (index >= 0 && index !== front && event.target.matches(':focus-visible')) go(index); });
    return {
      resize, draw, go, step(move) { go(front + move); }, get cover() { return items[front]?.albumImageUrl; },
      set(next) { items = next; cards = [...list.children]; const index = Math.max(0, items.findIndex(item => item.uri + item.playedAt === kept)); front = -1; resize(); go(index, 'auto'); wake(); }
    };
  })();

  /* ---- The page takes the colour of the cover being looked at ---- */
  let looked = null; // covers under a mouse; on touch, only the one centred in the deck
  function look(url) { if (url !== undefined) { if (touch) return; looked = url; } focusCover(section === 'recentes' ? deck.cover : looked, section === 'recentes'); }
  function enterSection(id) { if (id === section) return; section = id; looked = null; look(); movePill(); wake(); }
  function paint(palette, change) {
    let origin = null;
    if (change && !still) {
      const press = pointer.press && performance.now() - pointer.press.at < 4000 ? pointer.press : null, art = node('cover-image')?.getBoundingClientRect();
      origin = press || (art && art.bottom > 0 && art.top < viewH ? { x: art.left + art.width / 2, y: art.top + art.height / 2 } : { x: viewW / 2, y: viewH });
    }
    ink.paint(palette, origin); wake();
  }

  /* ---- Small choreography ---- */
  function movePill() {
    const pill = document.querySelector('.nav-pill'), active = document.querySelector('.nav-link.active'); if (!pill) return;
    pill.style.opacity = active ? 1 : 0; if (active) { pill.style.width = active.offsetWidth + 'px'; pill.style.transform = `translateX(${active.offsetLeft}px)`; }
  }
  // The star of the logo carries the chosen song to the player.
  function launch() {
    const from = pointer.press; if (still || !from || performance.now() - from.at > 1500 || !document.body.animate) return;
    const art = node('orbit')?.getBoundingClientRect(), stage = document.body.classList.contains('on-stage') && art;
    const to = stage ? { x: art.left + art.width / 2 + orbit.star.x, y: art.top + art.height / 2 + orbit.star.y } : { x: viewW - Math.min(120, viewW * .3), y: viewH - 110 };
    const star = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), shape = document.createElementNS('http://www.w3.org/2000/svg', 'use'); shape.setAttribute('href', '#i-star'); star.setAttribute('class', 'comet'); star.setAttribute('aria-hidden', 'true'); star.append(shape);
    const bend = { x: (from.x + to.x) / 2 + (to.y - from.y) * .22, y: Math.min(from.y, to.y) - 90 }, frames = [];
    for (let i = 0; i <= 18; i++) { const t = i / 18, u = 1 - t, x = u * u * from.x + 2 * u * t * bend.x + t * t * to.x, y = u * u * from.y + 2 * u * t * bend.y + t * t * to.y; frames.push({ transform: `translate(${x}px,${y}px) rotate(${t * 270}deg) scale(${(.5 + Math.sin(t * Math.PI) * 1.1).toFixed(2)})`, opacity: i === 18 ? 0 : 1 }); }
    // Artwork and the video stay uncovered: if the path would cross them, only the ink answers.
    const keep = [...document.querySelectorAll('#inline-video-slot, .cover-image, .played-cover, .record-cover, .rank-link img, .song-play img, #owner-playlist-cover, .sheet-head > img, .mini-video-frame')].map(item => item.getBoundingClientRect()).filter(box => box.width && box.bottom > 0 && box.top < viewH);
    const points = frames.map((_, i) => { const t = i / 18, u = 1 - t; return [u * u * from.x + 2 * u * t * bend.x + t * t * to.x, u * u * from.y + 2 * u * t * bend.y + t * t * to.y]; });
    if (points.some(([x, y]) => keep.some(box => x > box.left - 26 && x < box.right + 26 && y > box.top - 26 && y < box.bottom + 26))) { ink.drop(to.x, to.y, .8); wake(); return; }
    document.body.append(star); star.animate(frames, { duration: 820, easing: 'cubic-bezier(.45,.05,.35,1)' }).finished.then(() => { star.remove(); ink.drop(to.x, to.y, .8); }, () => star.remove());
  }
  function flip(root, selector, render) {
    if (still || !root.animate) return render();
    const before = new Map([...root.querySelectorAll(selector)].map(row => [row.dataset.key, row.getBoundingClientRect()])); render();
    root.querySelectorAll(selector).forEach((row, i) => {
      const was = before.get(row.dataset.key), now = row.getBoundingClientRect();
      if (was) row.animate([{ transform: `translate(${was.left - now.left}px,${was.top - now.top}px)` }, { transform: 'none' }], { duration: 720, easing: spring });
      else row.animate([{ opacity: 0, transform: 'translateX(-36px)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: 90 + i % 5 * 55, easing: spring, fill: 'backwards' });
    });
  }
  function close(target, frames, done) {
    if (still || !target.animate) return done();
    target.animate(frames, { duration: 260, easing: 'cubic-bezier(.5,0,.8,.4)', fill: 'forwards' }).finished.then(animation => { done(); animation.cancel(); }, done);
  }
  function burst(target) {
    if (still || !target.animate) return; const rect = target.getBoundingClientRect();
    for (let i = 0; i < 7; i++) {
      const star = document.createElementNS('http://www.w3.org/2000/svg', 'svg'), shape = document.createElementNS('http://www.w3.org/2000/svg', 'use'); shape.setAttribute('href', '#i-star'); star.setAttribute('class', 'comet small'); star.append(shape); document.body.append(star);
      const a = i / 7 * Math.PI * 2, x = rect.left + 16, y = rect.top + rect.height / 2, far = 34 + i % 3 * 12;
      star.animate([{ transform: `translate(${x}px,${y}px) scale(.3)`, opacity: 1 }, { transform: `translate(${x + Math.cos(a) * far}px,${y + Math.sin(a) * far}px) rotate(160deg) scale(.9)`, opacity: 1, offset: .6 }, { transform: `translate(${x + Math.cos(a) * far * 1.15}px,${y + Math.sin(a) * far * 1.15}px) rotate(220deg) scale(0)`, opacity: 0 }], { duration: 640, easing: 'ease-out' }).finished.finally(() => star.remove());
    }
  }

  /* ---- One loop for everything; it rests when the tab is hidden ---- */
  let before = 0, queued = false, pace = 1 / 60, quality = 0, spent = 0, tick = 0, lastInput = 0;
  function frame(now) {
    queued = false;
    // How fast the screen really delivers frames tells whether the device keeps up.
    const gap = tick ? (now - tick) / 1000 : 1 / 60; tick = now;
    if (gap < .5) { pace += (Math.min(gap, .2) - pace) * .03; spent += gap; }
    if (spent > 2.5) { spent = 0; if (pace > 1 / 38 && quality < 3) { quality++; pace = 1 / 60; ink.lower(); } }
    const idle = !document.body.classList.contains('is-audible') && performance.now() - lastInput > 20000 && !ink.fading && !orbit.dragging;
    if (!still && (now - before) / 1000 < (idle ? 1 / 32 : 1 / 64)) { wake(); return; }
    const dt = clamp((now - before) / 1000, .001, .05); before = now;
    const art = node('cover-image'), stage = art?.getBoundingClientRect(), onStage = stage && stage.bottom > 0;
    if (!touch) for (const item of kinetic.values()) if (item.visible) item.rect = item.host.getBoundingClientRect();
    const playing = document.body.classList.contains('is-audible') || document.body.classList.contains('is-live');
    energy += ((playing ? 1 : .4) - energy) * (1 - Math.exp(-dt * 2)); pointer.near += ((pointer.over ? 1 : 0) - pointer.near) * (1 - Math.exp(-dt * 7));
    ink.light(stage ? stage.left + stage.width / 2 : 0, stage ? stage.top + stage.height / 2 : 0, onStage ? clamp(stage.bottom / viewH * 1.6, 0, 1) : 0);
    ink.draw(dt); orbit.draw(dt, now); deck.draw();
    // On phones the letters stretch when they arrive and then rest; the sway is CSS.
    const wave = still || touch || quality > 1 ? 0 : .07 + .15 * energy;
    for (const item of kinetic.values()) if (item.visible && !item.waiting && !item.rest) { settle(item, now, item.lines[0].size > 60 ? wave : wave * .6); item.rest = touch && !item.start && !item.check; }
    // Weaker devices get a lighter version instead of a stuttering one.
    if (!document.hidden && (!still || ink.fading)) wake();
  }
  // Nothing is drawn before the page and app.js are ready.
  function wake() { if (live && !queued) { queued = true; requestAnimationFrame(frame); } }
  function resize() { viewW = document.documentElement.clientWidth; viewH = innerHeight; ink.resize(); orbit.resize(); deck.resize(); movePill(); wake(); }
  addEventListener('resize', resize, { passive: true }); addEventListener('scroll', wake, { passive: true });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) { before = performance.now(); tick = 0; wake(); } });
  addEventListener('pointermove', event => {
    if (event.pointerType === 'touch') return; // a swipe is a scroll, not a brush
    pointer.x = event.clientX; pointer.y = event.clientY; pointer.over = true;
    const moved = Math.hypot(pointer.x - pointer.lastX, pointer.y - pointer.lastY);
    if (moved > 46) { pointer.lastX = pointer.x; pointer.lastY = pointer.y; if (!still) ink.drop(pointer.x, pointer.y, clamp(moved / 260, .16, .5)); }
  }, { passive: true });
  for (const name of ['pointerup', 'pointercancel']) addEventListener(name, event => { if (event.pointerType !== 'mouse') pointer.over = false; }, { passive: true });
  document.documentElement.addEventListener('pointerleave', () => { pointer.over = false; });
  addEventListener('pointerdown', event => { pointer.press = { x: event.clientX, y: event.clientY, at: performance.now() }; if (event.pointerType === 'touch') return; pointer.x = event.clientX; pointer.y = event.clientY; pointer.over = true; if (!still) ink.drop(event.clientX, event.clientY, .9); }, { passive: true, capture: true });
  // On touch only a real tap makes a ripple; a scroll ends in pointercancel. (On
  // iPhones the click claims to come from a mouse, so the finger is read here.)
  addEventListener('pointerup', event => { const press = pointer.press; if (event.pointerType === 'touch' && !still && press && performance.now() - press.at < 600 && Math.hypot(event.clientX - press.x, event.clientY - press.y) < 12) { ink.drop(event.clientX, event.clientY, .8); wake(); } }, { passive: true, capture: true });
  for (const name of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart']) addEventListener(name, () => { lastInput = performance.now(); }, { passive: true, capture: true });
  document.addEventListener('DOMContentLoaded', () => { live = true; resize(); if ('ResizeObserver' in window) new ResizeObserver(resize).observe(node('cover-image')); });
  document.fonts?.ready.then(movePill);
  function showChoice() {
    const button = node('motion-toggle'); if (!button) return;
    const label = still ? 'Ligar movimento' : 'Pausar movimento'; button.setAttribute('aria-label', label); button.title = label; button.querySelector('span').textContent = label;
    button.classList.toggle('is-asking', still && !choice); node('motion-icon').setAttribute('href', still ? '#i-waves' : '#i-waves-off');
  }
  function setMotion(on) {
    still = !on; choice = on ? 'sim' : 'nao'; try { localStorage.setItem('ogg-movimento', choice); } catch {}
    document.documentElement.classList.toggle('calm', still); document.documentElement.classList.toggle('moving', on); showChoice();
    for (const item of kinetic.values()) { item.start = 0; if (on && item.visible) enter(item); else { item.waiting = false; item.host.classList.remove('is-waiting'); } }
    if (!on) ink.rest();
    deck.resize(); // the covers change hands between the browser and the script
    if (on) { const press = pointer.press || { x: viewW / 2, y: viewH / 2 }; before = performance.now(); ink.splash(press); }
    wake();
  }
  document.addEventListener('DOMContentLoaded', () => { showChoice(); node('motion-toggle')?.addEventListener('click', () => setMotion(still)); });
  system.addEventListener?.('change', () => { if (!choice) { still = system.matches; if (still) { ink.rest(); for (const item of kinetic.values()) enter(item); } document.documentElement.classList.toggle('calm', still); document.documentElement.classList.toggle('moving', !still); deck.resize(); showChoice(); wake(); } });
  return { get still() { return still; }, forget: () => widths.clear(), letters, leave, paint, look, launch, flip, close, burst, deck, section: enterSection, resize, tick: wake, dragging: () => orbit.dragging, swap: change => !still && document.startViewTransition ? document.startViewTransition(change) : change() };
})();
