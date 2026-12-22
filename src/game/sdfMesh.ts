import * as THREE from 'three';

/** Small signed-distance modelling kit: blend volumes, cut, displace, then mesh the surface once. */

export interface Field {
  (x: number, y: number, z: number): number;
  /** Bounding sphere [x, y, z, radius]; lets blends skip volumes that cannot matter. */
  b?: [number, number, number, number];
}
export type P3 = readonly [number, number, number];

export const smin = (a: number, b: number, k: number): number => {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a: number, b: number, k: number): number => -smin(-a, -b, k);

export function capsule(a: P3, b: P3, ra: number, rb: number, flatX = 1): Field {
  const bx = (b[0] - a[0]) / flatX, by = b[1] - a[1], bz = b[2] - a[2];
  const l2 = bx * bx + by * by + bz * bz || 1e-9;
  const f: Field = (x, y, z) => {
    const px = (x - a[0]) / flatX, py = y - a[1], pz = z - a[2];
    const t = Math.min(1, Math.max(0, (px * bx + py * by + pz * bz) / l2));
    return (Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t)) * Math.min(1, flatX);
  };
  f.b = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 2 + Math.max(ra, rb) * Math.max(1, flatX)];
  return f;
}

export function ellipsoid(c: P3, r: P3, pitch = 0): Field {
  const co = Math.cos(pitch), si = Math.sin(pitch), m = Math.min(r[0], r[1], r[2]);
  const f: Field = (x, y, z) => {
    const dx = x - c[0], dy = y - c[1], dz = z - c[2];
    const ey = dy * co + dz * si, ez = -dy * si + dz * co;
    const ux = dx / r[0], uy = ey / r[1], uz = ez / r[2];
    const k0 = Math.sqrt(ux * ux + uy * uy + uz * uz);
    const k1 = Math.sqrt((ux / r[0]) ** 2 + (uy / r[1]) ** 2 + (uz / r[2]) ** 2);
    return k1 < 1e-6 ? -m : (k0 * (k0 - 1)) / k1;
  };
  f.b = [c[0], c[1], c[2], Math.max(r[0], r[1], r[2])];
  return f;
}

export function box(c: P3, h: P3, round: number, yaw = 0, pitch = 0): Field {
  const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
  const f: Field = (x, y, z) => {
    const dx = x - c[0], dy = y - c[1], dz = z - c[2];
    const rx = dx * cy - dz * sy, rz0 = dx * sy + dz * cy;
    const ry = dy * cp + rz0 * sp, rz = -dy * sp + rz0 * cp;
    const qx = Math.abs(rx) - h[0] + round, qy = Math.abs(ry) - h[1] + round, qz = Math.abs(rz) - h[2] + round;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - round;
  };
  f.b = [c[0], c[1], c[2], Math.hypot(h[0], h[1], h[2])];
  return f;
}

export function blend(k: number, ...f: Field[]): Field {
  const n = f.length;
  const out: Field = (x, y, z) => {
    let d = f[0](x, y, z);
    for (let i = 1; i < n; i++) {
      const g = f[i], b = g.b;
      if (b) {
        // Too far to reach the current surface even with the blend radius
        const m = d + k + b[3];
        const q = (x - b[0]) * (x - b[0]) + (y - b[1]) * (y - b[1]) + (z - b[2]) * (z - b[2]);
        if (m <= 0 || q > m * m) continue;
      }
      d = smin(d, g(x, y, z), k);
    }
    return d;
  };
  if (f.every((g) => g.b)) {
    const c = [0, 0, 0];
    for (const g of f) for (let a = 0; a < 3; a++) c[a] += g.b![a] / n;
    out.b = [c[0], c[1], c[2], Math.max(...f.map((g) => Math.hypot(g.b![0] - c[0], g.b![1] - c[1], g.b![2] - c[2]) + g.b![3])) + k * 0.25];
  }
  return out;
}

/** Chain of capsules through the points, for limbs and fingers. */
export function limb(k: number, pts: P3[], r: number[], flatX = 1): Field {
  return blend(k, ...pts.slice(1).map((p, i) => capsule(pts[i], p, r[i], r[i + 1], flatX)));
}

/** Meshes the zero level set with surface nets, skipping empty space in 4x4x4 blocks. */
export function meshField(f: Field, min: P3, max: P3, step: number, slack = 1.35): THREE.BufferGeometry {
  const B = 4;
  const nx = Math.ceil((max[0] - min[0]) / step / B) * B, ny = Math.ceil((max[1] - min[1]) / step / B) * B, nz = Math.ceil((max[2] - min[2]) / step / B) * B;
  const sx = nx + 1, sy = ny + 1;
  const at = (i: number, j: number, k: number) => i + sx * (j + sy * k);
  const val = new Float32Array(sx * sy * (nz + 1)).fill(NaN);
  const V = (i: number, j: number, k: number) => {
    const q = at(i, j, k);
    let v = val[q];
    if (v !== v) { v = f(min[0] + i * step, min[1] + j * step, min[2] + k * step); val[q] = v; }
    return v;
  };
  const reach = step * B * 0.87 * slack;
  const cell = new Map<number, number>();
  const pos: number[] = [], active: number[] = [];
  const c = new Float32Array(8);
  for (let bk = 0; bk < nz; bk += B) for (let bj = 0; bj < ny; bj += B) for (let bi = 0; bi < nx; bi += B) {
    const h = B / 2;
    if (Math.abs(f(min[0] + (bi + h) * step, min[1] + (bj + h) * step, min[2] + (bk + h) * step)) > reach) continue;
    for (let k = bk; k < bk + B; k++) for (let j = bj; j < bj + B; j++) for (let i = bi; i < bi + B; i++) {
      let neg = 0;
      for (let n = 0; n < 8; n++) { c[n] = V(i + (n & 1), j + ((n >> 1) & 1), k + (n >> 2)); if (c[n] < 0) neg++; }
      if (neg === 0 || neg === 8) continue;
      let px = 0, py = 0, pz = 0, m = 0;
      for (let n = 0; n < 8; n++) for (let ax = 1; ax < 8; ax <<= 1) {
        if (n & ax) continue;
        const o = n | ax;
        if (c[n] < 0 === c[o] < 0) continue;
        const t = c[n] / (c[n] - c[o]);
        px += (n & 1) + (ax === 1 ? t : 0); py += ((n >> 1) & 1) + (ax === 2 ? t : 0); pz += (n >> 2) + (ax === 4 ? t : 0);
        m++;
      }
      cell.set(at(i, j, k), pos.length / 3);
      pos.push(min[0] + (i + px / m) * step, min[1] + (j + py / m) * step, min[2] + (k + pz / m) * step);
      active.push(i, j, k);
    }
  }
  const idx: number[] = [];
  const quad = (a?: number, b?: number, d?: number, e?: number, flip?: boolean) => {
    if (a === undefined || b === undefined || d === undefined || e === undefined) return;
    if (flip) idx.push(a, d, b, b, d, e); else idx.push(a, b, d, b, e, d);
  };
  for (let n = 0; n < active.length; n += 3) {
    const i = active[n], j = active[n + 1], k = active[n + 2];
    const v0 = V(i, j, k) < 0;
    const g = (a: number, b: number, d: number) => cell.get(at(a, b, d));
    if (j > 0 && k > 0 && v0 !== V(i + 1, j, k) < 0) quad(g(i, j - 1, k - 1), g(i, j, k - 1), g(i, j - 1, k), g(i, j, k), !v0);
    if (i > 0 && k > 0 && v0 !== V(i, j + 1, k) < 0) quad(g(i - 1, j, k - 1), g(i - 1, j, k), g(i, j, k - 1), g(i, j, k), !v0);
    if (i > 0 && j > 0 && v0 !== V(i, j, k + 1) < 0) quad(g(i - 1, j - 1, k), g(i, j - 1, k), g(i - 1, j, k), g(i, j, k), !v0);
  }
  const nor = new Float32Array(pos.length);
  const e = step * 0.6;
  for (let n = 0; n < pos.length; n += 3) {
    const x = pos[n], y = pos[n + 1], z = pos[n + 2];
    const a = f(x + e, y - e, z - e), b = f(x - e, y - e, z + e), h = f(x - e, y + e, z - e), g = f(x + e, y + e, z + e);
    const gx = a - b - h + g, gy = -a - b + h + g, gz = -a + b - h + g;
    const l = Math.hypot(gx, gy, gz) || 1;
    nor[n] = gx / l; nor[n + 1] = gy / l; nor[n + 2] = gz / l;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setIndex(idx);
  return geo;
}

/** Paints one flat colour per vertex, optionally varied by position. */
export function tint(geo: THREE.BufferGeometry, col: number | ((x: number, y: number, z: number, out: THREE.Color) => void)): THREE.BufferGeometry {
  const p = geo.attributes.position, a = new Float32Array(p.count * 3), c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    if (typeof col === 'number') c.setHex(col); else col(p.getX(i), p.getY(i), p.getZ(i), c);
    a[i * 3] = c.r; a[i * 3 + 1] = c.g; a[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(a, 3));
  return geo;
}
