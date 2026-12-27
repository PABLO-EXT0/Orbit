/* What a snapshot means, in words and numbers. No DOM here, so tests can run it.
   The shapes are those of crates/orbit-core/src/types.rs. */
const BIG = 100e6; // "Ask before big downloads"
const DEV = { pc: 'this PC', phone: 'this phone' }, OTHER = { pc: 'On your phone', phone: 'On your PC' };
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const mb = bytes => bytes == null ? 'size unknown' : (bytes < 1e7 ? (bytes / 1e6).toFixed(1) : Math.round(bytes / 1e6)) + ' MB';
const cleanColor = c => /^#[0-9a-f]{6}$/i.test(c) ? c : '#8fb8b4';
const dayText = date => { const m = /^\d{4}-(\d\d)-(\d\d)$/.exec(date ?? ''); return m && MONTHS[m[1] - 1] ? `${+m[2]} ${MONTHS[m[1] - 1]}` : ''; };
const clock = d => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
function whenText(at, now = Date.now()) { // at is in Unix seconds
  const d = new Date(at * 1000), n = new Date(now), days = Math.round((new Date(n).setHours(0, 0, 0, 0) - new Date(d).setHours(0, 0, 0, 0)) / 864e5);
  if (now - d < 6e4) return 'Just now';
  return days === 0 ? 'Today, ' + clock(d) : days === 1 ? 'Yesterday' : `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}
function checkedText(at, now = Date.now()) {
  if (at == null) return 'Not checked yet.';
  const w = whenText(at, now);
  if (w === 'Just now') return 'Checked just now.';
  return w.startsWith('Today') ? `Last checked at ${clock(new Date(at * 1000))}.` : `Last checked ${w === 'Yesterday' ? 'yesterday' : w}.`;
}

const hasUpdate = a => a.status === 'update' || a.status === 'unknown';
/* On the device: it can be opened and removed. A failed job leaves the old version in place. */
const isInstalled = a => ['ok', 'update', 'unknown'].includes(a.status) || (['fail', 'busy'].includes(a.status) && a.installed != null);
const wants = snap => snap.apps.filter(hasUpdate);
/* "87 MB", or "at least 87 MB" when a feed gave no size */
function totalText(apps) {
  const known = apps.filter(a => a.size != null), sum = known.reduce((n, a) => n + a.size, 0);
  if (!known.length) return 'size unknown';
  return (known.length < apps.length ? 'at least ' : '') + mb(sum);
}

/* What is still to come over the network, as a sentence */
function toFetch(apps) {
  const left = apps.filter(a => !a.downloaded);
  return left.length ? `${totalText(left).replace(/^./, c => c.toUpperCase())} to download.` : 'Downloaded already, ready to install.';
}

/* p is the last progress event of this app, if any. `at` is when it arrived. */
function stepText(p) {
  if (p?.step === 'download') return p.total ? `${mb(p.done)} of ${mb(p.total)}` : 'Downloading';
  return { verify: 'Checking the file', close: 'Closing it', install: 'Installing', confirm: 'Waiting for you', reopen: 'Starting it again' }[p?.step] ?? 'Starting';
}
function fraction(p) { // of the whole update, of which the download is by far the longest part
  if (p?.step === 'download') return p.total ? Math.min(1, p.done / p.total) * .85 : 0;
  return { verify: .88, close: .91, install: .94, confirm: .95, reopen: .98 }[p?.step] ?? 0;
}
const percent = p => Math.floor(fraction(p) * 100);
/* It can be stopped until the new version starts to go in */
const canStop = p => ['start', 'download', 'verify'].includes(p?.step);
/* The steps of one update, to show which one it is at */
function stepList(device, { self, closes } = {}) {
  return [['download', 'Download'], ['verify', 'Check'], closes && ['close', 'Close'],
    device === 'phone' ? ['confirm', 'You say yes'] : ['install', 'Install'],
    device !== 'phone' && (self || closes) && ['reopen', self ? 'Restart' : 'Open again']].filter(Boolean);
}
const STILL = 10e3;
/* One sentence on what is going on, so that a slow step does not look stuck */
function stepHint(p, self, now = Date.now()) {
  if (p?.step === 'download' && now - p.at > STILL) return 'Nothing has arrived for a while. Still trying.';
  return {
    download: 'Downloading. You can stop it.',
    verify: 'Making sure the file is genuine.',
    close: 'Asking it to close.',
    install: 'Putting the new version in place.',
    confirm: 'Android is asking. If you see no question, press Install.',
    reopen: self ? 'Library restarts now. The window closes for a moment.' : 'Opening the new version.',
  }[p?.step] ?? 'Getting ready.';
}

/* A note such as "Not released yet.", as a label */
const noteText = app => app.note?.replace(/\.$/, '') || null;

function line(app, device, progress) { // one short sentence on where an app stands
  if (app.old_copy && app.status === 'ok') return 'Remove old copy first';
  return {
    none: OTHER[device],
    absent: app.newest == null ? noteText(app) ?? 'Not installed' : app.downloaded ? 'Downloaded, not installed' : 'Not installed, ' + mb(app.size),
    update: `${app.newest ?? 'An update'} is ${app.downloaded ? 'downloaded' : 'ready'}`,
    ok: app.installed ?? 'Installed',
    busy: stepText(progress),
    fail: 'Failed',
    unknown: 'Unknown version',
  }[app.status] ?? '';
}

const listText = names => names.join(', ').replace(/, ([^,]*)$/, ' and $1');

/* What a check found, from the report that check() returns */
function checkText(r, orbitUpdate) {
  if (r.offline) return 'No internet, so nothing was checked.';
  const limit = r.limited && `GitHub's limit of 60 requests an hour is reached, so older release notes were not refreshed. ${r.limited_until ? `Try again after ${clock(new Date(r.limited_until * 1000))}.` : 'Try again later.'}`;
  if (!r.checked && r.failed.length) return ['Nothing could be checked. Try again in a little while.', limit].filter(Boolean).join(' ');
  return [
    r.updates.length ? `Updates for ${listText(r.updates)}.` : r.failed.length ? null : 'Checked. No app updates.',
    orbitUpdate && `Library ${orbitUpdate} is out.`,
    r.failed.length && `Could not check ${listText(r.failed)}. Try again in a little while.`,
    r.list_failed && 'The app list could not be refreshed.',
    limit || (r.notes_failed && 'Some release notes could not be read.'),
  ].filter(Boolean).join(' ');
}

function headline(snap, progress = {}, now = Date.now()) {
  const w = wants(snap), count = s => snap.apps.filter(a => a.status === s).length, busy = count('busy'), failed = count('fail');
  if (busy === 1) {
    const app = snap.apps.find(a => a.status === 'busy'), p = progress[app.id];
    if (p) return [`${app.installed == null ? 'Installing' : 'Updating'} ${app.name}`, `${stepText(p)}, ${percent(p)}%. You can keep using the others.`];
  }
  if (busy) return ['Working on ' + (busy === 1 ? 'one app' : busy + ' apps'), 'You can keep using the others.'];
  if (snap.checking) return ['Checking', 'Asking GitHub for the newest versions.'];
  if (!snap.online) return ['No internet', 'Your installed apps still open. ' + checkedText(snap.checked_at, now)];
  if (w.length) {
    const n = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight'][w.length] ?? w.length;
    return [`${n} update${w.length > 1 ? 's' : ''}`, `${listText(w.map(a => a.name))}. ${toFetch(w)}`];
  }
  if (snap.orbit_update) return ['Library update', `Library ${snap.orbit_update} is ready.`];
  if (failed) return [failed === 1 ? 'One app failed' : failed + ' apps failed', 'Open it to see what to do.'];
  if (snap.checked_at == null) return ['Not checked yet', 'Library has not read the app list.'];
  if (!snap.apps.some(isInstalled)) return ['Nothing here yet', 'Pick the first app to install.'];
  return ['All up to date', checkedText(snap.checked_at, now)];
}

/* The one main button of an app: [command, label]. A null command cannot be pressed. */
function action(app, device) {
  // Already on the device, so pressing it downloads nothing.
  if (app.downloaded && ['absent', 'update', 'unknown', 'fail'].includes(app.status)) return ['install', 'Install'];
  return {
    none: [null, OTHER[device]],
    absent: app.newest == null ? [null, noteText(app) ?? 'Not checked yet'] : ['install', 'Install'],
    update: ['install', 'Update'],
    unknown: ['install', 'Update'],
    ok: ['open', 'Open'],
    busy: ['cancel', 'Starting'],
    fail: ['install', 'Try again'],
  }[app.status] ?? [null, ''];
}
