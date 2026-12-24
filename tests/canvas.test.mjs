// A GPU-drawn 2D canvas next to the 3D one crashes the page on Linux with NVIDIA, so none may be made.
import test from 'node:test';
import assert from 'node:assert';
import { readFileSync, readdirSync } from 'node:fs';

test('every 2D canvas is drawn on the CPU', () => {
  for (const dir of ['ui', 'ui/scene']) for (const name of readdirSync(dir)) {
    if (!name.endsWith('.js')) continue;
    for (const [call] of readFileSync(`${dir}/${name}`, 'utf8').matchAll(/getContext\('2d'[^)]*\)/g))
      assert.match(call, /willReadFrequently: true/, `${dir}/${name}`);
  }
});
