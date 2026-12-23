/* Demo data, used until api.js is connected to the app (task 4), and in an ordinary browser.
   Versions, dates and download sizes are the real ones from GitHub (23 Dec 2026). What is installed is an example. */
const ORBIT_VERSION = '0.1.0';
const APPS = [
  { id: 'vortexmc', name: 'VortexMC', what: 'Minecraft launcher', color: '#f7a830', line: '#008c82',
    pc: { size: 33.2, ask: 0 }, runs: 'Windows and Linux',
    rel: [
      ['1.3.4', '22 Dec', ['A new look, Skylands: every instance is a floating island, and the scenery changes each day.', 'Create and run your own Minecraft server from the Servers page.', 'Skins and accounts are together on one Player page, with skins shown in 3D.', 'Drag pages and instances into the order you like, or hide them.', 'Two libraries updated with security fixes.']],
      ['1.3.3', '16 Dec', ['Refresh any page with F5 after reconnecting.', 'Browse and search CurseForge worlds from Discover.', 'Choosing a skin file opens a normal file picker.']],
      ['1.3.2', '16 Dec', ['Horizon mod files with icons, licences and docs inside are accepted.']],
      ['1.3.1', '15 Dec', ['Mods from the Horizon registry no longer fail with “unexpected file”.']],
      ['1.3.0', '15 Dec', ['Home shows the health of your instance and how far a launch is.']]] },
  { id: 'ledger', name: 'Ledger', what: 'Alarms, routine, money, timers', color: '#ff7a3d', line: '#16161a',
    phone: { size: 2.1 }, runs: 'Android',
    rel: [
      ['2.0.112', '22 Dec', ['The ringing screen sits in the right place when the app is already open.']],
      ['2.0.111', '22 Dec', ['The Dots look: a wall of small lights shows your next alarm, money and timers, and reacts to your finger.', 'One bar at the bottom switches between the four areas.']],
      ['1.4.110', '22 Dec', ['One-day alarms that ring once and delete themselves.']],
      ['1.3.109', '22 Dec', ['Stop a ringing alarm from inside the app.']],
      ['1.2.108', '21 Dec', ['Small fixes.']]] },
  { id: 'cueform', name: 'Cueform', what: 'Music player with plugins', color: '#8593ff', line: '#5566f2',
    pc: { size: 87.3 }, phone: { size: 27.2 }, runs: 'Windows, Linux and Android',
    rel: [
      ['0.1.87', '22 Dec', ['Music videos play on the desktop and follow when you skip ahead.', 'Two new ways to see the tape: Stack and Big words.', 'Lyrics stay in time with the song.', 'A song you pick waits for its link instead of being skipped.']],
      ['0.1.86', '22 Dec', ['The Tape look: your queue as a strip of time.', 'A new app icon.', 'YouTube playback fixes on Android.']],
      ['0.1.82', '22 Dec', ['Playback recovers when a stream drops in the middle of a song.']],
      ['0.1.81', '21 Dec', ['The Signal look.']],
      ['0.1.80', '18 Dec', ['Bring your library over from Vesper.']]] },
  { id: 'grabbit', name: 'Grabbit', what: 'Video and playlist downloader', color: '#ff4d8f', line: '#f5337f',
    pc: { size: 81.3 }, phone: { size: 36.6 }, runs: 'Windows, Linux and Android',
    rel: [
      ['1.6.9', '22 Dec', ['Fixes for the Windows version.', 'Downloaded updates are checked against a signed list on the computer.']],
      ['1.6.6', '22 Dec', ['The picture behind the Now page on Android is softly blurred.']],
      ['1.6.4', '22 Dec', ['The Linux version has its fonts and icons back.']],
      ['1.6.3', '22 Dec', ['The Big screen look: the video fills the window and sharpens as it downloads.']],
      ['1.6.2', '21 Dec', ['Small fixes.']]] },
  { id: 'vidsize', name: 'VidSize', what: 'Video compressor', color: '#ffc845', line: '#eda800',
    pc: { size: 214.7 }, phone: { size: 20.8 }, runs: 'Windows, Linux and Android',
    rel: [
      ['0.1.10', '22 Dec', ['Pause all and start all.', 'See the progress from every tab.', 'Delete the original once you confirm the new copy is good.']],
      ['0.1.9', '22 Dec', ['AV1 works on phones without an AV1 chip.', 'The queue scrolls.']],
      ['0.1.8', '22 Dec', ['A new app icon.', 'Shelf names and the folder button are fixed on phones.']],
      ['0.1.7', '22 Dec', ['The Press look: drag the press to choose the size.']],
      ['0.1.6', '21 Dec', ['First version for Android.']]] },
];
const byId = Object.fromEntries(APPS.map(a => [a.id, a]));
const ICON = { vortexmc: 'img/icon-vortexmc.png', ledger: 'img/icon-ledger.svg', cueform: 'img/icon-cueform.png', grabbit: 'img/icon-grabbit.png', vidsize: 'img/icon-vidsize.png' };
/* Example starting points: what is installed on each device (index into rel, null = not installed). */
const STARTS = {
  updates: { pc: { vortexmc: 1, cueform: 1, grabbit: 0, vidsize: null }, phone: { ledger: 1, cueform: 0, grabbit: 1, vidsize: null } },
  first: { pc: { vortexmc: null, cueform: null, grabbit: null, vidsize: null }, phone: { ledger: null, cueform: null, grabbit: null, vidsize: null } },
};
