/* What each planet turns into while the pointer is on it: its pieces fly over to a small model of what the app
   does, and back when the pointer leaves. A model is a list of simple parts about one unit from the middle.
   A part's `mo` is how it moves once it has arrived; `anim` in worlds.js knows the numbers.
   Plain numbers only, no 2D canvas (see tests/canvas.test.mjs). */

const TAU = Math.PI * 2, PI = Math.PI;
const hex = c => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
// a number from 0 to 1 that is the same every time for the same input
const noise = k => { const s = Math.sin(k * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

// A part is { A: its area, f(u, v, i) => [point, normal] }, then turned (rz) and moved into place
const part = (A, f, color, at = [0, 0, 0], { mo = 0, rz = 0, d = 1 } = {}) => ({ A, d, f, color, at, mo, rz });

function box(w, h, d, color, at, o) {
  const faces = [w * h, w * h, d * h, d * h, w * d, w * d], A = faces.reduce((a, b) => a + b);
  return part(A, (u, v) => {
    let q = u * A, i = 0;
    while (i < 5 && q > faces[i]) q -= faces[i++];
    const a = q / faces[i] - .5, b = v - .5, s = i % 2 ? -1 : 1;
    return i < 2 ? [[a * w, b * h, s * d / 2], [0, 0, s]]
      : i < 4 ? [[s * w / 2, b * h, a * d], [s, 0, 0]]
        : [[a * w, s * h / 2, b * d], [0, s, 0]];
  }, color, at, o);
}
const ball = (r, color, at, o) => part(4 * PI * r * r, (u, v) => {
  const y = v * 2 - 1, k = Math.sqrt(1 - y * y), a = u * TAU, n = [Math.cos(a) * k, y, Math.sin(a) * k];
  return [n.map(x => x * r), n];
}, color, at, o);
// axis: 0 along x, 1 along y, 2 along z. Its two round ends are closed.
function cyl(r, h, axis, color, at, o) {
  const side = TAU * r * h, cap = PI * r * r, A = side + 2 * cap;
  const turn = ([x, y, z]) => axis === 0 ? [y, x, z] : axis === 1 ? [x, y, z] : [x, z, y];
  return part(A, (u, v) => {
    const q = v * A, a = u * TAU, c = Math.cos(a), s = Math.sin(a);
    if (q < side) return [turn([c * r, (q / side - .5) * h, s * r]), turn([c, 0, s])];
    const top = q - side < cap ? 1 : -1, k = Math.sqrt(((q - side) % cap) / cap) * r;
    return [turn([c * k, top * h / 2, s * k]), turn([0, top, 0])];
  }, color, at, o);
}
// part of a ring in the x,y plane, `from` and `to` in turns (0 is right, .25 is up)
const arc = (R, r, from, to, color, at, o) => part(TAU * r * TAU * R * (to - from), (u, v) => {
  const a = (from + (to - from) * u) * TAU, b = v * TAU, n = [Math.cos(a) * Math.cos(b), Math.sin(a) * Math.cos(b), Math.sin(b)];
  return [[Math.cos(a) * R + n[0] * r, Math.sin(a) * R + n[1] * r, n[2] * r], n];
}, color, at, o);

/* ---------- the models */
// VortexMC: a block person waving, a grass block, a little house
function player() {
  const skin = '#d99a6c', hair = '#3a2030', shirt = '#2fb5b8', legs = '#3b4aa8';
  const face = p => p[2] > .2 && p[1] > -.06 && p[1] < .05 && Math.abs(Math.abs(p[0]) - .13) < .07 ? (Math.abs(p[0]) < .13 ? '#5a3bd0' : '#ffffff')
    : p[1] > .13 || (p[2] < 0 && p[1] > -.1) ? hair : p[2] > .2 && p[1] < -.13 && Math.abs(p[0]) < .1 ? '#8a4a3a' : skin;
  return [
    box(.54, .5, .5, face, [0, .66, 0]),
    box(.56, .66, .3, shirt, [0, .07, 0]),
    box(.24, .66, .28, p => p[1] < -.12 ? skin : shirt, [-.42, .07, 0]),
    box(.24, .66, .28, p => p[1] < -.12 ? skin : shirt, [.42, .07, 0], { mo: 6 }),
    box(.27, .66, .3, p => p[1] < -.22 ? '#57525c' : legs, [-.14, -.6, 0]),
    box(.27, .66, .3, p => p[1] < -.22 ? '#57525c' : legs, [.14, -.6, 0]),
  ];
}
function grassBlock() {
  // square patches, like the game's textures
  const tile = p => noise(Math.floor(p[0] * 6 + 9) * 13 + Math.floor(p[1] * 6 + 9) * 7 + Math.floor(p[2] * 6 + 9));
  const soil = p => p[1] > .42 - (tile([p[0], 0, p[2]]) > .5 ? .18 : 0) ? (tile(p) > .5 ? '#6fbf4a' : '#57a338') : tile(p) > .66 ? '#9a6a42' : tile(p) > .33 ? '#85563a' : '#6e4530';
  return [box(1.3, 1.3, 1.3, soil, [0, 0, 0])];
}
function house() {
  const wall = p => Math.abs(p[1]) > .34 ? '#8a5a34' : '#d9a066';
  return [
    box(1.2, .85, .9, wall, [0, -.35, 0]),
    box(.26, .46, .06, '#5a3a24', [-.22, -.54, .47]),
    box(.28, .26, .06, '#ffd86b', [.27, -.28, .47]),
    box(.92, .14, 1.04, '#b4492f', [-.34, .34, 0], { rz: .66 }),
    box(.92, .14, 1.04, '#c9553a', [.34, .34, 0], { rz: -.66 }),
    box(.17, .42, .17, '#8f4a37', [.38, .55, -.15]),
    ball(.09, '#e9e6e0', [.38, .86, -.15], { mo: 9, d: 2 }),
    ball(.07, '#e9e6e0', [.45, .86, -.15], { mo: 9, d: 2 }),
    box(1.6, .16, 1.3, '#5aa53a', [0, -.85, 0]),
  ];
}
// Ledger: an alarm clock that rings, a stack of coins
function alarm() {
  const red = '#ff5410', cream = '#fff3dc', dark = '#2a1a16';
  return [
    cyl(.7, .3, 2, red, [0, -.08, 0], { mo: 3 }),
    cyl(.57, .04, 2, cream, [0, -.08, .17], { mo: 3 }),
    box(.09, .46, .05, dark, [0, .13, .23], { mo: 1, d: 3 }),
    box(.11, .32, .05, dark, [0, .06, .27], { mo: 2, d: 3 }),
    ball(.25, '#ffb03a', [-.52, .62, 0], { mo: 3 }), ball(.25, '#ffb03a', [.52, .62, 0], { mo: 3 }),
    box(.08, .28, .08, dark, [0, .7, 0], { mo: 3, d: 2 }), ball(.09, dark, [0, .85, 0], { mo: 3, d: 2 }),
    box(.12, .34, .14, dark, [-.46, -.78, 0], { rz: -.6 }), box(.12, .34, .14, dark, [.46, -.78, 0], { rz: .6 }),
  ];
}
function coins() {
  const gold = p => Math.abs(p[1]) < .025 ? '#c98a18' : '#ffc93a';
  const stack = (x, z, n) => Array.from({ length: n }, (_, i) => cyl(.33, .13, 1, gold, [x + (noise(i + x * 9) - .5) * .06, -.72 + i * .17, z], { mo: 13 }));
  return [...stack(-.52, -.1, 4), ...stack(.12, .12, 8), ...stack(.68, -.2, 6)];
}
// Cueform: two notes that bounce, headphones
function notes() {
  const c = '#ffd59a', c2 = '#f0783a';
  return [
    ball(.27, c2, [-.48, -.55, 0], { mo: 4 }), ball(.27, c2, [.48, -.4, 0], { mo: 4 }),
    box(.13, 1.15, .13, c, [-.27, .03, 0], { mo: 4 }), box(.13, 1.15, .13, c, [.69, .18, 0], { mo: 4 }),
    box(1.11, .25, .15, c, [.21, .65, 0], { rz: .155, mo: 4 }),
  ];
}
function headphones() {
  return [
    arc(.72, .1, 0, .5, '#fff1cf', [0, -.05, 0], { mo: 4 }),
    cyl(.34, .3, 0, '#e8483d', [-.74, -.2, 0], { mo: 4 }), cyl(.34, .3, 0, '#e8483d', [.74, -.2, 0], { mo: 4 }),
    cyl(.24, .12, 0, '#1c2fa6', [-.54, -.2, 0], { mo: 4 }), cyl(.24, .12, 0, '#1c2fa6', [.54, -.2, 0], { mo: 4 }),
  ];
}
// Grabbit: an arrow that keeps dropping into its tray
function download() {
  const a = '#ffd05c', b = '#7f97ff';
  return [
    box(.36, .66, .3, a, [0, .42, 0], { mo: 5 }),
    box(.72, .24, .3, a, [-.21, -.02, 0], { rz: -.785, mo: 5 }),
    box(.72, .24, .3, a, [.21, -.02, 0], { rz: .785, mo: 5 }),
    box(1.6, .2, .5, b, [0, -.82, 0]),
    box(.2, .42, .5, b, [-.72, -.58, 0]), box(.2, .42, .5, b, [.72, -.58, 0]),
  ];
}
// VidSize: a clapperboard that claps
function clapper() {
  const stripes = p => Math.floor((p[0] - p[1] * .8 + 9) / .2) % 2 ? '#f6f3ea' : '#1d5a66';
  return [
    box(1.5, .86, .16, p => p[1] > .26 ? stripes(p) : Math.abs(p[1] + .1) < .025 || Math.abs(p[1] - .12) < .025 ? '#bfe6e0' : '#2a7f86', [0, -.34, 0]),
    box(1.5, .24, .18, stripes, [0, .24, 0], { mo: 8 }),
    ball(.1, '#ff4a2b', [-.74, .14, .08], { d: 2 }),
  ];
}
// Lastgig: the meter, its needle moving between little and much
function gauge() {
  const at = [0, -.28, 0];
  return [
    arc(.86, .13, .34, .5, '#e8503f', at), arc(.86, .13, .17, .33, '#ffc93a', at), arc(.86, .13, 0, .16, '#35c9a8', at),
    box(.11, .72, .08, '#fff3dc', [0, .06, .1], { mo: 7, d: 2 }),
    cyl(.17, .2, 2, '#fff3dc', [0, -.28, .08], { d: 2 }),
    box(1.0, .28, .2, '#8f4a37', [0, -.72, 0]),
  ];
}
// Boxcar: the toy train, puffing
function engine() {
  const red = '#e2475f', teal = '#35b8d4', dark = '#17303a';
  return [
    cyl(.34, .9, 0, teal, [.18, -.1, 0]),
    box(.56, .84, .7, red, [-.5, .05, 0]),
    box(.26, .24, .74, '#ffe9a8', [-.5, .2, 0]),
    box(.7, .12, .8, dark, [-.5, .53, 0]),
    box(1.6, .14, .66, dark, [-.02, -.46, 0]),
    cyl(.11, .34, 1, dark, [.46, .37, 0]),
    ball(.13, '#f4f1ea', [.46, .66, 0], { mo: 9, d: 2 }), ball(.1, '#f4f1ea', [.52, .66, 0], { mo: 9, d: 2 }),
    ball(.1, '#ffd86b', [.68, -.08, 0], { d: 3 }),
    ...[-.55, -.05, .45].flatMap(x => [-.34, .34].map(z => cyl(.22, .1, 2, '#ffc93a', [x, -.62, z]))),
  ];
}
// Sleeve: one photo held up, the sun breathing in it
function photo() {
  const view = p => p[1] < -.12 + Math.sin(p[0] * 4 + 1) * .13 ? '#3f7a4a' : p[1] < .08 + Math.sin(p[0] * 3 - 1) * .16 ? '#6b5a9e' : '#8fc6e8';
  return [
    box(1.6, 1.5, .08, '#fff5e0', [0, 0, -.02], { rz: -.08 }),
    box(1.36, 1.02, .04, view, [.012, .11, .06], { rz: -.08 }),
    cyl(.18, .04, 2, '#ffd86b', [.32, .34, .12], { mo: 11, d: 2 }),
    box(.7, .1, .03, '#ff9fb9', [-.05, -.57, .05], { rz: -.08, d: 2 }),
  ];
}
// Underpass: the tunnel from the app's icon, with a car driving through it
function tunnel() {
  const green = '#6edca0';
  return [
    arc(.66, .17, 0, .5, green, [0, -.02, 0]),
    box(.34, .74, .34, green, [-.66, -.39, 0]), box(.34, .74, .34, green, [.66, -.39, 0]),
    box(1.0, .08, 1.7, '#46534d', [0, -.8, 0]),
    box(.08, .02, 1.7, '#ece9cd', [0, -.75, 0], { d: 3 }),
    box(.42, .2, .5, '#e8b23c', [0, -.56, 0], { mo: 12 }),
    box(.34, .18, .28, '#e8b23c', [0, -.38, -.03], { mo: 12 }),
    ball(.06, '#fff3c9', [-.12, -.55, .27], { mo: 12, d: 3 }), ball(.06, '#fff3c9', [.12, -.55, .27], { mo: 12, d: 3 }),
  ];
}

// Sweep: the wrecking ball knocking the top off a tower, and the park that is left
function wrecker() {
  const stripes = c => p => Math.abs(p[1]) < .06 && Math.abs(((p[0] * 4 + 9) % 1) - .5) < .28 ? '#fff0c8' : c;
  const at = [-.55, 0, 0];
  return [
    box(.62, .34, .62, stripes('#ff7a59'), [at[0], -.66, 0]),
    box(.62, .34, .62, stripes('#ff7a59'), [at[0], -.3, 0]),
    box(.62, .34, .62, stripes('#ff7a59'), [at[0], .06, 0], { mo: 15 }),
    box(.3, .3, .3, '#ff9a7d', [-.62, .4, .06], { rz: .3, mo: 15 }),
    box(1.7, .12, .9, '#6a4457', [0, -.9, 0]),
    box(.05, 1.0, .05, '#cbaab3', [.35, .45, 0], { mo: 14, d: 4 }),
    ball(.33, '#9aa0ad', [.35, -.22, 0], { mo: 14 }),
    box(.9, .1, .12, '#e0b13a', [.6, 1.0, 0], { d: 2 }),
    box(.12, 1.85, .12, '#e0b13a', [.98, .07, 0]),
  ];
}
function park() {
  const tree = (x, z, s, c) => [
    cyl(.06 * s, .26 * s, 1, '#7a5142', [x, -.62 + .13 * s, z], { d: 2 }),
    ...[0, 1, 2].map(i => cyl((.36 - i * .09) * s, .22 * s, 1, c, [x, -.62 + (.36 + i * .2) * s, z], { mo: 13 })),
  ];
  return [box(1.7, .16, 1.2, '#2f6b46', [0, -.72, 0]), ...tree(-.45, -.1, 1.5, '#48935d'), ...tree(.35, .2, 1.1, '#57a86c'), ...tree(.55, -.35, .8, '#3f8a57')];
}

// Backseat: the laptop's screen on the phone in front of it, one pointer on both; and the phone as its microphone
function lapPhone() {
  const screen = p => p[1] > .26 ? '#3f3536' : p[0] < -.1 ? (Math.abs(p[1] * 9 % 1) < .45 ? '#8fd6c0' : '#14333d') : p[1] > -.04 ? '#c9785a' : '#1d5563';
  return [
    box(1.36, .86, .06, '#d5dadb', [-.16, .28, -.2]),
    box(1.24, .74, .04, screen, [-.16, .28, -.15], { d: 2 }),
    box(1.56, .08, .62, '#9aa0ad', [-.16, -.19, .08]),
    box(.52, .92, .08, '#55575e', [.55, -.36, .46], { rz: -.1 }),
    box(.43, .8, .03, p => p[1] > .06 ? '#1d5563' : p[1] > -.2 ? '#c9785a' : '#3b4750', [.55, -.36, .52], { rz: -.1, d: 2 }),
    ball(.075, '#f3cf63', [-.2, .28, -.05], { mo: 16, d: 5 }),
    ball(.085, '#fff3e2', [.55, -.34, .62], { mo: 16, d: 5 }),
  ];
}
function phoneMic() {
  const bars = [-.78, -.6, -.42, .42, .6, .78];
  return [
    box(.56, 1.34, .12, '#d5dadb', [0, 0, 0]),
    box(.47, 1.2, .03, '#14333d', [0, 0, .08], { d: 1.5 }),
    cyl(.11, .3, 1, '#f3cf63', [0, .14, .14], { d: 3 }),
    ball(.11, '#f3cf63', [0, .29, .14], { d: 3 }),
    ball(.11, '#f3cf63', [0, -.01, .14], { d: 3 }),
    arc(.2, .025, .5, 1, '#fff3e2', [0, .06, .14], { d: 4 }),
    box(.05, .17, .05, '#fff3e2', [0, -.22, .14], { d: 4 }),
    ball(.06, '#ff5a3c', [0, -.45, .12], { mo: 11, d: 3 }),
    ...bars.map((x, i) => box(.08, [.24, .46, .34, .34, .46, .24][i], .08, '#f3cf63', [x, 0, 0], { mo: 13, d: 2 })),
  ];
}

// YardShift: a dispatch truck driving on the road, and a glowing route chevron
function truck() {
  const amber = '#ffb438', cab = '#e86f2c', dark = '#241a18', steel = '#d8dce0';
  return [
    box(1.12, .68, .68, amber, [-.28, .08, 0]),
    box(.44, .52, .64, cab, [.54, -.02, 0]),
    box(.24, .22, .66, '#ffe6ad', [.6, .12, 0], { d: 2 }),
    box(1.56, .12, .62, dark, [.02, -.34, 0]),
    box(1.75, .06, .95, '#3b2e2c', [0, -.62, 0]),
    box(.18, .02, .95, amber, [-.55, -.58, 0], { d: 2 }),
    box(.18, .02, .95, amber, [.55, -.58, 0], { d: 2 }),
    ball(.09, '#ffd86b', [.54, .3, 0], { mo: 11, d: 3 }),
    ...[-.62, -.12, .56].flatMap(x => [-.32, .32].map(z => cyl(.19, .1, 2, '#1f1c1e', [x, -.45, z]))),
    ...[-.62, -.12, .56].flatMap(x => [-.36, .36].map(z => cyl(.09, .04, 2, steel, [x, -.45, z], { d: 2 }))),
  ];
}
function chevron() {
  const amber = '#ffb438', rust = '#c95328';
  return [
    box(.9, .24, .22, amber, [-.28, .28, 0], { rz: -.78, mo: 13 }),
    box(.9, .24, .22, amber, [.28, .28, 0], { rz: .78, mo: 13 }),
    box(.9, .2, .2, rust, [-.28, -.16, 0], { rz: -.78, mo: 13 }),
    box(.9, .2, .2, rust, [.28, -.16, 0], { rz: .78, mo: 13 }),
    box(.9, .16, .18, '#ffd98a', [-.28, -.54, 0], { rz: -.78, mo: 13 }),
    box(.9, .16, .18, '#ffd98a', [.28, -.54, 0], { rz: .78, mo: 13 }),
  ];
}

// How the parts of a model move once the pieces have arrived. The numbers are a part's `mo` in shapes.js.
export const MORPH = `vec2 turnAt(vec2 p,vec2 o,float a){float c=cos(a),s=sin(a);p-=o;return o+vec2(c*p.x-s*p.y,s*p.x+c*p.y);}
void anim(int k,inout vec3 p,inout vec3 n,float t){
 if(k==1){p.xy=turnAt(p.xy,vec2(0.,-.08),-t*2.4);}
 else if(k==2){p.xy=turnAt(p.xy,vec2(0.,-.08),-t*.4);}
 else if(k==3){p.xy=turnAt(p.xy,vec2(0.,-.1),sin(t*34.)*.09*step(.45,fract(t*.8)));}
 else if(k==4){p.y+=abs(sin(t*4.2))*.13;}
 else if(k==5){p.y+=.2-smoothstep(0.,.75,fract(t*.8))*.38;}
 else if(k==6){p.xy=turnAt(p.xy,vec2(.36,.32),2.35+sin(t*8.)*.35);n.xy=turnAt(n.xy,vec2(0.),2.35);}
 else if(k==7){p.xy=turnAt(p.xy,vec2(0.,-.28),sin(t*1.9)*1.05+sin(t*7.)*.05);}
 else if(k==8){p.xy=turnAt(p.xy,vec2(-.74,.14),pow(abs(sin(t*2.2)),3.)*.6);}
 else if(k==9){float h=fract(t*.55+p.x*3.);p=vec3(p.x+sin(h*6.)*.09-h*.14,p.y+h*.55,p.z);}
 else if(k==11){p.xy=vec2(.32,.34)+(p.xy-vec2(.32,.34))*(1.+sin(t*3.)*.2);}
 else if(k==12){p.z+=fract(t*.45+.5)*1.7-.85;}
 else if(k==13){p.y+=max(0.,sin(t*5.-p.x*4.))*.09;}
 else if(k==14){float a=sin(t*2.4)*.62;p.xy=turnAt(p.xy,vec2(.35,.95),a);n.xy=turnAt(n.xy,vec2(0.),a);}
 else if(k==15){float h=pow(max(0.,-sin(t*2.4)),8.);p.x-=h*.2;p.y+=h*.09;}
 else if(k==16){p.x+=sin(t*1.7)*.2;p.y+=sin(t*2.6)*.1;}
}
/* Moves one piece k of the way (0 to 1) from where the planet has it (p, n, paint, big) to its place in the
   model (q, qn, qc: the Q, N and C of sample()). r is the piece's own number from 0 to 1, size the planet's
   radius, face the planet's small wobble. Needs ry() from planets.js's MOVE. */
void become(inout vec3 p,inout vec3 n,inout vec3 paint,inout float big,vec4 q,vec4 qn,vec4 qc,mat3 face,float size,float k,float t,float r){
 if(k<=0.)return;
 // each piece sets off at its own moment and swirls over
 float m=clamp(k*1.45-fract(r*71.)*.45,0.,1.);m=m*m*(3.-2.*m);
 vec3 to=q.xyz,tn=qn.xyz;anim(int(q.w+.5),to,tn,t);
 float sway=.42+sin(t*.9)*.32;to=face*ry(to,sway)*size*.86;tn=face*ry(tn,sway);
 float a=sin(m*3.14159);p=ry(mix(p,to,m),a*1.2)*(1.+a*.22);n=normalize(mix(n,tn,m)+1e-4);paint=mix(paint,qc.rgb,m);big=mix(big,qc.a,m);
}`;

// Hovering again shows the app's next model
export const SHAPES = {
  vortexmc: [player, grassBlock, house],
  ledger: [alarm, coins],
  cueform: [notes, headphones],
  grabbit: [download],
  vidsize: [clapper],
  lastgig: [gauge],
  boxcar: [engine],
  sleeve: [photo],
  underpass: [tunnel],
  sweep: [wrecker, park],
  backseat: [lapPhone, phoneMic],
  yardshift: [truck, chevron],
};

/* n points over a model: where (x, y, z, how it moves), which way each faces, and its color and size.
   They come back top to bottom, as the planets' own pieces do, so that the flight keeps them in order. */
export function sample(build, n, R) {
  const parts = build(), total = parts.reduce((t, p) => t + p.A * p.d, 0), list = [];
  let acc = 0, done = 0;
  parts.forEach((p, j) => {
    acc += p.A * p.d;
    const end = j === parts.length - 1 ? n : Math.round(acc / total * n), count = end - done, c = Math.cos(p.rz), s = Math.sin(p.rz);
    const size = Math.min(255, Math.sqrt(p.A / Math.max(count, 1) / PI) * 2.1 / .08 * 255 / R * .9);
    const turned = ([x, y, z]) => [x * c - y * s, x * s + y * c, z];
    done = end;
    for (let k = 0; k < count; k++) {
      const [q, normal] = p.f((.5 + k * .7548776662) % 1, (.5 + k * .5698402909) % 1);
      const at = turned(q).map((x, i) => x + p.at[i]);
      list.push([at, turned(normal), hex(typeof p.color === 'function' ? p.color(q) : p.color), size, p.mo]);
    }
  });
  list.sort((a, b) => b[0][1] - a[0][1]);
  const Q = new Float32Array(n * 4), N = new Float32Array(n * 4), C = new Uint8Array(n * 4);
  const row = 100;
  for (let r = 0; r < n; r += row) {
    list.slice(r, r + row).sort((a, b) => a[0][0] - b[0][0]).forEach(([at, normal, color, size, mo], j) => {
      const i = (r + j) * 4;
      Q.set([...at, mo], i); N.set([...normal, 0], i); C.set([...color, size], i);
    });
  }
  return { Q, N, C };
}
