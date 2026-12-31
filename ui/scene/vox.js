/* Block worlds: fill a grid, and this turns it into one mesh with soft corners of shade and lamplight already worked out. */
import { T, C, rng } from './lib.js';
export class Vox {
  constructor(seed = 7) { this.m = new Map(); this.r = rng(seed); this.lamps = []; this.bits = []; }
  /* Something smaller than a block: a flower, a blade of grass, a leaf, a string light. */
  bit(x, y, z, w, c, e = 0, h = w) { this.bits.push([x, y, z, w, h, this.pick(c), e]); return this; }
  key(x, y, z) { return (x + 64) + (y + 64) * 128 + (z + 64) * 16384; }
  set(x, y, z, c, e = 0) { x = Math.round(x); y = Math.round(y); z = Math.round(z); this.m.set(this.key(x, y, z), [x, y, z, c, e]); return this; }
  put(x, y, z, c, e = 0) { if (!this.has(x, y, z)) this.set(x, y, z, c, e); }
  del(x, y, z) { this.m.delete(this.key(Math.round(x), Math.round(y), Math.round(z))); }
  has(x, y, z) { return this.m.has(this.key(Math.round(x), Math.round(y), Math.round(z))); }
  pick(a) { return Array.isArray(a) ? a[this.r() * a.length | 0] : a; }
  box(x, y, z, w, h, d, c, e = 0) { for (let i = 0; i < w; i++) for (let j = 0; j < h; j++) for (let k = 0; k < d; k++) this.set(x + i, y + j, z + k, this.pick(c), e); return this; }
  ball(x, y, z, r, c, e = 0, sq = 1, rough = .25) { for (let i = -Math.ceil(r); i <= r; i++) for (let j = -Math.ceil(r); j <= r; j++) for (let k = -Math.ceil(r); k <= r; k++) if (Math.hypot(i, j / sq, k) <= r * (1 - rough * this.r())) this.put(x + i, y + j, z + k, this.pick(c), e); return this; }
  lamp(x, y, z, c = '#ffb04a', s = 1) { this.lamps.push([x, y, z, C(c), s]); return this; }
  lantern(x, y, z, h = 3) { for (let i = 0; i < h; i++) this.set(x, y + i, z, '#4a3326'); this.set(x, y + h, z, '#ffc35c', 2.6); this.lamp(x, y + h, z, '#ffa03c', 1); return this; }
  /* The floating rock: flat on top, ragged and pointed below. top(x,z) may give a height and a colour. */
  land(rx, rz, top, { deep = 13, stone = ['#3f3d5c', '#35344f', '#4a4869', '#2e2d47', '#575478'], dirt = ['#5b4038', '#4d352f'] } = {}) {
    const n = (x, z) => Math.sin(x * .7 + z * .3) * .5 + Math.sin(z * .9 - x * .4) * .5;
    for (let x = -rx - 2; x <= rx + 2; x++) for (let z = -rz - 2; z <= rz + 2; z++) {
      const d = Math.hypot(x / rx, z / rz) + n(x, z) * .06; if (d > 1) continue;
      const t = top(x, z, d); if (!t) continue; const [y, c, e = 0] = t; this.set(x, y, z, this.pick(c), e);
      const b = Math.max(2, Math.round(deep * (1 - d) ** .62 * (.8 + .35 * this.r()) + 1 + n(z, x) * 1.5));
      for (let k = 1; k <= b; k++) this.set(x, y - k, z, this.pick(k < 3 ? dirt : stone));
      if (d > .8 && this.r() < .55) { let a = x + (Math.abs(x) / rx > .5 ? Math.sign(x) * .7 : this.r() - .5), q = z + (Math.abs(z) / rz > .5 ? Math.sign(z) * .7 : this.r() - .5); for (let k = 0, l = 3 + this.r() * 13; k < l; k++) { a += this.r() * .24 - .12; this.bit(a, y - k * .5, q, .3 + this.r() * .25, ['#24594a', '#357a5c', '#2b6b52']); if (this.r() < .07) this.bit(a, y - k * .5, q + .3, .2, '#ffc861', 2.5); } }
    }
    for (let i = 0; i < 16; i++) { const a = this.r() * 6.28, q = 1.05 + this.r() * .22; this.set(Math.cos(a) * rx * q, -4 - this.r() * 8, Math.sin(a) * rz * q, this.pick(stone)); }
    return this;
  }
  pine(x, y, z, h) { const c = ['#1f5a4c', '#266955', '#184a43', '#2e7a5c']; for (let i = 0; i < h; i++) this.set(x, y + i, z, '#3c2a26'); for (let i = 2; i <= h + 1; i++) { const r = Math.max(0, (h + 1.4 - i) * .42) * (i % 2 ? 1 : .68); for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) if (Math.hypot(a, b) <= r + .2) this.put(x + a, y + i, z + b, this.pick(c)); } this.set(x, y + h + 2, z, c[3]); for (let i = 0; i < h * 9; i++) { const k = this.r(), r = (1 - k) * h * .46 + .5, a = this.r() * 6.283; this.bit(x + Math.cos(a) * r, y + 1.6 + k * h, z + Math.sin(a) * r, .28 + this.r() * .3, ['#347d63', '#29705a', '#409172']); } return this; }
  tree(x, y, z, h, r, c, e = 0) { this.box(x, y, z, 1, h, 1, ['#4b332c', '#3f2a26']); this.ball(x, y + h + r * .4, z, r, c, e, .8); this.leaves(x, y + h + r * .4, z, r, 60, c, e || .5); return this; }
  /* Grass and flowers over the bare ground. */
  grow(rx, rz, n, free = () => true, grass = ['#57a877', '#468f66', '#6cbd86'], fl = ['#ff9fb8', '#ffc861', '#efe6ff', '#c89dff']) { for (let i = 0; i < n; i++) { const a = this.r() * 6.283, q = Math.sqrt(this.r()) * .95, x = Math.cos(a) * rx * q, z = Math.sin(a) * rz * q, X = Math.round(x), Z = Math.round(z); if (!free(X, Z)) continue; let y = null; for (let k = 6; k > -2; k--) if (this.has(X, k, Z)) { y = k; break; } if (y === null || y > 5 || this.has(X, y + 1, Z)) continue; const h = .25 + this.r() * .6; this.bit(x, y + .5 + h / 2, z, .13, grass, 0, h); if (this.r() < .22) this.bit(x, y + .55 + h, z, .26, fl, .75); } return this; }
  /* Loose leaves around a crown so it isn't a plain ball. */
  leaves(x, y, z, r, n, c, e = 0, sq = .75) { for (let i = 0; i < n; i++) { const a = this.r() * 6.283, b = Math.acos(2 * this.r() - 1), k = r * (.92 + this.r() * .22); this.bit(x + Math.sin(b) * Math.cos(a) * k, y + Math.cos(b) * k * sq, z + Math.sin(b) * Math.sin(a) * k, .3 + this.r() * .5, c, e); } }
  tuft(x, y, z, c) { this.set(x, y, z, this.pick(c)); }
  mesh() {
    const P = [], N = [], K = [], G = [], I = []; let v = 0;
    const F = [[[1, 0, 0], [0, 1, 0], [0, 0, 1]], [[-1, 0, 0], [0, 0, 1], [0, 1, 0]], [[0, 1, 0], [0, 0, 1], [1, 0, 0]], [[0, -1, 0], [1, 0, 0], [0, 0, 1]], [[0, 0, 1], [1, 0, 0], [0, 1, 0]], [[0, 0, -1], [0, 1, 0], [1, 0, 0]]], cc = {};
    for (const [x, y, z, col, e] of this.m.values()) {
      const c = cc[col] ||= C(col), j = e ? 1 : .86 + this.r() * .26;
      for (const [n, a, b] of F) {
        if (this.has(x + n[0], y + n[1], z + n[2])) continue; const ao = [];
        for (const [s, t] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const X = x + n[0], Y = y + n[1], Z = z + n[2], s1 = this.has(X + a[0] * s, Y + a[1] * s, Z + a[2] * s), s2 = this.has(X + b[0] * t, Y + b[1] * t, Z + b[2] * t), cr = this.has(X + a[0] * s + b[0] * t, Y + a[1] * s + b[1] * t, Z + a[2] * s + b[2] * t);
          const o = s1 && s2 ? 0 : 3 - s1 - s2 - cr; ao.push(o); const k = e ? 1 : [.42, .62, .82, 1][o] * j;
          const p = [0, 1, 2].map((i) => [x, y, z][i] + n[i] * .5 + a[i] * s * .5 + b[i] * t * .5); P.push(...p); N.push(...n); K.push(c.r * k, c.g * k, c.b * k);
          let gr = 0, gg = 0, gb = 0; if (e) { gr = gg = gb = e; } else for (const [lx, ly, lz, lc, s0] of this.lamps) { const dx = lx - p[0], dy = ly - p[1], dz = lz - p[2], d2 = dx * dx + dy * dy + dz * dz; if (d2 > 170) continue; const l = Math.sqrt(d2) || 1, nd = Math.max(0, (dx * n[0] + dy * n[1] + dz * n[2]) / l) * .8 + .2, q = s0 * 9 * nd / (2.5 + d2) * (.4 + .2 * o); gr += lc.r * q; gg += lc.g * q; gb += lc.b * q; }
          G.push(gr, gg, gb);
        }
        ao[0] + ao[2] > ao[1] + ao[3] ? I.push(v, v + 1, v + 2, v, v + 2, v + 3) : I.push(v + 1, v + 2, v + 3, v + 1, v + 3, v); v += 4;
      }
    }
    const g = new T.BufferGeometry(), f = (n, a) => g.setAttribute(n, new T.Float32BufferAttribute(a, 3)); f('position', P); f('normal', N); f('color', K); f('glow', G); g.setIndex(I);
    const o = new T.Mesh(g, voxMat()); o.castShadow = o.receiveShadow = true;
    if (this.bits.length) { const b = new T.InstancedMesh(new T.BoxGeometry(1, 1, 1), new T.MeshBasicMaterial(), this.bits.length), m = new T.Matrix4(), q = new T.Color();
      this.bits.forEach(([x, y, z, w, h, c, e], i) => { m.makeScale(w, h, w).setPosition(x, y, z); b.setMatrixAt(i, m); q.set(c); if (e) q.multiplyScalar(e); else { let r = .2, gg = .23, bb = .36; for (const [lx, ly, lz, lc, s0] of this.lamps) { const d2 = (lx - x) ** 2 + (ly - y) ** 2 + (lz - z) ** 2, k = s0 * 7 / (2.5 + d2); r += lc.r * k; gg += lc.g * k; bb += lc.b * k; } const u = y > 0 ? 1.7 : .8; q.r *= r * u; q.g *= gg * u; q.b *= bb * u; } b.setColorAt(i, q); }); b.castShadow = false; b.raycast = () => {}; o.add(b); }
    return o;
  }
}
let M; export const lampLevel = { value: 1 };
function voxMat() {
  if (M) return M; M = new T.MeshLambertMaterial({ vertexColors: true });
  M.onBeforeCompile = (s) => { s.uniforms.lv = lampLevel; s.vertexShader = s.vertexShader.replace('void main() {', 'attribute vec3 glow;varying vec3 vG;void main() {vG=glow;'); s.fragmentShader = s.fragmentShader.replace('void main() {', 'uniform float lv;varying vec3 vG;void main() {').replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance+=vG*diffuseColor.rgb*lv;'); };
  return M;
}
export const freshMat = () => { M = null; };
/* Falling water made of streaks that run downwards. */
export function fall(w, h, c = ['#3f8fe0', '#9fe0ff'], k = 1) {
  const m = new T.ShaderMaterial({ side: T.DoubleSide, transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, a: { value: C(c[0]) }, b: { value: C(c[1]) }, k: { value: k }, w: { value: w }, h: { value: h } }, vertexShader: 'varying vec2 u;void main(){u=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'varying vec2 u;uniform float t,k,w,h;uniform vec3 a,b;float r(vec2 p){return fract(sin(dot(p,vec2(41.3,289.1)))*4375.5);}void main(){float x=floor(u.x*w*2.),s=r(vec2(x,3.));float y=(1.-u.y)*h;float c=floor((y-t*(9.+s*5.))*1.4);float q=r(vec2(x,c));float e=smoothstep(1.,.35+s*.35,1.-u.y);gl_FragColor=vec4(mix(a,b,q*q)*(.8+q*.9)*k,e*(.72+.25*q));}' });
  const o = new T.Mesh(new T.PlaneGeometry(w, h).translate(0, -h / 2, 0), m); o.tick = (t) => { m.uniforms.t.value = t; }; return o;
}
