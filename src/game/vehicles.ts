import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';

/** Rescue pickup, ambulance and a wrecked street car: a side profile with real wheel arches, pressed between two painted flanks. */

type P2 = [number, number];
type Disposable = { dispose: () => void };

interface Plan {
  width: number;
  /** Side profile from the front bumper over the roof to the back, as [along, up]. */
  over: P2[];
  sill: number;
  axles: [number, number];
  wheel: number;
  /** Height where the sides start to lean in, and by how much per metre. */
  belt: number;
  lean: number;
  glass: P2[][];
  screen: [P2, P2];
  back: [P2, P2] | null;
  paint: (g: CanvasRenderingContext2D) => void;
  roofBar: P2;
}

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const DUST = '#8d7a60';

function roundedPoly(p: P2[], r: number): THREE.Shape {
  const s = new THREE.Shape(), n = p.length;
  for (let i = 0; i < n; i++) {
    const a = p[(i + n - 1) % n], b = p[i], c = p[(i + 1) % n];
    const u = Math.hypot(a[0] - b[0], a[1] - b[1]), v = Math.hypot(c[0] - b[0], c[1] - b[1]), k = Math.min(r, u * 0.45, v * 0.45);
    const from: P2 = [b[0] + ((a[0] - b[0]) / u) * k, b[1] + ((a[1] - b[1]) / u) * k], to: P2 = [b[0] + ((c[0] - b[0]) / v) * k, b[1] + ((c[1] - b[1]) / v) * k];
    if (i === 0) s.moveTo(...from); else s.lineTo(...from);
    s.quadraticCurveTo(b[0], b[1], to[0], to[1]);
  }
  s.closePath();
  return s;
}

const PICKUP: Plan = {
  width: 1.9, sill: 0.44, axles: [1.66, -1.58], wheel: 0.4, belt: 1.12, lean: 0.17,
  over: [[2.56, 0.5], [2.66, 0.62], [2.66, 0.92], [2.56, 1.06], [1.3, 1.19], [0.56, 1.8], [0.36, 1.86], [-0.95, 1.88], [-1.02, 1.95], [-2.56, 1.95], [-2.66, 1.86], [-2.66, 0.55], [-2.58, 0.46]],
  glass: [[[1.02, 1.21], [0.5, 1.72], [-0.02, 1.76], [-0.02, 1.2]], [[-0.1, 1.2], [-0.1, 1.76], [-0.78, 1.76], [-0.88, 1.24]]],
  screen: [[1.22, 1.24], [0.6, 1.76]], back: null, roofBar: [0.1, 1.87],
  paint: (g) => {
    g.fillStyle = '#dfe3e6'; g.fillRect(-3, 0, 6, 3);
    g.fillStyle = '#d9540f'; g.fillRect(-2.7, 1.1, 1.72, 0.9);
    g.fillStyle = '#d9540f'; g.fillRect(-3, 0.74, 6, 0.17);
    g.fillStyle = '#f4f1d0'; g.fillRect(-3, 0.71, 6, 0.028);
    seam(g, [[1.06, 0.5], [1.06, 1.2]]); seam(g, [[-0.05, 0.5], [-0.05, 1.82]]); seam(g, [[-0.93, 0.95], [-0.93, 1.85]]); seam(g, [[-1.02, 1.1], [-2.62, 1.1]]);
    seam(g, [[-1.12, 1.2], [-1.12, 1.84], [-2.5, 1.84], [-2.5, 1.2], [-1.12, 1.2]]);
    handle(g, 0.1, 1.05); handle(g, -0.78, 1.05); handle(g, -1.85, 1.24);
    words(g, 'RESCATE', -1.81, 1.48, 0.27, '#ffffff'); words(g, 'BÚSQUEDA K9', 0.45, 0.98, 0.115, '#2b3136');
  },
};

const VAN: Plan = {
  width: 2.0, sill: 0.42, axles: [1.86, -1.75], wheel: 0.38, belt: 1.2, lean: 0.055,
  over: [[2.62, 0.48], [2.74, 0.6], [2.74, 0.98], [2.6, 1.14], [1.95, 1.34], [1.22, 2.12], [0.86, 2.4], [0.4, 2.56], [-2.8, 2.58], [-2.92, 2.48], [-2.94, 0.55], [-2.86, 0.44]],
  glass: [[[1.72, 1.36], [1.12, 2.0], [0.62, 2.04], [0.62, 1.34]], [[-0.7, 1.55], [-0.7, 2.08], [-1.7, 2.08], [-1.7, 1.55]]],
  screen: [[1.9, 1.4], [1.18, 2.14]], back: [[-2.95, 1.45], [-2.94, 2.15]], roofBar: [0.35, 2.55],
  paint: (g) => {
    g.fillStyle = '#e6e8e6'; g.fillRect(-3, 0, 6, 3);
    const n = 13, w = 0.445;
    for (let i = 0; i < n; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#c4231b' : '#efe9c4'; g.fillRect(-3 + i * w, 0.82 + j * 0.17, w, 0.17); }
    seam(g, [[0.52, 0.5], [0.52, 2.44]]); seam(g, [[-0.52, 0.5], [-0.52, 2.44]]); seam(g, [[1.78, 0.6], [1.78, 1.36]]); seam(g, [[-2.86, 1.22], [0.5, 1.22]]);
    handle(g, 0.68, 1.27); handle(g, -0.36, 1.27);
    words(g, 'AMBULANCIA', -1.32, 1.35, 0.2, '#b51f18'); words(g, 'APOYO MÉDICO', -1.2, 2.26, 0.14, '#2b3136');
  },
};

const SEDAN: Plan = {
  width: 1.78, sill: 0.3, axles: [1.36, -1.28], wheel: 0.31, belt: 0.92, lean: 0.24,
  over: [[2.12, 0.36], [2.2, 0.46], [2.2, 0.68], [2.06, 0.8], [1.02, 0.94], [0.3, 1.38], [0.06, 1.44], [-0.72, 1.43], [-0.98, 1.37], [-1.52, 1.0], [-2.1, 0.94], [-2.2, 0.84], [-2.2, 0.42], [-2.12, 0.33]],
  glass: [[[0.84, 0.96], [0.26, 1.32], [-0.1, 1.36], [-0.1, 0.96]], [[-0.2, 0.96], [-0.2, 1.36], [-0.7, 1.35], [-1.2, 0.98]]],
  screen: [[0.96, 0.98], [0.36, 1.35]], back: [[-1.48, 1.02], [-1.04, 1.34]], roofBar: [0, 1.4],
  paint: (g) => {
    g.fillStyle = '#4c5d68'; g.fillRect(-3, 0, 6, 3);
    g.fillStyle = 'rgba(150,134,110,0.5)'; g.fillRect(-3, 0, 6, 3);
    seam(g, [[0.9, 0.42], [0.86, 0.93]]); seam(g, [[-0.15, 0.34], [-0.15, 1.38]]); seam(g, [[-0.86, 0.5], [-0.98, 0.94]]); seam(g, [[-2.15, 0.62], [2.15, 0.62]]);
    handle(g, 0.02, 0.8); handle(g, -0.78, 0.8);
  },
};

function seam(g: CanvasRenderingContext2D, p: P2[]): void {
  g.strokeStyle = 'rgba(20,22,25,0.75)';
  g.lineWidth = 0.013;
  g.beginPath();
  p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.stroke();
}
function handle(g: CanvasRenderingContext2D, x: number, y: number): void {
  g.fillStyle = '#23272b';
  g.fillRect(x - 0.09, y - 0.018, 0.18, 0.036);
}
function words(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, col: string): void {
  g.save();
  g.translate(x, y);
  // The flank is painted with up pointing up
  g.scale(0.01, -0.01);
  g.fillStyle = col;
  g.font = `700 ${size * 100}px "Barlow Condensed", Arial, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 0, 0);
  g.restore();
}

const L0 = -3, LW = 6, HH = 3;
function flankTexture(plan: Plan, px: number): THREE.CanvasTexture {
  // First half: right flank. Second half: left flank
  const c = document.createElement('canvas');
  c.width = px * 2;
  c.height = px / 2;
  const g = c.getContext('2d')!;
  for (const side of [0, 1]) {
    g.save();
    g.beginPath();
    g.rect(side * px, 0, px, px / 2);
    g.clip();
    g.translate(side * px + px / 2, px / 2);
    g.scale(px / LW, -px / LW);
    // Seen from the left, forward runs the other way: only the letters have to be turned
    const real = g.fillText.bind(g);
    if (side) g.fillText = (t: string, x: number, y: number) => { g.save(); g.scale(-1, 1); real(t, x, y); g.restore(); };
    plan.paint(g);
    g.fillText = real;
    // Clean strip for the nose, roof and back
    g.fillStyle = plan === VAN ? '#e6e8e6' : plan === SEDAN ? '#737670' : '#dfe3e6';
    g.fillRect(2.88, 0, 0.12, 3);
    // Road dust climbs from the sills
    const d = g.createLinearGradient(0, 0.35, 0, 1.5);
    d.addColorStop(0, `${DUST}e6`); d.addColorStop(0.35, `${DUST}80`); d.addColorStop(1, `${DUST}1c`);
    g.fillStyle = d;
    g.fillRect(-3, 0, 6, 3);
    for (const a of plan.axles) {
      const q = g.createRadialGradient(a, 0.4, 0.4, a - 0.12, 0.5, 0.95);
      q.addColorStop(0, `${DUST}d0`); q.addColorStop(1, `${DUST}00`);
      g.fillStyle = q;
      g.fillRect(-3, 0, 6, 3);
    }
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function paintGeo(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const q = g.index ? g.toNonIndexed() : g, c = new THREE.Color(hex), n = q.attributes.position.count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) { a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b; }
  q.setAttribute('color', new THREE.BufferAttribute(a, 3));
  if (!q.attributes.uv) q.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  return q;
}

export type VehicleKind = 'pickup' | 'ambulance' | 'wreck';

export class Vehicle {
  public readonly root = new THREE.Group();
  public readonly length: number;
  public readonly width: number;
  private readonly wheels: THREE.Object3D[] = [];
  private readonly beacons: THREE.MeshStandardMaterial[] = [];
  private readonly turn = { roll: 0 };

  constructor(kind: VehicleKind, private readonly disposables: Disposable[], detail = 1) {
    const plan = kind === 'pickup' ? PICKUP : kind === 'wreck' ? SEDAN : VAN, W = plan.width;
    const wreck = kind === 'wreck';
    this.width = W;
    this.length = plan.over[0][0] * 2 + 0.2;
    const keep = <T extends Disposable>(x: T): T => { disposables.push(x); return x; };
    const lean = (y: number): number => 1 - Math.max(0, y - plan.belt) * plan.lean;
    const add = (g: THREE.BufferGeometry, m: THREE.Material, shadow = true): THREE.Mesh => {
      const o = new THREE.Mesh(keep(g), m);
      o.castShadow = shadow;
      o.receiveShadow = true;
      this.root.add(o);
      return o;
    };

    // Darker ground right under it, also where the sun's shadow map does not reach
    const cv = document.createElement('canvas');
    cv.width = 32; cv.height = 64;
    const cg = cv.getContext('2d')!;
    for (let i = 0; i < 14; i++) { cg.fillStyle = 'rgba(0,0,0,0.085)'; const a = 1 + i * 0.62; cg.fillRect(a, a * 1.5, 32 - a * 2, 64 - a * 3); }
    const under = add(new THREE.PlaneGeometry(W + 0.75, this.length + 0.9).rotateX(-Math.PI / 2), keep(new THREE.MeshBasicMaterial({ map: keep(new THREE.CanvasTexture(cv)), transparent: true, depthWrite: false, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 })), false);
    under.receiveShadow = false;
    under.position.y = 0.05;
    under.renderOrder = 1;

    // Body
    const s = new THREE.Shape(), R = plan.wheel + 0.085, first = plan.over[0];
    s.moveTo(...first);
    for (const p of plan.over.slice(1)) s.lineTo(...p);
    for (const a of [...plan.axles].reverse()) {
      const half = Math.sqrt(R * R - (plan.sill - plan.wheel) ** 2), from = Math.PI - Math.asin((plan.sill - plan.wheel) / R);
      s.lineTo(a - half, plan.sill);
      s.absarc(a, plan.wheel, R, from, Math.PI - from, true);
    }
    s.lineTo(first[0] - 0.08, plan.sill);
    s.closePath();
    const bevel = 0.055;
    let body: THREE.BufferGeometry = new THREE.ExtrudeGeometry(s, { depth: W - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: detail < 0.8 ? 2 : 3, curveSegments: detail < 0.8 ? 10 : 18 });
    body.translate(0, 0, -(W - bevel * 2) / 2);
    body.rotateY(-Math.PI / 2);
    const cut = body.groups.map((g) => ({ ...g }));
    const pos = body.attributes.position, uv = body.attributes.uv;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const left = x > 0;
      const flank = i >= cut[0].start && i < cut[0].start + cut[0].count;
      uv.setXY(i, ((flank ? z - L0 : 5.95) / LW) * 0.5 + (left && flank ? 0.5 : 0), y / HH);
      pos.setX(i, x * lean(y));
    }
    body = toCreasedNormals(body, 0.55);
    body.clearGroups();
    for (const g of cut) body.addGroup(g.start, g.count, 0);
    const paint = keep(new THREE.MeshPhysicalMaterial({ map: keep(flankTexture(plan, detail < 0.8 ? 768 : 1024)), roughness: wreck ? 0.85 : 0.42, metalness: 0.05, clearcoat: wreck ? 0 : 0.45, clearcoatRoughness: 0.4 }));
    body.clearGroups();
    add(body, paint);

    // Glass
    const glassM = keep(new THREE.MeshPhysicalMaterial({ color: wreck ? 0x3a3c39 : 0x121a20, roughness: wreck ? 0.75 : 0.1, metalness: wreck ? 0 : 0.3, clearcoat: wreck ? 0 : 1, clearcoatRoughness: 0.1 }));
    const panes: THREE.BufferGeometry[] = [];
    for (const p of plan.glass) for (const side of [1, -1]) {
      const g = new THREE.ShapeGeometry(roundedPoly(p, 0.07), 6);
      const a = g.attributes.position, ix = g.index!;
      for (let i = 0; i < a.count; i++) { const z = a.getX(i), y = a.getY(i); a.setXYZ(i, side * (W / 2) * lean(y) + side * 0.006, y, z); }
      // Turned to look outwards
      if (side > 0) for (let i = 0; i < ix.count; i += 3) { const q = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, q); }
      g.computeVertexNormals();
      if (g.attributes.normal.getX(0) * side < 0) { for (let i = 0; i < ix.count; i += 3) { const q = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, q); } g.computeVertexNormals(); }
      panes.push(g.toNonIndexed());
    }
    const slab = ([a, b]: [P2, P2], out: number): void => {
      const w0 = (W / 2) * lean(a[1]) - 0.12, w1 = (W / 2) * lean(b[1]) - 0.14, h = Math.hypot(b[0] - a[0], b[1] - a[1]), up = [(b[0] - a[0]) / h, (b[1] - a[1]) / h];
      const n = [up[1] * out, -up[0] * out];
      const g = new THREE.ShapeGeometry(roundedPoly([[-w0, 0], [w0, 0], [w1, h], [-w1, h]], 0.08), 6), q = g.attributes.position, ix = g.index!;
      for (let i = 0; i < q.count; i++) { const x = q.getX(i), v = q.getY(i); q.setXYZ(i, x, a[1] + up[1] * v + n[1] * 0.012, a[0] + up[0] * v + n[0] * 0.012); }
      g.computeVertexNormals();
      if (g.attributes.normal.getZ(0) * out < 0) { for (let i = 0; i < ix.count; i += 3) { const k = ix.getX(i); ix.setX(i, ix.getX(i + 2)); ix.setX(i + 2, k); } g.computeVertexNormals(); }
      panes.push(g.toNonIndexed());
    };
    slab(plan.screen, 1);
    if (plan.back) slab(plan.back, -1);
    add(mergeGeometries(panes)!, glassM, false);
    for (const p of panes) p.dispose();

    // Bumpers, grille, mirrors, rack: everything that is dark or metal, in one piece
    const bits: THREE.BufferGeometry[] = [];
    const bx = (w: number, h: number, d: number, x: number, y: number, z: number, col: number, r = 0.02, rx = 0): void => {
      const g = new RoundedBoxGeometry(w, h, d, 2, Math.min(r, w / 2.1, h / 2.1, d / 2.1));
      if (rx) g.rotateX(rx);
      g.translate(x, y, z);
      bits.push(paintGeo(g, col));
    };
    const rod = (r: number, len: number, x: number, y: number, z: number, axis: 'x' | 'y' | 'z', col: number): void => {
      const g = new THREE.CylinderGeometry(r, r, len, 8);
      if (axis === 'x') g.rotateZ(Math.PI / 2);
      if (axis === 'z') g.rotateX(Math.PI / 2);
      g.translate(x, y, z);
      bits.push(paintGeo(g, col));
    };
    const F = plan.over[1][0], B = plan.over[plan.over.length - 2][0], nose = plan.over[2][1];
    bx(W * 0.99, 0.23, 0.2, 0, 0.55, F - 0.02, 0x24272a, 0.06);
    bx(W * 0.99, 0.2, 0.18, 0, 0.55, B, 0x24272a, 0.05);
    bx(W * 0.52, nose - 0.7, 0.05, 0, (nose + 0.74) / 2, F, 0x15181a, 0.02);
    for (let i = 0; i < 4; i++) bx(W * 0.5, 0.018, 0.03, 0, 0.75 + i * ((nose - 0.78) / 3.4), F + 0.025, 0x8f969b, 0.006);
    bx(0.36, 0.12, 0.015, 0, 0.55, F + 0.085, 0xd8d6cb, 0.01);
    bx(0.36, 0.12, 0.015, 0, 0.72, B - 0.02, 0xd8d6cb, 0.01);
    // Chassis seen between the wheels, and flaps behind them
    bx(W * 0.62, 0.16, this.length * 0.84, 0, 0.42, 0, 0x17181a, 0.03);
    for (const a of plan.axles) {
      rod(0.045, W * 0.86, 0, plan.wheel, a, 'x', 0x1b1c1e);
      for (const q of [1, -1]) bx(0.26, 0.3, 0.02, q * (W / 2 - 0.17), 0.36, a - R - 0.05, 0x141517, 0.008);
    }
    const mz = plan.glass[0][0][0] - 0.16, my = plan.glass[0][0][1] + 0.14;
    for (const q of [1, -1]) {
      bx(0.17, 0.2, 0.09, q * (W / 2 + 0.12), my, mz, 0x1d2023, 0.035);
      rod(0.014, 0.14, q * (W / 2 + 0.02), my - 0.03, mz, 'x', 0x1d2023);
      bx(0.09, 0.05, plan.axles[0] - plan.axles[1] - R * 2 - 0.15, q * (W / 2 - 0.01), 0.37, (plan.axles[0] + plan.axles[1]) / 2, 0x2a2d30, 0.02);
    }
    const [bz, by] = plan.roofBar;
    if (!wreck) bx(1.24, 0.05, 0.26, 0, by + 0.045, bz, 0x1a1c1f, 0.02);
    if (kind === 'pickup') {
      // Bull bar, roof rails, ladder with rungs, antenna
      for (const y of [0.78, 0.98]) rod(0.026, 1.0, 0, y, F + 0.12, 'x', 0x1b1d1f);
      for (const q of [1, -1]) { rod(0.026, 0.48, q * 0.42, 0.8, F + 0.12, 'y', 0x1b1d1f); rod(0.02, 1.5, q * 0.68, 2.03, -1.8, 'z', 0x2b2e31); for (const z of [-1.2, -2.4]) rod(0.016, 0.1, q * 0.68, 1.98, z, 'y', 0x2b2e31); }
      for (const z of [-1.3, -2.3]) rod(0.018, 1.4, 0, 2.06, z, 'x', 0x2b2e31);
      for (const q of [0.05, 0.47]) bx(0.035, 0.07, 2.3, -q, 2.13, -1.62, 0xa7adb1, 0.008);
      for (let i = 0; i < 8; i++) rod(0.013, 0.42, -0.26, 2.13, -0.62 - i * 0.28, 'x', 0xa7adb1);
      bx(0.5, 0.2, 0.9, 0.36, 2.17, -1.75, 0x20262b, 0.05);
      rod(0.007, 0.9, 0.7, 2.35, -0.86, 'y', 0x111111);
    } else if (!wreck) {
      bx(0.7, 0.13, 0.95, 0, 2.63, -1.5, 0xd6d9d6, 0.05);
      seamBox(bits, W);
      bx(W * 0.8, 0.05, 0.28, 0, 0.44, B - 0.1, 0x3a3d40, 0.015);
    }
    const trim = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25 }));
    add(mergeGeometries(bits)!, trim);
    for (const b of bits) b.dispose();

    // Lamps
    const lamp = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material, r = 0.03): THREE.Mesh => { const o = add(new RoundedBoxGeometry(w, h, d, 2, r), m, false); o.position.set(x, y, z); return o; };
    const head = keep(new THREE.MeshStandardMaterial({ color: 0xf5f3e6, emissive: 0xfff0c8, emissiveIntensity: wreck ? 0 : 0.7, roughness: 0.15 }));
    const tail = keep(new THREE.MeshStandardMaterial({ color: 0x8d1512, emissive: 0xb3140f, emissiveIntensity: wreck ? 0 : 0.4, roughness: 0.25 }));
    for (const q of [1, -1]) {
      lamp(0.34, 0.17, 0.1, q * (W / 2 - 0.24), nose - 0.07, F - 0.015, head, 0.045);
      lamp(0.12, kind === 'pickup' ? 0.3 : wreck ? 0.14 : 0.42, 0.05, q * (W / 2 - 0.12), kind === 'pickup' ? 0.98 : wreck ? 0.72 : 1.35, B + 0.005, tail, 0.02);
      if (wreck) continue;
      const m = keep(new THREE.MeshStandardMaterial({ color: q > 0 ? 0xc01b14 : 0xd98a12, emissive: q > 0 ? 0xff1c10 : 0xff9410, emissiveIntensity: 0.15, roughness: 0.2, transparent: true, opacity: 0.92 }));
      this.beacons.push(m);
      lamp(0.52, 0.11, 0.24, q * 0.31, by + 0.12, bz, m, 0.045);
    }

    // Wheels: tyre with shoulders, dished rim with holes
    const tyre = new THREE.LatheGeometry([[0.62, -0.12], [0.86, -0.135], [0.97, -0.115], [1, -0.07], [1, 0.07], [0.97, 0.115], [0.86, 0.135], [0.62, 0.12]].map(([r, y]) => new THREE.Vector2(r * plan.wheel, y)), detail < 0.8 ? 18 : 28);
    const rim = new THREE.LatheGeometry([[0.02, 0.075], [0.16, 0.08], [0.22, 0.05], [0.44, 0.03], [0.58, 0.085], [0.64, 0.115]].map(([r, y]) => new THREE.Vector2(r * plan.wheel, y)).reverse(), detail < 0.8 ? 18 : 28);
    const parts = [paintGeo(toCreasedNormals(tyre.toNonIndexed(), 0.7), 0x1c1b1a), paintGeo(toCreasedNormals(rim.toNonIndexed(), 0.6), 0x8b8f92)];
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2, h = new THREE.CylinderGeometry(0.035, 0.035, 0.02, 8); h.translate(Math.cos(a) * plan.wheel * 0.36, 0.048, Math.sin(a) * plan.wheel * 0.36); parts.push(paintGeo(h, 0x111213)); }
    const wheel = keep(mergeGeometries(parts)!);
    wheel.rotateZ(-Math.PI / 2);
    for (const p of parts) p.dispose();
    const wm = keep(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, metalness: 0.12, side: THREE.DoubleSide }));
    for (const a of plan.axles) for (const q of [1, -1]) {
      const hub = new THREE.Group(), spin = new THREE.Group(), o = new THREE.Mesh(wheel, wm);
      if (q < 0) o.rotation.y = Math.PI;
      o.castShadow = true;
      spin.add(o);
      hub.add(spin);
      hub.position.set(q * (W / 2 - 0.15), plan.wheel, a);
      this.root.add(hub);
      this.wheels.push(spin);
    }

    // Something heavy came down on the roof: it folded towards one side, and one tyre is flat
    if (wreck) for (const o of this.root.children) {
      const g = (o as THREE.Mesh).geometry;
      if (!g || o === under || o.position.lengthSq() > 0) continue;
      const a = g.attributes.position;
      for (let i = 0; i < a.count; i++) {
        const y = a.getY(i);
        if (y <= 0.94) continue;
        const x = a.getX(i), z = a.getZ(i), k = clamp01(0.62 - x * 0.3 + Math.abs(z + 0.25) * 0.22 + Math.sin(x * 7 + z * 5) * 0.035);
        a.setXYZ(i, x + (y - 0.94) * 0.18, 0.94 + (y - 0.94) * k, z);
      }
      g.computeVertexNormals();
    }
  }

  /** Wheels turn with the ground covered; the bar flashes when the crew has it on. */
  public update(dt: number, speed: number, lights: boolean, time: number): void {
    this.turn.roll += (speed * dt) / 0.39;
    for (const w of this.wheels) w.rotation.x = this.turn.roll;
    this.beacons.forEach((m, i) => {
      const k = (time * 1.6 + i * 0.5) % 1;
      m.emissiveIntensity = lights && k < 0.32 && (k * 25) % 2 < 1.3 ? 3.2 : 0.15;
    });
  }

  public dispose(): void { for (const d of this.disposables) d.dispose(); }
}

const _x = new THREE.Vector3(), _y = new THREE.Vector3(), _z = new THREE.Vector3(), _m = new THREE.Matrix4();
/** Puts something on wheels down on uneven ground: it rests on its four corners. */
export function seat(o: THREE.Object3D, x: number, z: number, yaw: number, length: number, width: number, ground: (x: number, z: number) => number): void {
  const s = Math.sin(yaw), c = Math.cos(yaw), l = length * 0.32, w = width * 0.4;
  const at = (f: number, r: number): number => ground(x + s * f + c * r, z + c * f - s * r);
  const fl = at(l, w), fr = at(l, -w), bl = at(-l, w), br = at(-l, -w);
  _z.set(s * 2 * l, (fl + fr - bl - br) / 2, c * 2 * l).normalize();
  _x.set(c * 2 * w, (fl + bl - fr - br) / 2, -s * 2 * w).normalize();
  _y.crossVectors(_z, _x).normalize();
  _x.crossVectors(_y, _z);
  o.position.set(x, (fl + fr + bl + br) / 4 + 0.01, z);
  o.quaternion.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}

/** The two back doors of the van. */
function seamBox(bits: THREE.BufferGeometry[], W: number): void {
  for (const [w, h, x, y] of [[0.012, 1.85, 0, 1.55], [W * 0.78, 0.012, 0, 2.45], [0.012, 1.85, W * 0.39, 1.55], [0.012, 1.85, -W * 0.39, 1.55]]) {
    const g = new THREE.BoxGeometry(w, h, 0.012);
    g.translate(x, y, -2.955);
    bits.push(paintGeo(g, 0x2b2e31));
  }
}
