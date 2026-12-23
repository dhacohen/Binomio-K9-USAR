import * as THREE from 'three';
import { Bits } from './shelter';
import { occlude } from './occlusion';

/**
 * Small gear around a rescue base, built to size: traffic cones, sandbags, rope, oxygen, barricades and roofing sheets.
 * All of it carries its colours on the vertices and shares one worn, dusty material, so a whole base is a single draw.
 */

type P3 = [number, number, number];

/** Plastic, painted metal and cloth that has been out on a site: dust on what faces up and near the ground, scuffs, uneven sheen. */
export function wornMaterial(rough = 0.62, metal = 0.02, dust = 0x9b9184): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: metal });
  const u = { uDust: { value: new THREE.Color(dust) } };
  m.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPw; varying float vUpw;')
      .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\nvUpw = normalize(mat3(modelMatrix) * objectNormal).y;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPw = (modelMatrix * vec4(position, 1.0)).xyz;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vPw; varying float vUpw; uniform vec3 uDust;
float h3w(vec3 p) { p = fract(p * 0.3183099 + vec3(0.1, 0.2, 0.3)); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float n3w(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(h3w(i), h3w(i + vec3(1,0,0)), f.x), mix(h3w(i + vec3(0,1,0)), h3w(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(h3w(i + vec3(0,0,1)), h3w(i + vec3(1,0,1)), f.x), mix(h3w(i + vec3(0,1,1)), h3w(i + vec3(1,1,1)), f.x), f.y), f.z); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
float gA_ = n3w(vPw * 9.0), gB_ = n3w(vPw * 46.0), gC_ = n3w(vPw * vec3(150.0, 38.0, 150.0));
float gD_ = clamp(max(0.0, vUpw) * 0.42 + 0.14, 0.0, 1.0) * smoothstep(0.25, 0.95, gA_ * 0.65 + gB_ * 0.5);
diffuseColor.rgb = mix(diffuseColor.rgb, uDust, gD_);
diffuseColor.rgb *= 0.84 + 0.26 * gA_ * (0.7 + 0.6 * gC_);
diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.45, smoothstep(0.8, 0.93, gC_) * 0.55);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness + gD_ * 0.5 + (gB_ - 0.5) * 0.22, 0.08, 1.0);');
  };
  m.customProgramCacheKey = () => 'worn';
  return m;
}

const rng = (seed: number) => { let s = (seed * 48271 + 11) % 2147483647; return () => { s = (s * 16807) % 2147483647; return s / 2147483647; }; };

/** Traffic cone 71 cm tall: heavy rubber foot, moulded lip, two reflective collars. */
export function buildCone(seed = 1): THREE.BufferGeometry {
  const b = new Bits(), r = rng(seed), lean = (r() - 0.5) * 0.02;
  const wall = (y: number): number => 0.142 + (0.031 - 0.142) * ((y - 0.045) / 0.655);
  b.box(0.38, 0.034, 0.38, 0, 0.018, 0, 0x26211f, 0.012);
  for (const [x, z] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) b.box(0.06, 0.014, 0.06, x * 0.15, 0.007, z * 0.15, 0x1a1716, 0.004);
  const part = (y0: number, y1: number, out: number, hex: number, n = 1): void => {
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= n; i++) { const y = y0 + ((y1 - y0) * i) / n; pts.push(new THREE.Vector2(wall(y) + out, y)); }
    b.put(new THREE.LatheGeometry(pts, 26), hex);
  };
  b.put(new THREE.LatheGeometry([[0.17, 0.034], [0.166, 0.045], [0.146, 0.052], [0.142, 0.06]].map(([x, y]) => new THREE.Vector2(x, y)), 26), 0xd8490a);
  part(0.056, 0.7, 0, 0xe0500c, 6);
  b.put(new THREE.LatheGeometry([[0.031, 0.7], [0.03, 0.707], [0.022, 0.709], [0.021, 0.66]].map(([x, y]) => new THREE.Vector2(x, y)), 20), 0xc9440a);
  part(0.325, 0.475, 0.0022, 0xdde0e0, 1);
  part(0.53, 0.625, 0.0022, 0xdde0e0, 1);
  for (const y of [0.324, 0.476, 0.529, 0.626]) part(y - 0.002, y + 0.002, 0.003, 0x9d3a10, 1);
  const g = b.merge(), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) if (p.getY(i) > 0.05) p.setX(i, p.getX(i) + lean * p.getY(i) * 2);
  return g;
}

/** One filled bag: slumped, flat where it rests, gathered at the tied end. Length along x. */
function bag(seed: number, L = 0.5, W = 0.3, H = 0.125): THREE.BufferGeometry {
  const r = rng(seed), a = r() * 6, c = r() * 6, g = new THREE.SphereGeometry(1, 26, 14), p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), sq = (v: number, k: number): number => Math.sign(v) * Math.abs(v) ** k;
    let X = sq(x, 0.62) * L * 0.5, Y = sq(y, 0.72) * H * 0.5, Z = sq(z, 0.66) * W * 0.5;
    // Fill shifts to one side; seams pucker; ends pinch
    const e = Math.max(0, Math.abs(X) / (L * 0.5) - 0.72) / 0.28;
    Y *= 1 + 0.22 * Math.sin(X * 9 + a) * Math.cos(Z * 11 + c) - 0.45 * e;
    Z *= 1 - 0.18 * e + 0.05 * Math.sin(X * 23 + a);
    Y += 0.006 * Math.sin(X * 58 + Z * 21 + c) * (1 - Math.abs(y)) + 0.004 * Math.sin(Z * 70 + a);
    if (Y < -H * 0.32) Y = -H * 0.32 - (Y + H * 0.32) * 0.1;
    X += 0.012 * Math.sin(Z * 14 + c);
    p.setXYZ(i, X, Y + H * 0.33, Z);
  }
  g.computeVertexNormals();
  return g;
}

/** Sandbags laid like bricks, `rows` high, the first course `n` bags long. */
export function buildSandbags(n: number, rows: number, seed: number): THREE.BufferGeometry {
  const b = new Bits(), r = rng(seed), tones = [0x8f8164, 0x9a8c6c, 0x857856, 0x938a70];
  for (let y = 0; y < rows; y++) for (let i = 0; i < n - y; i++) {
    const g = bag(seed * 31 + y * 7 + i * 3 + 1);
    g.rotateY((r() - 0.5) * 0.2);
    g.rotateZ((r() - 0.5) * 0.05);
    const x = (i - (n - y - 1) / 2) * 0.47 + (r() - 0.5) * 0.03, Y = y * 0.098, z = (r() - 0.5) * 0.035;
    g.translate(x, Y, z);
    b.put(g, tones[Math.floor(r() * 4)]);
    // Tied neck
    const s = r() > 0.5 ? 1 : -1;
    const nk = new THREE.ConeGeometry(0.026, 0.07, 9, 2); nk.rotateZ(s * 1.45); nk.translate(x + s * 0.262, Y + 0.045, z + 0.02);
    b.put(nk, 0x7d7055);
  }
  return b.merge();
}

/** Kernmantle rope flaked into a coil and finished with a wrap. */
export function buildRope(hex = 0xc8501a): THREE.BufferGeometry {
  const b = new Bits(), pts: THREE.Vector3[] = [], turns = 9;
  for (let i = 0; i <= turns * 22; i++) {
    const t = i / 22, a = t * Math.PI * 2, k = Math.floor(t);
    const R = 0.2 + 0.018 * Math.sin(k * 2.3) + 0.012 * Math.sin(a * 2 + k);
    pts.push(new THREE.Vector3(Math.cos(a) * R * 1.15, 0.013 + (t / turns) * 0.075 + 0.008 * Math.sin(a * 3 + k * 1.7), Math.sin(a) * R * 0.92));
  }
  pts.push(new THREE.Vector3(0.36, 0.014, 0.1), new THREE.Vector3(0.47, 0.012, 0.03), new THREE.Vector3(0.55, 0.012, 0.09));
  const g = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), pts.length * 2, 0.0105, 6);
  b.put(g, hex);
  for (const [a, h] of [[0.7, 0x2b2b2b], [3.6, 0x2b2b2b]]) {
    const w = new THREE.TorusGeometry(0.052, 0.012, 6, 14); w.scale(1, 0.95, 1.7); w.rotateY(-a + Math.PI / 2 + Math.PI / 2); w.translate(Math.cos(a) * 0.23, 0.05, Math.sin(a) * 0.185); b.put(w, h);
  }
  const m = b.merge(), c = m.attributes.color, q = m.attributes.position;
  // Tracer yarn along the sheath
  for (let i = 0; i < c.count - 1200; i++) if (Math.sin(q.getX(i) * 190 + q.getZ(i) * 170 + q.getY(i) * 90) > 0.72) c.setXYZ(i, 0.09, 0.09, 0.1);
  return m;
}

/** Medical oxygen: shouldered steel cylinder with collar, valve, regulator and mask line. */
export function buildOxygen(): THREE.BufferGeometry {
  const b = new Bits();
  const lathe = (pts: Array<[number, number]>, x: number, hex: number): void => { const g = new THREE.LatheGeometry(pts.map(([a, y]) => new THREE.Vector2(a, y)), 24); g.translate(x, 0, 0); b.put(g, hex); };
  for (const [x, s] of [[0, 1], [0.25, 0.96]] as const) {
    lathe([[0, 0.004], [0.088, 0.004], [0.099, 0.016], [0.1, 0.05], [0.1, 0.62 * s]], x, 0x2f7d58);
    lathe([[0.1, 0.62 * s], [0.097, 0.66 * s], [0.082, 0.705 * s], [0.055, 0.735 * s], [0.032, 0.748 * s], [0.03, 0.775 * s]], x, 0xdfe3e2);
    lathe([[0.1008, 0.34], [0.1008, 0.5]], x, 0xe8e6dc);
    b.tube([x, 0.77 * s, 0], [x, 0.85 * s, 0], 0.017, 0xb08d4a, 10).tube([x - 0.045, 0.83 * s, 0], [x + 0.045, 0.83 * s, 0], 0.011, 0xb08d4a, 8);
    b.tube([x + 0.045, 0.83 * s, 0], [x + 0.062, 0.83 * s, 0], 0.026, 0x24282b, 12);
    b.tube([x - 0.05, 0.83 * s, 0.0], [x - 0.05, 0.83 * s, 0.05], 0.026, 0xc9ccca, 14).tube([x - 0.05, 0.83 * s, 0.05], [x - 0.05, 0.83 * s, 0.054], 0.022, 0xf2f2ee, 14);
  }
  // Base rack that keeps them upright
  for (const y of [0.12, 0.52]) for (const z of [-0.107, 0.107]) b.tube([-0.13, y, z], [0.38, y, z], 0.008, 0x3a3f42, 6);
  for (const x of [-0.13, 0.125, 0.38]) for (const y of [0.12, 0.52]) b.tube([x, y, -0.107], [x, y, 0.107], 0.008, 0x3a3f42, 6);
  for (const x of [-0.13, 0.38]) for (const z of [-0.107, 0.107]) b.tube([x, 0, z], [x, 0.56, z], 0.009, 0x3a3f42, 6);
  return b.merge();
}

/** Folding barricade: two slanted-stripe boards on angle-iron legs. */
export function buildBarricade(): THREE.BufferGeometry {
  const b = new Bits();
  for (const s of [1, -1]) for (const x of [-0.82, 0.82]) b.tube([x, 0, s * 0.27], [x, 1.08, s * 0.035], 0.017, 0x6a6f72, 4);
  for (const x of [-0.82, 0.82]) b.tube([x, 0.34, -0.19], [x, 0.34, 0.19], 0.008, 0x6a6f72, 5);
  for (const [y, z] of [[0.93, 0.085], [0.58, 0.165]] as const) {
    // Stripes as slanted quads so the edges stay sharp up close
    const W = 1.9, H = 0.2, n = 13, st = W / n, pos: number[] = [], col: number[] = [], c = new THREE.Color();
    const quad = (a: P3, q: P3, d: P3, e: P3, hex: number): void => { c.setHex(hex); for (const v of [a, q, d, a, d, e]) { pos.push(...v); col.push(c.r, c.g, c.b); } };
    for (let i = -1; i < n + 1; i++) {
      const cx = (v: number): number => Math.max(-W / 2, Math.min(W / 2, v)), x0 = -W / 2 + i * st, hex = i % 2 ? 0xe5e4dc : 0xd6480e;
      quad([cx(x0), -H / 2, 0.012], [cx(x0 + st), -H / 2, 0.012], [cx(x0 + st + H), H / 2, 0.012], [cx(x0 + H), H / 2, 0.012], hex);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.computeVertexNormals();
    const own = new Float32Array(col);
    g.rotateX(-0.19); g.translate(0, y, z);
    b.put(g, 0xffffff);
    g.setAttribute('color', new THREE.BufferAttribute(own, 3));
    b.box(W, H, 0.022, 0, y, z - 0.001, 0xb9b6ab, 0.004);
  }
  b.box(0.13, 0.06, 0.06, -0.82, 1.11, 0, 0x2c2f31, 0.01);
  b.put(new THREE.SphereGeometry(0.055, 14, 10).scale(1, 1, 0.6).translate(-0.82, 1.18, 0), 0xe39a1b);
  return b.merge();
}

/** Corrugated zinc sheet, buckled by the fall, with torn corners and rust creeping in from edges and nails. */
export function buildRoofSheet(seed: number, segments = 72): THREE.BufferGeometry {
  const r = rng(seed), L = 1.9 + r() * 0.8, W = 0.82, g = new THREE.PlaneGeometry(L, W, 14, segments).rotateX(-Math.PI / 2).toNonIndexed();
  const p = g.attributes.position, col = new Float32Array(p.count * 3), a = r() * 6, b = r() * 6, bend = 0.05 + r() * 0.12, at = (r() - 0.5) * L * 0.7, dent = [(r() - 0.5) * L * 0.8, (r() - 0.5) * W * 0.7];
  const zinc = new THREE.Color([0x7d858a, 0x868b8c, 0x6f7a82][seed % 3]), rust = new THREE.Color(0x6e3a1e), dark = new THREE.Color(0x3d2417), c = new THREE.Color(), cut = [r() * 0.35, r() * 0.35];
  const n = (x: number, z: number): number => Math.sin(x * 5.1 + a) * Math.cos(z * 7.3 + b) * 0.5 + Math.sin(x * 13 - z * 9 + b) * 0.28 + Math.sin(x * 31 + z * 27 + a) * 0.16;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i);
    const z = p.getZ(i), ex = L / 2 - Math.abs(x), ez = W / 2 - Math.abs(z);
    // Torn corner: the end follows a ragged slanted line
    const tear = cut[x > 0 ? 0 : 1] * Math.max(0, (x > 0 ? z : -z) / W + 0.2) * (1 + 0.25 * Math.sin(z * 40 + a));
    if (ex < tear) x = Math.sign(x) * (L / 2 - tear);
    const crush = Math.exp(-(((x - dent[0]) / 0.2) ** 2) - ((z - dent[1]) / 0.16) ** 2);
    const y = Math.sin((z / 0.076) * Math.PI * 2) * 0.009 * (1 - crush * 0.8) + bend * Math.abs(x - at) * (0.6 + 0.4 * Math.sin(z * 4 + a)) + 0.02 * Math.sin(x * 3 + a) - crush * 0.045;
    p.setXYZ(i, x, y, z);
    const m = n(x, z) * 0.5 + 0.5, k = Math.min(1, Math.max(0, (m - 0.42) * 1.9 + Math.exp(-ex * 9) * 0.5 + Math.exp(-ez * 16) * 0.35 + crush * 0.35));
    c.copy(zinc).multiplyScalar(0.9 + 0.2 * m).lerp(rust, k * 0.92).lerp(dark, Math.max(0, k - 0.75) * 1.6);
    col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  // Smooth normals across the split corners
  const key = (i: number): string => `${Math.round(p.getX(i) * 500)}|${Math.round(p.getZ(i) * 2000)}`, sum = new Map<string, THREE.Vector3>();
  g.computeVertexNormals();
  const q = g.attributes.normal, v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(q as THREE.BufferAttribute, i); const e = sum.get(key(i)); if (e) e.add(v); else sum.set(key(i), v.clone()); }
  for (let i = 0; i < p.count; i++) { v.copy(sum.get(key(i))!).normalize(); q.setXYZ(i, v.x, v.y, v.z); }
  return g;
}

/** Concrete road barrier with the real sloped foot; the caller gives it a concrete surface. */
export function buildJersey(len = 2.4): THREE.BufferGeometry {
  const s = new THREE.Shape(), pr: Array<[number, number]> = [[0.3, 0], [0.3, 0.075], [0.175, 0.33], [0.085, 0.79], [0.07, 0.81]];
  s.moveTo(-0.3, 0);
  for (const [x, y] of pr) s.lineTo(x, y);
  for (const [x, y] of [...pr].reverse()) s.lineTo(-x, y);
  const g = new THREE.ExtrudeGeometry(s, { depth: len, bevelEnabled: true, bevelSize: 0.012, bevelThickness: 0.02, bevelSegments: 1, steps: 6 });
  return g.translate(0, 0.012, -len / 2).rotateY(Math.PI / 2);
}

/** Hard equipment case: ribbed shell, gasket line, latches, handle and corner feet. */
export function buildCase(hex: number, w = 0.76, h = 0.36, d = 0.52): THREE.BufferGeometry {
  const b = new Bits(), dark = 0x17191b, lid = h * 0.62;
  b.box(w, lid - 0.004, d, 0, lid / 2, 0, hex, 0.03).box(w, h - lid - 0.004, d, 0, lid + (h - lid) / 2 + 0.002, 0, hex, 0.03);
  b.box(w + 0.008, 0.012, d + 0.008, 0, lid, 0, dark, 0.004);
  for (const x of [-0.31, -0.11, 0.11, 0.31]) b.box(0.045, h - 0.07, 0.016, x * (w / 0.76), h / 2, d / 2 + 0.003, hex, 0.006).box(0.045, h - 0.07, 0.016, x * (w / 0.76), h / 2, -d / 2 - 0.003, hex, 0.006);
  for (const x of [-0.21, 0.21]) b.box(0.06, 0.075, 0.018, x * (w / 0.76), lid - 0.006, d / 2 + 0.012, dark, 0.006).box(0.034, 0.02, 0.008, x * (w / 0.76), lid + 0.01, d / 2 + 0.022, 0x8b8f92, 0.003);
  b.tube([-0.075, lid - 0.055, d / 2 + 0.034], [0.075, lid - 0.055, d / 2 + 0.034], 0.013, dark, 8);
  for (const s of [-1, 1]) b.box(0.02, 0.03, 0.04, s * 0.08, lid - 0.055, d / 2 + 0.018, dark, 0.005);
  for (const x of [-1, 1]) for (const z of [-1, 1]) b.box(0.07, 0.02, 0.07, x * (w / 2 - 0.045), h + 0.002, z * (d / 2 - 0.045), dark, 0.008);
  b.box(0.17, 0.1, 0.003, -w * 0.02, h * 0.36, d / 2 + 0.006, 0xd9d8cf, 0.002);
  return b.merge();
}
