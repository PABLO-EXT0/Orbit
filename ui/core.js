/* Elements, the plain pages (app, Updates, Settings) and the screen that holds them. orbit.js draws the Home scene.
   Names, versions, notes and errors come from feeds, so everything is built as elements and text. Never as HTML. */
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)');
const SVG = new Set(['svg', 'g', 'path', 'circle', 'ellipse']);
function h(tag, props, ...children) {
  const e = SVG.has(tag) ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'style') for (const [n, x] of Object.entries(v)) e.style.setProperty(n, x);
    else e.setAttribute(k, v === true ? '' : v);
  }
  e.append(...children.flat().filter(c => c != null && c !== false && c !== ''));
  return e;
}

/* Artwork and words that come with Library. A newer catalog can name apps that are not here.
   group: which of the Map's filters shows it (GROUPS). */
const ART = {
  vortexmc: { group: 1, what: 'Minecraft launcher', runs: 'Windows and Linux', icon: 'png', shots: ['pc'] },
  ledger: { group: 2, what: 'Alarms, routine, money, timers', runs: 'Android', icon: 'png', shots: ['phone'] },
  cueform: { group: 1, what: 'Music player with plugins', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
  grabbit: { group: 1, what: 'Video and playlist downloader', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
  vidsize: { group: 1, what: 'Video compressor', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
  lastgig: { group: 3, what: 'Internet quota watcher', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
  sleeve: { group: 2, what: 'Photos and albums', runs: 'Android', icon: 'png', shots: ['phone'] },
  boxcar: { group: 3, what: 'Send photos, videos and files', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
  underpass: { group: 3, what: 'Your own VPN', runs: 'Android and Linux', icon: 'png', shots: ['pc', 'phone'] },
  sweep: { group: 4, what: 'Storage cleaner', runs: 'Android and Linux', icon: 'png', shots: ['pc', 'phone'] },
  backseat: { group: 3, what: 'Your phone as a remote for the laptop', runs: 'Android and Linux', icon: 'png', shots: ['pc', 'phone'] },
  yardshift: { group: 2, what: 'Fleet dispatch and truck assignments', runs: 'Windows, Linux and Android', icon: 'png', shots: ['pc', 'phone'] },
};
const art = id => Object.hasOwn(ART, id) ? ART[id] : null;
const GROUPS = [['all', 'All apps'], ['play', 'Play & media'], ['sun', 'Everyday'], ['wifi', 'Connections'], ['system', 'System']];
/* The apps one filter shows, Library itself among System. null: all of them. */
const inGroup = (apps, group) => !group ? null : [...(group === 4 ? ['orbit'] : []), ...apps.filter(a => art(a.id)?.group === group).map(a => a.id)];
const planet = (app, size) => h('span', { class: 'planet art', style: { '--c': cleanColor(app.color), ...(size && { width: size + 'px', height: size + 'px' }) } });
const icon = (app, n = 44) => art(app.id) ? h('img', { class: 'icon', src: `img/icon-${app.id}.${art(app.id).icon}`, width: n, height: n, alt: '' }) : planet(app, n);

const G = { // small line icons
  home: 'M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0M3 16c3 2 17-5 19-9M12 12h.01',
  search: 'M17 10.500a6.500 6.500 0 1 1-13 0 6.500 6.500 0 0 1 13 0m-1.500 5L21 21', pause: 'M9 6v12M15 6v12', play: 'M8 5l11 7-11 7Z',
  all: 'M4 4h6v6H4zm10 0h6v6h-6zM4 14h6v6H4zm10 0h6v6h-6z', sun: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.500 1.500m11 11L19 19M19 5l-1.500 1.500m-11 11L5 19',
  wifi: 'M3 8.500a15 15 0 0 1 18 0M6 12a10 10 0 0 1 12 0m-9 3.500a5 5 0 0 1 6 0M12 19h.01', system: 'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2M10 10h4v4h-4zM9 2v3m6-3v3M9 19v3m6-3v3M2 9h3m-3 6h3m14-6h3m-3 6h3', updates: 'M12 4v11m-5-5 5 5 5-5M5 20h14', refresh: 'M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4l2-2m0 5v-5h-5', settings: 'M4 7h9m5 0h2M4 17h3m5 0h8M15.5 4.5v5M9.500 14.500v5', back: 'M14 5l-7 7 7 7M8 12h12', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13' };
const stroke = (d, size, width = 2) => h('svg', { width: size, height: size, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, h('path', { d }));

/* ---------- buttons ---------- */
function act(s, app, cls = '') {
  const [command, label] = action(app, s.snap.device), c = `act ${app.status} ${cls}`;
  if (app.status === 'none') return h('span', { class: c }, label);
  // An install reports its progress; removing and going back do not, and cannot be stopped.
  if (app.status === 'busy') return h('button', { class: c, 'data-do': 'cancel', 'data-id': app.id, 'data-stop': app.id, 'aria-label': 'Stop ' + app.name, disabled: !stoppable(s, app.id) }, s.progress[app.id] ? 'Stop' : 'Working');
  return h('button', { class: c, 'data-do': command, 'data-id': app.id, disabled: !command }, label);
}
/* The phone's installer asks the person, and that question can get lost */
const asks = (s, id) => s.snap.device === 'phone' && s.progress[id]?.step === 'confirm';
const stoppable = (s, id) => asks(s, id) || canStop(s.progress[id]);
function allButton(s, cls = '') {
  const n = s.snap.apps.filter(hasUpdate).length;
  return n && s.snap.online ? h('button', { class: 'act all ' + cls, 'data-do': 'all' }, n > 1 ? 'Update all' : 'Update now') : null;
}

/* How far an update is: the number, a bar, the steps and a sentence. tick() keeps it current. */
function tracker(s, id, self = false) {
  const closes = s.closing.has(id) || ['close', 'reopen'].includes(s.progress[id]?.step);
  return h('div', { class: 'track', 'data-track': id },
    h('div', { class: 'track-top' }, h('b', { 'data-pct': id }), h('span', { 'data-pt': id })),
    h('div', { class: 'bar', role: 'progressbar', 'aria-label': 'Update progress', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { 'data-p': id })),
    h('ol', null, stepList(s.snap.device, { self, closes }).map(([step, label]) => h('li', { 'data-step': step }, label))),
    h('p', { 'data-hint': id }),
    s.snap.device === 'phone' && h('button', { class: 'act again', 'data-do': 'again', 'data-id': id, 'data-again': id, hidden: !asks(s, id) }, 'Install'));
}
const tracked = (s, app) => app.status === 'busy' && s.progress[app.id] ? tracker(s, app.id) : null;
function orbitNews(s) {
  const { orbit_update: v, online } = s.snap;
  return v && h('div', { class: 'about' }, h('span', null, h('b', null, `Library ${v} is out`), h('small', null, s.snap.device === 'phone' ? 'Android closes Library to update it.' : 'Library restarts after updating.')),
    h('button', { class: 'act', 'data-do': 'self', disabled: !online }, 'Update Library'));
}

/* aria-disabled rather than disabled, so the button keeps the focus while it works */
function setChecking(b, on) {
  b.setAttribute('aria-disabled', String(on)); b.setAttribute('aria-busy', String(on));
  b.setAttribute('aria-label', on ? 'Checking for new versions' : 'Refresh: get the newest versions');
}
const brand = () => h('div', {class:'brand'}, stroke('M2 5h4v15H2z M9 3h4v17H9z M15 6l4-1 3 14-4 1z',29,1.7),h('b',null,'Library'));
function refreshButton() {
  return h('button', { class: 'refresh', 'data-do': 'check' }, stroke(G.refresh, 22));
}

/* ---------- pages ---------- */
function shot(app, device) {
  const shots = art(app.id)?.shots;
  if (!shots?.length) return null;
  const d = shots.includes(device) ? device : shots[0];
  return h('img', { class: 'shot ' + (d === 'pc' ? 'wide' : 'tall'), src: `img/shot-${app.id}-${d}.webp`, alt: `${app.name} on ${d === 'pc' ? 'a computer' : 'a phone'}`, loading: 'lazy' });
}
const notes = items => h('ul', { class: 'notes' }, items.map(t => h('li', null, t)));
const fail = app => app.status === 'fail' ? h('p', { class: 'fail', role: 'status' }, app.error || 'That did not work. Try again.') : null;
const fact = (name, value) => h('div', null, h('dt', null, name), h('dd', null, value));

function appPage(s, app) {
  const { device, settings } = s.snap, a = art(app.id), here = isInstalled(app) && app.status !== 'busy';
  const releases = app.releases.length ? app.releases : s.history[app.id] ?? [];
  const k = Math.max(0, Math.min(s.pick, releases.length - 1)), r = releases[k];
  const soft = (command, label) => h('button', { class: 'act soft', 'data-do': command, 'data-id': app.id }, label);
  return [
    h('div', { class: 'app-head' }, icon(app, 56), h('div', null, h('h2', null, app.name), a && h('p', null, a.what))),
    h('div', { class: 'app-act' }, act(s, app, 'big'),
      here && app.status !== 'ok' && soft('open', 'Open'),
      here && device === 'pc' && app.has_previous && soft('rollback', 'Go back'),
      here && !app.system && h('button', { class: 'round', 'data-do': 'remove', 'data-id': app.id, 'aria-label': 'Remove ' + app.name }, stroke(G.bin, 22))),
    tracked(s, app),
    fail(app),
    app.after && h('p', { class: 'note' }, app.after),
    // unless the button already says it
    app.note && action(app, device)[1] !== noteText(app) && h('p', { class: 'note' }, app.note),
    app.system && h('p', null, 'Updated by your system.'),
    h('dl', { class: 'facts' },
      app.status !== 'none' && fact('On ' + DEV[device], app.installed ?? (isInstalled(app) ? 'Version not recognised' : 'Not installed')),
      fact('Newest', app.newest ?? (app.note ? 'None yet' : 'Not checked yet')),
      app.status !== 'none' && app.newest != null && fact('Download', app.downloaded ? 'Done' : mb(app.size)),
      a && fact('Made for', a.runs)),
    r ? h('section', { class: 'new' }, h('h3', null, `${k ? 'In' : 'New in'} ${r.version} `, h('small', null, dayText(r.date))), notes(r.notes)) : h('p', null, 'No release notes yet.'),
    releases.length > 1 && h('div', { class: 'vers', role: 'group', 'aria-label': 'Earlier versions' },
      releases.map((v, i) => h('button', { 'data-do': 'pick', 'data-k': i, 'aria-pressed': String(i === k) }, v.version))),
    h('div', {class:'screenshots'}, [shot(app,device), ...(a?.shots.length>1 ? [shot(app, device==='phone'?'pc':'phone')] : [])]),
  ];
}

function updatesPage(s) {
  const { apps, log, online } = s.snap, checking = s.isChecking(), rows = [...wants(s.snap), ...apps.filter(a => a.status === 'busy' || a.status === 'fail')];
  const [title, text] = headline({ ...s.snap, checking }, s.progress);
  return [
    h('header', { class: 'page-head' }, h('div', null, h('h2', null, title), h('p', null, text)), h('div', { class: 'head-act' }, refreshButton(), allButton(s, 'big'))),
    orbitNews(s),
    h('div', { class: 'rows' }, rows.length ? rows.map(a => h('article', { class: 'row' }, icon(a, 52),
      h('div', { class: 'row-t' },
        h('h3', null, h('button', { 'data-do': 'app', 'data-id': a.id }, a.name)),
        h('p', null, `${a.installed ? a.installed + ' to ' : ''}${a.newest ?? 'newest'}, ${a.downloaded ? 'downloaded' : mb(a.size)}`),
        fail(a)),
      act(s, a), tracked(s, a) ?? notes(a.releases[0]?.notes.slice(0, 3) ?? [])))
      : h('p', { class: 'empty' }, online ? 'New versions show up here with what changed and how big they are.' : 'Connect to the internet to check for new versions.')),
    log.length > 0 && h('h3', { class: 'sub' }, 'Installed lately'),
    log.length > 0 && h('ul', { class: 'log' }, log.map(e => {
      const app = apps.find(a => a.id === e.id);
      return h('li', null, app && icon(app, 28), h('b', null, app?.name ?? e.id), h('span', null, e.version), h('time', null, whenText(e.at)));
    })),
  ];
}

function settingsPage(s) {
  const { device, settings, online, orbit_version, checked_at } = s.snap;
  const row = (key, title, text) => h('label', { class: 'set' }, h('span', null, h('b', null, title), h('small', null, text)),
    h('input', { type: 'checkbox', role: 'switch', 'data-set': key, checked: settings[key] }));
  return [
    h('header', { class: 'page-head' }, h('div', null, h('h2', null, 'Settings'), h('p', null, `For ${DEV[device]} only.`))),
    h('div', { class: 'sets' },
      row('check', 'Look for updates every day', 'A check only downloads a few small text files.'),
      row('ask', 'Ask before big downloads', 'Anything over 100 MB waits for a yes.'),
      device === 'phone' ? row('wifi', 'Download on Wi-Fi only', 'Mobile data is never used for apps.') : row('keep', 'Keep the previous version', 'Go back in one click if a new one misbehaves.'),
      row('auto', 'Update on its own', device === 'phone' ? 'Android may still ask you to confirm.' : 'Only while the app is closed.'),
      row('notify', 'Tell me when an update is out', 'One notification, not one per app.')),
    h('div', { class: 'about' }, h('span', null, h('b', null, 'Library ' + orbit_version),
      h('small', null, online ? checkedText(checked_at) : 'No internet. ' + checkedText(checked_at))),
      h('button', { class: 'act soft', 'data-do': 'check', 'aria-disabled': String(s.isChecking()) }, s.isChecking() ? 'Checking' : 'Check now')),
    orbitNews(s),
  ];
}

/* ---------- the screen ---------- */
/* Which control has the focus, so it keeps it when the page is rebuilt */
const focusKey = e => e?.dataset && [e.dataset.do ?? '', e.dataset.id ?? '', e.dataset.k ?? '', e.dataset.tab ?? '', e.dataset.set ?? ''].join('|');

class Screen {
  constructor(el, backend) {
    Object.assign(this, { el, backend, snap: null, progress: {}, history: {}, checking: false, tab: 'home', app: null, group: 0, pick: 0, layout: 'pc', closing: new Set(), self: null, calm: false });
    try { this.calm = localStorage.getItem('orbit.calm') === '1'; } catch { /* nothing is kept here */ }
    el.className = 'screen pc orbit fill'; el.dataset.view = 'home';

    el.append(
      this.scene = h('div', { class: 'scene' }),
      this.header = h('header', { class: 'top' }, brand(),
        this.nav = h('nav', { 'aria-label': 'Library' }, ['home', 'apps', 'updates', 'settings'].map(t =>
          h('button', { 'data-do': 'tab', 'data-tab': t }, stroke(t==='apps'?G.all:t==='home'?'M5 3h14v18H5zM9 7h6M9 16h6M9 13h3':G[t],18), h('span', null, t === 'home' ? 'Covers' : t[0].toUpperCase() + t.slice(1)), h('i', { class: 'badge' })))),
        h('div', { class: 'tools' },
          h('button', { class: 'round find', 'data-do': 'search', 'aria-label': 'Search apps', title: 'Search apps (/)' }, stroke(G.search, 21)),
          this.refresh = refreshButton(),
          this.acts = h('div', { class: 'acts' }))),
      this.hud = h('div', { class: 'hud' }),
      this.footer = h('footer', { class: 'bottom' },
        this.filters = h('div', { class: 'filters', role: 'group', 'aria-label': 'Filter by category' }, GROUPS.map(([g, label], i) =>
          h('button', { 'data-do': 'group', 'data-g': i }, stroke(G[g], 17, 1.75), h('span', null, label)))),
        this.still = h('button', { class: 'round motion', 'data-do': 'calm', 'aria-label': 'Motion' })),
      this.panel = h('main', { class: 'panel', tabindex: -1 }),
      this.back = h('button', { class: 'back', 'data-do': 'back', 'aria-label': 'Back' }, stroke(G.back, 22)),
      this.sheet = h('div', { class: 'sheet', hidden: true }),
      this.launch = h('div', { class: 'sheet launch', hidden: true }),
      this.toast = h('div', { class: 'toast', role: 'status' }));
    this.refresh.hidden = true;
    this.header.querySelector(".tools").append(this.still);
    this.motion();
    el.onclick = e => { const b = e.target.closest('[data-do]'); if (b && !this.dragged) this.do(b.dataset.do, b.dataset); this.dragged = false; };
    el.onchange = e => { const key = e.target.dataset.set; if (key) this.send('set_setting', { key, value: e.target.checked }).then(ok => ok || this.sync()); };
    document.addEventListener('keydown', e => {
      if (!this.snap) return;
      if (!this.self && this.sheet.hidden && (e.key === '/' || (e.key === 'k' && (e.ctrlKey || e.metaKey)))) { e.preventDefault(); this.search(); return; }
      if (e.key !== 'Escape') return;
      if (!this.self) this.stepBack(); else if (this.self.error) this.hideSelf();
    });
    addEventListener('popstate', e => this.popped(e.state?.orbit ?? 0));
  }
  /* Android's Back button walks the web view's history, and leaves Library when there is none. So there is one
     history entry for each step away from Home: a tab, an app's page, a question. */
  depth() { return (this.tab !== 'home') + !!this.app + !this.sheet.hidden + (this.group > 0); }
  stepBack() { if (!this.sheet.hidden) this.close(); else if (this.app || this.tab !== 'home') this.do('back', {}); else if (this.group) this.do('group', { g: 0 }); }
  /* The part of the window the Map has: under the header (on a phone, under the headline) and above the filters */
  chartRect() {
    const W = this.el.clientWidth, top = this.layout === 'pc' ? this.header.offsetHeight : this.hud.offsetTop + this.hud.offsetHeight + 6;
    const h = Math.max(200, this.footer.offsetTop - top), w = Math.min(W, h * 2.6);
    return { x: (W - w) / 2, y: top, w, h };
  }
  motion() {
    this.el.classList.toggle('calm', this.calm);
    this.still.setAttribute('aria-pressed', String(!this.calm)); this.still.title = this.calm ? 'Start the motion' : 'Pause the motion';
    this.still.replaceChildren(stroke(this.calm ? G.play : G.pause, 18));
  }
  /* Find an app by its name or by what it does */
  search() {
    if (!this.snap || !this.sheet.hidden || this.self) return;
    this.opener = focusKey(document.activeElement);
    const field = h('input', { type: 'search', placeholder: 'Find an app', 'aria-label': 'Search apps by name or purpose', autocomplete: 'off', spellcheck: 'false' });
    const results = h('div', { class: 'results' });
    const show = () => {
      const q = field.value.trim().toLowerCase();
      const found = this.snap.apps.filter(a => [a.name, art(a.id)?.what, GROUPS[art(a.id)?.group]?.[1]].join(' ').toLowerCase().includes(q));
      results.replaceChildren(...(found.length ? found.map(a => h('button', { 'data-do': 'found', 'data-id': a.id }, icon(a, 40), h('b', null, a.name), h('span', null, art(a.id)?.what))) : [h('p', null, 'No app matches that. Try “music” or “files”.')]));
    };
    field.oninput = show;
    field.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button')?.click(); } };
    this.sheet.replaceChildren(h('div', { class: 'card finder', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Search apps' },
      h('div', { class: 'finder-top' }, field, h('button', { class: 'act soft', 'data-do': 'no' }, 'Close')), results));
    show();
    this.sheet.hidden = false; this.sheet.classList.add('search'); this.yes = null; this.behind(true); this.trail(); field.focus({ preventScroll: true });
  }
  trail() { // make the history as deep as the screen
    if (this.moving) return;
    const want = this.depth(), at = history.state?.orbit ?? 0;
    for (let i = at + 1; i <= want; i++) history.pushState({ orbit: i }, '');
    if (want < at) { this.moving = true; history.go(want - at); } // answers with a popstate
  }
  popped(at) { // the history moved: by trail() above, or by Back
    if (this.moving) this.moving = false;
    else if (this.snap) {
      this.moving = true; // nothing is added while stepping back
      while (this.depth() > at) this.stepBack();
      this.moving = false;
    }
    this.trail();
  }
  async start() {
    let live = false;
    await this.backend.on('state', snap => { live = true; this.update(snap); });
    await this.backend.on('progress', p => {
      const first = !this.progress[p.id];
      this.progress[p.id] = { ...p, at: Date.now() };
      // the first one of an app brings up its tracker
      if (this.snap) first && p.id !== 'orbit' ? this.sync() : this.tick();
    });
    await this.load(() => live);
    setInterval(() => this.tick(), 2000); // to say when a download has gone quiet
  }
  async load(overtaken = () => false) {
    try { const snap = await this.backend.call('snapshot'); if (!overtaken()) this.update(snap); }
    catch {
      this.hud.replaceChildren(h('h1', null, 'Library could not start'), h('p', null, 'The app list could not be read.'), h('button', { class: 'act', 'data-do': 'retry' }, 'Try again'));
      this.el.dataset.view='home'; this.nav.hidden = true; this.footer.hidden = true;
    }
  }
  update(snap) {
    const before = this.snap, done = [];
    if (!before) this.welcome(snap.orbit_version);
    this.snap = snap; this.nav.hidden = false; this.refresh.hidden = false; this.footer.hidden = false;
    for (const id in this.progress) {
      const app = snap.apps.find(a => a.id === id);
      if (id === 'orbit' || app?.status === 'busy') continue;
      const was = before?.apps.find(a => a.id === id);
      if (app?.status === 'ok' && was?.status === 'busy') done.push(was.installed == null ? `${app.name} is installed.` : `${app.name} is updated to ${app.installed}.`);
      if (app?.status === 'ok' && was?.status === 'busy' && app.after) done.push(app.after);
      delete this.progress[id]; this.closing.delete(id);
    }
    if (done.length) this.say(done.join(' '));
    if (this.app && !this.find(this.app)) this.app = null;
    this.sync();
  }
  /* After Library updated itself, say that it worked */
  welcome(version) {
    try {
      const old = localStorage.getItem('orbit.version');
      localStorage.setItem('orbit.version', version);
      if (old && old !== version) this.say(`Library is updated to ${version}.`);
    } catch { /* nothing is kept here, so nothing is said */ }
  }
  setLayout(layout) {
    this.layout = layout;
    this.el.classList.toggle('pc', layout === 'pc'); this.el.classList.toggle('phone', layout === 'phone');
    if (this.snap) { Home.turn(this); this.sync(); }
  }
  isChecking() { return this.checking || !!this.snap?.checking; }
  /* The button, and the state of the last check as a sentence */
  async check() {
    if (this.isChecking() || Home.asking()) return;
    this.checking = true; this.sync();
    let text, report = null;
    try {
      report = await this.backend.call('check');
      text = checkText(report, this.snap.orbit_update);
    } catch (e) { text = typeof e === 'string' ? e : 'The check did not work. Nothing was changed.'; }
    Home.answer(report); this.checking = false; this.sync();
    await Home.settled(); // say it once the last world has its answer
    this.say(text);
  }
  find(id) { return this.snap.apps.find(a => a.id === id); }
  sync() {
    if (!this.snap) return;
    const { el, tab, app } = this, view = app ? 'app' : tab, active = document.activeElement;
    const inside = [this.hud, this.panel].find(c => c.contains(active)), focused = inside && focusKey(active), id = active?.dataset?.id;
    el.dataset.view = view; el.dataset.app = app || '';
    // The hook for the refresh animation: .screen[data-checking] while GitHub is being asked
    const checking = this.isChecking(), snap = { ...this.snap, checking };
    el.toggleAttribute('data-checking', checking);
    const [title, text] = headline(snap, this.progress), n = wants(this.snap).length;
    const asking = Home.asking(); // the living worlds are still being handed their answers
    const own = snap.orbit_update && snap.online ? h('button', { class: 'act soft', 'data-do': 'self' }, 'Update Library') : null;
    this.hud.replaceChildren(...(asking ? [h('h1', null, 'Checking'), h('p', { role: 'status' }, asking)] : [h('h1', null, title), h('p', { 'data-head': true }, text)]));
    this.acts.replaceChildren(...[own].filter(Boolean));
    el.dataset.group = this.group;
    for (const b of this.filters.children) b.setAttribute('aria-pressed', String(+b.dataset.g === this.group));
    this.footer.inert = view !== 'home' || !this.sheet.hidden || !!this.self;
    this.header.inert = !this.sheet.hidden || !!this.self;
    for (const b of this.nav.children) {
      b.setAttribute('aria-current', !app && b.dataset.tab === tab ? 'page' : 'false');
      if (b.dataset.tab === 'updates') b.querySelector('.badge').textContent = n || '';
    }
    const key = view + app + this.pick, keep = key === this.key ? this.panel.scrollTop : 0;
    const page = view === 'apps' ? Home.appsPage(this) : view === 'app' ? appPage(this, this.find(app)) : view === 'updates' ? updatesPage(this) : view === 'settings' ? settingsPage(this) : [];
    this.panel.replaceChildren(...page.filter(Boolean));
    this.panel.scrollTop = keep; this.key = key; this.panel.inert = view === 'home' || !!this.self; this.hud.inert = view !== 'home' || !!this.self;
    this.refresh.inert = view !== 'home' || !this.sheet.hidden || !!this.self;
    Home.sync(this); this.tick(); this.trail();
    for (const b of el.querySelectorAll('.refresh, .moon')) setChecking(b, checking);
    if (focused) {
      const all = [...inside.querySelectorAll('button:not(:disabled), input')];
      // the same control, or else whatever the same app offers now
      (all.find(e => focusKey(e) === focused) ?? all.find(e => id && e.dataset.id === id) ?? (inside === this.panel ? this.panel : null))?.focus({ preventScroll: true });
    }
  }
  tick() { // called on every step of a download, so it touches as little as possible
    if (!this.snap) return;
    const busy = this.snap.apps.filter(a => a.status === 'busy').map(a => a.id);
    for (const key of this.self ? [...busy, 'orbit'] : busy) {
      const p = this.progress[key], id = CSS.escape(key), self = key === 'orbit';
      const all = q => this.el.querySelectorAll(q);
      all(`[data-p="${id}"]`).forEach(e => e.style.setProperty('--p', fraction(p)));
      all(`[data-pt="${id}"]`).forEach(e => e.textContent = stepText(p));
      all(`[data-pct="${id}"]`).forEach(e => e.textContent = percent(p) + '%');
      all(`[data-hint="${id}"]`).forEach(e => { const t = stepHint(p, self); if (e.textContent !== t) e.textContent = t; });
      all(`[data-stop="${id}"]`).forEach(e => { e.disabled = !stoppable(this, key); });
      all(`[data-again="${id}"]`).forEach(e => { e.hidden = !asks(this, key); });
      all(`[data-track="${id}"]`).forEach(track => {
        track.querySelector('.bar').setAttribute('aria-valuenow', percent(p));
        const steps = [...track.querySelectorAll('li')], at = Math.max(0, steps.findIndex(li => li.dataset.step === p?.step));
        steps.forEach((li, i) => { li.className = i < at ? 'done' : i === at ? 'now' : ''; });
      });
    }
    const head = this.hud.querySelector('[data-head]');
    if (head && busy.length === 1) head.textContent = headline(this.snap, this.progress)[1];
  }
  say(t) { this.toast.textContent = t; this.toast.classList.add('on'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toast.classList.remove('on'), Math.max(3200, t.length * 60)); }
  /* Commands carry app ids and setting names only */
  async send(command, args) {
    try { await this.backend.call(command, args); return true; }
    catch (e) { this.say(typeof e === 'string' ? e : 'That did not work. Nothing was changed.'); return false; }
  }
  ask(title, text, no, yes, run, cls = '') {
    this.opener = focusKey(document.activeElement);
    const cancel = h('button', { class: 'act soft', 'data-do': 'no' }, no);
    this.sheet.replaceChildren(h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      h('h3', null, title), h('p', null, text), h('div', null, cancel, h('button', { class: 'act ' + cls, 'data-do': 'yes' }, yes))));
    this.sheet.hidden = false; this.yes = run; this.behind(true); this.trail(); cancel.focus({ preventScroll: true });
  }
  behind(inert) { for (const e of [this.scene, this.header, this.hud, this.footer, this.refresh, this.panel, this.back]) e.inert = inert; }
  close() {
    this.sheet.hidden = true; this.sheet.classList.remove('search'); this.yes = null; this.behind(false); this.sync();
    [...this.el.querySelectorAll('button')].find(b => focusKey(b) === this.opener && !b.closest('[inert]'))?.focus({ preventScroll: true });
  }
  /* Asks first when an app is open and has to be closed, and before a big download (a size that is not known
     counts as big). A phone's installer closes the app by itself. */
  async download(apps, title, run) {
    if (!this.snap.online) return this.say('There is no internet. Nothing was changed.');
    if (this.looking) return;
    this.looking = true;
    let open = [];
    try { if (this.snap.device === 'pc') open = await this.backend.call('running') ?? []; }
    catch { /* an app that is open is then left alone, and says so */ }
    finally { this.looking = false; }
    const fetched = apps.filter(a => !a.downloaded);
    const shut = apps.filter(a => open.includes(a.id)), big = this.snap.settings.ask && fetched.some(a => a.size == null || a.size > BIG);
    if (!shut.length && !big) return run(false);
    const names = listText(shut.map(a => a.name)), one = shut.length === 1, it = one ? 'it' : 'them';
    const text = [
      shut.length && `${names} ${one ? 'is' : 'are'} open. Library downloads first, then closes ${it}, updates and opens ${it} again where ${it} ${one ? 'was' : 'were'}. An app left only in the tray may stay closed. Save or finish what ${one ? 'it is' : 'they are'} doing.`,
      ...shut.map(a => a.close_note),
      big && `The download is ${totalText(fetched)}. This counts against your internet quota.`,
    ].filter(Boolean).join(' ');
    this.ask(shut.length ? `Close ${names} and update?` : title, text, 'Not now', shut.length ? 'Close and update' : 'Download', () => {
      for (const a of shut) this.closing.add(a.id);
      run(shut.length > 0);
    });
  }
  /* Library's own update has the whole window: it ends by restarting */
  async selfUpdate() {
    if (this.self && !this.self.error) return;
    this.self = { to: this.snap.orbit_update };
    delete this.progress.orbit;
    this.showSelf();
    try {
      await this.backend.call('update_self');
      this.hideSelf(); // still here: it was stopped, or Android was told no
    } catch (e) {
      if (!this.self) return;
      this.self.error = typeof e === 'string' ? e : 'Library could not update itself. The version you have still works.';
      this.showSelf();
    }
  }
  showSelf() {
    const { to, error } = this.self, phone = this.snap.device === 'phone';
    const title = error ? 'Library was not updated' : `Updating Library${to ? ' to ' + to : ''}`;
    this.launch.replaceChildren(h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      !error && h('div', { class: 'orbiting', 'data-p': 'orbit', 'aria-hidden': 'true' }, h('i', { class: 'ring' }), h('i', { class: 'world' }), h('i', { class: 'path' })),
      h('h3', null, title),
      error ? h('p', { class: 'fail', role: 'alert' }, error) : [tracker(this, 'orbit', true),
        h('small', null, phone ? 'Android closes Library to update it. Open it again when that is done.' : 'Leave Library open. It restarts by itself.')],
      h('div', { class: 'card-act' }, error
        ? [h('button', { class: 'act soft', 'data-do': 'self-close' }, 'Close'), h('button', { class: 'act', 'data-do': 'self-retry' }, 'Try again')]
        : h('button', { class: 'act soft', 'data-do': 'cancel', 'data-id': 'orbit', 'data-stop': 'orbit', disabled: !stoppable(this, 'orbit') }, 'Stop'))));
    this.launch.hidden = false; this.behind(true); this.sync();
    this.launch.querySelector('button:not(:disabled)')?.focus({ preventScroll: true });
  }
  hideSelf() {
    this.self = null; delete this.progress.orbit; this.launch.hidden = true; this.behind(false); this.sync();
  }
  async history_of(id) {
    if (this.find(id).releases.length) return;
    try { const list = await this.backend.call('notes', { id }); if (Array.isArray(list)) { this.history[id] = list; this.sync(); } } catch { /* the page says there are none */ }
  }
  do(k, v) {
    if (k === 'retry') return this.load();
    if (!this.snap) return;
    const id = v.id, app = id && this.find(id), was = this.app;
    if (k === 'filter') { this.libraryFilter = +v.k; this.sync(); }
    else if (k === 'slide') Home.move(this, +id);
    else if (k === 'jump') { this.coverId = id; this.sync(); }
    else if (k === 'tab') { this.tab = v.tab; this.app = null; this.sync(); }
    else if (k === 'app') {
      this.coverId = id; this.app = was === id ? null : id; this.pick = 0; this.sync(); Home.kick(id);
      if (this.app) { this.panel.focus({ preventScroll: true }); this.history_of(id); }
    }
    else if (k === 'back') {
      if (was) this.app = null; else this.tab = 'home';
      this.sync();
      const from = was ? `[data-do="app"][data-id="${CSS.escape(was)}"]` : '[data-tab="home"]';
      [...this.el.querySelectorAll(from)].find(e => !e.closest('[inert]'))?.focus({ preventScroll: true });
    }
    else if (k === 'pick') { this.pick = +v.k; this.sync(); }
    else if (k === 'group') { this.group = +v.g; this.sync(); }
    else if (k === 'calm') {
      this.calm = !this.calm; this.motion();
      try { localStorage.setItem('orbit.calm', this.calm ? '1' : '0'); } catch { /* nothing is kept here */ }
    }
    else if (k === 'search') this.search();
    else if (k === 'found') { this.close(); this.app = null; this.do('app', { id }); }
    else if (k === 'open') this.send('open', { id }).then(ok => ok && this.say(`Opening ${app.name}.`));
    else if (k === 'install') this.download([app], `${app.status === 'absent' ? 'Install' : 'Update'} ${app.name}?`, close => this.send('install', { id, close }));
    else if (k === 'all') this.download(wants(this.snap), 'Update everything?', close => this.send('update_all', { close }));
    // Once Android has been asked, stopping means taking the question back. The download is kept.
    else if (k === 'cancel') this.send(asks(this, id) ? 'stop_asking' : 'cancel', { id }).then(ok => ok && this.say('Stopped. Nothing was changed.'));
    else if (k === 'again') this.send('ask_again', { id });
    else if (k === 'check') this.check();
    else if (k === 'self') this.ask('Update Library?', this.snap.device === 'phone' ? 'Library downloads the new version and Android asks you to confirm. Android then closes Library: open it again.' : 'Library downloads the new version, installs it and restarts by itself.', 'Not now', 'Update', () => this.selfUpdate());
    else if (k === 'self-retry') this.selfUpdate();
    else if (k === 'self-close') this.hideSelf();
    else if (k === 'rollback') this.ask(`Go back to the previous ${app.name}?`, 'The version you have now is replaced.', 'Stay', 'Go back', () => this.send('rollback', { id }));
    else if (k === 'remove') this.ask(`Remove ${app.name}?`, [this.snap.device === 'pc' ? 'Its settings and files stay on this PC.' : 'Android also deletes what the app saved on this phone.', app.remove_note].filter(Boolean).join(' '), 'Keep it', 'Remove', () => this.send('remove', { id }), 'bad');
    else if (k === 'yes' || k === 'no') { const run = this.yes; this.close(); if (k === 'yes') run?.(); }
  }
}
