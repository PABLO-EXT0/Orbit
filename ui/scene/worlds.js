/* The seven worlds, one per app. The first five are the live ones from vortexmc.space (universe/js/universe.js),
   Boxcar and Lastgig are new. Each world has:
     g      the group to place, r its radius
     spin(t, dt, e)  one frame; e is 0 at rest and 1 at the height of its trick
     poke() starts the trick
     look   { sat, bri, flash } uniforms: a world that is not installed is asleep, so paler and darker */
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

  const gc = document.createElement('canvas'); gc.width = gc.height = 128; const g2 = gc.getContext('2d'), gr = g2.createRadialGradient(64, 64, 8, 64, 64, 64);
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

  // ---------- VidSize: loose frames that pack down around a play button
  function vidsize() {
    const g = new T.Group(), body = new T.Group(); g.add(glow('#ffc24a', 9, .32), body);
    const N = 1050, geo = new T.BoxGeometry(.2, .1125, .03), mesh = new T.InstancedMesh(geo, std('#ffffff', { roughness: .32, metalness: .25 }), N);
    mesh.frustumCulled = false; const t0 = [], up = new T.Vector3(0, 0, 1);
    const tones = { image(d, i) { const n = fbm(d.x * 2 + 4, d.y * 3, d.z * 2), y = d.y + (n - .5) * .9; return y > .62 ? '#1d4a80' : y > .36 ? '#54508a' : y > .16 ? '#c05a55' : y > -.04 ? '#e8663c' : y > -.24 ? '#ffc766' : y > -.46 ? '#b8433a' : y > -.7 ? '#6d2440' : '#2b1230'; } };
    for (let i = 0, k = 0; k < N; i++) { const d = fib(i, 1140); if (d.z > .84) { if (i > 1139) break; continue; } if (i >= 1140) break; Q.setFromUnitVectors(up, d); const q = Q.clone().multiply(new T.Quaternion().setFromAxisAngle(up, Math.atan2(d.x, d.z) * 0)); t0.push({ d, q, r: 1.55 + Math.pow(rnd(), .7) * 1.35, h: rnd(), c: col(tones.image(d, i)) }); k++; }
    mesh.count = t0.length; t0.forEach((o, i) => mesh.setColorAt(i, o.c)); body.add(mesh);
    const tri = new T.Shape(); tri.moveTo(-.42, .62); tri.quadraticCurveTo(-.5, .66, -.5, .54); tri.lineTo(-.5, -.54); tri.quadraticCurveTo(-.5, -.66, -.42, -.62); tri.lineTo(.62, -.07); tri.quadraticCurveTo(.72, 0, .62, .07); tri.closePath();
    const play = new T.Mesh(new T.ExtrudeGeometry(tri, { depth: .22, bevelEnabled: true, bevelSize: .04, bevelThickness: .05, bevelSegments: 3 }), std('#f2c752', { emissive: '#8a5d0c', emissiveIntensity: .55, roughness: .28, metalness: .35 })); play.position.z = .93; play.scale.setScalar(.8); body.add(play);
    const core = new T.Mesh(new T.SphereGeometry(.98, 40, 28), std('#0a0c11', { roughness: .25, metalness: .4 })); body.add(core);
    const wire = (c, o) => new T.Mesh(new T.TorusGeometry(1, .006, 6, 140), new T.MeshBasicMaterial({ color: c, transparent: true, opacity: o, fog: false }));
    const was = wire('#f3d98b', .55), now = wire('#fff0c2', .95); was.scale.setScalar(2.9); g.add(was, now);
    let c = .2, goal = null;
    const put = t => { for (let i = 0; i < t0.length; i++) { const o = t0[i], k = Math.min(1, Math.max(0, c * 1.25 - o.h * .25)), e = 1 - (1 - k) * (1 - k), r = o.r + (1.06 + o.h * .05 - o.r) * e; M.compose(P.copy(o.d).multiplyScalar(r), o.q, S.setScalar(.78 - .14 * e + .2 * o.h * (1 - e))); mesh.setMatrixAt(i, M); } mesh.instanceMatrix.needsUpdate = true; };
    put(0);
    return { g, r: 2.55, poke() {}, spin(t, dt, e) {
      goal = e > .12 ? 1 : null; body.scale.set(1 + e * .16, 1 - e * .34, 1 + e * .16);
      const want = goal ?? .5 + Math.sin(t * .7) * .48, f = Math.min(1, dt * (goal ? 9 : 4.5)); if (Math.abs(want - c) > .0005) { c += (want - c) * f; put(t); }
      now.scale.setScalar(3 - 1.72 * c); body.rotation.y = Math.sin(t * .4) * .3; body.rotation.x = Math.sin(t * .31) * .12; was.rotation.z = t * .1;
    } };
  }

  // ---------- Ledger: a daylight clock that shows your real local time
  function ledger() {
    const g = new T.Group(); g.add(glow('#fff3da', 8, .4));
    const ball = new T.Mesh(new T.SphereGeometry(1.12, 56, 40), std('#fbf5e9', { roughness: .35 })); g.add(ball);
    const mk = new T.Shape([[-.46, .02], [-.33, .15], [-.12, -.06], [.36, .42], [.49, .29], [-.12, -.32]].map(p => new T.Vector2(...p)));
    const check = new T.Mesh(new T.ExtrudeGeometry(mk, { depth: .16, bevelEnabled: true, bevelSize: .025, bevelThickness: .03, bevelSegments: 2 }), std('#c08a2e', { roughness: .3, metalness: .3 })); check.position.set(0, -.04, 1.02); g.add(check);
    const ticks = new T.InstancedMesh(new T.BoxGeometry(.055, 1, .08), std('#ffffff', { roughness: .4 }), 60);
    for (let i = 0; i < 60; i++) { const a = -i / 60 * 2 * Math.PI, L = i % 5 ? .2 : .36; Q.setFromAxisAngle(P.set(0, 0, 1), a); ticks.setMatrixAt(i, M.compose(P.set(-Math.sin(a) * 1.72, Math.cos(a) * 1.72, 0), Q.clone(), S.set(1, L, 1))); } g.add(ticks);
    const arcs = [[2.12, '#2f5fa8', .72], [2.32, '#c4552f', .46], [2.52, '#4f7d4a', .85]].map(([r, c, f], i) => { const m = new T.Mesh(new T.TorusGeometry(r, .045, 10, 120, f * 2 * Math.PI), std(c, { roughness: .4 })); g.add(m); return m; });
    const moon = new T.Mesh(new T.SphereGeometry(.2, 24, 18), std('#c08a2e', { metalness: .3, roughness: .35 })); g.add(moon); let last = -1, a0 = 0, sweep = 0, flip = 0;
    return { g, r: 2.75, poke() { sweep = 1; flip = 1; }, spin(t, dt, e) {
      a0 += dt * (1 + e * 14); // an alarm: the hands race, the lights run round, the tick jumps
      if (sweep > 0) { sweep = Math.max(0, sweep - dt / 1.5); const at = (1 - sweep) * 120; for (let i = 0; i < 60; i++) ticks.setColorAt(i, C.set((at - i + 120) % 60 < 16 ? '#ffdf7a' : '#3b3428')); ticks.instanceColor.needsUpdate = true; last = -1; }
      if (flip > 0) flip = Math.max(0, flip - dt / 1.1); const fk = 1 - flip; check.rotation.y = fk < 1 ? fk * fk * (3 - 2 * fk) * Math.PI * 2 : 0; check.position.z = 1.02 + Math.sin(fk * Math.PI) * 1.1; g.rotation.z = Math.sin(t * 46) * e * .07;
      const n = new Date(), m = n.getMinutes(); if (m !== last && !sweep) { last = m; for (let i = 0; i < 60; i++) ticks.setColorAt(i, C.set(i <= m ? '#e0a02a' : '#3b3428')); ticks.instanceColor.needsUpdate = true; }
      const h = -((n.getHours() % 12) + m / 60) / 12 * 2 * Math.PI; moon.position.set(-Math.sin(h) * 2.9, Math.cos(h) * 2.9, 0);
      arcs.forEach((a, i) => a.rotation.z = a0 * (.1 + i * .05) * (i % 2 ? -1 : 1)); g.children[1].rotation.y = t * .1;
      g.userData.sway = Math.sin(t * .35) * .4;
    } };
  }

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

  // ---------- Grabbit: eight connections pulling pieces down to one spot
  function grabbit() {
    const g = new T.Group(); g.add(glow('#ff9dba', 9, .4)); const body = new T.Group(); body.position.y = -.55; g.add(body);
    const geo = new T.IcosahedronGeometry(1.45, 9), p = geo.attributes.position, cs = [];
    for (let i = 0; i < p.count; i += 3) { let hh = 0; for (let j = 0; j < 3; j++) { P.fromBufferAttribute(p, i + j).normalize(); const pole = Math.max(0, P.y - .8) * 5, n = Math.max(.46, fbm(P.x * 2 + 5, P.y * 2, P.z * 2 + 2)); hh += n / 3; P.multiplyScalar(1.45 + (n - .46) * 1.5 * (1 - Math.min(1, pole))); p.setXYZ(i + j, P.x, P.y, P.z); } C.set(hh < .47 ? '#7d2348' : hh < .55 ? '#d2557f' : hh < .63 ? '#ff9fb9' : '#fff0ea'); for (let j = 0; j < 3; j++) cs.push(C.r, C.g, C.b); }
    geo.setAttribute('color', new T.Float32BufferAttribute(cs, 3)); geo.computeVertexNormals(); const ball = new T.Mesh(geo, std('#ffffff', { vertexColors: true, flatShading: true, roughness: .7 })); body.add(ball);
    const tray = new T.Mesh(new T.TorusGeometry(.62, .09, 12, 60), std('#1d1016', { roughness: .4 })); tray.rotation.x = Math.PI / 2; tray.position.y = 1.42; body.add(tray);
    const s = new T.Shape([[-.17, .75], [.17, .75], [.17, .12], [.46, .12], [0, -.42], [-.46, .12], [-.17, .12]].map(q => new T.Vector2(...q)));
    const ag = new T.ExtrudeGeometry(s, { depth: .22, bevelEnabled: true, bevelSize: .03, bevelThickness: .03, bevelSegments: 2 }); ag.translate(0, 0, -.11); const arrow = new T.Mesh(ag, std('#efb63f', { emissive: '#7a4d08', emissiveIntensity: .4, roughness: .35 })); body.add(arrow);
    const curves = [], line = std('#5a2038', { emissive: '#ff9fb9', emissiveIntensity: .35 });
    for (let i = 0; i < 8; i++) { const a = i / 8 * 2 * Math.PI + .2, c = new T.CubicBezierCurve3(new T.Vector3(Math.cos(a) * 3.3, 1.9 + (i % 3) * .5, Math.sin(a) * 3.3), new T.Vector3(Math.cos(a) * 1.9, 3.1, Math.sin(a) * 1.9), new T.Vector3(Math.cos(a) * .55, 3, Math.sin(a) * .55), new T.Vector3(Math.cos(a) * .42, 1.42, Math.sin(a) * .42)); curves.push(c); body.add(new T.Mesh(new T.TubeGeometry(c, 40, .012, 5), line)); }
    const pk = new T.InstancedMesh(new T.BoxGeometry(.13, .13, .13), std('#efb63f', { emissive: '#8a5a10', emissiveIntensity: .5 }), 64); pk.frustumCulled = false; body.add(pk);
    let fall = 0; return { g, r: 2.4, poke() {}, spin(t, dt, e) {
      fall += dt * (1 + e * 9);
      for (let i = 0; i < 64; i++) { const c = curves[i % 8], k = (fall * (.1 + (i % 8) * .008) + i / 64 * 1.0 + (i % 5) * .13) % 1; c.getPoint(k, P); Q.setFromEuler(new T.Euler(t + i, t * .7 + i, 0)); pk.setMatrixAt(i, M.compose(P.clone(), Q, S.setScalar(.5 + .7 * Math.sin(k * Math.PI)))); } pk.instanceMatrix.needsUpdate = true;
      arrow.position.y = 2.15 + Math.sin(t * 1.7) * .13 - Math.abs(Math.sin(t * 9)) * e * .7; ball.scale.set(1 + e * .1, 1 - e * .14 * Math.abs(Math.sin(t * 9)), 1 + e * .1); arrow.rotation.y = Math.sin(t * .5) * .6; ball.rotation.y = t * .1;
    } };
  }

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
    const drum = (bg, x) => { const cv = document.createElement('canvas'); cv.width = 1280; cv.height = 160; const c = cv.getContext('2d'); c.fillStyle = bg; c.fillRect(0, 0, 1280, 160); c.fillStyle = '#fff'; c.font = '700 150px "Instrument Sans",system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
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

  const make = { vortexmc: vortex, ledger, cueform, grabbit, vidsize, boxcar, lastgig }, worlds = {};
  for (const [id, f] of Object.entries(make)) { look = { sat: { value: 1 }, bri: { value: 1 }, flash: { value: 0 } }; const w = f(); w.look = look; worlds[id] = w; }
  return { worlds, glow, plain: (c, o) => new T.MeshStandardMaterial({ color: c, roughness: .5, ...o }) };
}
