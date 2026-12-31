/* Elements and the screen that holds them: what a press does, and what is asked first. view.js puts it
   into words and buttons, scene/world.js draws the islands.
   Names, versions, notes and errors come from feeds, so everything is built as elements and text. Never as HTML. */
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

/* The phone's installer asks the person, and that question can get lost */
const asks = (s, id) => s.snap.device === 'phone' && s.progress[id]?.step === 'confirm';
const stoppable = (s, id) => asks(s, id) || canStop(s.progress[id]);
/* How far an update is: the number, a bar, the steps and a sentence. tick() keeps it current. */
function tracker(s, id, self = false) {
  const closes = s.closing.has(id) || ['close', 'reopen'].includes(s.progress[id]?.step);
  return h('div', { class: 'track', 'data-track': id },
    h('div', { class: 'track-top' }, h('b', { 'data-pct': id }), h('span', { 'data-pt': id })),
    h('div', { class: 'meter', role: 'progressbar', 'aria-label': 'Update progress', 'aria-valuemin': 0, 'aria-valuemax': 100 }, h('i', { 'data-p': id })),
    h('ol', null, stepList(s.snap.device, { self, closes }).map(([step, label]) => h('li', { 'data-step': step }, label))),
    h('p', { 'data-hint': id }),
    s.snap.device === 'phone' && h('button', { class: 'act again', 'data-do': 'again', 'data-id': id, 'data-again': id, hidden: !asks(s, id) }, 'Install'));
}
/* Which control has the focus, so it keeps it when the page is rebuilt */
const focusKey = e => e?.dataset && [e.dataset.do ?? '', e.dataset.id ?? '', e.dataset.k ?? '', e.dataset.tab ?? '', e.dataset.set ?? ''].join('|');

class Screen {
  constructor(el, backend, scenery = null) {
    Object.assign(this, { el, backend, scenery, snap: null, progress: {}, history: {}, checking: false, tab: 'islands', at: null, more: false, sure: false, pick: 0, layout: 'pc', closing: new Set(), self: null, calm: false, world: null, worldFor: '' });
    try { this.calm = localStorage.getItem('orbit.calm') === '1'; } catch { /* nothing is kept here */ }
    build(this);
    el.onclick = e => { const b = e.target.closest('[data-do]'); if (b) this.do(b.dataset.do, b.dataset); };
    el.onchange = e => {
      const key = e.target.dataset.set;
      if (key === 'calm') return this.do('calm', {});
      if (key) this.send('set_setting', { key, value: e.target.checked }).then(ok => ok || this.sync());
    };
    el.onpointerover = e => { const l = e.target.closest('.lab'); if (l && e.pointerType !== 'touch') this.world?.point(l.dataset.app); };
    el.onpointerout = e => { if (e.target.closest('.lab')) this.world?.point(null); };
    document.addEventListener('keydown', e => this.key_(e));
    addEventListener('popstate', e => this.popped(e.state?.orbit ?? 0));
  }
  key_(e) {
    if (!this.snap) return;
    if (e.key === 'Escape') { if (!this.self) this.stepBack(); else if (this.self.error) this.hideSelf(); return; }
    if (!this.sheet.hidden || this.self || e.target.matches?.('input') || this.tab !== 'islands') return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      const d = e.key === 'ArrowRight' ? 1 : -1;
      if (this.at) this.do('step', { k: d }); else this.world?.nudge(d);
    } else if (e.key === 'Enter' && this.at && !this.more && e.target === document.body) {
      const app = this.find(this.at), [command] = action(app, this.snap.device);
      if (command && command !== 'cancel') this.do(command, { id: app.id });
    }
  }
  /* Android's Back button walks the web view's history, and leaves Orbit when there is none. So there is one
     history entry for each step away from the ring: a tab, an island, its details, a question. */
  depth() { return (this.tab !== 'islands') + !!this.at + this.more + !this.sheet.hidden; }
  stepBack() { if (!this.sheet.hidden) this.close(); else if (this.more || this.at || this.tab !== 'islands') this.do('back', {}); }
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
      // the first one of an app changes what its buttons say
      if (this.snap) first && p.id !== 'orbit' ? this.sync() : this.tick();
    });
    await this.load(() => live);
    setInterval(() => this.tick(), 2000); // to say when a download has gone quiet
  }
  async load(overtaken = () => false) {
    try { const snap = await this.backend.call('snapshot'); if (!overtaken()) this.update(snap); }
    catch {
      this.mid.replaceChildren(h('h1', null, 'Orbit could not start'), h('p', null, 'The app list could not be read.'), h('button', { class: 'act all big', 'data-do': 'retry' }, 'Try again'));
      this.el.classList.add('ring', 'broken');
    }
  }
  update(snap) {
    const before = this.snap, done = [];
    if (!before) this.welcome(snap.orbit_version);
    this.snap = snap; this.el.classList.remove('broken');
    for (const id in this.progress) {
      const app = snap.apps.find(a => a.id === id);
      if (id === 'orbit' || app?.status === 'busy') continue;
      const was = before?.apps.find(a => a.id === id);
      if (app?.status === 'ok' && was?.status === 'busy') {
        done.push(was.installed == null ? `${app.name} is awake.` : `${app.name} ${app.installed} is in.`);
        if (app.after) done.push(app.after);
        this.world?.done(id);
      } else if (app?.status === 'fail') this.world?.fail(id);
      delete this.progress[id]; this.closing.delete(id);
    }
    if (done.length) this.say(done.join(' '));
    if (this.at && !this.find(this.at)) { this.at = null; this.more = false; }
    this.sync(); this.raise();
  }
  /* The islands are built once there is a list of apps, and again if the list changes. Without 3D, or when it
     stops working, the apps are shown as a flat grid with the same words and buttons. */
  async raise() {
    const apps = this.snap.apps, ids = apps.map(a => a.id).join();
    if (!this.scenery || ids === this.worldFor) return;
    this.worldFor = ids;
    try {
      const { createWorld } = await this.scenery();
      if (ids !== this.worldFor) return;
      this.world?.stop(); this.world = null;
      this.world = createWorld(this.stage, apps.map(a => ({ id: a.id, color: cleanColor(a.color) })), {
        pick: id => this.do('go', { id }), step: d => this.do('step', { k: d }), hover: id => hover(this, id),
        labels: v => shown(this, v), place: (id, x, y) => place(this, id, x, y), mid: (x, y) => move(this.mid, x, y),
        veil: v => { this.veil.style.opacity = v; }, lost: () => this.flatten(),
      }, { small: this.layout === 'phone' });
      this.el.classList.remove('flat'); this.sync();
    } catch (e) { console.warn('3D did not start', e); this.flatten(); }
  }
  flatten() {
    const world = this.world; this.world = null;
    try { world?.stop(); } catch { /* it is already gone */ }
    this.stage.replaceChildren(); this.el.classList.add('flat');
    for (const e of [this.labels, this.mid, ...this.labels.children]) e.removeAttribute('style');
    this.sync();
  }
  /* After Orbit updated itself, say that it worked */
  welcome(version) {
    try {
      const old = localStorage.getItem('orbit.version');
      localStorage.setItem('orbit.version', version);
      if (old && old !== version) this.say(`Orbit is updated to ${version}.`);
    } catch { /* nothing is kept here, so nothing is said */ }
  }
  setLayout(layout) {
    this.layout = layout;
    this.el.classList.toggle('pc', layout === 'pc'); this.el.classList.toggle('phone', layout === 'phone');
    if (this.snap) this.sync();
  }
  isChecking() { return this.checking || !!this.snap?.checking; }
  async check() {
    if (this.isChecking()) return;
    this.checking = true; this.world?.spin(); this.sync();
    let text;
    try { text = checkText(await this.backend.call('check'), this.snap.orbit_update); }
    catch (e) { text = typeof e === 'string' ? e : 'The check did not work. Nothing was changed.'; }
    this.checking = false; this.sync();
    this.say(text);
  }
  find(id) { return this.snap.apps.find(a => a.id === id); }
  sync() {
    if (!this.snap) return;
    const active = document.activeElement, key = focusKey(active), id = active?.dataset?.id;
    const inside = [this.mid, this.sayBox, this.panel, this.names, this.labels].find(c => c.contains(active));
    render(this); this.tick(); this.trail();
    if (inside && key && !active.isConnected) {
      const all = [...inside.querySelectorAll('button:not(:disabled), input')];
      // the same control, or else whatever the same app offers now
      (all.find(e => focusKey(e) === key) ?? all.find(e => id && e.dataset.id === id))?.focus({ preventScroll: true });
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
        track.querySelector('.meter').setAttribute('aria-valuenow', percent(p));
        const steps = [...track.querySelectorAll('li')], at = Math.max(0, steps.findIndex(li => li.dataset.step === p?.step));
        steps.forEach((li, i) => { li.className = i < at ? 'done' : i === at ? 'now' : ''; });
      });
    }
    if (busy.length) this.world?.show(islands(this));
  }
  say(t) { this.toast.textContent = t; this.toast.classList.add('in'); clearTimeout(this.tt); this.tt = setTimeout(() => this.toast.classList.remove('in'), Math.max(3200, t.length * 60)); }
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
  behind(inert) { for (const e of [this.stage, this.labels, this.header, this.mid, this.sayBox, this.arrows, this.names, this.panel]) e.inert = inert; }
  close() {
    this.sheet.hidden = true; this.yes = null; this.behind(false); this.sync();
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
      shut.length && `${names} ${one ? 'is' : 'are'} open. Orbit downloads first, then closes ${it}, updates and opens ${it} again where ${it} ${one ? 'was' : 'were'}. An app left only in the tray may stay closed. Save or finish what ${one ? 'it is' : 'they are'} doing.`,
      ...shut.map(a => a.close_note),
      big && `The download is ${totalText(fetched)}. This counts against your internet quota.`,
    ].filter(Boolean).join(' ');
    this.ask(shut.length ? `Close ${names} and update?` : title, text, 'Not now', shut.length ? 'Close and update' : 'Download', () => {
      for (const a of shut) this.closing.add(a.id);
      run(shut.length > 0);
    });
  }
  /* Orbit's own update has the whole window: it ends by restarting */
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
      this.self.error = typeof e === 'string' ? e : 'Orbit could not update itself. The version you have still works.';
      this.showSelf();
    }
  }
  showSelf() {
    const { to, error } = this.self, phone = this.snap.device === 'phone';
    const title = error ? 'Orbit was not updated' : `Updating Orbit${to ? ' to ' + to : ''}`;
    this.launch.replaceChildren(h('div', { class: 'card', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
      !error && h('div', { class: 'orbiting', 'data-p': 'orbit', 'aria-hidden': 'true' }, h('i', { class: 'ring' }), h('i', { class: 'world' }), h('i', { class: 'path' })),
      h('h3', null, title),
      error ? h('p', { class: 'fail', role: 'alert' }, error) : [tracker(this, 'orbit', true),
        h('small', null, phone ? 'Android closes Orbit to update it. Open it again when that is done.' : 'Leave Orbit open. It restarts by itself.')],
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
    if (this.find(id).releases.length || this.history[id]) return;
    try { const list = await this.backend.call('notes', { id }); if (Array.isArray(list)) { this.history[id] = list; this.sync(); } } catch { /* the page says there are none */ }
  }
  /* to an island; null is the ring */
  go(id) {
    this.tab = 'islands'; this.at = id; this.more = false; this.sure = false; this.pick = 0;
    this.sync();
    if (id) this.history_of(id);
  }
  do(k, v) {
    if (k === 'retry') return this.load();
    if (!this.snap) return;
    const id = v.id, app = id && this.find(id);
    if (k === 'go') { if (app) this.go(id); }
    else if (k === 'step') {
      const n = this.snap.apps.length, i = this.snap.apps.findIndex(a => a.id === this.at);
      if (n && i >= 0) this.go(this.snap.apps[(i + +v.k + n) % n].id);
    }
    else if (k === 'tab') {
      this.tab = v.tab; this.at = null; this.more = false; this.sure = false; this.sync();
    }
    else if (k === 'more') {
      if (id) { this.at = id; this.tab = 'islands'; }
      this.more = !this.more; this.sure = false; this.pick = 0; this.sync();
      if (this.more) { this.panel.querySelector('button')?.focus({ preventScroll: true }); this.history_of(this.at); }
    }
    else if (k === 'back') {
      if (this.more) this.more = false; else if (this.at) this.at = null; else this.tab = 'islands';
      this.sure = false; this.sync();
    }
    else if (k === 'pick') { this.pick = +v.k; this.sync(); }
    else if (k === 'sure') { this.sure = !this.sure; this.sync(); }
    else if (k === 'calm') {
      this.calm = !this.calm;
      try { localStorage.setItem('orbit.calm', this.calm ? '1' : '0'); } catch { /* nothing is kept here */ }
      this.sync();
    }
    else if (k === 'open') {
      this.world?.dive(true); setTimeout(() => this.world?.dive(false), 1300);
      this.send('open', { id }).then(ok => ok && this.say(`Opening ${app.name}.`));
    }
    else if (k === 'install') { this.world?.kick(id); this.download([app], `${app.status === 'absent' ? 'Install' : 'Update'} ${app.name}?`, close => this.send('install', { id, close })); }
    else if (k === 'all') this.download(wants(this.snap), 'Update everything?', close => this.send('update_all', { close }));
    // Once Android has been asked, stopping means taking the question back. The download is kept.
    else if (k === 'cancel') this.send(asks(this, id) ? 'stop_asking' : 'cancel', { id }).then(ok => ok && this.say('Stopped. Nothing was changed.'));
    else if (k === 'again') this.send('ask_again', { id });
    else if (k === 'check') this.check();
    else if (k === 'self') this.ask('Update Orbit?', this.snap.device === 'phone' ? 'Orbit downloads the new version and Android asks you to confirm. Android then closes Orbit: open it again.' : 'Orbit downloads the new version, installs it and restarts by itself.', 'Not now', 'Update', () => this.selfUpdate());
    else if (k === 'self-retry') this.selfUpdate();
    else if (k === 'self-close') this.hideSelf();
    else if (k === 'rollback') this.ask(`Go back to the previous ${app.name}?`, 'The version you have now is replaced.', 'Stay', 'Go back', () => this.send('rollback', { id }));
    // asked in the details, where the button is
    else if (k === 'remove') { this.sure = false; this.sync(); this.send('remove', { id }).then(ok => ok && this.say(`${app.name} is asleep. Install it again any time.`)); }
    else if (k === 'yes' || k === 'no') { const run = this.yes; this.close(); if (k === 'yes') run?.(); }
  }
}
