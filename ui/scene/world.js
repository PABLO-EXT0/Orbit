/* Orbit's world, ported from the approved drawing: every app is an island in one ring over the city.
   Not installed: it sleeps in grey clay, and colour climbs it while it downloads. An update is a parcel on a
   parachute that comes down with the download and opens. Settings are back at the desk.
   This file only draws. What is on screen in words, and what a press does, is view.js and core.js. */
import { T, V, C, stage, Spring, halo, clamp, mix, smooth, add, slab, box, std, bas, rng, still } from './lib.js';
import { freshMat, lampLevel } from './vox.js';
import { THINGS, makeRoom } from './desk.js';
import { LANDS, LAMPS, plainLand } from './lands.js';
const PI = Math.PI, TAU = PI * 2, RAD = 37, UP = 9;
const SET = { vortexmc: [1, 0, 0, .5], cueform: [1.05, .02, -.1, -.1], boxcar: [1, .02, 0, .35], grabbit: [1.15, 0, -.5, .2], sleeve: [1.02, 2.35, 0, .3], underpass: [1.35, -.16, 0, .75], ledger: [1.15, .02, 0, .1], backseat: [1.35, -.12, .1, .3], vidsize: [1.02, -.02, -.1, .3], spool: [.98, .02, .1, .42], lastgig: [1, 0, -.45, .5], yardshift: [.62, .03, 0, .4] };
const FOG = { vortexmc: '#2a2458', cueform: '#2a2060', boxcar: '#173b58', grabbit: '#2f1c5c', sleeve: '#48203c', underpass: '#123f3c', ledger: '#4a1f22', backseat: '#1b3560', vidsize: '#0f3f4a', spool: '#432a22', lastgig: '#45212e', yardshift: '#33235c' };
/* Soft noise that repeats every 16 steps, five sizes of it added up: the shape of the clouds. */
function clouds() {
  const N = 512, P = 16, r = rng(9), d = new Uint8Array(N * N * 4), sum = new Float32Array(N * N);
  for (let o = 0, amp = .5; o < 5; o++, amp *= .5) {
    const n = P << o, g = Float32Array.from({ length: n * n }, r), s = n / N;
    for (let y = 0; y < N; y++) { const fy = y * s, j = Math.floor(fy), v = smooth(fy - j), a = j * n, b = (j + 1) % n * n; for (let x = 0; x < N; x++) { const fx = x * s, i = Math.floor(fx), u = smooth(fx - i), k = (i + 1) % n; sum[y * N + x] += amp * mix(mix(g[a + i], g[a + k], u), mix(g[b + i], g[b + k], u), v); } }
  }
  sum.forEach((v, i) => { d[i * 4] = v * 255; d[i * 4 + 3] = 255; });
  const t = new T.DataTexture(d, N, N); t.wrapS = t.wrapT = T.RepeatWrapping; t.magFilter = T.LinearFilter; t.minFilter = T.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true; return t;
}
/* An app from a newer list, which has no island of its own yet: a lamp of its colour on bare rock. */
const plainThing = (color) => [0, 0, 0, 5, .9, (g) => {
  const gem = add(g, new T.IcosahedronGeometry(.9, 0), std(color, .25, { emissive: color, emissiveIntensity: .3 }), 0, 1.4, 0), h = halo(color, 3.4, .3); h.position.y = 1.4; g.add(h);
  return (t) => { gem.rotation.y = t * .6; gem.position.y = 1.4 + Math.sin(t * 1.3) * .12; };
}];

/* ---- asleep: grey clay above a level, alive below it, with a bright line between them ---- */
function sleeper(u) {
  return (root) => root.traverse((q) => { for (const m of [q.material].flat()) { if (!m || m.isSpriteMaterial || m.clay) continue; m.clay = true; const was = m.onBeforeCompile, key = m.customProgramCacheKey.bind(m)();
    m.customProgramCacheKey = () => key + 'clay'; m.onBeforeCompile = (s, r) => { was?.call(m, s, r); Object.assign(s.uniforms, u);
      const f = 'float cl=dot(gl_FragColor.rgb,vec3(.3,.55,.15));cl=min(cl,.75);vec3 cy=vec3(.33,.3,.46)*(.16+cl*.95);';
      if (m.isShaderMaterial) { s.fragmentShader = 'uniform float cA;\n' + s.fragmentShader.replace(/}\s*$/, f + 'gl_FragColor.rgb=mix(cy,gl_FragColor.rgb,cA);}'); return; }
      s.vertexShader = 'varying vec3 vCl;\n' + s.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\nvCl=mvPosition.xyz;');
      s.fragmentShader = 'varying vec3 vCl;uniform vec4 cP;uniform vec4 cE;\n' + s.fragmentShader.replace('#include <opaque_fragment>', '#include <opaque_fragment>\n{' + f + 'float h=dot(cP.xyz,vCl)+cP.w;gl_FragColor.rgb=mix(gl_FragColor.rgb,cy,smoothstep(-.05,.1,h));gl_FragColor.rgb+=cE.rgb*exp(-abs(h)*cE.w);}'); }; m.needsUpdate = true; } });
}
function parcel(color) {
  const g = new T.Group(), b = new T.Group(), ch = new T.Group(), con = new T.Group(); g.add(b, ch, con); const card = std('#c58a50', .75), rib = std(color, .5); add(b, slab(1.15, .95, 1.15, .08, .04), card); add(b, box(1.17, .97, .2), rib); add(b, box(.2, .97, 1.19), rib);
  for (const s of [-1, 1]) { const k = add(b, slab(.42, .26, .12, .1, .04), rib, s * .22, .58, 0); k.rotation.z = s * .45; }
  const geo = new T.SphereGeometry(1.75, 24, 8, 0, TAU, 0, PI * .43).toNonIndexed(), p = geo.attributes.position, col = [], a = C(color), w = C('#fff0dc'); geo.computeVertexNormals(); for (let i = 0; i < p.count; i += 3) { const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3, z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3, c = Math.floor((Math.atan2(z, x) / TAU + .5) * 8) % 2 ? a : w; for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b); } geo.setAttribute('color', new T.Float32BufferAttribute(col, 3));
  add(ch, geo, new T.MeshStandardMaterial({ vertexColors: true, side: T.DoubleSide, roughness: .8 }), 0, 1.75, 0).scale.y = .8; const ln = []; for (let i = 0; i < 8; i++) { const q = i / 8 * TAU; ln.push(Math.cos(q) * 1.7, 2.05, Math.sin(q) * 1.7, 0, .5, 0); } ch.add(new T.LineSegments(new T.BufferGeometry().setAttribute('position', new T.Float32BufferAttribute(ln, 3)), new T.LineBasicMaterial({ color: '#ffe6cc', transparent: true, opacity: .6 })));
  const r = rng(5); for (let i = 0; i < 26; i++) { const m = add(con, box(.16, .16, .03), std([color, '#fff0dc', '#ffc45c', '#ff7a8a'][i % 4], .5)); m.v = V((r() - .5) * 7, 4 + r() * 5, (r() - .5) * 7); m.s = r() * 6; } con.visible = false; g.traverse((q) => { q.raycast = () => {}; }); return { g, b, ch, con };
}

/* apps: [{ id, color }] in ring order. Throws when 3D cannot start. */
export function createWorld(host, apps, hooks, { small = false } = {}) {
  const N = apps.length, ang = (i) => i / N * TAU;
  freshMat(); lampLevel.value = .62; const cv = document.createElement('canvas'); cv.className = 'sc'; host.append(cv);
  let st; try { st = stage(cv, { glow: .5, from: 1.25, expo: 1, vig: .46, sharp: small ? 1.5 : 2, samples: 2 }); } catch (e) { cv.remove(); throw e; }
  const { S, R, cam } = st;
  const state = new Map(apps.map((a) => [a.id, { awake: true, busy: false, parcel: false, p: 0 }]));
  /* ---- the room, and how each piece of it leaves ---- */
  const { room, rain, steam, key, moon, lp, fill } = makeRoom(S, R); S.background = null; if (small) key.shadow.mapSize.set(1024, 1024); for (const [w, h, x, y, z] of [[70, 14, 0, -8.2, 2.3], [14, 40, 19.6, 2, -3.6], [14, 40, -19.6, 2, -3.6]]) add(room, box(w, h, .3), std(z > 0 ? '#1d0e15' : '#4a2a35', .95), x, y, z, false); const rr = rng(77), bits = room.children.map((o) => ({ o, p: o.position.clone(), r: o.rotation.clone(), d: Math.abs(o.position.x) * .018 + rr() * .12 + (o.position.z < -3 ? -.12 : .06), s: [rr() - .5, rr() - .5, rr() - .5], cast: o.castShadow }));
  /* ---- the night outside ---- */
  const F = C('#2a1b45'), F2 = C('#2a1b45'); S.fog = new T.FogExp2('#2a1b45', .0085);
  const dome = new T.Mesh(new T.SphereGeometry(300, 48, 32), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, fog: false, uniforms: { t: { value: 0 }, f: { value: F } }, vertexShader: 'varying vec3 p;void main(){p=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec3 p;uniform float t;uniform vec3 f;float h(vec2 q){q=fract(q*vec2(123.34,345.45));q+=dot(q,q+34.35);return fract(q.x*q.y);}
    void main(){vec3 d=normalize(p);float y=d.y,a=atan(d.z,d.x)/6.28318+.5;vec3 c=mix(f*.95,vec3(.012,.016,.06),smoothstep(-.02,.6,y));c+=vec3(.42,.15,.17)*exp(-abs(y+.02)*7.)*.55;
    vec2 g=vec2(a*420.,y*120.),i=floor(g);float s=h(i);vec2 w=fract(g)-.5;c+=vec3(1.5,1.5,1.9)*step(.985,s)*smoothstep(.22,.03,length(w))*smoothstep(.06,.4,y)*(.55+.45*sin(t*1.6+s*700.));
    for(int l=0;l<3;l++){float k=float(l),n=120.+k*60.,x=floor(a*n),e=h(vec2(x,k+2.)),top=.045-k*.03+.12*e*e*e;float b=smoothstep(top+.002,top-.002,y);c=mix(c,mix(vec3(.05,.035,.1),f*.5,.45)*(1.35-k*.3),b);vec2 q=vec2(fract(a*n)*7.,y*(330.-k*40.)),j=floor(q),v=fract(q)-.5;float o=step(.74,h(j+x*7.+k*31.))*(.3+.7*h(j+5.));c+=mix(vec3(1.5,.78,.3),vec3(.5,.8,1.4),step(.8,h(j*1.7+x)))*o*b*smoothstep(.4,.2,abs(v.x))*smoothstep(.4,.2,abs(v.y))*step(y,top-.006)*(.5-.1*k)*smoothstep(-.12,.02,y);}
    gl_FragColor=vec4(c,1.);}` })); dome.renderOrder = -5; S.add(dome);
  const sea = new T.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { t: { value: 0 }, f: { value: F }, k: { value: 0 }, nz: { value: clouds() } }, vertexShader: 'varying vec3 w;void main(){w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*vec4(w,1.);}', fragmentShader: `varying vec3 w;uniform float t,k;uniform vec3 f;uniform sampler2D nz;float b(vec2 p){return texture2D(nz,(p+t*.05)/16.).r;}
    void main(){vec2 p=w.xz*.075+vec2(t*.014,w.y);float q=b(p*1.4)*.9,d=b(p+q),e=b(p+vec2(.1,.08)+q),r=length(w.xz-cameraPosition.xz);float l=clamp((d-e)*3.+.5,0.,1.6);vec3 c=mix(f*.4,f*1.5+vec3(.14,.09,.15),d*l*1.5);float g=b(w.xz*.05+9.);g*=g;c+=vec3(.7,.32,.16)*g*g*1.3;c=mix(c,f*1.05+vec3(.2,.08,.09),smoothstep(30.,130.,r)*.8);gl_FragColor=vec4(c,k*smoothstep(.2,.55,d+smoothstep(20.,110.,r))*smoothstep(210.,110.,r));}` }); const seas = [[-5.5, 0], [-2.6, 1.3]].map(([y, r]) => { const m = new T.Mesh(new T.PlaneGeometry(420, 420).rotateX(-PI / 2), sea); m.position.y = y; m.rotation.y = r; m.renderOrder = 1; S.add(m); return m; });
  const disc = new T.Group(); { const m = new T.Mesh(new T.CircleGeometry(6.6, 64), new T.ShaderMaterial({ transparent: true, depthWrite: false, vertexShader: 'varying vec2 u;void main(){u=uv*2.-1.;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: 'varying vec2 u;void main(){float r=length(u);float s=.62+.38*smoothstep(-.8,.6,dot(u,vec2(-.6,.6)));float c=0.;c+=smoothstep(.26,.22,length(u-vec2(.25,.2)))+smoothstep(.17,.14,length(u-vec2(-.35,-.3)))+smoothstep(.12,.09,length(u-vec2(-.2,.45)))+smoothstep(.1,.07,length(u-vec2(.4,-.42)));gl_FragColor=vec4(vec3(.66,.55,.43)*(s-.12*c),smoothstep(1.,.98,r));}' })); const h = halo('#ffc58a', 50, .2); h.position.z = -.5; disc.add(h, m); S.add(disc); }
  const sun = new T.DirectionalLight('#efe6ff', 0), warm = new T.DirectionalLight('#ff9a62', 0); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -.0006; sun.shadow.normalBias = .04; Object.assign(sun.shadow.camera, { left: -7, right: 7, top: 7, bottom: -7, near: 1, far: 40 }); S.add(sun, sun.target, warm, warm.target); const L0 = [key, moon, lp, fill].map((l) => [l, l.intensity]);
  const emb = Array.from({ length: 26 }, (_, i) => { const h = halo('#ffcf8a', .22, .8); h.i = i; S.add(h); return h; });
  /* ---- the things and their islands ---- */
  const items = apps.map(({ id, color }, i) => { const [x, y, z, , h, f] = Object.hasOwn(THINGS, id) ? THINGS[id] : plainThing(color), g = new T.Group(), inner = new T.Group(), land = new T.Group(); S.add(g); g.add(inner, land); const tick = f(inner); land.visible = false; const o = { id, c: color, i, g, inner, land, tick: tick || (() => {}), h, base: V(x, y, z), lift: new Spring(0, 150, .4), set: Object.hasOwn(SET, id) ? SET[id] : [1, 0, 0, .3], a: ang(i) }; g.traverse((q) => { if (q.isSprite) q.raycast = () => {}; }); if (id === 'vortexmc') { o.vox = inner.children.find((c) => c.isGroup); o.jar = inner.children.filter((c) => c.isMesh); o.jar.forEach((m) => { m.p0 = m.position.clone(); }); } if (Object.hasOwn(LAMPS, id)) { const [c, p, reach, fall, spot] = LAMPS[id], l = new T.PointLight(c, 0, reach, fall); g.add(l); o.glow = { l, p, at: V(...spot) }; } return o; });
  items.forEach((o) => { o.u = { cP: { value: new T.Vector4(0, 1, 0, -1e4) }, cE: { value: new T.Vector4(0, 0, 0, 2) }, cA: { value: 1 } }; o.fill = 1; o.sleep = sleeper(o.u); o.sleep(o.inner); o.voxY = o.vox?.position.y; o.lamps = []; o.g.traverse((q) => { if (q.isPointLight) o.lamps.push([q, q.intensity]); }); o.sprites = []; o.inner.traverse((q) => q.isSprite && o.sprites.push(q)); o.par = parcel(o.c); o.par.g.visible = false; o.g.add(o.par.g); o.land1 = 0; o.pop = 9; });
  const grow = (o) => { if (o.made) return; o.made = (Object.hasOwn(LANDS, o.id) ? LANDS[o.id] : plainLand(o.c))(o.land) || (() => {}); o.sleep(o.land); o.land.traverse((q) => { if (q.isSprite) { q.raycast = () => {}; o.sprites.push(q); } }); };
  const at = (id) => items.find((o) => o.id === id);
  /* ---- where we are ---- */
  const sp = (x, k, z = 1) => new Spring(x, k, z), out = sp(1, 2.3), A = sp(0, 9, .95), yaw = sp(.4, 22, .95), pit = sp(.18, 22), dist = sp(17, 14), side = sp(1.2, 16), look = sp(.8, 20), over = sp(1, 9), shift = sp(0, 14), dive = sp(0, 16); let OFF = 0, t = 0, sky = true, lifted = true, tab = 'islands', more = false, cur = 0, drag = 0, dv = 0, px = 0, py = 0, hov = null, down = null, moved = 0, spin = 0, calm = false, phone = small, first = true;
  /* ---- moving about ---- */
  const goTo = (i) => { const a = items[i].a + OFF; if (!sky && out.x < .2) { OFF = -ang(i); A.x = A.to = 0; A.v = 0; } else if (lifted || !sky) { A.to = A.x + Math.atan2(Math.sin(a - A.x), Math.cos(a - A.x)); if (over.x > .9) { A.x = A.to; A.v = 0; } } else { let d = i - cur; if (d > N / 2) d -= N; if (d < -N / 2) d += N; A.to += d * TAU / N; } cur = i; sky = true; lifted = false; drag = 0; hov = null; out.to = 1; F2.set(Object.hasOwn(FOG, items[i].id) ? FOG[items[i].id] : '#2a1b45'); items[i].lift.v += 5; };
  /* v: { tab, at (an app's id, or null for the ring), more, phone, calm } */
  const view = (v) => {
    phone = v.phone; calm = v.calm; more = v.more;
    if (v.tab === 'settings') { lifted = sky = false; out.to = 0; hov = null; F2.set('#2a1b45'); }
    else if (v.tab === 'islands' && v.at && at(v.at)) { const i = at(v.at).i; if (i !== cur || lifted || !sky) goTo(i); }
    else { if (!lifted || !sky) hov = null; sky = lifted = true; out.to = 1; F2.set('#2a1b45'); }
    tab = v.tab;
  };
  const ray = new T.Raycaster(), xy = (e) => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }, hit = (x, y) => { ray.setFromCamera(new T.Vector2(x / st.w * 2 - 1, 1 - y / st.h * 2), cam); let o = ray.intersectObjects(items.map((q) => q.g), true)[0]?.object; while (o && !items.some((i) => i.g === o)) o = o.parent; return o && items.find((i) => i.g === o); };
  const point = (o) => { if (hov === o) return; hov = o; cv.style.cursor = o ? 'pointer' : ''; if (o) o.lift.v += 3; hooks.hover(o?.id ?? null); };
  cv.style.touchAction = 'none'; cv.onpointerdown = (e) => { down = e.clientX; moved = 0; try { cv.setPointerCapture(e.pointerId); } catch {} }; cv.onpointermove = (e) => { const [x, y] = xy(e); px = x / st.w - .5; py = y / st.h - .5; if (down !== null) { const d = e.clientX - down; moved += Math.abs(d); down = e.clientX; if (lifted) { spin = d * .12; turn(d * .0035); } else if (sky) { drag -= d * .008; dv = -d * .4; } } else if (e.pointerType !== 'touch') { const o = hit(x, y) || null; point(sky && !lifted && o?.i === cur ? null : o); } };
  cv.onpointerleave = () => { point(null); down = null; }; cv.onpointercancel = () => { down = null; }; cv.onpointerup = (e) => { down = null; const flick = drag; if (phone && sky && !lifted && Math.abs(flick) > .35) { hooks.step(flick > 0 ? 1 : -1); return; } if (moved > 8) return; const o = hit(...xy(e)); if (o) sky && !lifted && o.i === cur ? (items[cur].lift.v += 5) : hooks.pick(o.id); };
  let wl = 0; cv.onwheel = (e) => { e.preventDefault(); const n = performance.now(), d = e.deltaY + e.deltaX; if (lifted) { spin += clamp(d, -80, 80) * .004; return; } if (!sky || n - wl < 650 || Math.abs(d) < 8) return; wl = n; hooks.step(d > 0 ? 1 : -1); };
  cv.addEventListener('webglcontextlost', () => { if (!dead) hooks.lost(); });
  const turn = (d) => { OFF += d; A.x += d; A.to += d; };
  let dead = false;
  /* A light that is off still costs every dot on the screen, so it is taken out: the room's lamps among the islands, the
     islands' sun at the desk. Each mix of lights has its own shaders, all compiled while nothing is moving. */
  const lights = (desk, sky) => { L0.forEach(([l]) => { l.visible = desk; }); sun.visible = warm.visible = sky; };
  /* ---- every frame ---- */
  const P = V(0, 0, 0), Q = V(0, 0, 0), U = V(0, 0, 0), D = V(0, 0, 0), DT = V(0, 0, 0), rg = V(0, 0, 0), vt = V(0, 0, 0), CZ = -14, hgt = (i) => UP + Math.sin(i / N * TAU * 2) * 1.1, tint = C('#fff');
  const step = (dt) => {
    if (!still) t += dt;
    const e = out.step(dt), ph = phone; [A, yaw, pit, dist, side, look, over, shift, dive].forEach((s) => s.step(dt)); const ov = over.x;
    spin *= Math.exp(-dt * 1.6); if (lifted && down === null) turn(((calm || still || hov ? 0 : .045) + spin) * dt);
    F.lerp(F2, 1 - Math.exp(-dt * 1.8)); S.fog.color.copy(F).multiplyScalar(1.15); dome.material.uniforms.t.value = sea.uniforms.t.value = t; sea.uniforms.k.value = smooth(e * 2.2); seas.forEach((m) => { m.visible = e > .002; }); rain.uniforms.t.value = t; rain.uniforms.m.value.set(-px, py);
    room.visible = e < .985; if (room.visible) bits.forEach((b) => { const k = clamp(e * 1.9 - Math.max(0, b.d)), s = k * k; b.o.visible = k < 1; b.o.position.set(b.p.x * (1 + k * .55), b.p.y + 1.6 * Math.sin(Math.min(1, k * 2.2) * PI) * .3 - s * 30, b.p.z + (b.p.z < -3 ? -14 : 5) * s); b.o.rotation.set(b.r.x + b.s[0] * s * 3.4, b.r.y + b.s[1] * s * 2.4, b.r.z + b.s[2] * s * 3); });
    L0.forEach(([l, v]) => { l.intensity = v * (1 - smooth(e * 1.6)); }); const so = smooth(e * 1.5 - .25); lights(e < .625, so > 0); sun.intensity = 3.1 * so; warm.intensity = 2.4 * so;
    const rx = mix(RAD, ph ? 17 : 42, ov), rz = mix(RAD, ph ? 44 : 38, ov), warp = ov * (ph ? .2 : -.13), wa = (q) => q + warp * Math.sin(q * 2);
    items.forEach((o) => { const ap = state.get(o.id), d = Math.abs(o.i - cur), n = Math.min(d, N - d), k = smooth(clamp(e * 1.5 - n * .045)), [s, y, z] = o.set, a = wa(o.a + OFF), f = o === hov; rg.set(Math.sin(a) * rx, hgt(o.i) + Math.sin(t * .55 + o.i * 1.7) * .22, CZ + Math.cos(a) * rz); o.lift.to = f && k < .5 ? .2 : 0; const lf = o.lift.step(dt);
      const want = ap.awake ? 1 : ap.busy ? ap.p : 0; o.fill += clamp(want - o.fill, -dt * .9, dt * .9); const live = o.fill > .999, sc = mix(1, o.id === 'boxcar' ? 1.1 : 1.32, k) * (1 + ov * (ph ? .3 : .72)) * (1 + (f ? .06 * ov : 0));
      o.g.position.lerpVectors(o.base, rg, k); o.g.position.y += Math.sin(k * PI) * 5 + (k > .5 ? lf * .6 : Math.max(0, lf)); o.g.rotation.y = k * mix(a, Math.sin(a) * .35, ov); o.g.scale.setScalar(sc); if (live && (k < .02 || n < 3 || ov > .05)) { o.tick(t, dt, f || (o.i === cur && sky)); if (o.vox) o.voxY = o.vox.position.y; if (k > 0) o.made?.(t, dt); }
      o.sprites.forEach((q) => { q.visible = live; }); o.lamps.forEach((l) => { if (!live) l[0].intensity = 0; else if (l[0].intensity === 0) l[0].intensity = l[1]; });
      o.level = live ? 1e4 : o.fill < .001 ? -1e4 : o.g.position.y + mix(-4.6, 5.4, o.fill) * sc; tint.set(o.c).multiplyScalar(live || o.fill < .001 ? 0 : 1.1); o.u.cE.value.set(tint.r, tint.g, tint.b, 5 / sc); o.u.cA.value = smooth((o.fill - .45) / .3);
      const b = smooth((k - .3) / .6), bb = b * (1 + .12 * Math.sin(b * PI)); o.land.visible = b > .001; o.land.scale.set(bb, bb * bb, bb); if (o.glow) { const { l, p, at } = o.glow; l.intensity = p * b; l.position.set(at.x * bb, at.y * bb * bb, at.z * bb); } o.inner.position.set(0, y * b, z * b); o.inner.scale.setScalar(mix(1, s, b)); o.inner.rotation.y = 0;
      if (o.id === 'yardshift' && b > 0) { const q = -(live ? t : 2) * .32; o.inner.position.set(Math.cos(q) * 2.05 * b, .03, Math.sin(q) * 1.85 * b); o.inner.rotation.y = (-q + PI / 2) * (b < .99 ? b : 1); }
      if (o.vox) { o.vox.scale.setScalar(mix(.083, .172, b)); o.vox.position.y = o.voxY - b * 2.6; o.jar.forEach((m) => { m.visible = b < .97; m.position.set(m.p0.x * (1 + b * 1.2), m.p0.y - b * b * 9, m.p0.z * (1 + b)); }); }
      /* the parcel */
      const pr = o.par, up = ap.parcel; o.pop += dt; pr.g.visible = b > .5 && (up || o.pop < 2.2); if (pr.g.visible) { const pp = up ? (ap.busy ? ap.p : 0) : 1; o.land1 += clamp(pp - o.land1, -dt * 1.2, dt * .9); if (!up) o.land1 = 1; const q = o.land1, sw = (1 - q) * Math.sin(t * 1.1 + o.i) * .13, gone = up ? smooth((q - .9) / .1) : 1, x = clamp(o.pop / .45); pr.g.position.set(mix(mix(ph ? 1.7 : -3.7, .4, ov), -1.5, q) + sw * 1.5, mix(mix(ph ? 2.2 : 1.3, 4.9, ov), .45, smooth(q)) + (1 - q) * Math.sin(t * .9 + o.i) * .18, mix(1, 1.95, q)); pr.g.scale.setScalar(ph ? .6 : mix(.6, .8, ov)); pr.g.rotation.set(0, .4 + sw, sw); pr.ch.visible = gone < 1; pr.ch.scale.setScalar(1 - gone); pr.b.visible = up || x < 1; pr.b.scale.setScalar(up ? 1 : (1 + .5 * Math.sin(x * PI)) * (1 - x * x)); pr.con.visible = !up; if (!up) pr.con.children.forEach((m) => { const w = o.pop; m.position.copy(m.v).multiplyScalar(w); m.position.y -= 6.5 * w * w; m.rotation.set(w * m.s, w * 5, w * m.s); m.scale.setScalar(Math.max(.01, 1 - w / 2.2)); }); } else o.land1 = 0; });
    steam.forEach((h) => { const k = (t * .16 + h.i / 6) % 1; h.position.set(-1.95 + Math.sin(k * 6 + t * .6) * .1, .6 + k * 1.3, 2.35); h.scale.setScalar(.25 + k * .7); h.material.opacity = .11 * Math.sin(k * PI) * clamp(1 - e * 6); });
    /* the camera: at the desk, by one island, or over the whole ring */
    shift.to = tab === 'islands' ? 0 : 1; const sf = shift.x; D.set(ph ? 0 : px * 1.7 + 2.3, ph ? 5 : 4.1 - py * .7, ph ? 25 : 18.8 * Math.max(1, 1.75 / cam.aspect)); DT.set(ph ? 0 : px * .3 + 2.3, ph ? -2.6 : 2.3, 0);
    if (down === null) { drag += dv * dt; dv *= Math.exp(-dt * 3); drag *= Math.exp(-dt * .5); } const a = wa(A.x); yaw.to = items[cur].set[3] + drag + Math.sin(t * .13) * .1 + px * .3; pit.to = .17 + py * .14; dist.to = (more ? 18.5 : 17.6) * 1.12 * (ph ? 1.5 : Math.max(1, 1.45 / cam.aspect)) * (1 - dive.x * .5); look.to = .1; side.to = more ? -1.2 : 1.15; over.to = lifted ? 1 : 0; const yy = a + yaw.x, d = dist.x + Math.abs(A.v) * 5, cp = Math.cos(pit.x), hy = hgt(cur); P.set(Math.sin(a) * rx, hy + look.x * 1.3 - .2, CZ + Math.cos(a) * rz); vt.set(P.x + Math.sin(yy) * cp * d, P.y + Math.sin(pit.x) * d, P.z + Math.cos(yy) * cp * d); U.set(Math.cos(yy), 0, -Math.sin(yy)); const sh = ph ? 0 : -side.x * d * .125 * Math.min(1.35, cam.aspect / 1.5) * (1 - dive.x); Q.copy(P).addScaledVector(U, sh); vt.addScaledVector(U, sh); if (ph) { const l = d * (more ? .19 : .085); Q.y -= l; vt.y -= l; }
    if (ov > .001) { const w = ph ? 0 : sf * 30, m = ph ? 100 : 104 * Math.max(1, 1.62 / cam.aspect) * (1 + sf * .5), hh = ph ? 158 : m * .68; Q.lerp(rg.set(w + px * 3, ph ? -2 - sf * 22 : 2.5, CZ + (ph ? 4 + sf * 14 : 0)), ov); vt.lerp(rg.set(w + px * 9, hh + py * -6, CZ + m), ov); } S.fog.density = mix(.0085, .0012, ov) * smooth(e * 2);
    const c = smooth(e), H = items[cur], hk = smooth(clamp(e * 1.5)); rg.set(Math.sin(a) * rx, hy, CZ + Math.cos(a) * rz); const wx = mix(H.base.x, rg.x, hk), wy = mix(H.base.y, rg.y, hk) + Math.sin(hk * PI) * 5, wz = mix(H.base.z, rg.z, hk), far2 = 1 + .5 * Math.sin(c * PI);
    if (e < .999) { cam.position.set(wx + mix(D.x - H.base.x, vt.x - rg.x, c) * far2, wy + mix(D.y - H.base.y, vt.y - rg.y, c) * far2, wz + mix(D.z - H.base.z, vt.z - rg.z, c) * far2); Q.set(wx + mix(DT.x - H.base.x, Q.x - rg.x, c), wy + mix(DT.y - H.base.y, Q.y - rg.y, c), wz + mix(DT.z - H.base.z, Q.z - rg.z, c)); } else cam.position.copy(vt);
    cam.lookAt(Q); cam.rotateZ(-clamp(A.v, -3, 3) * .05 * (1 - ov)); cam.fov = 33 + Math.min(12, Math.abs(A.v) * 5) * (1 - ov); cam.far = 700; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    const W = cam.matrixWorldInverse.elements; items.forEach((o) => o.u.cP.value.set(W[4], W[5], W[6], cam.position.y - o.level));
    dome.position.set(cam.position.x, cam.position.y * .6 + 3, cam.position.z); const mo = yy + PI + .3; disc.position.set(cam.position.x + Math.sin(mo) * 150, cam.position.y + (ph ? 30 : 24) - pit.x * 110, cam.position.z + Math.cos(mo) * 150); disc.lookAt(cam.position); disc.visible = e > .3 && ov < .5 && !(more && !ph);
    const G = items[cur].g.position, r5 = 7 + ov * 48; if (Math.abs(sun.shadow.camera.right - r5) > .5 || (ov < .01 && r5 !== sun.shadow.camera.right)) { Object.assign(sun.shadow.camera, { left: -r5, right: r5, top: r5, bottom: -r5, far: 40 + ov * 120 }); sun.shadow.camera.updateProjectionMatrix(); } rg.set(0, UP, CZ); vt.copy(G).lerp(rg, ov); const sa = mix(yy, 0, ov), sd = 12 + ov * 45; sun.position.set(vt.x + Math.sin(sa - .9) * sd, vt.y + 15 + ov * 45, vt.z + Math.cos(sa - .9) * sd); sun.target.position.copy(vt); warm.position.set(vt.x + Math.sin(sa + 1.9) * 12, vt.y + 2, vt.z + Math.cos(sa + 1.9) * 12); warm.target.position.copy(vt);
    emb.forEach((h) => { const i = h.i; h.position.set(G.x + Math.sin(i * 7.3 + t * .11) * 5.5, G.y + (i % 8) * .7 - 1.5 + Math.sin(t * .7 + i) * .5, G.z + Math.cos(i * 3.1 + t * .13) * 5); h.material.opacity = .6 * so * (1 - ov) * Math.max(0, Math.sin(t * 1.3 + i * 5)) ** 2; });
    /* words that live in the scene */
    const vis = smooth((ov - .75) / .25) * smooth((e - .8) / .2); hooks.labels(vis); if (vis > .01) items.forEach((o) => { vt.copy(o.g.position); vt.y -= (ph ? 5.8 : 7.6); vt.project(cam); hooks.place(o.id, (vt.x * .5 + .5) * st.w, (.5 - vt.y * .5) * st.h); });
    if (vis > .01) { vt.set(0, UP - 3, CZ + (ph ? 5 : 0)).project(cam); hooks.mid((vt.x * .5 + .5) * st.w, (.5 - vt.y * .5) * st.h); } hooks.veil(clamp(dive.x * 1.1 - .15));
  };
  items.forEach(grow); st.onTick(step);
  /* Get what is out of sight ready while nothing is moving, a little each frame once the first picture is up: have the
     graphics card compile every material for each mix of lights, then draw each part once so it is all uploaded before the
     first flight. */
  let frames = 0, busy = false;
  const compile = (desk, sky) => () => { busy = true; lights(desk, sky); const done = () => { busy = false; }; st.compile().then(done, done); };
  const jobs = [compile(true, false), compile(true, true), compile(false, true), ...[room, disc, dome, ...seas, ...items.map((o) => o.g)].map((q) => () => st.prime(q))];
  st.onTick(() => { if (++frames > 1 && !busy && jobs.length) { jobs.shift()(); if (!jobs.length) st.settle(); } });
  st.start();
  return {
    view,
    /* what each island shows: { awake, busy, parcel, p } by app id */
    show(next) { for (const [id, s] of next) { const o = at(id); if (!o) continue; state.set(id, s); if (first) o.fill = s.awake ? 1 : 0; } first = false; },
    done(id) { const o = at(id); if (o) { o.pop = 0; o.lift.v += 9; } },
    fail(id) { const o = at(id); if (o) o.lift.v -= 6; },
    kick(id) { const o = at(id); if (o) o.lift.v += 4; },
    point(id) { point(id ? at(id) ?? null : null); },
    nudge(d) { spin += d * 1.2; },
    spin() { spin = 2.4; },
    dive(on) { dive.to = on ? 1 : 0; },
    stop() { dead = true; st.stop(); cv.remove(); },
  };
}
