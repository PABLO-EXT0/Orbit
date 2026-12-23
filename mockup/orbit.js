/* Orbit: your device is in the middle. Installed apps circle close to it, the others drift further out. Drag to spin. */
{
  const TURN = Math.PI * 2;
  // Everything is a share of the window, so the scene fits any size. Numbers were drawn at 1180x730 and 390x800.
  function layout(s) {
    const W = s.el.clientWidth, H = s.el.clientHeight;
    return s.dev === 'pc'
      ? { W, H, k: Math.min(W / 1180, H / 730), cx: W * .631, cy: H * .473, near: [W * .2246, H * .2164], far: [W * .2966, H * .3233], at: [W * .288, H * .466, 2.45], spin: .035 }
      : { W, H, k: Math.min(W / 390, H / 800), cx: W * .5, cy: H * .525, near: [W * .3026, H * .21], far: [W * .3333, H * .2675], at: [W * .5, 178, 2.05], spin: .03 };
  }
  // Neighbours in the list sit apart on the ring; works for any number of apps
  const slot = i => APPS.length % 2 ? i * 2 % APPS.length : i;
  function backdrop(s) { // stars and rings, drawn again only when the window changes size
    const o = s.L = layout(s), { W, H } = o, cv = s.scene.querySelector('canvas'), c = cv.getContext('2d');
    s.scene.style.setProperty('--k', o.k); cv.width = W * 2; cv.height = H * 2;
    s.scene.querySelector('.rings').setAttribute('viewBox', `0 0 ${W} ${H}`);
    s.scene.querySelectorAll('.rings ellipse').forEach((e, i) => { const r = i ? o.far : o.near; e.setAttribute('cx', o.cx); e.setAttribute('cy', o.cy); e.setAttribute('rx', r[0]); e.setAttribute('ry', r[1]); });
    s.scene.querySelector('.sun').style.transform = `translate(${o.cx}px,${o.cy}px)`;
    let r = 7; const rnd = () => (r = r * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < W * H / 3700; i++) { c.globalAlpha = .25 + rnd() * .75; c.fillStyle = i % 9 ? '#fff' : '#ffb52e'; const z = .8 + rnd() * rnd() * 3.4; c.beginPath(); c.arc(rnd() * W * 2, rnd() * H * 2, z, 0, 7); c.fill(); }
  }
  DESIGNS.orbit = {
    name: 'Orbit',
    mount(s) {
      s.scene.innerHTML = `<canvas></canvas>
        <svg class="rings"><ellipse/><ellipse class="far"/></svg>
        <div class="sun"><div><svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.800" stroke-linejoin="round"><path d="${s.dev === 'pc' ? 'M5 5h14v10H5zM2.500 19h19' : 'M8 3h8v18H8zM11 18h2'}"/></svg><b>${s.dev === 'pc' ? 'This PC' : 'This phone'}</b></div></div>
        ${APPS.map(a => `<button class="w" data-do="app" data-id="${a.id}" style="--c:${a.color}"><i class="halo"></i><img src="img/world-${a.id}.webp" alt="" draggable="false"><svg viewBox="0 0 36 36"><circle cx="18" cy="18" r="16"/><circle class="go" data-p="${a.id}" cx="18" cy="18" r="16" pathLength="100"/></svg><span class="tag"><b>${a.name}</b><span></span></span></button>`).join('')}`;
      backdrop(s); new ResizeObserver(() => { backdrop(s); if (s.o) place(s, 1); }).observe(s.el);
      s.o = { el: [...s.scene.querySelectorAll('.w')], out: APPS.map(() => 1), foc: APPS.map(() => 0), turn: s.dev === 'pc' ? .42 : -.95, hover: 0, first: 1 };
      let x = null;
      s.scene.onpointerdown = e => { x = e.clientX; };
      s.scene.onpointermove = e => { s.o.hover = !!e.target.closest('.w') && !s.app; if (x == null || !e.buttons || s.app) return; const dx = e.clientX - x; if (Math.abs(dx) > 3) s.dragged = true; if (s.dragged) { s.o.turn -= dx / 260; x = e.clientX; } };
      s.scene.onpointerleave = () => { s.o.hover = false; x = null; };
      let last = 0;
      const step = t => {
        if (!s.el.isConnected) return;
        requestAnimationFrame(step);
        if (!s.el.offsetParent) return;
        const dt = Math.min(.05, (t - last) / 1000); last = t; if (s.tab === 'home' && !s.app && !s.o.hover && !s.dragged && !REDUCED.matches) s.o.turn += dt * s.L.spin;
        place(s, REDUCED.matches ? 1 : 1 - Math.exp(-dt * 5));
      };
      requestAnimationFrame(step);
    },
    sync(s) {
      s.o.el.forEach((e, i) => { const id = APPS[i].id, st = status(s.dev, id); e.className = `w ${st} ${s.app === id ? 'me' : ''}`; e.querySelector('.tag span').textContent = line(s.dev, id); e.querySelector('.tag span').toggleAttribute('data-pt', false); e.setAttribute('aria-label', `${APPS[i].name}, ${line(s.dev, id)}`); });
      if (s.o.first) { place(s, 1); s.o.first = 0; }
    },
    tick(s) { s.o.el.forEach((e, i) => { const j = State.job[s.dev][APPS[i].id]; if (j) e.querySelector('.tag span').textContent = j.fail ? 'Failed' : j.step; }); },
  };
  function place(s, k) {
    const o = s.L, q = s.o;
    APPS.forEach((a, i) => {
      const st = status(s.dev, a.id), far = st === 'none' || st === 'absent' ? 1 : st === 'busy' && State.have[s.dev][a.id] == null ? 1 - progress(s.dev, a.id) : 0;
      q.out[i] += (far - q.out[i]) * k; q.foc[i] += ((s.app === a.id ? 1 : 0) - q.foc[i]) * k;
      const an = q.turn + slot(i) * TURN / APPS.length, u = q.out[i], f = q.foc[i], near = (Math.sin(an) + 1) / 2;
      let x = o.cx + (o.near[0] + (o.far[0] - o.near[0]) * u) * Math.cos(an), y = o.cy + (o.near[1] + (o.far[1] - o.near[1]) * u) * Math.sin(an), z = o.k * (.8 + near * .2 - u * .06);
      x += (o.at[0] - x) * f; y += (o.at[1] - y) * f; z += (o.at[2] - z) * f;
      q.el[i].style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px) scale(${z.toFixed(3)})`;
      q.el[i].style.zIndex = f > .05 ? 50 : Math.round(near * 20) + 1;
    });
    s.scene.querySelector('.sun').style.cssText += `;z-index:11;opacity:${1 - Math.max(...q.foc)}`;
  }
}
