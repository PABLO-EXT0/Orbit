/* The state, the actions and the plain pages (app info, Updates, Settings). orbit.js draws the Home scene.
   DESIGNS.orbit = { mount(screen), sync(screen), tick(screen) }: build once, after a change, on every download step. */
const DESIGNS = {}, SCREENS = [];
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const mb = n => (n < 10 ? n.toFixed(1) : Math.round(n)) + ' MB';
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const DEV = { pc: 'this PC', phone: 'this phone' }, OTHER = { pc: 'On your phone', phone: 'On your PC' };

const State = { online: true, have: {}, job: {}, log: {}, set: {}, start: 'updates' };
function reset(start) {
  for (const d of ['pc', 'phone']) for (const id in State.job[d] || {}) clearInterval(State.job[d][id].t);
  State.start = start; State.online = start !== 'offline';
  State.have = structuredClone(STARTS[start === 'offline' ? 'updates' : start]);
  State.job = { pc: {}, phone: {} };
  State.log = { pc: start === 'first' ? [] : [['grabbit', '1.6.9', 'Yesterday']], phone: start === 'first' ? [] : [['cueform', '0.1.87', 'Yesterday']] };
  State.set = { pc: { check: 1, ask: 1, notify: 1, auto: 0, keep: 0 }, phone: { check: 1, ask: 1, notify: 1, auto: 0, wifi: 1 } };
}
reset('updates');

const newest = id => byId[id].rel[0][0];
const have = (d, id) => { const i = State.have[d][id]; return i == null ? null : byId[id].rel[i][0]; };
/* none: not made for this device. absent, update, ok: as they say. busy: downloading or installing. fail: last try failed */
function status(d, id) {
  if (!byId[id][d]) return 'none';
  const j = State.job[d][id]; if (j) return j.fail ? 'fail' : 'busy';
  const i = State.have[d][id]; return i == null ? 'absent' : i > 0 ? 'update' : 'ok';
}
const wants = d => APPS.filter(a => a[d] && (State.have[d][a.id] ?? 0) > 0);
const total = (d, list) => list.reduce((n, a) => n + a[d].size, 0);
const progress = (d, id) => State.job[d][id]?.p ?? 0;

function line(d, id) { // one short sentence on where an app stands
  const s = status(d, id), a = byId[id], j = State.job[d][id];
  return { none: OTHER[d], absent: 'Not installed, ' + mb(a[d]?.size ?? 0), update: `${newest(id)} is ready`, ok: have(d, id), busy: j?.step, fail: 'Failed' }[s];
}
function headline(d) {
  const w = wants(d), jobs = Object.values(State.job[d]).filter(j => !j.fail).length, none = Object.values(State.have[d]).every(v => v == null);
  if (jobs) return ['Working on ' + (jobs === 1 ? 'one app' : jobs + ' apps'), 'You can keep using the others.'];
  if (!State.online) return ['No internet', 'Your installed apps still open. Last checked at 10:58.'];
  if (none) return ['Nothing here yet', 'Pick the first app to install.'];
  if (w.length) return [w.length === 1 ? 'One update' : ['', '', 'Two', 'Three', 'Four', 'Five'][w.length] + ' updates', `${w.map(a => a.name).join(', ').replace(/, ([^,]*)$/, ' and $1')}. ${mb(total(d, w))} to download.`];
  return ['All up to date', 'Checked just now.'];
}

/* ---------- buttons ---------- */
function act(d, id, cls = '') {
  const s = status(d, id), a = byId[id], b = (k, t, x = '') => `<button class="act ${s} ${cls}" data-do="${k}" data-id="${id}" ${x}>${t}</button>`;
  if (s === 'none') return `<span class="act none ${cls}">${OTHER[d]}</span>`;
  if (s === 'busy') return b('cancel', `<i class="fill" data-p="${id}"></i><span data-pt="${id}">${State.job[d][id].step}</span>`, `aria-label="Cancel ${a.name}"`);
  if (s === 'fail') return b('install', 'Try again');
  if (s === 'ok') return b('open', 'Open');
  return b('install', s === 'update' ? 'Update' : 'Install');
}
const allBtn = (d, cls = '') => wants(d).filter(a => status(d, a.id) === 'update').length > (cls.includes('one') ? 0 : 0) && State.online ? `<button class="act all ${cls}" data-do="all">Update ${wants(d).length > 1 ? 'all' : 'now'}</button>` : '';
const icon = (id, n = 44) => `<img class="icon" src="${ICON[id]}" width="${n}" height="${n}" alt="">`;
const G = { // small line icons
  home: 'M4 11 12 4l8 7v9h-5v-6H9v6H4z', updates: 'M12 4v11m-5-5 5 5 5-5M5 20h14', settings: 'M4 7h9m5 0h2M4 17h3m5 0h8M15.5 4.5v5M9.500 14.500v5', back: 'M14 5l-7 7 7 7M8 12h12', x: 'M6 6l12 12M18 6 6 18', ok: 'M5 12.500l4.500 4.500L19 7.500', folder: 'M3 6h6l2 2h10v11H3z', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' };
const g = (k, n = 22) => `<svg width="${n}" height="${n}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${G[k]}"/></svg>`;

/* ---------- pages ---------- */
function shot(d, id) {
  const land = d === 'pc';
  if (id === 'ledger') return `<div class="shot led">${dots('06:30')}</div>`;
  if (!byId[id][d]) d = d === 'pc' ? 'phone' : 'pc';
  return `<img class="shot ${d === 'pc' ? 'wide' : 'tall'}" src="img/shot-${id}-${d}.webp" alt="${byId[id].name} on ${land ? 'a computer' : 'a phone'}" loading="lazy">`;
}
/* Ledger 2.0 draws numbers with dots, so its picture here is drawn the same way */
const FONT = { '0r': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'], '3r': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'], '6r': ['01110', '10000', '10000', '11110', '10001', '10001', '01110'], ':r': ['0', '0', '1', '0', '1', '0', '0'] };
function dots(text) {
  let x = 3, out = '', lit = new Set();
  for (const c of text) { const m = FONT[c + 'r']; m.forEach((r, y) => [...r].forEach((v, i) => v === '1' && lit.add((x + i) + ',' + (y + 3)))); x += m[0].length + 1; }
  const W = x + 2, H = 13;
  for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { const on = lit.has(i + ',' + y); out += `<circle cx="${i * 10 + 5}" cy="${y * 10 + 5}" r="${on ? 4 : 2}" fill="${on ? '#ff7a3d' : ['#2b2b31', '#3a1f2b', '#1c2f27', '#1d2a3b'][(i * 7 + y * 3) % 11 % 4]}"/>`; }
  return `<svg viewBox="0 0 ${W * 10} ${H * 10}" role="img" aria-label="Ledger showing 06:30 in small lights">${out}</svg>`;
}
const list = items => `<ul class="notes">${items.map(t => `<li>${esc(t)}</li>`).join('')}</ul>`;
function appPage(s) {
  const d = s.dev, id = s.app, a = byId[id], st = status(d, id), h = have(d, id), k = s.pick ?? 0, r = a.rel[k], j = State.job[d][id];
  return `<div class="app-head">${icon(id, 56)}<div><h2>${a.name}</h2><p>${a.what}</p></div></div>
  <div class="app-act">${act(d, id, 'big')}${st === 'update' ? `<button class="act soft" data-do="open" data-id="${id}">Open</button>` : ''}${h && st !== 'busy' ? `<button class="round" data-do="remove" data-id="${id}" aria-label="Remove ${a.name}">${g('bin')}</button>` : ''}</div>
  ${st === 'fail' ? `<p class="fail" role="status">${j.fail}</p>` : ''}
  <dl class="facts">${st === 'none' ? '' : `<div><dt>On ${DEV[d]}</dt><dd>${h ?? 'Not installed'}</dd></div>`}<div><dt>Newest</dt><dd>${newest(id)}</dd></div>${a[d] ? `<div><dt>Download</dt><dd>${mb(a[d].size)}</dd></div>` : ''}<div><dt>Made for</dt><dd>${a.runs}</dd></div></dl>
  <section class="new"><h3>${k ? 'In' : 'New in'} ${r[0]} <small>${r[1]}</small></h3>${list(r[2])}</section>
  <div class="vers" role="group" aria-label="Earlier versions">${a.rel.map((v, i) => `<button data-do="pick" data-k="${i}" aria-pressed="${i === k}">${v[0]}</button>`).join('')}</div>
  ${shot(d, id)}`;
}
function updatesPage(s) {
  const d = s.dev, w = wants(d), busy = APPS.filter(a => ['busy', 'fail'].includes(status(d, a.id)) && !w.includes(a)), rows = [...w, ...busy], [h, p] = headline(d);
  return `<header class="page-head"><div><h2>${h}</h2><p>${p}</p></div>${allBtn(d, 'big')}</header>
  <div class="rows">${rows.map(a => `<article class="row" style="--c:${a.color}">${icon(a.id, 52)}<div class="row-t"><h3><button data-do="app" data-id="${a.id}">${a.name}</button></h3><p>${have(d, a.id) ? have(d, a.id) + ' to ' : ''}${newest(a.id)}, ${mb(a[d].size)}</p>${State.job[d][a.id]?.fail ? `<p class="fail">${State.job[d][a.id].fail}</p>` : ''}</div>${act(d, a.id)}${list(a.rel[0][2].slice(0, 3))}</article>`).join('') || `<p class="empty">${State.online ? 'New versions show up here with what changed and how big they are.' : 'Connect to the internet to check for new versions.'}</p>`}</div>
  ${State.log[d].length ? `<h3 class="sub">Installed lately</h3><ul class="log">${State.log[d].map(([id, v, t]) => `<li>${icon(id, 28)}<b>${byId[id].name}</b><span>${v}</span><time>${t}</time></li>`).join('')}</ul>` : ''}`;
}
function settingsPage(s) {
  const d = s.dev, v = State.set[d], row = (k, t, p) => `<label class="set"><span><b>${t}</b><small>${p}</small></span><input type="checkbox" role="switch" data-set="${k}" ${v[k] ? 'checked' : ''}></label>`;
  return `<header class="page-head"><div><h2>Settings</h2><p>For ${DEV[d]} only.</p></div></header>
  <div class="sets">${row('check', 'Look for updates every day', 'A check only downloads a few small text files.')}${row('ask', 'Ask before big downloads', 'Anything over 100 MB waits for a yes.')}
  ${d === 'phone' ? row('wifi', 'Download on Wi-Fi only', 'Mobile data is never used for apps.') : row('keep', 'Keep the previous version', 'Go back in one click if a new one misbehaves.')}
  ${row('auto', 'Update on its own', d === 'phone' ? 'Android may still ask you to confirm.' : 'Only while the app is closed.')}${row('notify', 'Tell me when an update is out', 'One notification, not one per app.')}</div>
  <div class="about"><span><b>Orbit 1.0.0</b><small>${State.online ? 'Up to date. Orbit updates itself the same way.' : 'Not checked, there is no internet.'}</small></span><button class="act soft" data-do="check">Check now</button></div>`;
}

/* ---------- a device screen ---------- */
class Screen {
  constructor(el, dev, design) {
    Object.assign(this, { el, dev, design, tab: 'home', app: null, pick: 0 }); SCREENS.push(this);
    el.className = `screen ${dev} ${design}`;
    el.innerHTML = `<div class="scene"></div><div class="hud"></div><main class="panel" tabindex="-1"></main>
      <nav aria-label="Orbit">${['home', 'updates', 'settings'].map(t => `<button data-do="tab" data-tab="${t}">${g(t)}<span>${t[0].toUpperCase() + t.slice(1)}</span><i class="badge"></i></button>`).join('')}</nav>
      <button class="back" data-do="back" aria-label="Back">${g('back')}</button>
      ${dev === 'pc' ? `<div class="win" aria-hidden="true"><i></i><i></i><i></i></div>` : ''}<div class="sheet" hidden></div><div class="toast" role="status"></div>`;
    for (const k of ['scene', 'hud', 'panel', 'sheet', 'toast']) this[k] = el.querySelector('.' + k);
    el.onclick = e => { const b = e.target.closest('[data-do]'); if (b && !this.dragged) this.do(b.dataset.do, b.dataset, b); this.dragged = false; };
    el.onkeydown = e => { if (e.key === 'Escape') this.sheet.hidden ? this.do('back', {}) : this.do('no', {}); if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('g[data-do]')) { e.preventDefault(); this.do(e.target.dataset.do, e.target.dataset); } };
    el.onchange = e => { const k = e.target.dataset.set; if (k) State.set[dev][k] = +e.target.checked; };
    DESIGNS[design].mount(this); this.sync();
  }
  sync() {
    const { el, dev, tab, app } = this, view = app ? 'app' : tab;
    el.dataset.view = view; el.dataset.app = app || '';
    const [h, p] = headline(dev), n = wants(dev).length;
    this.hud.innerHTML = `<h1>${h}</h1><p>${p}</p>${allBtn(dev)}`;
    el.querySelectorAll('nav button').forEach(b => { b.setAttribute('aria-current', !app && b.dataset.tab === tab ? 'page' : 'false'); if (b.dataset.tab === 'updates') b.querySelector('.badge').textContent = n || ''; });
    const key = view + app + this.pick, keep = key === this.key ? this.panel.scrollTop : 0;
    this.panel.innerHTML = view === 'app' ? appPage(this) : view === 'updates' ? updatesPage(this) : view === 'settings' ? settingsPage(this) : '';
    this.panel.scrollTop = keep; this.key = key; this.panel.inert = view === 'home'; this.hud.inert = view !== 'home';
    DESIGNS[this.design].sync(this); this.tick();
  }
  tick() { // called on every step of a download, so it touches as little as possible
    for (const id in State.job[this.dev]) {
      const j = State.job[this.dev][id];
      this.el.querySelectorAll(`[data-p="${id}"]`).forEach(e => e.style.setProperty('--p', j.p));
      this.el.querySelectorAll(`[data-pt="${id}"]`).forEach(e => e.textContent = j.step);
    }
    DESIGNS[this.design].tick?.(this);
  }
  say(t) { this.toast.textContent = t; this.toast.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toast.classList.remove('on'), 2600); }
  ask(html, yes, cls = '') { this.sheet.innerHTML = `<div class="card ${cls}" role="dialog" aria-modal="true">${html}</div>`; this.sheet.hidden = false; this.yes = yes; this.sheet.querySelector('button')?.focus({ preventScroll: true }); }
  do(k, v) {
    const { dev: d } = this, id = v.id;
    if (k === 'tab') { this.tab = v.tab; this.app = null; this.sync(); }
    else if (k === 'app') { this.app = this.app === id ? this.app : id; this.pick = 0; this.sync(); this.panel.focus({ preventScroll: true }); }
    else if (k === 'back') { if (this.app) this.app = null; else this.tab = 'home'; this.sync(); }
    else if (k === 'pick') { this.pick = +v.k; this.sync(); }
    else if (k === 'open') this.say(`${byId[id].name} would open here.`);
    else if (k === 'install') this.want(id);
    else if (k === 'cancel') { const j = State.job[d][id]; clearInterval(j.t); delete State.job[d][id]; this.say('Stopped. Nothing was changed.'); refresh(d); }
    else if (k === 'all') wants(d).forEach((a, i) => setTimeout(() => status(d, a.id) === 'update' && this.start(a.id), i * 500));
    else if (k === 'check') this.say(State.online ? 'Checked all your apps just now.' : 'No internet, so nothing was checked.');
    else if (k === 'remove') this.ask(`<h3>Remove ${byId[id].name}?</h3><p>${d === 'pc' ? 'Its settings and files stay on this PC.' : 'Android also deletes what the app saved on this phone.'}</p><div><button class="act soft" data-do="no">Keep it</button><button class="act bad" data-do="yes">Remove</button></div>`, () => { State.have[d][id] = null; this.say(byId[id].name + ' is removed.'); refresh(d); });
    else if (k === 'yes' || k === 'no') { this.sheet.hidden = true; const f = this.yes; this.yes = null; k === 'yes' ? f?.() : this.nope?.(); this.nope = null; }
  }
  want(id) {
    const a = byId[id], size = a[this.dev].size;
    if (State.set[this.dev].ask && size > 100 && State.online) this.ask(`${icon(id, 48)}<h3>Download ${mb(size)}?</h3><p>${a.name} is the largest of your apps on the PC. This counts against your internet quota.</p><div><button class="act soft" data-do="no">Not now</button><button class="act" data-do="yes">Download</button></div>`, () => this.start(id));
    else this.start(id);
  }
  start(id) {
    const d = this.dev, a = byId[id], j = State.job[d][id] = { p: 0, step: 'Starting' }, size = a[d].size, up = State.have[d][id] != null;
    refresh(d);
    const T = 2600 + size * 14, t0 = performance.now();
    j.t = setInterval(() => {
      const t = (performance.now() - t0) / T;
      if (!State.online && t > .12) { clearInterval(j.t); j.p = 0; j.fail = 'There is no internet. Nothing was changed.'; return refresh(d); }
      if (t < .85) { j.p = t / .85 * .9; j.step = `${mb(Math.max(.1, size * t / .85))} of ${mb(size)}`; }
      else if (t < 1) { j.p = .9 + (t - .85) / .15 * .1; j.step = 'Checking the file'; }
      else {
        clearInterval(j.t); j.p = 1; j.step = d === 'phone' ? 'Waiting for you' : 'Installing';
        const done = () => { delete State.job[d][id]; State.have[d][id] = 0; State.log[d].unshift([id, newest(id), 'Just now']); this.say(`${a.name} ${newest(id)} is ready.`); refresh(d); };
        if (d === 'phone') this.confirm(id, up, done); else setTimeout(() => State.job[d][id] === j && done(), 600);
      }
      SCREENS.forEach(s => s.dev === d && s.tick());
    }, 60);
  }
  confirm(id, up, done) { // Android's own question; two apps wait for each other
    if (!this.sheet.hidden) return setTimeout(() => State.job.phone[id] && this.confirm(id, up, done), 300);
    this.nope = () => { delete State.job.phone[id]; this.say('Not installed. Nothing was changed.'); refresh('phone'); };
    this.ask(`<div class="sys">${icon(id, 32)}<b>${byId[id].name}</b></div><p>Do you want to ${up ? 'update' : 'install'} this app?${up ? ' Your data stays.' : ''}</p><div><button data-do="no">Cancel</button><button data-do="yes">${up ? 'Update' : 'Install'}</button></div>`, done, 'android');
  }
}
const refresh = d => SCREENS.forEach(s => s.dev === d && s.sync());
