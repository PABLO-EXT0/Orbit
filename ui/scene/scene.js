/* Orbit's Home scene with living worlds, drawn in WebGL. orbit.js owns it and falls back to the still
   pictures when it cannot run. One canvas draws everything that moves; names, states and buttons stay
   ordinary HTML on top. Lengths are CSS pixels, measured from the middle of the scene, y up.
   A refresh is Orbit's real check: the wind-up waits while GitHub is asked, then delivers what it answered. */
import * as T from '../vendor/three.module.min.js';
// Every 2D canvas asks for willReadFrequently (drawn on the CPU): on WebKitGTK with NVIDIA, resizing the
// antialiased 3D canvas after a GPU-drawn 2D canvas crashes the whole page (SIGFPE in the driver).
import { createWorlds } from './worlds.js';
import { windup } from './windup.js';

const TAU = Math.PI * 2;
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => k * k * (3 - 2 * k), out3 = k => 1 - (1 - k) ** 3, in2 = k => k * k;
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const bez = (a, b, c, k, to = V()) => to.set(0, 0, 0).addScaledVector(a, (1 - k) ** 2).addScaledVector(b, 2 * k * (1 - k)).addScaledVector(c, k * k);

const slot = (i, n) => n % 2 ? i * 2 % n : i; // neighbours in the list sit apart on the ring
const FOV = 14, HALF = Math.tan(FOV / 2 * Math.PI / 180);

function createHome(root, hooks) {
  let s = null, L = null, mode = null, epoch = 0, act = null, raf = 0, dead = false;
  const st = { turn: 0, tv: 0, hold: false, drive: null, squeeze: 1, squeezeTo: 1, labels: 1, busy: false, clock: 0, hover: null, rested: 0 };
  const W = new Map(); // app id -> what we know about its world

  /* ---------- the stage */
  const canvas = document.createElement('canvas'); canvas.className = 'gl';
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
  let ratio = Math.min(devicePixelRatio || 1, 2);
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(FOV, 1, 10, 20000);
  const key = new T.DirectionalLight(0xffffff, 3.1), rim = new T.DirectionalLight(0xc9ccff, 1.4);
  key.position.set(-6, 7, 6); rim.position.set(7, -3, -5);
  scene.add(new T.HemisphereLight(0xffffff, 0x3a3d4c, 1.3), key, rim);
  const { worlds, glow, plain, ball: pieceBall } = createWorlds(T, Math.min(innerWidth, innerHeight) < 600 ? 6000 : 9000);

  /* ---------- your device, in the middle */
  const sun = { g: new T.Group(), off: V(), vel: V(), sq: 0, sv: 0, r: 50, at: V() };
  {
    // a plain ball of pieces behind the face
    const ball = pieceBall('#f3efe9', 1400);
    const cv = document.createElement('canvas'); cv.width = cv.height = 320; sun.cv = cv; sun.tex = new T.CanvasTexture(cv); sun.tex.colorSpace = T.SRGBColorSpace;
    const face = new T.Mesh(new T.PlaneGeometry(1.75, 1.75), new T.MeshBasicMaterial({ map: sun.tex, transparent: true, depthWrite: false })); face.position.z = 1.02;
    const g = glow('#f3efe9', 5, .22); sun.g.add(g, ball, face); scene.add(sun.g);
  }
  function drawDevice(device) {
    const c = sun.cv.getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, 320, 320); c.strokeStyle = c.fillStyle = '#14161c'; c.lineCap = c.lineJoin = 'round';
    c.save(); c.translate(160 - 60, 50); c.scale(5, 5); c.lineWidth = 1.8; c.stroke(new Path2D(device === 'pc' ? 'M5 5h14v10H5zM2.500 19h19' : 'M8 3h8v18H8zM11 18h2')); c.restore();
    c.font = '700 44px "Instrument Sans",system-ui,sans-serif'; c.textAlign = 'center'; c.fillText(device === 'pc' ? 'This PC' : 'This phone', 160, 220); sun.tex.needsUpdate = true;
  }

  /* ---------- GitHub: a depot moon where the new versions wait */
  const moon = { g: new T.Group(), at: V(), r: 26, sq: 0, sv: 0, shake: 0 };
  {
    const geo = new T.IcosahedronGeometry(1, 3), p = geo.attributes.position, v = V();
    for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i); const n = Math.sin(v.x * 5 + 1) * Math.sin(v.y * 6) * Math.sin(v.z * 5 + 2); v.multiplyScalar(1 + Math.min(0, n) * .16); p.setXYZ(i, v.x, v.y, v.z); }
    geo.computeVertexNormals(); moon.ball = new T.Mesh(geo, plain('#6d7f92', { flatShading: true, roughness: .8 }));
    const lamps = new T.InstancedMesh(new T.BoxGeometry(.13, .13, .1), new T.MeshBasicMaterial({ color: '#ffcf6a' }), 26), m = new T.Matrix4(), q = new T.Quaternion();
    for (let i = 0; i < 26; i++) { const y = 1 - (i + .5) / 13, r = Math.sqrt(1 - y * y), a = i * 2.4; v.set(Math.cos(a) * r, y, Math.sin(a) * r); q.setFromUnitVectors(V(0, 0, 1), v); lamps.setMatrixAt(i, m.compose(v.clone().multiplyScalar(.97), q, V(1, 1, 1))); }
    moon.ball.add(lamps); moon.g.add(glow('#b9d4ff', 5, .45), moon.ball); scene.add(moon.g);
  }

  /* ---------- one parcel per app. At rest they circle the depot */
  const crates = new Map();
  function crate(id, color) {
    const g = new T.Group(), band = plain('#fff4dc');
    g.add(new T.Mesh(new T.BoxGeometry(1, 1, 1), plain(color, { emissive: color, emissiveIntensity: .25 })), new T.Mesh(new T.BoxGeometry(1.05, 1.05, .22), band), new T.Mesh(new T.BoxGeometry(.22, 1.05, 1.05), band));
    scene.add(g); const c = { g, id, free: false, k: 1, pos: V(), i: crates.size }; crates.set(id, c); return c;
  }

  /* ---------- sparks: one pool of little cubes for bursts, smoke and flames */
  const N = 340, pool = Array.from({ length: N }, () => ({ p: V(), v: V(), t: 1, max: 1, size: 0, g: 0, grow: 0 })), cubes = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial({ color: '#fff' }), N);
  cubes.frustumCulled = false; scene.add(cubes); let at = 0; const mm = new T.Matrix4(), qq = new T.Quaternion(), ee = new T.Euler(), vv = V(), cc = new T.Color();
  for (let i = 0; i < N; i++) cubes.setColorAt(i, cc.set('#fff'));
  function spark(p, v, color, size, life, g = 0, grow = 0) { const i = at++ % N, q = pool[i]; q.p.copy(p); q.v.copy(v); q.t = 0; q.max = life; q.size = size; q.g = g; q.grow = grow; cubes.setColorAt(i, cc.set(color)); cubes.instanceColor.needsUpdate = true; }
  const any = r => V(Math.random() - .5, Math.random() - .5, Math.random() - .5).normalize().multiplyScalar(r);
  function burst(p, colors, n, speed, size = 6) { for (let i = 0; i < n; i++) spark(p, any(speed * (.4 + Math.random() * .8)), colors[i % colors.length], size * (.6 + Math.random() * .8), .5 + Math.random() * .6, -180); }
  const puff = (p, n = 5, c = '#dfeeea') => { for (let i = 0; i < n; i++) spark(p, any(34).add(V(0, 8, 0)), c, 7, .6 + Math.random() * .5, 12, 1); };

  /* ---------- where everything goes. Drawn at 390x800 and 1180x730, fitted to any window */
  function measure() {
    const w = s.el.clientWidth, h = s.el.clientHeight, pc = s.layout === 'pc'; if (!w || !h) return;
    const [top, bottom] = room();
    // The ring is a circle seen at a slant. On a tall phone it leans, so it uses the height without looking stretched.
    const narrow = pc && w < 1000, box = pc ? { l: narrow ? 220 : 285, r: w - 24, t: 34, b: h - 26 } : { l: 0, r: w, t: top, b: bottom }, a0 = pc ? 330 : 238, b0 = pc ? 200 : 138, R0 = pc ? 78 : 53, grow = 1.07;
    const bw = box.r - box.l, bh = box.b - box.t, label = 46; let phi, ey, u = 0;
    for (const deg of pc ? [9] : [-63, -54, -45, -36, -27]) { // the slant that lets the worlds be biggest: steep on tall phones, flatter on short ones
      const p = deg * Math.PI / 180, x = Math.hypot(a0 * Math.cos(p), b0 * Math.sin(p)) * grow, y = Math.hypot(a0 * Math.sin(p), b0 * Math.cos(p)) * grow, fit = clamp(Math.min(bw / (2 * x + 2 * R0 * .98), (bh - label) / (2 * y + 2 * R0 * .9)), .4, 1.7);
      if (fit > u * 1.02) { u = fit; phi = p; ey = y; }
    }
    const left = bh - label - u * (2 * ey + 2 * R0 * .9), c = Math.cos(phi), n = Math.sin(phi);
    L = { w, h, pc, a: a0 * u, b: b0 * u, R: R0 * u, c, n, cx: (box.l + box.r) / 2 - w / 2, cy: h / 2 - (box.t + left / 2 + u * (ey + R0 * .9)), D: h / 2 / HALF,
      spin: pc ? .05 : .06, focus: pc ? V(w * .288 - w / 2, h * .034, 60) : V(0, h / 2 - Math.min(172, h * .215), 60), focusR: pc ? Math.min(w * .19, h * .33) : Math.min(w * .32, 122, h * .15), floor: h - s.nav.offsetHeight, room: room().join() };
    measureRing(); sun.r = L.R * (pc ? .72 : .82); sun.at.set(L.cx, L.cy, 0);
    moon.r = pc ? clamp(30 * u, 22, 38) : 25; moon.at.set(w / 2 - (pc ? 92 : 68), h / 2 - (pc ? 80 : 70), 0);
    cam.aspect = w / h; cam.position.z = L.D; cam.near = L.D - 1500; cam.far = L.D + 1500; cam.updateProjectionMatrix(); gl.setPixelRatio(ratio); gl.setSize(w, h, false);
    const svg = root.querySelector('.rings'); svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    svg.querySelectorAll('ellipse').forEach((e, i) => { const f = i ? 1.07 : .93; e.setAttribute('rx', L.a * f); e.setAttribute('ry', L.b * f); e.setAttribute('transform', `translate(${w / 2 + L.cx} ${h / 2 - L.cy}) rotate(${-phi * 180 / Math.PI})`); });
    const hub = root.querySelector('.moon'); hub.style.transform = `translate(${w / 2 + moon.at.x}px,${h / 2 - moon.at.y}px)`; hub.style.setProperty('--m', moon.r + 'px');
    mode?.fit?.();
  }
  // What the phone ring may use: below the headline and the refresh moon, above the tabs. All grow with the text.
  const room = () => s.layout === 'pc' ? [0, 0] : [Math.max(136, s.hud.offsetTop + s.hud.offsetHeight + 8), s.el.clientHeight - s.nav.offsetHeight - 4];
  // A place on the ring. sin(angle) > 0 is the near side
  // Equal steps along the ring, so worlds don't bunch up at its narrow ends
  let even = [];
  function measureRing() { const n = 180, at = [0]; for (let i = 1; i <= n; i++) { const p = (i - 1) / n * TAU, q = i / n * TAU; at.push(at[i - 1] + Math.hypot((Math.cos(q) - Math.cos(p)) * L.a, (Math.sin(q) - Math.sin(p)) * L.b)); } even = []; for (let i = 0, j = 0; i <= n; i++) { const want = i / n * at[n]; while (j < n - 1 && at[j + 1] < want) j++; even.push((j + (want - at[j]) / (at[j + 1] - at[j])) / n * TAU); } }
  const spread = an => { const k = ((an / TAU) % 1 + 1) % 1 * 180, i = Math.floor(k); return lerp(even[i], even[i + 1] ?? TAU, k - i); };
  const onRing = (an, f, to = V()) => { const x = Math.cos(an) * L.a * f, y = -Math.sin(an) * L.b * f; return to.set(L.cx + x * L.c - y * L.n, L.cy + x * L.n + y * L.c, Math.sin(an) * L.b * .9 * f); };
  const ringAngle = p => { const x = p.x - L.cx, y = p.y - L.cy; return Math.atan2(-(-x * L.n + y * L.c) / L.b, (x * L.c + y * L.n) / L.a); };

  /* ---------- small clockwork: runs that can be dropped half way when the version or device changes */
  const jobs = new Set();
  function run() {
    const mine = epoch, never = new Promise(() => { });
    return { get dead() { return mine !== epoch; }, tween: (sec, f) => mine !== epoch ? never : new Promise(done => jobs.add({ mine, t: 0, sec, f, done })) };
  }

  /* ---------- worlds */
  // Each name and state line as drawn, so its place on the screen is known without asking every frame.
  // Told again after new words, a new text size or a late font.
  const sizes = new ResizeObserver(list => {
    for (const { target } of list) {
      const w = W.get(target.closest('.w')?.dataset.id); if (!w) continue;
      w.box = [...target.parentNode.children].map(e => ({ w: e.offsetWidth, top: e.offsetTop, h: e.offsetHeight }));
      if (L && !L.pc && w.x != null) w.el.style.setProperty('--x', (w.dx = inside(w, w.dx ?? 0)).toFixed(1) + 'px'); // before this is painted
    }
  });
  function kick(id, power = 1) { const w = W.get(id); if (!w || w.tt < 1) return; w.tt = 0; w.power = power; w.o.poke(); }
  function shove(id, x, y, sq = -.22) { const w = W.get(id); w.vel.x += x; w.vel.y += y; w.sv += sq * 14; }
  function arrive(id, fresh, dir = V(0, -1, 0)) { // a parcel lands on its world
    const w = W.get(id), c = cleanColor(w.app.color); shove(id, dir.x * (fresh ? 320 : 150), dir.y * (fresh ? 320 : 150), fresh ? -.42 : -.2);
    if (fresh) { w.tt = 9; kick(id); w.o.look.flash.value = .55; burst(w.pos, ['#f3efe9', '#fff4dc', c], 34, 260, L.R * .13); } else burst(w.pos, ['#dff5ef', c], 8, 130, L.R * .09);
    w.el.classList.remove('seen', 'fresh'); void w.el.offsetWidth; w.el.classList.add(fresh ? 'fresh' : 'seen');
  }
  function ball(color) {
    const look = { sat: { value: 1 }, bri: { value: 1 }, flash: { value: 0 } }, m = plain(color), base = m.color.clone(), mesh = new T.Mesh(new T.SphereGeometry(2.3, 32, 24), m), g = new T.Group(); g.add(mesh);
    return { g, r: 2.3, look, shapes: 0, next() { }, morph() { }, poke() { }, spin() { m.color.copy(base).multiplyScalar(look.bri.value + look.flash.value); } };
  }
  function mountWorld(app) {
    const el = h('button', { class: 'w', 'data-do': 'app', 'data-id': app.id }, h('i', { class: 'hit' }),
      h('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' }, h('circle', { cx: 18, cy: 18, r: 17 }), h('circle', { class: 'go', 'data-p': app.id, cx: 18, cy: 18, r: 17, pathLength: 100 })),
      h('span', { class: 'tag' }, h('b', null, app.name), h('span')));
    root.append(el); const o = Object.hasOwn(worlds, app.id) ? worlds[app.id] : ball(cleanColor(app.color)), g = new T.Group(); g.add(o.g); scene.add(g);
    // under the pointer a planet turns into what its app does (in step): no jolt, its pieces fly there and back
    el.onpointerenter = e => { if (e.pointerType === 'mouse') st.hover = app.id; }; el.onpointerleave = () => { if (st.hover === app.id) st.hover = null; };
    const w = { app, el, o, g, pos: V(), off: V(), vel: V(), sq: 0, sv: 0, t: Math.random() * 20, tt: 9, power: 1, out: null, foc: 0, show: 1, spin: 0, was: app.status, roll: 0, morph: 0, shown: 0, peek: 0 };
    for (const part of el.querySelector('.tag').children) sizes.observe(part, { box: 'border-box' });
    W.set(app.id, w); crates.get(app.id) ?? crate(app.id, cleanColor(app.color)); return w;
  }
  /* ---------- called by the screen whenever something changed */
  function sync(screen) {
    if (!s) mount(screen);
    const { apps, device } = s.snap, view = s.el.dataset.view, checking = s.isChecking();
    if (st.device !== device) { st.device = device; drawDevice(device); document.fonts?.ready.then(() => drawDevice(st.device)); }
    for (const app of apps) if (!W.has(app.id)) mountWorld(app);
    for (const [id, w] of W) if (!apps.some(a => a.id === id)) { w.el.remove(); scene.remove(w.g); W.delete(id); crates.get(id).g.removeFromParent(); crates.delete(id); }
    // leaving Home drops the animation; the check itself goes on
    if (view !== 'home') { if (act) reset(); }
    else if (checking && !act && L) start();
    if (act && !act.got && !checking) act.got = outcome();
    for (const app of apps) {
      const w = W.get(app.id); w.app = app;
      const waiting = act && !act.done.has(app.id) && app.status !== 'none' && app.status !== 'busy';
      const text = waiting ? 'Checking' : w.note ?? line(app, device, s.progress[app.id]), tag = w.el.querySelector('.tag > span');
      const keep = [...w.el.classList].filter(c => c === 'seen' || c === 'fresh');
      w.el.className = `w ${app.status} ${s.app === app.id ? 'me' : ''} ${waiting ? 'wait' : ''} ${keep.join(' ')}`;
      w.el.querySelector('.tag > b').textContent = app.name; tag.textContent = text;
      if (app.status === 'busy') tag.dataset.pt = app.id; else delete tag.dataset.pt;
      w.el.setAttribute('aria-label', `${app.name}, ${text}`); w.el.inert = view !== 'home' && s.app !== app.id;
      if (w.was === 'busy' && app.status === 'ok') { w.el.classList.remove('fresh'); arrive(app.id, true); }
      w.was = app.status;
    }
    root.querySelectorAll('.moon,.core').forEach(b => { b.inert = view !== 'home'; });
    s.el.classList.toggle('asking', !!act || checking);
    if (!L) { measure(); if (checking && view === 'home') sync(screen); }
    else if (!st.busy && room().join() !== L.room) measure();
  }
  function mount(screen) {
    s = screen;
    root.replaceChildren(h('svg', { class: 'rings' }, h('ellipse'), h('ellipse', { class: 'far' })), canvas,
      h('button', { class: 'moon', 'data-do': 'check' }, h('i'), h('span', null, stroke('M20 11a8 8 0 1 0-2.300 6.200M20 5v6h-6', 17, 2.4), h('b', null, 'Refresh'))),
      h('button', { class: 'core', 'data-do': 'check', tabindex: -1, 'aria-hidden': 'true' }));
    watch = new ResizeObserver(() => { if (s.el.classList.contains('live')) measure(); }); watch.observe(s.el);
    root.addEventListener('pointerdown', down);
    root.addEventListener('contextmenu', e => e.preventDefault()); // a held finger plays the planet, no menu
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); hooks.lost(); });
    canvas.addEventListener('webglcontextrestored', () => hooks.restored());
    raf = requestAnimationFrame(t => { last = t; frame(t); });
  }
  let watch = null;
  function destroy() {
    reset(); dead = true; cancelAnimationFrame(raf); watch?.disconnect(); sizes.disconnect();
    removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
    gl.dispose(); root.replaceChildren();
  }

  /* ---------- fingers and mouse */
  let grip = null, holding = 0, held = false;
  const HOLD = 320; // ms a finger rests on a planet before it starts to play
  const point = e => { const b = s.el.getBoundingClientRect(), z = b.width / s.el.clientWidth || 1; return V((e.clientX - b.left) / z - L.w / 2, L.h / 2 - (e.clientY - b.top) / z); };
  function down(e) {
    clearTimeout(holding); st.held = null; held = false;
    const touched = e.pointerType !== 'mouse' && W.get(e.target.closest('.w')?.dataset.id);
    // on an app's page a tap on its planet plays it for a few seconds
    if (touched && s.app === touched.app.id) touched.peek = st.clock + 4;
    else if (touched && !s.app) holding = setTimeout(() => { if (grip && !grip.moved) { st.held = touched.app.id; held = true; } }, HOLD);
    if (e.button || s.app || s.tab !== 'home') return; const p = point(e), w = e.target.closest('.w'), kind = e.target.closest('.core') ? 'sun' : w ? 'world' : e.target.closest('.moon') ? 'moon' : 'space';
    s.dragged = false; grip = { kind, id: w?.dataset.id, from: p, p, moved: false, a: ringAngle(p), own: !!mode?.down?.(kind, p, w?.dataset.id) };
  }
  function move(e) {
    if (!grip) return; const p = point(e); if (!grip.moved && p.distanceTo(grip.from) > 7) { grip.moved = s.dragged = true; grip.a = ringAngle(p); clearTimeout(holding); st.held = null; }
    if (!grip.moved) return; grip.p = p;
    if (grip.own) return mode.move(p);
    const a = ringAngle(p), d = Math.atan2(Math.sin(a - grip.a), Math.cos(a - grip.a)); grip.a = a; st.turn += d; st.tv = clamp(lerp(st.tv, d * 60, .35), -7, 7);
  }
  function up(e) {
    clearTimeout(holding); st.held = null;
    if (!grip) return; const g = grip; grip = null;
    if (g.own) mode.up(g.moved); else if (!g.moved && g.kind === 'space' && e.type === 'pointerup') mode?.tap?.(g.from);
    // the click that ends a drag or a long hold is not a press
    if (held) s.dragged = true;
    // (a web view may send that click a moment later, so a hold waits longer for it)
    if (g.moved || held) setTimeout(() => { s.dragged = false; }, held ? 400 : 0);
    held = false;
  }

  /* ---------- every frame */
  let last = 0, slow = 0, quiet = 0;
  function frame(now) {
    if (dead) return;
    raf = requestAnimationFrame(frame);
    const raw = (now - last) / 1000; last = now; if (!L || document.hidden || !s.el.classList.contains('live')) return;
    const view = s.el.dataset.view; quiet = view === 'home' || view === 'app' ? 0 : quiet + raw; if (quiet > .6) return; // nothing to see behind Updates and Settings
    if (raw > 0 && raw < 1) { slow = raw > .03 ? slow + 1 : Math.max(0, slow - 1.5); if (slow > 50 && ratio > .8) { slow = 0; ratio = Math.max(.75, ratio * .75); measure(); } } // too slow: fewer pixels
    try { step(Math.min(.05, Math.max(.001, raw))); gl.render(scene, cam); } catch (e) { hooks.fail(e); }
  }
  function step(dt) {
    st.clock += dt; const home = s.el.dataset.view === 'home', t = st.clock;
    for (const j of [...jobs]) { if (j.mine !== epoch) { jobs.delete(j); continue; } j.t += dt; const k = clamp(j.t / j.sec); j.f?.(k, dt); if (k >= 1) { jobs.delete(j); j.done(); } }
    // the ring
    const rest = st.hold || st.hover || grip || !home || root.querySelector('.w:focus-visible') ? 0 : L.spin; if (st.drive != null) st.tv = st.drive; else if (!grip?.moved) st.tv += (rest - st.tv) * Math.min(1, dt * (Math.abs(st.tv) > .5 ? 1.5 : 4)); if (!grip?.moved || grip.own) st.turn += st.tv * dt;
    st.squeeze += (st.squeezeTo - st.squeeze) * Math.min(1, dt * 9);
    // While nobody touches anything the worlds take turns waking up, as on the website: a world only
    // speeds up and settles again. Its pieces are never thrown apart here, which reads as a twitch.
    const up = [...W.values()].filter(w => w.app.status !== 'none' && w.app.status !== 'absent');
    st.rested = home && !st.busy && !st.hover && !grip ? st.rested + dt : 0;
    const q = (st.rested - 3.4) / 2.6, turn = q > 0 && q % 1 < .62 ? up[Math.floor(q) * 3 % up.length] : null;
    mode?.frame?.(dt, t);
    const stale = [...W.values()].filter(w => w.note && t > w.until); if (stale.length) { stale.forEach(w => { w.note = null; }); s.sync(); }
    const apps = s.snap.apps;
    apps.forEach((a, i) => {
      const w = W.get(a.id), asleep = a.status === 'none' || a.status === 'absent', p = a.status === 'busy' ? fraction(s.progress[a.id]) : 0, first = a.status === 'busy' && a.installed == null;
      const far = asleep ? 1 : first ? 1 - p : 0; w.out = w.out == null ? far : w.out + (far - w.out) * Math.min(1, dt * 4);
      const me = s.app === a.id; w.foc += ((me ? 1 : 0) - w.foc) * Math.min(1, dt * 6); w.show += ((home || me ? 1 : 0) - w.show) * Math.min(1, dt * 7);
      const an = spread(st.turn + slot(i, apps.length) * TAU / apps.length), near = (Math.sin(an) + 1) / 2; w.an = an;
      for (let q = 0; q < 2; q++) { const d = dt / 2; if (!w.held) { w.vel.addScaledVector(w.off, -70 * d).multiplyScalar(Math.exp(-4.2 * d)); w.off.addScaledVector(w.vel, d); } w.sv += (-190 * w.sq - 8 * w.sv) * d; w.sq = clamp(w.sq + w.sv * d, -.45, .45); }
      onRing(an, (.93 + .14 * w.out) * st.squeeze, w.home ??= V()); w.pos.copy(w.home).add(w.off); w.pos.y += Math.sin(t * 1.1 + i * 1.7) * L.R * .05;
      if (w.foc > .001) w.pos.lerp(L.focus, smooth(clamp(w.foc))); w.r = lerp(L.R * (.8 + near * .24 - w.out * .06), L.focusR, smooth(clamp(w.foc)));
      // what it has turned into: a new one each time, chosen while it is still a planet
      if (!s.app) w.peek = 0; // left its page
      const playing = st.hover === a.id || st.held === a.id || w.peek > st.clock;
      if (playing && !w.morph) { w.o.next(); w.shown = st.clock; }
      w.morph = clamp(w.morph + (playing ? dt / .75 : -dt / .6));
      w.o.morph(w.morph, st.clock - w.shown);
      const k = w.r / w.o.r * (1 + smooth(w.morph) * .16 * (1 - w.foc)) * Math.max(.001, w.show); w.g.position.copy(w.pos); w.g.scale.set(k * (1 - w.sq * .5), k * (1 + w.sq), k * (1 - w.sq * .5)); w.g.visible = w.show > .01;
      w.g.rotation.set(clamp(-w.vel.y / 1400, -.5, .5), clamp(w.vel.x / 900, -.7, .7), clamp(-w.vel.x / 1500, -.4, .4));
      // how awake it is
      w.tt += dt; const e = w.tt < .15 ? w.tt / .15 : w.tt < 2.6 ? Math.exp(-(w.tt - .15) * 1.9) : 0; w.energy = lerp(w.energy ?? 0, w === turn ? 1 : 0, 1 - Math.exp(-dt * (w === turn ? 5 : 2.6)));
      const act = Math.max(e * w.power, w.energy, a.status === 'busy' ? .3 : 0, w.more ?? 0), look = w.o.look, f = Math.min(1, dt * 5), hot = st.hover === a.id || me;
      look.sat.value += ((a.status === 'none' ? (hot ? 1 : .5) : asleep ? (hot ? 1 : .5) : first ? .5 + p * .5 : 1) - look.sat.value) * f; look.bri.value += ((a.status === 'none' ? (hot ? .95 : .62) : asleep ? (hot ? 1 : .72) : 1) - look.bri.value) * f; look.flash.value *= Math.exp(-dt * 5);
      if (w.g.visible) { const pace = asleep && !hot ? .35 : 1; w.t += dt * pace; w.o.spin(w.t, dt * pace, act < .01 ? 0 : act); }
      if (a.status === 'busy' && Math.random() < dt * 16) { const from = w.pos.clone().add(any(w.r * 2.3)); spark(from, w.pos.clone().sub(from).multiplyScalar(1.9), Math.random() < .5 ? '#f3efe9' : cleanColor(a.color), L.R * .13, .5); }
      // its name and state
      const z = L.D / (L.D - w.pos.z), y = w.pos.y * z; let x = w.pos.x * z;
      // a phone is narrow: the refresh may not fling a planet over its edge
      if (!L.pc && w.foc < .05) { const lim = Math.max(0, L.w / 2 - w.r - 1); x = clamp(x, -lim, lim); w.g.position.x = w.pos.x = x / z; }
      w.x = L.w / 2 + x; w.y = L.h / 2 - y; w.el.style.transform = `translate(${(L.w / 2 + x).toFixed(1)}px,${(L.h / 2 - y).toFixed(1)}px)`;
      // a model reaches further down than the ball it came from, so the name makes room
      w.reach = w.r * (1 + smooth(w.morph) * .36 * (1 - w.foc)); w.el.style.setProperty('--R', w.reach.toFixed(1) + 'px'); w.el.style.setProperty('--o', (st.labels * (1 - w.foc)).toFixed(2)); w.el.style.zIndex = w.foc > .05 ? 50 : playing ? 30 : Math.round(near * 20) + 1;
    });
    labels(dt);
    // your device
    if (!sun.held) { sun.vel.addScaledVector(sun.off, -240 * dt).multiplyScalar(Math.exp(-7 * dt)); sun.off.addScaledVector(sun.vel, dt); }
    sun.sv += (-220 * sun.sq - 10 * sun.sv) * dt; sun.sq = clamp(sun.sq + sun.sv * dt, -.4, .4); sun.show = lerp(sun.show ?? 1, home ? 1 : 0, Math.min(1, dt * 8));
    const sr = sun.r * Math.max(.001, sun.show); sun.g.position.copy(sun.at).add(sun.off); sun.g.scale.set(sr * (1 - sun.sq * .5), sr * (1 + sun.sq), sr); sun.g.rotation.set(-sun.off.y / sun.r * .25, sun.off.x / sun.r * .25, 0);
    const core = root.querySelector('.core'); core.style.transform = `translate(${L.w / 2 + sun.g.position.x}px,${L.h / 2 - sun.g.position.y}px)`; core.style.setProperty('--r', sun.r + 'px');
    // the depot and the parcels waiting there
    moon.sv += (-200 * moon.sq - 8 * moon.sv) * dt; moon.sq = clamp(moon.sq + moon.sv * dt, -.45, .45); const mr = moon.r * Math.max(.001, sun.show); moon.shake *= Math.exp(-dt * 6);
    moon.g.position.copy(moon.at).add(V(Math.sin(t * 50) * moon.shake, Math.cos(t * 43) * moon.shake, 0)); moon.g.scale.set(mr * (1 - moon.sq * .5), mr * (1 + moon.sq), mr); moon.ball.rotation.set(.3, t * .35, .2);
    const size = L.R * (L.pc ? .34 : .4);
    for (const c of crates.values()) {
      if (!c.free) { c.k = Math.min(1, c.k + dt * 1.2); const a = t * .8 + c.i / crates.size * TAU; c.pos.set(moon.at.x + Math.cos(a) * moon.r * 1.45, moon.at.y + Math.sin(a) * moon.r * .5 + Math.cos(a) * moon.r * .35, Math.sin(a) * -moon.r * 1.5); }
      c.big = lerp(c.big ?? 0, c.free ? 1 : 0, Math.min(1, dt * 9)); c.g.position.copy(c.pos); c.g.scale.setScalar(Math.max(.001, lerp(moon.r * .27, size, c.big) * c.k * sun.show)); c.g.rotation.set(t * 1.3 + c.i, t * 1.7 + c.i, 0);
    }
    pool.forEach((q, i) => {
      if (q.t < q.max) { q.t += dt; q.v.y += q.g * dt; q.v.multiplyScalar(Math.exp(-1.6 * dt)); q.p.addScaledVector(q.v, dt); }
      const k = clamp(q.t / q.max), z = q.t >= q.max ? 0 : q.size * (q.grow ? (1 + k * 1.6) * (1 - k * k) : 1 - k * k); cubes.setMatrixAt(i, mm.compose(q.p, qq.setFromEuler(ee.set(q.t * 5 + i, q.t * 4, 0)), vv.setScalar(z * sun.show)));
    }); cubes.instanceMatrix.needsUpdate = true;
  }

  /* ---------- where the names go: under their planet, inside the screen and, on a phone, off each other */
  const inside = (w, dx) => { const half = Math.max(0, ...(w.box ?? []).map(b => b.w)) / 2 + 3; return clamp(dx, half - w.x, L.w - half - w.x); };
  function labels(dt) {
    const all = [...W.values()];
    if (L.pc) { // there is room: only keep them off the sides
      for (const w of all) { const x = w.x - L.w / 2; w.el.style.setProperty('--x', clamp(0, 92 - L.w / 2 - x, L.w / 2 - 92 - x).toFixed(1) + 'px'); w.el.style.removeProperty('--y'); w.el.classList.remove('over'); }
      return;
    }
    const top = w => w.y + w.reach * .8;
    const seen = all.filter(w => w.box && w.foc < .5), want = new Map(seen.map(w => [w, inside(w, 0)]));
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < seen.length; i++) for (let j = i + 1; j < seen.length; j++) {
      const a = seen[i], b = seen[j], apart = a.x + want.get(a) - b.x - want.get(b); let push = 0;
      for (const p of a.box) for (const q of b.box) {
        const ox = (p.w + q.w) / 2 + 3 - Math.abs(apart), oy = Math.min(top(a) + p.top + p.h, top(b) + q.top + q.h) - Math.max(top(a) + p.top, top(b) + q.top);
        if (ox > 0 && oy > 0) push = Math.max(push, ox * Math.min(1, oy / 6));
      }
      if (!push) continue;
      const side = (apart || a.x - b.x) < 0 ? -1 : 1;
      want.set(a, inside(a, clamp(want.get(a) + side * push / 2, -34, 34))); want.set(b, inside(b, clamp(want.get(b) - side * push / 2, -34, 34)));
    }
    const sx = L.w / 2 + sun.g.position.x, sy = L.h / 2 - sun.g.position.y;
    for (const w of seen) {
      w.dx = inside(w, lerp(w.dx ?? 0, want.get(w), Math.min(1, dt * 10))); // the edge is never eased past
      const dy = Math.min(0, L.floor - 2 - top(w) - Math.max(...w.box.map(b => b.top + b.h))); // and nothing sits on the tabs
      w.el.style.setProperty('--x', w.dx.toFixed(1) + 'px'); w.el.style.setProperty('--y', dy.toFixed(1) + 'px');
      // some names have to cross your device in the middle: they get a dark backing to stay readable
      w.el.classList.toggle('over', w.box.some(b => Math.hypot(Math.max(0, Math.abs(w.x + w.dx - sx) - b.w / 2), Math.max(0, top(w) + dy + b.top - sy, sy - top(w) - dy - b.top - b.h)) < sun.r - 4));
    }
  }

  /* ---------- refresh: the wind-up plays for as long as the check does, then hands out its real answer */
  function start() {
    const me = act = { done: new Set(), before: new Map(s.snap.apps.map(a => [a.id, a.newest])), got: null, report: undefined, say: 'Asking GitHub for new versions.' };
    me.over = new Promise(done => { me.close = done; });
    const r = run(); st.busy = true;
    for (const w of W.values()) w.note = null;
    const give = (id, dir) => { if (r.dead || me.done.has(id) || !W.has(id)) return; me.done.add(id); me.say = `${me.done.size} of ${me.got.list.length + me.got.failed.length} checked.`; const c = crates.get(id); c.free = false; c.k = 0; s.sync(); arrive(id, me.got.found.includes(id), dir); };
    const miss = () => { if (r.dead) return; for (const id of me.got.failed) { const w = W.get(id); if (!w) continue; me.done.add(id); w.note = 'Could not check'; w.until = st.clock + 4; puff(w.pos, 9, '#8aa39f'); shove(id, 0, -90); } s.sync(); };
    mode.run({ ...r, get dead() { return r.dead; }, get got() { return me.got; }, give, miss }).then(() => {
      if (r.dead) return;
      for (const c of crates.values()) c.free = false; settle(); st.rested = 0; s.sync();
    }, e => hooks.fail(e));
  }
  // What the check found. A check Orbit started itself has no report here, only the new snapshot.
  function outcome() {
    const rep = act.report, names = new Set(rep?.failed), apps = s.snap.apps.filter(a => a.status !== 'none' && a.status !== 'busy');
    const ok = rep === undefined ? s.snap.online : !!rep && !rep.offline && !(!rep.checked && rep.failed.length);
    const answered = apps.filter(a => !names.has(a.name) && a.newest != null);
    const fresh = a => a.newest !== act.before.get(a.id) && (hasUpdate(a) || act.before.get(a.id) != null);
    return { ok, list: answered.map(a => a.id), found: answered.filter(fresh).map(a => a.id), failed: apps.filter(a => names.has(a.name)).map(a => a.id) };
  }
  function settle() {
    const me = act; act = null; st.busy = st.hold = false; st.drive = null; st.squeezeTo = st.labels = 1; s?.el.classList.remove('asking'); me?.close();
  }
  function reset() {
    epoch++; jobs.clear(); mode?.end?.(); settle(); st.squeeze = 1; grip = null;
    for (const c of crates.values()) { c.free = false; c.k = 1; } for (const w of W.values()) w.more = 0;
  }
  // a wound ring let go: the same check as the button
  const refresh = () => { if (!st.busy && s.snap && !s.app && s.tab === 'home') s.do('check', {}); };
  const kit = { T, scene, glow, plain, st, sun, moon, crates, W, spark, any, burst, puff, kick, shove, refresh, onRing, get L() { return L; }, get s() { return s; } };
  mode = windup(kit);
  return {
    sync, destroy, reset, kick,
    turn() { if (s?.snap) { reset(); measure(); } },
    answer(report) { if (act) act.report = report; },
    asking: () => act?.say ?? null,
    settled: () => act?.over ?? Promise.resolve(),
  };
}
Home.use(createHome);
