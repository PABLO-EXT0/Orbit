/* The drawing stage with its glow, springs, and small modelling tools. Shared with vortexmc.space. */
import * as T from '../vendor/three.module.min.js';
export { T };
export const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
export const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), mix = (a, b, k) => a + (b - a) * k, smooth = (x) => { x = clamp(x); return x * x * (3 - 2 * x); };
export const V = (x, y, z) => new T.Vector3(x, y, z), C = (c) => new T.Color(c);
export function rng(s) { return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; }

/* A damped spring: set `to`, read `x`. k is stiffness, z is damping (under 1 overshoots). */
export class Spring {
  constructor(x = 0, k = 90, z = 1) { this.x = this.to = x; this.v = 0; this.k = k; this.z = z; }
  step(dt) { if (still) { this.v = 0; return (this.x = this.to); } const c = 2 * this.z * Math.sqrt(this.k); for (let i = 0; i < 4; i++) { this.v += ((this.to - this.x) * this.k - this.v * c) * dt / 4; this.x += this.v * dt / 4; } return this.x; }
}

/* The stage: draws the scene, adds glow around bright things, then grades it. */
const quad = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
export function stage(canvas, { glow = .8, from = 1, expo = 1, vig = .35, shadows = true, sharp = 2, samples = 4 } = {}) {
  const R = new T.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  R.shadowMap.enabled = shadows; R.shadowMap.type = T.PCFSoftShadowMap;
  const S = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .1, 600);
  const o = { type: T.HalfFloatType, depthBuffer: false }, main = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples });
  const mips = [0, 1, 2, 3].map(() => [new T.WebGLRenderTarget(4, 4, o), new T.WebGLRenderTarget(4, 4, o)]);
  const pass = (f, u) => new T.ShaderMaterial({ vertexShader: quad, fragmentShader: 'varying vec2 u;' + f, uniforms: u, depthTest: false, depthWrite: false });
  const bright = pass('uniform sampler2D t;uniform float k;void main(){vec3 c=min(texture2D(t,u).rgb,vec3(12.));float l=max(c.r,max(c.g,c.b));gl_FragColor=vec4(c*smoothstep(k*.6,k*1.6,l),1.);}', { t: { value: null }, k: { value: from } });
  const blur = pass('uniform sampler2D t;uniform vec2 d;void main(){vec3 c=texture2D(t,u).rgb*.227;c+=(texture2D(t,u+d*1.385).rgb+texture2D(t,u-d*1.385).rgb)*.316;c+=(texture2D(t,u+d*3.231).rgb+texture2D(t,u-d*3.231).rgb)*.0703;gl_FragColor=vec4(c,1.);}', { t: { value: null }, d: { value: new T.Vector2() } });
  const out = pass(`uniform sampler2D t,a,b,c,d;uniform float g,e,v,s,dim;uniform vec3 tint;
    vec3 aces(vec3 x){return clamp((x*(2.51*x+.03))/(x*(2.43*x+.59)+.14),0.,1.);}
    void main(){vec3 x=texture2D(t,u).rgb+g*(texture2D(a,u).rgb*.5+texture2D(b,u).rgb*.4+texture2D(c,u).rgb*.35+texture2D(d,u).rgb*.3);
    float q=length((u-.5)*vec2(1.1,1.));x*=1.-v*smoothstep(.25,.85,q)*1.6;x=aces(x*e*dim);x=pow(x,vec3(1./2.2));
    x+=(fract(sin(dot(u*913.+s,vec2(12.9898,78.233)))*43758.5453)-.5)*.018;gl_FragColor=vec4(x,1.);}`,
    { t: { value: main.texture }, a: { value: mips[0][0].texture }, b: { value: mips[1][0].texture }, c: { value: mips[2][0].texture }, d: { value: mips[3][0].texture }, g: { value: glow }, e: { value: expo }, v: { value: vig }, s: { value: 0 }, dim: { value: 1 }, tint: { value: V(1, 1, 1) } });
  const full = new T.Mesh(new T.PlaneGeometry(2, 2), out), QS = new T.Scene(), qc = new T.Camera(); full.frustumCulled = false; QS.add(full);
  const draw = (m, to) => { full.material = m; R.setRenderTarget(to); R.render(QS, qc); };
  /* Never draw more dots than a middling graphics card can fill at full speed, however sharp the screen is. */
  const budget = matchMedia('(pointer: coarse)').matches ? 1.3e6 : 1.7e6;
  let pr = Math.min(devicePixelRatio || 1, sharp, Math.max(.85, Math.sqrt(budget / (innerWidth * innerHeight)))), drawn = 0, w = 0, h = 0, dead = false, last = 0, slow = 0, n = 0, tried = null, held = false;
  const tickers = [], sizers = [];
  function size() {
    w = canvas.clientWidth || innerWidth; h = canvas.clientHeight || innerHeight; R.setPixelRatio(pr); R.setSize(w, h, false);
    const x = Math.round(w * pr), y = Math.round(h * pr); main.setSize(x, y); mips.forEach((m, i) => m.forEach((q) => q.setSize(Math.max(2, x >> (i + 1)), Math.max(2, y >> (i + 1)))));
    cam.aspect = w / h; sizers.forEach((f) => f(w, h)); cam.updateProjectionMatrix();
  }
  /* Shadows are the second drawing of the whole scene: refresh them every other frame, and only for lights that are on. */
  let odd = false;
  function render() {
    odd = !odd; S.traverseVisible((q) => { if (q.isLight && q.castShadow) { q.shadow.autoUpdate = false; if ((odd && q.intensity > 0) || !q.shadow.map) q.shadow.needsUpdate = true; } });
    R.setRenderTarget(main); R.clear(); R.render(S, cam);
    let src = main.texture;
    mips.forEach(([a, b], i) => { const m = i ? blur : bright; m.uniforms.t.value = src; if (i) blur.uniforms.d.value.set(1 / a.width, 0); draw(m, i ? b : a); if (!i) { blur.uniforms.t.value = a.texture; blur.uniforms.d.value.set(1 / a.width, 0); draw(blur, b); } blur.uniforms.t.value = b.texture; blur.uniforms.d.value.set(0, 1 / a.height); draw(blur, a); src = a.texture; });
    out.uniforms.s.value = Math.random(); draw(out, null);
  }
  const step = (dt) => tickers.forEach((f) => f(dt));
  function loop(ms) {
    if (dead) return; requestAnimationFrame(loop); if (window.frozen || document.hidden) return;
    // at most about 60 pictures a second, and only a few when the person asked for less motion
    if (ms - drawn < (still ? 120 : 14)) return; drawn = ms;
    const d = ms - last; last = ms; if (d > 400) { step(.016); render(); return; }
    if (still) { step(Math.min(.12, d / 1000)); render(); return; }
    if (n++ > 50) {
      slow = slow ? mix(slow, Math.min(d, 100), .05) : Math.min(d, 100);
      /* Drawing less sharply only helps if the card was the limit. If a step down bought nothing (a system held to 30 frames
         to save power, say), go back up and leave it. The limit is above the 21 ms a capped 144 Hz screen gives. */
      if (tried && n > 90) { if (slow > tried.slow * .9) { pr = tried.pr; size(); held = true; } tried = null; n = 51; }
      else if (!tried && !held && slow > 22 && pr > .8) { tried = { pr, slow }; pr = Math.max(.75, pr * .8); slow = 0; n = 0; size(); }
    }
    step(Math.min(.05, d / 1000)); render();
  }
  addEventListener('resize', size);
  const me = { R, S, cam, out: out.uniforms, bright: bright.uniforms, size, render, step, onTick: (f) => tickers.push(f), onSize: (f) => sizers.push(f), start() { size(); requestAnimationFrame(loop); }, get w() { return w; }, get h() { return h; },
    stop() { dead = true; removeEventListener('resize', size); S.traverse((q) => { q.geometry?.dispose?.(); }); R.dispose(); R.forceContextLoss(); } };
  /* Ahead of time: compile() builds every material, hidden ones too. prime() draws one part into a single pixel, shown or not,
     so its shapes and textures are on the graphics card. The next real frame paints over it. */
  me.compile = () => { R.setRenderTarget(main); return R.compileAsync(S, cam); };
  me.prime = (part) => {
    const was = []; part.traverse((q) => { was.push([q, q.visible, q.frustumCulled]); q.visible = true; q.frustumCulled = false; });
    /* shadows have shaders of their own: draw them too */
    S.traverse((q) => { if (q.isLight && q.castShadow) q.shadow.needsUpdate = true; });
    main.scissor.set(0, 0, 1, 1); main.scissorTest = true; R.setRenderTarget(main); R.render(S, cam); main.scissorTest = false;
    was.forEach(([q, v, c]) => { q.visible = v; q.frustumCulled = c; });
  };
  /* start judging the frame rate afresh, so getting ready doesn't count against it */
  me.settle = () => { n = 0; slow = 0; tried = null; };
  window.stageNow = me; return me;
}

/* ---- modelling ---- */
export const lam = (c, o = {}) => new T.MeshLambertMaterial({ color: c, ...o }), bas = (c, o = {}) => new T.MeshBasicMaterial({ color: c, ...o }), std = (c, r = .6, o = {}) => new T.MeshStandardMaterial({ color: c, roughness: r, ...o });
/* everything that glows goes through here: SOFT keeps lights calm next to each other */
export const SOFT = .3, soft = (k) => (k > 1 ? 1 + (k - 1) * SOFT : k);
export const lit = (c, k = 2, o = {}) => { const m = bas(c, o); m.color.multiplyScalar(soft(k)); return m; };
export function rr(w, h, r) { const p = new T.Shape(), x = -w / 2, y = -h / 2; r = Math.min(r, w / 2 - .001, h / 2 - .001); p.moveTo(x + r, y); p.lineTo(x + w - r, y); p.absarc(x + w - r, y + r, r, -Math.PI / 2, 0); p.lineTo(x + w, y + h - r); p.absarc(x + w - r, y + h - r, r, 0, Math.PI / 2); p.lineTo(x + r, y + h); p.absarc(x + r, y + h - r, r, Math.PI / 2, Math.PI); p.lineTo(x, y + r); p.absarc(x + r, y + r, r, Math.PI, Math.PI * 1.5); return p; }
export const slab = (w, h, d, r = .08, b = .03) => { b = Math.min(b, d / 2 - .001); const g = new T.ExtrudeGeometry(rr(w - 2 * b, h - 2 * b, Math.max(.001, r - b)), { depth: d - 2 * b, bevelSize: b, bevelThickness: b, bevelSegments: 3, curveSegments: 6 }); g.translate(0, 0, -d / 2 + b); return g; };
export const cyl = (a, b, h, n = 28, open = false) => new T.CylinderGeometry(a, b, h, n, 1, open), box = (w, h, d) => new T.BoxGeometry(w, h, d);
export function add(p, g, m, x = 0, y = 0, z = 0, sh = true) { const o = new T.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = sh; p.add(o); return o; }
export function paint(w, h, f) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d', { willReadFrequently: true }); f(g, w, h); const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; t.redraw = () => { g.clearRect(0, 0, w, h); f(g, w, h); t.needsUpdate = true; }; return t; }
const TL = new T.TextureLoader();
export const pic = (u) => { const t = TL.load(u); t.colorSpace = T.SRGBColorSpace; t.anisotropy = 8; return t; };
let gt; export const glowTex = () => gt ||= paint(128, 128, (g) => { const r = g.createRadialGradient(64, 64, 0, 64, 64, 64); r.addColorStop(0, '#fff'); r.addColorStop(.2, '#ffffff88'); r.addColorStop(.5, '#ffffff22'); r.addColorStop(1, '#ffffff00'); g.fillStyle = r; g.fillRect(0, 0, 128, 128); });
export const halo = (c, s, o = .5) => { const p = new T.Sprite(new T.SpriteMaterial({ map: glowTex(), color: c, opacity: o * .55, transparent: true, depthWrite: false, blending: T.AdditiveBlending, fog: false })); p.scale.setScalar(s); return p; };
