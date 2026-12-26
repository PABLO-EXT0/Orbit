/* The Map: Orbit itself in the middle, every app at its own place around it (map.js). The living 3D planets are
   in scene/ (WebGL). The still pictures below stand in where that cannot run, and for people who ask for less
   motion. */
const Stills = (() => {
  function mount(s) {
    s.stills.replaceChildren(h('svg', { class: 'rings' }),
      h('button', { class: 'core' }, h('img', { class: 'art', src: 'img/world-orbit.webp', alt: '', draggable: 'false' }), h('span', { class: 'tag' }, h('b', null, 'Orbit'), h('span'))));
    s.o = { worlds: new Map() };
    new ResizeObserver(() => { if (!s.stills.hidden) place(s); }).observe(s.el);
  }
  function world(s, app) {
    const image = art(app.id) ? h('img', { class: 'art', src: `img/world-${app.id}.webp`, alt: '', draggable: 'false' }) : planet(app);
    const el = h('button', { class: 'w', 'data-do': 'app', 'data-id': app.id }, image,
      h('svg', { viewBox: '0 0 36 36', 'aria-hidden': 'true' }, h('circle', { cx: 18, cy: 18, r: 17 }), h('circle', { class: 'go', 'data-p': app.id, cx: 18, cy: 18, r: 17, pathLength: 100 })),
      h('span', { class: 'tag' }, h('b', null, app.name), h('span')));
    s.stills.append(el);
    return el;
  }
  function sync(s) {
    if (!s.o) mount(s);
    const { apps, device } = s.snap, seen = new Set();
    for (const app of apps) {
      seen.add(app.id);
      const el = s.o.worlds.get(app.id) ?? world(s, app);
      s.o.worlds.set(app.id, el);
      const text = line(app, device, s.progress[app.id]), tag = el.querySelector('.tag > span');
      el.className = `w ${app.status} ${s.app === app.id ? 'me' : ''}`;
      el.style.setProperty('--c', cleanColor(app.color));
      el.querySelector('b').textContent = app.name;
      tag.textContent = text;
      if (app.status === 'busy') tag.dataset.pt = app.id; else delete tag.dataset.pt;
      el.setAttribute('aria-label', `${app.name}, ${text}`);
      el.inert = s.el.dataset.view !== 'home' && s.app !== app.id;
    }
    for (const [id, el] of s.o.worlds) if (!seen.has(id)) { el.remove(); s.o.worlds.delete(id); }
    centre(s, s.stills.querySelector('.core'));
    place(s);
  }
  function place(s) {
    const box = s.chartRect(), p = Chart.plan(box.w, box.h, s.snap.apps.map(a => a.id), inGroup(s.snap.apps, s.group));
    Chart.draw(s.stills.querySelector('.rings'), p, box.x, box.y);
    const at = (el, spot) => {
      el.hidden = !spot;
      if (!spot) return;
      el.style.transform = `translate(${(box.x + spot.x).toFixed(1)}px,${(box.y + spot.y).toFixed(1)}px)`;
      el.style.setProperty('--R', spot.r.toFixed(1) + 'px'); el.style.setProperty('--drop', spot.drop.toFixed(1) + 'px');
    };
    for (const [id, el] of s.o.worlds) {
      if (s.app === id) {
        const pc = s.layout === 'pc', W = s.el.clientWidth, H = s.el.clientHeight, r = pc ? Math.min(W * .19, H * .33) : Math.min(W * .32, 110, H * .14);
        at(el, { x: (pc ? W * .288 : W / 2) - box.x, y: (pc ? H * .46 : Math.min(172, H * .215)) - box.y, r, drop: r });
      } else at(el, p.spots.get(id));
    }
    at(s.stills.querySelector('.core'), p.core);
  }
  return { sync };
})();

/* The planet in the middle is Orbit: what runs it, a press to check, or to update Orbit when a new one is out */
function centre(s, el) {
  const { device, orbit_version, orbit_update, online } = s.snap, news = orbit_update && online;
  const text = news ? `${orbit_update} is ready` : `${device === 'pc' ? 'This PC' : 'This phone'} · ${orbit_version}`;
  el.dataset.do = news ? 'self' : 'check';
  el.classList.toggle('update', !!news);
  el.querySelector('.tag > span').textContent = text;
  el.setAttribute('aria-label', news ? `Orbit, ${text}. Update Orbit` : `Orbit, ${text}. Check for new versions`);
}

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
      if (s.stills) { s.stills.hidden = true; s.stills.inert = true; }
      try { live.sync(s); } catch (e) { fail(e); }
    } else {
      live?.reset(); s.el.classList.remove('asking');
      const still = layer(s, 'stills');
      still.hidden = false; still.inert = false;
      Stills.sync(s);
    }
  }
  addEventListener('load', () => screen?.snap && screen.sync());
  REDUCED.addEventListener?.('change', () => screen?.snap && screen.sync());
  const on = () => screen?.el.classList.contains('live') ? live : null;
  return {
    sync,
    turn(s) { if (s.el.classList.contains('live')) live?.turn(); },
    use(factory) { make = factory; if (screen?.snap) screen.sync(); },
    kick: id => on()?.kick(id),
    answer: report => on()?.answer(report),
    asking: () => on()?.asking() ?? null,
    settled: () => on()?.settled() ?? Promise.resolve(),
  };
})();
