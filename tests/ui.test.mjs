import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';

const ui = new URL('../ui/', import.meta.url);
const read = name => readFileSync(new URL(name, ui), 'utf8');
const html = read('index.html');
const tags = [...html.matchAll(/<script([^>]*)src="([^"]+)"/g)];
const scripts = tags.filter(m => !m[1].includes('module')).map(m => m[2]);
const modules = readdirSync(new URL('scene/', ui)).map(f => 'scene/' + f);
const load = () => {
  const ctx = vm.createContext({ structuredClone, setTimeout, setInterval, clearInterval });
  vm.runInContext(read('model.js') + read('demo.js') +
    ';globalThis.out = { mb, cleanColor, dayText, headline, line, action, checkText, stepText, fraction, totalText, demoSnapshot, demoBackend, stepList, stepHint, canStop }', ctx);
  return ctx.out;
};
const plain = value => JSON.parse(JSON.stringify(value)); // out of the vm's realm
const STATUSES = ['none', 'absent', 'update', 'ok', 'busy', 'fail', 'unknown'];

test('index.html has no inline script, so the strict CSP holds', () => {
  assert.equal(html.match(/<script\b/g).length, tags.length);
  assert.doesNotMatch(html, /<style\b|\son[a-z]+=/);
});

test('every script parses and no two declare the same name', () => {
  // Classic scripts share one global scope, which joining them reproduces
  new vm.Script(scripts.map(read).join('\n;\n'));
  assert.deepEqual(readdirSync(ui).filter(f => f.endsWith('.js')).sort(), [...scripts].sort());
});

test('no script turns text into HTML', () => {
  for (const s of [...scripts, ...modules]) assert.doesNotMatch(read(s), /innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\(|new Function/, s);
});

test('the 3D scene is made of modules that parse and load nothing from outside', () => {
  for (const file of modules) {
    const check = spawnSync(process.execPath, ['--input-type=module', '--check'], { input: read(file) });
    assert.equal(check.status, 0, file + check.stderr);
    for (const [, from] of read(file).matchAll(/^import .* from '([^']+)'/gm)) assert.ok(existsSync(new URL(from, new URL(file, ui))), from);
    assert.doesNotMatch(read(file), /https?:\/\/(?!www\.w3\.org)[\w.-]+\//, file);
  }
  assert.match(read('vendor/three-LICENSE.txt'), /MIT License/);
});

test('commands carry only app ids and setting names', () => {
  const sent = [...read('core.js').matchAll(/(?:send|call)\('\w+'(?:, ([^)]*))?\)/g)].map(m => m[1]).filter(Boolean);
  assert.ok(sent.length > 5);
  for (const args of sent) assert.ok(['{ id }', '{ id, close }', '{ close }', '{ key, value: e.target.checked }'].includes(args), args);
});

test('the demo shows every status on both devices, in the shape of types.rs', () => {
  const { demoSnapshot } = load();
  for (const device of ['pc', 'phone']) {
    const snap = demoSnapshot('states', device);
    assert.deepEqual([...new Set(snap.apps.map(a => a.status))].sort(), [...STATUSES].sort());
    assert.deepEqual(Object.keys(snap).sort(), ['apps', 'checked_at', 'checking', 'device', 'log', 'online', 'orbit_update', 'orbit_version', 'settings']);
    for (const a of snap.apps)
      assert.deepEqual(Object.keys(a).sort(), ['after', 'close_note', 'color', 'downloaded', 'error', 'has_previous', 'id', 'installed', 'name', 'newest', 'note', 'releases', 'remove_note', 'size', 'status', 'system']);
  }
  assert.equal(demoSnapshot('offline', 'pc').online, false);
});

test('every status has words and a button', () => {
  const { demoSnapshot, line, action } = load();
  for (const device of ['pc', 'phone'])
    for (const app of demoSnapshot('states', device).apps) {
      assert.ok(line(app, device), app.status);
      assert.ok(action(app, device)[1], app.status);
    }
  assert.equal(action({ status: 'unknown' }, 'pc')[1], 'Update');
  assert.equal(action({ status: 'absent', newest: null }, 'pc')[0], null);
});

test('a download that is waiting says Install and needs nothing from the network', () => {
  const { demoSnapshot, headline, line, action } = load();
  const app = { status: 'update', newest: '3.6.121', downloaded: true, size: 3e6 };
  assert.deepEqual(plain(action(app, 'phone')), ['install', 'Install']);
  assert.equal(line(app, 'phone'), '3.6.121 is downloaded');
  const snap = demoSnapshot('updates', 'phone');
  for (const a of snap.apps) a.downloaded = true;
  assert.match(headline(snap)[1], /Downloaded already, ready to install\.$/);
});

test('headlines', () => {
  const { demoSnapshot, headline } = load();
  assert.equal(headline(demoSnapshot('updates', 'pc'))[0], 'Two updates');
  assert.equal(headline(demoSnapshot('first', 'pc'))[0], 'Nothing here yet');
  const busy = demoSnapshot('states', 'pc');
  assert.equal(headline(busy)[0], 'Working on one app');
  assert.deepEqual(plain(headline(busy, { cueform: { step: 'download', done: 1e7, total: 2e7 } })), ['Updating Cueform', '10 MB of 20 MB, 42%. You can keep using the others.']);
  assert.equal(headline(demoSnapshot('self', 'phone'))[0], 'Two updates');
  const off = headline(demoSnapshot('offline', 'phone'));
  assert.equal(off[0], 'No internet');
  assert.match(off[1], /still open\. Last checked/);
});

test('sizes, progress and untrusted values', () => {
  const { mb, totalText, stepText, fraction, cleanColor, dayText } = load();
  assert.equal(mb(33163768), '33 MB');
  assert.equal(mb(2100000), '2.1 MB');
  assert.equal(mb(null), 'size unknown');
  assert.equal(totalText(plain([{ size: 5e7 }, { size: null }])), 'at least 50 MB');
  assert.equal(stepText({ step: 'download', done: 5e6, total: 1e7 }), '5.0 MB of 10 MB');
  assert.equal(fraction({ step: 'download', done: 1e7, total: 1e7 }), .85);
  assert.equal(stepText(undefined), 'Starting');
  assert.equal(cleanColor('red;background:url(x)'), '#8fb8b4');
  assert.equal(dayText('<b>'), '');
  assert.equal(dayText('2026-12-22'), '22 Dec');
});

test('the demo backend answers the commands of PLAN.md', async () => {
  const { demoBackend } = load();
  const backend = demoBackend('updates', 'pc'), states = [];
  await backend.on('state', s => states.push(plain(s)));
  await backend.call('remove', { id: 'vortexmc' });
  assert.equal(states.at(-1).apps.find(a => a.id === 'vortexmc').status, 'absent');
  await backend.call('set_setting', { key: 'keep', value: true });
  assert.equal((await backend.call('snapshot')).settings.keep, true);
  await backend.call('install', { id: 'cueform' });
  assert.equal(states.at(-1).apps.find(a => a.id === 'cueform').status, 'busy');
  await backend.call('cancel', { id: 'cueform' });
  assert.equal(states.at(-1).apps.find(a => a.id === 'cueform').status, 'update');
});

test('every app has its picture, its line and a place in the ring', () => {
  const ctx = vm.createContext({});
  vm.runInContext(read('view.js') + ';globalThis.out = { ICONS, TAGS, RING }', ctx);
  const { ICONS, TAGS, RING } = ctx.out;
  const ids = JSON.parse(readFileSync(new URL('../backend/catalog.json', import.meta.url), 'utf8')).apps.map(a => a.id);
  assert.deepEqual([...RING].sort(), [...ids].sort());
  for (const id of ids) {
    assert.ok(TAGS[id], id);
    assert.ok(existsSync(new URL(`img/icon-${id}.${ICONS[id]}`, ui)), id);
  }
  // pictures the scene hangs on screens and frames
  for (const file of modules) for (const [, picture] of read(file).matchAll(/'(img\/[\w-]+\.\w+)'/g))
    assert.ok(existsSync(new URL(picture, ui)), picture);
});

test('an island sleeps until it is installed, wakes as it downloads, and gets a parcel for an update', () => {
  const ctx = vm.createContext({ structuredClone });
  vm.runInContext(read('model.js') + read('demo.js') + read('view.js') + ';globalThis.out = { islands, demoSnapshot }', ctx);
  const { islands, demoSnapshot } = ctx.out;
  const snap = demoSnapshot('updates', 'pc');
  const app = (id, more) => Object.assign(snap.apps.find(a => a.id === id), more);
  app('boxcar', { status: 'busy', installed: null });
  app('grabbit', { status: 'busy' });
  app('underpass', { status: 'fail', installed: null });
  const of = islands({ snap, progress: { boxcar: { step: 'download', done: 1, total: 2 } } });
  const see = id => { const { awake, parcel, p } = of.get(id); return [awake, parcel, p]; };
  assert.deepEqual(see('vidsize'), [false, false, 0]); // not installed
  assert.deepEqual(see('boxcar'), [false, false, .425]); // installing: colour climbs
  assert.deepEqual(see('cueform'), [true, true, 0]); // an update waits
  assert.deepEqual(see('grabbit'), [true, true, 0]); // updating: the parcel comes down
  assert.deepEqual(see('ledger'), [true, false, 0]); // made for the phone: in colour
  assert.deepEqual(see('underpass'), [false, false, 0]); // a failed install stays asleep
});

test('an app with no release yet says so instead of "Not checked yet"', () => {
  const { action, line } = load();
  const app = { status: 'absent', newest: null, note: 'Not released yet.' };
  assert.deepEqual(plain(action(app, 'pc')), [null, 'Not released yet']);
  assert.equal(line(app, 'pc'), 'Not released yet');
});

test('what a check found, in words', () => {
  const { checkText, headline, demoSnapshot, demoBackend } = load();
  const report = plain({ checked: 5, updates: [], failed: [], offline: false, list_failed: false, notes_failed: false, limited: false, limited_until: null });
  assert.equal(checkText(report), 'Checked. No app updates.');
  assert.equal(checkText({ ...report, updates: ['Cueform', 'VidSize'] }, '0.2.0'), 'Updates for Cueform and VidSize. Skydock 0.2.0 is out.');
  assert.equal(checkText({ ...report, checked: 0, offline: true, failed: ['Cueform'] }), 'No internet, so nothing was checked.');
  assert.equal(checkText({ ...report, checked: 0, failed: ['Cueform'] }), 'Nothing could be checked. Try again in a little while.');
  assert.match(checkText({ ...report, failed: ['Ledger'] }), /^Could not check Ledger\./);
  assert.match(checkText({ ...report, limited: true, limited_until: 1798000000 }), /^Checked\. No app updates\. GitHub's limit .* after \d\d:\d\d\.$/);
  assert.equal(headline({ ...demoSnapshot('updates', 'pc'), checking: true })[0], 'Checking');
});

test('the steps of an update, and what is said at each', () => {
  const { stepList, stepHint, stepText, fraction, canStop } = load();
  const names = (...a) => plain(stepList(...a)).map(s => s[1]).join(', ');
  assert.equal(names('pc'), 'Download, Check, Install');
  assert.equal(names('pc', { closes: true }), 'Download, Check, Close, Install, Open again');
  assert.equal(names('pc', { self: true }), 'Download, Check, Install, Restart');
  assert.equal(names('phone', { self: true }), 'Download, Check, You say yes');
  const order = ['start', 'download', 'verify', 'close', 'install', 'reopen'].map(step => fraction({ step, done: 1, total: 1 }));
  assert.deepEqual(order, [...order].sort());
  assert.equal(stepText({ step: 'reopen' }), 'Starting it again');
  assert.match(stepHint({ step: 'download', at: 0 }, false, 11e3), /Nothing has arrived/);
  assert.match(stepHint({ step: 'download', at: 0 }, false, 1e3), /Downloading/);
  assert.ok(canStop({ step: 'download' }) && !canStop({ step: 'install' }) && !canStop(undefined));
});

test('the demo check is running until it answers', async () => {
  const { demoBackend } = load();
  const backend = demoBackend('updates', 'pc'), states = [];
  await backend.on('state', s => states.push(s.checking));
  const report = await backend.call('check');
  assert.deepEqual(states, [true, false]);
  assert.equal(report.offline, false);
});
