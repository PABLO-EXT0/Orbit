// The website's planets (vortexmc.space, swarm/js/planets.js at bae8dbb), copied as they are. Change them there first.
// The planets, as lists of surfaces that little pieces can sit on. A surface says how big it is (A), how densely it is
// covered (d), where a piece goes, which way it faces and its color (f), and how it moves (k, a number that MOVE knows).
// A new planet is one more entry in `make`, its size in RADIUS, and its slow turn in TURN. Without them an app gets `plain`.

const S = Math.sin,
  C = Math.cos,
  PI = Math.PI,
  TAU = PI * 2,
  fr = x => x - Math.floor(x),
  hex = h => [1, 3, 5].map(k => parseInt(h.slice(k, k + 2), 16)),
  mx = (a, b, k) => a.map((v, i) => v + (b[i] - v) * k),
  ml = (a, k) => a.map(v => Math.min(255, v * k));
const hs = (x, y, z) => fr(S(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453),
  noise = (x, y, z) => {
    const a = Math.floor(x),
      b = Math.floor(y),
      c = Math.floor(z),
      f = t => t * t * (3 - 2 * t),
      u = f(x - a),
      v = f(y - b),
      w = f(z - c),
      L = (p, q, t) => p + (q - p) * t,
      h = (i, j, k) => hs(a + i, b + j, c + k);
    return L(L(L(h(0, 0, 0), h(1, 0, 0), u), L(h(0, 1, 0), h(1, 1, 0), u), v), L(L(h(0, 0, 1), h(1, 0, 1), u), L(h(0, 1, 1), h(1, 1, 1), u), v), w);
  };
const fbm = (x, y, z) =>
  noise(x, y, z) * 0.53 + noise(x * 2.1, y * 2.1, z * 2.1) * 0.28 + noise(x * 4.3, y * 4.3, z * 4.3) * 0.13 + noise(x * 8.7, y * 8.7, z * 8.7) * 0.06;
export const eul = (x, y, z) => {
  const a = C(x),
    b = S(x),
    c = C(y),
    d = S(y),
    e = C(z),
    f = S(z);
  return [c * e, -c * f, d, a * f + b * e * d, a * e - b * f * d, -b * c, b * f - a * e * d, b * e + a * f * d, a * c];
};
const ap = (M, v) => [M[0] * v[0] + M[1] * v[1] + M[2] * v[2], M[3] * v[0] + M[4] * v[1] + M[5] * v[2], M[6] * v[0] + M[7] * v[1] + M[8] * v[2]];
const nm = v => {
    const l = Math.hypot(...v) || 1;
    return v.map(x => x / l);
  },
  cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
  add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]],
  sc = (a, k) => a.map(v => v * k);
const dir = (u, v) => {
    const y = 1 - 2 * v,
      r = Math.sqrt(Math.max(0, 1 - y * y)),
      a = u * TAU;
    return [C(a) * r, y, S(a) * r];
  },
  fib = (i, n) => {
    const y = 1 - ((i + 0.5) / n) * 2,
      r = Math.sqrt(1 - y * y),
      a = i * 2.399963;
    return [C(a) * r, y, S(a) * r];
  };
const pc = (c, ...a) => (typeof c === 'function' ? c(...a) : c);
/* surfaces. T places a surface: T(point,isDirection) */
const id = v => v;
const ball = (c, r, col, o = {}) => ({
  A: 4 * PI * r * r,
  ...o,
  f: (u, v) => {
    const d = dir(u, v),
      s = o.s || [1, 1, 1];
    return [[c[0] + d[0] * r * s[0], c[1] + d[1] * r * s[1], c[2] + d[2] * r * s[2]], nm([d[0] / s[0], d[1] / s[1], d[2] / s[2]]), pc(col, d)];
  },
});
const torus = (R, r, col, o = {}) => ({
  A: TAU * R * TAU * r,
  ...o,
  f: (u, v) => {
    const a = u * TAU,
      b = v * TAU,
      n = [C(a) * C(b), S(b), S(a) * C(b)];
    return [[C(a) * R + n[0] * r, n[1] * r + (o.y || 0), S(a) * R + n[2] * r], n, pc(col, a)];
  },
});
const box = (w, h, d, col, x, y, z, o = {}, T = null) => {
  const ar = [h * d, h * d, w * d, w * d, w * h, w * h],
    A = 2 * (h * d + w * d + w * h),
    K = [];
  let s = 0;
  ar.forEach(q => K.push((s += q / A)));
  return {
    A,
    ...o,
    f: (u, v, k) => {
      const t = fr(k * 0.7320508 + 0.37);
      let i = K.findIndex(q => t <= q);
      if (i < 0) i = 5;
      const a = u - 0.5,
        b = v - 0.5,
        g = i % 2 ? -1 : 1,
        p = i < 2 ? [g * 0.5 * w, a * h, b * d] : i < 4 ? [a * w, g * 0.5 * h, b * d] : [a * w, b * h, g * 0.5 * d],
        n = i < 2 ? [g, 0, 0] : i < 4 ? [0, g, 0] : [0, 0, g];
      const P = [p[0] + x, p[1] + y, p[2] + z];
      return [T ? T(P) : P, T ? T(n, 1) : n, pc(col, p)];
    },
  };
};
const cyl = (r, h, ax, col, x, y, z, o = {}, T = null) => {
  const A = TAU * r * h + TAU * r * r,
    side = h / (h + r),
    pt = (a, b, c) => (ax === 0 ? [c, a, b] : ax === 1 ? [a, c, b] : [a, b, c]);
  return {
    A,
    ...o,
    f: (u, v, k) => {
      const a = u * TAU;
      let p, n;
      if (fr(k * 0.7320508 + 0.2) < side) {
        p = pt(C(a) * r, S(a) * r, (v - 0.5) * h);
        n = pt(C(a), S(a), 0);
      } else {
        const g = k % 2 ? 1 : -1,
          q = Math.sqrt(v) * r;
        p = pt(C(a) * q, S(a) * q, (g * h) / 2);
        n = pt(0, 0, g);
      }
      const P = [p[0] + x, p[1] + y, p[2] + z];
      return [T ? T(P) : P, T ? T(n, 1) : n, pc(col, p)];
    },
  };
};

const TILT = [eul(0.34, 0, -0.26), eul(0.42, 0, -0.28), eul(-0.32, 0, 0), eul(0.38, 0, 0.3)];
/* Grabbit's rivers: five circles round the ball, each fed from its own source */
const INKS = [
  ['#ffe7ae', '#ffd05c', '#ffb60a', '#ee8a00'],
  ['#e3cbf4', '#b983e0', '#8a2bc2', '#601a97'],
  ['#bdebdb', '#5ccba8', '#00a37a', '#007a62'],
  ['#ffd2c4', '#ff9a7d', '#ff5a3c', '#db2d2a'],
  ['#c9d3ff', '#7f97ff', '#2547f4', '#1428c4'],
].map(a => a.map(hex));
const RV = [0, 1, 2, 3, 4].map(i => eul(i * 1.27 + 0.3, i * 2.2, i * 0.71 - 0.5)),
  FD = [];
for (let i = 0; i < 5; i++) {
  const P = [];
  for (let k = 0; k < 40; k++) {
    const a = (k / 40) * TAU;
    P.push(ap(RV[i], sc(nm([C(a), S(a * 3 + i * 2) * 0.2, S(a)]), 1.5)));
  }
  const f = [C(i * 1.257 + 0.4) * 2.9, S(i * 2.1) * 1.2 + 0.3, S(i * 1.257 + 0.4) * 2.9],
    D = p => Math.hypot(p[0] - f[0], p[1] - f[1], p[2] - f[2]),
    t = P.reduce((b, p) => (D(p) < D(b) ? p : b));
  const l = k => mx(f, t, k);
  FD.push(f, add(l(0.33), [0, 0.55, 0]), sc(l(0.7), 1.12), t);
}
const ink = (i, k, v) => {
  const [P, L, F, D] = INKS[i],
    y = v * 64,
    s = (p, m) => S(k * TAU * m + p);
  if (y > 44 + s(1, 2) * 5 && y < 59 + s(1, 1) * 5) return D;
  if (y > 10 + s(0, 2) * 6 && y < 22 + s(0, 1) * 6) return L;
  if (y > 26 + s(2.4, 2) * 7 && y < 30 + s(2.4, 1) * 7) return P;
  return F;
};

/* gel digits, drawn as strokes on a 4 by 7 grid */
const GL = {
  0: [
    [
      [2, 7],
      [0.2, 6],
      [0, 3.5],
      [0.2, 1],
      [2, 0],
      [3.8, 1],
      [4, 3.5],
      [3.8, 6],
      [2, 7],
    ],
  ],
  1: [
    [
      [0.8, 5.6],
      [2.4, 7],
      [2.4, 0],
    ],
  ],
  2: [
    [
      [0.2, 5.6],
      [2, 7],
      [3.8, 5.6],
      [3.2, 3.6],
      [0.2, 0],
      [4, 0],
    ],
  ],
  3: [
    [
      [0.3, 6.2],
      [2.2, 7],
      [3.8, 5.5],
      [3, 4],
      [1.5, 3.7],
    ],
    [
      [1.5, 3.7],
      [3.2, 3.4],
      [4, 1.8],
      [2.2, 0],
      [0.2, 0.8],
    ],
  ],
  4: [
    [
      [3, 0],
      [3, 7],
      [0, 2.2],
      [4, 2.2],
    ],
  ],
  5: [
    [
      [3.6, 7],
      [0.6, 7],
      [0.4, 3.8],
      [2.4, 4.4],
      [4, 2.4],
      [2.4, 0],
      [0.2, 0.7],
    ],
  ],
  6: [
    [
      [3.2, 7],
      [1, 5],
      [0.2, 2.4],
      [1.8, 0],
      [3.8, 1.4],
      [3.4, 3.8],
      [1.6, 4],
      [0.3, 2.6],
    ],
  ],
  7: [
    [
      [0, 7],
      [4, 7],
      [1.4, 0],
    ],
  ],
  8: [
    [
      [2, 3.7],
      [0.5, 5],
      [1, 6.7],
      [2, 7],
      [3, 6.7],
      [3.5, 5],
      [2, 3.7],
      [0.2, 2.2],
      [0.8, 0.4],
      [2, 0],
      [3.2, 0.4],
      [3.8, 2.2],
      [2, 3.7],
    ],
  ],
  9: [
    [
      [3.7, 4.4],
      [2.4, 3],
      [0.6, 3.2],
      [0.2, 5.6],
      [2, 7],
      [3.8, 5.8],
      [3.6, 3],
      [1.2, 0],
    ],
  ],
  ':': [
    [
      [1, 2],
      [1, 2.05],
    ],
    [
      [1, 5],
      [1, 5.05],
    ],
  ],
};
const digits = (txt, h, col) => {
  const u = h / 7,
    r = h * 0.125,
    out = [];
  let x = 0;
  const G = [];
  for (const c of txt) {
    const w = { ':': 2, 1: 3.4 }[c] ?? 4;
    G.push([c, x + w / 2, w]);
    x += w + 1.5;
  }
  const half = (x - 1.5) / 2,
    k = Math.min(1, 2.75 / (half * 2 * u));
  G.forEach(([c, cx, w], gi) =>
    GL[c].forEach(s => {
      const at = q => {
        const n = s.length - 1,
          i = Math.min(n - 1, Math.floor(q * n)),
          t = q * n - i,
          g = j => s[Math.max(0, Math.min(n, j))],
          a = g(i),
          b = g(i + 1),
          z = g(i - 1),
          y = g(i + 2),
          t2 = t * t,
          t3 = t2 * t;
        return [0, 1].map(e => {
          const m0 = 0.3 * (b[e] - z[e]),
            m1 = 0.3 * (y[e] - a[e]);
          return (2 * t3 - 3 * t2 + 1) * a[e] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * b[e] + (t3 - t2) * m1;
        });
      };
      let len = 0;
      for (let j = 1; j < s.length; j++) len += Math.hypot(s[j][0] - s[j - 1][0], s[j][1] - s[j - 1][1]) * u;
      const P = q => {
        const a = at(q);
        return [(a[0] - w / 2 + cx - half) * u * k, (a[1] - 3.5) * u * k, 1.9];
      };
      out.push({
        A: Math.max(len, 0.05) * TAU * r,
        d: 2.6,
        k: 12,
        f: (a, b) => {
          const p = P(a),
            p2 = P(Math.min(1, a + 0.01)),
            p1 = P(Math.max(0, a - 0.01)),
            t = nm([p2[0] - p1[0], p2[1] - p1[1], 0]),
            e = b * TAU,
            n = [-t[1] * C(e), t[0] * C(e), S(e)];
          return [add(p, sc(n, r * k)), n, col, gi * 0.8];
        },
      });
      [0, 1].forEach(q => {
        const c = P(q),
          b = ball(c, r * k, col);
        out.push({ ...b, d: 2.6, k: 12, f: (a, e) => [...b.f(a, e), gi * 0.8] });
      });
    }),
  );
  return out;
};

/* the ten numbers on Lastgig's meter, read from a small drawing */
let NUM = null;
const num = () => {
  if (NUM) return NUM;
  const c = typeof OffscreenCanvas === 'function' ? new OffscreenCanvas(640, 80) : Object.assign(document.createElement('canvas'), { width: 640, height: 80 });
  const g = c.getContext('2d', { willReadFrequently: true });
  g.fillStyle = '#fff';
  g.font = '700 76px sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let i = 0; i < 10; i++) g.fillText(i, i * 64 + 32, 43);
  return (NUM = g.getImageData(0, 0, 640, 80).data);
};

const make = {
  orbit() {
    const a = hex('#ffb52e'),
      b = hex('#fff0c4');
    return {
      r: 4.35,
      p: [
        ball([0, 0, 0], 3, d => mx(a, b, Math.min(1, Math.max(0, (fbm(d[0] * 2.6 + 7, d[1] * 2.6, d[2] * 2.6) - 0.36) * 3.2)))),
        torus(4.05, 0.085, x => (fr((x / TAU) * 24) < 0.5 ? [255, 255, 250] : [206, 226, 214]), { k: 24, a: 0.35, d: 2.2 }),
        (() => {
          const c = C(5.6) * 4.05,
            s = S(5.6) * 4.05;
          return { ...ball([c, 0, s], 0.42, hex('#ff9d1c')), k: 24, q: 0.7, d: 2 };
        })(),
      ],
    };
  },
  vortexmc() {
    const st = ['#7c2f2b', '#b4492f', '#d9683a', '#ee8f4a', '#c9553a', '#f3b565', '#a63f33', '#e27a3f'].map(hex),
      R = 9,
      F = [],
      cell = 0.21,
      h = (x, y, z) => {
        const l = Math.hypot(x, y, z);
        return l <= R + 1.6 && l <= (fbm(x / 6 + 3, y / 6, z / 6 + 8) > 0.5 ? R + 0.9 : R - 0.3);
      };
    for (let x = -11; x < 12; x++)
      for (let y = -11; y < 12; y++)
        for (let z = -11; z < 12; z++) {
          if (!h(x, y, z)) continue;
          [
            [1, 0, 0],
            [-1, 0, 0],
            [0, 1, 0],
            [0, -1, 0],
            [0, 0, 1],
            [0, 0, -1],
          ].forEach(n => {
            if (h(x + n[0], y + n[1], z + n[2])) return;
            const q = fbm(x / 6 + 3, y / 6, z / 6 + 8),
              t = 0.88 + hs(x, y, z) * 0.24;
            F.push([[x, y, z], n, ml(q < 0.44 ? [36, 152, 156] : q > 0.6 ? [255, 210, 122] : st[(y + 40) % 8], t)]);
          });
        }
    F.sort((a, b) => hs(...a[0]) - hs(...b[0]));
    const RG = [],
      pal = ['#7cc55a', '#ecdcb4', '#c06be0', '#7f93b8', '#f2703a', '#ffc93a'].map(hex);
    for (let i = 0; i < 230; i++) {
      const q = i / 230,
        a = q * 19 + (i % 2) * PI,
        r = 2.5 + q * 1.15 + (hs(i, 1, 1) - 0.5) * 0.3;
      RG.push([[C(a) * r, (hs(i, 2, 1) - 0.5) * 0.24, S(a) * r], eul(hs(i, 3, 1) * 3, hs(i, 4, 1) * 3, 0), (0.075 + hs(i, 5, 1) * 0.1) * (1.1 - q * 0.35), pal[i % 6]]);
    }
    return {
      r: 3,
      p: [
        {
          A: F.length * cell * cell,
          k: 14,
          f: (u, v, k) => {
            const [c, n, col] = F[k % F.length],
              a = u - 0.5,
              b = v - 0.5,
              p = n[0] ? [n[0] * 0.5, a, b] : n[1] ? [a, n[1] * 0.5, b] : [a, b, n[2] * 0.5];
            const ed = Math.max(Math.abs(a), Math.abs(b)) > 0.41 ? 0.86 : 1;
            return [[0, 1, 2].map(e => (c[e] + p[e]) * cell), n, ml(col, ed)];
          },
        },
        {
          A: 14,
          d: 1.25,
          k: 25,
          f: (u, v, k) => {
            const [c, M, s, col] = RG[k % 230],
              i = Math.floor(k / 230) % 6,
              g = i % 2 ? -1 : 1,
              a = u - 0.5,
              b = v - 0.5,
              p = i < 2 ? [g * 0.5, a, b] : i < 4 ? [a, g * 0.5, b] : [a, b, g * 0.5],
              n = i < 2 ? [g, 0, 0] : i < 4 ? [0, g, 0] : [0, 0, g];
            return [add(c, ap(M, sc(p, s))), ap(M, n), col, -0.32];
          },
        },
      ],
    };
  },
  ledger() {
    const o = hex('#ff5a14'),
      hi = hex('#ffb03a'),
      D = new Date(),
      txt = `${D.getHours() % 12 || 12}:${String(D.getMinutes()).padStart(2, '0')}`,
      sh = (d, c, a, b) => {
        const x = d[0] - c[0],
          y = d[1] - c[1];
        return d[2] > 0 && (x * 0.82 + y * 0.57) ** 2 / a + (y * 0.82 - x * 0.57) ** 2 / b < 1;
      };
    return {
      r: 2.75,
      p: [
        {
          ...ball([0, 0, 0], 1.6, d =>
            sh(d, [-0.42, 0.6], 0.05, 0.009) || sh(d, [-0.66, 0.33], 0.004, 0.004) ? [255, 250, 240] : mx(o, hi, Math.max(0, -d[1] - 0.25) * 1.1),
          ),
          k: 11,
        },
        ...digits(txt, 1.02, hex('#fff3dc')),
        torus(2.55, 0.045, hex('#ffc9a0'), { k: 26, a: 0.2, d: 1.6 }),
        ...['#ff5410', '#f01069', '#07a052', '#175ffa'].map(hex).map((c, i) => ({
          A: 1.1,
          d: 1.5,
          k: 13,
          f: (u, v) => {
            const a = v * PI,
              k = v,
              r = S(a) * (1 - k * 0.55) * 0.36,
              t = u * TAU,
              n = nm([C(t) * S(a), -C(a) * 0.8 + k * 0.3, S(t) * S(a)]);
            return [[C(t) * r, -C(a) * 0.32 + k * k * 0.3, S(t) * r], n, k > 0.55 && k < 0.75 && fr(u + 0.1) < 0.16 ? [255, 255, 255] : c, i];
          },
        })),
      ],
    };
  },
  cueform() {
    const N = 300,
      P = ['#e8483d', '#f0783a', '#efb03e', '#fbd675', '#fff1cf'].map(hex),
      D = [];
    for (let i = 0; i < N; i++) {
      const d = fib(i, N),
        t = nm(cr(d, Math.abs(d[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
      D.push([d, t, cr(d, t), P[Math.min(4, Math.floor((d[1] + 1) * 2.5))]]);
    }
    const w = 0.15;
    return {
      r: 2.7,
      p: [
        { ...ball([0, 0, 0], 1, hex('#1c2fa6')), d: 0.55 },
        {
          A: N * (w * w * 1.6 + 4 * w * 0.62),
          k: 3,
          mx: 0.05,
          f: (u, v, k) => {
            const [d, t, b, c] = D[k % N],
              i = Math.floor(k / N) % 7;
            let x = (u - 0.5) * w,
              y = 0.5 * w,
              a = Math.sqrt(v),
              n = b;
            if (i === 6 || i === 3) {
              a = 1;
              y = (v - 0.5) * w;
              n = d;
            } else if (i % 4 === 1) {
              n = sc(b, -1);
              y = -y;
            } else if (i % 4 === 2) {
              y = x;
              x = 0.5 * w;
              n = t;
            } else if (i % 4 === 3 || (i === 0 && k % 2)) {
              y = x;
              x = -0.5 * w;
              n = sc(t, -1);
            }
            return [[0, 1, 2].map(e => d[e] + t[e] * x + b[e] * y), n, ml(c, 0.6 + 0.44 * a), (k % N) + a * 0.98];
          },
        },
        { ...torus(2.5, 0.05, hex('#ffcf8a')), k: 4, d: 2.4 },
        {
          A: 0.6,
          d: 3,
          k: 27,
          f: (u, v) => {
            const d = dir(u, v),
              s = 0.24 / (Math.abs(d[0]) + Math.abs(d[1]) + Math.abs(d[2]));
            return [[2.5 + d[0] * s, d[1] * s, d[2] * s], nm(d.map(Math.sign)), [255, 246, 224], -0.5];
          },
        },
      ],
    };
  },
  grabbit() {
    return {
      r: 2.65,
      p: [
        ball([0, 0, 0], 1.45, hex('#1b1a3a'), { d: 0.8 }),
        ...INKS.map((I, i) => ({
          A: TAU * 1.5 * 0.3,
          d: 1.9,
          k: 5,
          f: (u, v) => [[u, v * 2 - 1, i], [0, 1, 0], ink(i, u * 5, v), 0, ap(RV[i], [C(u * TAU) * 1.5, 0, S(u * TAU) * 1.5])],
        })),
        ...INKS.map((I, i) => ({ A: 1.8 * 0.3, d: 2.4, k: 6, f: (u, v) => [[u, v * 2 - 1, i], [0, 1, 0], ink(i, u * 2, v), 0, mx(FD[i * 4], FD[i * 4 + 3], u)] })),
        ...INKS.map((I, i) => ({
          ...ball([0, 0, 0], 0.25 + (i % 3) * 0.05, I[2]),
          d: 1.8,
          k: 7,
          f: (u, v) => {
            const d = dir(u, v),
              r = 0.25 + (i % 3) * 0.05;
            return [sc(d, r), d, I[2], i, FD[i * 4]];
          },
        })),
      ],
    };
  },
  vidsize() {
    const H = [
        ['#8a5f58', 142, 12, 4, 1],
        ['#55475c', 162, 11, 5, 3],
        ['#1f4a50', 188, 9, 3, 0.4],
        ['#123238', 214, 7, 6, 2],
      ].map(a => [hex(a[0]), ...a.slice(1)]),
      a = hex('#2a7f86'),
      b = hex('#4fb3a4'),
      c = hex('#f0ac68');
    const film = (u, v) => {
      const y = 256 - v * 196;
      let col = y < 108 ? mx(a, b, Math.max(0, (y - 60) / 48)) : mx(b, c, Math.min(1, (y - 108) / 40));
      for (const s of [0.25, 0.75]) if (Math.hypot((u - s) * 512, (y - 104) * 1.25) < 23) col = [255, 242, 196];
      H.forEach(([q, Y, A, n, p]) => {
        if (y > Y + S(u * TAU * n + p) * A + S(u * TAU * n * 3 + p) * A * 0.3) col = q;
      });
      return ml(col, 1.12);
    };
    return {
      r: 2.75,
      p: [
        { A: 4 * PI * 3.6 * 0.62, k: 8, f: (u, v) => [[u * TAU, v, 0], [0, 1, 0], film(u, v), 0, [C(u * TAU) * 1.8, v * 2 - 1.8, S(u * TAU) * 1.8]] },
        {
          A: PI * 3.3,
          d: 0.9,
          k: 9,
          f: (u, v) => {
            const r = Math.sqrt(v),
              t = u * TAU;
            return [[C(t) * r, 0, S(t) * r], [0, 1, 0], r > 0.94 ? [236, 255, 250] : [176, 234, 224]];
          },
        },
        (() => {
          const t = torus(2, 0.04, hex('#9fc9c3'), { d: 2 });
          return {
            ...t,
            f: (u, v) => {
              const q = t.f(u, v);
              return [[q[0][0], q[0][2], q[0][1]], [q[1][0], q[1][2], q[1][1]], q[2]];
            },
          };
        })(),
        torus(0.62, 0.1, hex('#a9d3cc'), { y: 1.88, d: 1.6 }),
        ...Array.from({ length: 22 }, (_, i) => {
          const t = (i / 22) * TAU,
            r = 1.8;
          return { ...ball([C(t) * r, -0.95, S(t) * r], 0.12, hex('#ff4a2b'), { s: [1, 0.75, 1] }), d: 1.6 };
        }),
        { ...ball([0, 0, 0], 0.4, hex('#f3dd98')), k: 20, q: 2.45, d: 1.5 },
      ],
    };
  },
  lastgig() {
    const y0 = -0.62,
      rk = ['#4a3a58', '#6f4b66', '#a5646a', '#e08a6a'].map(hex),
      B = (w, h, d, c, x, y, z, o) => box(w, h, d, c, x, y + y0, z, o),
      wall = hex('#fff0d2'),
      tr = hex('#8a4532'),
      rf = p => ml(hex('#d2463d'), 0.9 + 0.16 * (fr(p * 7) < 0.5 ? 1 : 0));
    const slope = g => ({
        A: 1.705 * 1.52,
        k: 15,
        f: (u, v) => {
          const a = v;
          return [[g * 1.36 * (1 - a), 1.36 + y0 + a * 1.11, (u - 0.5) * 1.52], nm([g * 1.08, 1.32, 0]), rf(a)];
        },
      }),
      gab = g => ({
        A: 1.32 * 1.08,
        k: 15,
        f: (u, v) => {
          let a = u,
            b = v;
          if (a + b > 1) {
            a = 1 - a;
            b = 1 - b;
          }
          return [[-1.32 + 2.64 * (a + b * 0.5), 1.36 + y0 + b * 1.08, g * 0.74], [0, 0, g], ml(hex('#c23c35'), 0.95)];
        },
      });
    const drum = (x, bg, k) => ({
      A: TAU * 0.62 * 0.62,
      d: 1.7,
      k: 17,
      f: (u, v) => {
        const d = num(),
          i = Math.floor(u * 10),
          X = Math.floor(i * 64 + v * 63),
          Y = Math.floor(fr(u * 10) * 79),
          on = d[(Y * 640 + X) * 4 + 3] > 110;
        return [[x + (v - 0.5) * 0.62, u * TAU, 0], [0, 0, 1], on ? [255, 255, 255] : bg, k, [x, 0, 0.7]];
      },
    });
    return {
      r: 2.85,
      p: [
        {
          A: 13,
          d: 0.9,
          f: (u, v) => {
            const d = dir(u, v),
              n = fbm(d[0] * 2 + 21, d[1] * 2, d[2] * 2 + 3),
              r = 1.45 + (n - 0.5) * 0.5,
              y = Math.min(d[1] * r * 0.78, 0.62);
            return [[d[0] * r, y - 1.24, d[2] * r], y > 0.6 ? [0, 1, 0] : d, ml(n < 0.46 ? rk[0] : n < 0.54 ? rk[1] : n < 0.6 ? rk[2] : rk[3], 1.15)];
          },
        },
        B(1.96, 1.35, 1.2, p => (Math.abs(p[0]) > 0.86 ? tr : wall), 0, 0.67, 0, { d: 1.2 }),
        slope(1),
        slope(-1),
        gab(1),
        gab(-1),
        B(0.32, 0.8, 0.32, hex('#8f4a37'), -0.62, 2.1, -0.1, { k: 15 }),
        B(1.56, 0.96, 0.14, hex('#16232b'), 0, 0.68, 0.64, { d: 1.4 }),
        drum(-0.35, hex('#33464f'), 0),
        drum(0.35, hex('#e23a26'), 1),
        ...Array.from({ length: 18 }, (_, i) => ({ ...box(0.17, 0.17, 0.17, hex(i % 3 ? '#ffb35c' : '#35d3bd'), 0, 0, 0, { k: 16, q: i }), d: 1.6 })),
        { ...ball([0, 0, 0], 0.27, hex('#ffc56a')), k: 20, q: 2.05, d: 1.6 },
      ],
    };
  },
  boxcar() {
    const s = 0.95,
      R = 1.5 * s,
      P = [ball([0, 0, 0], 1, null)],
      g = (u, v) => {
        const d = dir(u, v),
          f = Math.min(1, Math.max(0, (Math.abs(d[1]) - 0.2) * 3)),
          q = [Math.round(d[0] * 9) / 9, Math.round(d[1] * 9) / 9, Math.round(d[2] * 9) / 9],
          n = fbm(d[0] * 1.7 + 11, d[1] * 1.7 + 2, d[2] * 1.7 + 7),
          r = R + (Math.max(0.47, n) - 0.47) * 2.3 * f;
        return [sc(d, r), d, ml(hex(f < 0.12 ? '#dcc48e' : n < 0.47 ? '#3cc0dc' : n < 0.56 ? '#84cc4e' : n < 0.63 ? '#5fae3e' : '#fff8e8'), 0.93 + hs(...q) * 0.13)];
      };
    P[0] = { A: 4 * PI * R * R * 1.1, f: g };
    for (const y of [-0.13, 0.13]) P.push(torus(R + 0.07, 0.03, hex('#24424e'), { y, d: 1.6 }));
    for (let i = 0; i < 44; i++) {
      const a = (i / 44) * TAU;
      P.push(
        box(0.06, 0.42, 0.1, hex('#8a5f3a'), 0, 0, 0, {}, (v, n) => {
          const x = v[0] + (n ? 0 : R + 0.03),
            z = v[2];
          return [C(a) * x - S(a) * z, v[1], S(a) * x + C(a) * z];
        }),
      );
    }
    let t = 0;
    for (let i = 0; t < 30 && i < 400; i++) {
      const d = fib((i * 37) % 200, 200);
      if (Math.abs(d[1]) < 0.36) continue;
      const n = fbm(d[0] * 1.7 + 11, d[1] * 1.7 + 2, d[2] * 1.7 + 7);
      if (n < 0.48) continue;
      t++;
      const h = 0.3 + hs(i, 1, 2) * 0.2,
        x = nm(cr(d, [0.3, 0.1, 1])),
        z = cr(d, x),
        b = sc(d, R + (Math.max(0.47, n) - 0.47) * 2.3 - 0.02);
      P.push({
        A: 0.13,
        d: 1.5,
        f: (u, v) => {
          const a = u * TAU,
            k = 1 - Math.sqrt(v),
            q = 0.14 * (1 - k);
          return [
            [0, 1, 2].map(e => b[e] + d[e] * k * h + (x[e] * C(a) + z[e] * S(a)) * q),
            nm([0, 1, 2].map(e => x[e] * C(a) + z[e] * S(a) + d[e] * 0.4)),
            ml(hex('#2f8a3e'), 0.85 + k * 0.4),
          ];
        },
      });
    }
    const big = 1.42 * s,
      car = (i, L) => {
        const a = i * 0.56 + (i ? 0.05 : 0),
          T = (v, n) => {
            const x = v[0] * (n ? 1 : big) + (n ? 0 : R + 0.08),
              y = v[1] * (n ? 1 : big),
              z = v[2] * (n ? 1 : big);
            return [C(a) * x + S(a) * z, y, S(a) * x - C(a) * z];
          };
        L(T).forEach(p => P.push({ ...p, k: 2, q: -0.42, d: 1.7 }));
      },
      wh = (T, Z) => Z.flatMap(z => [-0.21, 0.21].map(y => cyl(0.12, 0.08, 1, hex('#1b343e'), 0.1, y, z, {}, T))),
      bx = (T, w, h, d, c, x, y, z) => box(w, h, d, hex(c), x, y, z, {}, T);
    car(0, T => [
      bx(T, 0.1, 0.4, 0.8, '#1b343e', 0.15, 0, 0),
      cyl(0.2, 0.48, 2, hex('#ee3f2a'), 0.36, 0, 0.14, {}, T),
      cyl(0.21, 0.05, 2, hex('#ffd166'), 0.36, 0, 0.39, {}, T),
      cyl(0.1, 0.26, 0, hex('#1b343e'), 0.64, 0, 0.24, {}, T),
      bx(T, 0.5, 0.4, 0.28, '#2a7d9c', 0.42, 0, -0.24),
      bx(T, 0.07, 0.5, 0.38, '#ffdf85', 0.69, 0, -0.24),
      ...wh(T, [-0.24, 0.02, 0.26]),
      ...[
        [0.95, 0.14, 0.1],
        [1.14, 0.17, -0.12],
        [1.3, 0.13, -0.36],
      ].map(([x, r, z]) => {
        const c = T([x, 0, z]);
        return ball(c, r * big, [255, 255, 255]);
      }),
    ]);
    const LO = [
      ['#fff8e8', '#2a7d9c'],
      ['#7a55d8', '#ffffff'],
      ['#ff7fb0', '#1b343e'],
      ['#86c94f', '#fff8e8'],
    ];
    for (let i = 1; i < 5; i++)
      car(i, T => [
        bx(T, 0.24, 0.42, 0.56, '#f7b430', 0.28, 0, 0),
        bx(T, 0.07, 0.48, 0.6, '#ffdf85', 0.42, 0, 0),
        bx(T, 0.26, 0.34, 0.38, LO[i - 1][0], 0.57, 0, 0),
        bx(T, 0.05, 0.14, 0.4, LO[i - 1][1], 0.71, 0, 0),
        ...wh(T, [-0.18, 0.18]),
      ]);
    return { r: 2.62, p: P };
  },
  // Sleeve's Deck: five day cards, leaning, one behind the other. MOVE's 18 takes the front one out and puts it at the back.
  // A piece's place is measured from the middle of its own card; its fourth number is the card.
  sleeve() {
    const W = 3.2,
      H = 2.3,
      R = 0.24,
      dark = hex('#161210'),
      light = hex('#fff5e0'),
      ink = hex('#1a1206'),
      CARDS = [
        ['#ff9fb9', ink, '24'],
        ['#f5b52c', ink, '23'],
        ['#0f6f6c', light, '21'],
        ['#f7e0b5', ink, '17'],
        ['#2a44d8', light, '12'],
      ],
      sky = ['#8fc6e8', '#f6b77f', '#b9a3e3', '#9fd8c8', '#f3d58c', '#7f9fd8'].map(hex),
      land = ['#3f7a4a', '#a5553f', '#4a3a6e', '#2f6f7a', '#8a6a2f', '#26385e'].map(hex),
      rest = (i, x, y, z) => [x, y - 1 + i * 0.52, z + 0.5 - i * 0.24];
    // how far a point is from a stroke of a digit, both measured on the digit's 4 by 7 grid
    const far = (c, x, y) =>
      Math.min(
        ...GL[c].flatMap(s =>
          s.slice(1).map((b, j) => {
            const a = s[j],
              dx = b[0] - a[0],
              dy = b[1] - a[1],
              t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)));
            return Math.hypot((x - a[0] - dx * t) * 0.72, y - a[1] - dy * t);
          }),
        ),
      );
    const face = (i, x, y) => {
      const [bg, on, day] = CARDS[i],
        top = H / 2 - y;
      if (top < 0.5) {
        const u = 0.32 / 7;
        for (let j = 0; j < 2; j++) {
          const gx = (x - (-W / 2 + 0.2 + j * 0.19)) / (u * 0.72),
            gy = (H / 2 - 0.09 - y) / -u + 7;
          if (gx > -1.5 && gx < 5.5 && gy > -1.2 && gy < 8.2 && far(day[j], gx, gy) < 0.8) return on;
        }
        if (x > -W / 2 + 0.68 && x < -W / 2 + 1.3 && Math.abs(top - 0.25) < 0.045) return on;
        return hex(bg);
      }
      // six sample photos: sky, sun and two hills
      const a = (x + W / 2 - 0.13) / ((W - 0.26) / 3),
        b = (H / 2 - 0.52 - y) / ((H - 0.65) / 2),
        c = Math.floor(a),
        r = Math.floor(b),
        u = a - c,
        v = b - r;
      if (c < 0 || c > 2 || r < 0 || r > 1 || u < 0.035 || u > 0.965 || v < 0.04 || v > 0.96) return hex(bg);
      const n = (i * 5 + c + r * 3) % 6,
        h1 = 0.62 + S(u * 4 + n * 1.7) * 0.12,
        h2 = 0.8 + S(u * 6 + n * 3.1) * 0.08;
      if (v > h2) return ml(land[n], 0.66);
      if (v > h1) return land[n];
      if (Math.hypot((u - 0.3 - (n % 3) * 0.2) * 1.25, v - 0.34) < 0.14) return [255, 244, 205];
      return mx(sky[n], [255, 250, 240], v * 0.5);
    };
    // a point of the rounded rectangle, pulled in at the corners
    const round = (x, y) => {
      const cx = Math.max(-W / 2 + R, Math.min(W / 2 - R, x)),
        cy = Math.max(-H / 2 + R, Math.min(H / 2 - R, y)),
        d = Math.hypot(x - cx, y - cy);
      return d > R ? [cx + ((x - cx) / d) * R, cy + ((y - cy) / d) * R] : [x, y];
    };
    const straight = [W - 2 * R, H - 2 * R],
      around = 2 * (straight[0] + straight[1]) + TAU * R;
    const rim = q => {
      // walks once round the edge
      let l = q * around;
      for (let side = 0; side < 4; side++) {
        const len = straight[side % 2],
          turn = (side * PI) / 2,
          c = C(turn),
          s = S(turn),
          half = side % 2 ? [H / 2, W / 2] : [W / 2, H / 2];
        if (l < len) {
          const x = l - len / 2,
            y = -half[1];
          return [x * c - y * s, x * s + y * c];
        }
        l -= len;
        if (l < (PI / 2) * R) {
          const a = l / R - PI / 2,
            x = half[0] - R + C(a) * R,
            y = -half[1] + R + S(a) * R;
          return [x * c - y * s, x * s + y * c];
        }
        l -= (PI / 2) * R;
      }
      return [0, -H / 2];
    };
    return {
      r: 2.75,
      p: CARDS.flatMap((_, i) => [
        {
          A: W * H,
          k: 18,
          f: (u, v) => {
            const [x, y] = round((u - 0.5) * W, (v - 0.5) * H);
            return [[x, y, 0], [0, 0, 1], face(i, x, y), i, rest(i, x, y, 0)];
          },
        },
        {
          A: around * 0.08,
          d: 2.2,
          k: 18,
          f: u => {
            const [x, y] = rim(u);
            return [[x, y, 0.02], [0, 0, 1], dark, i, rest(i, x, y, 0)];
          },
        },
      ]),
    };
  },
  // Underpass: a ring of watched ground, and a spiral road going down under it to your server. MOVE's 19 drives the cars.
  // A car's piece is measured from the middle of its own car; its fourth number is where on the road that car starts.
  underpass() {
    const road = s => {
        const k = Math.max(0, Math.min(1, s / 0.2)),
          r = 2.15 - 0.65 * k * k * (3 - 2 * k),
          a = s * TAU * 2.2;
        return [C(a) * r, 1.2 - (2.8 * Math.max(0, s - 0.08)) / 0.92, S(a) * r];
      },
      strip = (from, to, lift, col, o = {}) => ({
        A: (to - from) * 24,
        ...o,
        f: (u, v) => {
          const p = road(u),
            r = Math.hypot(p[0], p[2]),
            d = from + (to - from) * v;
          return [[p[0] * (1 + d / r), p[1] + lift, p[2] * (1 + d / r)], [0, 1, 0], pc(col, u, v)];
        },
      }),
      ring = (r0, r1, y, col) => ({
        A: PI * (r1 * r1 - r0 * r0),
        f: (u, v) => {
          const r = Math.sqrt(r0 * r0 + (r1 * r1 - r0 * r0) * v),
            a = u * TAU;
          return [[C(a) * r, y, S(a) * r], [0, 1, 0], pc(col, r)];
        },
      }),
      wall = (r, y0, y1) => ({
        A: TAU * r * (y1 - y0),
        f: (u, v) => {
          const a = u * TAU;
          return [[C(a) * r, y0 + (y1 - y0) * v, S(a) * r], [C(a), 0, S(a)], hex(v > 0.7 ? '#3a5a42' : v > 0.35 ? '#2c4536' : '#4a3d2c')];
        },
      }),
      asphalt = hex('#46534d'),
      line = hex('#ece9cd');
    const P = [
      ring(1.86, 2.55, 1.13, hex('#2f5a45')),
      wall(2.55, 0.8, 1.13),
      strip(-0.3, 0.3, -0.03, (u, v) => (Math.abs(v - 0.5) < 0.05 && fr(u * 46) < 0.55 ? line : asphalt), { d: 1.15 }),
      strip(-0.38, -0.3, 0.03, hex('#8affc0'), { d: 1.7 }),
      strip(0.3, 0.38, 0.03, hex('#8affc0'), { d: 1.7 }),
      ring(0, 1.9, -2.12, r => hex(r > 1.7 ? '#33473d' : '#1f2d27')),
    ];
    // the cameras that watch the open road
    for (const a of [0.9, 2.7, 4.6]) {
      const x = C(a) * 2.42,
        z = S(a) * 2.42;
      P.push(
        cyl(0.04, 0.5, 1, hex('#8b9a92'), x, 1.4, z, { d: 2 }),
        box(0.26, 0.2, 0.26, hex('#c3ccc6'), x, 1.72, z, { d: 2 }),
        ball([x * 0.93, 1.72, z * 0.93], 0.09, hex('#ff5a40'), { d: 3 }),
      );
    }
    // your server, where the road ends
    const [ex, ey, ez] = road(1);
    P.push(box(0.78, 0.56, 0.6, p => hex(p[1] > 0.2 ? '#7d9187' : '#5d7067'), ex, ey - 0.22, ez, { d: 1.5 }));
    for (let i = 0; i < 4; i++) P.push(ball([ex - 0.24 + i * 0.16, ey - 0.16, ez + 0.32], 0.055, hex('#8affc0'), { d: 3 }));
    ['#e0603f', '#e8b23c', '#d9d9c6', '#4fa3a5', '#d98a9a', '#7fae5a', '#e0603f', '#e8b23c'].forEach((c, i, all) => {
      const a = i / all.length,
        dark = hex('#14201d');
      // a car is built facing +z, its wheels on the road
      for (const q of [
        box(0.3, 0.14, 0.5, hex(c), 0, 0.14, 0),
        box(0.26, 0.13, 0.25, p => (p[1] > 0.04 ? hex(c) : dark), 0, 0.27, -0.04),
        ...[-0.16, 0.16].flatMap(x => [-0.15, 0.15].map(z => box(0.06, 0.11, 0.11, dark, x, 0.055, z))),
        ball([0, 0.15, 0.27], 0.05, hex('#fff3c9')),
      ])
        P.push({
          A: q.A,
          d: 2,
          k: 19,
          f: (u, v, k) => {
            const [p, n, col] = q.f(u, v, k),
              o = road(a);
            return [p, n, col, a, [o[0] + p[0], o[1] + p[1], o[2] + p[2]]];
          },
        });
    });
    return { r: 2.75, p: P };
  },
  // Sweep's city: a round island where your files stand as towers, a park for the free space, and a crane whose
  // wrecking ball swings (MOVE's 21) at the tallest one while little cars go round the shore (MOVE's 22).
  sweep() {
    const Y = -0.7,
      cream = hex('#fff0c8'),
      earth = hex('#3a2230'),
      steel = hex('#e0b13a'),
      grey = hex('#9aa0ad'),
      disk = (r, y, col, o = {}) => ({
        A: PI * r * r,
        ...o,
        f: (u, v) => {
          const q = Math.sqrt(v) * r,
            a = u * TAU,
            p = [C(a) * q, y, S(a) * q];
          return [p, [0, o.down ? -1 : 1, 0], pc(col, p)];
        },
      }),
      // a tower with rows of lit windows on its sides
      tower = (w, h, x, z, col) =>
        box(w, h, w, p => {
          if (Math.abs(p[1]) > h / 2 - 0.001) return ml(hex(col), 0.8);
          const along = Math.abs(Math.abs(p[0]) - w / 2) < 0.001 ? p[2] : p[0];
          return Math.abs(along) < w * 0.4 && fr((along / w) * 3 + 0.5) > 0.42 && fr(p[1] / 0.27) > 0.48 ? cream : hex(col);
        }, x, Y + h / 2, z, { d: 1.6 }),
      pine = (x, z, h, col) => ({
        A: PI * h * 0.27 * h,
        d: 2,
        f: (u, v) => {
          const a = u * TAU,
            k = Math.sqrt(v),
            r = h * 0.34 * k;
          return [[x + C(a) * r, Y + 0.1 + h * (1 - k), z + S(a) * r], nm([C(a), 0.45, S(a)]), ml(hex(col), 1.12 - 0.3 * k)];
        },
      });
    const P = [
      disk(2.15, Y, p => hex(Math.hypot(p[0], p[2]) > 1.84 ? '#4b2c3c' : p[0] > 0.3 ? '#2f6b46' : '#2a1722')),
      { A: TAU * 2.15 * 0.5, f: (u, v) => [[C(u * TAU) * 2.15, Y - 0.5 * v, S(u * TAU) * 2.15], [C(u * TAU), 0, S(u * TAU)], v < 0.22 ? hex('#6a4457') : earth] },
      disk(2.15, Y - 0.5, earth, { down: true, d: 0.35 }),
      tower(0.74, 1.95, -1.05, -0.35, '#ff7a59'),
      tower(0.66, 1.35, -0.3, -1.15, '#45b8a6'),
      tower(0.66, 0.95, -0.95, 0.75, '#7391f2'),
      tower(0.46, 0.45, -0.1, 0.15, '#8a5a72'),
      tower(0.42, 0.3, -0.25, 1.35, '#8a5a72'),
      ...[[0.85, 0.85, 0.75], [1.4, 0.3, 0.62], [0.7, 0.25, 0.5], [0.55, 1.4, 0.55], [1.15, 1.2, 0.45], [1.45, -0.85, 0.66], [0.75, -1.3, 0.5]]
        .map(([x, z, h], i) => pine(x, z, h, i % 2 ? '#3f8a57' : '#57a86c')),
      // the crane: its mast in the park, its arm over the city
      box(0.14, 2.65, 0.14, steel, 1.2, Y + 1.32, -0.35, { d: 2 }),
      box(1.9, 0.13, 0.13, steel, 0.55, 1.98, -0.35, { d: 2 }),
      box(0.34, 0.26, 0.3, hex('#8f4a37'), 1.45, 1.82, -0.35, { d: 1.5 }),
      box(0.42, 0.14, 0.42, earth, 1.2, Y + 0.07, -0.35),
      // measured from where the cable hangs
      box(0.05, 1.3, 0.05, hex('#cbaab3'), 0, -0.65, 0, { k: 21, d: 4 }),
      ball([0, -1.52, 0], 0.32, d => (d[0] < -0.35 && d[1] > 0.45 && d[2] > 0.1 ? hex('#d9dce6') : grey), { k: 21, d: 1.8 }),
    ];
    ['#ff7a59', '#f2c14e', '#fdeee4', '#45b8a6', '#f2c14e'].forEach((c, i, all) => {
      for (const q of [box(0.19, 0.12, 0.34, hex(c), 0, 0.08, 0), box(0.16, 0.09, 0.16, earth, 0, 0.18, -0.03)])
        P.push({
          A: q.A,
          d: 2.2,
          k: 22,
          f: (u, v, k) => {
            const [p, n, col] = q.f(u, v, k),
              a = (i / all.length) * TAU;
            return [p, n, col, i / all.length, [C(a) * 1.99 + p[0], Y + p[1], S(a) * 1.99 + p[2]]];
          },
        });
    });
    return { r: 2.75, p: P };
  },
  // Backseat's window seat: a silver porthole on the dusk, clouds going by (MOVE's 23), and a little yellow plane that
  // flies a loop out in front of it, leaving a trail (MOVE's 10).
  backseat() {
    const W = 1.45,
      H = 1.95,
      R = 1.25,
      // half the window's width at a height: straight sides, round corners
      half = y => {
        const d = Math.max(0, Math.abs(y) - (H - R));
        return W - R + Math.sqrt(Math.max(0, R * R - d * d));
      },
      // once round the window's edge, q from 0 to 1, grown by g
      edge = (q, g) => {
        const sx = W - R,
          sy = H - R,
          r = R + g,
          arc = (PI / 2) * r;
        let l = q * (4 * sx + 4 * sy + 4 * arc);
        for (let side = 0; side < 4; side++) {
          const len = 2 * (side % 2 ? sx : sy),
            turn = (side * PI) / 2,
            [hx, hy] = side % 2 ? [sy, sx] : [sx, sy],
            c = C(turn),
            s = S(turn),
            out = (x, y, nx, ny) => [x * c - y * s, x * s + y * c, nx * c - ny * s, nx * s + ny * c];
          if (l < len) return out(hx + r, l - len / 2, 1, 0);
          l -= len;
          if (l < arc) return out(hx + C(l / r) * r, hy + S(l / r) * r, C(l / r), S(l / r));
          l -= arc;
        }
        return [W + g, 0, 1, 0];
      },
      around = 4 * (W - R) + 4 * (H - R) + TAU * R,
      frame = (g, r, z, col, o = {}) => ({
        A: around * TAU * r,
        ...o,
        f: (u, v) => {
          const [x, y, nx, ny] = edge(u, g),
            b = v * TAU,
            n = [nx * C(b), ny * C(b), S(b)];
          return [[x + n[0] * r, y + n[1] * r, z + n[2] * r], n, pc(col, u)];
        },
      }),
      sky = y => {
        const k = (y + H) / (2 * H),
          stops = [hex('#e59a72'), hex('#c9785a'), hex('#1d5563'), hex('#0b2230')],
          at = [0, 0.26, 0.55, 1];
        let i = 0;
        while (i < 2 && k > at[i + 1]) i++;
        return mx(stops[i], stops[i + 1], Math.max(0, Math.min(1, (k - at[i]) / (at[i + 1] - at[i]))));
      };
    const P = [
      {
        A: 4 * W * H * 0.93,
        f: (u, v) => {
          const y = (v - 0.5) * 2 * H,
            x = (u - 0.5) * 2 * half(y);
          return [[x, y, -0.25], [0, 0, 1], sky(y)];
        },
      },
      frame(0.3, 0.2, -0.3, hex('#55575e')),
      frame(0.03, 0.14, -0.02, hex('#d5dadb'), { d: 1.4 }),
      ball([0.62, 0.95, -0.2], 0.27, d => hex(Math.hypot(d[0] + 0.3, d[1] - 0.2) < 0.3 || Math.hypot(d[0] - 0.35, d[1] + 0.35) < 0.26 ? '#ecd3a4' : '#ffeecb'), { s: [1, 1, 0.35], d: 2 }),
      ...[[-0.95, 0.85], [-0.45, 1.35], [-0.25, 0.7], [0.2, 1.55], [-0.85, 0.3], [1.0, 0.35], [0.15, 0.4], [-0.1, 1.15]]
        .map(([x, y], i) => ball([x, y, -0.2], i % 3 ? 0.028 : 0.042, hex('#fff1d6'), { d: 5 })),
    ];
    // three rows of clouds, farthest first: a puff is measured from its own middle, its fourth number is row + start
    [['#c98a76', -0.55, -0.16, 3], ['#9a6c66', -0.98, -0.02, 3], ['#45535c', -1.42, 0.12, 2]].forEach(([col, y, z, many], row) => {
      for (let i = 0; i < many; i++) {
        const a = row + fr(i / many + row * 0.19);
        for (const [dx, dy, r] of [[0, 0.02, 0.24], [-0.27, -0.06, 0.17], [0.27, -0.07, 0.18]])
          P.push({ ...ball([dx, y + dy, z], r, d => ml(hex(col), 0.9 + 0.2 * Math.max(0, d[1])), { s: [1, 0.72, 0.3] }), A: 4 * PI * r * r * 0.45, k: 23, a });
      }
    });
    // the plane, nose towards +x
    const gold = hex('#f3cf63'),
      coral = hex('#ff8d6b'),
      steel = hex('#c4ccd0');
    for (const q of [
      ball([0, 0, 0], 0.15, d => (d[1] > 0.1 && d[1] < 0.5 && Math.abs(d[2]) > 0.6 && fr(d[0] * 3.2) < 0.5 ? hex('#14333d') : gold), { s: [3.1, 1, 1] }),
      box(0.26, 0.04, 1.05, gold, 0.02, -0.04, 0),
      box(0.16, 0.035, 0.42, gold, -0.4, 0.04, 0),
      box(0.17, 0.3, 0.045, coral, -0.4, 0.2, 0),
      ball([0.05, -0.12, 0.28], 0.065, steel, { s: [1.8, 1, 1] }),
      ball([0.05, -0.12, -0.28], 0.065, steel, { s: [1.8, 1, 1] }),
    ])
      P.push({ ...q, d: 2.2, k: 10, a: 0 });
    for (let i = 0; i < 12; i++) P.push({ ...ball([-0.45, 0, 0], 0.055 - i * 0.0032, hex('#fff0c8')), d: 1.6, k: 10, a: 0.05 + i * 0.075 });
    return { r: 2.75, p: P };
  },
  // YardShift's sunset canyon globe: layered desert strata in amber, terracotta and rust, with an amber dispatch ring
  // and two orbiting beacon markers.
  yardshift() {
    const amber = hex('#ffb438'),
      sand = hex('#f28b38'),
      clay = hex('#c95328'),
      mesa = hex('#7d2b22'),
      dusk = hex('#341925');
    const P = [
      ball([0, 0, 0], 1.78, d => {
        const w = fbm(d[0] * 2.2, d[1] * 3.1, d[2] * 2.2) - 0.5;
        const y = d[1] + w * 0.24;
        const band =
          y > 0.42
            ? mx(sand, amber, Math.min(1, (y - 0.42) * 2.2))
            : y > 0.08
              ? mx(clay, sand, (y - 0.08) / 0.34)
              : y > -0.28
                ? mx(mesa, clay, (y + 0.28) / 0.36)
                : mx(dusk, mesa, Math.max(0, (y + 0.85) / 0.57));
        const rim = Math.sin(y * 28 + w * 6) > 0.82 ? 1.1 : 1;
        return ml(band, rim);
      }, { d: 1.55 }),
      torus(2.38, 0.075, a => mx(amber, clay, 0.5 + 0.5 * S(a * 2)), { k: 24, a: 0.32, d: 1.4 }),
      torus(2.08, 0.032, hex('#ffd98a'), { k: 24, a: -0.22, d: 0.85 }),
      { ...box(0.32, 0.14, 0.32, amber, 0, 0, 0, { k: 20, a: 2.38, d: 1.5 }) },
      { ...ball([0, 0, 0], 0.16, hex('#fff0c8'), { k: 20, a: -2.08, d: 1.3 }) },
    ];
    return { r: 2.75, p: P };
  },
  plain() {
    const g = (w, h) => box(w, h, 0.62, p => ml([176, 184, 198], Math.abs(p[2]) > 0.3 ? 1.12 : 0.86), 0, 0, 0);
    return { r: 2.5, p: [g(2.7, 0.78), { ...g(0.78, 2.7) }, torus(2.2, 0.05, [190, 197, 210], { k: 24, a: 0.3, d: 1.5 })] };
  },
};
const cache = {};
// How far each planet reaches from its middle, so that all of them can be drawn at the same size.

export const RADIUS = { orbit: 4.35, vortexmc: 3, ledger: 2.75, cueform: 2.7, grabbit: 2.65, vidsize: 2.75, lastgig: 2.85, boxcar: 2.62, sleeve: 2.75, underpass: 2.75, sweep: 2.75, backseat: 2.75, yardshift: 2.75, plain: 2.5 };

// cols by rows pieces for one planet, in reading order, so that shapes flow into each other.
export function gen(kind, cols, rows, slot) {
  const m = cache[kind] || (cache[kind] = (make[kind] || make.plain)()),
    n = cols * rows,
    W = m.p.map(p => p.A * (p.d || 1)),
    T = W.reduce((a, b) => a + b, 0);
  let done = 0,
    acc = 0;
  const L = [];
  m.p.forEach((p, i) => {
    acc += W[i];
    const e = i === m.p.length - 1 ? n : Math.round((acc / T) * n),
      c = e - done;
    done = e;
    const z = Math.min(p.mx || 9, Math.sqrt(p.A / Math.max(c, 1) / PI) * 1.62) / m.r;
    for (let k = 0; k < c; k++) {
      const q = p.f(fr(0.5 + k * 0.7548776662), fr(0.5 + k * 0.5698402909), k),
        o = q[4] || q[0];
      L.push([q[0], q[1], q[2], q[3] ?? p.a ?? p.q ?? 0, p.k || 0, z, o[0] + (p.k === 13 || p.k === 16 ? ((k % 7) - 3) * 0.5 : 0), o[1]]);
    }
  });
  L.sort((a, b) => b[7] - a[7]);
  const P = new Float32Array(n * 4),
    M = new Float32Array(n * 4),
    K = new Uint8Array(n * 4);
  for (let r = 0; r < rows; r++) {
    const R = L.slice(r * cols, (r + 1) * cols).sort((a, b) => a[6] - b[6]);
    R.forEach((q, j) => {
      const i = (r * cols + j) * 4;
      P[i] = q[0][0];
      P[i + 1] = q[0][1];
      P[i + 2] = q[0][2];
      P[i + 3] = slot * 32 + q[4];
      M[i] = q[1][0];
      M[i + 1] = q[1][1];
      M[i + 2] = q[1][2];
      M[i + 3] = q[3];
      K[i] = q[2][0];
      K[i + 1] = q[2][1];
      K[i + 2] = q[2][2];
      K[i + 3] = Math.min(255, (q[5] / 0.08) * 255);
    });
  }
  return { P, M, K };
}
const g3 = v => 'vec3(' + v.map(x => x.toFixed(5)).join() + ')',
  gm = M => 'mat3(' + [0, 3, 6, 1, 4, 7, 2, 5, 8].map(i => M[i].toFixed(5)).join() + ')';
// How every kind of surface moves, for the graphics card. st = clock, energy (0 resting, 1 hovered), size.
export const MOVE = `uniform vec4 zP[17],zC[17],st[17];uniform mat3 B[17],G[17];
const mat3 TL[4]=mat3[4](${TILT.map(gm).join()});const mat3 RV[5]=mat3[5](${RV.map(gm).join()});const vec3 FD[20]=vec3[20](${FD.map(g3).join()});
vec3 ry(vec3 p,float a){float c=cos(a),s=sin(a);return vec3(p.x*c+p.z*s,p.y,p.z*c-p.x*s);}
vec3 riv(float a,float i){return normalize(vec3(cos(a),sin(a*3.+i*2.)*.2,sin(a)));}
vec3 feed(float k,int i,float t,float e){vec3 a=FD[i*4],b=FD[i*4+1],c=FD[i*4+2],d=FD[i*4+3];float m=1.-k,j=float(i);vec3 p=a*m*m*m+(b*18.-a*5.-c*9.+d*2.)*.5*m*m*k+(c*18.-d*5.-b*9.+a*2.)*.5*m*k*k+d*k*k*k;return p+vec3(sin(k*7.-t*2.4+j*2.),cos(k*6.-t*2.+j),sin(k*5.-t*1.7+j*3.))*.2*m*(1.+e*.9);}
vec3 obj(vec4 q,vec4 m,out vec3 n,out int g){int w=int(q.w+.5);g=w/32;int k=w-g*32;vec4 s=st[g];float t=s.x,e=s.y,a=m.w;vec3 p=q.xyz;n=m.xyz;bool b=true;
 if(k==0){}
 else if(k==2){p=ry(p,-t*a)*(1.+e*.05*abs(sin(t*7.)));n=ry(n,-t*a);}
 else if(k==3){vec3 d=normalize(p);float I=floor(a),h=fract(sin(I*12.99)*43758.5),v=.55+.45*sin(t*(1.1+h*1.5)+h*40.),w=.5+.5*sin(d.y*4.-t*1.9+d.x*2.);p+=d*(a-I)/.98*(.3+pow(v*.5+w*.5,1.6)*(.85+e*.3));}
 else if(k==4){float f=atan(p.z,p.x);p.y+=sin(f*8.-t*1.5)*.17*(1.+e*1.6);p=TL[3]*ry(p,t*.3);n=TL[3]*ry(n,t*.3);b=false;}
 else if(k==5){float i=p.z,A=6.28319*(p.x+t*.045);vec3 d=riv(A,i),l=normalize(cross(riv(A+.03,i)-d,d));int j=int(i+.5);n=RV[j]*normalize(d+l*p.y*.25);p=RV[j]*(d*(1.5+i*.014)+l*p.y*(.15+sin(A*3.+i)*.045));}
 else if(k==6){int j=int(p.z+.5);vec3 c=feed(p.x,j,t,e),d=feed(min(p.x+.03,1.03),j,t,e)-c,u=vec3(0.,.9,.44),l=normalize(cross(d,u));n=normalize(cross(l,d)+l*p.y*.5);p=c+l*p.y*(.19-p.x*.09);}
 else if(k==7){p+=feed(0.,int(a+.5),t,e);}
 else if(k==8||k==9){float lv=mix(.5+.4*sin(t*.55),-.75,smoothstep(0.,1.,e)),rr=sqrt(3.61-lv*lv);vec2 h=k==9?p.xz*rr:vec2(cos(p.x+t*.1),sin(p.x+t*.1))*rr;float wv=sin(h.x*3.1+t*1.7)*.07+sin(h.y*4.+t*1.2)*.05;if(k==9){p=vec3(h.x,lv+wv,h.y);n=normalize(vec3(-cos(h.x*3.1+t*1.7)*.2,1.,-cos(h.y*4.+t*1.2)*.2));}else{float y=mix(-1.9,lv,p.y)+wv*p.y*p.y,r=sqrt(max(0.,3.61-y*y));p=vec3(cos(p.x+t*.1)*r,y,sin(p.x+t*.1)*r);n=p/1.9;}}
 else if(k==11){float A=.045+e*.05;p*=1.+sin(p.y*2.6+t*2.1)*A+sin(p.x*3.-t*1.6)*A*.6;float j=e*.09*sin(t*3.2);p*=vec3(1.+j,1.-j,1.+j);}
 else if(k==12){float j=sin(t*2.4+a)*.06*(1.+e);p.y=p.y*(1.+j)-.1+sin(t*1.1)*.07;p.z+=e*.12*sin(t*3.2+a);b=false;}
 else if(k==13){float A=t*.42+a*1.5708;p.y*=1.+sin(t*2.6+a*2.)*.1;p+=vec3(cos(A)*2.5,sin(A)*.8+sin(t*2.+a)*.1,sin(A)*2.4);b=false;}
 else if(k==14){vec3 c=floor((p-n*.105)/.21+.5);float h=fract(sin(dot(c,vec3(12.99,78.23,37.72)))*43758.5);p+=normalize(c+.01)*e*.42*max(0.,sin(t*1.3+h*6.283));}
 else if(k==15){p.y+=e*.3*abs(sin(t*2.6))+.02*sin(t*2.);}
 else if(k==16){float r=.35+1.55*(.5+.5*cos(t*.55+a*1.7)),A=a*2.4+t*.8;p=ry(p,t+a)+vec3(-.62+cos(A)*r,1.75+r*.38,-.1+sin(A)*r*.8);n=ry(n,t+a);}
 else if(k==17){float A=p.y+t*(a>.5?.5:.05);p=vec3(p.x,.06+cos(A)*.459,.52+sin(A)*.248);n=normalize(vec3(0.,cos(A),sin(A)*1.6));}
 else if(k==18){float c=t*.3,d=mod(a-floor(c)-smoothstep(.3,1.,fract(c)),5.),h=d,o=0.;if(d>4.){h=4.*(5.-d);o=sin((d-4.)*3.14159);}
 float z=(a<.5?-.055:a<1.5?.05:a<2.5?-.03:a<3.5?.065:-.045)-o*.35;mat2 R=mat2(cos(z),sin(z),-sin(z),cos(z));p.xy=R*p.xy;p+=vec3(o*2.1,-1.+h*.52+o*.3,.5-h*.24);
 float f=-(h-2.)*.17*e;mat2 F=mat2(cos(f),sin(f),-sin(f),cos(f));p.xy=F*(p.xy-vec2(0.,-2.6))+vec2(0.,-2.6);}
 else if(k==19){float s=fract(a+t*.04),h=smoothstep(0.,.2,s),r=2.15-.65*h,A=s*13.82301;float c=cos(-A),d=sin(-A);p*=smoothstep(0.,.04,s)*smoothstep(1.,.96,s);p=vec3(p.x*c+p.z*d,p.y,p.z*c-p.x*d);n=ry(n,-A);p+=vec3(cos(A)*r,1.2-2.8*max(0.,s-.08)/.92+e*.12*abs(sin(t*5.+a*20.)),sin(A)*r);}
 else if(k==20){float A=t*.45;p+=vec3(cos(A)*a,.75+sin(A*2.)*.3,sin(A)*a);b=false;}
 else if(k==21){float A=sin(t*1.8)*(.4+e*.16),c=cos(A),d=sin(A);mat2 R=mat2(c,d,-d,c);p.xy=R*p.xy+vec2(0.,1.95);p.z-=.35;n.xy=R*n.xy;}
 else if(k==22){float A=6.28319*(a+t*(.022+e*.04));p=ry(p,-A);n=ry(n,-A);p+=vec3(cos(A)*1.99,-.7,sin(A)*1.99);}
 else if(k==10){float A=t*.6-a,vx=-sin(A)*1.75,vy=cos(2.*A)*.7,vz=cos(A)*.5,w=-atan(vz,vx),h=atan(vy,length(vec2(vx,vz))),c=cos(h),d=sin(h),l=.35+e*sin(t*3.-a*4.)*.7;
 p.yz=mat2(cos(l),sin(l),-sin(l),cos(l))*p.yz;n.yz=mat2(cos(l),sin(l),-sin(l),cos(l))*n.yz;p.xy=mat2(c,d,-d,c)*p.xy;n.xy=mat2(c,d,-d,c)*n.xy;p=ry(p,w)+vec3(cos(A)*1.75,.15+sin(2.*A)*.35,.8+sin(A)*.5);n=ry(n,w);}
 else if(k==23){float s=fract(fract(a)+t*(.035+floor(a)*.028));float f=smoothstep(0.,.16,s)*smoothstep(1.,.84,s);float y=-.55-.43*floor(a);p=vec3(p.x*f+(.5-s)*(2.3-floor(a)*.3),y+(p.y-y)*f,p.z);}
 else if(k>=24){p=TL[k-24]*ry(p,t*a);n=TL[k-24]*ry(n,t*a);b=false;}
 if(b){p=B[g]*p;n=B[g]*n;}n=G[g]*n;return G[g]*p*s.z;}`;

export const TURN = {
  orbit: t => [0, t * 0.13, 0],
  vortexmc: t => [0, t * 0.17, 0],
  ledger: t => [0, 0, Math.sin(t * 0.5) * 0.06],
  cueform: t => [0, t * 0.2, 0],
  grabbit: t => [Math.sin(t * 0.3) * 0.14, t * 0.15, 0],
  vidsize: t => [0.24 + Math.sin(t * 0.31) * 0.05, 0, Math.sin(t * 0.4) * 0.09],
  lastgig: t => [0.2, Math.sin(t * 0.4) * 0.5, 0],
  boxcar: t => [0.55, Math.sin(t * 0.23) * 0.5, -0.24],
  sleeve: t => [-0.08, Math.sin(t * 0.3) * 0.22 - 0.06, 0],
  underpass: t => [0.5, Math.sin(t * 0.25) * 0.55 - 0.15, 0],
  sweep: t => [0.5, Math.sin(t * 0.27) * 0.5 - 0.3, 0],
  backseat: t => [0.04, Math.sin(t * 0.27) * 0.17, -0.03],
  yardshift: t => [0.22, t * 0.18, -0.12],
  plain: t => [0, Math.sin(t * 0.6) * 0.6, 0],
};
// All planets at once, sharing the pieces: `counts` says how many planets each row holds.
export function genAll(kinds, counts, cols, rows) {
  const N = cols * rows,
    P = new Float32Array(N * 4),
    M = new Float32Array(N * 4),
    K = new Uint8Array(N * 4),
    n = kinds.length;
  let y = 0,
    k = 0;
  counts.forEach((c, r) => {
    const y1 = r === counts.length - 1 ? rows : Math.round(y + (rows * c) / n);
    for (let i = 0; i < c; i++, k++) {
      const x0 = Math.round((i * cols) / c),
        w = Math.round(((i + 1) * cols) / c) - x0,
        g = gen(kinds[k], w, y1 - y, k);
      for (let v = 0; v < y1 - y; v++) {
        const f = v * w * 4,
          t = ((y + v) * cols + x0) * 4;
        P.set(g.P.subarray(f, f + w * 4), t);
        M.set(g.M.subarray(f, f + w * 4), t);
        K.set(g.K.subarray(f, f + w * 4), t);
      }
    }
    y = y1;
  });
  return { P, M, K };
}
