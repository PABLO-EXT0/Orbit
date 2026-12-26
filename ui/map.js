/* The Map: where every planet sits, the lines that join them and the sky behind. The living scene and the
   still pictures both read it, so they can't disagree. Lengths are CSS pixels inside the chart, y down. */
const Chart = (() => {
  const RAD = Math.PI / 180;
  // Each app's place on the wide map (t: degrees round the outer path) and on the tall one (shares of the chart),
  // its size on both, and how far under its middle the name starts (a share of its size)
  const WIDE = { vortexmc: { mid: 172, r: 78 }, ledger: { t: 283, r: 59 }, cueform: { at: [.211, -.092], r: 77 }, grabbit: { t: 244, r: 61 },
    vidsize: { t: 147, r: 55 }, lastgig: { t: 194, r: 50 }, boxcar: { at: [.134, .236], r: 66 }, sleeve: { t: 45, r: 54 },
    underpass: { t: 9, r: 62 }, sweep: { t: 107, r: 54 }, backseat: { t: 321, r: 54 }, yardshift: { t: 261, r: 52 } };
  const TALL = { vortexmc: [.17, .265, 46], ledger: [.45, .085, 37], cueform: [.83, .33, 43], grabbit: [.755, .136, 36], vidsize: [.144, .51, 33],
    lastgig: [.155, .738, 34], boxcar: [.37, .659, 41], sleeve: [.618, .826, 36], underpass: [.835, .602, 39], sweep: [.324, .886, 33], backseat: [.862, .847, 31], yardshift: [.20, .085, 32] };
  const DROP = { orbit: .8, vortexmc: .87, ledger: .91, cueform: .94, grabbit: .88, vidsize: .92, lastgig: .99, boxcar: .96, sleeve: .94, underpass: 1, sweep: .95, backseat: 1, yardshift: .96 };
  // places for apps a newer catalog names, which have none of their own
  const SPARE = { wide: [[0, -.37], [.02, .37], [-.4, -.3], [.4, .31]], tall: [[.52, .25], [.5, .95], [.67, .72], [.33, .4]] };

  /* ids: every app in the catalog's order. group: null for all of them, or the ids to show ('orbit' among them) */
  function plan(w, h, ids, group) {
    const tall = w / h < 1.17, scale = Math.min(w / 1260, h / 560), unit = Math.min(w / 390, h / 570);
    const cx = w / 2, cy = h * .463, lean = tall ? -.26 : -.238;
    // the frame planets turn in while the map is wound up
    const rx = w * (tall ? .387 : .416), ry = h * (tall ? .385 : .35), shear = (tall ? -.1 : lean) * h / w;
    const lines = [], beacons = [], spots = new Map();
    const line = (a, b, opacity, dash = '', tilt = lean) => {
      lines.push({ cx, cy, rx: w * a, ry: h * b, opacity, dash, shear: tilt * h / w });
      return t => [cx + w * a * Math.cos(t * RAD), cy + h * (b * Math.sin(t * RAD) + tilt * a * Math.cos(t * RAD))];
    };
    const beacon = (path, t, size, warm) => { const [x, y] = path(t); beacons.push({ x, y, size, warm, delay: t % 5 }); };
    const put = (id, x, y, r) => spots.set(id, { x, y, r, drop: r * (DROP[id] ?? .95) });
    if (!group) {
      let spare = 0;
      if (!tall) {
        const out = line(.416, .35, .28), mid = line(.252, .235, .32), inner = line(.159, .153, .21, '2 5');
        line(.481, .405, .17, '1 6'); line(.62, .543, .11); line(.624, .547, .07);
        for (const id of ids) {
          const p = Object.hasOwn(WIDE, id) ? WIDE[id] : { at: SPARE.wide[spare++ % 4], r: 46 };
          const [x, y] = p.at ? [cx + p.at[0] * w, cy + p.at[1] * h] : p.mid != null ? mid(p.mid) : out(p.t);
          put(id, x, y, p.r * scale);
        }
        put('orbit', cx, cy, 111 * scale);
        [211, 259, 300, 353, 32, 79, 132, 174].forEach((t, i) => beacon(out, t, i % 2 ? 1.35 : 2.1));
        [204, 251, 278, 313, 20, 115, 157].forEach((t, i) => beacon(mid, t, i % 2 ? 1.42 : 2.1));
        [124, 226, 344].forEach(t => beacon(inner, t, 1.9, true));
      } else {
        const out = line(.387, .385, .24, '', -.1), mid = line(.314, .233, .22, '', .21);
        line(.487, .446, .23, '1 5'); line(.58, .55, .13); line(.225, .151, .22, '2 6');
        for (const id of ids) {
          const [x, y, r] = Object.hasOwn(TALL, id) ? TALL[id] : [...SPARE.tall[spare++ % 4], 30];
          put(id, x * w, y * h, r * unit);
        }
        put('orbit', .5 * w, .443 * h, 64 * unit);
        [205, 255, 313, 20, 87, 130].forEach(t => beacon(out, t, 1.5));
        [312, 83, 166].forEach(t => beacon(mid, t, 1.8));
      }
    } else {
      const path = line(tall ? .297 : .32, tall ? .285 : .26, .27);
      line(.46, .395, .21, '1 5'); line(.565, .51, .1); line(.17, .142, .27, '2 5');
      [30, 110, 183, 250, 302].forEach(t => beacon(path, t, 2.1));
      const n = group.length;
      group.forEach((id, k) => {
        if (tall) {
          const rows = n === 2 ? 2 : Math.ceil(n / 2), step = Math.min(.435, .78 / rows);
          put(id, (n === 2 || n === 1 ? .5 : k % 2 ? .74 : .26) * w, ((n === 2 ? k : Math.floor(k / 2)) * step + (n === 1 ? .45 : .224)) * h,
            Math.min(h * .151, w * (n <= 2 ? .218 : .16), h * step * .34));
        } else {
          const at = n === 1 ? [[.5, .45]] : n === 2 ? [[.295, .52], [.705, .397]] : [[.138, .405], [.372, .58], [.62, .31], [.857, .46]];
          const cols = Math.ceil(n / 2);
          const [x, y] = n <= at.length ? at[k] : [(Math.floor(k / 2) + .5) / cols, k % 2 ? .66 : .28];
          put(id, x * w, y * h, scale * (n <= 2 ? 149 : n <= 4 ? 110 : 80));
        }
      });
    }
    return { w, h, tall, scale: tall ? unit : scale, cx, cy, rx, ry, shear, lines, beacons, spots, core: spots.get('orbit') ?? null };
  }

  const svg = (name, props) => { const e = document.createElementNS('http://www.w3.org/2000/svg', name); for (const k in props) e.setAttribute(k, props[k]); return e; };
  /* The paths and their little lights, into an <svg> that covers the whole screen; ox, oy: where the chart is */
  function draw(target, p, ox, oy) {
    const g = svg('g', { transform: `translate(${ox} ${oy})` });
    for (const l of p.lines) g.append(svg('ellipse', { cx: l.cx, cy: l.cy, rx: l.rx, ry: l.ry, 'stroke-opacity': l.opacity, 'stroke-dasharray': l.dash, transform: `matrix(1,${l.shear},0,1,0,${-l.cx * l.shear})` }));
    for (const b of p.beacons) {
      const at = svg('g', { transform: `translate(${b.x} ${b.y})`, class: b.warm ? 'light warm' : 'light' }), dot = svg('circle', { r: b.size, class: 'beacon' });
      dot.style.animationDelay = `-${b.delay}s`;
      at.append(svg('circle', { r: b.size * 3.4, opacity: .1 }), dot);
      g.append(at);
    }
    target.replaceChildren(g);
  }

  /* ---------- the sky: grain, a band of dust, stars, and a few that twinkle */
  const seeded = start => () => { start = (Math.imul(1664525, start) + 1013904223) >>> 0; return start / 4294967296; };
  function paint(canvas, twinkle, w, h) {
    const dpr = Math.min(devicePixelRatio || 1, 2), rng = seeded(24502);
    canvas.width = w * dpr; canvas.height = h * dpr;
    const ctx = canvas.getContext('2d', { willReadFrequently: true }); ctx.scale(dpr, dpr);
    const tile = document.createElement('canvas'), s = tile.width = tile.height = 220, tc = tile.getContext('2d', { willReadFrequently: true }), pix = tc.createImageData(s, s);
    for (let i = 0; i < pix.data.length; i += 4) { pix.data[i] = pix.data[i + 1] = pix.data[i + 2] = rng() < .5 ? 0 : 255; pix.data[i + 3] = rng() * 9; }
    tc.putImageData(pix, 0, 0); ctx.fillStyle = ctx.createPattern(tile, 'repeat'); ctx.fillRect(0, 0, w, h);
    const grain = Array.from({ length: 65536 }, rng), mix = (a, b, q) => a + (b - a) * q;
    const noise = (x, y) => { const i = Math.floor(x), j = Math.floor(y), p = x - i, q = y - j, a = p * p * (3 - 2 * p), b = q * q * (3 - 2 * q), at = (i + j * 256) & 65535; return mix(mix(grain[at], grain[(at + 1) & 65535], a), mix(grain[(at + 256) & 65535], grain[(at + 257) & 65535], a), b); };
    const cloudy = document.createElement('canvas'), nx = cloudy.width = Math.ceil(Math.min(w, 1200) / 2), ny = cloudy.height = Math.ceil(Math.min(h, 950) / 2);
    const nc = cloudy.getContext('2d', { willReadFrequently: true }), img = nc.createImageData(nx, ny);
    for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) {
      const u = x / nx, v = y / ny, a = u * 4, b = v * 3, bend = noise(a * .86, b + .5) * .8;
      const cloud = noise(a + bend, b) * .46 + noise(a * 2, b * 2) * .27 + noise(a * 5, b * 5) * .14 + noise(a * 12, b * 12) * .08 + noise(a * 24, b * 24) * .05;
      const d = (v - .83 + u * .72) + .16 * (noise(a * 1.1, b * 1.3) - .5);
      const alpha = Math.max(0, cloud - .32) * Math.exp(-d * d * 13) * 130 + Math.max(0, cloud - .4) * Math.exp(-d * d * 52) * 108;
      img.data.set([84 + u * 44, 127 - u * 34, 226, alpha * (.8 + rng() * .33)], (x + y * nx) * 4);
    }
    nc.putImageData(img, 0, 0); ctx.drawImage(cloudy, 0, 0, w, h);
    for (let i = 0; i < w * h / 505; i++) {
      let x = rng() * w, y = rng() * h; const v = rng() ** 5, bright = rng();
      if (i % 3 === 0) y = (.84 - x / w * .72 + (rng() + rng() - 1) * .25) * h;
      ctx.globalAlpha = .19 + .58 * bright; ctx.fillStyle = i % 6 === 0 ? '#ffe3bd' : i % 4 ? '#bfceff' : '#fff'; ctx.beginPath(); ctx.arc(x, y, .23 + v * .78, 0, Math.PI * 2); ctx.fill();
    }
    twinkle.replaceChildren(...Array.from({ length: Math.floor(Math.min(31, w * h / 50000)) }, () => {
      const star = document.createElement('b'), set = (k, value) => star.style.setProperty(k, value);
      set('left', rng() * 99 + '%'); set('top', 7 + rng() * 88 + '%'); set('--w', 4 + rng() * 8 + 'px'); set('--s', 1.6 + rng() * 3.5 + 's'); set('--d', -rng() * 5 + 's');
      return star;
    }));
  }
  function sky(el, canvas, twinkle) {
    let size = '', wait = 0;
    new ResizeObserver(() => {
      clearTimeout(wait);
      wait = setTimeout(() => {
        const w = el.clientWidth, h = el.clientHeight;
        // a phone's keyboard changes only the height for a moment; the sky may stretch over that
        if (w && h && size !== w + 'x' + h) { size = w + 'x' + h; paint(canvas, twinkle, w, h); }
      }, size ? 250 : 0);
    }).observe(el);
  }
  return { plan, draw, sky };
})();
