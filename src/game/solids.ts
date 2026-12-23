import * as THREE from 'three';

/**
 * What is solid in the world, taken from the very triangles that are drawn.
 *
 * Every mesh is voxelised into vertical columns of solid spans, and from those come the surfaces a dog can stand on
 * (ground, rubble, slab tops, the floor under a slab), how much headroom each has, and routes between them.
 * Nothing needs a hand-written collider: whatever is visible and rigid is also solid.
 */

const CS = 0.16;
/** Highest step taken without jumping. */
const STEP = 0.29;
/** A dog fits under anything that leaves this much headroom, crawling. */
export const CRAWL = 0.47;
const NONE = 1e6;

export interface NavPoint { x: number; y: number; z: number; leap: boolean }

class F32 {
  a = new Float32Array(1 << 16);
  n = 0;
  push(v: number): void {
    if (this.n === this.a.length) { const b = new Float32Array(this.n * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
}
class I32 {
  a = new Int32Array(1 << 16);
  n = 0;
  push(v: number): void {
    if (this.n === this.a.length) { const b = new Int32Array(this.n * 2); b.set(this.a); this.a = b; }
    this.a[this.n++] = v;
  }
}

const D8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]] as const;

export class SolidField {
  private readonly n: number;
  private readonly org: number;
  /** Solid spans per column, sorted by height. */
  private spanAt!: Uint32Array;
  private span!: Float32Array;
  /** Standing surfaces per column. */
  private nodeAt!: Uint32Array;
  private ny!: Float32Array;
  private ceil!: Float32Array;
  private col!: Uint32Array;
  /** Cells to the nearest place the body does not fit; 0 = does not fit here. */
  private room!: Uint8Array;
  private reach!: Uint8Array;
  /** Corners where a dog has already got wedged: possible, but it now prefers another way. */
  private bad!: Uint8Array;
  private links = new Map<number, number[]>();
  private g!: Float32Array;
  private from!: Int32Array;
  private stamp!: Uint32Array;
  private closed!: Uint32Array;
  private run = 0;

  constructor(root: THREE.Object3D, private readonly radius: number, private readonly terrain: (x: number, z: number) => number, seeds: Array<[number, number]>) {
    this.n = Math.ceil((radius * 2 + 1) / CS);
    this.org = (-this.n * CS) / 2;
    this.voxelise(root);
    this.surfaces();
    this.connect(seeds);
  }

  private c(v: number): number { return Math.floor((v - this.org) / CS); }

  private voxelise(root: THREE.Object3D): void {
    const N = this.n, org = this.org, R = this.radius + 1;
    const sc = new I32(), s0 = new F32(), s1 = new F32(); // surface spans
    const xc = new I32(), xy = new F32(); // signed crossings of the column centre; the sign rides in the column index
    const poly = [new Float32Array(48), new Float32Array(48)], row = new Float32Array(48);
    const clip = (src: Float32Array, dst: Float32Array, n: number, ax: number, lim: number, keepAbove: boolean): number => {
      let m = 0;
      for (let i = 0; i < n; i++) {
        const a = i * 3, b = ((i + 1) % n) * 3;
        const da = keepAbove ? src[a + ax] - lim : lim - src[a + ax], db = keepAbove ? src[b + ax] - lim : lim - src[b + ax];
        if (da >= 0) { dst[m * 3] = src[a]; dst[m * 3 + 1] = src[a + 1]; dst[m * 3 + 2] = src[a + 2]; m++; }
        if (da >= 0 !== db >= 0) {
          const t = da / (da - db);
          for (let k = 0; k < 3; k++) dst[m * 3 + k] = src[a + k] + (src[b + k] - src[a + k]) * t;
          m++;
        }
      }
      return m;
    };
    const tri = (ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, closed: boolean): void => {
      const x0 = Math.max(0, Math.floor((Math.min(ax, bx, cx) - org) / CS)), x1 = Math.min(N - 1, Math.floor((Math.max(ax, bx, cx) - org) / CS));
      const z0 = Math.max(0, Math.floor((Math.min(az, bz, cz) - org) / CS)), z1 = Math.min(N - 1, Math.floor((Math.max(az, bz, cz) - org) / CS));
      if (x1 < x0 || z1 < z0) return;
      if (x0 === x1 && z0 === z1) {
        sc.push(z0 * N + x0); s0.push(Math.min(ay, by, cy)); s1.push(Math.max(ay, by, cy));
      } else {
        for (let z = z0; z <= z1; z++) {
          const P = poly[0], Q = poly[1];
          P[0] = ax; P[1] = ay; P[2] = az; P[3] = bx; P[4] = by; P[5] = bz; P[6] = cx; P[7] = cy; P[8] = cz;
          let m = clip(P, Q, 3, 2, org + z * CS, true);
          m = clip(Q, P, m, 2, org + (z + 1) * CS, false);
          if (m < 3) continue;
          for (let i = 0; i < m * 3; i++) row[i] = P[i];
          for (let x = x0; x <= x1; x++) {
            let k = clip(row, Q, m, 0, org + x * CS, true);
            k = clip(Q, P, k, 0, org + (x + 1) * CS, false);
            if (k < 3) continue;
            let lo = Infinity, hi = -Infinity;
            for (let i = 0; i < k; i++) { const y = P[i * 3 + 1]; if (y < lo) lo = y; if (y > hi) hi = y; }
            sc.push(z * N + x); s0.push(lo); s1.push(hi);
          }
        }
      }
      if (!closed) return;
      const cr = (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
      if (Math.abs(cr) < 1e-10) return;
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const px = org + (x + 0.5) * CS, pz = org + (z + 0.5) * CS;
        const u = ((px - ax) * (cz - az) - (pz - az) * (cx - ax)) / cr;
        if (u < 0 || u > 1) continue;
        const v = ((bx - ax) * (pz - az) - (bz - az) * (px - ax)) / cr;
        if (v < 0 || u + v > 1) continue;
        xc.push((z * N + x) * 2 + (cr < 0 ? 1 : 0));
        xy.push(ay + (by - ay) * u + (cy - ay) * v);
      }
    };

    root.updateMatrixWorld(true);
    const m = new THREE.Matrix4(), v = new THREE.Vector3(), box = new THREE.Box3();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Matrix4, closed: boolean): void => {
      if (!geo.boundingBox) geo.computeBoundingBox();
      box.copy(geo.boundingBox!).applyMatrix4(mat);
      // Gravel is texture underfoot, not an obstacle
      if (Math.max(box.max.x - box.min.x, box.max.y - box.min.y, box.max.z - box.min.z) < 0.1) return;
      if (box.min.x > R || box.max.x < -R || box.min.z > R || box.max.z < -R) return;
      const p = geo.attributes.position, ix = geo.index, n = ix ? ix.count : p.count;
      const w = new Float32Array(p.count * 3);
      const M = mat.elements, raw = (p as THREE.BufferAttribute).isBufferAttribute && !p.normalized ? p.array : null;
      if (raw) {
        for (let i = 0, k = 0; i < p.count; i++, k += 3) {
          const x = raw[k], y = raw[k + 1], z = raw[k + 2];
          w[k] = M[0] * x + M[4] * y + M[8] * z + M[12]; w[k + 1] = M[1] * x + M[5] * y + M[9] * z + M[13]; w[k + 2] = M[2] * x + M[6] * y + M[10] * z + M[14];
        }
      } else for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(mat); w[i * 3] = v.x; w[i * 3 + 1] = v.y; w[i * 3 + 2] = v.z; }
      for (let i = 0; i < n; i += 3) {
        const a = (ix ? ix.getX(i) : i) * 3, b = (ix ? ix.getX(i + 1) : i + 1) * 3, c = (ix ? ix.getX(i + 2) : i + 2) * 3;
        tri(w[a], w[a + 1], w[a + 2], w[b], w[b + 1], w[b + 2], w[c], w[c + 1], w[c + 2], closed);
      }
    };
    const person = new THREE.CylinderGeometry(0.3, 0.27, 1.8, 10);
    person.translate(0, 0.9, 0);
    const visit = (o: THREE.Object3D): void => {
      if (o.userData.soft || (!o.visible && !o.userData.solid)) return;
      if (o.userData.person) { add(person, o.matrixWorld, true); return; }
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) {
        const mat = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial;
        if (o.userData.solid || !((mat as unknown as THREE.ShaderMaterial).isShaderMaterial || mat.alphaTest > 0 || mat.transparent)) {
          const closed = mat.side !== THREE.DoubleSide && !o.userData.solid;
          const im = mesh as unknown as THREE.InstancedMesh;
          if (im.isInstancedMesh) {
            for (let i = 0; i < im.count; i++) { im.getMatrixAt(i, m); m.premultiply(mesh.matrixWorld); add(mesh.geometry, m, closed); }
          } else add(mesh.geometry, mesh.matrixWorld, closed);
        }
      }
      for (const ch of o.children) visit(ch);
    };
    visit(root);
    person.dispose();

    // Interiors: walk each column from the top and keep what lies inside a closed body
    const total = N * N;
    const cnt = new Uint32Array(total + 1);
    for (let i = 0; i < xc.n; i++) cnt[(xc.a[i] >> 1) + 1]++;
    for (let i = 0; i < total; i++) cnt[i + 1] += cnt[i];
    const ord = new Uint32Array(xc.n), at = cnt.slice();
    for (let i = 0; i < xc.n; i++) ord[at[xc.a[i] >> 1]++] = i;
    for (let q = 0; q < total; q++) {
      if (cnt[q + 1] === cnt[q]) continue;
      const list = Array.from(ord.subarray(cnt[q], cnt[q + 1])).sort((a, b) => xy.a[b] - xy.a[a]);
      let w = 0, top = 0;
      for (const i of list) {
        const up = xc.a[i] & 1;
        if (up) { if (w === 0) top = xy.a[i]; w++; } else if (w > 0) { w--; if (w === 0) { sc.push(q); s0.push(xy.a[i]); s1.push(top); } }
      }
      if (w > 0) {
        // A mound is an open shell lying on the ground: full underneath. Anything higher is just a sheet
        const g = this.terrain(this.org + ((q % N) + 0.5) * CS, this.org + (Math.floor(q / N) + 0.5) * CS);
        sc.push(q); s0.push(top < g + 1.3 ? -50 : top - 0.02); s1.push(top);
      }
    }

    // Merge every column's spans
    const c2 = new Uint32Array(total + 1);
    for (let i = 0; i < sc.n; i++) c2[sc.a[i] + 1]++;
    for (let i = 0; i < total; i++) c2[i + 1] += c2[i];
    const o2 = new Uint32Array(sc.n), a2 = c2.slice();
    for (let i = 0; i < sc.n; i++) o2[a2[sc.a[i]]++] = i;
    const out = new F32();
    this.spanAt = new Uint32Array(total + 1);
    for (let q = 0; q < total; q++) {
      this.spanAt[q] = out.n / 2;
      if (c2[q + 1] === c2[q]) continue;
      const seg = o2.subarray(c2[q], c2[q + 1]);
      if (seg.length > 1) seg.sort((a, b) => s0.a[a] - s0.a[b]);
      let lo = s0.a[seg[0]], hi = s1.a[seg[0]];
      for (let i = 1; i < seg.length; i++) {
        const a = s0.a[seg[i]], b = s1.a[seg[i]];
        if (a <= hi + 0.06) { if (b > hi) hi = b; } else { out.push(lo); out.push(hi); lo = a; hi = b; }
      }
      out.push(lo); out.push(hi);
    }
    this.spanAt[total] = out.n / 2;
    this.span = out.a.slice(0, out.n);
  }

  private surfaces(): void {
    const N = this.n, total = N * N;
    const ny = new F32(), ce = new F32(), col = new I32();
    this.nodeAt = new Uint32Array(total + 1);
    const S = this.span;
    for (let q = 0; q < total; q++) {
      this.nodeAt[q] = ny.n;
      const x = this.org + ((q % N) + 0.5) * CS, z = this.org + (Math.floor(q / N) + 0.5) * CS;
      if (x * x + z * z > this.radius * this.radius) continue;
      let y = this.terrain(x, z);
      for (let i = this.spanAt[q]; i < this.spanAt[q + 1]; i++) {
        const lo = S[i * 2], hi = S[i * 2 + 1];
        if (hi <= y) continue;
        if (lo - y >= CRAWL) { ny.push(y); ce.push(lo); col.push(q); }
        y = hi;
      }
      ny.push(y); ce.push(y + NONE); col.push(q);
    }
    this.nodeAt[total] = ny.n;
    this.ny = ny.a.slice(0, ny.n);
    this.ceil = ce.a.slice(0, ce.n);
    this.col = Uint32Array.from(col.a.subarray(0, col.n));
    const M = this.ny.length;
    const free = new Uint8Array(M), head = Float32Array.from(this.ceil);
    for (let i = 0; i < M; i++) {
      const y = this.ny[i], q = this.col[i], cx = q % N, cz = Math.floor(q / N);
      if (cx < 2 || cz < 2 || cx > N - 3 || cz > N - 3) continue;
      let ok = true, c = this.ceil[i];
      for (let dz = -1; ok && dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const b = this.blockAt(q + dz * N + dx, y + 0.3, y + CRAWL);
        if (b === -NONE) { ok = false; break; }
        if (b < c) c = b;
      }
      if (ok) {
        // Too steep to stand on
        for (const [dx, dz] of [[1, 0], [0, 1]]) {
          const a = this.floorIn(q + dz * N + dx, y, 0.6), b = this.floorIn(q - dz * N - dx, y, 0.6);
          if (Math.abs(a - b) > 0.4 && Math.abs(a - y) > 0.1 && Math.abs(b - y) > 0.1) ok = false;
        }
      }
      if (ok) free[i] = 1;
      head[i] = c;
    }
    this.ceil = head;
    // Distance to the nearest place that does not fit, up to 8 cells
    this.room = new Uint8Array(M).fill(9);
    let front: number[] = [];
    for (let i = 0; i < M; i++) if (!free[i]) { this.room[i] = 0; front.push(i); }
    for (let i = 0; i < M; i++) {
      if (!free[i]) continue;
      for (let k = 0; k < 8; k++) if (this.step(i, k, 0.6) < 0) { this.room[i] = 1; front.push(i); break; }
    }
    for (let d = 1; d < 9; d++) {
      const next: number[] = [];
      for (const i of front) for (let k = 0; k < 8; k++) {
        const j = this.step(i, k, 0.6);
        if (j >= 0 && this.room[j] > d) { this.room[j] = d; next.push(j); }
      }
      front = d === 1 ? next.concat(front.filter((i) => this.room[i] === 1)) : next;
    }
  }

  /** Lowest solid above `lo` in a column; -NONE when something solid already sits between lo and hi. */
  private blockAt(q: number, lo: number, hi: number): number {
    const S = this.span;
    for (let i = this.spanAt[q]; i < this.spanAt[q + 1]; i++) {
      if (S[i * 2 + 1] <= lo) continue;
      return S[i * 2] < hi ? -NONE : S[i * 2];
    }
    return NONE * 2;
  }

  private floorIn(q: number, y: number, tol: number): number {
    let best = y, bd = tol;
    for (let i = this.nodeAt[q]; i < this.nodeAt[q + 1]; i++) { const d = Math.abs(this.ny[i] - y); if (d < bd) { bd = d; best = this.ny[i]; } }
    return best;
  }

  private step(i: number, k: number, tol = STEP): number {
    const q = this.col[i] + D8[k][1] * this.n + D8[k][0];
    if (q < 0 || q >= this.n * this.n) return -1;
    let best = -1, bd = tol;
    for (let j = this.nodeAt[q]; j < this.nodeAt[q + 1]; j++) { const d = Math.abs(this.ny[j] - this.ny[i]); if (d <= bd) { bd = d; best = j; } }
    return best;
  }

  private connect(seeds: Array<[number, number]>): void {
    const M = this.ny.length;
    this.bad = new Uint8Array(M);
    this.g = new Float32Array(M);
    this.from = new Int32Array(M);
    this.stamp = new Uint32Array(M);
    this.closed = new Uint32Array(M);
    this.findLeaps();
    this.reach = new Uint8Array(M);
    // 1 = could squeeze in, 2 = a whole dog gets there and can turn round
    for (const need of [1, 2]) {
      const q: number[] = [];
      for (const [x, z] of seeds) { const s = this.nearest(x, z, this.terrain(x, z), 3, false, need); if (s >= 0 && this.reach[s] < need) { this.reach[s] = need; q.push(s); } }
      for (let h = 0; h < q.length; h++) {
        const i = q[h];
        for (let k = 0; k < 8; k++) { const j = this.step(i, k); if (j >= 0 && this.room[j] >= need && this.reach[j] < need) { this.reach[j] = need; q.push(j); } }
        for (const j of this.links.get(i) ?? []) if (this.reach[j] < need && this.room[j] >= need) { this.reach[j] = need; q.push(j); }
      }
    }
  }

  /** Slab edges and ledges a dog can spring onto or off: run-up below, landing room on top. */
  private findLeaps(): void {
    const used = new Set<number>();
    for (let i = 0; i < this.ny.length; i++) {
      if (!this.room[i]) continue;
      const q = this.col[i], x = this.org + ((q % this.n) + 0.5) * CS, z = this.org + (Math.floor(q / this.n) + 0.5) * CS, y = this.ny[i];
      if (y < this.terrain(x, z) + 0.3) continue;
      for (let k = 0; k < 8; k++) {
        const s = k & 1 ? Math.SQRT1_2 : 1, dx = D8[k][0] * s, dz = D8[k][1] * s;
        if (this.node(x + dx * CS * 1.6, z + dz * CS * 1.6, y, 0.3, 0.3) >= 0) continue; // still on the slab: not an edge
        const key = (Math.round(x / 0.5) + 100) * 4000 + (Math.round(z / 0.5) + 100) * 8 + k;
        if (used.has(key)) continue;
        const top = this.node(x - dx * 0.42, z - dz * 0.42, y, 0.25, 0.25);
        if (top < 0 || !this.room[top] || !this.fits(x - dx * 0.42, z - dz * 0.42, this.ny[top], -dx, -dz)) continue;
        const bx = x + dx * 0.92, bz = z + dz * 0.92;
        const low = this.node(bx, bz, y - 0.5, 0.28, 0.35);
        if (low < 0 || this.room[low] < 3 || this.room[top] < 2 || this.ny[top] - this.ny[low] < 0.28 || this.ny[top] - this.ny[low] > 0.85) continue;
        if (!this.fits(bx, bz, this.ny[low], -dx, -dz)) continue;
        // Headroom all along the arc
        let ok = true;
        for (let t = 0; ok && t <= 1.4; t += CS * 0.9) {
          const yy = Math.max(y, this.ny[low]) + 0.06;
          if (this.solid(bx - dx * t, bz - dz * t, yy, yy + 0.8)) ok = false;
        }
        if (!ok) continue;
        used.add(key);
        const add = (a: number, b: number) => { const l = this.links.get(a); if (l) l.push(b); else this.links.set(a, [b]); };
        add(low, top);
        add(top, low);
      }
    }
  }

  // ---- Queries ----

  /** Standing surface nearest in height, or -1. */
  public node(x: number, z: number, y: number, up = 0.36, down = 0.7): number {
    const cx = this.c(x), cz = this.c(z);
    if (cx < 0 || cz < 0 || cx >= this.n || cz >= this.n) return -1;
    const q = cz * this.n + cx;
    let best = -1, bd = Infinity;
    for (let i = this.nodeAt[q]; i < this.nodeAt[q + 1]; i++) {
      const d = this.ny[i] - y;
      if (d > up || d < -down) continue;
      if (Math.abs(d) < bd) { bd = Math.abs(d); best = i; }
    }
    return best;
  }

  /** Height of the surface underfoot near height y. */
  public floor(x: number, z: number, y: number, up = 0.45): number {
    const i = this.node(x, z, y, up, 1.2);
    return i >= 0 ? this.ny[i] : Math.max(this.terrain(x, z), y - 1.2);
  }

  public fitsAt(x: number, z: number, y: number): boolean {
    const i = this.node(x, z, y);
    return i >= 0 && this.room[i] > 0;
  }

  /** Free space around a point in metres (0 = does not fit). */
  public roomAt(x: number, z: number, y: number): number {
    const i = this.node(x, z, y);
    return i < 0 ? 0 : this.room[i] * CS;
  }

  public headroom(x: number, z: number, y: number): number {
    const i = this.node(x, z, y);
    return i < 0 ? 9 : Math.min(9, this.ceil[i] - this.ny[i]);
  }

  /** The whole length of the dog, hips to muzzle, along direction (dx, dz). */
  public fits(x: number, z: number, y: number, dx: number, dz: number, len = 1, head = true): boolean {
    let h = y;
    const c = this.node(x, z, y);
    if (c < 0 || !this.room[c]) return false;
    const y0 = this.ny[c];
    h = y0;
    for (const o of [0.14, 0.28, 0.42, 0.56]) {
      if (o > 0.4 && !head) break;
      const i = this.node(x + dx * o * len, z + dz * o * len, h, STEP, o > 0.4 ? 0.9 : 0.5);
      if (i < 0 || !this.room[i]) return false;
      if (o < 0.4) h = this.ny[i];
    }
    h = y0;
    for (const o of [0.14, 0.28, 0.4]) {
      const i = this.node(x - dx * o * len, z - dz * o * len, h, STEP, 0.5);
      if (i < 0 || !this.room[i]) return false;
      h = this.ny[i];
    }
    return true;
  }

  /** Where people stand: routes go round them if there is room. [x, z, radius] */
  public people: Array<[number, number, number]> = [];

  private near(i: number): number {
    if (!this.people.length) return 0;
    const p = this.point(i);
    for (const [x, z, r] of this.people) if (Math.hypot(p.x - x, p.z - z) < r + 0.26) return 7;
    return 0;
  }

  /** Underside of whatever is overhead at this very column. */
  public roof(x: number, z: number, y: number): number {
    const cx = this.c(x), cz = this.c(z);
    if (cx < 0 || cz < 0 || cx >= this.n || cz >= this.n) return y + 9;
    const S = this.span, q = cz * this.n + cx;
    for (let i = this.spanAt[q]; i < this.spanAt[q + 1]; i++) if (S[i * 2 + 1] > y + 0.3) return Math.max(S[i * 2], y + 0.3);
    return y + 9;
  }

  public shun(x: number, z: number, y: number, r = 2, by = 1): void {
    for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      const i = this.node(x + dx * CS, z + dz * CS, y);
      if (i >= 0 && this.room[i] < 4 && this.bad[i] < 4) this.bad[i] = Math.min(4, this.bad[i] + by);
    }
  }

  public solid(x: number, z: number, y0: number, y1: number): boolean {
    const cx = this.c(x), cz = this.c(z);
    if (cx < 0 || cz < 0 || cx >= this.n || cz >= this.n) return false;
    return this.blockAt(cz * this.n + cx, y0, y1) === -NONE;
  }

  /** Metres that can be walked from a point in a straight line before something is in the way. */
  public free(x: number, z: number, y: number, dx: number, dz: number, max: number): number {
    let h = y;
    for (let t = 0.1; t <= max; t += 0.12) {
      const i = this.node(x + dx * t, z + dz * t, h, STEP, 0.34);
      if (i < 0 || !this.room[i]) return t - 0.12;
      h = this.ny[i];
    }
    return max;
  }

  /** Reachable place to stand closest to a point. */
  public nearest(x: number, z: number, y: number, max = 6, reachable = true, minRoom = 1): number {
    const cx = this.c(x), cz = this.c(z), R = Math.ceil(max / CS);
    let best = -1, bd = Infinity;
    for (let r = 0; r <= R && (r - 1) * CS < bd; r++) for (let dz = -r; dz <= r; dz++) {
      const edge = Math.abs(dz) === r;
      for (let dx = -r; dx <= r; dx += edge || r === 0 ? 1 : 2 * r) {
        const a = cx + dx, b = cz + dz;
        if (a < 0 || b < 0 || a >= this.n || b >= this.n) continue;
        const q = b * this.n + a;
        for (let i = this.nodeAt[q]; i < this.nodeAt[q + 1]; i++) {
          if (this.room[i] < minRoom || (reachable && (this.reach[i] < 2 || this.bad[i] > 0))) continue;
          const d = Math.hypot(dx * CS, dz * CS, (this.ny[i] - y) * 2);
          if (d < bd) { bd = d; best = i; }
        }
      }
    }
    return best;
  }

  public point(i: number): NavPoint {
    const q = this.col[i];
    return { x: this.org + ((q % this.n) + 0.5) * CS, y: this.ny[i], z: this.org + (Math.floor(q / this.n) + 0.5) * CS, leap: false };
  }

  public reachable(x: number, z: number, y: number): boolean {
    const i = this.node(x, z, y, 0.6, 0.9);
    return i >= 0 && this.room[i] > 1 && this.reach[i] > 1;
  }

  /** Places to stand around a point, nearest ring first; used to find where a buried scent can be worked. */
  public ring(x: number, z: number, y: number, max: number): NavPoint[] {
    const out: Array<[number, NavPoint]> = [];
    for (let r = 0; r <= max; r += 0.2) for (let k = 0; k < (r ? 24 : 1); k++) {
      const a = (k / 24) * Math.PI * 2, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r;
      const i = this.node(px, pz, y, 0.7, 0.9);
      if (i >= 0 && this.room[i] > 1 && this.reach[i] > 1 && this.fits(px, pz, this.ny[i], (x - px) / (r || 1), (z - pz) / (r || 1), 1, false)) out.push([r + Math.abs(this.ny[i] - y), { x: px, y: this.ny[i], z: pz, leap: false }]);
    }
    out.sort((a, b) => a[0] - b[0]);
    const near = out.length ? out[0][0] : 0;
    return out.filter((p) => p[0] < near + 0.7).map((p) => p[1]);
  }

  /** Route for a dog: prefers a little space around it, climbs or jumps when that is shorter. */
  public path(x: number, z: number, y: number, tx: number, tz: number, ty: number): NavPoint[] | null {
    let s = this.node(x, z, y);
    if (s < 0 || !this.room[s]) s = this.nearest(x, z, y, 1.6, false);
    let e = this.node(tx, tz, ty, 0.6, 0.9);
    if (e < 0 || !this.room[e] || !this.reach[e]) e = this.nearest(tx, tz, ty, 4);
    if (s < 0 || e < 0) return null;
    const run = ++this.run, N = this.n, ex = this.col[e] % N, ez = Math.floor(this.col[e] / N);
    const H = (i: number) => { const q = this.col[i], a = Math.abs((q % N) - ex), b = Math.abs(Math.floor(q / N) - ez); return (Math.max(a, b) + 0.414 * Math.min(a, b)) * 1.35; };
    const heap: number[] = [], key: number[] = [];
    const push = (i: number, k: number) => {
      let c = heap.length;
      heap.push(i); key.push(k);
      while (c > 0) { const p = (c - 1) >> 1; if (key[p] <= k) break; heap[c] = heap[p]; key[c] = key[p]; c = p; }
      heap[c] = i; key[c] = k;
    };
    const pop = (): number => {
      const top = heap[0], li = heap.pop()!, lk = key.pop()!;
      const L = heap.length;
      if (L) {
        let c = 0;
        for (;;) {
          let d = c * 2 + 1;
          if (d >= L) break;
          if (d + 1 < L && key[d + 1] < key[d]) d++;
          if (key[d] >= lk) break;
          heap[c] = heap[d]; key[c] = key[d]; c = d;
        }
        heap[c] = li; key[c] = lk;
      }
      return top;
    };
    this.g[s] = 0; this.from[s] = -1; this.stamp[s] = run;
    push(s, H(s));
    let guard = 0, found = false;
    const relax = (i: number, j: number, cost: number) => {
      const g = this.g[i] + cost;
      if (this.stamp[j] === run && this.g[j] <= g) return;
      this.stamp[j] = run; this.g[j] = g; this.from[j] = i;
      push(j, g + H(j));
    };
    while (heap.length && guard++ < 40000) {
      const i = pop();
      if (i === e) { found = true; break; }
      if (this.closed[i] === run) continue;
      this.closed[i] = run;
      for (let k = 0; k < 8; k++) {
        const j = this.step(i, k);
        if (j < 0 || !this.room[j]) continue;
        const r = this.room[j], low = this.ceil[j] - this.ny[j];
        relax(i, j, (k & 1 ? 1.414 : 1) * (1 + (r < 4 ? (4 - r) * 0.4 : 0) + (this.reach[j] < 2 ? 5 : 0) + (low < 0.8 ? 0.8 : 0) + this.bad[j] * 30 + this.near(j)) + Math.abs(this.ny[j] - this.ny[i]) * 5);
      }
      const l = this.links.get(i);
      if (l) for (const j of l) relax(i, j, 14);
    }
    if (!found) return null;
    const out: NavPoint[] = [];
    for (let i = e; i >= 0; i = this.from[i]) {
      const p = this.point(i), f = this.from[i];
      if (f >= 0) { const a = this.col[i], b = this.col[f]; p.leap = Math.abs((a % N) - (b % N)) > 1 || Math.abs(Math.floor(a / N) - Math.floor(b / N)) > 1; }
      out.push(p);
    }
    return out.reverse();
  }

  /** Can a person stand here? Knee to head height, shoulders wide. */
  public personFits(x: number, z: number, y: number, tall: number): boolean {
    for (const [dx, dz] of [[0, 0], [0.26, 0], [-0.26, 0], [0, 0.26], [0, -0.26], [0.18, 0.18], [-0.18, 0.18], [0.18, -0.18], [-0.18, -0.18]])
      if (this.solid(x + dx, z + dz, y + 0.55, y + tall)) return false;
    return true;
  }
}
