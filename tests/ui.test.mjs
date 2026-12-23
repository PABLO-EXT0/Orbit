import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const ui = new URL('../ui/', import.meta.url);
const read = name => readFileSync(new URL(name, ui), 'utf8');
const html = read('index.html');
const scripts = [...html.matchAll(/<script[^>]*src="([^"]+)"/g)].map(m => m[1]);

test('index.html has no inline script, so the strict CSP holds', () => {
  assert.equal(html.match(/<script\b/g).length, scripts.length);
  assert.doesNotMatch(html, /<style\b|\son[a-z]+=/);
});

test('every script parses and no two declare the same name', () => {
  // Classic scripts share one global scope, which joining them reproduces
  new vm.Script(scripts.map(read).join('\n;\n'));
  assert.deepEqual(readdirSync(ui).filter(f => f.endsWith('.js')).sort(), [...scripts].sort());
});

test('every picture in the demo data exists', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('demo.js') + ';globalThis.out = { APPS, ICON }', ctx);
  const { APPS, ICON } = ctx.out;
  for (const a of APPS) {
    assert.ok(existsSync(new URL(ICON[a.id], ui)), ICON[a.id]);
    assert.ok(existsSync(new URL(`img/world-${a.id}.webp`, ui)), a.id);
  }
});
