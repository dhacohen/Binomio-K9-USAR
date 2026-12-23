import * as THREE from 'three';
import { wornMaterial } from './props';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Command tent, its furniture and the light tower. Cloth hangs and sags; frames are tube, not blocks. */

type Disposable = { dispose: () => void };

export class Bits {
  private readonly parts: THREE.BufferGeometry[] = [];
  public put(g: THREE.BufferGeometry, hex: number): this {
    const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.attributes.position.count, a = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
    q.setAttribute('color', new THREE.BufferAttribute(a, 3));
    if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    this.parts.push(q);
    return this;
  }
  public box(w: number, h: number, d: number, x: number, y: number, z: number, hex: number, r = 0.015, ry = 0): this {
    const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
    if (ry) g.rotateY(ry);
    return this.put(g.translate(x, y, z), hex);
  }
  public tube(a: [number, number, number], b: [number, number, number], r: number, hex: number, sides = 8): this {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), L = A.distanceTo(B);
    const g = new THREE.CylinderGeometry(r, r, L, sides);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), B.clone().sub(A).normalize()));
    g.translate((A.x + B.x) / 2, (A.y + B.y) / 2, (A.z + B.z) / 2);
    return this.put(g, hex);
  }
  public merge(): THREE.BufferGeometry {
    const g = mergeGeometries(this.parts)!;
    for (const p of this.parts) p.dispose();
    return g;
  }
}

/** A sheet of cloth given by a function of its two directions, both 0 to 1. */
function cloth(nu: number, nv: number, at: (u: number, v: number, out: THREE.Vector3) => void, uvScale: [number, number]): THREE.BufferGeometry {
  const p: number[] = [], uv: number[] = [], ix: number[] = [], v3 = new THREE.Vector3();
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    at(i / nu, j / nv, v3);
    p.push(v3.x, v3.y, v3.z);
    uv.push((i / nu) * uvScale[0], (j / nv) * uvScale[1]);
    if (i < nu && j < nv) { const a = j * (nu + 1) + i, b = a + nu + 1; ix.push(a, b, a + 1, b, b + 1, a + 1); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(ix);
  g.computeVertexNormals();
  return g;
}

const HX = 2.7, HZ = 1.8, EAVE = 2.24, RIDGE = 3.02;

export function buildCommandShelter(tarp: THREE.Material, disposables: Disposable[], detail = 1): THREE.Group {
  const root = new THREE.Group();
  const keep = <T extends Disposable>(x: T): T => { disposables.push(x); return x; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material): THREE.Mesh => { const o = new THREE.Mesh(keep(g), m); o.castShadow = o.receiveShadow = true; root.add(o); return o; };
  const metal = keep(wornMaterial(0.55, 0.28));
  const n = detail < 0.8 ? 0.55 : 1;

  // Roof: two slopes hanging between three frames, with a short valance
  const roofY = (x: number, z: number): number => {
    const k = 1 - Math.abs(z) / (HZ + 0.18), bay = Math.abs(Math.sin((x / HX) * Math.PI));
    return EAVE + (RIDGE - EAVE) * k - bay * (0.05 + 0.09 * Math.sin(Math.PI * Math.min(1, 1 - k))) + Math.sin(x * 9 + z * 4) * 0.004;
  };
  add(cloth(Math.round(34 * n), Math.round(20 * n), (u, v, o) => { const x = (u - 0.5) * 2 * (HX + 0.12), z = (v - 0.5) * 2 * (HZ + 0.18); o.set(x, roofY(x, z), z); }, [4, 3]), tarp);
  for (const s of [1, -1]) add(cloth(Math.round(40 * n), 3, (u, v, o) => { const x = (u - 0.5) * 2 * (HX + 0.12); o.set(x, roofY(x, HZ + 0.18) - v * 0.24, s * (HZ + 0.18 + v * 0.03 + Math.sin(x * 11) * 0.018 * v)); }, [4, 0.3]), tarp);
  // Gable ends
  for (const s of [1, -1]) add(cloth(Math.round(12 * n), Math.round(5 * n), (u, v, o) => { const z = (u - 0.5) * 2 * (HZ + 0.16), top = roofY(s * (HX + 0.1), z); o.set(s * (HX + 0.1 + Math.sin(z * 7) * 0.012), THREE.MathUtils.lerp(EAVE - 0.22, top, v), z); }, [2, 0.8]), tarp);
  // Back wall and one side, hanging in folds and pegged at the bottom
  const fold = (q: number, v: number): number => (Math.sin(q * 6.1) * 0.05 + Math.sin(q * 13.7 + 1) * 0.022) * (0.35 + 0.65 * (1 - v)) + Math.sin(Math.PI * v) * 0.05;
  add(cloth(Math.round(56 * n), Math.round(10 * n), (u, v, o) => { const x = (u - 0.5) * 2 * HX; o.set(x, 0.02 + v * (EAVE - 0.04), -HZ - 0.03 - fold(x, v)); }, [4, 1.8]), tarp);
  add(cloth(Math.round(34 * n), Math.round(10 * n), (u, v, o) => { const z = -HZ + u * HZ * 1.25; o.set(HX + 0.04 + fold(z + 4, v), 0.02 + v * (EAVE - 0.04), z); }, [2, 1.8]), tarp);
  // The other side rolled up and tied under the eave
  const roll = new Bits();
  roll.tube([-HX - 0.02, EAVE - 0.18, -HZ + 0.05], [-HX - 0.02, EAVE - 0.16, HZ - 0.05], 0.085, 0x4b5638, 10);
  for (const z of [-1.2, 0, 1.2]) roll.tube([-HX - 0.02, EAVE - 0.28, z], [-HX - 0.02, EAVE - 0.05, z], 0.094, 0x20241a, 10);

  // Aluminium frame with feet and knees
  const al = 0x9da3a6;
  for (const x of [-HX, 0, HX]) for (const s of [1, -1]) {
    if (x === 0 && s === 1) { roll.tube([x, EAVE - 0.03, s * HZ], [x, RIDGE - 0.05, 0], 0.022, al); continue; }
    roll.tube([x, 0, s * HZ], [x, EAVE - 0.03, s * HZ], 0.028, al).tube([x, EAVE - 0.03, s * HZ], [x, RIDGE - 0.05, 0], 0.022, al).tube([x, EAVE - 0.55, s * HZ], [x, EAVE + 0.17, s * (HZ - 0.5)], 0.016, al);
    roll.box(0.16, 0.012, 0.16, x, 0.008, s * HZ, 0x6d7275);
  }
  for (const s of [1, -1]) roll.tube([-HX, EAVE - 0.05, s * HZ], [HX, EAVE - 0.05, s * HZ], 0.02, al);
  roll.tube([-HX, RIDGE - 0.05, 0], [HX, RIDGE - 0.05, 0], 0.02, al);
  // Guy lines to steel pegs
  for (const x of [-HX, HX]) for (const s of [1, -1]) {
    const gx = x + Math.sign(x) * 0.75, gz = s * (HZ + 0.85);
    roll.tube([x, EAVE, s * (HZ + 0.12)], [gx, 0.05, gz], 0.006, 0xd9c23a, 5).tube([gx, -0.06, gz], [gx + Math.sign(x) * 0.05, 0.13, gz + s * 0.05], 0.012, 0x55595c, 6);
  }

  // Folding table with radio, printer case, mugs; two chairs; cable drum
  const tx = -0.75, tz = -0.75;
  roll.box(2.1, 0.035, 0.78, tx, 0.75, tz, 0xb9b4a6, 0.012);
  for (const sx of [-0.92, 0.92]) for (const sz of [-0.31, 0.31]) roll.tube([tx + sx * 0.72, 0.73, tz + sz], [tx + sx, 0, tz + sz], 0.015, 0x4b4f52, 6);
  for (const sx of [-0.8, 0.8]) roll.tube([tx + sx, 0.34, tz - 0.31], [tx + sx, 0.34, tz + 0.31], 0.011, 0x4b4f52, 6);
  roll.box(0.3, 0.13, 0.24, tx + 0.62, 0.835, tz - 0.12, 0x1c1f21, 0.015).tube([tx + 0.72, 0.9, tz - 0.16], [tx + 0.72, 1.34, tz - 0.16], 0.005, 0x0f0f0f, 5);
  roll.box(0.045, 0.16, 0.035, tx + 0.36, 0.85, tz + 0.12, 0x16181a, 0.01, 0.3).box(0.045, 0.16, 0.035, tx + 0.28, 0.85, tz + 0.1, 0x16181a, 0.01, -0.2);
  roll.box(0.42, 0.006, 0.3, tx - 0.68, 0.771, tz + 0.08, 0xe9e6da, 0.002, 0.12).box(0.21, 0.02, 0.3, tx - 0.32, 0.778, tz + 0.14, 0x2e5a7d, 0.005, -0.2);
  for (const [x, z, c] of [[0.16, 0.2, 0xa83a22], [-0.05, 0.24, 0xe2e0d8]] as const) { const m = new THREE.CylinderGeometry(0.038, 0.034, 0.09, 12); m.translate(tx + x, 0.813, tz + z); roll.put(m, c); }
  for (const [x, z, a] of [[-1.25, 0.05, 2.7], [-0.2, 0.12, 3.5]] as const) {
    const c = Math.cos(a), s = Math.sin(a), P = (px: number, py: number, pz: number): [number, number, number] => [x + px * c + pz * s, py, z - px * s + pz * c];
    for (const q of [-0.21, 0.21]) roll.tube(P(q, 0, -0.2), P(q, 0.46, 0.18), 0.011, 0x34383b, 6).tube(P(q, 0, 0.22), P(q, 0.88, -0.2), 0.011, 0x34383b, 6);
    const seat = new RoundedBoxGeometry(0.42, 0.025, 0.38, 2, 0.01); seat.rotateY(a); seat.translate(x, 0.46, z); roll.put(seat, 0x39422f);
    const back = new RoundedBoxGeometry(0.42, 0.24, 0.02, 2, 0.009); back.rotateX(-0.18); back.rotateY(a); const b = P(0, 0.75, -0.16); back.translate(...b); roll.put(back, 0x39422f);
  }
  // Water crate and a box of helmets on the ground
  roll.box(0.5, 0.3, 0.36, 1.9, 0.15, -1.25, 0x2d6d9a, 0.03).box(0.46, 0.02, 0.32, 1.9, 0.305, -1.25, 0xdfe5e8, 0.008);
  add(roll.merge(), metal);
  return root;
}

export function buildLightTower(disposables: Disposable[], detail = 1): { root: THREE.Group; lamp: THREE.Vector3 } {
  const root = new THREE.Group();
  const keep = <T extends Disposable>(x: T): T => { disposables.push(x); return x; };
  const b = new Bits();
  // Generator under a rounded hood, on a small trailer with outriggers
  b.box(1.35, 0.62, 0.74, 0, 0.74, 0, 0xcf5a1a, 0.09).box(1.2, 0.1, 0.62, 0, 0.4, 0, 0x26292b, 0.02);
  // Hood seams, side door with hinges and latch, lifting eye, fuel cap, warning plates
  b.box(1.357, 0.008, 0.747, 0, 0.93, 0, 0x7a3410, 0.002).box(0.008, 0.52, 0.748, 0.07, 0.72, 0, 0x7a3410, 0.002).box(0.42, 0.4, 0.008, -0.36, 0.72, 0.371, 0xc4541a, 0.004);
  for (const y of [0.58, 0.86]) b.box(0.03, 0.05, 0.012, -0.585, y, 0.375, 0x3a3d3f, 0.004);
  b.box(0.05, 0.03, 0.02, -0.17, 0.73, 0.38, 0x2b2d2f, 0.005).box(0.16, 0.09, 0.004, 0.5, 0.58, 0.372, 0xe3b91c, 0.002).box(0.1, 0.012, 0.006, 0.5, 0.58, 0.374, 0x1d1f20, 0.002).box(0.2, 0.06, 0.004, -0.36, 0.955, 0.36, 0xe2e0d6, 0.002);
  b.tube([-0.09, 1.05, 0], [-0.09, 1.12, 0], 0.012, 0x4a4d4f, 6).tube([-0.09, 1.12, 0], [0.09, 1.12, 0], 0.012, 0x4a4d4f, 6).tube([0.09, 1.12, 0], [0.09, 1.05, 0], 0.012, 0x4a4d4f, 6).tube([-0.3, 1.04, 0.2], [-0.3, 1.075, 0.2], 0.035, 0x1d1f20, 12);
  for (let i = 0; i < 6; i++) b.box(0.3, 0.022, 0.012, -0.36, 0.6 + i * 0.05, 0.372, 0x1d1f20, 0.004);
  b.box(0.26, 0.2, 0.012, 0.3, 0.78, 0.372, 0x222527, 0.01).box(0.07, 0.05, 0.02, 0.25, 0.81, 0.38, 0x2f8f4e, 0.008).box(0.07, 0.05, 0.02, 0.36, 0.81, 0.38, 0xb0281e, 0.008);
  b.tube([0.5, 1.02, -0.2], [0.5, 1.24, -0.2], 0.03, 0x4a4d4f).tube([0.72, 0.42, 0], [1.35, 0.42, 0], 0.03, 0x26292b).tube([1.3, 0.42, 0], [1.3, 0, 0], 0.022, 0x7b8083);
  const seg = detail < 0.8 ? 14 : 22;
  for (const s of [1, -1]) {
    const w = new THREE.TorusGeometry(0.2, 0.085, 8, seg); w.rotateY(0); w.translate(-0.05, 0.285, s * 0.46); b.put(w, 0x1a1a19);
    const h = new THREE.CylinderGeometry(0.14, 0.14, 0.09, seg); h.rotateX(Math.PI / 2); h.translate(-0.05, 0.285, s * 0.46); b.put(h, 0x9a9ea0);
    b.tube([-0.55, 0.42, s * 0.3], [-0.55, 0.42, s * 0.85], 0.022, 0x55595b).tube([-0.55, 0.42, s * 0.85], [-0.55, 0.02, s * 0.85], 0.018, 0x7b8083).box(0.14, 0.02, 0.14, -0.55, 0.012, s * 0.85, 0x55595b);
  }
  // Telescopic mast, cable and the crossbar with four floods
  b.tube([-0.5, 0.4, 0], [-0.5, 2.3, 0], 0.06, 0xa8acae).tube([-0.5, 2.2, 0], [-0.5, 3.7, 0], 0.046, 0xb6babb).tube([-0.5, 3.6, 0], [-0.5, 4.9, 0], 0.034, 0xc3c6c7).tube([-0.86, 4.9, 0], [-0.14, 4.9, 0], 0.022, 0x7b8083);
  for (let i = 0; i < 11; i++) { const y = 1.1 + i * 0.34; b.tube([-0.5 + Math.sin(i * 1.5) * 0.09, y, 0.08], [-0.5 + Math.sin((i + 1) * 1.5) * 0.09, y + 0.34, 0.08], 0.008, 0x111111, 5); }
  const glow: THREE.BufferGeometry[] = [];
  for (const [x, y] of [[-0.8, 5.03], [-0.2, 5.03], [-0.8, 4.76], [-0.2, 4.76]]) {
    const g = new RoundedBoxGeometry(0.34, 0.24, 0.12, 2, 0.02); g.rotateX(0.42); g.translate(x, y, 0.08); b.put(g, 0x25282a);
    const l = new THREE.PlaneGeometry(0.29, 0.19); l.translate(0, 0, 0.062); l.rotateX(0.42); l.translate(x, y, 0.08); glow.push(l);
  }
  const m = keep(wornMaterial(0.48, 0.2));
  const lit = keep(new THREE.MeshStandardMaterial({ color: 0xfffbe8, emissive: 0xffecb0, emissiveIntensity: 2 }));
  const body = new THREE.Mesh(keep(b.merge()), m), lamps = new THREE.Mesh(keep(mergeGeometries(glow)!), lit);
  body.castShadow = body.receiveShadow = true;
  root.add(body, lamps);
  return { root, lamp: new THREE.Vector3(-0.5, 4.85, 0.45) };
}
