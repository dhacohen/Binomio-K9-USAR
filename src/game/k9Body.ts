import { NavPoint, SolidField } from './solids';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export interface Leap { t: number; dur: number; x0: number; y0: number; z0: number; x1: number; y1: number; z1: number; apex: number }

/**
 * The dog as a body with length and weight. It can only be where hips, chest and head all fit; it turns its shoulders
 * first, brakes for corners, backs out of dead ends, crawls where the roof is low and springs onto ledges.
 */
export class K9Body {
  public x = 0;
  public y = 0;
  public z = 0;
  public yaw = 0;
  /** Along the body, m/s; negative while backing out. */
  public speed = 0;
  public leap: Leap | null = null;
  /** Seconds spent wanting to move without managing to. */
  public stuck = 0;
  public len = 1;
  private path: NavPoint[] = [];
  private at = 0;
  private goal: [number, number, number] | null = null;
  private pathAge = 0;
  private side = 1;
  private backing = 0;
  private person: Array<[number, number, number]> = [];

  constructor(private field: SolidField) {}

  public place(x: number, z: number, yaw: number, y: number, exact = false): void {
    const i = this.field.nearest(x, z, y, 5);
    if (i >= 0 && !exact) {
      const p = this.field.point(i);
      if (Math.hypot(p.x - x, p.z - z) < 0.2) { p.x = x; p.z = z; }
      x = p.x; z = p.z; y = p.y;
      // Face a way in which the whole body fits
      for (let k = 0; k < 16; k++) {
        const a = yaw + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * Math.PI) / 8;
        if (this.field.fits(x, z, y, Math.sin(a), Math.cos(a), this.len)) { yaw = a; break; }
      }
    }
    this.x = x; this.y = this.field.floor(x, z, y); this.z = z; this.yaw = yaw;
    this.speed = 0;
    this.leap = null;
    this.stuck = 0;
    this.backing = 0;
    this.clear();
  }

  public clear(): void { this.path = []; this.at = 0; this.goal = null; }

  /** People move: the dog never overlaps them. [x, z, radius] */
  public setPeople(p: Array<[number, number, number]>): void { this.person = p; }

  /** Metres left on the current route. */
  public get left(): number {
    if (!this.path.length) return 0;
    let d = 0, x = this.x, z = this.z;
    for (let i = this.at; i < this.path.length; i++) { d += Math.hypot(this.path[i].x - x, this.path[i].z - z); x = this.path[i].x; z = this.path[i].z; }
    return d;
  }

  /** Heads for a place by a route that a dog can really take. Null when there is none. */
  public steer(dt: number, tx: number, tz: number, ty: number): number | null {
    if (this.leap) return this.yaw;
    this.pathAge += dt;
    const g = this.goal;
    const moved = g ? Math.hypot(g[0] - tx, g[1] - tz) : 99;
    if (!g || moved > 0.7 || (moved > 0.2 && this.pathAge > 0.5) || (this.stuck > 0.5 && this.pathAge > 0.6)) {
      this.goal = [tx, tz, ty];
      this.pathAge = 0;
      this.at = 0;
      // Straight there when nothing is in the way
      const dx = tx - this.x, dz = tz - this.z, d = Math.hypot(dx, dz);
      const n = this.field.node(tx, tz, ty, 0.6, 0.9);
      const open = n >= 0 && this.stuck < 0.3 && this.field.free(this.x, this.z, this.y, dx / (d || 1), dz / (d || 1), d) >= d - 0.13;
      this.path = open ? [{ x: tx, y: this.field.point(n).y, z: tz, leap: false }] : this.field.path(this.x, this.z, this.y, tx, tz, ty) ?? [];
    }
    if (!this.path.length) return null;
    // Aim at the farthest visible point just ahead: rounds corners instead of ticking from cell to cell
    while (this.at < this.path.length - 1 && !this.path[this.at + 1].leap && Math.hypot(this.path[this.at].x - this.x, this.path[this.at].z - this.z) < 0.3) this.at++;
    let aim = this.at;
    for (let i = this.at; i < this.path.length; i++) {
      const p = this.path[i];
      if (p.leap) break;
      const dx = p.x - this.x, dz = p.z - this.z, d = Math.hypot(dx, dz);
      if (d > 2.2 && i > this.at) break;
      if (d > 0.35 && this.field.free(this.x, this.z, this.y, dx / d, dz / d, d) < d - 0.13) break;
      aim = i;
    }
    this.at = Math.max(this.at, aim);
    const p = this.path[this.at], nx = this.path[this.at + 1];
    const d = Math.hypot(p.x - this.x, p.z - this.z);
    if (nx?.leap && d < 0.22) {
      const h = Math.atan2(nx.x - this.x, nx.z - this.z);
      if (Math.abs(wrap(h - this.yaw)) < 0.2) this.jump(nx);
      return h;
    }
    return Math.atan2(p.x - this.x, p.z - this.z);
  }

  /** True while the route needs the dog to line up for a jump just ahead. */
  public get jumpAhead(): boolean {
    const nx = this.path[this.at + 1];
    return !!nx?.leap && Math.hypot(this.path[this.at].x - this.x, this.path[this.at].z - this.z) < 1.1;
  }

  private jump(p: NavPoint): void {
    const up = p.y - this.y;
    this.leap = { t: 0, dur: 0.46 + Math.abs(up) * 0.16, x0: this.x, y0: this.y, z0: this.z, x1: p.x, y1: p.y, z1: p.z, apex: up > 0 ? 0.1 + up * 0.38 : 0.12 };
    this.at++;
  }

  /** Bends a wished heading around whatever is in the way, keeping to one side until it is past. */
  public avoid(h: number, look: number): number {
    const f = this.field;
    const probe = (a: number) => f.free(this.x, this.z, this.y, Math.sin(a), Math.cos(a), look);
    if (probe(h) >= look - 0.01) return h;
    let best = h, bs = -Infinity;
    for (let k = 1; k <= 7; k++) for (const s of [this.side, -this.side]) {
      const a = h + s * k * 0.42, d = probe(a);
      const score = Math.min(1, d / look) * 2.4 - k * 0.24 - (s === this.side ? 0 : 0.3) - Math.abs(wrap(a - this.yaw)) * 0.12;
      if (score > bs) { bs = score; best = a; if (s !== this.side) { /* switches only if clearly better */ } }
    }
    this.side = Math.sign(wrap(best - h)) || this.side;
    return best;
  }

  private ok(x: number, z: number, yaw: number, head: boolean): boolean {
    const dx = Math.sin(yaw), dz = Math.cos(yaw);
    if (!this.field.fits(x, z, this.y, dx, dz, this.len, head)) return false;
    for (const [px, pz, r] of this.person) {
      for (const o of [-0.34, -0.1, 0.16, 0.4, 0.56]) {
        const d = Math.hypot(x + dx * o * this.len - px, z + dz * o * this.len - pz), need = r + (o > 0.3 ? 0.09 : 0.16);
        // Already too close (someone walked into the dog): only moves that open the gap are allowed
        if (d < need && d <= Math.hypot(this.x + Math.sin(this.yaw) * o * this.len - px, this.z + Math.cos(this.yaw) * o * this.len - pz) + 1e-4) return false;
      }
    }
    return true;
  }

  /** Someone is walking into the dog: it steps out of the way. Returns true while still touching. */
  public yieldTo(dt: number): boolean {
    let touching = false;
    if (this.leap) return false;
    for (const [px, pz, r] of this.person) for (const o of [-0.3, 0, 0.3, 0.5]) {
      const bx = this.x + Math.sin(this.yaw) * o * this.len, bz = this.z + Math.cos(this.yaw) * o * this.len;
      const d = Math.hypot(bx - px, bz - pz);
      if (d >= r + 0.16) continue;
      touching = true;
      const ux = (bx - px) / (d || 1), uz = (bz - pz) / (d || 1), s = Math.min(1.9 * dt, r + 0.17 - d);
      for (const a of [0, 0.7, -0.7, 1.3, -1.3]) {
        const c = Math.cos(a), q = Math.sin(a), nx = this.x + (ux * c - uz * q) * s, nz = this.z + (ux * q + uz * c) * s;
        if (this.field.fits(nx, nz, this.y, Math.sin(this.yaw), Math.cos(this.yaw), this.len, false)) { this.x = nx; this.z = nz; return true; }
      }
    }
    return touching;
  }

  /** Advances one frame toward a heading at a wished speed. */
  public move(dt: number, heading: number, want: number, turnRate: number, accel: number, headFree = true): void {
    if (this.leap) {
      const l = this.leap;
      l.t = Math.min(1, l.t + dt / l.dur);
      const s = l.t;
      this.x = l.x0 + (l.x1 - l.x0) * s;
      this.z = l.z0 + (l.z1 - l.z0) * s;
      this.y = l.y0 + (l.y1 - l.y0) * s * s * (3 - 2 * s) + l.apex * 4 * s * (1 - s);
      this.speed = Math.hypot(l.x1 - l.x0, l.z1 - l.z0) / l.dur;
      if (s >= 1) { this.leap = null; this.y = l.y1; this.speed *= 0.7; }
      return;
    }
    if (this.backing > 0) { this.backing -= dt; want = -0.55; }
    const err = wrap(heading - this.yaw);
    const tight = 1 - 0.8 * Math.min(1, Math.abs(err) / 1.5);
    // No faster than the free ground ahead allows
    const ahead = want > 0.3 ? this.field.free(this.x, this.z, this.y, Math.sin(this.yaw), Math.cos(this.yaw), Math.max(0.9, want * 0.55)) : 9;
    const brake = want > 0 ? Math.max(0.25, Math.sqrt(Math.max(0, ahead - 0.35) * 2 * 5)) : 9;
    const goal = want > 0 ? Math.min(want * tight, brake) : want;
    this.speed += clamp(goal - this.speed, -(accel * 1.7 + 2) * dt, accel * dt);
    // Slow and light it whips round on its hind legs; at speed it needs room
    const swift = 1 + 0.45 * Math.max(0, 1 - Math.abs(this.speed) / 1.6);
    const w = clamp(err * 7.5, -turnRate * swift, turnRate * swift) * (this.speed < -0.05 ? 0 : 1);
    const ny = this.yaw + w * dt, sp = this.speed * dt;
    const nx = this.x + Math.sin(ny) * sp, nz = this.z + Math.cos(ny) * sp;
    const ox = this.x, oz = this.z, oy = this.yaw;
    if (this.ok(nx, nz, ny, headFree)) { this.x = nx; this.z = nz; this.yaw = ny; }
    else {
      let done = false;
      // Slip past a corner: small sidesteps first, then turning or advancing alone
      for (const e of [0.03, -0.03, 0.07, -0.07]) {
        const k = Math.min(1, (Math.abs(this.speed) + 0.5) * dt / Math.abs(e)) * e;
        const sx = nx + Math.cos(ny) * k, sz = nz - Math.sin(ny) * k;
        if (this.ok(sx, sz, ny, headFree)) { this.x = sx; this.z = sz; this.yaw = ny; done = true; break; }
      }
      if (!done && this.ok(this.x + Math.sin(oy) * sp, this.z + Math.cos(oy) * sp, oy, headFree)) { this.x += Math.sin(oy) * sp; this.z += Math.cos(oy) * sp; done = true; }
      if (!done && Math.abs(w) > 0.02) {
        for (const [fx, fz] of [[0, 0], [-0.02, 0], [0.02, 0], [0, 0.02], [0, -0.02], [-0.03, 0.02], [-0.03, -0.02]]) {
          // Turns on the spot, shuffling the feet a little to make room
          const sx = this.x + Math.sin(oy) * fx + Math.cos(oy) * fz, sz = this.z + Math.cos(oy) * fx - Math.sin(oy) * fz;
          if (this.ok(sx, sz, ny, headFree)) { this.x = sx; this.z = sz; this.yaw = ny; done = true; break; }
        }
        this.speed *= Math.exp(-10 * dt);
      }
      if (!done) this.speed *= Math.exp(-14 * dt);
    }
    const got = Math.hypot(this.x - ox, this.z - oz);
    const wants = Math.abs(want) > 0.25 || Math.abs(err) > 0.5;
    if (wants && got < 0.12 * dt && Math.abs(wrap(this.yaw - oy)) < 0.25 * dt) this.stuck += dt; else this.stuck = Math.max(0, this.stuck - dt * 3);
    if (this.stuck > 0.45 && this.backing <= 0) { this.backing = 0.5 + Math.random() * 0.5; this.side *= -1; }
    if (this.stuck > 2.5) {
      // Wedged by something that moved: takes the nearest place where it fits
      const i = this.field.nearest(this.x, this.z, this.y, 2, false, 2);
      if (i >= 0) {
        const p = this.field.point(i), d = Math.hypot(p.x - this.x, p.z - this.z) || 1, s = Math.min(d, 0.8 * dt);
        this.x += ((p.x - this.x) / d) * s; this.z += ((p.z - this.z) / d) * s;
        this.yaw += 0.9 * dt * this.side;
      }
    }
    const f = this.field.floor(this.x, this.z, this.y);
    this.y += (f - this.y) * (1 - Math.exp(-13 * dt));
  }
}
