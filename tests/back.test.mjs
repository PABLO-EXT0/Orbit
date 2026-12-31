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
  const s = Object.assign(Object.create(ctx.out.prototype), { snap: {}, tab: 'islands', at: null, more: false, sheet: { hidden: true } });
  s.do = () => { if (s.more) s.more = false; else if (s.at) s.at = null; else s.tab = 'islands'; s.trail(); }; // do('back') ends in sync(), which calls trail()
  s.close = () => { s.sheet.hidden = true; s.trail(); };
  pop = () => s.popped(history.state?.orbit ?? 0);
  const settle = () => { while (queue.length) { at += queue.shift(); pop(); } };
  return {
    s, settle,
    goes(change) { change(); s.trail(); settle(); },
    back() { if (!at) return 'quits'; at--; pop(); settle(); return [s.tab, s.at, s.more, !s.sheet.hidden]; },
    get depth() { return at; },
  };
}

test('Back closes a question, then the details, then the island, then the tab, and only then quits', () => {
  const p = phone();
  p.goes(() => { p.s.tab = 'updates'; });
  p.goes(() => { p.s.at = 'boxcar'; });
  p.goes(() => { p.s.more = true; });
  p.goes(() => { p.s.sheet.hidden = false; });
  assert.deepEqual(p.back(), ['updates', 'boxcar', true, false]);
  assert.deepEqual(p.back(), ['updates', 'boxcar', false, false]);
  assert.deepEqual(p.back(), ['updates', null, false, false]);
  assert.deepEqual(p.back(), ['islands', null, false, false]);
  assert.equal(p.back(), 'quits');
});

test('Back from an island goes to the ring, also after a question was answered', () => {
  const p = phone();
  p.goes(() => { p.s.at = 'vidsize'; });
  p.goes(() => { p.s.sheet.hidden = false; }); // Update
  p.goes(() => { p.s.sheet.hidden = true; }); // Download
  assert.equal(p.depth, 1);
  assert.deepEqual(p.back(), ['islands', null, false, false]);
  assert.equal(p.back(), 'quits');
});

test('leaving a page by its own buttons leaves nothing for Back to walk through', () => {
  const p = phone();
  p.goes(() => { p.s.tab = 'updates'; });
  p.goes(() => { p.s.at = 'cueform'; });
  p.goes(() => { p.s.tab = 'islands'; p.s.at = null; });
  assert.equal(p.depth, 0);
  // a page opened before the history has finished unwinding still gets its entry
  p.goes(() => { p.s.tab = 'settings'; });
  p.s.tab = 'islands'; p.s.trail(); p.s.tab = 'updates'; p.s.trail(); p.settle();
  assert.equal(p.depth, 1);
});
