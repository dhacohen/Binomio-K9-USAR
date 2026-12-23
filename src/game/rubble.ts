import * as THREE from 'three';
import { ConvexGeometry } from 'three/addons/geometries/ConvexGeometry.js';
import { dressBlock } from './surfaces';

/** Broken concrete: torn slabs and loose shards. */

type Rand = () => number;

function lcg(seed: number): Rand {
  let s = (seed % 2147483646) + 1;
  for (let i = 0; i < 4; i++) s = (s * 16807) % 2147483647;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Smooth random line, -1..1, that closes on itself after `n` steps. */
function loopNoise(r: Rand, n: number, knots: number): (i: number) => number {
  const k = Math.max(3, knots), v = Array.from({ length: k }, () => r() * 2 - 1);
  return (i) => {
    const u = ((i % n) / n) * k, a = Math.floor(u), f = u - a;
    return v[a % k] * (1 - f) + v[(a + 1) % k] * f;
  };
}

export function buildBrokenSlab(w: number, h: number, d: number, seed: number, intensity: number, step: number): THREE.BufferGeometry {
  const r = lcg(seed);
  // The thinnest side is the thickness of the piece; the other two make its outline
  const dims = [w, h, d], thin = dims.indexOf(Math.min(w, h, d)), [ia, ib] = [0, 1, 2].filter((k) => k !== thin);
  const long = dims[ia] >= dims[ib] ? ia : ib, short = long === ia ? ib : ia;
  const A = dims[long] / 2, B = dims[short] / 2, T = dims[thin] / 2;
  const slab = B > T * 2.2;
  const cell = Math.max(0.09, Math.min(step, B * 0.5, A * 0.4));
  const pts: Array<{ p: THREE.Vector2; n: THREE.Vector2; torn: number }> = [];
  const edge = (ax: number, ay: number, bx: number, by: number, nx: number, ny: number, torn: number): void => {
    const len = Math.hypot(bx - ax, by - ay), n = Math.max(2, Math.round(len / cell));
    for (let i = 0; i < n; i++) { const t = (i + (i ? (r() - 0.5) * 0.7 : 0)) / n; pts.push({ p: new THREE.Vector2(ax + (bx - ax) * t, ay + (by - ay) * t), n: new THREE.Vector2(nx, ny), torn }); }
  };
  const tear = Math.min(0.34, 0.1 + intensity * 0.5) * Math.min(1, B / 0.5), chip = Math.min(0.03, T * 0.25);
  const side = (): number => (slab && r() < 0.72 ? tear : chip);
  edge(-A, -B, A, -B, 0, -1, side()); edge(A, -B, A, B, 1, 0, slab && r() < 0.2 ? chip : tear);
  edge(A, B, -A, B, 0, 1, side()); edge(-A, B, -A, -B, -1, 0, slab && r() < 0.2 ? chip : tear);
  const N = pts.length, per = (A + B) * 4;
  const n1 = loopNoise(r, N, Math.round(per / 1.1)), n2 = loopNoise(r, N, Math.round(per / 0.42)), n3 = loopNoise(r, N, N);
  const ring = (y: number, inset: number, rough: number): THREE.Vector2[] => pts.map((q, i) => {
    const bite = q.torn * (Math.max(-0.35, n1(i)) * 0.9 + n2(i) * 0.55 + n3(i) * 0.28);
    const o = -Math.abs(bite) * 0.9 - inset * (0.4 + Math.abs(n3(i + 3))) + (r() - 0.5) * rough * (q.torn > chip ? 1 : 0.2);
    return new THREE.Vector2(q.p.x + q.n.x * o, q.p.y + q.n.y * o);
  });
  const e = Math.min(0.05, T * 0.35), torn = Math.min(0.14, T * 0.7);
  const rings: Array<[number, THREE.Vector2[]]> = [[-T, ring(-T, e, 0)], [-T * 0.55, ring(0, 0, torn)], [T * 0.25, ring(0, 0, torn)], [T, ring(T, e * 1.3, 0)]];
  const pos: number[] = [], put = (q: THREE.Vector2, y: number): void => { const v = [0, 0, 0]; v[long] = q.x; v[short] = q.y; v[thin] = y; pos.push(v[0], v[1], v[2]); };
  const tri = (a: [THREE.Vector2, number], b: [THREE.Vector2, number], c: [THREE.Vector2, number], flip: boolean): void => { const o = flip ? [a, c, b] : [a, b, c]; for (const [q, y] of o) put(q, y); };
  // Handedness of (long, thin, short)
  const flip = (long + 1) % 3 !== thin;
  for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, [y0, lo] = rings[k], [y1, hi] = rings[k + 1];
    if ((i + k) % 2) { tri([lo[i], y0], [hi[i], y1], [lo[j], y0], flip); tri([lo[j], y0], [hi[i], y1], [hi[j], y1], flip); }
    else { tri([lo[i], y0], [hi[i], y1], [hi[j], y1], flip); tri([lo[i], y0], [hi[j], y1], [lo[j], y0], flip); }
  }
  for (const [y, q, up] of [[rings[3][0], rings[3][1], true], [rings[0][0], rings[0][1], false]] as Array<[number, THREE.Vector2[], boolean]>) {
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(q, [])) tri([q[a], y], [q[b], y], [q[c], y], flip !== up);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const straight = (p: THREE.Vector3): boolean => {
    // Which outline edge is this, and did it tear?
    const u = p.getComponent(long), v = p.getComponent(short);
    let best = 0, bd = Infinity;
    for (let i = 0; i < N; i++) { const dd = (pts[i].p.x - u) ** 2 + (pts[i].p.y - v) ** 2; if (dd < bd) { bd = dd; best = i; } }
    return pts[best].torn <= chip;
  };
  return dressBlock(g, null, (n, p) => Math.abs(n.getComponent(thin)) < 0.75 && !straight(p), r() * 7);
}

/** One loose piece: a handful of flat fracture faces with sharp edges. */
export function buildShard(seed: number, sx: number, sy: number, sz: number): THREE.BufferGeometry {
  const r = lcg(seed * 7919 + 13), pts: THREE.Vector3[] = [];
  for (let i = 0; i < 11; i++) {
    const a = r() * Math.PI * 2, y = r() < 0.6 ? (r() < 0.5 ? -0.5 : 0.5) : r() - 0.5, q = 0.62 + r() * 0.38;
    pts.push(new THREE.Vector3(Math.cos(a) * q * sx, y * sy, Math.sin(a) * q * sz));
  }
  const g = new ConvexGeometry(pts);
  g.deleteAttribute('uv');
  return g;
}
