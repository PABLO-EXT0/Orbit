/* A made-up backend for an ordinary browser, where there is no Tauri. It speaks the same
   commands and events as Rust (PLAN.md) and downloads nothing.
   ?demo=updates (default), states (every state at once), offline or first. ?device=pc or phone.
   Versions, dates and sizes are the real ones from GitHub (24 Dec 2026); what is installed is an example. */
const DEMO_VERSION = '0.1.0';
/* [id, name, colour, [PC size, phone size] in MB (null: not made for it), releases newest first] */
const DEMO_APPS = [
  ['vortexmc', 'VortexMC', '#f7a830', [33.2, null], [
    ['1.3.4', '2026-12-22', ['A new look, Skylands: every instance is a floating island, and the scenery changes each day.', 'Create and run your own Minecraft server from the Servers page.', 'Skins and accounts are together on one Player page, with skins shown in 3D.', 'Drag pages and instances into the order you like, or hide them.', 'Two libraries updated with security fixes.']],
    ['1.3.3', '2026-12-16', ['Refresh any page with F5 after reconnecting.', 'Browse and search CurseForge worlds from Discover.', 'Choosing a skin file opens a normal file picker.']],
    ['1.3.2', '2026-12-16', ['Horizon mod files with icons, licences and docs inside are accepted.']]]],
  ['ledger', 'Ledger', '#ff7a3d', [null, 3.2], [
    ['3.0.115', '2026-12-24', ['The Jelly look: soft gel numbers you can poke, pull and swipe, in colours that change with the hour.']],
    ['2.0.112', null, ['The ringing screen sits in the right place when the app is already open.']]]],
  ['cueform', 'Cueform', '#8593ff', [87.3, 27.2], [
    ['0.1.87', '2026-12-22', ['Music videos play on the desktop and follow when you skip ahead.', 'Two new ways to see the tape: Stack and Big words.', 'Lyrics stay in time with the song.', 'A song you pick waits for its link instead of being skipped.']],
    ['0.1.86', '2026-12-22', ['The Tape look: your queue as a strip of time.', 'A new app icon.', 'YouTube playback fixes on Android.']]]],
  ['grabbit', 'Grabbit', '#7f97ff', [90.1, 36.6], [
    ['1.6.10', '2026-12-24', ['River: a living new look for desktop and Android.']],
    ['1.6.9', '2026-12-22', ['Fixes for the Windows version.', 'Downloaded updates are checked against a signed list on the computer.']],
    ['1.6.6', '2026-12-22', ['The picture behind the Now page on Android is softly blurred.']]]],
  ['vidsize', 'VidSize', '#ffc845', [214.6, 20.8], [
    ['0.1.11', '2026-12-24', ['Tide: a new look where the video is water in a tank. Pull the waterline to the size you want.']],
    ['0.1.10', '2026-12-22', ['Pause all and start all.', 'See the progress from every tab.', 'Delete the original once you confirm the new copy is good.']],
    ['0.1.9', '2026-12-22', ['AV1 works on phones without an AV1 chip.', 'The queue scrolls.']]]],
  ['lastgig', 'Lastgig', '#e8503f', [85.6, 16.6], [
    ['0.1.0', '2026-12-23', ['First release: see how much of the internet quota each app uses, and pause it.']]]],
  ['boxcar', 'Boxcar', '#36b8d4', [84.5, 19.3], [
    ['0.1.0', '2026-12-24', ['First release: send photos, videos and files.']]]],
  ['sleeve', 'Sleeve', '#ff9fb9', [null, 2.9], [
    ['0.5.0', '2026-12-24', ['Sleeve now updates from its own feed.', 'Video: cut, crop, add music or text, save a frame and compress.']]]],
  ['underpass', 'Underpass', '#6edca0', [92, 21.6], [
    ['0.4.0', '2026-12-25', ['Lastgig can pause chosen apps while the VPN stays on.']]]],
  ['backseat', 'Backseat', '#f3cf63', [3, 6], [
    ['0.1.0', '2026-12-26', ['First version: see and control your laptop, and use the phone as its microphone.']]]],
  ['spool', 'Spool', '#eab34a', [88.6, 7.5], [
    ['0.4.6', '2026-12-28', ['Duplicate videos are readable in the list.']],
    ['0.4.5', '2026-12-28', ['Find duplicate videos on the computer.']]]],
  ['yardshift', 'YardShift', '#ffb438', [85.0, 18.0], [
    ['0.1.0', '2026-12-26', ['First release: fleet dispatch, truck assignments, and shift tracking.']]]],
];
/* Two apps that could arrive with a newer catalog: Orbit has no island for them. */
const DEMO_EXTRA = [
  ['sender', 'File sender', '#4fd1a5', [12.4, 8.1], [['0.2.0', '2026-12-20', ['Send a whole folder.']], ['0.1.0', '2026-12-01', ['First version.']]]],
  ['quota', 'Quota watcher', '#6ec8ff', [5.6, 3.2], [['1.1.0', '2026-12-18', ['A warning before the month runs out.']]]],
];
/* What is on the device: a release index (0 is the newest), null for not installed, or a state by name */
const DEMO_HAVE = {
  updates: { pc: { vortexmc: 1, cueform: 1, grabbit: 0, vidsize: null }, phone: { ledger: 1, cueform: 0, grabbit: 1, vidsize: null } },
  first: { pc: {}, phone: {} },
  states: { pc: { vortexmc: 1, cueform: 'busy', grabbit: 'fail', vidsize: null, sender: 0, quota: 'unknown' }, phone: { ledger: 1, cueform: 0, grabbit: 'busy', vidsize: null, sender: 'fail', quota: 'unknown' } },
};

function demoSnapshot(scenario, device, now = Date.now()) {
  const at = Math.floor(now / 1000), d = device === 'phone' ? 1 : 0;
  const have = DEMO_HAVE[scenario === 'offline' ? 'updates' : scenario] ?? DEMO_HAVE.updates;
  const apps = [...DEMO_APPS, ...(scenario === 'states' ? DEMO_EXTRA : [])].map(([id, name, color, sizes, rel]) => {
    const h = have[device][id] ?? null, made = sizes[d] != null;
    const status = !made ? 'none' : h === null ? 'absent' : typeof h === 'string' ? h : h > 0 ? 'update' : 'ok';
    const installed = !made || h === null || h === 'unknown' ? null : typeof h === 'number' ? rel[h][0] : rel[1]?.[0] ?? null;
    return {
      id, name, color, status, installed, newest: rel[0]?.[0] ?? null, size: sizes[d] != null ? Math.round(sizes[d] * 1e6) : null,
      note: null,
      after: null,
      close_note: id === 'underpass' && device === 'pc' ? 'Your VPN disconnects while Underpass updates. Press Connect again afterwards, unless it connects by itself when it opens.' : null,
      remove_note: id !== 'lastgig' || !made ? null : device === 'pc' ? 'Its helper service stays installed. To remove it too, first use Setup, Remove helper inside Lastgig.' : null,
      releases: rel.map(([version, date, notes]) => ({ version, date, notes })),
      downloaded: false,
      system: false, has_previous: status === 'update' && installed != null,
      error: status === 'fail' ? 'The download stopped half way. Check the internet and try again. Nothing was changed.' : null,
    };
  });
  return {
    device, online: scenario !== 'offline', checked_at: scenario === 'offline' ? at - 7200 : at, orbit_version: DEMO_VERSION,
    settings: { check: true, ask: true, notify: true, auto: false, keep: false, wifi: true },
    orbit_update: scenario === 'self' || scenario === 'selffail' ? '0.1.1' : null, checking: false, apps, log: scenario === 'first' ? [] : [{ id: device === 'pc' ? 'grabbit' : 'cueform', version: device === 'pc' ? '1.6.10' : '0.1.87', at: at - 86400 }],
  };
}

function demoBackend(scenario, device) {
  let snap = demoSnapshot(scenario, device);
  const handlers = {}, jobs = {};
  const emit = (event, data) => handlers[event]?.(structuredClone(data));
  const find = id => snap.apps.find(a => a.id === id);
  const changed = () => emit('state', snap);
  const idle = a => a.installed == null ? 'absent' : a.installed === a.newest ? 'ok' : 'update';
  const stop = id => { clearInterval(jobs[id]); delete jobs[id]; };
  const open = () => snap.device === 'pc' ? ['cueform'] : [];
  function install(id, close) {
    const a = find(id);
    if (!a || a.status === 'none' || jobs[id]) return;
    a.status = 'busy'; a.error = null; changed();
    const t0 = Date.now(), length = 2600 + a.size / 7e4;
    jobs[id] = setInterval(() => {
      const t = (Date.now() - t0) / length;
      if (t < .85) return emit('progress', { id, step: 'download', done: Math.round(a.size * t / .85), total: a.size });
      if (t < 1.2) return emit('progress', { id, step: t < 1 ? 'verify' : close && t < 1.1 ? 'close' : 'install', done: 0, total: 0 });
      if (close && t < 1.35) return emit('progress', { id, step: 'reopen', done: 0, total: 0 });
      stop(id); a.status = 'ok'; a.installed = a.newest;
      snap.log.unshift({ id, version: a.newest, at: Math.floor(Date.now() / 1000) }); changed();
    }, 100);
  }
  const commands = {
    snapshot: () => snap,
    check: async () => {
      snap.checking = true; changed();
      await new Promise(done => setTimeout(done, 1500));
      snap.checking = false;
      if (snap.online) snap.checked_at = Math.floor(Date.now() / 1000);
      changed();
      return { checked: snap.online ? snap.apps.filter(a => a.status !== 'none' && a.newest).length : 0, updates: wants(snap).map(a => a.name), failed: [], offline: !snap.online, list_failed: false, notes_failed: false, limited: false, limited_until: null };
    },
    running: open,
    ask_again: () => {},
    stop_asking: ({ id }) => { stop(id); const a = find(id); if (a) { a.status = idle(a); a.downloaded = true; changed(); } },
    install: ({ id, close }) => install(id, close && open().includes(id)),
    update_all: ({ close }) => wants(snap).forEach(a => install(a.id, close && open().includes(a.id))),
    cancel: ({ id }) => {
      stop(id);
      if (id === 'orbit') return stopped?.();
      const a = find(id); a.status = idle(a); changed();
    },
    open: () => {},
    remove: ({ id }) => { const a = find(id); a.installed = null; a.status = 'absent'; a.error = null; changed(); },
    rollback: ({ id }) => { const a = find(id), old = a.releases[1]; if (old) { a.installed = old.version; a.status = 'update'; a.has_previous = false; changed(); } },
    set_setting: ({ key, value }) => { snap.settings[key] = value; changed(); },
    notes: ({ id }) => find(id)?.releases ?? [],
    update_self: () => new Promise((done, failed) => {
      const t0 = Date.now(), total = 80e6, end = () => { stop('orbit'); done(); };
      stopped = end;
      jobs.orbit = setInterval(() => {
        const t = (Date.now() - t0) / 5000, send = (step, got = 0) => emit('progress', { id: 'orbit', step, done: got, total: got && total });
        if (scenario === 'selffail' && t > .5) { stop('orbit'); return failed('The download stopped moving. Nothing was changed. Check the internet and try again.'); }
        if (t < .8) return send('download', Math.round(total * t / .8));
        if (t < 1) return send(t < .9 ? 'verify' : snap.device === 'phone' ? 'confirm' : 'install');
        if (t < 1.3) return send(snap.device === 'phone' ? 'confirm' : 'reopen');
        end();
      }, 100);
    }),
  };
  let stopped;
  return {
    call: async (command, args = {}) => structuredClone(await commands[command](args)),
    on: async (event, handler) => {
      handlers[event] = handler;
      // the busy app of ?demo=states stays half way, so it can be looked at
      if (event === 'progress') setTimeout(() => snap.apps.filter(a => a.status === 'busy' && !jobs[a.id]).forEach(a => emit('progress', { id: a.id, step: 'download', done: Math.round(a.size * .45), total: a.size })), 50);
    },
    setDevice: next => { Object.keys(jobs).forEach(stop); snap = demoSnapshot(scenario, next); changed(); },
  };
}
