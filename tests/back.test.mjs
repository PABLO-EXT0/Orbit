import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

/* A history like the web view's: go() answers later with a popstate */
function phone() {
  const stack = [null], queue = [];
  let at = 0, pop;
  const history = {
    get state() { return stack[at]; },
    pushState(state) { stack.splice(++at, Infinity, state); },
    go(n) { queue.push(n); },
  };
  const ctx = vm.createContext({ history, matchMedia: () => ({}) });
  vm.runInContext(readFileSync(new URL('../ui/core.js', import.meta.url), 'utf8') + ';globalThis.out = Screen', ctx);
  const s = Object.assign(Object.create(ctx.out.prototype), { snap: {}, tab: 'home', app: null, sheet: { hidden: true } });
  s.do = () => { if (s.app) s.app = null; else s.tab = 'home'; s.trail(); }; // do('back') ends in sync(), which calls trail()
  s.close = () => { s.sheet.hidden = true; s.trail(); };
  pop = () => s.popped(history.state?.orbit ?? 0);
  const settle = () => { while (queue.length) { at += queue.shift(); pop(); } };
  return {
    s, settle,
    goes(change) { change(); s.trail(); settle(); },
    back() { if (!at) return 'quits'; at--; pop(); settle(); return [s.tab, s.app, !s.sheet.hidden]; },
    get depth() { return at; },
  };
}

test('Back closes a question, then the app page, then the tab, and only then quits', () => {
  const p = phone();
  p.goes(() => { p.s.tab = 'updates'; });
  p.goes(() => { p.s.app = 'boxcar'; });
  p.goes(() => { p.s.sheet.hidden = false; });
  assert.deepEqual(p.back(), ['updates', 'boxcar', false]);
  assert.deepEqual(p.back(), ['updates', null, false]);
  assert.deepEqual(p.back(), ['home', null, false]);
  assert.equal(p.back(), 'quits');
});

test('Back from an app page goes Home, also after a question was answered', () => {
  const p = phone();
  p.goes(() => { p.s.app = 'vidsize'; });
  p.goes(() => { p.s.sheet.hidden = false; }); // Update
  p.goes(() => { p.s.sheet.hidden = true; }); // Download
  assert.equal(p.depth, 1);
  assert.deepEqual(p.back(), ['home', null, false]);
  assert.equal(p.back(), 'quits');
});

test('leaving a page by its own buttons leaves nothing for Back to walk through', () => {
  const p = phone();
  p.goes(() => { p.s.tab = 'updates'; });
  p.goes(() => { p.s.app = 'cueform'; });
  p.goes(() => { p.s.tab = 'home'; p.s.app = null; });
  assert.equal(p.depth, 0);
  // a page opened before the history has finished unwinding still gets its entry
  p.goes(() => { p.s.tab = 'settings'; });
  p.s.tab = 'home'; p.s.trail(); p.s.tab = 'updates'; p.s.trail(); p.settle();
  assert.equal(p.depth, 1);
});
