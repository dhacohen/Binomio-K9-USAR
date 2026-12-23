import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { clothMaterial, folds } from './gear';
import { blend, box, capsule, ellipsoid, Field, limb, meshField, P3, smax, smin, tint } from './sdfMesh';
import { createContactShadowTexture } from './textures';
import { UsarMemberRole } from './types';

export interface UsarNpcHandle {
  group: THREE.Group;
  role: UsarMemberRole['role'];
  /** Breathing, weight shifts, looking around and small working gestures. */
  update: (time: number) => void;
  dispose: () => void;
}

/**
 * USAR team members at real human proportions (1.76 m). Trousers, jacket, vest, boots, gloves and head are
 * separate garments modelled as continuous volumes with folds, so seams and overlaps read like clothing.
 */

export type Pose = 'tablet' | 'radio' | 'hip' | 'carry' | 'relaxed' | 'crew';

const POSE_BY_ROLE: Record<UsarMemberRole['role'], Pose> = {
  ic: 'radio', rescue: 'hip', medical: 'relaxed', engineer: 'tablet', acoustic: 'carry', logistics: 'tablet',
} as Record<UsarMemberRole['role'], Pose>;

interface ArmPose { elbow: P3; wrist: P3; curl: number; palm: P3 }

const SHOULDER: P3 = [0.182, 1.425, -0.012];

/** Joint targets for one arm on the +x side; the other side mirrors x. */
const ARMS: Record<string, ArmPose> = {
  down: { elbow: [0.255, 1.145, -0.035], wrist: [0.262, 0.9, 0.05], curl: 0.55, palm: [-0.15, -1, 0.22] },
  hip: { elbow: [0.385, 1.2, -0.115], wrist: [0.21, 1.03, -0.01], curl: 0.75, palm: [-0.75, -0.5, 0.35] },
  hold: { elbow: [0.25, 1.165, 0.02], wrist: [0.12, 1.16, 0.255], curl: 0.7, palm: [-0.62, 0.02, 0.75] },
  chest: { elbow: [0.262, 1.16, 0.04], wrist: [0.135, 1.315, 0.205], curl: 0.95, palm: [-0.55, 0.62, 0.3] },
  carry: { elbow: [0.262, 1.14, -0.03], wrist: [0.285, 0.885, 0.0], curl: 1, palm: [0, -1, 0.05] },
};

interface PoseSpec { left: string; right: string }
const POSES: Record<Pose, PoseSpec> = {
  tablet: { left: 'hold', right: 'hold' },
  radio: { left: 'chest', right: 'down' },
  hip: { left: 'hip', right: 'hip' },
  carry: { left: 'down', right: 'carry' },
  relaxed: { left: 'down', right: 'hip' },
  crew: { left: 'down', right: 'down' },
};

const mirror = (p: P3, s: number): P3 => [p[0] * s, p[1], p[2]];

function gloveField(w: P3, a: ArmPose, s: number): Field {
  const d = new THREE.Vector3(a.palm[0] * s, a.palm[1], a.palm[2]).normalize();
  const fore = new THREE.Vector3(w[0] - a.elbow[0] * s, w[1] - a.elbow[1], w[2] - a.elbow[2]).normalize();
  // Width of the hand runs front to back when the arm hangs
  const wide = new THREE.Vector3(0, 0, 1).addScaledVector(d, -d.z);
  if (wide.lengthSq() < 0.2) wide.set(0, 1, 0).addScaledVector(d, -d.y);
  wide.normalize();
  const inn = new THREE.Vector3().crossVectors(d, wide);
  if (inn.x * s > 0) inn.negate();
  const P = (along: number, across: number, inward: number): P3 => [
    w[0] + d.x * along + wide.x * across + inn.x * inward, w[1] + d.y * along + wide.y * across + inn.y * inward, w[2] + d.z * along + wide.z * across + inn.z * inward,
  ];
  const parts: Field[] = [
    capsule([w[0] - fore.x * 0.05, w[1] - fore.y * 0.05, w[2] - fore.z * 0.05], w, 0.037, 0.031),
    limb(0.012, [P(0.01, 0, 0), P(0.045, 0.012, 0), P(0.082, 0.014, 0.003)], [0.029, 0.029, 0.026]),
    limb(0.012, [P(0.03, -0.012, 0), P(0.08, -0.016, 0.003)], [0.026, 0.024]),
  ];
  const c = a.curl;
  for (let i = 0; i < 4; i++) {
    const y = 0.034 - i * 0.0205, l = [0.03, 0.033, 0.031, 0.025][i];
    const k = P(0.09, y, 0.003);
    const m = P(0.09 + l * Math.cos(c * 0.8), y, 0.003 + l * Math.sin(c * 0.8));
    const t = P(0.09 + l * Math.cos(c * 0.8) + l * 0.85 * Math.cos(c * 1.9), y * 0.94, 0.003 + l * Math.sin(c * 0.8) + l * 0.85 * Math.sin(c * 1.9));
    parts.push(limb(0.003, [k, m, t], [0.0115, 0.0108, 0.0092]));
  }
  parts.push(limb(0.004, [P(0.028, 0.03, 0.008), P(0.058, 0.05, 0.018), P(0.082, 0.046, 0.032)], [0.0155, 0.0128, 0.0105]));
  return blend(0.007, ...parts);
}

function torsoField(): Field {
  const f = blend(
    0.09,
    ellipsoid([0, 1.29, -0.005], [0.172, 0.215, 0.116]),
    ellipsoid([0, 1.06, 0], [0.156, 0.16, 0.112]),
    capsule([-0.135, 1.425, -0.018], [0.135, 1.425, -0.018], 0.068, 0.068),
    ellipsoid([0, 1.35, 0.045], [0.14, 0.1, 0.07])
  );
  return blend(0.04, f, capsule([0, 1.44, -0.012], [0, 1.52, 0.004], 0.078, 0.069));
}

interface Meshes { cloth: THREE.BufferGeometry; vest: THREE.BufferGeometry; hard: THREE.BufferGeometry }
const bodyCache = new Map<string, Meshes>();

const NAVY = 0x2f3d50, BOOT = 0x2b231c, GLOVE = 0x4a463c, HARD = 0x1b1d20;

export function buildBody(pose: Pose, step: number): Meshes {
  const key = `${pose}-${step}`;
  const hit = bodyCache.get(key);
  if (hit) return hit;
  const cloth: THREE.BufferGeometry[] = [];
  const hard: THREE.BufferGeometry[] = [];

  // Trousers: weight on the left leg, right knee relaxed, bloused over the boots
  const legs: Field[] = [];
  const kneePads: Field[] = [];
  const boots: Field[] = [];
  for (const s of [-1, 1]) {
    const bent = s > 0 && pose !== 'crew' ? 1 : 0;
    const hip: P3 = [s * 0.088, 0.93, -0.005], knee: P3 = [s * (0.108 + bent * 0.02), 0.5, 0.022 + bent * 0.05], ank: P3 = [s * (0.118 + bent * 0.03), 0.13, -0.026 + bent * 0.012];
    legs.push(limb(0.05, [hip, [s * 0.103, 0.72, 0.012 + bent * 0.02], knee, [(knee[0] + ank[0]) / 2, 0.33, -0.018 + bent * 0.02], ank], [0.1, 0.092, 0.075, 0.076, 0.064]));
    legs.push(box([s * 0.186, 0.69, 0.006], [0.02, 0.085, 0.072], 0.012));
    kneePads.push(ellipsoid([knee[0], knee[1] - 0.005, knee[2] + 0.044], [0.055, 0.08, 0.036]));
    const toe = 0.12 + s * 0.02;
    const foot = blend(
      0.035,
      capsule([ank[0], 0.17, ank[2]], [ank[0], 0.075, ank[2] + 0.006], 0.05, 0.047),
      ellipsoid([ank[0] + s * 0.012, 0.052, ank[2] + toe], [0.05, 0.043, 0.075]),
      capsule([ank[0], 0.05, ank[2] - 0.018], [ank[0] + s * 0.008, 0.045, ank[2] + 0.1], 0.043, 0.042)
    );
    const sole = blend(0.02, box([ank[0] + s * 0.008, 0.017, ank[2] + 0.11], [0.05, 0.02, 0.086], 0.018), box([ank[0], 0.017, ank[2] - 0.01], [0.042, 0.02, 0.05], 0.018));
    boots.push((x, y, z) => smax(smin(foot(x, y, z) + Math.max(0, Math.sin(y * 210)) * 0.0016 * (z > ank[2] + 0.02 ? 1 : 0), sole(x, y, z), 0.003), -y, 0.002));
  }
  const pelvis = ellipsoid([0, 0.965, -0.008], [0.165, 0.12, 0.122]);
  const trousers = folds((x, y, z) => Math.max(blend(0.045, pelvis, ...legs)(x, y, z), 0.105 - y), 0.0068, [
    [[-0.108, 0.5, 0.0], 0.09], [[0.128, 0.5, 0.05], 0.1], [[-0.12, 0.17, -0.02], 0.07], [[0.15, 0.17, 0], 0.07], [[0, 0.87, 0.06], 0.09],
  ]);
  cloth.push(tint(meshField(trousers, [-0.26, 0.09, -0.16], [0.26, 1.1, 0.18], step), NAVY));
  cloth.push(tint(meshField(blend(0, ...boots), [-0.26, -0.01, -0.12], [0.26, 0.24, 0.24], step * 0.8), (_x, y, _z, o) => o.setHex(y < 0.036 ? 0x141210 : BOOT)));
  hard.push(tint(meshField(blend(0, ...kneePads), [-0.22, 0.38, -0.02], [0.24, 0.62, 0.16], step * 0.8), HARD));

  // Jacket with posed sleeves
  const torso = torsoField();
  const spec = POSES[pose];
  const sleeves: Field[] = [], gloves: Array<{ f: Field; w: P3 }> = [], creases: Array<[P3, number]> = [];
  for (const s of [-1, 1]) {
    const a = ARMS[s > 0 ? spec.right : spec.left];
    const sh = mirror(SHOULDER, s), el = mirror(a.elbow, s), wr = mirror(a.wrist, s);
    sleeves.push(limb(0.03, [sh, [(sh[0] + el[0]) / 2 + s * 0.006, (sh[1] + el[1]) / 2, (sh[2] + el[2]) / 2], el, wr], [0.071, 0.066, 0.056, 0.042]));
    creases.push([el, 0.075], [sh, 0.09]);
    gloves.push({ f: gloveField(wr, a, s), w: wr });
  }
  const jacketBase: Field = (x, y, z) => smin(smin(torso(x, y, z), smin(sleeves[0](x, y, z), sleeves[1](x, y, z), 0), 0.035), 9, 0);
  const jacket = folds((x, y, z) => Math.max(jacketBase(x, y, z), 0.93 - y, y - 1.545 + Math.max(0, z) * 0.35), 0.0066, [...creases, [[0, 1.0, 0.05], 0.12]]);
  cloth.push(tint(meshField(jacket, [-0.46, 0.86, -0.2], [0.46, 1.58, 0.36], step), NAVY));
  for (const g of gloves) {
    cloth.push(tint(meshField(g.f, [g.w[0] - 0.2, g.w[1] - 0.2, g.w[2] - 0.12], [g.w[0] + 0.2, g.w[1] + 0.19, g.w[2] + 0.2], 0.0092), GLOVE));
  }
  // Neck gaiter
  cloth.push(tint(meshField(folds(capsule([0, 1.47, -0.004], [0, 1.545, 0.01], 0.071, 0.064), 0.003, [[[0, 1.5, 0.05], 0.1]]), [-0.1, 1.4, -0.1], [0.1, 1.63, 0.1], step * 0.7), 0x20252b));

  // Rescue vest worn over the jacket: open sides at the arms, deep neck, pockets that stand proud
  const pockets = blend(
    0.004,
    box([-0.09, 1.12, 0.128], [0.055, 0.058, 0.02], 0.01), box([0.09, 1.12, 0.128], [0.055, 0.058, 0.02], 0.01),
    box([0.092, 1.335, 0.125], [0.042, 0.055, 0.016], 0.008), box([-0.092, 1.32, 0.13], [0.03, 0.06, 0.02], 0.008)
  );
  const vestF: Field = (x, y, z) => {
    let d = torso(x, y, z) - 0.019 + Math.sin(y * 41 + x * 13 + z * 20) * 0.0016;
    d = smin(d, pockets(x, y, z), 0.006);
    d = smax(d, 1.0 - y, 0.008);
    d = smax(d, y - 1.485, 0.008);
    // Neck opening and arm holes
    d = smax(d, 0.098 - Math.hypot(x, (y - 1.55) * 0.75 + Math.max(0, z) * 0.15), 0.008);
    for (const s of [-1, 1]) d = smax(d, 0.088 - Math.hypot((x - s * 0.225) * 1.25, (y - 1.4) * 0.72), 0.008);
    return d;
  };
  const vest = meshField(vestF, [-0.24, 0.96, -0.2], [0.24, 1.52, 0.2], step * 0.85);
  tint(vest, 0xffffff);

  // Belt, radio and pouches
  const beltF: Field = (x, y, z) => smax(blend(0.045, pelvis, torso)(x, y, z) - 0.016, Math.abs(y - 0.985) - 0.024, 0.004);
  hard.push(tint(meshField(beltF, [-0.22, 0.93, -0.18], [0.22, 1.04, 0.18], step * 0.75), HARD));
  hard.push(tint(meshField(blend(0, box([-0.196, 0.93, 0.01], [0.03, 0.065, 0.045], 0.012), box([0.12, 0.945, -0.125], [0.05, 0.05, 0.03], 0.012)), [-0.26, 0.84, -0.2], [0.2, 1.02, 0.1], step * 0.75), 0x24272a));
  const m: Meshes = { cloth: mergeAll(cloth), vest, hard: mergeAll(hard) };
  bodyCache.set(key, m);
  return m;
}

function mergeAll(gs: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeGeometries(gs)!;
  gs.forEach((x) => x.dispose());
  return g;
}

interface HeadMeshes { skin: THREE.BufferGeometry; helmet: THREE.BufferGeometry; hard: THREE.BufferGeometry; strap: THREE.BufferGeometry; eyes: THREE.BufferGeometry }
let headCache: HeadMeshes | null = null;

/** Head in its own space: origin at the base of the skull, looking along +z. */
export function buildHead(step: number): HeadMeshes {
  if (headCache) return headCache;
  const face = blend(
    0.03,
    ellipsoid([0, 0.112, -0.012], [0.074, 0.092, 0.092]),
    ellipsoid([0, 0.058, 0.022], [0.056, 0.062, 0.062]),
    ellipsoid([0, 0.014, 0.05], [0.027, 0.02, 0.026])
  );
  const nose = limb(0.008, [[0, 0.098, 0.079], [0, 0.066, 0.098]], [0.0085, 0.0115]);
  const nostrils = blend(0.004, ellipsoid([-0.011, 0.062, 0.088], [0.0075, 0.0065, 0.01]), ellipsoid([0.011, 0.062, 0.088], [0.0075, 0.0065, 0.01]));
  const brow = capsule([-0.036, 0.112, 0.071], [0.036, 0.112, 0.071], 0.0085, 0.0085);
  const cheeks = blend(0.01, ellipsoid([-0.038, 0.072, 0.056], [0.02, 0.016, 0.018]), ellipsoid([0.038, 0.072, 0.056], [0.02, 0.016, 0.018]));
  const lips = blend(0.003, capsule([-0.018, 0.0395, 0.079], [0.018, 0.0395, 0.079], 0.0052, 0.0052), capsule([-0.015, 0.0315, 0.0785], [0.015, 0.0315, 0.0785], 0.0056, 0.0056));
  const ears = blend(0, ...[-1, 1].map((s) => (x: number, y: number, z: number) => smax(ellipsoid([s * 0.081, 0.083, -0.008], [0.012, 0.032, 0.02], 0.2)(x, y, z), -ellipsoid([s * 0.092, 0.086, -0.004], [0.011, 0.02, 0.012], 0.2)(x, y, z), 0.004)));
  const neck = capsule([0, -0.034, -0.012], [0, 0.04, -0.016], 0.055, 0.054);
  const skinF: Field = (x, y, z) => {
    let d = smin(face(x, y, z), brow(x, y, z), 0.018);
    d = smin(d, cheeks(x, y, z), 0.022);
    // Eye sockets
    for (const s of [-1, 1]) d = smax(d, -ellipsoid([s * 0.031, 0.094, 0.084], [0.017, 0.0105, 0.0125])(x, y, z), 0.011);
    d = smin(d, nose(x, y, z), 0.011);
    d = smin(d, nostrils(x, y, z), 0.006);
    d = smin(d, lips(x, y, z), 0.006);
    d = smin(d, ears(x, y, z), 0.006);
    return smin(d, neck(x, y, z), 0.03);
  };
  const skin = tint(meshField(skinF, [-0.11, -0.1, -0.12], [0.11, 0.22, 0.12], step), (x, y, z, o) => {
    o.setRGB(1, 1, 1);
    const g = (cx: number, cy: number, rx: number, ry: number) => Math.exp(-(((Math.abs(x) - cx) / rx) ** 2) - ((y - cy) / ry) ** 2);
    if (z > 0.02) {
      const lip = g(0, 0.0355, 0.02, 0.0085);
      const eye = g(0.031, 0.094, 0.018, 0.011);
      const br = g(0.031, 0.1155, 0.018, 0.0042);
      const beard = Math.min(1, Math.exp(-(((y - 0.024) / 0.026) ** 2)) + 0.4 * g(0, 0.051, 0.022, 0.007)) * (1 - lip);
      const ck = g(0.042, 0.066, 0.02, 0.018);
      o.setRGB(1 - lip * 0.24 - eye * 0.3 - beard * 0.22 + ck * 0.03, 1 - lip * 0.45 - eye * 0.36 - beard * 0.2 - ck * 0.1, 1 - lip * 0.42 - eye * 0.34 - beard * 0.14 - ck * 0.08);
      o.multiplyScalar(1 - br * 0.72);
    }
    if (y < 0.0) o.multiplyScalar(0.82);
    // Short hair at the temples and nape, below the helmet
    const line = 0.05 + Math.max(0, z + 0.015) * 1.9;
    const hair = THREE.MathUtils.smoothstep(y, line - 0.012, line + 0.006) * (1 - THREE.MathUtils.smoothstep(z, 0.022, 0.034)) * (Math.abs(x) > 0.078 && z > -0.03 ? 0 : 1);
    if (hair > 0) { const n = 0.5 + 0.5 * Math.sin(x * 900 + z * 700) * Math.sin(y * 800); o.lerp(new THREE.Color(0.07 + n * 0.05, 0.05 + n * 0.04, 0.045 + n * 0.03), hair * 0.92); }
  });
  const eyes: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const e = new THREE.SphereGeometry(0.0122, 14, 12);
    e.deleteAttribute('uv');
    e.translate(s * 0.031, 0.0935, 0.0655);
    eyes.push(tint(e, (x, y, _z, o) => {
      const r = Math.hypot(x - s * 0.031, y - 0.0935);
      o.setHex(r < 0.0024 ? 0x050505 : r < 0.0056 ? 0x3d2a1c : 0xcfc6bb);
      if (y > 0.0985) o.setHex(0x2a1d16);
    }));
  }

  // Climbing-style rescue helmet: smooth shell, short brim, ridges and vents
  const shell = ellipsoid([0, 0.118, -0.012], [0.106, 0.112, 0.128]);
  const inside = ellipsoid([0, 0.112, -0.012], [0.095, 0.1, 0.116]);
  const brim = smaxField(ellipsoid([0, 0.13, 0.03], [0.098, 0.022, 0.125]), (_x, y) => y - 0.142, 0.006);
  const ridge = blend(0.004, ...[-0.034, 0, 0.034].map((x) => capsule([x, 0.222 - Math.abs(x) * 0.18, 0.045], [x, 0.215 - Math.abs(x) * 0.18, -0.07], 0.0085, 0.0085)));
  const helmF: Field = (x, y, z) => {
    const cutY = 0.128 - Math.max(0, -z) * 0.32;
    let d = smax(shell(x, y, z), cutY - y, 0.004);
    d = smin(d, brim(x, y, z), 0.01);
    d = smin(d, ridge(x, y, z), 0.016);
    for (const s of [-1, 1]) for (const k of [0, 1]) d = smax(d, -ellipsoid([s * 0.083, 0.182 - k * 0.002, -0.022 - k * 0.042], [0.02, 0.0055, 0.014])(x, y, z), 0.003);
    return smax(d, -inside(x, y, z), 0.002);
  };
  const helmet = tint(meshField(helmF, [-0.13, 0.05, -0.17], [0.13, 0.26, 0.19], step), 0xffffff);

  // Goggles pushed up on the shell, headlamp, strap, ear defenders with boom microphone
  const gog = smaxField(ellipsoid([0, 0.168, 0.094], [0.074, 0.03, 0.03], -0.45), (x, y, z) => -shell(x, y, z) - 0.004, 0.003);
  const lampB = box([0, 0.198, 0.092], [0.024, 0.017, 0.016], 0.006, 0, -0.5);
  const cups = blend(0, ellipsoid([-0.094, 0.084, -0.008], [0.017, 0.037, 0.029]), ellipsoid([0.094, 0.084, -0.008], [0.017, 0.037, 0.029]));
  const boom = limb(0, [[-0.1, 0.066, 0.004], [-0.077, 0.04, 0.062], [-0.03, 0.033, 0.095]], [0.0032, 0.0028, 0.0065]);
  const hard = tint(meshField(blend(0, gog, lampB, cups, boom), [-0.13, 0.01, -0.06], [0.13, 0.24, 0.15], step * 0.9), (x, y, z, o) => {
    o.setHex(0x1a1c1f);
    if (Math.abs(x) < 0.062 && Math.abs(y - 0.168) < 0.02 && z > 0.1) o.setHex(0x2d3a40);
    if (Math.hypot(x, y - 0.2) < 0.012 && z > 0.1) o.setHex(0xe8e4d2);
  });
  const strapF: Field = (x, y, z) => {
    const s = Math.min(capsule([0.079, 0.125, 0.018], [0.058, 0.018, 0.03], 0.0052, 0.0052)(Math.abs(x), y, z), capsule([0.082, 0.12, -0.045], [0.058, 0.018, 0.03], 0.0048, 0.0048)(Math.abs(x), y, z));
    return Math.min(s, capsule([-0.056, 0.016, 0.03], [0, -0.012, 0.042], 0.0052, 0.0052)(-Math.abs(x), y, z));
  };
  const strap = tint(meshField(strapF, [-0.1, -0.03, -0.07], [0.1, 0.15, 0.06], step), 0x232528);
  headCache = { skin, helmet, hard, strap, eyes: mergeAll(eyes) };
  return headCache;
}

function smaxField(a: Field, b: Field, k: number): Field {
  return (x, y, z) => smax(a(x, y, z), b(x, y, z), k);
}

/** Front and back of the vest: reflective bands, zip, stitched pockets, patch and team lettering. */
export function vestArt(color: number, back: string): THREE.CanvasTexture {
  const W = 1024, H = 512;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const base = new THREE.Color(color).multiplyScalar(0.88);
  g.fillStyle = `#${base.getHexString()}`;
  g.fillRect(0, 0, W, H);
  // x: 512 px across 0.5 m per side, y: 512 px over 0.56 m
  const X = (m: number) => (m + 0.25) * 1024, Y = (m: number) => ((1.52 - m) / 0.56) * H;
  let s = 41;
  const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  for (const o of [0, 512]) {
    for (let i = 0; i < 90; i++) {
      g.fillStyle = r() > 0.55 ? 'rgba(255,240,215,0.05)' : 'rgba(40,24,10,0.09)';
      const q = 14 + r() * 70;
      g.beginPath();
      g.ellipse(o + r() * 512, r() * H, q, q * 0.6, r() * 3, 0, 7);
      g.fill();
    }
    const band = (y: number) => {
      g.fillStyle = '#c9d23a';
      g.fillRect(o, Y(y + 0.036), 512, Y(y - 0.036) - Y(y + 0.036));
      g.fillStyle = '#d5dade';
      g.fillRect(o, Y(y + 0.024), 512, Y(y - 0.024) - Y(y + 0.024));
      g.fillStyle = 'rgba(120,128,134,0.28)';
      for (let x = 0; x < 512; x += 6) g.fillRect(o + x, Y(y + 0.024), 2, Y(y - 0.024) - Y(y + 0.024));
    };
    band(1.045);
    band(1.225);
    for (const x of [-0.118, 0.118]) {
      g.fillStyle = '#c9d23a';
      g.fillRect(o + X(x - 0.03), 0, 61, Y(1.262));
      g.fillStyle = '#d5dade';
      g.fillRect(o + X(x - 0.02), 0, 41, Y(1.262));
    }
    g.fillStyle = 'rgba(20,14,8,0.35)';
    g.fillRect(o, Y(1.0) - 6, 512, 8);
  }
  // Front: zip and pocket stitching
  g.fillStyle = 'rgba(18,18,20,0.85)';
  g.fillRect(X(0) - 4, 0, 8, H);
  g.fillStyle = 'rgba(190,190,190,0.5)';
  for (let y = 0; y < H; y += 6) g.fillRect(X(0) - 2, y, 4, 2);
  g.strokeStyle = 'rgba(30,20,10,0.6)';
  g.lineWidth = 2.5;
  for (const [x, y, w, h] of [[-0.09, 1.12, 0.11, 0.116], [0.09, 1.12, 0.11, 0.116], [0.092, 1.335, 0.084, 0.11]]) {
    g.strokeRect(X(x - w / 2), Y(y + h / 2), w * 1024, (h / 0.56) * H);
    g.fillStyle = 'rgba(20,12,6,0.2)';
    g.fillRect(X(x - w / 2), Y(y + h / 2), w * 1024, 34);
  }
  g.fillStyle = '#16181b';
  g.fillRect(X(-0.128), Y(1.385), 72, 118);
  // Back lettering
  g.fillStyle = '#eceff0';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 92px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  g.fillText('USAR', 512 + 256, Y(1.345));
  g.font = '600 34px "Barlow Condensed", "Arial Narrow", Arial, sans-serif';
  g.fillText(back, 512 + 256, Y(1.135));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

const BACK_LABEL: Record<string, string> = {
  ic: 'OPERACIONES', rescue: 'RESCATE', medical: 'MEDICO', engineer: 'ESTRUCTURAS', acoustic: 'BUSQUEDA', logistics: 'LOGISTICA',
};
export const SKINS = [0xd2a07e, 0xb98260, 0xe0b496, 0x96684a];

export function buildUsarTeamNpc(
  spec: UsarMemberRole,
  position: [number, number, number],
  baseYaw: number,
  phaseOffset: number,
  detail = 1
): UsarNpcHandle {
  const group = new THREE.Group();
  group.position.set(...position);
  group.rotation.y = baseYaw;
  const height = 0.965 + ((spec.id.charCodeAt(0) * 7 + spec.id.charCodeAt(spec.id.length - 1) * 13) % 10) * 0.009;
  group.scale.set(height * 1.01, height, height * 1.01);
  const disposables: Array<{ dispose: () => void }> = [];

  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.0, 0.85);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5 });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.02;
  group.add(shadow);

  const pose = POSE_BY_ROLE[spec.role] ?? 'relaxed';
  const step = 0.0165 / detail;
  const body = buildBody(pose, step);
  const art = vestArt(spec.vestColor, BACK_LABEL[spec.role] ?? 'RESCATE');
  const clothMat = clothMaterial({ scale: 8, bump: 0.8, dust: 0.17 });
  const vestMat = clothMaterial({ scale: 10, bump: 0.6, dust: 0.16, roughness: 0.8, decal: { map: art, rect: [-0.25, 0.96, 0.5, 0.56] } });
  const hardMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.12 });
  const upper = new THREE.Group();
  const mesh = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => {
    const x = new THREE.Mesh(g, m);
    x.castShadow = true;
    x.receiveShadow = true;
    to.add(x);
    return x;
  };
  mesh(body.cloth, clothMat, upper);
  mesh(body.vest, vestMat, upper);
  mesh(body.hard, hardMat, upper);
  group.add(upper);

  const head = buildHead(0.0062 / detail);
  const headGroup = new THREE.Group();
  headGroup.position.set(0, 1.545, 0.006);
  const skinTone = SKINS[(spec.id.charCodeAt(0) + spec.id.charCodeAt(spec.id.length - 1)) % SKINS.length];
  const skinMat = new THREE.MeshStandardMaterial({ color: skinTone, vertexColors: true, roughness: 0.62 });
  const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });
  const helmetMat = new THREE.MeshPhysicalMaterial({ color: spec.helmetColor, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 });
  helmetMat.color.multiplyScalar(0.82);
  mesh(head.skin, skinMat, headGroup);
  mesh(head.eyes, eyeMat, headGroup).castShadow = false;
  mesh(head.helmet, helmetMat, headGroup);
  mesh(head.hard, hardMat, headGroup);
  mesh(head.strap, hardMat, headGroup);
  upper.add(headGroup);
  disposables.push(shadowTex, shadowGeo, shadowMat, art, clothMat, vestMat, hardMat, skinMat, eyeMat, helmetMat);

  // What each specialist is holding or carrying
  const prop = (f: Field, lo: P3, hi: P3, col: number | ((x: number, y: number, z: number, o: THREE.Color) => void), st = 0.008) => {
    const g = tint(meshField(f, lo, hi, st), col);
    disposables.push(g);
    return mesh(g, hardMat, upper);
  };
  if (pose === 'tablet') {
    prop(box([0, 1.185, 0.36], [0.125, 0.009, 0.088], 0.006, 0, 0.5), [-0.15, 1.1, 0.25], [0.15, 1.28, 0.47], 0x1c1f22, 0.007);
    const scrGeo = new THREE.PlaneGeometry(0.225, 0.15);
    const scrMat = new THREE.MeshStandardMaterial({ color: 0x0b1a22, emissive: 0x3f86a6, emissiveIntensity: 0.5, roughness: 0.2 });
    const scr = new THREE.Mesh(scrGeo, scrMat);
    scr.position.set(0, 1.194, 0.355);
    scr.rotation.x = -Math.PI / 2 + 0.5;
    upper.add(scr);
    disposables.push(scrGeo, scrMat);
  } else if (pose === 'radio') {
    prop(blend(0, box([-0.09, 1.405, 0.235], [0.028, 0.06, 0.017], 0.007), capsule([-0.108, 1.46, 0.235], [-0.11, 1.6, 0.235], 0.0065, 0.0045)), [-0.15, 1.33, 0.2], [-0.04, 1.62, 0.27], 0x15171a, 0.006);
  } else if (pose === 'carry') {
    prop(blend(0.004, box([0.295, 0.64, 0.0], [0.09, 0.12, 0.17], 0.02), limb(0.01, [[0.295, 0.755, -0.07], [0.295, 0.8, -0.05], [0.295, 0.8, 0.05], [0.295, 0.755, 0.07]], [0.011, 0.011, 0.011, 0.011])), [0.18, 0.48, -0.2], [0.42, 0.84, 0.2], (_x, y, _z, o) => o.setHex(Math.abs(y - 0.68) < 0.008 ? 0x111111 : y > 0.765 ? 0x17181a : 0xb8860f), 0.01);
  }
  if (spec.role === 'medical') {
    const pack = blend(0.02, box([0, 1.25, -0.215], [0.155, 0.225, 0.085], 0.05), box([0, 1.16, -0.305], [0.11, 0.1, 0.03], 0.025));
    prop((x, y, z) => pack(x, y, z) + Math.sin(y * 60 + x * 20) * 0.0015, [-0.2, 0.98, -0.37], [0.2, 1.52, -0.1], (x, y, z, o) => {
      const cross = z < -0.29 && y > 1.29 && y < 1.41 && ((Math.abs(x) < 0.018) || (Math.abs(y - 1.35) < 0.018 && Math.abs(x) < 0.055));
      o.setHex(cross ? 0xe8e8e6 : 0x8f1d1a);
    }, 0.009);
  }

  // Bounds: nothing here moves far
  return {
    group,
    role: spec.role,
    update: (time: number) => {
      const t = time + phaseOffset;
      const breath = Math.sin(t * 1.35);
      upper.scale.set(1 + breath * 0.0022, 1 + breath * 0.0014, 1 + breath * 0.004);
      upper.rotation.z = Math.sin(t * 0.31) * 0.008;
      upper.rotation.x = Math.sin(t * 0.23 + 1) * 0.006;
      // Look around: hold a direction, then turn to the next one
      const look = (k: number) => Math.sin(k * 12.9898 + phaseOffset * 7.1) * 0.75;
      const seg = t / 4.2, k = Math.floor(seg), f = Math.min(1, (seg - k) * 5);
      const e = f * f * (3 - 2 * f);
      const reading = pose === 'tablet' && k % 3 !== 0;
      const prevReading = pose === 'tablet' && (k - 1) % 3 !== 0;
      headGroup.rotation.y = THREE.MathUtils.lerp(prevReading ? 0 : look(k - 1), reading ? 0 : look(k), e);
      headGroup.rotation.x = THREE.MathUtils.lerp(prevReading ? 0.52 : 0.06, reading ? 0.52 : 0.06, e) + breath * 0.006;
    },
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}

interface SurvivorMeshes { shirt: THREE.BufferGeometry; trousers: THREE.BufferGeometry; skin: THREE.BufferGeometry; hair: THREE.BufferGeometry; eyes: THREE.BufferGeometry; shoes: THREE.BufferGeometry }
let survivorCache: SurvivorMeshes | null = null;

function bareHand(w: P3, dir: P3, up: P3): Field {
  const d = new THREE.Vector3(...dir).normalize(), n = new THREE.Vector3(...up);
  n.addScaledVector(d, -n.dot(d)).normalize();
  const a = new THREE.Vector3().crossVectors(d, n);
  const P = (f: number, s: number, h: number): P3 => [w[0] + d.x * f + a.x * s + n.x * h, w[1] + d.y * f + a.y * s + n.y * h, w[2] + d.z * f + a.z * s + n.z * h];
  const parts: Field[] = [limb(0.01, [P(-0.06, 0, 0), P(0, 0, 0), P(0.045, 0, 0)], [0.029, 0.023, 0.025]), capsule(P(0.03, -0.018, 0), P(0.075, -0.02, 0), 0.018, 0.0145), capsule(P(0.03, 0.018, 0), P(0.075, 0.02, 0), 0.018, 0.0145)];
  for (let i = 0; i < 4; i++) {
    const s = 0.03 - i * 0.02;
    parts.push(limb(0.003, [P(0.08, s, 0), P(0.112, s, -0.008), P(0.13, s * 0.95, -0.03)], [0.0098, 0.0092, 0.0078]));
  }
  parts.push(limb(0.004, [P(0.02, 0.026, -0.004), P(0.055, 0.047, -0.014), P(0.08, 0.044, -0.03)], [0.013, 0.0108, 0.009]));
  return blend(0.007, ...parts);
}

/** A trapped person lying propped against the rubble, one hand holding up a phone. */
function buildSurvivorMeshes(): SurvivorMeshes {
  if (survivorCache) return survivorCache;
  const step = 0.0125;
  const chest = blend(0.08, ellipsoid([-0.29, 0.185, 0], [0.19, 0.115, 0.165]), ellipsoid([-0.02, 0.15, 0], [0.18, 0.105, 0.15]), capsule([-0.41, 0.215, -0.13], [-0.41, 0.225, 0.13], 0.064, 0.064), capsule([-0.42, 0.22, 0], [-0.5, 0.255, 0.01], 0.07, 0.06));
  const wr: P3 = [-0.25, 0.395, 0.4], wl: P3 = [0.0, 0.285, 0.055];
  const arms = [
    limb(0.02, [[-0.41, 0.225, 0.155], [-0.29, 0.17, 0.27], [-0.2, 0.17, 0.36], [-0.232, 0.31, 0.388]], [0.062, 0.054, 0.049, 0.04]),
    limb(0.02, [[-0.41, 0.21, -0.155], [-0.27, 0.25, -0.2], [-0.16, 0.3, -0.16], [-0.045, 0.292, 0.0]], [0.062, 0.054, 0.048, 0.039]),
  ];
  const shirtF = folds((x, y, z) => Math.max(smin(chest(x, y, z), smin(arms[0](x, y, z), arms[1](x, y, z), 0.01), 0.03), x - 0.13), 0.0055, [[[-0.24, 0.18, 0.3], 0.1], [[-0.16, 0.3, -0.16], 0.1], [[0.02, 0.2, 0.05], 0.13]]);
  const shirt = tint(meshField(shirtF, [-0.58, 0.0, -0.3], [0.2, 0.42, 0.5], step), 0xffffff);
  const legs = [
    limb(0.05, [[0.1, 0.13, 0.085], [0.28, 0.27, 0.12], [0.47, 0.385, 0.14], [0.59, 0.24, 0.15], [0.7, 0.1, 0.155]], [0.095, 0.083, 0.066, 0.063, 0.05]),
    limb(0.05, [[0.1, 0.12, -0.085], [0.3, 0.16, -0.11], [0.52, 0.2, -0.12], [0.7, 0.145, -0.1], [0.86, 0.085, -0.08]], [0.095, 0.084, 0.066, 0.063, 0.05]),
  ];
  const troF = folds(blend(0.05, ellipsoid([0.07, 0.14, 0], [0.13, 0.105, 0.155]), ...legs), 0.006, [[[0.47, 0.36, 0.14], 0.1], [[0.52, 0.2, -0.12], 0.1], [[0.12, 0.17, 0.05], 0.12]]);
  const trousers = tint(meshField(troF, [-0.1, -0.02, -0.26], [0.95, 0.5, 0.28], step), 0xffffff);
  const shoes = tint(meshField(blend(0, limb(0.02, [[0.715, 0.085, 0.155], [0.76, 0.05, 0.16], [0.86, 0.075, 0.175]], [0.047, 0.044, 0.038]), limb(0.02, [[0.88, 0.075, -0.078], [0.93, 0.07, -0.07], [0.95, 0.17, -0.05]], [0.047, 0.046, 0.038])), [0.62, -0.02, -0.18], [1.03, 0.25, 0.26], 0.011), 0xffffff);
  const head = buildHead(0.0062);
  // Skull base at the neck, crown toward -x, face turned to the opening
  const up = new THREE.Vector3(-0.78, 0.55, 0.05).normalize();
  const fwd = new THREE.Vector3(0.18, 0.42, 0.9);
  fwd.addScaledVector(up, -fwd.dot(up)).normalize();
  const m = new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, fwd), up, fwd).setPosition(-0.515, 0.262, 0.012);
  const headSkin = head.skin.clone().applyMatrix4(m), eyes = head.eyes.clone().applyMatrix4(m);
  const hands = tint(meshField(blend(0, bareHand(wr, [-0.08, 0.95, 0.12], [0.1, 0.1, -1]), bareHand(wl, [0.62, -0.1, 0.72], [0.1, 1, 0.1])), [-0.4, 0.15, -0.05], [0.18, 0.58, 0.5], 0.0082), 0xffffff);
  const hairF: Field = (x, y, z) => {
    const shell = ellipsoid([0, 0.118, -0.018], [0.083, 0.099, 0.1])(x, y, z) + (Math.sin(x * 160 + z * 60) + Math.sin(y * 130 + x * 90)) * 0.0011;
    return smax(shell, Math.max(0.0, z - 0.0) * 1.3 + 0.085 - y - Math.max(0, -z) * 1.15, 0.006);
  };
  const hair = tint(meshField(hairF, [-0.11, -0.02, -0.14], [0.11, 0.24, 0.12], 0.0075), 0xffffff).applyMatrix4(m);
  survivorCache = { shirt, trousers, skin: mergeAll([headSkin, hands]), hair, eyes, shoes };
  return survivorCache;
}

export function buildSurvivor(seed: number, disposables: Array<{ dispose: () => void }>): THREE.Group {
  const g = new THREE.Group();
  const s = buildSurvivorMeshes();
  const pick = <T>(a: T[], k: number): T => a[Math.abs(Math.floor(seed * 7.3 + k * 3.7)) % a.length];
  const cloth = (c: number) => { const m = clothMaterial({ scale: 9, bump: 0.7, dust: 0.34 }); m.color.setHex(c); return m; };
  const skin = new THREE.MeshStandardMaterial({ color: pick(SKINS, 1), vertexColors: true, roughness: 0.78 });
  // Pulverised concrete settles on skin and hair too
  skin.color.lerp(new THREE.Color(0x9a9082), 0.28);
  const hairM = new THREE.MeshStandardMaterial({ color: new THREE.Color(pick([0x1c1512, 0x2c1e15, 0x4a3524], 2)).lerp(new THREE.Color(0x8d8578), 0.3), vertexColors: true, roughness: 0.95 });
  const eyeM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });
  const parts: Array<[THREE.BufferGeometry, THREE.Material]> = [
    [s.shirt, cloth(pick([0x7f93ab, 0xa8553f, 0x8d8f6a, 0xb7b0a2], 0))], [s.trousers, cloth(pick([0x3c475a, 0x57503f, 0x35373b], 1))],
    [s.shoes, cloth(0x4a4038)], [s.skin, skin], [s.hair, hairM], [s.eyes, eyeM],
  ];
  for (const [geo, mat] of parts) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
    disposables.push(mat);
  }
  const phoneGeo = new THREE.BoxGeometry(0.074, 0.15, 0.009);
  const phoneMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.3 });
  const glowGeo = new THREE.PlaneGeometry(0.066, 0.138);
  const glowMat = new THREE.MeshStandardMaterial({ color: 0xdfeeff, emissive: 0xcfe4ff, emissiveIntensity: 1.1 });
  const phone = new THREE.Mesh(phoneGeo, phoneMat), glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.z = 0.0052;
  phone.add(glow);
  phone.position.set(-0.262, 0.49, 0.386);
  phone.rotation.set(-0.2, 0.15, 0.08);
  g.add(phone);
  disposables.push(phoneGeo, phoneMat, glowGeo, glowMat);
  return g;
}
