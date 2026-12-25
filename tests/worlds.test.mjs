// A phone's GPU cut rectangles out of the planets when every one carried the code that turns it into a model.
import test from 'node:test';
import assert from 'node:assert';
import * as T from '../ui/vendor/three.module.min.js';
import { createWorlds } from '../ui/scene/worlds.js';

test('only a planet that is turning into a model uses the turning shader', () => {
  // a 2D canvas that draws nothing: the glow and Ledger's digits ask for one
  const paper = new Proxy({ createRadialGradient: () => ({ addColorStop() { } }), getImageData: (x, y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4).fill(255) }), measureText: () => ({ width: 10 }) }, { get: (o, k) => o[k] ?? (() => { }), set: () => true });
  globalThis.document = { createElement: () => ({ getContext: () => paper }) };
  const { worlds, ball } = createWorlds(T, 600);
  const mesh = w => w.g.children.find(c => c.isMesh);
  for (const m of [ball('#f3efe9', 100), ...Object.values(worlds).map(mesh)]) assert.doesNotMatch(m.material.vertexShader, /become|aQ|uMorph/);
  const w = worlds.ledger, rest = mesh(w).material;
  w.next(); w.morph(.5, 1);
  assert.match(mesh(w).material.vertexShader, /become\(p/);
  assert.equal(mesh(w).material.uniforms, rest.uniforms);
  assert.strictEqual(mesh(worlds.grabbit).material.vertexShader, rest.vertexShader);
  w.morph(0, 0);
  assert.strictEqual(mesh(w).material, rest);
});
