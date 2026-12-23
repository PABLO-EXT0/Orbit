import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = name => readFileSync(new URL('../' + name, import.meta.url), 'utf8');

test("the manifest can see every Android app in the catalog", () => {
  const wanted = JSON.parse(read('backend/catalog.json')).apps.map(a => a.platforms.android?.package).filter(Boolean);
  const manifest = read('crates/orbit-android/android/src/main/AndroidManifest.xml');
  const listed = [...manifest.matchAll(/<package android:name="([^"]+)"/g)].map(m => m[1]);
  // Listed ahead, so that a signed app list can add its Android entry without a new Orbit.
  const ahead = wanted.includes('com.boxcar.app') ? [] : ['com.boxcar.app'];
  assert.deepEqual(listed.sort(), [...wanted, ...ahead].sort());
});
