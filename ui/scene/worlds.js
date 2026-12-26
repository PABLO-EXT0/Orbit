/* The worlds, built from little pieces as on vortexmc.space (the shapes and how they move are in planets.js).
   Each world has:
     g      the group to place, r its radius
     spin(t, dt, e)  one frame; e is 0 at rest and 1 at the height of its trick
     poke() its pieces fly apart and gather again (an update landing)
     morph(k, time, dt)  k from 0 (the planet) to 1 (what the app does, see shapes.js); next() picks the next one
     look   { sat, bri, flash } uniforms: a world that is not installed is asleep, so paler and darker
   No 2D canvas is used for them (see tests/canvas.test.mjs); the pieces are plain vertex data. */
import { MOVE, RADIUS, TURN, eul, gen } from './planets.js';
import { MORPH, SHAPES, sample } from './shapes.js';

const LOOK = `float grey=dot(gl_FragColor.rgb,vec3(.3,.59,.11));gl_FragColor.rgb=mix(vec3(grey),gl_FragColor.rgb,uSat)*uBri+vec3(1.,.86,.55)*uFlash*gl_FragColor.a;`;
// Two vertex shaders: a planet at rest, and one while it turns into what its app does. A phone's GPU drew
// planets with rectangles missing once all the turning code ran in every planet (0.1.8), so at rest the
// shader is the one from before it, and the longer one is used only by the planet that is playing.
const shader = turning => `attribute vec4 aP,aM,aK${turning ? ',aQ,aN,aC' : ''};uniform float uSize,uBurst${turning ? ',uMorph,uTime' : ''};varying vec2 q;varying vec3 col;varying float sh,hi;
${MOVE}${turning ? '\n' + MORPH : ''}
void main(){vec3 n;int g;vec3 p=obj(aP,aM,n,g);float r=fract(sin(float(gl_InstanceID)*12.9898+1.)*43758.5453);
p+=normalize(vec3(fract(r*91.),fract(r*37.),fract(r*53.))-.5+1e-3)*uBurst*(.3+r*1.4)*uSize;
vec3 paint=aK.rgb;float big=aK.a;${turning ? '\nbecome(p,n,paint,big,aQ,aN,aC,G[g],uSize,uMorph,uTime,r);' : ''}
vec4 mv=modelViewMatrix*vec4(p,1.);mv.xy+=position.xy*big*.08*uSize*(.85+r*.35)*length(modelMatrix[0].xyz);
vec3 v=normalize(mat3(viewMatrix)*mat3(modelMatrix)*n);sh=.6+.56*clamp(dot(v,normalize(vec3(-.5,.8,.75))),0.,1.);hi=pow(clamp(dot(v,normalize(vec3(-.3,.55,1.))),0.,1.),22.)*.3;
q=position.xy;col=paint;gl_Position=projectionMatrix*mv;}`;
const REST = shader(false), TURNING = shader(true);
const FRAGMENT = `uniform float uSat,uBri,uFlash;varying vec2 q;varying vec3 col;varying float sh,hi;
void main(){if(dot(q,q)>1.)discard;gl_FragColor=vec4(col*sh+hi,1.);${LOOK}}`;

export function createWorlds(T, count = 9000) {
  let look;
  const wear = m => { const u = look; m.onBeforeCompile = s => { s.uniforms.uSat = u.sat; s.uniforms.uBri = u.bri; s.uniforms.uFlash = u.flash; s.fragmentShader = 'uniform float uSat,uBri,uFlash;\n' + s.fragmentShader.replace('#include <dithering_fragment>', LOOK + '\n#include <dithering_fragment>'); }; return m; };
  const gc = document.createElement('canvas'); gc.width = gc.height = 128; const g2 = gc.getContext('2d', { willReadFrequently: true }), gr = g2.createRadialGradient(64, 64, 8, 64, 64, 64);
  gr.addColorStop(0, 'rgba(255,255,255,.75)'); gr.addColorStop(.45, 'rgba(255,255,255,.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g2.fillStyle = gr; g2.fillRect(0, 0, 128, 128);
  const gtex = new T.CanvasTexture(gc);
  const glow = (c, s, o) => { const m = new T.Sprite(wear(new T.SpriteMaterial({ map: gtex, color: c, transparent: true, opacity: o, depthWrite: false, blending: T.AdditiveBlending, fog: false }))); m.scale.setScalar(s); m.position.z = -1.5; m.renderOrder = -5; return m; };

  // data is { P, M, K } from gen(); size is the radius the pieces' sizes are measured in
  function pieces(data, size, u) {
    const geo = new T.InstancedBufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0], 3)); geo.setIndex([0, 1, 2, 2, 1, 3]);
    geo.setAttribute('aP', new T.InstancedBufferAttribute(data.P, 4)); geo.setAttribute('aM', new T.InstancedBufferAttribute(data.M, 4)); geo.setAttribute('aK', new T.InstancedBufferAttribute(data.K, 4, true));
    geo.instanceCount = data.P.length / 4;
    for (const [name, A, bytes] of [['aQ', Float32Array], ['aN', Float32Array], ['aC', Uint8Array, true]])
      geo.setAttribute(name, new T.InstancedBufferAttribute(new A(data.P.length), 4, bytes));
    const all = make => Array.from({ length: 17 }, make);
    const uniforms = { st: { value: all(() => new T.Vector4(0, 0, 1, 0)) }, B: { value: all(() => new T.Matrix3()) }, G: { value: all(() => new T.Matrix3()) },
      uSize: { value: size }, uBurst: { value: 0 }, uMorph: { value: 0 }, uTime: { value: 0 }, uSat: u.sat, uBri: u.bri, uFlash: u.flash };
    const material = vertexShader => new T.ShaderMaterial({ uniforms, vertexShader, fragmentShader: FRAGMENT });
    const rest = material(REST), turning = material(TURNING);
    const mesh = new T.Mesh(geo, rest);
    mesh.frustumCulled = false;
    return { mesh, uniforms, rest, turning };
  }

  // A plain round body of pieces, radius 1: your device and the depot
  function ball(color, n = 2600) {
    const P = new Float32Array(n * 4), M = new Float32Array(n * 4), K = new Uint8Array(n * 4), c = [1, 3, 5].map(k => parseInt(color.slice(k, k + 2), 16));
    for (let i = 0; i < n; i++) {
      const y = 1 - (i + .5) / n * 2, r = Math.sqrt(1 - y * y), a = i * 2.399963, d = [Math.cos(a) * r, y, Math.sin(a) * r];
      P.set([...d, 0], i * 4); M.set([...d, 0], i * 4); K.set([...c, Math.min(255, 2 / Math.sqrt(n) * 1.62 / .08 * 255)], i * 4);
    }
    look = { sat: { value: 1 }, bri: { value: 1 }, flash: { value: 0 } };
    const made = pieces({ P, M, K }, 1, look);
    made.uniforms.G.value[0].identity(); made.uniforms.B.value[0].identity();
    return made.mesh;
  }

  function world(kind, tint) {
    const R = RADIUS[kind], g = new T.Group(), u = look;
    g.add(glow(tint, R * 3.4, .2));
    const { mesh, uniforms, rest, turning } = pieces(gen(kind, 100, Math.round(count / 100), 0), R, u);
    g.add(mesh);
    const models = SHAPES[kind] ?? [], made = [];
    let shown = -1;
    let clock = R * 7.3, burst = 1, push = 0;
    return {
      g, r: R * .95,
      // the pieces are pushed apart over a few frames: set all at once, they would jump
      poke() { push = .75; },
      shapes: models.length,
      next() {
        if (!models.length) return;
        shown = (shown + 1) % models.length;
        const data = made[shown] ??= sample(models[shown], mesh.geometry.instanceCount, R);
        for (const [name, from] of [['aQ', data.Q], ['aN', data.N], ['aC', data.C]]) {
          const to = mesh.geometry.getAttribute(name);
          to.array.set(from); to.needsUpdate = true;
        }
      },
      morph(k, time) {
        const to = models.length ? k : 0;
        uniforms.uMorph.value = to; uniforms.uTime.value = time;
        mesh.material = to > 0 ? turning : rest;
      },
      spin(t, dt, e) {
        clock += dt * (1.15 + e * 1.5); if (burst < push) { burst = Math.min(push, burst + dt * 6); if (burst >= push) push = 0; }
        else { push = 0; burst = Math.max(0, burst - dt * 1.7); }
        uniforms.st.value[0].set(clock % 4000, e, 1, 0);
        uniforms.B.value[0].set(...eul(...TURN[kind](clock)));
        uniforms.G.value[0].set(...eul(Math.sin(t * .5) * .09, Math.sin(t * .37) * .16, 0));
        uniforms.uBurst.value = burst * burst * .6;
      }
    };
  }

  // The website's second, darker color of each app
  const TINTS = { orbit: '#ffd47d', vortexmc: '#f0a878', ledger: '#ffb592', cueform: '#9fb0f5', grabbit: '#bd9bee', vidsize: '#86cdbf', lastgig: '#dd9f98', boxcar: '#8ccbe8', sleeve: '#f5a3bb', underpass: '#8fd9b0', sweep: '#ffab93', backseat: '#f3cf63', yardshift: '#ffb438' };
  const worlds = {};
  for (const [id, tint] of Object.entries(TINTS)) { look = { sat: { value: 1 }, bri: { value: 1 }, flash: { value: 0 } }; const w = world(id, tint); w.look = look; worlds[id] = w; }
  return { worlds, glow, ball, plain: (c, o) => new T.MeshStandardMaterial({ color: c, roughness: .5, ...o }) };
}
