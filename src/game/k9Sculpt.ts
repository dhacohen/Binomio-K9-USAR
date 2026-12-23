import * as THREE from 'three';
import { occlude } from './occlusion';
import { BreedSpec } from './types';

/**
 * Anatomical canine sculpting kit.
 *
 * The dog is modelled as one continuous implicit surface (muscle and bone volumes blended
 * together), polygonised once per breed, and returned as a single skinned mesh with:
 *  - smooth skin weights for a 32-bone canine skeleton,
 *  - painted coat colour per vertex (root + guard-hair tip),
 *  - hair length and combing direction per vertex, used by the shell-fur material.
 */

export const BONE_NAMES = [
  'pelvis', 'spine', 'chest', 'neck1', 'neck2', 'head', 'jaw',
  'tail0', 'tail1', 'tail2', 'tail3', 'tail4',
  'scapL', 'humL', 'radL', 'metaL', 'pawL',
  'scapR', 'humR', 'radR', 'metaR', 'pawR',
  'femL', 'tibL', 'mtL', 'hpawL',
  'femR', 'tibR', 'mtR', 'hpawR',
  'earL', 'earR',
] as const;
export type BoneName = (typeof BONE_NAMES)[number];

const BONE_PARENT: Record<BoneName, BoneName | null> = {
  pelvis: null, spine: 'pelvis', chest: 'spine', neck1: 'chest', neck2: 'neck1', head: 'neck2', jaw: 'head',
  tail0: 'pelvis', tail1: 'tail0', tail2: 'tail1', tail3: 'tail2', tail4: 'tail3',
  scapL: 'chest', humL: 'scapL', radL: 'humL', metaL: 'radL', pawL: 'metaL',
  scapR: 'chest', humR: 'scapR', radR: 'humR', metaR: 'radR', pawR: 'metaR',
  femL: 'pelvis', tibL: 'femL', mtL: 'tibL', hpawL: 'mtL',
  femR: 'pelvis', tibR: 'femR', mtR: 'tibR', hpawR: 'mtR',
  earL: 'head', earR: 'head',
};

export function boneParent(n: BoneName): BoneName | null {
  return BONE_PARENT[n];
}

type V3 = [number, number, number];
type Zone = 'torso' | 'neck' | 'foreleg' | 'hindleg' | 'paw' | 'skull' | 'muzzle' | 'jaw' | 'tail' | 'ear';

interface Prim {
  kind: 0 | 1; // 0 = tapered capsule, 1 = ellipsoid
  ax: number; ay: number; az: number;
  bx: number; by: number; bz: number; // capsule end, or ellipsoid radii
  ra: number; rb: number;
  sx: number; // lateral squash (narrow, deep canine volumes)
  cosR: number; sinR: number; // ellipsoid pitch
  k: number; // blend radius with neighbours
  bone: number; // -1 = torso, weights follow the spine
  zone: Zone;
  fur: number;
  comb: V3;
}

export interface CoatMorph {
  body: number; neck: number; breech: number; tail: number; leg: number; feather: number; head: number;
}

export interface BreedMorph {
  headScale: number;
  headWidth: number;
  muzzleDepth: number;
  stop: number;
  flews: number;
  dewlap: number;
  bone: number;
  tuck: number;
  chest: number;
  earLen: number;
  earWidth: number;
  coat: CoatMorph;
}

const MORPHS: Record<string, BreedMorph> = {
  malinois: { headScale: 1.0, headWidth: 0.95, muzzleDepth: 1.0, stop: 0.9, flews: 0, dewlap: 0, bone: 0.98, tuck: 1.0, chest: 1.0, earLen: 0.106, earWidth: 0.064, coat: { body: 0.013, neck: 0.019, breech: 0.022, tail: 0.026, leg: 0.0045, feather: 0, head: 0.004 } },
  gsd: { headScale: 1.05, headWidth: 1.04, muzzleDepth: 1.08, stop: 0.9, flews: 0, dewlap: 0, bone: 1.08, tuck: 0.8, chest: 1.04, earLen: 0.112, earWidth: 0.07, coat: { body: 0.02, neck: 0.03, breech: 0.034, tail: 0.042, leg: 0.006, feather: 0.004, head: 0.005 } },
  labrador: { headScale: 1.04, headWidth: 1.18, muzzleDepth: 1.22, stop: 1.15, flews: 0.45, dewlap: 0.15, bone: 1.16, tuck: 0.35, chest: 1.08, earLen: 0.088, earWidth: 0.068, coat: { body: 0.012, neck: 0.015, breech: 0.014, tail: 0.018, leg: 0.005, feather: 0, head: 0.004 } },
  golden: { headScale: 1.03, headWidth: 1.14, muzzleDepth: 1.16, stop: 1.1, flews: 0.35, dewlap: 0.1, bone: 1.1, tuck: 0.4, chest: 1.06, earLen: 0.092, earWidth: 0.07, coat: { body: 0.028, neck: 0.036, breech: 0.044, tail: 0.055, leg: 0.007, feather: 0.026, head: 0.006 } },
  border_collie: { headScale: 0.96, headWidth: 1.0, muzzleDepth: 0.98, stop: 1.0, flews: 0, dewlap: 0, bone: 0.96, tuck: 0.9, chest: 0.98, earLen: 0.09, earWidth: 0.062, coat: { body: 0.028, neck: 0.04, breech: 0.044, tail: 0.055, leg: 0.007, feather: 0.024, head: 0.006 } },
  bloodhound: { headScale: 1.13, headWidth: 0.92, muzzleDepth: 1.34, stop: 0.65, flews: 1, dewlap: 1, bone: 1.2, tuck: 0.35, chest: 1.06, earLen: 0.17, earWidth: 0.082, coat: { body: 0.006, neck: 0.006, breech: 0.007, tail: 0.008, leg: 0.004, feather: 0, head: 0.003 } },
  brittany: { headScale: 0.94, headWidth: 1.06, muzzleDepth: 1.06, stop: 1.05, flews: 0.2, dewlap: 0, bone: 0.98, tuck: 0.8, chest: 1.0, earLen: 0.082, earWidth: 0.064, coat: { body: 0.013, neck: 0.016, breech: 0.024, tail: 0.028, leg: 0.005, feather: 0.015, head: 0.004 } },
};

export interface CanineSkeletonSpec {
  bind: Record<BoneName, THREE.Vector3>;
  headScale: number;
  muzzle: number; // muzzle length in metres
  eye: THREE.Vector3; // left eye, model space
  nose: THREE.Vector3;
  toeOffsetFront: number;
  withers: number;
}

export interface SculptedDog {
  geometry: THREE.BufferGeometry;
  spec: CanineSkeletonSpec;
  morph: BreedMorph;
  /** Distance to the unclothed skin surface at a model-space point. */
  sdf: (x: number, y: number, z: number) => number;
  /** Same, ignoring the limbs, so webbing passes behind the elbows. */
  sdfTrunk: (x: number, y: number, z: number) => number;
  /** Skin weights at any model-space point, so straps and vest follow the body. */
  weightsAt: (x: number, y: number, z: number) => { idx: number[]; w: number[] };
}

const BI = Object.fromEntries(BONE_NAMES.map((n, i) => [n, i])) as Record<BoneName, number>;

function smooth(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

function hash3(x: number, y: number, z: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(z | 0, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function vnoise(x: number, y: number, z: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const fx = x - xi, fy = y - yi, fz = z - zi;
  const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy), w = fz * fz * (3 - 2 * fz);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(hash3(xi, yi, zi), hash3(xi + 1, yi, zi), u), l(hash3(xi, yi + 1, zi), hash3(xi + 1, yi + 1, zi), u), v),
    l(l(hash3(xi, yi, zi + 1), hash3(xi + 1, yi, zi + 1), u), l(hash3(xi, yi + 1, zi + 1), hash3(xi + 1, yi + 1, zi + 1), u), v),
    w
  );
}

function primDist(p: Prim, x: number, y: number, z: number): number {
  if (p.kind === 1) {
    const dx = x - p.ax;
    const dy0 = y - p.ay;
    const dz0 = z - p.az;
    const dy = dy0 * p.cosR + dz0 * p.sinR;
    const dz = -dy0 * p.sinR + dz0 * p.cosR;
    const ux = dx / p.bx, uy = dy / p.by, uz = dz / p.bz;
    const k0 = Math.sqrt(ux * ux + uy * uy + uz * uz);
    if (k0 < 1e-5) return -Math.min(p.bx, p.by, p.bz);
    const vx = ux / p.bx, vy = uy / p.by, vz = uz / p.bz;
    const k1 = Math.sqrt(vx * vx + vy * vy + vz * vz);
    return (k0 * (k0 - 1)) / k1;
  }
  const abx = p.bx - p.ax, aby = p.by - p.ay, abz = p.bz - p.az;
  const pax = x - p.ax, pay = y - p.ay, paz = z - p.az;
  const ab2 = abx * abx + aby * aby + abz * abz;
  let t = (pax * abx + pay * aby + paz * abz) / (ab2 || 1);
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const dx = (pax - abx * t) / p.sx;
  const dy = pay - aby * t;
  const dz = paz - abz * t;
  const s = p.sx < 1 ? 0.5 + 0.5 * p.sx : 1;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - (p.ra + (p.rb - p.ra) * t)) * s;
}

function blendPrims(list: Prim[], x: number, y: number, z: number): number {
  let d = 1e3;
  for (let i = 0; i < list.length; i++) {
    const p = list[i];
    const di = primDist(p, x, y, z);
    const k = p.k;
    const diff = d - di;
    if (diff > k) d = di;
    else if (diff > -k) {
      const h = (k - Math.abs(diff)) / k;
      d = Math.min(d, di) - h * h * k * 0.25;
    }
  }
  return d;
}

/** Lays out muscle and bone volumes for a breed in a square, standing bind pose. */
function buildAnatomy(breed: BreedSpec, m: BreedMorph) {
  const h = breed.heightScale;
  const l = breed.lengthScale;
  const b = breed.bulkScale;
  const rb = (b * 0.75 + h * 0.25) * 0.98;
  const lb = m.bone * (0.6 + 0.4 * b); // limb bone thickness
  const P = (x: number, y: number, z: number): V3 => [x * (0.55 + 0.45 * b), y * h, z * l];
  const body: Prim[] = [];
  const jaw: Prim[] = [];
  const c = m.coat;

  const cone = (
    out: Prim[], a: V3, e: V3, ra: number, rbb: number, k: number, bone: BoneName | null, zone: Zone, fur: number, comb: V3, sx = 1
  ) => {
    out.push({ kind: 0, ax: a[0], ay: a[1], az: a[2], bx: e[0], by: e[1], bz: e[2], ra, rb: rbb, sx, cosR: 1, sinR: 0, k, bone: bone ? BI[bone] : -1, zone, fur, comb });
  };
  const ell = (
    out: Prim[], ce: V3, r: V3, k: number, bone: BoneName | null, zone: Zone, fur: number, comb: V3, pitch = 0
  ) => {
    out.push({ kind: 1, ax: ce[0], ay: ce[1], az: ce[2], bx: r[0], by: r[1], bz: r[2], ra: 0, rb: 0, sx: 1, cosR: Math.cos(pitch), sinR: Math.sin(pitch), k, bone: bone ? BI[bone] : -1, zone, fur, comb });
  };

  const back: V3 = [0, -0.12, -1];
  const down: V3 = [0, -1, -0.25];

  // --- Trunk: ribcage, brisket, withers, loin, tuck-up and croup ---
  const chestD = m.chest;
  ell(body, P(0, 0.468, 0.05), [0.094 * rb, 0.133 * h * chestD, 0.178 * l], 0.05, null, 'torso', c.body, back, 0.06);
  // Brisket is deepest between the elbows; from there the breastbone rises to the forechest
  ell(body, P(0, 0.4, 0.085), [0.064 * rb, 0.083 * h * chestD, 0.105 * l], 0.05, null, 'torso', c.body * 1.15, [0, -0.6, -0.8]);
  ell(body, P(0, 0.445, 0.158), [0.084 * rb, 0.092 * h, 0.068 * l], 0.07, null, 'torso', c.neck, [0, -1, -0.1]);
  cone(body, P(0, 0.552, 0.15), P(0, 0.545, -0.06), 0.052 * rb, 0.05 * rb, 0.06, null, 'torso', c.body * 1.15, back, 0.9);
  cone(body, P(0, 0.522, -0.02), P(0, 0.522, -0.2), 0.076 * rb, 0.072 * rb, 0.05, null, 'torso', c.body, back, 0.92);
  ell(body, P(0, 0.468 - 0.02 * (1 - m.tuck), -0.09), [0.074 * rb, (0.082 + 0.022 * (1 - m.tuck)) * h, 0.15 * l], 0.05, null, 'torso', c.body, [0, -0.35, -1], 0.16);
  ell(body, P(0, 0.505, -0.245), [0.081 * rb, 0.083 * h, 0.105 * l], 0.05, null, 'torso', c.body, [0, -0.4, -1], -0.2);

  // --- Neck and throat ---
  cone(body, P(0, 0.512, 0.18), P(0, 0.628, 0.268), 0.088 * rb, 0.072 * rb, 0.02, 'neck1', 'neck', c.neck, [0, -0.8, -0.6], 0.74);
  cone(body, P(0, 0.628, 0.268), P(0, 0.706, 0.322), 0.072 * rb, 0.055 * rb, 0.006, 'neck2', 'neck', c.neck, [0, -0.8, -0.6], 0.76);
  if (m.dewlap > 0) {
    cone(body, P(0, 0.52, 0.27), P(0, 0.665, 0.365), 0.03 * m.dewlap + 0.02, 0.03 * m.dewlap + 0.02, 0.05, 'neck2', 'neck', c.neck, [0, -1, 0], 0.7);
  }

  // --- Head (built in its own scale around the occiput) ---
  const hs = m.headScale * 1.07 * (0.62 + 0.38 * h);
  const hw = m.headWidth;
  const O = P(0, 0.72, 0.335);
  const mz = 0.118 * breed.muzzleLength;
  const H = (x: number, y: number, z: number): V3 => [O[0] + x * hs * hw, O[1] + y * hs, O[2] + z * hs];
  const hr = (r: number) => r * hs;
  const hc = c.head;
  const faceBack: V3 = [0, 0.15, -1];
  const mdp = m.muzzleDepth;
  const eyeZ = 0.088;
  const mzStart = 0.1;
  const mzEnd = mzStart + mz;
  // Cranium with sagittal furrow, zygomatic arch, brow and stop
  ell(body, H(0, 0.028, 0.042), [hr(0.05) * hw, hr(0.039), hr(0.072)], 0.02, 'head', 'skull', hc * 1.4, faceBack, 0.1);
  for (const s of [-1, 1]) {
    ell(body, H(s * 0.02, 0.036, 0.046), [hr(0.03) * hw, hr(0.027), hr(0.052)], 0.022, 'head', 'skull', hc * 1.4, faceBack);
    ell(body, H(s * 0.034, 0.0, 0.062), [hr(0.025) * hw, hr(0.034), hr(0.042)], 0.026, 'head', 'skull', hc * 1.6, [s * 0.3, -0.3, -1]);
    ell(body, H(s * 0.027, 0.036, eyeZ - 0.004), [hr(0.0175) * hw, hr(0.0125), hr(0.02)], 0.014, 'head', 'skull', hc * 0.7, [s * 0.4, 0.5, -1]);
    ell(body, H(s * 0.036, 0.011, eyeZ + 0.001), [hr(0.013), hr(0.009), hr(0.018)], 0.014, 'head', 'skull', hc * 0.7, [s * 0.5, -0.3, -1]);
    // Muzzle flank / flews
    cone(body, H(s * 0.0165, -0.006 - 0.004 * m.flews, mzStart - 0.004), H(s * 0.0105, -0.009 - 0.008 * m.flews, mzEnd - 0.022), hr(0.0195) * mdp, hr(0.0112) * mdp, 0.016, 'head', 'muzzle', hc * 0.55, [s * 0.35, -0.2, -1]);
    if (m.flews > 0) {
      cone(body, H(s * 0.022, -0.022 - 0.012 * m.flews, mzStart + 0.012), H(s * 0.0175, -0.02 - 0.014 * m.flews, mzEnd - 0.018), hr(0.0085 + 0.006 * m.flews), hr(0.0085 + 0.005 * m.flews), 0.02, 'head', 'muzzle', hc * 0.6, [s * 0.3, -1, -0.4], 0.75);
    }
  }
  cone(body, H(0, 0.013 + 0.005 * (1 - m.stop), mzStart - 0.012), H(0, 0.0062 + (mdp - 1) * 0.022, mzEnd - 0.014), hr(0.0205), hr(0.0112), 0.018, 'head', 'muzzle', hc * 0.6, faceBack);
  cone(body, H(0, 0.029, 0.068), H(0, 0.017 + 0.006 * (1 - m.stop), mzStart + 0.004), hr(0.024), hr(0.0165), 0.026, 'head', 'skull', hc, faceBack);
  // Throat latch joins skull and neck
  cone(body, H(0, 0.004, 0.012), P(0, 0.665, 0.3), hr(0.043), 0.054 * rb, 0.02, 'neck2', 'neck', c.neck * 0.8, [0, -0.7, -0.7], 0.85);
  cone(body, H(0, -0.028, 0.052), H(0, -0.03, 0.02), hr(0.028), hr(0.036), 0.028, 'head', 'neck', hc * 2, [0, -0.5, -1], 0.9);

  // --- Lower jaw (separate volume so the mouth really opens) ---
  cone(jaw, H(0, -0.03, 0.06), H(0, -0.0245, mzStart + 0.03), hr(0.02), hr(0.0145), 0.02, 'jaw', 'jaw', hc * 0.7, [0, -0.4, -1], 1.15);
  cone(jaw, H(0, -0.0245, mzStart + 0.03), H(0, -0.0205, mzEnd - 0.022), hr(0.0145), hr(0.0098), 0.016, 'jaw', 'jaw', hc * 0.6, [0, -0.3, -1], 1.15);

  // --- Limbs ---
  const bind = {} as Record<BoneName, THREE.Vector3>;
  const setB = (n: BoneName, v: V3) => { bind[n] = new THREE.Vector3(v[0], v[1], v[2]); };
  setB('pelvis', P(0, 0.52, -0.225));
  setB('spine', P(0, 0.53, -0.09));
  setB('chest', P(0, 0.52, 0.06));
  setB('neck1', P(0, 0.545, 0.19));
  setB('neck2', P(0, 0.628, 0.268));
  setB('head', O);
  setB('jaw', H(0, -0.02, 0.05));

  for (const s of [-1, 1] as const) {
    const S = s < 0 ? 'L' : 'R';
    const scap = P(s * 0.05, 0.545, 0.105);
    const pt = P(s * 0.077, 0.405, 0.2);
    const elb = P(s * 0.078, 0.315, 0.105);
    const car = P(s * 0.073, 0.128, 0.118);
    const mcp = P(s * 0.074, 0.043, 0.138);
    setB(`scap${S}` as BoneName, scap);
    setB(`hum${S}` as BoneName, pt);
    setB(`rad${S}` as BoneName, elb);
    setB(`meta${S}` as BoneName, car);
    setB(`paw${S}` as BoneName, mcp);
    cone(body, scap, P(s * 0.07, 0.42, 0.184), 0.036 * rb, 0.034 * rb, 0.06, `scap${S}` as BoneName, 'torso', c.body, [0, -0.9, -0.4], 0.72);
    cone(body, P(s * 0.07, 0.415, 0.176), elb, 0.034 * rb, 0.033 * lb, 0.055, `hum${S}` as BoneName, 'torso', c.body * 0.8, [0, -0.9, -0.4], 0.82);
    // Triceps bulk behind the shoulder, then dry forearm, wrist, pastern
    cone(body, P(s * 0.07, 0.42, 0.095), P(s * 0.078, 0.325, 0.088), 0.044 * rb, 0.028 * lb, 0.04, `hum${S}` as BoneName, 'torso', c.body * 0.8, down, 0.7);
    cone(body, elb, P(s * 0.0755, 0.22, 0.11), 0.0315 * lb, 0.0225 * lb, 0.012, `rad${S}` as BoneName, 'foreleg', c.leg + c.feather * 0.35, down, 0.86);
    cone(body, P(s * 0.0755, 0.22, 0.11), car, 0.0225 * lb, 0.0175 * lb, 0.004, `rad${S}` as BoneName, 'foreleg', c.leg + c.feather * 0.2, down, 0.92);
    ell(body, P(s * 0.073, 0.128, 0.116), [0.0186 * lb, 0.02, 0.02 * lb], 0.007, `meta${S}` as BoneName, 'foreleg', c.leg * 0.8, down);
    ell(body, P(s * 0.073, 0.121, 0.101), [0.007 * lb, 0.01, 0.007 * lb], 0.01, `meta${S}` as BoneName, 'foreleg', c.leg * 0.6, down);
    cone(body, car, mcp, 0.0165 * lb, 0.0172 * lb, 0.006, `meta${S}` as BoneName, 'foreleg', c.leg * 0.8, down, 0.98);
    paw(mcp, s, `paw${S}` as BoneName, 1);

    const hip = P(s * 0.058, 0.488, -0.228);
    const sti = P(s * 0.084, 0.33, -0.148);
    const hock = P(s * 0.076, 0.168, -0.305);
    const mtp = P(s * 0.077, 0.043, -0.282);
    setB(`fem${S}` as BoneName, hip);
    setB(`tib${S}` as BoneName, sti);
    setB(`mt${S}` as BoneName, hock);
    setB(`hpaw${S}` as BoneName, mtp);
    cone(body, hip, sti, 0.068 * rb, 0.042 * rb, 0.05, `fem${S}` as BoneName, 'hindleg', c.body * 0.8, down, 0.66);
    cone(body, P(s * 0.062, 0.445, -0.29), P(s * 0.075, 0.29, -0.235), 0.05 * rb, 0.028 * lb, 0.045, `fem${S}` as BoneName, 'hindleg', c.breech, [0, -0.8, -0.7], 0.66);
    cone(body, sti, P(s * 0.079, 0.25, -0.225), 0.04 * lb, 0.0265 * lb, 0.024, `tib${S}` as BoneName, 'hindleg', c.leg * 1.5, [0, -0.8, -0.6], 0.74);
    cone(body, P(s * 0.079, 0.25, -0.225), P(s * 0.0765, 0.18, -0.29), 0.0262 * lb, 0.016 * lb, 0.008, `tib${S}` as BoneName, 'hindleg', c.leg * 1.2, [0, -0.8, -0.6], 0.8);
    // Achilles tendon and point of hock
    cone(body, P(s * 0.077, 0.25, -0.272), P(s * 0.0762, 0.182, -0.321), 0.0095 * lb, 0.0115 * lb, 0.018, `tib${S}` as BoneName, 'hindleg', c.leg + c.breech * 0.25, [0, -1, -0.5]);
    ell(body, hock, [0.0158 * lb, 0.019, 0.0195 * lb], 0.007, `mt${S}` as BoneName, 'hindleg', c.leg, down);
    cone(body, hock, mtp, 0.0155 * lb, 0.0162 * lb, 0.006, `mt${S}` as BoneName, 'hindleg', c.leg * 0.9 + c.feather * 0.2, down, 0.92);
    paw(mtp, s, `hpaw${S}` as BoneName, 0.93);
  }

  function paw(at: V3, s: number, bone: BoneName, sc: number) {
    const q = lb * sc;
    ell(body, [at[0], at[1] - 0.013, at[2] + 0.012], [0.0232 * q, 0.022 * q, 0.0285 * q], 0.012, bone, 'paw', c.leg * 0.7, [0, -0.3, 1]);
    const toes: Array<[number, number, number]> = [[-0.0188, 0.019, 0.92], [-0.0069, 0.031, 1], [0.0069, 0.031, 1], [0.0188, 0.019, 0.92]];
    for (const [tx, tz, ts] of toes) {
      cone(
        body,
        [at[0] + tx * 0.8 * q, at[1] - 0.012, at[2] + tz * 0.6 * q],
        [at[0] + tx * 1.06 * q, Math.max(0.0125, at[1] - 0.0285), at[2] + (tz + 0.01) * q],
        0.0112 * q * ts, 0.0114 * q * ts, 0.0042, bone, 'paw', c.leg * 0.45, [0, -0.5, 1]
      );
    }
  }

  // --- Tail ---
  const tl = breed.tailStyle === 'bob' ? 0.34 : breed.tailStyle === 'hound' ? 1.12 : 1;
  const tr = (breed.tailStyle === 'otter' ? 1.5 : breed.tailStyle === 'bob' ? 1.15 : 1) * lb;
  const tp: V3[] = [
    [0, 0.532, -0.318], [0, 0.49, -0.318 - 0.052 * tl], [0, 0.49 - 0.075 * tl, -0.318 - 0.088 * tl],
    [0, 0.49 - 0.155 * tl, -0.318 - 0.1 * tl], [0, 0.49 - 0.235 * tl, -0.318 - 0.088 * tl], [0, 0.49 - 0.3 * tl, -0.318 - 0.056 * tl],
  ];
  for (let i = 0; i < 5; i++) {
    const n = `tail${i}` as BoneName;
    setB(n, P(tp[i][0], tp[i][1], tp[i][2]));
    const t0 = i / 5, t1 = (i + 1) / 5;
    const rad = (t: number) => (0.021 * (1 - t) + 0.0075 * t) * tr;
    const furT = c.tail * (0.55 + 0.45 * Math.sin(Math.min(1, t0 + 0.35) * Math.PI * 0.75));
    cone(body, P(tp[i][0], tp[i][1], tp[i][2]), P(tp[i + 1][0], tp[i + 1][1], tp[i + 1][2]), rad(t0), rad(t1), i === 0 ? 0.03 : 0.007, n, 'tail', furT, [0, -1, -0.1]);
  }

  const earAt = H(0.0375, 0.047, 0.016);
  setB('earL', [-earAt[0], earAt[1], earAt[2]]);
  setB('earR', earAt);

  const seat = (from: V3, dir: V3, depth: number): V3 => {
    let t = 0;
    for (let i = 0; i < 200; i++) {
      if (blendPrims(body, from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t) > 0) break;
      t += 0.0006;
    }
    t -= depth;
    return [from[0] + dir[0] * t, from[1] + dir[1] * t, from[2] + dir[2] * t];
  };
  const eye = seat(H(0.018, 0.0225, eyeZ - 0.022), [0.52, 0.03, 0.853], hr(0.0079));
  const nose = seat(H(0, 0.0085 + (mdp - 1) * 0.02, mzStart), [0, 0, 1], hr(-0.0035));
  const spec: CanineSkeletonSpec = {
    bind, headScale: hs, muzzle: mz * hs,
    eye: new THREE.Vector3(-eye[0], eye[1], eye[2]),
    nose: new THREE.Vector3(...nose),
    toeOffsetFront: 0.04 * lb,
    withers: 0.6 * h,
  };
  return { body, jaw, spec, H, hs, lb, O };
}

interface RawMesh { pos: number[]; nor: number[]; idx: number[]; near: Prim[][] }

/** Block-culled surface nets over a non-uniform grid, with vertices projected onto the true surface. */
function polygonise(prims: Prim[], xs: Float32Array, ys: Float32Array, zs: Float32Array): RawMesh {
  const nx = xs.length, ny = ys.length, nz = zs.length;
  const field = new Float32Array(nx * ny * nz);
  const B = 5;
  const bxN = Math.ceil(nx / B), byN = Math.ceil(ny / B), bzN = Math.ceil(nz / B);
  const blockPrims: Array<Prim[] | null> = new Array(bxN * byN * bzN).fill(null);
  const maxK = prims.reduce((a, p) => Math.max(a, p.k), 0);
  for (let bz = 0; bz < bzN; bz++) for (let by = 0; by < byN; by++) for (let bx = 0; bx < bxN; bx++) {
    const i0 = bx * B, i1 = Math.min(nx, i0 + B), j0 = by * B, j1 = Math.min(ny, j0 + B), k0 = bz * B, k1 = Math.min(nz, k0 + B);
    const iE = Math.min(nx - 1, i1), jE = Math.min(ny - 1, j1), kE = Math.min(nz - 1, k1);
    const cx = (xs[i0] + xs[iE]) / 2, cy = (ys[j0] + ys[jE]) / 2, cz = (zs[k0] + zs[kE]) / 2;
    const r = 0.5 * Math.hypot(xs[iE] - xs[i0], ys[jE] - ys[j0], zs[kE] - zs[k0]);
    const dc = blendPrims(prims, cx, cy, cz);
    if (Math.abs(dc) > r * 1.7 + 0.012) {
      for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) field[i + nx * (j + ny * k)] = dc;
      continue;
    }
    const near = prims.filter((p) => primDist(p, cx, cy, cz) < dc + r * 2.4 + maxK + 0.01);
    blockPrims[bx + bxN * (by + byN * bz)] = near;
    for (let k = k0; k < k1; k++) for (let j = j0; j < j1; j++) for (let i = i0; i < i1; i++) {
      field[i + nx * (j + ny * k)] = blendPrims(near, xs[i], ys[j], zs[k]);
    }
  }

  const cellV = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [], nor: number[] = [], idx: number[] = [];
  const nearList: Prim[][] = [];
  const corner = new Float32Array(8);
  const edges = [0, 1, 0, 2, 0, 4, 1, 3, 1, 5, 2, 3, 2, 6, 3, 7, 4, 5, 4, 6, 5, 7, 6, 7];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const v = field[i + (c & 1) + nx * (j + ((c >> 1) & 1) + ny * (k + (c >> 2)))];
      corner[c] = v;
      if (v < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let px = 0, py = 0, pz = 0, n = 0;
    for (let e = 0; e < 24; e += 2) {
      const a = edges[e], b = edges[e + 1];
      const va = corner[a], vb = corner[b];
      if (va < 0 === vb < 0) continue;
      const t = va / (va - vb);
      px += xs[i + (a & 1)] * (1 - t) + xs[i + (b & 1)] * t;
      py += ys[j + ((a >> 1) & 1)] * (1 - t) + ys[j + ((b >> 1) & 1)] * t;
      pz += zs[k + (a >> 2)] * (1 - t) + zs[k + (b >> 2)] * t;
      n++;
    }
    px /= n; py /= n; pz /= n;
    const near =
      blockPrims[Math.floor(i / B) + bxN * (Math.floor(j / B) + byN * Math.floor(k / B))] ??
      prims.filter((p) => primDist(p, px, py, pz) < 0.08);
    let gx = 0, gy = 1, gz = 0;
    const e = 0.0012;
    for (let it = 0; it < 2; it++) {
      const d1 = blendPrims(near, px + e, py - e, pz - e);
      const d2 = blendPrims(near, px - e, py - e, pz + e);
      const d3 = blendPrims(near, px - e, py + e, pz - e);
      const d4 = blendPrims(near, px + e, py + e, pz + e);
      gx = d1 - d2 - d3 + d4; gy = -d1 - d2 + d3 + d4; gz = -d1 + d2 - d3 + d4;
      const gl = Math.hypot(gx, gy, gz) || 1;
      gx /= gl; gy /= gl; gz /= gl;
      if (it === 0) {
        const d = (d1 + d2 + d3 + d4) * 0.25;
        const step = Math.max(-0.004, Math.min(0.004, d));
        px -= gx * step; py -= gy * step; pz -= gz * step;
      }
    }
    cellV[i + nx * (j + ny * k)] = pos.length / 3;
    pos.push(px, py, pz);
    nor.push(gx, gy, gz);
    nearList.push(near);
  }
  const V = (i: number, j: number, k: number) => cellV[i + nx * (j + ny * k)];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) idx.push(a, c, b, a, d, c);
    else idx.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const v0 = field[i + nx * (j + ny * k)] < 0;
    if (v0 !== field[i + 1 + nx * (j + ny * k)] < 0) quad(V(i, j - 1, k - 1), V(i, j, k - 1), V(i, j, k), V(i, j - 1, k), !v0);
    if (v0 !== field[i + nx * (j + 1 + ny * k)] < 0) quad(V(i - 1, j, k - 1), V(i - 1, j, k), V(i, j, k), V(i, j, k - 1), !v0);
    if (v0 !== field[i + nx * (j + ny * (k + 1))] < 0) quad(V(i - 1, j - 1, k), V(i, j - 1, k), V(i, j, k), V(i - 1, j, k), !v0);
  }
  return { pos, nor, idx, near: nearList };
}

/** Axis samples with a finer step inside the given ranges. */
function axis(from: number, to: number, step: number, fine: Array<[number, number, number]>): Float32Array {
  const out: number[] = [];
  let v = from;
  while (v <= to) {
    out.push(v);
    let s = step;
    for (const [a, b, f] of fine) if (v >= a && v < b) s = Math.min(s, f);
    v += s;
  }
  return Float32Array.from(out);
}

function computeWeights(near: Prim[], x: number, y: number, z: number, l: number, hipY: number, sigma = 0.011): { idx: number[]; w: number[]; zone: Map<Zone, number>; fur: number; comb: V3 } {
  const acc = new Float32Array(BONE_NAMES.length);
  const zone = new Map<Zone, number>();
  let dmin = 1e3;
  const ds = near.map((p) => { const d = primDist(p, x, y, z); if (d < dmin) dmin = d; return d; });
  let tot = 0, fur = 0, cx = 0, cy = 0, cz = 0;
  for (let i = 0; i < near.length; i++) {
    const p = near[i];
    const w = Math.exp(-(ds[i] - dmin) / sigma);
    if (w < 0.004) continue;
    tot += w;
    fur += p.fur * w;
    cx += p.comb[0] * w; cy += p.comb[1] * w; cz += p.comb[2] * w;
    zone.set(p.zone, (zone.get(p.zone) ?? 0) + w);
    if (p.bone === BI.femL || p.bone === BI.femR) {
      // Upper thigh stays with the pelvis so the hip does not bulge as the leg swings
      const hold = smooth(-0.1, 0.03, y - hipY);
      acc[p.bone] += w * (1 - hold);
      acc[BI.pelvis] += w * hold;
    } else if (p.bone >= 0) acc[p.bone] += w;
    else {
      const t = z / l;
      const pel = 1 - smooth(-0.24, -0.1, t);
      const che = smooth(-0.07, 0.08, t);
      acc[BI.pelvis] += w * pel;
      acc[BI.chest] += w * che;
      acc[BI.spine] += w * Math.max(0, 1 - pel - che);
    }
  }
  const order = Array.from(acc.keys()).sort((a, b) => acc[b] - acc[a]).slice(0, 4);
  let s = 0;
  for (const o of order) s += acc[o];
  zone.forEach((v, k) => zone.set(k, v / tot));
  const cl = Math.hypot(cx, cy, cz) || 1;
  return { idx: order, w: order.map((o) => acc[o] / (s || 1)), zone, fur: fur / tot, comb: [cx / cl, cy / cl, cz / cl] };
}

interface CoatSample { root: THREE.Color; tip: THREE.Color; len: number }

/** Paints authentic coat patterns by anatomical region rather than by stretched UVs. */
function makeCoatPainter(breed: BreedSpec, m: BreedMorph, spec: CanineSkeletonSpec) {
  const lin = (hex: string) => new THREE.Color(hex); // THREE converts sRGB hex to linear working space
  const base = lin(breed.coatBase);
  const second = lin(breed.coatSecondary);
  const mask = lin(breed.coatMask);
  const cream = base.clone().lerp(new THREE.Color(0.86, 0.72, 0.52), 0.45);
  const white = new THREE.Color(0.8, 0.77, 0.71);
  const black = new THREE.Color(0.021, 0.018, 0.016);
  const dust = new THREE.Color(0.42, 0.38, 0.33);
  const skinDark = new THREE.Color(0.016, 0.013, 0.012);
  const h = breed.heightScale;
  const l = breed.lengthScale;
  const hs = spec.headScale;
  const O = spec.bind.head;
  const root = new THREE.Color(), tip = new THREE.Color(), tmp = new THREE.Color();
  const pat = breed.coatPattern;

  return (x: number, y: number, z: number, ny: number, nz: number, zone: Map<Zone, number>, furLen: number, tailT: number): CoatSample => {
    const Z = (k: Zone) => zone.get(k) ?? 0;
    const head = Z('skull') + Z('muzzle') + Z('jaw');
    const muz = Z('muzzle') + Z('jaw');
    const leg = Z('foreleg') + Z('hindleg') + Z('paw');
    const trunk = Z('torso') + Z('neck');
    const yn = y / h, zn = z / l;
    const hz = (z - O.z) / hs, hy = (y - O.y) / hs, hx = Math.abs(x) / hs;
    const n1 = vnoise(x * 26 + 7, y * 26, z * 26) - 0.5;
    const n2 = vnoise(x * 70, y * 70 + 3, z * 70) - 0.5;
    const isHead = smooth(0.35, 0.75, head);
    let len = furLen;
    root.copy(base); tip.copy(base);
    if (pat === 'malinois' || pat === 'saddle') { root.multiplyScalar(0.72); tip.copy(root); }
    const under = smooth(0.1, -0.75, ny) * trunk;

    if (pat === 'malinois') {
      const top = smooth(0.37, 0.53, yn + n1 * 0.06) * trunk * smooth(-0.35, 0.65, ny);
      root.lerp(cream, under * 0.45 + smooth(0.05, 0.4, Z('hindleg')) * smooth(-0.2, -0.9, nz) * 0.5);
      root.lerp(mask, top * 0.22);
      tip.copy(root).lerp(mask, Math.min(0.9, 0.24 + top * 0.6 + n2 * 0.5));
      root.lerp(cream, leg * 0.12);
      tip.lerp(root, leg * 0.65);
      const face = isHead * smooth(0.055, 0.115, hz + hx * 0.25 + n2 * 0.012 - smooth(0.02, 0.06, hy) * 0.03);
      const cheek = isHead * 0.32;
      root.lerp(black, Math.max(face, cheek)); tip.lerp(black, Math.max(face, cheek));
      if (Z('paw') > 0.4) { root.lerp(mask, 0.35); tip.lerp(mask, 0.4); }
    } else if (pat === 'saddle') {
      const sad = smooth(0.425, 0.475, yn + n1 * 0.05 + (zn < -0.18 ? -0.03 : 0)) * trunk * smooth(0.27, 0.2, zn);
      const nape = Z('neck') * smooth(0.1, 0.6, ny) * 0.75;
      root.lerp(cream, under * 0.3 + leg * 0.25); tip.copy(root).lerp(mask, 0.18 + n2 * 0.3);
      const s = Math.min(1, Math.max(sad, nape));
      root.lerp(black, s * 0.88); tip.lerp(black, s * 0.97);
      const face = isHead * Math.max(smooth(0.07, 0.125, hz + n2 * 0.012), 0.35 * smooth(0.02, 0.05, hy));
      root.lerp(black, face); tip.lerp(black, face);
    } else if (pat === 'solid' || pat === 'golden') {
      if (pat === 'golden') root.lerp(second, 0.35);
      root.multiplyScalar(0.84);
      root.lerp(cream, under * 0.3 + leg * 0.15 + smooth(0.05, 0.35, Z('tail')) * 0.35 + (nz < -0.4 ? Z('hindleg') * 0.5 : 0));
      tip.copy(root).lerp(pat === 'golden' ? second : cream, 0.28 + n2 * 0.4);
      root.lerp(second, 0.22 + n1 * 0.25);
      const mz2 = muz * 0.35; root.lerp(cream, mz2); tip.lerp(cream, mz2);
    } else if (pat === 'tuxedo') {
      root.copy(black); tip.copy(base).multiplyScalar(0.7);
      const collar = Z('neck') * smooth(0.0, 0.25, 0.55 - Math.abs((yn - 0.6) * 5) + n1 * 0.6 + (ny < 0 ? 0.35 : -0.05));
      const bib = trunk * smooth(0.14, 0.23, zn + n1 * 0.05) * smooth(0.53, 0.47, yn) + under * 0.85;
      const legW = (Z('foreleg') + Z('paw')) * 1.0 + Z('hindleg') * smooth(0.2, 0.13, yn + n1 * 0.05);
      const blaze = isHead * Math.max(smooth(0.0105, 0.0055, hx + n2 * 0.005) * smooth(0.0, 0.02, hy), muz * smooth(0.12, 0.15, hz + n1 * 0.02));
      const w = Math.min(1, Math.max(collar, bib, legW, blaze, smooth(0.72, 0.8, tailT)));
      root.lerp(white, w); tip.lerp(white, w);
      len *= 1;
    } else if (pat === 'hound') {
      const sad = smooth(0.4, 0.5, yn + n1 * 0.07) * trunk;
      root.multiplyScalar(0.85); root.lerp(mask, sad * 0.88); root.lerp(cream, leg * 0.12 + under * 0.2);
      tip.copy(root).lerp(second, 0.15 + n2 * 0.3);
      const face = isHead * 0.15; root.lerp(second, face); tip.lerp(second, face);
    } else if (pat === 'brittany') {
      root.copy(white); tip.copy(white);
      const blob = (bx: number, by: number, bz: number, r: number, side: number) => {
        const d = Math.hypot((side === 0 ? x : x - side * bx), (yn - by) * 0.9, zn - bz) + n1 * 0.045 + n2 * 0.015;
        return smooth(r, r - 0.012, d);
      };
      const pt = Math.min(1, blob(0.06, 0.53, -0.02, 0.1, 1) + blob(0.05, 0.5, -0.24, 0.1, 0) + blob(0.07, 0.45, 0.14, 0.075, -1) + blob(0.06, 0.56, 0.2, 0.07, 0));
      const faceP = isHead * smooth(0.012, 0.019, hx + n2 * 0.006) * smooth(0.135, 0.105, hz) * smooth(-0.045, -0.02, hy);
      const tick = smooth(0.7, 0.78, vnoise(x * 160, y * 160, z * 160)) * (leg * 0.8 + muz * 0.6 + trunk * 0.25);
      const w = Math.min(1, pt * trunk + faceP + pt * Z('hindleg') + tick * 0.8);
      root.lerp(second, w); tip.lerp(second, w);
      tmp.copy(second).lerp(white, 0.3);
    }

    // Dark eye rims, lips and bare nose bridge edge
    const ex = Math.abs(x) - Math.abs(spec.eye.x), ey = y - spec.eye.y, ez = z - spec.eye.z;
    const ed = Math.sqrt(ex * ex + ey * ey * 1.6 + ez * ez * 0.6) / hs;
    const rim = smooth(0.0142, 0.0108, ed);
    root.lerp(skinDark, rim); tip.lerp(skinDark, rim);
    len *= 1 - smooth(0.0185, 0.0115, ed) * 0.97;
    const nd = Math.hypot(x, y - spec.nose.y, z - spec.nose.z) / hs;
    const nb = smooth(0.019, 0.013, nd);
    root.lerp(skinDark, nb); tip.lerp(skinDark, nb);
    len *= 1 - nb;
    // Lip line: dark skin along the mouth opening
    const lip = muz * smooth(-0.0145, -0.019, hy + (Z('jaw') > 0.5 ? 0.006 : 0)) * smooth(0.5, 0.1, Math.abs(ny + 0.9)) * (Z('jaw') > 0.5 ? 0 : 1);
    root.lerp(skinDark, lip * 0.85); tip.lerp(skinDark, lip * 0.85);
    // Working dog: fine rubble dust settles on muzzle, brow and feet
    const dn = 0.25 + 0.75 * smooth(0.3, 0.8, vnoise(x * 240, y * 240, z * 240 + 5) * 0.5 + vnoise(x * 34, y * 34, z * 34) * 0.5);
    const du = dn * (muz * 0.09 * smooth(-0.3, 0.8, ny) + Z('skull') * 0.05 + Z('paw') * 0.28 + leg * 0.12 + trunk * smooth(0.2, 0.9, ny) * 0.07);
    tip.lerp(dust, du); root.lerp(dust, du * 0.5);
    // Pads
    if (y < 0.012) { root.lerp(skinDark, 0.9); tip.lerp(skinDark, 0.9); len *= 0.15; }
    // Longer hair behind forelegs, belly fringe
    len *= 0.82 + 0.36 * (n1 + 0.5);
    const shade = 1 + n1 * 0.16 + n2 * 0.1;
    root.multiplyScalar(shade); tip.multiplyScalar(shade);
    return { root, tip, len };
  };
}

/** Cupped, two-sided ear leather: erect, semi-dropped or pendant. */
function buildEar(side: -1 | 1, breed: BreedSpec, m: BreedMorph, spec: CanineSkeletonSpec) {
  const U = 10, V = 14;
  const pos: number[] = [], nor: number[] = [], inner: number[] = [], vt: number[] = [], idx: number[] = [];
  const L = m.earLen * (0.7 + 0.3 * breed.heightScale);
  const W = m.earWidth * 0.5;
  const style = breed.earStyle;
  // Centre line in (outward, up, forward), integrated from a bending direction
  const line: THREE.Vector3[] = [];
  const cur = new THREE.Vector3();
  for (let v = 0; v <= V; v++) {
    const t = v / V;
    line.push(cur.clone());
    const d = new THREE.Vector3();
    if (style === 'erect') d.set(0.3 - 0.16 * t, 1, 0.1 + 0.02 * t);
    else if (style === 'semi') {
      const f = smooth(0.42, 0.72, t);
      d.set(0.34 + 0.5 * f, 1 - 1.75 * f, 0.1 + 0.75 * f);
    } else {
      const f = smooth(0.0, 0.3, t);
      d.set(0.85 - 0.75 * f, 0.55 - 1.6 * f, 0.02 + 0.16 * f);
    }
    d.normalize().multiplyScalar(L / V);
    cur.add(d);
  }
  const grid = (off: number, isInner: boolean) => {
    const start = pos.length / 3;
    for (let v = 0; v <= V; v++) {
      const t = v / V;
      const tan = line[Math.min(V, v + 1)].clone().sub(line[Math.max(0, v - 1)]).normalize();
      const width = style === 'erect'
        ? W * Math.pow(Math.max(0, 1 - Math.pow(t, 1.45)), 0.85) * (0.98 + 0.2 * Math.sin(Math.min(1, t * 1.7) * Math.PI))
        : style === 'semi' ? W * Math.pow(Math.max(0, 1 - Math.pow(t, 2.4)), 0.6)
        : W * Math.pow(Math.max(0, 1 - Math.pow(t, 4)), 0.5) * (0.62 + 0.52 * smooth(0, 0.6, t));
      // Opening of the ear faces forward and outward
      const face = style === 'floppy' ? new THREE.Vector3(1, 0.25, 0.12) : new THREE.Vector3(0.42, 0, 1);
      face.addScaledVector(tan, -face.dot(tan)).normalize();
      const across = new THREE.Vector3().crossVectors(tan, face).normalize();
      const cup = (style === 'erect' ? 0.78 : style === 'semi' ? 0.5 : 0.16) * (1 - t * 0.6);
      for (let u = 0; u <= U; u++) {
        const s = (u / U) * 2 - 1;
        const a = s * cup * 1.9;
        const p = line[v].clone()
          .addScaledVector(across, cup > 0.01 ? (Math.sin(a) / (cup * 1.9)) * width : s * width)
          .addScaledVector(face, ((1 - Math.cos(a)) / (cup * 1.9 || 1)) * width + off * (1 - s * s) * (1 - t * t));
        const n = face.clone().multiplyScalar(Math.cos(a)).addScaledVector(across, -Math.sin(a)).multiplyScalar(isInner ? 1 : -1);
        pos.push(p.x * side, p.y, p.z);
        nor.push(n.x * side, n.y, n.z);
        inner.push(isInner ? 1 - Math.pow(Math.abs(s), 3) * 0.8 : 0);
        vt.push(t);
      }
    }
    for (let v = 0; v < V; v++) for (let u = 0; u < U; u++) {
      const a = start + v * (U + 1) + u, b = a + 1, c = a + U + 1, d = c + 1;
      if ((side === 1) === isInner) idx.push(a, b, d, a, d, c);
      else idx.push(a, d, b, a, c, d);
    }
  };
  grid(0, true);
  grid(-0.0045, false);
  const o = side < 0 ? spec.bind.earL : spec.bind.earR;
  for (let i = 0; i < pos.length; i += 3) { pos[i] += o.x; pos[i + 1] += o.y - 0.019; pos[i + 2] += o.z; }
  return { pos, nor, idx, inner, vt };
}

const cache = new Map<string, SculptedDog>();

/** Sculpts (or returns the cached) dog for a breed. `detail` 1 = desktop, lower = coarser for phones. */
export function sculptDog(breed: BreedSpec, detail: number): SculptedDog {
  const key = `${breed.id}:${detail}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const morph = MORPHS[breed.id] ?? MORPHS.malinois;
  const { body, jaw, spec, hs } = buildAnatomy(breed, morph);
  const O = spec.bind.head;
  const h = breed.heightScale, l = breed.lengthScale;
  const st = 0.0088 / detail;
  const fineH = 0.0047 / detail;
  const fineP = 0.005 / detail;
  const xm = 0.158;
  const xs = axis(-xm, xm, 0.0062 / detail, []);
  const ys = axis(-0.012, O.y + 0.1 * hs + 0.02, st, [[-1, 0.055, fineP], [O.y - 0.055 * hs, 9, fineH]]);
  const zs = axis(-0.47 * l - 0.03, O.z + 0.3 * hs, st, [[O.z + 0.02, 9, fineH], [-0.3 * l, -0.2 * l, fineP], [0.12 * l, 0.21 * l, fineP]]);
  const raw = polygonise(body, xs, ys, zs);
  const js = 0.0042 / detail;
  const rawJ = polygonise(
    jaw,
    axis(-0.05, 0.05, js, []),
    axis(O.y - 0.085 * hs, O.y + 0.03, js, []),
    axis(O.z, O.z + 0.28 * hs, js, [])
  );

  const paint = makeCoatPainter(breed, morph, spec);
  const position: number[] = [], normal: number[] = [], color: number[] = [], aTip: number[] = [], aFur: number[] = [], aPress: number[] = [], sIdx: number[] = [], sW: number[] = [], index: number[] = [];

  // Plane of the harness yoke (withers to point of the sternum): where the coat lies flat while it is worn
  const yv = new THREE.Vector3(0, 0.195 * h, -0.157 * l).normalize();
  const yn1 = new THREE.Vector3(0, -yv.z, yv.y);
  const pushRaw = (r: RawMesh) => {
    const o = position.length / 3;
    for (let i = 0; i < r.pos.length / 3; i++) {
      const x = r.pos[i * 3], y = r.pos[i * 3 + 1], z = r.pos[i * 3 + 2];
      const nx = r.nor[i * 3], ny = r.nor[i * 3 + 1], nz = r.nor[i * 3 + 2];
      const w = computeWeights(r.near[i], x, y, z, l, spec.bind.femL.y);
      let tailT = 0;
      if ((w.zone.get('tail') ?? 0) > 0.2) {
        const t0 = spec.bind.tail0.y, t4 = spec.bind.tail4.y - 0.055 * h;
        tailT = Math.min(1, Math.max(0, (t0 - y) / (t0 - t4)));
      }
      const c = paint(x, y, z, ny, nz, w.zone, w.fur, tailT);
      // Coat pressed under the harness back panel and webbing; it springs back when the harness comes off
      const zn = z / l;
      const trunk = (w.zone.get('torso') ?? 0) + (w.zone.get('neck') ?? 0);
      const panel = smooth(-0.085, -0.066, zn) * smooth(0.14, 0.12, zn) * smooth(0.42, 0.45, y / h);
      const girth = Math.max(smooth(0.028, 0.017, Math.abs(zn + 0.045)), smooth(0.028, 0.017, Math.abs(zn - 0.035)));
      const yb = Math.abs((y - 0.5025 * h) * yn1.y + (z - 0.1835 * l) * yn1.z);
      const yoke = smooth(0.036, 0.026, yb);
      aPress.push(Math.min(1, Math.max(panel, girth, yoke) * trunk) * 0.82);
      if (tailT > 0.7 && (breed.coatPattern === 'malinois' || breed.coatPattern === 'saddle')) {
        c.root.lerp(new THREE.Color(0.012, 0.011, 0.01), smooth(0.7, 0.85, tailT)); c.tip.copy(c.root);
      }
      position.push(x, y, z);
      normal.push(nx, ny, nz);
      color.push(Math.max(0, c.root.r), Math.max(0, c.root.g), Math.max(0, c.root.b));
      aTip.push(Math.max(0, c.tip.r), Math.max(0, c.tip.g), Math.max(0, c.tip.b));
      aFur.push(w.comb[0], w.comb[1], w.comb[2], Math.max(0, c.len));
      for (let q = 0; q < 4; q++) { sIdx.push(w.idx[q]); sW.push(w.w[q]); }
    }
    for (const t of r.idx) index.push(t + o);
  };
  pushRaw(raw);
  pushRaw(rawJ);

  // Ears
  const earCol = new THREE.Color(
    breed.coatPattern === 'malinois' || breed.coatPattern === 'saddle' || breed.coatPattern === 'hound' ? breed.coatMask
      : breed.coatPattern === 'tuxedo' ? breed.coatBase : breed.coatPattern === 'brittany' ? breed.coatSecondary : breed.coatSecondary
  );
  if (breed.coatPattern === 'malinois' || breed.coatPattern === 'saddle') earCol.multiplyScalar(0.75);
  const earSkin = new THREE.Color(0.2, 0.115, 0.095);
  const col = new THREE.Color();
  for (const s of [-1, 1] as const) {
    const e = buildEar(s, breed, morph, spec);
    const o = position.length / 3;
    const bi = s < 0 ? BI.earL : BI.earR;
    for (let i = 0; i < e.pos.length / 3; i++) {
      const t = e.vt[i], inn = e.inner[i];
      position.push(e.pos[i * 3], e.pos[i * 3 + 1], e.pos[i * 3 + 2]);
      normal.push(e.nor[i * 3], e.nor[i * 3 + 1], e.nor[i * 3 + 2]);
      col.copy(earCol).lerp(earSkin, inn * 0.62 * (1 - t * 0.6));
      color.push(col.r, col.g, col.b);
      col.copy(earCol).lerp(new THREE.Color(breed.coatBase), inn * 0.35 * (1 - t));
      aTip.push(col.r, col.g, col.b);
      const down = breed.earStyle === 'floppy' ? -1 : 1;
      const flen = (inn > 0 ? morph.coat.head * (1.5 - t) * (1 - inn * 0.45) : morph.coat.head * 0.9) + (breed.earStyle === 'floppy' ? morph.coat.feather * 0.45 * t : 0);
      aFur.push(s * 0.2, down, inn > 0 ? 0.1 : -0.2, flen);
      aPress.push(0);
      const k = smooth(0.0, 0.16, t);
      sIdx.push(bi, BI.head, 0, 0);
      sW.push(k, 1 - k, 0, 0);
    }
    for (const t of e.idx) index.push(t + o);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(color, 3));
  geometry.setAttribute('aTip', new THREE.Float32BufferAttribute(aTip, 3));
  geometry.setAttribute('aFur', new THREE.Float32BufferAttribute(aFur, 4));
  geometry.setAttribute('aPress', new THREE.Float32BufferAttribute(aPress, 1));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(sIdx, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sW, 4));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();

  const trunk = body.filter((p) => (p.zone === 'torso' && (p.bone < 0 || BONE_NAMES[p.bone].startsWith('scap'))) || p.bone === BI.neck1);
  const dog: SculptedDog = {
    geometry, spec, morph,
    sdf: (x, y, z) => blendPrims(body, x, y, z),
    sdfTrunk: (x, y, z) => blendPrims(trunk, x, y, z),
    weightsAt: (x, y, z) => {
      const w = computeWeights(trunk, x, y, z, l, spec.bind.femL.y, 0.02);
      return { idx: w.idx, w: w.w };
    },
  };
  cache.set(key, dog);
  return dog;
}

let strandTex: THREE.Data3DTexture | null = null;

/** Tileable 3D field of tapered hair strands shared by every coat. */
export function getStrandTexture(): THREE.Data3DTexture {
  if (strandTex) return strandTex;
  const N = 48, G = 16, cell = N / G;
  const data = new Uint8Array(N * N * N);
  const pt = new Float32Array(G * G * G * 4);
  for (let i = 0; i < G * G * G; i++) {
    pt[i * 4] = hash3(i, 1, 9); pt[i * 4 + 1] = hash3(i, 2, 5); pt[i * 4 + 2] = hash3(i, 3, 7); pt[i * 4 + 3] = 0.62 + 0.38 * hash3(i, 4, 3);
  }
  for (let z = 0; z < N; z++) for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / cell, fy = y / cell, fz = z / cell;
    const ix = Math.floor(fx), iy = Math.floor(fy), iz = Math.floor(fz);
    let best = 0;
    for (let c = -1; c <= 1; c++) for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) {
      const gx = (ix + a + G) % G, gy = (iy + b + G) % G, gz = (iz + c + G) % G;
      const q = (gx + G * (gy + G * gz)) * 4;
      const dx = ix + a + pt[q] - fx, dy = iy + b + pt[q + 1] - fy, dz = iz + c + pt[q + 2] - fz;
      const v = pt[q + 3] * (1 - Math.sqrt(dx * dx + dy * dy + dz * dz) / 0.95);
      if (v > best) best = v;
    }
    data[x + N * (y + N * z)] = Math.min(255, best * 255);
  }
  strandTex = new THREE.Data3DTexture(data, N, N, N);
  strandTex.format = THREE.RedFormat;
  strandTex.type = THREE.UnsignedByteType;
  strandTex.wrapS = strandTex.wrapT = strandTex.wrapR = THREE.RepeatWrapping;
  strandTex.minFilter = THREE.LinearMipmapLinearFilter;
  strandTex.magFilter = THREE.LinearFilter;
  strandTex.generateMipmaps = true;
  strandTex.unpackAlignment = 1;
  strandTex.needsUpdate = true;
  return strandTex;
}

export interface FurUniforms {
  uShells: { value: number };
  uStrand: { value: THREE.Data3DTexture };
  uSway: { value: THREE.Vector3 };
  uWet: { value: number };
  uHarness: { value: number };
}

/** Physically lit fur: the same material draws the skin (shell 0) and every hair layer. */
export function createFurMaterial(shells: number, isShell: boolean, uniforms: FurUniforms): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86, metalness: 0, envMapIntensity: 0.75 });
  if (isShell) mat.side = THREE.FrontSide;
  mat.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec3 aTip; attribute vec4 aFur; attribute float aPress;
uniform float uHarness; uniform float uShells; uniform vec3 uSway; uniform float uWet;
varying vec3 vBind; varying vec3 vTip; varying float vH; varying float vLen; varying vec3 vComb;`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
vBind = position; vTip = aTip; vLen = aFur.w * (1.0 - aPress * uHarness); vComb = aFur.xyz;
${isShell ? 'vH = (float(gl_InstanceID) + 1.0) / uShells;' : 'vH = 0.0;'}
{
  vec3 comb = aFur.xyz - normal * dot(aFur.xyz, normal);
  float lay = vH * (1.15 + uWet * 1.6);
  vec3 dir = normalize(normal * (1.0 - 0.45 * uWet) + comb * lay + (vec3(0.0, -0.55, 0.0) + uSway) * vH * vH * smoothstep(0.012, 0.04, vLen));
  transformed += dir * vLen * vH * (1.0 - 0.35 * uWet);
}`
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
precision highp sampler3D;
uniform sampler3D uStrand; uniform float uWet;
varying vec3 vBind; varying vec3 vTip; varying float vH; varying float vLen; varying vec3 vComb;`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
{
  vec3 q = vBind * 40.0;
  vec3 cd = normalize(vComb + 1e-4);
  float st = texture(uStrand, q).r;
  // Long streaks along the lay of the coat
  vec3 qs = (vBind - cd * dot(vBind, cd) * 0.86) * 21.0;
  float streak = texture(uStrand, qs).r;
  float clump = texture(uStrand, vBind * 7.3).r;
  float cover = smoothstep(0.0015, 0.005, vLen);
  ${isShell ? `
  float thr = mix(0.16, 0.74, vH * vH * 0.55 + vH * 0.45) + (0.3 - clump) * 0.16 * vH + uWet * 0.12 * vH;
  if (vLen < 0.0012 || st < thr) discard;` : ''}
  float g = ${isShell ? 'mix(0.5, vH, cover)' : 'mix(0.5, 0.0, cover)'};
  vec3 furCol = mix(diffuseColor.rgb, vTip, smoothstep(0.08, 0.72, g));
  float occ = mix(0.4, 1.0, pow(g, 0.7));
  occ = mix(1.0, occ, cover);
  furCol *= occ * (0.52 + 0.95 * streak) * (0.9 + 0.25 * clump);
  furCol *= mix(1.0, 0.55, uWet);
  diffuseColor.rgb = furCol;
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
roughnessFactor = mix(roughnessFactor, 0.42, uWet * 0.8);
roughnessFactor = mix(0.74, roughnessFactor, smoothstep(0.0, 0.002, vLen));`
      )
      .replace(
        '#include <opaque_fragment>',
        `{
  // Back-lit guard hairs: soft bright fringe toward the light
  float rim = pow(1.0 - saturate(dot(normalize(normal), normalize(vViewPosition))), 3.0);
  outgoingLight += diffuseColor.rgb * rim * 0.55 * (reflectedLight.indirectDiffuse / max(diffuseColor.rgb, vec3(0.02))) * smoothstep(0.002, 0.01, vLen);
}
#include <opaque_fragment>`
      );
  };
  mat.customProgramCacheKey = () => `k9fur-${isShell ? 'shell' : 'skin'}-${shells > 0 ? 1 : 0}`;
  return mat;
}
