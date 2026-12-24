/* Orbit: your device is in the middle. Installed apps circle close to it, the others drift further out. Drag to spin.
   The living 3D worlds are in scene/ (WebGL). The still pictures below stand in where that cannot run, and for
   people who ask for less motion. */
const Stills = (() => {
  const TURN = Math.PI * 2;
  // Five apps or more get smaller worlds (orbit.css, .many), so they all fit
  const many = s => s.snap.apps.length > 4;
  // What the phone rings may use: below the headline, above the tabs. Both grow with the text.
  const room = s => [s.hud.offsetTop + s.hud.offsetHeight + 12, s.el.clientHeight - s.nav.offsetHeight - 4];
  function layout(s) {
    const W = s.el.clientWidth, H = s.el.clientHeight, m = many(s);
    if (s.layout === 'pc') { // shares of the window, drawn at 1180x730
      const k = Math.min(W / 1180, H / 730);
      const tight = m && W < 1100; // the headline takes more of a narrow window
      return { W, H, k, cx: W * (tight ? .65 : .631), cy: H * (m ? .48 : .473), near: [W * (tight ? .215 : .2246), H * (m ? .25 : .2164)], far: [W * (tight ? .287 : m ? .308 : .2966), H * (m ? .35 : .3233)], at: [W * .288, H * .466, 2.45 * (m ? 1.25 : 1)], spin: .035 };
    }
    // One size for both directions, and a ring at most a third taller than it is wide
    const [top, bottom] = room(s), unit = m ? 100 : 130;
    const k = Math.min(1.2, W / 360, (bottom - top) / 500), above = unit * .33 * k, below = unit * .44 * k + 46;
    const free = bottom - top - above - below, rx = Math.min(W * .325, W / 2 - 54 * k), ry = Math.max(0, Math.min(rx * 1.35, free / 2));
    return { W, H, k, top, bottom, cx: W / 2, cy: top + above + free / 2, near: [rx * .93, ry * .93], far: [rx, ry],
      at: [W / 2, Math.min(178, H * .23), 2.05 * Math.min(W / 390, H / 800) * 130 / unit], spin: .03 };
  }
  // Neighbours in the list sit apart on the ring; works for any number of apps
  const slot = (i, n) => n % 2 ? i * 2 % n : i;
  function backdrop(s) { // stars and rings, drawn again only when the window changes size
    const o = s.L = layout(s), { W, H } = o, cv = s.stills.querySelector('canvas'), c = cv.getContext('2d', { willReadFrequently: true });
    s.stills.style.setProperty('--k', o.k); cv.width = W * 2; cv.height = H * 2;
    s.stills.querySelector('.rings').setAttribute('viewBox', `0 0 ${W} ${H}`);
    s.stills.querySelectorAll('.rings ellipse').forEach((e, i) => { const r = i ? o.far : o.near; e.setAttribute('cx', o.cx); e.setAttribute('cy', o.cy); e.setAttribute('rx', r[0]); e.setAttribute('ry', r[1]); });
    s.stills.querySelector('.sun').style.transform = `translate(${o.cx}px,${o.cy}px)`;
    let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < W * H / 3700; i++) { c.globalAlpha = .25 + rnd() * .75; c.fillStyle = i % 9 ? '#fff' : '#ffb52e'; const z = .8 + rnd() * rnd() * 3.4; c.beginPath(); c.arc(rnd() * W * 2, rnd() * H * 2, z, 0, 7); c.fill(); }
  }
  const turn = s => { if (s.o) s.o.turn = s.layout === 'pc' ? .42 : -.95; };
  function mount(s) {
    s.stills.replaceChildren(h('canvas'),
      h('svg', { class: 'rings' }, h('ellipse'), h('ellipse', { class: 'far' })),
      h('div', { class: 'sun' }, h('div')));
    s.o = { worlds: new Map(), hover: false };
    turn(s);
    new ResizeObserver(() => { if (s.stills.hidden) return; backdrop(s); place(s, 1); }).observe(s.el);
    let x = null;
    s.stills.onpointerdown = e => { x = e.clientX; s.dragged = false; };
    s.stills.onpointermove = e => { s.o.hover = !!e.target.closest('.w') && !s.app; if (x == null || !e.buttons || s.app) return; const dx = e.clientX - x; if (Math.abs(dx) > 3) s.dragged = true; if (s.dragged) { s.o.turn -= dx / 260; x = e.clientX; } };
    s.stills.onpointerleave = () => { s.o.hover = false; x = null; };
    let last = 0;
    const step = t => {
      requestAnimationFrame(step);
      const dt = Math.min(.05, (t - last) / 1000); last = t;
      if (s.stills.hidden) return;
      // a ring that moves under the keyboard focus would be hard to follow
      if (s.tab === 'home' && !s.app && !s.o.hover && !s.dragged && !s.stills.querySelector('.w:focus-visible') && !REDUCED.matches) s.o.turn += dt * s.L.spin;
      place(s, REDUCED.matches ? 1 : 1 - Math.exp(-dt * 5));
    };
    requestAnimationFrame(step);
  }
  function world(s, app) {
    const image = art(app.id) ? h('img', { class: 'art', src: `img/world-${app.id}.webp`, alt: '', draggable: 'false' }) : planet(app);
    const el = h('button', { class: 'w', 'data-do': 'app', 'data-id': app.id }, h('i', { class: 'halo' }), image,
      h('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' }, h('circle', { cx: 18, cy: 18, r: 16 }), h('circle', { class: 'go', 'data-p': app.id, cx: 18, cy: 18, r: 16, pathLength: 100 })),
      h('span', { class: 'tag' }, h('b', null, app.name), h('span')));
    s.stills.append(el);
    return { el, out: null, foc: 0 };
  }
  function sync(s) {
    if (!s.o) mount(s);
    const { apps, device } = s.snap, seen = new Set();
    s.stills.querySelector('.sun > div').replaceChildren(stroke(device === 'pc' ? 'M5 5h14v10H5zM2.500 19h19' : 'M8 3h8v18H8zM11 18h2', 40, 1.8), h('b', null, device === 'pc' ? 'This PC' : 'This phone'));
    for (const app of apps) {
      seen.add(app.id);
      const w = s.o.worlds.get(app.id) ?? world(s, app);
      s.o.worlds.set(app.id, w);
      const text = line(app, device, s.progress[app.id]), tag = w.el.querySelector('.tag > span');
      w.el.className = `w ${app.status} ${s.app === app.id ? 'me' : ''}`;
      w.el.style.setProperty('--c', cleanColor(app.color));
      w.el.querySelector('b').textContent = app.name;
      tag.textContent = text;
      if (app.status === 'busy') tag.dataset.pt = app.id; else delete tag.dataset.pt;
      w.el.setAttribute('aria-label', `${app.name}, ${text}`);
      w.el.inert = s.el.dataset.view !== 'home' && s.app !== app.id;
    }
    for (const [id, w] of s.o.worlds) if (!seen.has(id)) { w.el.remove(); s.o.worlds.delete(id); }
    // a longer headline or another app moves the rings
    const resized = s.el.classList.toggle('many', many(s)) !== !!s.o.many;
    s.o.many = many(s);
    if (!s.L || resized || (s.layout === 'phone' && room(s).join() !== [s.L.top, s.L.bottom].join())) backdrop(s);
    place(s, REDUCED.matches ? 1 : 0);
  }
  function place(s, k) {
    const o = s.L, q = s.o, apps = s.snap.apps;
    if (!o) return;
    let focus = 0;
    apps.forEach((a, i) => {
      const w = q.worlds.get(a.id);
      const far = a.status === 'none' || a.status === 'absent' ? 1 : a.status === 'busy' && a.installed == null ? 1 - fraction(s.progress[a.id]) : 0;
      if (w.out == null) { w.out = far; w.foc = s.app === a.id ? 1 : 0; }
      w.out += (far - w.out) * k; w.foc += ((s.app === a.id ? 1 : 0) - w.foc) * k; focus = Math.max(focus, w.foc);
      const an = q.turn + slot(i, apps.length) * TURN / apps.length, u = w.out, f = w.foc, near = (Math.sin(an) + 1) / 2;
      let x = o.cx + (o.near[0] + (o.far[0] - o.near[0]) * u) * Math.cos(an), y = o.cy + (o.near[1] + (o.far[1] - o.near[1]) * u) * Math.sin(an), z = o.k * (.8 + near * .2 - u * .06);
      x += (o.at[0] - x) * f; y += (o.at[1] - y) * f; z += (o.at[2] - z) * f;
      w.el.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${z.toFixed(3)})`;
      w.el.style.zIndex = f > .05 ? 50 : Math.round(near * 20) + 1;
    });
    const sun = s.stills.querySelector('.sun').style; sun.zIndex = 11; sun.opacity = 1 - focus;
  }
  return { sync, turn: s => { turn(s); if (s.o && !s.stills.hidden) { backdrop(s); place(s, 1); } } };
})();

/* What the screen talks to: the living scene when it can run, the stills otherwise */
const Home = (() => {
  let make, live = null, screen = null, lost = false;
  let broken = location.search === '?flat'; // the app reloads like this after the page crashed
  const layer = (s, name) => s[name] ?? (s[name] = s.scene.appendChild(h('div', { class: 'layer ' + name })));
  function fail(error) {
    console.warn('The 3D scene stopped, showing still pictures.', error);
    broken = true; try { live?.destroy(); } catch { /* it is already broken */ }
    live = null; screen?.sync();
  }
  const hooks = { fail, lost() { lost = true; live?.reset(); screen?.sync(); }, restored() { lost = false; screen?.sync(); } };
  function wantsLive(s) {
    if (broken || lost || REDUCED.matches || !make) return false;
    if (!live) try { live = make(layer(s, 'living'), hooks); } catch (e) { fail(e); }
    return !!live;
  }
  function sync(s) {
    screen = s;
    // The scene is a module, which runs after this file. Wait for it, so the stills do not flash first.
    if (!make && !broken && document.readyState !== 'complete') return;
    const on = wantsLive(s);
    s.el.classList.toggle('live', on);
    if (s.living) { s.living.hidden = !on; s.living.inert = !on; }
    if (on) {
      s.el.classList.remove('many');
      if (s.stills) { s.stills.hidden = true; s.stills.inert = true; }
      try { live.sync(s); } catch (e) { fail(e); }
    } else {
      live?.reset(); s.el.classList.remove('asking');
      const still = layer(s, 'stills'); if (still.hidden) s.L = null; // draw again: the window may have changed
      still.hidden = false; still.inert = false;
      Stills.sync(s);
    }
  }
  addEventListener('load', () => screen?.snap && screen.sync());
  REDUCED.addEventListener?.('change', () => screen?.snap && screen.sync());
  const on = () => screen?.el.classList.contains('live') ? live : null;
  return {
    sync,
    turn(s) { if (s.el.classList.contains('live')) live?.turn(); else if (s.stills) Stills.turn(s); },
    use(factory) { make = factory; if (screen?.snap) screen.sync(); },
    kick: id => on()?.kick(id),
    answer: report => on()?.answer(report),
    asking: () => on()?.asking() ?? null,
    settled: () => on()?.settled() ?? Promise.resolve(),
  };
})();
