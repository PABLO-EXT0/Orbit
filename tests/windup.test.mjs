import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../ui/vendor/three.module.min.js';
import { windup } from '../ui/scene/windup.js';

/* A whole refresh with no screen: every tween is played in small steps as fast as it can */
test('on a phone the parcels stay on the screen and every app gets its own', async () => {
  const w = 412, h = 915, L = { pc: false, w, D: h / 2 / Math.tan(7 * Math.PI / 180), R: 60, b: 150, spin: .06 };
  const ids = ['a', 'b', 'c', 'd', 'e', 'f'], given = [], crates = new Map(), seen = [];
  const W = new Map(ids.map((id, i) => [id, { pos: new T.Vector3(Math.cos(i) * 120, Math.sin(i) * 250, Math.sin(i) * 100), r: 50 }]));
  for (const id of ids) crates.set(id, { pos: new T.Vector3(), free: false });
  const moon = { at: new T.Vector3(w / 2 - 68, h / 2 - 70, 0), shake: 0 };
  const wind = windup({ T, scene: new T.Scene(), plain: () => new T.MeshBasicMaterial(), st: { turn: 0 }, sun: { at: new T.Vector3(), r: 50 }, moon, crates, W, L, spark() { }, any: () => new T.Vector3(), puff() { } });
  const look = () => { for (const c of crates.values()) if (c.free) seen.push(Math.abs(c.pos.x * L.D / (L.D - c.pos.z))); };
  await wind.run({ got: { ok: true, list: ids, found: [], failed: [] }, give: id => given.push(id), miss() { }, tween: async (sec, f) => { for (let i = 1; i <= 20; i++) { f?.(i / 20); look(); } } });
  assert.deepEqual(given.sort(), ids);
  assert.ok(seen.length > 100);
  assert.ok(Math.max(...seen) <= w / 2, `a parcel was ${Math.round(Math.max(...seen))} px from the middle`);
});
