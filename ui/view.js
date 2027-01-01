/* The words and buttons over the world, as the approved drawing has them: the ring's middle, one island's
   words, the lists beside it and the header. core.js decides; this only shows. */

/* The line each island introduces itself with. An app from a newer list uses its name's place only. */
const TAGS = {
  vortexmc: 'Every world is an island. Pick one and press Play.',
  cueform: 'Your music as a landscape, with lyrics that keep time.',
  boxcar: 'Load a train with files and send it to your phone, or back.',
  grabbit: 'Puts a Download button on every video it finds.',
  sleeve: 'Every day is a card in a stack of your photos.',
  underpass: 'Your traffic takes the underpass, through your own server.',
  ledger: 'Alarms, routine, money and timers, drawn in dots of light.',
  backseat: 'Your laptop on your phone. See it, touch it and hear it.',
  vidsize: 'Pull the waterline down to the size you want.',
  spool: 'Your videos live on your PC. Watch them on your phone.',
  lastgig: 'Your internet as a house. Every app has a door you can shut.',
  yardshift: 'Drag trucks onto the board and let it fill the gaps.',
};
const ICONS = { vortexmc: 'png', ledger: 'png', cueform: 'png', grabbit: 'png', vidsize: 'png', lastgig: 'png', sleeve: 'png', boxcar: 'png', underpass: 'png', backseat: 'png', yardshift: 'png', spool: 'webp' };
/* Ring order: neighbours in the list are neighbours in the sky. */
const RING = ['vortexmc', 'cueform', 'boxcar', 'grabbit', 'sleeve', 'underpass', 'ledger', 'backseat', 'vidsize', 'spool', 'lastgig', 'yardshift'];

const G = { // small line icons
  islands: 'M4 11h16c-1 5-4 9-8 9s-7-4-8-9M9 11V7m0 0a3 3 0 1 1 5 0c0 1-1 2-2.500 2S9 8 9 7', updates: 'M4 8l8-4 8 4v9l-8 4-8-4zM4 8l8 4 8-4M12 12v9',
  settings: 'M4 7h9m5 0h2M4 17h3m5 0h8M15.500 4.500v5M9.500 14.500v5', refresh: 'M20 11a8 8 0 0 0-14-4L4 9m0-5v5h5M4 13a8 8 0 0 0 14 4l2-2m0 5v-5h-5',
  prev: 'M15 5l-7 7 7 7', next: 'M9 5l7 7-7 7', x: 'M6 6l12 12M18 6L6 18', bin: 'M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13',
};
const stroke = (d, width = 2.4) => h('svg', { viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', 'stroke-width': width, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' }, h('path', { d }));
const icon = (app, size = 40) => ICONS[app.id]
  ? h('img', { class: 'icon', src: `img/icon-${app.id}.${ICONS[app.id]}`, width: size, height: size, alt: '' })
  : h('span', { class: 'icon dot', style: { '--c': cleanColor(app.color), width: size + 'px', height: size + 'px' } });
const color = app => ({ '--c': cleanColor(app.color) });
const here = s => s.snap.device === 'pc' ? 'this PC' : 'this phone';
const inRingOrder = apps => [...apps].sort((a, b) => (RING.indexOf(a.id) + 1 || 99) - (RING.indexOf(b.id) + 1 || 99));
/* Installed, or in colour because it is made for the other device */
const awake = app => app.status === 'none' || isInstalled(app);

/* What each island shows */
function islands(s) {
  return new Map(s.snap.apps.map(app => {
    const busy = app.status === 'busy', installed = isInstalled(app);
    const behind = app.status === 'fail' && installed && app.newest != null && app.installed !== app.newest;
    return [app.id, { awake: awake(app) && !(busy && app.installed == null), busy, parcel: hasUpdate(app) || behind || (busy && app.installed != null), p: busy ? fraction(s.progress[app.id]) : 0 }];
  }));
}

/* One sentence on where an app stands */
function standing(s, app) {
  if (app.old_copy && app.status === 'ok') return 'Remove the old copy first';
  return {
    none: s.snap.device === 'pc' ? 'Made for Android only' : 'Made for computers only',
    absent: app.newest == null ? noteText(app) ?? 'Not installed' : app.downloaded ? 'Downloaded, not installed' : `Not installed, ${mb(app.size)}`,
    update: `${app.newest ?? 'An update'} is ${app.downloaded ? 'downloaded' : `ready, ${mb(app.size)}`}`,
    unknown: 'Installed, version not recognised',
    ok: app.installed ? `Version ${app.installed}, up to date` : 'Installed',
    busy: app.installed == null ? 'Waking up' : 'The new version is on its way',
    fail: isInstalled(app) ? 'Your version still works' : 'Nothing was changed',
  }[app.status] ?? '';
}

function act(s, app, cls = '') {
  const [command, label] = action(app, s.snap.device), c = `act ${app.status} ${cls}`;
  // An install reports its progress; removing and going back do not, and cannot be stopped.
  if (app.status === 'busy') return h('button', { class: `act busy ${cls}`, 'data-do': 'cancel', 'data-id': app.id, 'data-stop': app.id, 'data-p': app.id, 'aria-label': 'Stop ' + app.name, disabled: !stoppable(s, app.id) },
    h('i'), h('span', { 'data-pt': app.id }, 'Working'), stroke(G.x, 3));
  if (!command) return h('span', { class: `act no ${cls}` }, label);
  return h('button', { class: c, 'data-do': command, 'data-id': app.id }, label);
}
/* Android's question can get lost, so it can be asked for again */
const again = (s, app) => app.status === 'busy' && s.snap.device === 'phone' &&
  h('button', { class: 'act soft', 'data-do': 'again', 'data-id': app.id, 'data-again': app.id, hidden: !asks(s, app.id) }, 'Install');
const allButton = (s, cls = '') => {
  const n = wants(s.snap).length;
  return n && s.snap.online ? h('button', { class: 'act all ' + cls, 'data-do': 'all' }, n > 1 ? 'Update all' : 'Update') : null;
};
const selfButton = (s, cls = '') => s.snap.orbit_update && s.snap.online ? h('button', { class: 'act all ' + cls, 'data-do': 'self' }, 'Update Skydock') : null;

/* ---------- the parts that stay ---------- */
function build(s) {
  const arrow = (k, label, d) => h('button', { 'data-do': 'step', 'data-k': k, 'aria-label': label }, stroke(d));
  s.el.className = 'app pc flat ring';
  s.el.append(
    s.stage = h('div', { class: 'stage' }),
    s.labels = h('div', { class: 'labels' }),
    s.mid = h('div', { class: 'mid', role: 'status' }, h('h1', null, 'Skydock')),
    s.sayBox = h('div', { class: 'say' }),
    s.arrows = h('div', { class: 'ar' }, arrow(-1, 'Previous app', G.prev), arrow(1, 'Next app', G.next)),
    s.names = h('nav', { class: 'names', 'aria-label': 'All apps' }),
    s.panel = h('aside', { class: 'panel', tabindex: -1 }),
    s.header = h('header', { class: 'top' },
      h('button', { class: 'brand', 'data-do': 'tab', 'data-tab': 'islands' }, 'Skydock'),
      s.tabs = h('nav', { class: 'tabs', 'aria-label': 'Skydock' }, ['islands', 'updates', 'settings'].map(t =>
        h('button', { 'data-do': 'tab', 'data-tab': t }, stroke(G[t], 2), h('span', null, t[0].toUpperCase() + t.slice(1)), h('i', { class: 'badge' })))),
      s.chk = h('button', { class: 'round chk', 'data-do': 'check', 'aria-label': 'Check for new versions' }, stroke(G.refresh))),
    s.veil = h('div', { class: 'veil' }),
    s.sheet = h('div', { class: 'sheet', hidden: true }),
    s.launch = h('div', { class: 'sheet launch', hidden: true }),
    s.toast = h('div', { class: 'toast', role: 'status' }));
  s.labelFor = new Map();
}

/* ---------- one island ---------- */
function sayParts(s, app) {
  const tag = TAGS[app.id] ?? '', words = app.status === 'fail' ? app.error || 'That did not work. Try again.' : app.after || tag;
  const openToo = isInstalled(app) && ['update', 'unknown', 'fail'].includes(app.status);
  return [
    icon(app, 96),
    h('h1', null, app.name),
    words && h('p', { class: app.status === 'fail' ? 'err' : '' }, words),
    h('small', null, standing(s, app)),
    app.system && h('small', null, 'Updated by your system.'),
    app.note && action(app, s.snap.device)[1] !== noteText(app) && h('small', null, app.note),
    h('div', { class: 'row' }, act(s, app, 'big'), again(s, app),
      openToo && h('button', { class: 'act soft big', 'data-do': 'open', 'data-id': app.id }, 'Open'),
      h('button', { class: 'act soft big', 'data-do': 'more' }, app.status === 'update' ? 'What’s new' : 'Details')),
  ];
}

/* ---------- the panel ---------- */
const notes = (items, cls = 'news') => h('ul', { class: cls }, items.map(t => h('li', null, t)));

function updatesPanel(s) {
  const { apps, log, online, orbit_update } = s.snap, checking = s.isChecking(), ups = wants(s.snap);
  const rows = [...ups, ...apps.filter(a => a.status === 'busy' || a.status === 'fail')];
  const title = checking ? 'Checking' : !online ? 'No internet' : ups.length ? `${ups.length} update${ups.length > 1 ? 's' : ''}` : orbit_update ? 'Skydock update' : 'All up to date';
  const text = checking ? 'Looking for new versions.' : !online ? 'Your apps still open. Updates wait until you are back.' : ups.length ? toFetch(ups) : checkedText(s.snap.checked_at);
  return [
    h('h2', null, title), h('p', { class: 'mut' }, text),
    orbit_update && h('article', null, h('div', null, h('h3', null, `Skydock ${orbit_update}`), selfButton(s)),
      h('p', null, s.snap.device === 'phone' ? 'Android closes Skydock to update it.' : 'Skydock restarts after updating.')),
    rows.map(a => h('article', { style: color(a) },
      h('div', null, h('h3', null, h('button', { 'data-do': 'go', 'data-id': a.id }, a.name)), act(s, a), again(s, a)),
      h('small', null, `${a.installed ? a.installed + ' to ' : ''}${a.newest ?? 'newest'}, ${a.downloaded ? 'downloaded' : mb(a.size)}`),
      a.status === 'fail' ? h('p', { class: 'err' }, a.error || 'That did not work. Try again.')
        : a.status === 'busy' && s.progress[a.id] ? tracker(s, a.id) : h('p', null, a.releases[0]?.notes[0] ?? ''))),
    ups.length > 1 && allButton(s, 'big'),
    log.length > 0 && h('h4', null, 'Lately'),
    log.length > 0 && h('ul', { class: 'log' }, log.slice(0, 3).map(e =>
      h('li', null, h('b', null, apps.find(a => a.id === e.id)?.name ?? e.id), h('span', null, e.version), h('time', null, whenText(e.at))))),
  ];
}

function settingsPanel(s) {
  const { device, settings, online, orbit_version, checked_at, orbit_update } = s.snap;
  const row = (key, title, text, on = settings[key]) => h('label', null, h('span', null, h('b', null, title), h('small', null, text)),
    h('input', { type: 'checkbox', role: 'switch', 'data-set': key, checked: on }));
  return [
    h('h2', null, 'Settings'),
    h('div', { class: 'sets' },
      row('check', 'Look for updates every day', 'Only a few small files are read.'),
      row('auto', 'Update on its own', device === 'pc' ? 'Only while the app is closed.' : 'Android may still ask you.'),
      row('ask', 'Ask before big downloads', 'Anything over 100 MB waits for a yes.'),
      device === 'pc' ? row('keep', 'Keep the previous version', 'So you can go back in one click.') : row('wifi', 'Wi-Fi only', 'Mobile data is never used.'),
      row('notify', 'Tell me about updates', 'One notification for all of them.'),
      row('calm', 'Calm motion', 'The islands stop circling.', s.calm)),
    h('p', { class: 'mut' }, `Skydock ${orbit_version}${orbit_update ? `, ${orbit_update} is out` : ''}. ${online ? '' : 'No internet. '}${checkedText(checked_at)}`),
    h('div', { class: 'row' }, selfButton(s), h('button', { class: 'act soft', 'data-do': 'check', 'aria-disabled': String(s.isChecking()) }, s.isChecking() ? 'Checking' : 'Check now')),
  ];
}

function detailsPanel(s, app) {
  const { device } = s.snap, installed = isInstalled(app) && app.status !== 'busy';
  const releases = app.releases.length ? app.releases : s.history[app.id] ?? [];
  const k = Math.max(0, Math.min(s.pick, releases.length - 1)), r = releases[k];
  const fact = (name, value) => h('div', null, h('dt', null, name), h('dd', null, value));
  const removing = device === 'pc' ? 'Its settings and files stay on this PC.' : 'Android also deletes what the app saved on this phone.';
  return [
    h('button', { class: 'round shut', 'data-do': 'more', 'aria-label': 'Close' }, stroke(G.x)),
    h('h2', null, app.name),
    h('p', { class: 'mut' }, standing(s, app)),
    app.status === 'fail' && h('p', { class: 'err', role: 'status' }, app.error || 'That did not work. Try again.'),
    app.after && h('p', null, app.after),
    app.note && h('p', null, app.note),
    app.system && h('p', null, 'Updated by your system.'),
    h('dl', null,
      app.status !== 'none' && fact('On ' + here(s), app.installed ?? (isInstalled(app) ? 'Not recognised' : 'Not yet')),
      fact('Newest', app.newest ?? (app.note ? 'None yet' : 'Not checked')),
      app.status !== 'none' && app.newest != null && fact('Download', app.downloaded ? 'Done' : mb(app.size))),
    releases.length > 1 && h('div', { class: 'vers', role: 'group', 'aria-label': 'Versions' },
      releases.map((v, i) => h('button', { class: i === k ? 'on' : '', 'data-do': 'pick', 'data-k': i, 'aria-pressed': String(i === k) }, v.version))),
    r && h('h3', null, `${k ? 'In' : 'New in'} ${r.version}`), r && dayText(r.date) && h('small', null, dayText(r.date)),
    r ? notes(r.notes) : h('p', { class: 'mut' }, 'No release notes yet.'),
    app.status === 'busy' && s.progress[app.id] && tracker(s, app.id),
    h('div', { class: 'row end' }, s.sure && installed
      ? [h('p', null, `Remove ${app.name} from ${here(s)}? ${[removing, app.remove_note].filter(Boolean).join(' ')}`),
        h('button', { class: 'act del', 'data-do': 'remove', 'data-id': app.id }, 'Remove'), h('button', { class: 'act soft', 'data-do': 'sure' }, 'Keep it')]
      : [act(s, app), again(s, app),
        installed && app.status !== 'ok' && h('button', { class: 'act soft', 'data-do': 'open', 'data-id': app.id }, 'Open'),
        installed && device === 'pc' && app.has_previous && h('button', { class: 'act soft', 'data-do': 'rollback', 'data-id': app.id }, 'Go back'),
        installed && !app.system && h('button', { class: 'round', 'data-do': 'sure', 'aria-label': 'Remove ' + app.name }, stroke(G.bin))]),
  ];
}

/* ---------- putting it up ---------- */
function middle(s) {
  const busy = s.snap.apps.filter(a => a.status === 'busy');
  if (s.isChecking()) return [h('h1', null, 'Checking'), h('p', null, 'Looking for new versions.')];
  if (busy.length) return [h('h1', null, busy.length > 1 ? `${busy.length} on the way` : busy[0].name),
    h('p', null, busy.length > 1 ? listText(busy.map(a => a.name)) : busy[0].installed == null ? 'Waking up.' : 'The new version is on its way.')];
  const [title, text] = headline(s.snap, s.progress), all = allButton(s, 'big');
  return [h('h1', null, title), h('p', null, title === 'All up to date' ? 'Pick an island to open it.' : text), all ?? selfButton(s, 'big')];
}

function label(s, app) {
  let l = s.labelFor.get(app.id);
  if (!l) { l = h('div', { 'data-app': app.id }); s.labelFor.set(app.id, l); }
  const [command, words] = action(app, s.snap.device), kind = { unknown: 'update', none: 'other', fail: 'bad' }[app.status] ?? app.status;
  l.className = `lab ${kind}`; l.style.setProperty('--c', cleanColor(app.color));
  l.replaceChildren(
    h('button', { class: 'go', 'data-do': 'go', 'data-id': app.id }, icon(app, 56), h('span', null, app.name)),
    ...[app.status === 'busy' ? h('span', { class: 'pct', 'data-pct': app.id }, '0%')
      : command ? h('button', { class: 'do', 'data-do': command, 'data-id': app.id, tabindex: -1 }, words)
        : h('span', { class: 'do' }, words)]);
  return l;
}

function render(s) {
  const { el, tab, at, more } = s, app = at ? s.find(at) : null, apps = inRingOrder(s.snap.apps), ups = wants(s.snap).length;
  const flat = el.classList.contains('flat');
  for (const [name, on] of Object.entries({
    ring: !at && tab === 'islands', isle: tab === 'islands' && !!at && !more, pan: tab !== 'islands' || more,
    desk: tab === 'settings', checking: s.isChecking(),
  })) el.classList.toggle(name, on);
  if (app) el.style.setProperty('--c', cleanColor(app.color));
  s.panel.classList.toggle('low', more);
  for (const b of s.tabs.children) {
    const on = !more && b.dataset.tab === tab;
    b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'page' : 'false');
    if (b.dataset.tab === 'updates') b.querySelector('.badge').textContent = ups || (s.snap.orbit_update ? '1' : '');
  }
  s.chk.setAttribute('aria-busy', String(s.isChecking()));
  s.labels.replaceChildren(...apps.map(a => label(s, a)));
  s.names.replaceChildren(...apps.map(a => h('button', { class: `${a.id === at ? 'on ' : ''}${hasUpdate(a) ? 'update' : a.status}`, style: color(a), 'data-do': 'go', 'data-id': a.id }, a.name)));
  s.mid.replaceChildren(...middle(s).filter(Boolean));
  if (app) {
    // the words rise in when the island changes, not on every step of a download
    if (s.said !== app.id) { s.said = app.id; s.sayBox.classList.remove('in'); void s.sayBox.offsetWidth; s.sayBox.classList.add('in'); }
    s.sayBox.replaceChildren(...sayParts(s, app).filter(Boolean));
  } else s.said = null;
  const key = `${tab}|${more ? at : ''}|${s.pick}`, keep = key === s.panelKey ? s.panel.scrollTop : 0;
  const page = more && app ? detailsPanel(s, app) : tab === 'updates' ? updatesPanel(s) : tab === 'settings' ? settingsPanel(s) : null;
  // a closing panel keeps what it showed while it slides away
  if (page) { s.panel.replaceChildren(...page.flat().filter(Boolean)); s.panel.scrollTop = keep; s.panelKey = key; }
  if (flat) s.panel.classList.toggle('low', false);
  s.world?.show(islands(s));
  s.world?.view({ tab, at, more, phone: s.layout === 'phone', calm: s.calm });
}

/* ---------- what the world tells us each frame ---------- */
const move = (e, x, y) => { e.style.transform = `translate(${x}px,${y}px) translate(-50%,-50%)`; };
const place = (s, id, x, y) => { const l = s.labelFor.get(id); if (l) move(l, x, y); };
const shown = (s, v) => { s.labels.style.opacity = v; s.labels.style.visibility = v > .05 ? '' : 'hidden'; };
const hover = (s, id) => { for (const [app, l] of s.labelFor) l.classList.toggle('hot', app === id); };
