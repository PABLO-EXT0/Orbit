/* The eight worlds, one per app. The first five are the live ones from vortexmc.space (universe/js/universe.js),
   Boxcar, Lastgig and Sleeve are made for Orbit and Swarm. Each world has:
     g      the group to place, r its radius
     spin(t, dt, e)  one frame; e is 0 at rest and 1 at the height of its trick
     poke() starts the trick
     look   { sat, bri, flash } uniforms: a world that is not installed is asleep, so paler and darker */
import { tideWorld, riverWorld, jellyWorld } from './newworlds.js';

export function createWorlds(T) {
  let look;
  // Every material of a world shares its look
  const TAIL = `float grey=dot(gl_FragColor.rgb,vec3(.3,.59,.11));gl_FragColor.rgb=mix(vec3(grey),gl_FragColor.rgb,uSat)*uBri+vec3(1.,.86,.55)*uFlash*gl_FragColor.a;\n#include <dithering_fragment>`;
  const wear = m => { const u = look; m.onBeforeCompile = s => { s.uniforms.uSat = u.sat; s.uniforms.uBri = u.bri; s.uniforms.uFlash = u.flash; s.fragmentShader = 'uniform float uSat,uBri,uFlash;\n' + s.fragmentShader.replace('#include <dithering_fragment>', TAIL); }; return m; };
  const std = (c, o = {}) => wear(new T.MeshStandardMaterial({ color: c, roughness: .55, metalness: .05, ...o }));
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
  const noise = (x, y, z) => {
    const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
    const f = t => t * t * (3 - 2 * t), u = f(x - xi), v = f(y - yi), w = f(z - zi), L = (a, b, t) => a + (b - a) * t;
    const h = (a, b, c) => hash(xi + a, yi + b, zi + c);
    return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
  };
  const fbm = (x, y, z) => noise(x, y, z) * .53 + noise(x * 2.1, y * 2.1, z * 2.1) * .28 + noise(x * 4.3, y * 4.3, z * 4.3) * .13 + noise(x * 8.7, y * 8.7, z * 8.7) * .06;
  const fib = (i, n) => { const y = 1 - (i + .5) / n * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963; return new T.Vector3(Math.cos(a) * r, y, Math.sin(a) * r); };
  const col = h => new T.Color(h);
  const ease = k => k < .5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
  const M = new T.Matrix4(), P = new T.Vector3(), S = new T.Vector3(), Q = new T.Quaternion(), C = new T.Color();

  const gc = document.createElement('canvas'); gc.width = gc.height = 128; const g2 = gc.getContext('2d', { willReadFrequently: true }), gr = g2.createRadialGradient(64, 64, 8, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(.45, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
  const gtex = new T.CanvasTexture(gc);
  const glow = (c, s, o) => { const m = new T.Sprite(wear(new T.SpriteMaterial({ map: gtex, color: c, transparent: true, opacity: o, depthWrite: false, blending: T.AdditiveBlending, fog: false }))); m.scale.setScalar(s); m.position.z = -1.5; m.renderOrder = -5; return m; };

  // ---------- VortexMC: a block world that rebuilds itself
  function vortex() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#3fd0be', 9, .34), body);
    const N = 1250, box = new T.BoxGeometry(1, 1, 1), mesh = new T.InstancedMesh(box, std('#ffffff', { roughness: .8 }), N);
    mesh.frustumCulled = false; body.add(mesh);
    const strata = ['#7c2f2b', '#b4492f', '#d9683a', '#ee8f4a', '#c9553a', '#f3b565', '#a63f33', '#e27a3f'];
    const surf = (inside, r, cell, paint, off = [0, 0, 0]) => {
      const out = [];
      for (let x = -r[0]; x <= r[0]; x++) for (let y = -r[1]; y <= r[1]; y++) for (let z = -r[2]; z <= r[2]; z++) {
        if (!inside(x, y, z)) continue;
        if (inside(x + 1, y, z) && inside(x - 1, y, z) && inside(x, y + 1, z) && inside(x, y - 1, z) && inside(x, y, z + 1) && inside(x, y, z - 1)) continue;
        out.push([x * cell + off[0], y * cell + off[1], z * cell + off[2], cell * .97, paint(x, y, z)]);
      }
      return out;
    };
    const R = 9, sea = '#1f8f93', jit = (h, k) => '#' + col(h).offsetHSL(0, 0, (k - .5) * .07).getHexString();
    const F = {
      planet: () => surf((x, y, z) => { const l = Math.hypot(x, y, z); if (l > R + 1.6) return false; const n = fbm(x / 6 + 3, y / 6, z / 6 + 8); return l <= (n > .5 ? R + .9 : R - .3); }, [11, 11, 11], .21,
        (x, y, z) => { const n = fbm(x / 6 + 3, y / 6, z / 6 + 8), k = hash(x, y, z); return n < .44 ? jit(sea, k) : n > .6 ? jit('#ffd27a', k) : jit(strata[(y + 40) % strata.length], k); }),
      crate: () => surf((x, y, z) => Math.max(Math.abs(x), Math.abs(y), Math.abs(z)) <= 6, [6, 6, 6], .24, (x, y, z) => { const e = [x, y, z].filter(v => Math.abs(v) >= 5).length; return jit(e > 1 ? '#5a2c22' : '#e08a45', hash(x, y, z)); }),
      health: () => F.crate().map(b => { const x = b[0] / .24, y = b[1] / .24, z = b[2] / .24, bad = z > 5.5 && Math.abs(x - 2) < 1.5 && Math.abs(y - 1) < 1.5; return bad ? [b[0], b[1], b[2] + .85, b[3], '#ff3b4e'] : [b[0], b[1], b[2], b[3], jit('#2f8f8c', hash(x, y, z))]; }),
      six: () => ['#6fae4a', '#e9dcc0', '#b06fd8', '#4d6a94', '#f58a34', '#e2475f'].flatMap((c, i) => surf((x, y, z) => x >= 0 && y >= 0 && z >= 0 && x < 6 && y < 6 && z < 6, [6, 6, 6], .2, (x, y, z) => jit(y > 3 ? c : '#' + col(c).offsetHSL(0, -.1, -.14).getHexString(), hash(x, y, z + i)), [(i % 3 - 1) * 1.6 - .5, (i < 3 ? .85 : -.85) - .5, -.5])),
      land: () => { const o = []; for (let x = -17; x <= 17; x++) for (let z = -17; z <= 17; z++) { const n = fbm(x / 9 + 2, 4, z / 9 + 1), h = n < .42 ? -1 : Math.round((n - .42) * 22); if (o.length < N) o.push([x * .17, h * .17 - .9, z * .17, .168, n < .42 ? jit(sea, hash(x, 0, z)) : jit(h > 4 ? '#ffd27a' : strata[(h * 2 + 8) % 8], hash(x, 1, z))]); } return o; },
      person: () => {
        const part = (w, h, d, ox, oy, paint) => { const o = []; for (let x = 0; x < w; x++) for (let y = 0; y < h; y++) for (let z = 0; z < d; z++) if (x === 0 || y === 0 || z === 0 || x === w - 1 || y === h - 1 || z === d - 1) o.push([(x - w / 2 + ox + .5) * .115, (y + oy - 15.5) * .115, (z - d / 2 + .5) * .115, .113, paint(x, y, z)]); return o; };
        const j = c => (x, y, z) => jit(c, hash(x, y, z));
        return [...part(8, 8, 8, 0, 24, (x, y, z) => z === 7 && y === 3 && (x === 1 || x === 6) ? '#ffffff' : z === 7 && y === 3 && (x === 2 || x === 5) ? '#ffab2e' : y > 5 || (z < 4 && y > 2) ? jit('#3a2030', hash(x, y, z)) : jit('#d99a6c', hash(x, y, z))),
        ...part(8, 12, 4, 0, 12, j('#ee7a34')), ...part(4, 12, 4, -6, 12, j('#d9632c')), ...part(4, 12, 4, 6, 12, j('#d9632c')), ...part(4, 12, 4, -2, 0, j('#27506b')), ...part(4, 12, 4, 2, 0, j('#2d5b78'))];
      },
      rocket: () => surf((x, y, z) => { const r = Math.hypot(x, z); if (y < -10 || y > 12) return false; if (y > 4) return r <= 4.3 * Math.sqrt((12.5 - y) / 8.5); if (y < -4 && (Math.abs(x) < 1 || Math.abs(z) < 1) && r <= 4 + (-4 - y) * .75) return true; return y > -8 && r <= 4.3; }, [10, 12, 10], .18,
        (x, y, z) => jit(y > 6 ? '#ff5a3c' : y < -4 && Math.hypot(x, z) > 4.4 ? '#ff5a3c' : y === 2 && z > 3 && Math.abs(x) < 2 ? '#2fb5b8' : y === -4 ? '#ffab2e' : '#f6e6cf', hash(x, y, z))),
      swirl: () => { const o = [], pal = ['#ffab2e', '#ff6a3d', '#e2475f', '#8c5bd6', '#2fb5b8', '#6fae4a']; for (let i = 0; i < N; i++) { const arm = i % 3, k = Math.floor(i / 3) / (N / 3), a = k * 7.2 + arm * 2.094, r = .35 + k * 2.4, w = (.08 + k * .34), q = hash(i, 1, 2) - .5, q2 = hash(i, 5, 2) - .5; o.push([Math.cos(a) * r + q * w * 2, Math.sin(a) * r + q2 * w * 2, (hash(i, 9, 1) - .5) * .5 * (1 - k * .5), .1 + .09 * hash(i, 3, 3), pal[Math.floor(k * 5.99)]]); } return o; }
    };
    const cache = {}, shape = n => cache[n] ||= (() => {
      const b = F[n](), p = new Float32Array(N * 3), s = new Float32Array(N), c = new Float32Array(N * 3), ix = b.map((_, i) => i);
      for (let i = ix.length - 1; i > 0; i--) { const j = Math.floor(hash(i, 2, n.length) * (i + 1));[ix[i], ix[j]] = [ix[j], ix[i]]; }
      for (let i = 0; i < N; i++) { const q = b[ix[i]] || [0, 0, 0, 0, '#d9683a']; p.set(q.slice(0, 3), i * 3); s[i] = q[3]; C.set(q[4]); c.set([C.r, C.g, C.b], i * 3); }
      return { p, s, c };
    })();
    const cp = new Float32Array(N * 3), cs = new Float32Array(N), cc = new Float32Array(N * 3);
    let from, to, k = 1, name;
    mesh.instanceColor = new T.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    const write = () => {
      const m = mesh.instanceMatrix.array;
      for (let i = 0; i < N; i++) {
        const d = i / N * .45, e = ease(Math.min(1, Math.max(0, (k - d) / .55))), a = Math.sin(e * Math.PI) * 1.5, ca = Math.cos(a), sa = Math.sin(a), out = 1 + Math.sin(e * Math.PI) * .55, j = i * 3;
        const x = (from.p[j] + (to.p[j] - from.p[j]) * e) * out, y = from.p[j + 1] + (to.p[j + 1] - from.p[j + 1]) * e, z = (from.p[j + 2] + (to.p[j + 2] - from.p[j + 2]) * e) * out, s = from.s[i] + (to.s[i] - from.s[i]) * e, o = i * 16;
        cp[j] = x * ca - z * sa; cp[j + 1] = y; cp[j + 2] = x * sa + z * ca; cs[i] = s;
        m[o] = m[o + 5] = m[o + 10] = s; m[o + 12] = cp[j]; m[o + 13] = y; m[o + 14] = cp[j + 2]; m[o + 15] = 1;
        for (let q = 0; q < 3; q++) cc[j + q] = mesh.instanceColor.array[j + q] = from.c[j + q] + (to.c[j + q] - from.c[j + q]) * e;
      }
      mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    };
    const set = (n, now) => { if (n === name) return; from = name ? { p: cp.slice(), s: cs.slice(), c: cc.slice() } : shape(n); to = shape(n); name = n; k = now ? 1 : 0; write(); };
    // the vortex: blocks falling round the world
    const V = 300, ring = new T.InstancedMesh(box, std('#ffffff', { roughness: .7 }), V), rs = new T.Group(); rs.rotation.set(.42, 0, -.28); rs.add(ring); g.add(rs); ring.frustumCulled = false;
    for (let i = 0; i < V; i++) { const q = i / V, a = q * 19 + (i % 2) * Math.PI, r = 2.5 + q * 1.5 + (rnd() - .5) * .3; Q.setFromEuler(new T.Euler(rnd() * 3, rnd() * 3, 0)); M.compose(P.set(Math.cos(a) * r, (rnd() - .5) * .22, Math.sin(a) * r), Q, S.setScalar((.05 + rnd() * .1) * (1.1 - q * .4))); ring.setMatrixAt(i, M); ring.setColorAt(i, C.set(['#7cc55a', '#ecdcb4', '#c06be0', '#7f93b8', '#f2703a', '#ffc93a'][i % 6])); }
    set('planet', true); let rv = 1, back = 0, turn = 0, next = 0; const TRICKS = ['person', 'rocket', 'crate', 'swirl'];
    return { g, r: 2.45, poke() { set(TRICKS[next++ % 4]); back = 2.6; }, spin(t, dt, e) {
      const still = false; if (back > 0 && (back -= dt) <= 0) set('planet'); turn += dt * e * 5;
      if (k < 1) { k = still ? 1 : Math.min(1, k + dt / 1.5); write(); }
      const free = name === 'planet', want = name === 'planet' || name === 'swirl' ? 1 : 0; rv += (want - rv) * (still ? 1 : Math.min(1, dt * 3)); rs.scale.setScalar(.001 + rv);
      ring.rotation.y = -t * .22 - turn; mesh.rotation.y = free ? t * .12 : name === 'swirl' ? 0 : Math.sin(t * .35) * .22; mesh.rotation.z = name === 'swirl' ? -t * .15 : 0;
    } };
  }

  // ---------- VidSize: built in newworlds.js
  function vidsize() { const w = tideWorld(T, { std, glow }); return { g: w.g, r: w.r, poke: w.poke, spin: (t, dt, e) => w.step(t, dt, e) }; }

  // ---------- Ledger: built in newworlds.js
  function ledger() { const w = jellyWorld(T, { std, glow }); return { g: w.g, r: w.r, poke: w.poke, spin: (t, dt, e) => w.step(t, dt, e) }; }

  // ---------- Cueform: a world made of equaliser bars (it moves, it makes no sound)
  function cueform() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#4a66f5', 9.5, .6), body);
    body.add(new T.Mesh(new T.SphereGeometry(1.02, 40, 28), std('#1c2fa6', { roughness: .4 })));
    const N = 520, geo = new T.BoxGeometry(.085, 1, .085); geo.translate(0, .5, 0);
    const mesh = new T.InstancedMesh(geo, std('#ffffff', { roughness: .45, emissive: '#5a1a0c', emissiveIntensity: .28 }), N), b = []; mesh.frustumCulled = false;
    for (let i = 0; i < N; i++) { const d = fib(i, N); b.push([d, new T.Quaternion().setFromUnitVectors(new T.Vector3(0, 1, 0), d)]); mesh.setColorAt(i, C.set(['#e85a4f', '#f08a4b', '#e9b04a', '#f8d583', '#fff1cf'][Math.min(4, Math.floor((d.y + 1) * 2.5))])); } body.add(mesh);
    const pts = []; for (let i = 0; i < 160; i++) { const a = i / 160 * 2 * Math.PI; pts.push(new T.Vector3(Math.cos(a) * 2.55, Math.sin(a * 8) * .17, Math.sin(a) * 2.55)); }
    const wave = new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts, true), 320, .038, 8, true), std('#ffd59a', { roughness: .3, metalness: .2 })), tilt = new T.Group(); tilt.rotation.set(.38, 0, .3); tilt.add(wave); g.add(tilt);
    const gem = new T.Mesh(new T.OctahedronGeometry(.17), std('#fff0d2', { roughness: .2 })); tilt.add(gem);
    let beat = 0; return { g, r: 2.35, poke() {}, spin(t, dt, e) {
      beat += dt * (1 + e * 3);
      for (let i = 0; i < N; i++) { const d = b[i][0], w = Math.sin(d.y * 7 - beat * 2.1) * .5 + Math.sin(d.x * 5 + beat * 1.6) * .3 + Math.sin(d.z * 9 + beat * 2.7) * .2, h = .16 + Math.pow(Math.max(0, w * .5 + .5), 2.2) * (.95 + e * 1.15); mesh.setMatrixAt(i, M.compose(P.copy(d), b[i][1], S.set(1, h, 1))); } mesh.instanceMatrix.needsUpdate = true;
      body.rotation.y = t * .16; wave.rotation.y = beat * .3; wave.scale.y = 1 + e * 2.4; const a = t * .5; gem.position.set(Math.cos(a) * 2.55, 0, Math.sin(a) * 2.55); gem.rotation.y = t;
    } };
  }

  // ---------- Grabbit: built in newworlds.js
  function grabbit() { const w = riverWorld(T, { std, glow }); return { g: w.g, r: w.r, poke: w.poke, spin: (t, dt, e) => w.step(t, dt, e) }; }

  // ---------- Boxcar: a toy train that runs right round its own little globe
  function boxcar() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#5fd6ee', 8, .4), body);
    const R = 1.5, geo = new T.IcosahedronGeometry(R, 7), p = geo.attributes.position, cs = [];
    for (let i = 0; i < p.count; i += 3) {
      let n = 0, flat = 0;
      for (let j = 0; j < 3; j++) { P.fromBufferAttribute(p, i + j).normalize(); const f = Math.min(1, Math.max(0, (Math.abs(P.y) - .2) * 3)), v = fbm(P.x * 1.7 + 11, P.y * 1.7 + 2, P.z * 1.7 + 7); n += v / 3; flat += f / 3; P.multiplyScalar(R + (Math.max(.47, v) - .47) * 2.3 * f); p.setXYZ(i + j, P.x, P.y, P.z); }
      C.set(flat < .12 ? '#d9c08a' : n < .47 ? '#35b8d4' : n < .56 ? '#7cc348' : n < .63 ? '#5aa53a' : '#fff8e8'); for (let j = 0; j < 3; j++) cs.push(C.r, C.g, C.b);
    }
    geo.setAttribute('color', new T.Float32BufferAttribute(cs, 3)); geo.computeVertexNormals();
    body.add(new T.Mesh(geo, std('#ffffff', { vertexColors: true, flatShading: true, roughness: .8 }))); body.scale.setScalar(.92);
    for (const y of [-.13, .13]) { const rail = new T.Mesh(new T.TorusGeometry(R + .06, .025, 6, 90), std('#17303a', { metalness: .4, roughness: .35 })); rail.rotation.x = Math.PI / 2; rail.position.y = y; body.add(rail); }
    const ties = new T.InstancedMesh(new T.BoxGeometry(.05, .4, .09), std('#7a5230'), 54); for (let i = 0; i < 54; i++) { const a = i / 54 * Math.PI * 2; ties.setMatrixAt(i, M.compose(P.set(Math.cos(a) * (R + .02), 0, Math.sin(a) * (R + .02)), Q.setFromAxisAngle(S.set(0, 1, 0), -a), new T.Vector3(1, 1, 1))); } body.add(ties);
    // trees
    const cone = new T.ConeGeometry(.12, .34, 6); cone.translate(0, .17, 0); const trees = new T.InstancedMesh(cone, std('#2f7d3a', { flatShading: true }), 34);
    for (let i = 0, k = 0; k < 34; i++) { const d = fib((i * 37) % 200, 200); if (Math.abs(d.y) < .36 || (i > 400)) { if (i > 400) break; continue; } const v = fbm(d.x * 1.7 + 11, d.y * 1.7 + 2, d.z * 1.7 + 7); if (v < .48 && i < 380) continue; trees.setMatrixAt(k++, M.compose(P.copy(d).multiplyScalar(R + (Math.max(.47, v) - .47) * 2.3 - .02), Q.setFromUnitVectors(new T.Vector3(0, 1, 0), d), new T.Vector3().setScalar(.6 + rnd() * .5))); } body.add(trees);
    // Cars stand with their floor towards the globe: x is up, z is along the track
    const box = (w, h, d, c, x, y, z, o) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), std(c, o)); m.position.set(x, y, z); return m; };
    const wheels = (car, zs) => { for (const z of zs) for (const y of [-.2, .2]) { const w = new T.Mesh(new T.CylinderGeometry(.11, .11, .07, 14), std('#17303a')); w.position.set(.1, y, z); const h = new T.Mesh(new T.CylinderGeometry(.045, .045, .09, 10), std('#ffd166')); h.position.copy(w.position); car.add(w, h); } };
    const cars = [];
    const engine = new T.Group(); { const boiler = new T.Mesh(new T.CylinderGeometry(.19, .19, .46, 18), std('#e23a26', { roughness: .3 })); boiler.rotation.x = Math.PI / 2; boiler.position.set(.36, 0, .14); const nose = new T.Mesh(new T.CylinderGeometry(.2, .2, .05, 18), std('#ffd166', { roughness: .3 })); nose.rotation.x = Math.PI / 2; nose.position.set(.36, 0, .38);
      const stack = new T.Mesh(new T.CylinderGeometry(.1, .06, .26, 12), std('#17303a')); stack.rotation.z = -Math.PI / 2; stack.position.set(.64, 0, .24);
      engine.add(box(.1, .4, .8, '#17303a', .15, 0, 0), boiler, nose, stack, box(.5, .4, .28, '#24708c', .42, 0, -.24), box(.07, .5, .38, '#ffdf85', .69, 0, -.24)); wheels(engine, [-.24, .02, .26]); }
    cars.push(engine);
    const loads = [() => [box(.4, .05, .36, '#fff8e8', .54, -.06, .04), box(.26, .06, .28, '#24708c', .57, -.06, .04), box(.3, .05, .3, '#86c94f', .5, .09, -.05)], () => [box(.5, .12, .36, '#6b48c8', .56, 0, 0), box(.12, .14, .12, '#ffffff', .62, 0, 0)], () => [box(.42, .06, .4, '#ff7fb0', .54, 0, 0), (() => { const m = new T.Mesh(new T.CylinderGeometry(.13, .13, .08, 18), std('#17303a')); m.position.set(.58, 0, 0); return m; })()]];
    for (let i = 0; i < 3; i++) { const c = new T.Group(); c.add(box(.24, .42, .58, '#f7b430', .28, 0, 0), box(.07, .48, .64, '#ffdf85', .42, 0, 0), box(.24, .43, .04, '#d98c14', .28, 0, .13), box(.24, .43, .04, '#d98c14', .28, 0, -.13), ...loads[i]()); wheels(c, [-.18, .18]); cars.push(c); }
    const train = new T.Group(); body.add(train); const BIG = 1.4, GAP = .57; cars.forEach(c => train.add(c));
    const puffs = new T.InstancedMesh(new T.IcosahedronGeometry(.13, 1), std('#ffffff', { roughness: 1, emissive: '#8fb8c4', emissiveIntensity: .35 }), 10), puff = []; puffs.frustumCulled = false; for (let i = 0; i < 10; i++) { puff.push({ a: 0, r: 0, k: 1 }); } body.add(puffs); let pi = 0, pt = 0;
    body.rotation.set(.5, 0, -.24); let run = 0;
    return { g, r: 2.2, poke() {}, spin(t, dt, e) {
      const v = .42 + e * 4.2; run += dt * v; body.rotation.y = Math.sin(t * .23) * .5;
      cars.forEach((c, i) => { const a = -run + i * GAP + (i ? .04 : 0), hop = e * Math.abs(Math.sin(t * 13 + i * 1.1)) * .22, r = R + .08 + hop + Math.sin(t * 9 + i) * .006; c.position.set(Math.cos(a) * r, 0, Math.sin(a) * r); c.rotation.set(0, -a, Math.sin(t * 13 + i * 1.1) * e * .12); c.scale.set(BIG, BIG, -BIG); });
      pt -= dt * (1 + e * 3); if (pt < 0) { pt = .3; puff[pi++ % 10] = { a: -run - .2, r: R + 1.2, k: 0 }; }
      puff.forEach((q, i) => { q.k = Math.min(1, q.k + dt / 1.6); q.r += dt * .28; puffs.setMatrixAt(i, M.compose(P.set(Math.cos(q.a) * q.r, 0, Math.sin(q.a) * q.r), Q.identity(), S.setScalar(q.k >= 1 ? 0 : Math.sin(Math.sqrt(q.k) * Math.PI) * 1.35))); }); puffs.instanceMatrix.needsUpdate = true;
    } };
  }

  // ---------- Lastgig: the little house whose meter counts what goes through
  const FACE = Math.PI / 10;
  function lastgig() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#ffb27d', 8, .42), body); body.position.y = .12;
    const geo = new T.IcosahedronGeometry(1.5, 6), p = geo.attributes.position, cs = [];
    for (let i = 0; i < p.count; i += 3) { let n = 0; for (let j = 0; j < 3; j++) { P.fromBufferAttribute(p, i + j).normalize(); const v = fbm(P.x * 2 + 21, P.y * 2, P.z * 2 + 3); n += v / 3; P.multiplyScalar(1.4 + (v - .5) * .5); P.y = Math.min(P.y * .72, .62); p.setXYZ(i + j, P.x, P.y, P.z); } C.set(n < .46 ? '#4a3a58' : n < .54 ? '#6f4b66' : n < .6 ? '#a5646a' : '#e08a6a'); for (let j = 0; j < 3; j++) cs.push(C.r, C.g, C.b); }
    geo.setAttribute('color', new T.Float32BufferAttribute(cs, 3)); geo.computeVertexNormals(); const ground = new T.Mesh(geo, std('#ffffff', { vertexColors: true, flatShading: true, roughness: .85 })); ground.position.y = -1.35; body.add(ground);
    const box = (w, h, d, c, x, y, z, o) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), std(c, o)); m.position.set(x, y, z); return m; };
    const house = new T.Group(); body.add(house); house.position.y = -.74;
    house.add(box(1.9, 1.35, 1.2, '#fff0d2', 0, .67, 0), box(.12, 1.36, 1.22, '#7a3b2c', -.95, .67, 0), box(.12, 1.36, 1.22, '#7a3b2c', .95, .67, 0));
    const rs = new T.Shape([[-1.32, 0], [0, 1.08], [1.32, 0]].map(q => new T.Vector2(...q))), roof = new T.Group(), rg = new T.ExtrudeGeometry(rs, { depth: 1.4, bevelEnabled: true, bevelSize: .06, bevelThickness: .05, bevelSegments: 2 }); rg.translate(0, 0, -.7);
    roof.add(new T.Mesh(rg, std('#c8443c', { roughness: .5 })), box(.3, .8, .3, '#8f4a37', -.62, .72, -.1)); roof.position.y = 1.36; house.add(roof);
    // the meter: two drums with the digits 0 to 9
    house.add(box(1.56, .96, .14, '#10191f', 0, .68, .64, { roughness: .3 }));
    const drum = (bg, x) => { const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 160; const c = cv.getContext('2d', { willReadFrequently: true }); c.fillStyle = bg; c.fillRect(0, 0, 1280, 160); c.fillStyle = '#fff'; c.font = '700 150px "Instrument Sans",system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (let i = 0; i < 10; i++) { c.save(); c.translate(i * 128 + 64, 80); c.rotate(Math.PI / 2); c.fillText(i, 0, 8); c.restore(); }
      const tx = new T.CanvasTexture(cv); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; const m = new T.Mesh(new T.CylinderGeometry(.62, .62, .62, 40, 1, true), std('#ffffff', { map: tx, roughness: .35 })); const lie = new T.Group(); lie.rotation.z = Math.PI / 2; lie.add(m); const w = new T.Group(); w.position.set(x, .68, .52); w.add(lie); w.scale.set(1, .74, .4); house.add(w); return m; };
    const d0 = drum('#2a3a43', -.35), d1 = drum('#e23a26', .35);
    const M1 = 24, bits = new T.InstancedMesh(new T.BoxGeometry(.13, .13, .13), std('#ffd9a0', { emissive: '#ff9a4a', emissiveIntensity: .7 }), M1); bits.frustumCulled = false; body.add(bits);
    const sun = new T.Mesh(new T.SphereGeometry(.24, 20, 14), std('#ffd9a0', { emissive: '#ffb060', emissiveIntensity: .8 })); body.add(sun);
    body.rotation.x = .16; let count = 1, flow = 0;
    // which digit faces out: a tenth of a turn each
    const face = n => (9 - n) / 10 * Math.PI * 2 + FACE;
    return { g, r: 2.25, poke() { count = Math.floor(count) + 1; }, spin(t, dt, e) {
      count += dt * (.12 + e * 7); flow += dt * (.16 + e * .9);
      const step = n => { const f = n % 1; return Math.floor(n) + (f < .7 ? 0 : (f - .7) / .3); }; // rests on a digit, then rolls
      d1.rotation.y = face(e > .05 ? count : step(count)); d0.rotation.y = face(Math.floor(count / 10) + Math.max(0, step(count) % 10 - 9));
      roof.position.y = 1.36 + e * .5 * Math.abs(Math.sin(t * 8)); roof.rotation.z = Math.sin(t * 11) * e * .12;
      body.rotation.y = Math.sin(t * .4) * .42; house.scale.set(1 + e * .05, 1 - e * .08 * Math.abs(Math.cos(t * 8)), 1 + e * .05);
      const a = t * .35; sun.position.set(Math.cos(a) * 2.1, .5 + Math.sin(a) * .5, Math.sin(a) * 2.1);
      // what the house uses comes in through the chimney
      for (let i = 0; i < M1; i++) { const k = (flow + i / M1) % 1, r = (1 - k) * 2.1, q = i * 2.4 + k * 5; P.set(-.62 * Math.min(1, k * 1.2) + Math.cos(q) * r * .8, 2.35 - k * .75 + (1 - k) * .5 * Math.sin(i), -.1 * k + Math.sin(q) * r * .7); Q.setFromEuler(new T.Euler(t + i, t * .7 + i, 0)); bits.setMatrixAt(i, M.compose(P, Q, S.setScalar(Math.sin(Math.min(1, k * 1.02) * Math.PI) * .95))); } bits.instanceMatrix.needsUpdate = true;
    } };
  }

  // ---------- Sleeve: a deck of day cards, the front one going to the back
  function sleeve() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#ff9fb9', 8.5, .34), body);
    const W = 3.2, H = 2.3, CARDS = [['#ff9fb9', '24'], ['#f5b52c', '23'], ['#0f6f6c', '21'], ['#f7e0b5', '17'], ['#2a44d8', '12']];
    const TILT = [-.055, .05, -.03, .065, -.045], SKY = ['#8fd0ee', '#ffc48a', '#b9a4ee', '#9fe0cf', '#ffd2df', '#7fb6ff'], LAND = ['#2f7d5a', '#8a4f6d', '#35507a', '#c2703d', '#4c7a35', '#5a4a8a'];
    const round = (w, h, r) => { const s = new T.Shape(), x = w / 2, y = h / 2; s.moveTo(-x + r, -y); s.lineTo(x - r, -y); s.quadraticCurveTo(x, -y, x, -y + r); s.lineTo(x, y - r); s.quadraticCurveTo(x, y, x - r, y); s.lineTo(-x + r, y); s.quadraticCurveTo(-x, y, -x, y - r); s.lineTo(-x, -y + r); s.quadraticCurveTo(-x, -y, -x + r, -y); return s; };
    const slab = new T.ExtrudeGeometry(round(W, H, .24), { depth: .07, bevelEnabled: false, curveSegments: 8 }); slab.translate(0, 0, -.07);
    const flat = new T.ShapeGeometry(round(W - .16, H - .16, .18), 8), uv = flat.attributes.uv, at = flat.attributes.position;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, at.getX(i) / (W - .16) + .5, at.getY(i) / (H - .16) + .5);
    const face = (i, [color, day]) => {
      const cv = document.createElement('canvas'); cv.width = 512; cv.height = 362; const c = cv.getContext('2d', { willReadFrequently: true }), ink = i === 2 || i === 4 ? '#fff5e0' : '#1a1206';
      c.fillStyle = color; c.fillRect(0, 0, 512, 362); c.fillStyle = ink; c.font = '400 150px "League Gothic",Impact,sans-serif'; c.textBaseline = 'top'; c.fillText(day, 28, 26); c.fillRect(190, 112, 90, 18);
      for (let k = 0; k < 6; k++) {
        const x = 26 + k % 3 * 156, y = 180 + Math.floor(k / 3) * 86, n = (i + k) % 6;
        c.save(); c.beginPath(); c.rect(x, y, 148, 78); c.clip(); c.fillStyle = SKY[n]; c.fillRect(x, y, 148, 78);
        c.fillStyle = '#fff2c4'; c.beginPath(); c.arc(x + 30 + n * 16, y + 24, 11, 0, 7); c.fill();
        c.fillStyle = LAND[n]; for (const [dx, r] of [[34, 40], [112, 52]]) { c.beginPath(); c.arc(x + dx, y + 92, r, 0, 7); c.fill(); } c.restore();
      }
      const tx = new T.CanvasTexture(cv); tx.colorSpace = T.SRGBColorSpace; tx.anisotropy = 4; return tx;
    };
    const cards = CARDS.map((card, i) => {
      const hold = new T.Group(), m = std('#ffffff', { map: face(i, card), roughness: .5 }), front = new T.Mesh(flat, m); front.position.z = .005;
      hold.add(new T.Mesh(slab, std('#161210')), front); body.add(hold); return hold;
    });
    let clock = 0;
    const smooth = k => { const x = Math.min(1, Math.max(0, (k - .3) / .7)); return x * x * (3 - 2 * x); };
    return { g, r: 2.3, poke() {}, spin(t, dt, e) {
      clock += dt * (1.15 + e * 5);
      const c = .3 * clock, n = cards.length;
      cards.forEach((card, i) => {
        const s = ((i - Math.floor(c) - smooth(c % 1)) % n + n) % n, back = s > n - 1 ? s - (n - 1) : 0, out = Math.sin(back * Math.PI), fan = -(s - 2) * .17 * e;
        const x = 2.1 * out, y = -1 + .52 * s + .3 * out + 2.6, cos = Math.cos(fan), sin = Math.sin(fan);
        // the fan turns the deck about a point well below it, like a hand of cards
        card.position.set(x * cos - y * sin, x * sin + y * cos - 2.6, .5 - .24 * s);
        card.rotation.z = TILT[i] - .35 * out + fan;
      });
      body.rotation.set(-.08, Math.sin(.3 * clock) * .22 - .06, 0);
    } };
  }

  const make = { vortexmc: vortex, ledger, cueform, grabbit, vidsize, boxcar, lastgig, sleeve }, worlds = {};
  for (const [id, f] of Object.entries(make)) { look = { sat: { value: 1 }, bri: { value: 1 }, flash: { value: 0 } }; const w = f(); w.look = look; worlds[id] = w; }
  return { worlds, glow, plain: (c, o) => new T.MeshStandardMaterial({ color: c, roughness: .5, ...o }) };
}
