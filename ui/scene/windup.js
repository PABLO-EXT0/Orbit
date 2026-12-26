/* Wind-up: turn the ring round your device like a clockwork toy, let go, and everything whirls.
   windup(kit) returns { run(r), frame(dt, t), down/move/up, end }. run() plays a whole refresh:
   r.tween(seconds, k => ...) moves things, r.got is the check's answer once it is in ({ ok, list }),
   r.give(id, direction) hands an app its answer and r.miss() marks the ones that could not be read.
   While r.got is empty the scene keeps itself busy, so it fits a fast and a slow connection. */
import * as T from '../vendor/three.module.min.js';

const TAU = Math.PI * 2, V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x)), lerp = (a, b, k) => a + (b - a) * k;
const smooth = k => k * k * (3 - 2 * k), out3 = k => 1 - (1 - k) ** 3, in2 = k => k * k;
const wait = async (r, sec, f) => { do await r.tween(sec, f); while (!r.got); };

export function windup(k) {
  const { st, sun, moon, crates, W } = k, g = new T.Group(), dial = new T.Group(); k.scene.add(g); g.add(dial); const N = 28, m4 = new T.Matrix4(), c = new T.Color();
  const ring = new T.Mesh(new T.TorusGeometry(1.36, .075, 14, 80), k.plain('#c98a2e', { metalness: .35, roughness: .3 })), pegs = new T.InstancedMesh(new T.BoxGeometry(.07, .2, .1), new T.MeshBasicMaterial({ color: '#fff' }), N);
  for (let i = 0; i < N; i++) { const a = i / N * TAU; pegs.setMatrixAt(i, m4.compose(V(Math.sin(a) * 1.62, Math.cos(a) * 1.62, 0), new T.Quaternion().setFromAxisAngle(V(0, 0, 1), -a), V(1, 1, 1))); pegs.setColorAt(i, c.set('#4a4d5c')); }
  const handle = new T.Group(), arm = new T.Mesh(new T.CylinderGeometry(.09, .09, .5, 12), k.plain('#c98a2e', { metalness: .35, roughness: .3 })), knob = new T.Mesh(new T.SphereGeometry(.24, 24, 18), k.plain('#ffcf6a', { roughness: .25 })); arm.position.y = 1.58; knob.position.y = 1.86; handle.add(arm, knob); dial.add(ring, handle); g.add(pegs);
  let charge = 0, angle = 0, a0 = 0, holding = false, lit = -1, speed = 0; const ang = p => Math.atan2(p.x - sun.at.x, p.y - sun.at.y);
  const light = () => { const n = Math.round(charge * N); if (n === lit) return; if (n > lit && holding) sun.sv -= .9; lit = n; for (let i = 0; i < N; i++) pegs.setColorAt(i, c.set(i < n ? '#ffcf6a' : '#4a4d5c')); pegs.instanceColor.needsUpdate = true; };
  const wind = d => { const before = charge; charge = clamp(charge + d / (TAU * 1.1)); const real = (charge - before) * TAU * 1.1; angle += real; st.turn -= real * .22; st.squeezeTo = 1 - .17 * charge; return real; };
  // a phone is narrow: the wide sweep out of the depot runs along its edge instead of leaving it
  const inside = p => { const L = k.L; if (L.pc) return; const lim = (L.w / 2 - L.R * .4) * (L.D - p.z) / L.D; p.x = clamp(p.x, -lim, lim); };
  return {
    down(kind, p) { const d = p.distanceTo(sun.at); if (st.busy || !(kind === 'sun' || (kind === 'space' && d < sun.r * 2.3))) return false; holding = true; a0 = ang(p); return true; },
    move(p) { const a = ang(p), d = Math.atan2(Math.sin(a - a0), Math.cos(a - a0)); a0 = a; wind(d); },
    up(moved) { holding = false; if (moved && charge > .3) k.refresh(); },
    frame(dt, t) {
      const show = sun.show ?? 1; g.visible = show > .02 && (holding || st.busy || charge > 0); g.position.copy(sun.g.position).setZ(sun.g.position.z - 2); g.scale.setScalar(sun.r * Math.max(.001, show));
      if (!holding && !st.busy && charge > 0) { const d = Math.min(charge, dt * 2.2); charge -= d; angle -= d * TAU * 1.1; st.squeezeTo = 1 - .17 * charge; }
      if (!st.busy && !holding) dial.rotation.z = -angle + Math.sin(t * 1.4) * .05; else dial.rotation.z = -angle; light();
      if (charge > .5 && speed < 1) for (const w of W.values()) { w.vel.x += (Math.random() - .5) * 70 * charge; w.vel.y += (Math.random() - .5) * 70 * charge; }
      if (speed > 1) for (const w of W.values()) { if (Math.random() < dt * 34) k.spark(w.pos.clone().add(k.any(w.r * .5)), V(0, 0, 0), Math.random() < .35 ? '#fff4dc' : cleanColor(w.app.color), w.r * .2, .5); w.more = clamp(speed / 7) * .5; } else for (const w of W.values()) w.more = 0;
    },
    async run(r) {
      if (charge < .3) { holding = true; let was = 0; await r.tween(.85, n => { const v = smooth(n) * TAU * 1.1; wind(v - was); was = v; }); holding = false; await r.tween(.1); }
      const top = 5.2, c0 = charge, let_go = n => { const x = c0 * (1 - out3(n)); angle -= (charge - x) * TAU * 3; charge = x; };
      sun.sv = 9; st.squeezeTo = 1.07; await r.tween(.55, n => { let_go(n); st.drive = speed = top * smooth(n); st.labels = 1 - n; });
      await wait(r, .45, () => { angle -= .02; });
      if (!r.got.ok) { // the spring slips
        await r.tween(.28, n => { st.drive = speed = top * (1 - n); }); speed = 0; st.squeezeTo = .9; k.puff(sun.at.clone().add(V(0, sun.r, 40)), 10, '#9a9ca8'); sun.sv = -10; await r.tween(.7, n => { st.drive = -1.6 * Math.sin(n * Math.PI * 3) * (1 - n); st.labels = n; }); return;
      }
      // the whirl pulls everything out of GitHub at once
      const list = r.got.list.filter(id => W.has(id));
      moon.shake = 8; moon.sv = -8; const start = moon.at.clone().sub(sun.at), r0 = start.length(), b0 = Math.atan2(start.y, start.x);
      await r.tween(1.25, n => { moon.shake = Math.max(moon.shake, 3 * (1 - n)); list.forEach((id, i) => { const box = crates.get(id), e = clamp(n * 1.5 - i * .07); if (e <= 0) return; if (!box.free) { box.free = true; box.k = 1; } const w = W.get(id), a = b0 - e * 5.2, rr = lerp(r0, k.L.b * .95, smooth(e)), near = smooth(clamp((n - .6) / .4)); box.pos.set(sun.at.x + Math.cos(a) * rr, sun.at.y + Math.sin(a) * rr, 90 + Math.sin(a) * 40).lerp(w.pos.clone().add(V(0, w.r * .9, w.r)), near); inside(box.pos); if (Math.random() < .3) k.spark(box.pos, V(), '#fff4dc', k.L.R * .08, .35); }); });
      const ride = r.tween(list.length * .27 + .3, () => { for (const id of list) { const box = crates.get(id), w = W.get(id); if (box.free && !box.gone) box.pos.lerp(w.pos.clone().add(V(0, w.r * .95, w.r)), .5); } }), slow = r.tween(list.length * .27, n => { st.drive = speed = lerp(top, k.L.spin, out3(n)); st.labels = smooth(clamp(n * 2.2)); st.squeezeTo = lerp(1.07, 1, n); });
      const order = list.slice().sort((a, b) => W.get(b).pos.z - W.get(a).pos.z);
      for (const id of order) { const box = crates.get(id), w = W.get(id); r.tween(.24, n => { box.gone = true; const from = w.pos.clone().add(V(0, w.r * .95, w.r)); box.pos.lerpVectors(from, w.pos, in2(n)); if (n >= 1) { box.gone = false; r.give(id, V(0, -1, 0)); } }); await r.tween(.27); }
      await Promise.all([ride, slow]); speed = 0; st.drive = null; r.miss(); await r.tween(.35);
    },
    end() { speed = 0; holding = false; for (const x of crates.values()) x.gone = false; }
  };
}
