// From the website (universe/js/newworlds.js). Orbit draws them small and seven at once, so it uses fewer
// segments and instances the floats and bubbles.
// The worlds of the three redesigned apps, shared by the map (universe.js) and the Orbit page (planets.js):
// VidSize "Tide" (a tank of water), Grabbit "River" (rivers of ink) and Ledger "Jelly" (soft gel).
// Every builder takes (T, kit), where kit = { std(color, options) -> material, glow(color, size, opacity) -> sprite },
// and returns { g, r, step(t, dt, e), poke() }. e is 0 at rest and 1 at the height of a trick.

/* ---------- gel digits (Ledger) ---------- */
// Each glyph is a list of strokes on a 4 x 7 grid, drawn as round tubes with round ends.
const GLYPHS = {
  0: [[[2, 7], [.2, 6], [0, 3.5], [.2, 1], [2, 0], [3.8, 1], [4, 3.5], [3.8, 6], [2, 7]]],
  1: [[[.8, 5.6], [2.4, 7], [2.4, 0]]],
  2: [[[.2, 5.6], [2, 7], [3.8, 5.6], [3.2, 3.6], [.2, 0], [4, 0]]],
  3: [[[.3, 6.2], [2.2, 7], [3.8, 5.5], [3, 4], [1.5, 3.7]], [[1.5, 3.7], [3.2, 3.4], [4, 1.8], [2.2, 0], [.2, .8]]],
  4: [[[3, 0], [3, 7], [0, 2.2], [4, 2.2]]],
  5: [[[3.6, 7], [.6, 7], [.4, 3.8], [2.4, 4.4], [4, 2.4], [2.4, 0], [.2, .7]]],
  6: [[[3.2, 7], [1, 5], [.2, 2.4], [1.8, 0], [3.8, 1.4], [3.4, 3.8], [1.6, 4], [.3, 2.6]]],
  7: [[[0, 7], [4, 7], [1.4, 0]]],
  8: [[[2, 3.7], [.5, 5], [1, 6.7], [2, 7], [3, 6.7], [3.5, 5], [2, 3.7], [.2, 2.2], [.8, .4], [2, 0], [3.2, .4], [3.8, 2.2], [2, 3.7]]],
  9: [[[3.7, 4.4], [2.4, 3], [.6, 3.2], [.2, 5.6], [2, 7], [3.8, 5.8], [3.6, 3], [1.2, 0]]],
  '/': [[[.4, 0], [3.6, 7]]],
  ',': [[[1, .3], [.4, -1.4]]],
  ':': [[[1, 2], [1, 2.05]], [[1, 5], [1, 5.05]]]
};
const WIDE = { ':': 2, ',': 1.6, 1: 3.4 };

// A group holding `text` written in gel, `h` units tall, centred on its own origin. Every glyph is its own child, so it can wobble.
export function gelText(T, text, material, h, thick = .1) {
  const g = new T.Group(), u = h / 7, r = h * thick, gap = 1.5;
  let x = 0;
  for (const ch of String(text)) {
    const strokes = GLYPHS[ch]; if (!strokes) continue;
    const w = WIDE[ch] ?? 4, one = new T.Group();
    for (const s of strokes) {
      const pts = s.map(([a, b]) => new T.Vector3((a - w / 2) * u, (b - 3.5) * u, 0));
      const curve = pts.length > 2 ? new T.CatmullRomCurve3(pts, false, 'catmullrom', .22) : new T.LineCurve3(pts[0], pts[1]);
      const tube = new T.Mesh(new T.TubeGeometry(curve, pts.length > 2 ? pts.length * 6 : 2, r, 8), material);
      tube.castShadow = true; one.add(tube);
      for (const end of [pts[0], pts[pts.length - 1]]) { const cap = new T.Mesh(new T.SphereGeometry(r, 8, 6), material); cap.position.copy(end); one.add(cap); }
    }
    one.position.x = (x + w / 2) * u; g.add(one); x += w + gap;
  }
  const half = (x - gap) * u / 2;
  g.children.forEach(c => c.position.x -= half);
  g.userData.width = half * 2;
  return g;
}

/* ---------- Ledger: the app's own inks, by the part of the day (app/src/main/assets/jelly/skins.js) ---------- */
export const HOURS = {
  morning: { alarms: ['#ff5410', '#ffb03a'], routine: ['#f5186f', '#ff8fa8'], money: ['#0fae5a', '#b8f05a'], timer: ['#1f6bff', '#5ad4ff'], ground: '#ffcdb2' },
  day: { alarms: ['#ff4e0c', '#ffb83e'], routine: ['#f01069', '#ff94a4'], money: ['#07a052', '#bff04e'], timer: ['#175ffa', '#5edcff'], ground: '#ffb184' },
  evening: { alarms: ['#ff7114', '#ffd056'], routine: ['#ff4288', '#ffb3a6'], money: ['#26cb70', '#e2ff6a'], timer: ['#4391ff', '#8bf0ff'], ground: '#a82e08' },
  night: { alarms: ['#ff5a10', '#ffb53c'], routine: ['#fa2074', '#ff8ca6'], money: ['#10b45e', '#bdf556'], timer: ['#2673ff', '#66deff'], ground: '#1c0a03' }
};
export const partOfDay = (h = new Date().getHours()) => h >= 5 && h < 11 ? 'morning' : h >= 11 && h < 18 ? 'day' : h >= 18 && h < 22 ? 'evening' : 'night';
export const clockText = (n = new Date()) => `${n.getHours() % 12 || 12}:${String(n.getMinutes()).padStart(2, '0')}`;

/* ---------- Grabbit: the site inks (design/tokens.md), pale, light, full, deep ---------- */
export const INKS = [
  ['#ffe7ae', '#ffd05c', '#ffb60a', '#ee8a00'], // marigold
  ['#e3cbf4', '#b983e0', '#8a2bc2', '#601a97'], // plum
  ['#bdebdb', '#5ccba8', '#00a37a', '#007a62'], // jade
  ['#ffd2c4', '#ff9a7d', '#ff5a3c', '#db2d2a'], // coral
  ['#c9d3ff', '#7f97ff', '#2547f4', '#1428c4']  // cobalt
];
// Stripes of one ink that run along a river. Scroll map.offset.x to make it flow.
export function inkTexture(T, [pale, light, full, deep]) {
  const c = document.createElement('canvas'); c.width = 256; c.height = 64;
  const x = c.getContext('2d', { willReadFrequently: true }); x.fillStyle = full; x.fillRect(0, 0, 256, 64);
  const band = (color, y, h, amp, phase) => {
    x.fillStyle = color; x.beginPath();
    for (let i = 0; i <= 256; i += 8) x.lineTo(i, y + Math.sin(i / 256 * Math.PI * 4 + phase) * amp);
    for (let i = 256; i >= 0; i -= 8) x.lineTo(i, y + h + Math.sin(i / 256 * Math.PI * 2 + phase) * amp);
    x.fill();
  };
  band(deep, 44, 15, 5, 1); band(light, 10, 12, 6, 0); band(pale, 26, 4, 7, 2.4);
  const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.wrapS = T.RepeatWrapping; t.anisotropy = 8;
  return t;
}
// A flat ribbon along a curve. width(k) is its width at k in 0..1; it lies across `up`.
export function ribbon(T, curve, width, seg = 80, repeat = 3, up = null) {
  const pos = [], uv = [], nor = [], idx = [], side = new T.Vector3(), tan = new T.Vector3(), p = new T.Vector3(), away = new T.Vector3();
  for (let i = 0; i <= seg; i++) {
    const k = i / seg; curve.getPointAt(k, p); curve.getTangentAt(k, tan);
    away.copy(up || p).normalize(); side.crossVectors(tan, away).normalize();
    const w = width(k) / 2;
    for (const s of [-1, 1]) { pos.push(p.x + side.x * w * s, p.y + side.y * w * s, p.z + side.z * w * s); uv.push(k * repeat, s > 0 ? 1 : 0); nor.push(away.x, away.y, away.z); }
    if (i < seg) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3)); g.setIndex(idx);
  return g;
}

/* ---------- VidSize: a glass world half full of the video ---------- */
export function tideWorld(T, { std, glow }) {
  const g = new T.Group(), body = new T.Group(), R = 1.9; g.add(glow('#3fb8a8', 9, .3), body);
  // The film inside the water: the same evening landscape as on VidSize's page, painted round the ball.
  const c = document.createElement('canvas'); c.width = 512; c.height = 256;
  const x = c.getContext('2d', { willReadFrequently: true }), sky = x.createLinearGradient(0, 0, 0, 256);
  sky.addColorStop(0, '#1d5a66'); sky.addColorStop(.42, '#3f8f86'); sky.addColorStop(.6, '#e0a066');
  x.fillStyle = sky; x.fillRect(0, 0, 512, 256);
  x.fillStyle = '#fff2c4'; for (const at of [130, 386]) { x.beginPath(); x.arc(at, 108, 20, 0, 7); x.fill(); }
  const hill = (color, y, a, n, p) => {
    x.fillStyle = color; x.beginPath(); x.moveTo(0, 256);
    for (let i = 0; i <= 512; i += 4) x.lineTo(i, y + Math.sin(i / 512 * Math.PI * 2 * n + p) * a + Math.sin(i / 512 * Math.PI * 2 * n * 3 + p) * a * .3);
    x.lineTo(512, 256); x.fill();
  };
  hill('#8a5f58', 142, 12, 4, 1); hill('#55475c', 162, 11, 5, 3); hill('#1f4a50', 188, 9, 3, .4); hill('#123238', 214, 7, 6, 2);
  const film = new T.CanvasTexture(c); film.colorSpace = T.SRGBColorSpace; film.wrapS = T.RepeatWrapping;
  // Everything above the waterline is cut away in the shader, so the level can move freely.
  const level = { value: .2 }, clock = { value: 0 };
  const water = std('#ffffff', { map: film, emissive: '#ffffff', emissiveMap: film, emissiveIntensity: .42, roughness: .2, side: T.DoubleSide });
  const worn = water.onBeforeCompile;
  water.onBeforeCompile = (s, gl) => {
    worn?.call(water, s, gl); s.uniforms.uLevel = level; s.uniforms.uTime = clock;
    s.vertexShader = 'varying vec3 vAt;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvAt = position;');
    s.fragmentShader = 'uniform float uLevel,uTime;varying vec3 vAt;\n' + s.fragmentShader.replace('void main() {', 'void main() {\nif (vAt.y > uLevel + sin(vAt.x * 3.1 + uTime * 1.7) * .06 + sin(vAt.z * 4. + uTime * 1.2) * .04) discard;');
  };
  water.customProgramCacheKey = () => 'tide-water';
  const sea = new T.Mesh(new T.SphereGeometry(R, 48, 36), water); body.add(sea);
  const disc = new T.RingGeometry(0, 1, 40, 6); disc.rotateX(-Math.PI / 2);
  const top = new T.Mesh(disc, std('#bff0e6', { transparent: true, opacity: .72, roughness: .08, emissive: '#2f8f84', emissiveIntensity: .35, side: T.DoubleSide })); body.add(top);
  const base = Float32Array.from(disc.attributes.position.array);
  const glass = new T.Mesh(new T.SphereGeometry(R + .09, 40, 28), std('#dff7f2', { transparent: true, opacity: .13, roughness: .04, depthWrite: false })); body.add(glass);
  const rim = std('#bfe6e0', { roughness: .15, metalness: .3 });
  const band = new T.Mesh(new T.TorusGeometry(R + .1, .022, 6, 80), rim); body.add(band);
  const lip = new T.Mesh(new T.TorusGeometry(.62, .09, 12, 60), rim); lip.rotation.x = Math.PI / 2; lip.position.y = R - .02; body.add(lip);
  // The safe limit: red floats in a ring.
  const LIMIT = -.95, red = std('#ff4a2b', { roughness: .35, emissive: '#7a1605', emissiveIntensity: .5 });
  const rl = Math.sqrt(R * R - LIMIT * LIMIT) + .13, at = new T.Object3D();
  const floats = new T.InstancedMesh(new T.CapsuleGeometry(.07, .15, 3, 6), red, 26);
  for (let i = 0; i < 26; i++) { const a = i / 26 * Math.PI * 2; at.position.set(Math.cos(a) * rl, LIMIT, Math.sin(a) * rl); at.rotation.set(Math.PI / 2, 0, -a); at.updateMatrix(); floats.setMatrixAt(i, at.matrix); }
  body.add(floats);
  const bubble = std('#ffffff', { transparent: true, opacity: .6, roughness: .1, depthWrite: false });
  const bubbles = Array.from({ length: 14 }, (_, i) => ({ a: i * 2.4, r: .4 + (i % 5) * .32, k: (i * .137) % 1, size: .05 + (i % 3) * .022 }));
  const fizz = new T.InstancedMesh(new T.SphereGeometry(1, 8, 6), bubble, bubbles.length); fizz.frustumCulled = false; body.add(fizz);
  // The pale sun of the app goes round it like a moon.
  const moon = new T.Mesh(new T.SphereGeometry(.34, 24, 18), std('#f3e3ac', { emissive: '#b99a4c', emissiveIntensity: .7 })); g.add(moon);
  let now = .2, pull = 0;
  return {
    g, r: 2.5, poke() { pull = 2.4; },
    step(t, dt, e = 0) {
      pull = Math.max(0, pull - dt);
      const want = e > .12 || pull > 0 ? LIMIT : .35 + Math.sin(t * .55) * .75;
      now += (want - now) * Math.min(1, dt * 2.6);
      level.value = now; clock.value = t;
      const rr = Math.sqrt(Math.max(.02, R * R - now * now)), p = disc.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const bx = base[i * 3] * rr, bz = base[i * 3 + 2] * rr;
        p.setXYZ(i, bx, now + Math.sin(bx * 3.1 + t * 1.7) * .06 + Math.sin(bz * 4 + t * 1.2) * .04, bz);
      }
      p.needsUpdate = true;
      bubbles.forEach((u, i) => { const k = (u.k + t * .09) % 1, y = -R * .9 + k * (now + R * .9), room = Math.sqrt(Math.max(0, R * R - y * y)) * .85; at.position.set(Math.cos(u.a) * Math.min(u.r, room), y, Math.sin(u.a) * Math.min(u.r, room)); at.rotation.set(0, 0, 0); at.scale.setScalar(u.size); at.updateMatrix(); fizz.setMatrixAt(i, at.matrix); });
      fizz.instanceMatrix.needsUpdate = true;
      sea.rotation.y = t * .1; body.rotation.z = Math.sin(t * .4) * .08; body.rotation.x = .2 + Math.sin(t * .31) * .05;
      moon.position.set(Math.cos(t * .35) * 3, 1.1 + Math.sin(t * .7) * .25, Math.sin(t * .35) * 3);
    }
  };
}

/* ---------- Grabbit: an ink world with rivers running round it from their sources ---------- */
export function riverWorld(T, { std, glow }) {
  const g = new T.Group(), body = new T.Group(), R = 1.45; g.add(glow('#7f97ff', 9, .34), body);
  body.add(new T.Mesh(new T.SphereGeometry(R, 40, 28), std('#14142b', { roughness: .3, metalness: .15 })));
  const flows = [], drops = [];
  const V = (a, b, c) => new T.Vector3(a, b, c);
  INKS.forEach((ink, i) => {
    const map = inkTexture(T, ink);
    const mat = std('#ffffff', { map, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .5, roughness: .4, side: T.DoubleSide });
    // Each river goes once round the world on its own tilted circle, wandering as it goes.
    const tilt = new T.Euler(i * 1.27 + .3, i * 2.2, i * .71 - .5), pts = [];
    for (let k = 0; k < 20; k++) {
      const a = k / 20 * Math.PI * 2, lift = Math.sin(a * 3 + i * 2) * .2;
      pts.push(V(Math.cos(a), lift, Math.sin(a)).normalize().multiplyScalar(R + .045 + i * .012).applyEuler(tilt));
    }
    const loop = new T.CatmullRomCurve3(pts, true);
    body.add(new T.Mesh(ribbon(T, loop, k => .26 + Math.sin(k * Math.PI * 6 + i) * .09, 110, 5), mat));
    // and comes from a source out in space
    const from = V(Math.cos(i * 1.257 + .4) * 3.2, Math.sin(i * 2.1) * 1.3 + .3, Math.sin(i * 1.257 + .4) * 3.2);
    const to = pts.reduce((best, p) => p.distanceTo(from) < best.distanceTo(from) ? p : best, pts[0]);
    const feed = new T.CatmullRomCurve3([from, from.clone().lerp(to, .33).add(V(0, .55, 0)), from.clone().lerp(to, .7).multiplyScalar(1.12), to.clone()]);
    const tail = std('#ffffff', { map: map.clone(), emissive: '#ffffff', emissiveMap: map, emissiveIntensity: .5, side: T.DoubleSide });
    tail.emissiveMap = tail.map;
    body.add(new T.Mesh(ribbon(T, feed, k => .34 - k * .2, 40, 2, V(0, 1, .35)), tail));
    const source = new T.Mesh(new T.SphereGeometry(.21 + (i % 3) * .045, 16, 12), std(ink[2], { emissive: ink[2], emissiveIntensity: .45, roughness: .3 }));
    source.position.copy(from); body.add(source);
    flows.push(map, tail.map);
    // drops of ink carried down the river
    for (let d = 0; d < 3; d++) { const m = new T.Mesh(new T.SphereGeometry(.075, 8, 6), std(ink[0], { emissive: ink[1], emissiveIntensity: .7 })); body.add(m); drops.push({ m, feed, k: d / 3 + i * .11 }); }
  });
  const speed = 16; let run = 0, kick = 0;
  return {
    g, r: 2.55, poke() { kick = 2.2; },
    step(t, dt, e = 0) {
      kick = Math.max(0, kick - dt);
      run += dt * (1 + e * 6 + (kick > 0 ? 4 : 0));
      flows.forEach((m, i) => m.offset.x = -run * (.16 + (i % speed) * .008));
      for (const d of drops) { const k = (d.k + run * .22) % 1; d.feed.getPointAt(k, d.m.position); d.m.scale.setScalar(.4 + Math.sin(k * Math.PI)); }
      body.rotation.y = t * .11; body.rotation.x = Math.sin(t * .3) * .12;
    }
  };
}

/* ---------- Ledger: a gel world that wobbles, wearing the colours of the hour and telling the time ---------- */
export function jellyWorld(T, { std, glow }) {
  const g = new T.Group(), body = new T.Group(); g.add(glow('#ffb184', 9, .4), body);
  const gel = c => std(c, { roughness: .1, metalness: .08, emissive: c, emissiveIntensity: .24 });
  let part = partOfDay(), ink = HOURS[part];
  const geo = new T.SphereGeometry(1.5, 48, 36), still = Float32Array.from(geo.attributes.position.array);
  const skin = gel(ink.alarms[0]), ball = new T.Mesh(geo, skin); body.add(ball);
  // the light that pools in the lower half of a sweet
  const pool = new T.Mesh(new T.SphereGeometry(1.52, 40, 14, 0, Math.PI * 2, Math.PI * .66, Math.PI * .34), std(ink.alarms[1], { transparent: true, opacity: .55, emissive: ink.alarms[1], emissiveIntensity: .5, roughness: .2, depthWrite: false })); body.add(pool);
  const shine = std('#ffffff', { emissive: '#ffffff', emissiveIntensity: .8, transparent: true, opacity: .9 });
  const s1 = new T.Mesh(new T.SphereGeometry(.2, 20, 14), shine); s1.scale.set(1.7, .75, .35); s1.position.set(-.62, .88, 1.08); s1.rotation.z = .6; body.add(s1);
  const s2 = new T.Mesh(new T.SphereGeometry(.09, 14, 10), shine); s2.position.set(-.98, .5, 1.02); body.add(s2);
  // the time, in gel, standing in front
  const figure = gel('#fff3dc'); let face = null, shown = '';
  const holder = new T.Group(); holder.position.z = 1.9; g.add(holder);
  const tell = () => { const now = clockText(); if (now === shown) return; shown = now; holder.clear(); face?.traverse(o => o.geometry?.dispose()); face = gelText(T, now, figure, .95, .12); face.scale.setScalar(Math.min(1, 2.7 / face.userData.width)); holder.add(face); };
  // one drop for each of the four areas
  const drop = new T.LatheGeometry(Array.from({ length: 22 }, (_, i) => { const k = i / 21, a = k * Math.PI; return new T.Vector2(Math.max(.001, Math.sin(a) * (1 - k * .55) * .34), -Math.cos(a) * .3 + k * k * .28); }), 16);
  const drops = ['alarms', 'routine', 'money', 'timer'].map(area => { const m = new T.Mesh(drop, gel(ink[area][0])); m.userData.area = area; g.add(m); return m; });
  const ring = new T.Mesh(new T.TorusGeometry(2.55, .03, 6, 100), std(ink.ground, { roughness: .2, emissive: ink.ground, emissiveIntensity: .35 })); ring.rotation.x = Math.PI / 2 - .32; g.add(ring);
  let squash = 0, speed = 0, checked = 0;
  tell();
  return {
    g, r: 2.6, poke() { speed += 3.2; },
    step(t, dt, e = 0) {
      if (t - checked > 5 || t < checked) {
        checked = t; tell();
        const now = partOfDay();
        if (now !== part) { part = now; ink = HOURS[part]; skin.color.set(ink.alarms[0]); skin.emissive.set(ink.alarms[0]); drops.forEach(d => { d.material.color.set(ink[d.userData.area][0]); d.material.emissive.set(ink[d.userData.area][0]); }); }
      }
      // a spring, so a poke keeps the gel shaking for a moment
      speed += (-squash * 90 - speed * 4.5) * Math.min(.05, dt) + e * dt * 9 * Math.sin(t * 14);
      squash += speed * Math.min(.05, dt);
      const p = geo.attributes.position, amp = .045 + Math.abs(squash) * .25;
      for (let i = 0; i < p.count; i++) {
        const x = still[i * 3], y = still[i * 3 + 1], z = still[i * 3 + 2], w = 1 + Math.sin(y * 2.6 + t * 2.1) * amp + Math.sin(x * 3 - t * 1.6) * amp * .6;
        p.setXYZ(i, x * w, y * w, z * w);
      }
      p.needsUpdate = true; geo.computeVertexNormals();
      body.scale.set(1 + squash * .18, 1 - squash * .24, 1 + squash * .18);
      body.rotation.z = Math.sin(t * .5) * .05;
      face?.children.forEach((c, i) => { const k = Math.sin(t * 2.4 + i * .8) * .045; c.scale.set(1 - k, 1 + k, 1); });
      holder.position.y = -.1 + Math.sin(t * 1.1) * .07;
      drops.forEach((d, i) => { const a = t * .42 + i * Math.PI / 2; d.position.set(Math.cos(a) * 2.55, Math.sin(a) * .8 + Math.sin(t * 2 + i) * .1, Math.sin(a) * 2.4); d.scale.set(1, 1 + Math.sin(t * 2.6 + i * 2) * .1, 1); });
    }
  };
}
