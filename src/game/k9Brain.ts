import { K9Body } from './k9Body';
import { ScentField, ScentSource } from './scent';
import { SolidField } from './solids';

export interface BrainInput {
  dt: number;
  handlerX: number;
  handlerZ: number;
  handlerMoving: boolean;
  castYaw: number; // direction the handler sent the dog
  windX: number; // direction the air moves toward
  windZ: number;
  maxRadius: number;
  range: number; // how far the dog ranges from the handler
  gain: number; // breed, weather, heat and fatigue combined
  threshold: number;
  scent: number; // what reaches the nose now, 0..1
  walk: number; // this dog's gaits, m/s, already slowed by fatigue
  trot: number;
  gallop: number;
  vigour: number; // 0 exhausted .. 1 fresh
}

/** What the dog is doing with its body, read by the animation. */
export interface K9Posture {
  noseHigh: number; // 0 nose on the ground .. 1 reading the air
  headYaw: number; // where the head points relative to the chest
  low: number; // 0 upright .. 1 stalking
  tail: number; // -1 low and still .. 1 high and fast
  gesture: 'none' | 'paw' | 'shake' | 'poke';
  glance: boolean; // checks where the handler is
  /** 0 .. 1: muzzle raised above the back, tasting what comes down on the wind. */
  air?: number;
}

export interface BrainMove {
  heading: number;
  speed: number; // m/s
  turn: number; // rad/s
  accel: number;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(w: Array<[T, number]>): T => {
  let r = Math.random() * w.reduce((s, x) => s + Math.max(0, x[1]), 0);
  for (const [v, k] of w) { r -= Math.max(0, k); if (r <= 0) return v; }
  return w[0][0];
};

/** A slowly wandering value: never periodic, never the same twice. */
class Drift {
  v = 0;
  constructor(private readonly tau: number, private readonly size: number) {}
  step(dt: number): number {
    const k = Math.min(1, dt / this.tau);
    const n = Math.random() + Math.random() + Math.random() - 1.5;
    this.v += -this.v * k + n * 2 * this.size * Math.sqrt(2 * k);
    this.v = clamp(this.v, -2.6 * this.size, 2.6 * this.size);
    return this.v;
  }
}

type Mood = 'vent' | 'range' | 'quarter' | 'edges' | 'check' | 'poke' | 'circle' | 'glance' | 'shake' | 'interest' | 'return';

/**
 * How an air-scent dog works, after the published descriptions:
 *  - ranges fast while the air is empty and slows as soon as there is something in it (Jinn 2020: speed grows with
 *    distance from the scent, spread as wide as the mean; nose down only about a sixth of the time),
 *  - on first scent it halts, then works at about half speed for a few seconds before committing (Thesen 1993),
 *  - in the last five seconds before indicating it drops from a trot to a crawl (Kaufhold: 0.7 to 0.2 m/s),
 *  - follows the edges of objects, stops for a couple of seconds, loops back, checks on its handler.
 */
export class K9Brain {
  public readonly posture: K9Posture = { noseHigh: 0.6, headYaw: 0, low: 0, tail: 0, gesture: 'none', glance: false };
  private visited = new Map<number, number>();
  private clock = 0;
  private mood: Mood = 'range';
  private moodT = 0;
  private hasGoal = false;
  private detours = 0;
  private gx = 0;
  private gy = 0;
  private gz = 0;
  private pace = 1; // this stretch's pace, drawn anew with every change of mood
  private readonly drive = new Drift(0.9, 0.1);
  private readonly veer = new Drift(1.3, 0.16);
  private readonly nose = new Drift(0.8, 0.13);
  private readonly temper = rnd(0.88, 1.14); // no two outings alike
  private scan = 0;
  private scanTo = 0;
  private scanT = 0;
  private nodT = 1;
  private nodDown = false;
  private nodDeep = 1;
  private nodV = 0;
  private circleDir = 1;
  private faceYaw = 0;
  private sinceStop = 0;
  // Scent work
  private lost = 0;
  private castSide = 1;
  private castT = 0;
  private castN = 0;
  private castPause = 0;
  private contact = 0;
  private halt = 0;
  private decide = 0;
  private sure = false;
  private weave = 0;
  private weaveTo = 0;
  private weaveT = 0;
  private peak = 0;
  private peakX = 0;
  private peakZ = 0;
  private hot = 0;
  private hotX = 0;
  private hotZ = 0;
  private smooth = 0;

  constructor(private readonly field: SolidField, private readonly body: K9Body) {}

  public reset(): void {
    this.visited.clear();
    this.hot = 0;
    this.sent();
    this.beginTrack();
  }

  /** Just sent out: leaves with energy. */
  public sent(): void {
    this.hasGoal = false;
    this.mood = Math.random() < 0.7 ? 'range' : 'quarter';
    this.moodT = rnd(1.6, 4.2);
    this.pace = rnd(0.9, 1.15);
  }

  public newCast(): void { this.sent(); }

  /** Lost the plume for good: remember where it was strongest and work that corner, upwind first. */
  public leaveTrack(): void {
    if (this.peak > 0) { this.hotX = this.peakX; this.hotZ = this.peakZ; this.hot = 3; }
    this.hasGoal = false;
    this.mood = 'quarter';
    this.moodT = rnd(2, 5);
    this.pace = rnd(0.7, 0.95);
  }

  public beginTrack(): void {
    this.peak = 0;
    this.sure = false;
    this.lost = 0;
    this.castT = 0;
    this.castN = 0;
    this.castPause = 0;
    this.contact = 0;
    // Often the head snaps round and the dog stops dead; sometimes it whips round without breaking stride
    this.halt = Math.random() < 0.7 ? rnd(0.25, 0.9) : 0;
    this.decide = rnd(1.1, 3.6);
    this.smooth = 0;
  }

  public get lostFor(): number { return this.lost; }
  public get doing(): string { return this.mood; }

  private key(x: number, z: number): number { return (Math.floor(x / 3) + 64) * 128 + Math.floor(z / 3) + 64; }

  /** Head: quick shifts of attention with rests between them, not a pendulum. */
  private look(dt: number, wide: number, busy: number): number {
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = rnd(0.22, 1.1) / busy;
      this.scanTo = Math.random() < 0.3 ? rnd(-0.12, 0.12) : (this.scanTo > 0 ? -1 : 1) * rnd(0.25, 1) * (Math.random() < 0.2 ? -1 : 1) * wide;
    }
    this.scan += (this.scanTo - this.scan) * (1 - Math.exp(-dt * rnd(8, 14)));
    return this.scan;
  }

  /** Drops the nose for a quick check of something on the ground, then lifts it again: uneven and never on a beat. */
  private nod(dt: number, often: number): number {
    this.nodT -= dt;
    if (this.nodT <= 0) {
      this.nodDown = !this.nodDown && Math.random() < 0.85;
      this.nodT = this.nodDown ? rnd(0.18, 0.75) : rnd(0.35, 2.4) / often;
      this.nodDeep = rnd(0.55, 1);
    }
    this.nodV += ((this.nodDown ? this.nodDeep : 0) - this.nodV) * (1 - Math.exp(-dt * 11));
    return this.nodV;
  }

  /** Hind feet planted, chest down, muzzle in and out of the gap: never still for more than a few tenths of a second. */
  public sniffGap(dt: number, keen: number): K9Posture {
    const P = this.posture, dip = this.nod(dt, 3.2);
    P.gesture = 'poke';
    P.noseHigh = clamp(0.5 * (1 - dip) + this.nose.step(dt) * 0.8, 0, 0.7);
    P.headYaw = this.look(dt, 0.75, 2.4);
    P.low = 0.25 + 0.5 * dip;
    P.tail = clamp(keen + 0.25 * dip, 0, 1);
    P.glance = false;
    P.air = 0;
    return P;
  }

  private change(i: BrainInput): void {
    const b = this.body, f = this.field;
    const dH = Math.hypot(b.x - i.handlerX, b.z - i.handlerZ);
    const room = f.roomAt(b.x, b.z, b.y), low = f.headroom(b.x, b.z, b.y) < 0.95;
    const stopOk = this.sinceStop > 3.5 && !low ? 1 : 0;
    this.hasGoal = false;
    if (dH > i.range * 1.12) { this.mood = 'return'; this.moodT = 6; this.pace = rnd(0.85, 1.1); return; }
    this.mood = pick<Mood>([
      ['range', (this.mood === 'range' ? 0.35 : 1) * i.vigour * (room > 0.6 ? 1.1 : 0.2)],
      ['quarter', 2],
      ['edges', this.mood === 'edges' ? 0.3 : 1],
      ['check', 0.4 * stopOk],
      ['vent', 0.45 * stopOk * (b.y > 0.5 ? 1.8 : 1)],
      ['poke', room < 1.2 && this.mood !== 'poke' ? 0.9 : 0.12],
      ['circle', room > 1.1 && this.mood !== 'circle' ? 0.24 : 0],
      ['glance', 0.24 * stopOk * (dH > 4 ? 1.5 : 0.5)],
      ['shake', this.sinceStop > 12 && room > 0.4 ? 0.09 : 0],
    ]);
    this.moodT = { range: rnd(1.4, 4.2), quarter: rnd(2.5, 8), edges: rnd(2.2, 6.5), check: rnd(0.5, 1.2) + (Math.random() < 0.25 ? rnd(0.8, 2) : 0), poke: rnd(3, 5), circle: rnd(1.5, 2.6), glance: rnd(0.45, 1.3), shake: 1.05, interest: 2, return: 6, vent: rnd(1.1, 3.4) }[this.mood];
    this.pace = rnd(0.78, 1.18);
    this.circleDir = Math.random() < 0.5 ? -1 : 1;
  }

  private goalFor(i: BrainInput): void {
    const b = this.body, f = this.field;
    const wl = Math.hypot(i.windX, i.windZ) || 1, wx = i.windX / wl, wz = i.windZ / wl;
    const fx = -Math.sin(i.castYaw), fz = -Math.cos(i.castYaw);
    const m = this.mood;
    const set = (x: number, z: number): boolean => {
      if (Math.hypot(x, z) > i.maxRadius - 1.4) return false;
      const n = f.nearest(x, z, b.y, 1, true, m === 'edges' || m === 'poke' ? 1 : 2);
      if (n < 0) return false;
      const p = f.point(n);
      this.gx = p.x; this.gy = p.y; this.gz = p.z;
      this.hasGoal = true;
      return true;
    };
    if (m === 'return') { for (let n = 0; n < 8; n++) if (set(i.handlerX + fx * rnd(1, 5) + rnd(-3, 3), i.handlerZ + fz * rnd(1, 5) + rnd(-3, 3))) return; }
    if (this.hot > 0 && m !== 'poke') {
      this.hot -= 1;
      for (let n = 0; n < 8; n++) {
        const up = rnd(1.5, 7.5), side = rnd(-4, 4);
        const x = this.hotX - wx * up + wz * side, z = this.hotZ - wz * up - wx * side;
        if (Math.hypot(x - i.handlerX, z - i.handlerZ) < i.range * 1.5 && Math.hypot(x - b.x, z - b.z) > 2 && set(x, z)) return;
      }
    }
    const R: [number, number] = m === 'range' ? [6, 13] : m === 'edges' ? [1.6, 5] : m === 'poke' ? [0.7, 3] : [3.5, 10];
    let best = -1e9, bx = 0, bz = 0;
    for (let n = 0; n < 26; n++) {
      let x: number, z: number;
      if (m === 'edges' || m === 'poke' || n % 3 === 0) { const a = b.yaw + rnd(-2.2, 2.2), r = rnd(...R); x = b.x + Math.sin(a) * r; z = b.z + Math.cos(a) * r; }
      else { const a = i.castYaw + rnd(-1.3, 1.3), r = rnd(3, i.range); x = i.handlerX - Math.sin(a) * r; z = i.handlerZ - Math.cos(a) * r; }
      if (Math.hypot(x, z) > i.maxRadius - 1.4 || Math.hypot(x - i.handlerX, z - i.handlerZ) > i.range * 1.1) continue;
      const dx = x - b.x, dz = z - b.z, d = Math.hypot(dx, dz);
      if (d < 0.6) continue;
      let y = b.y;
      if (!f.reachable(x, z, y)) { const g = f.nearest(x, z, y, 0.8); if (g < 0) continue; const p = f.point(g); x = p.x; z = p.z; y = p.y; }
      const room = f.roomAt(x, z, y);
      let seen = 0;
      for (let k = 1; k <= 3; k++) { const t = this.visited.get(this.key(b.x + (dx * k) / 3, b.z + (dz * k) / 3)); if (t !== undefined) seen += Math.max(0, 1 - (this.clock - t) / 300); }
      const cross = Math.abs((dx * wz - dz * wx) / d), turn = Math.abs(wrap(Math.atan2(dx, dz) - b.yaw)) / Math.PI;
      const ahead = ((x - i.handlerX) * fx + (z - i.handlerZ) * fz) / i.range;
      const mid = (R[0] + R[1]) / 2;
      let s = -seen * 1.7 + cross * (m === 'quarter' ? 0.8 : 0.25) - turn * (m === 'range' ? 1 : 0.5) + ahead * 0.5 - Math.abs(d - mid) * 0.06 + Math.random() * 0.45;
      if (m === 'edges' || m === 'poke') s += room < 0.5 ? 0.9 : room < 1 ? 0.35 : -0.5;
      else s += Math.min(room, 1) * 0.25;
      if (s > best) { best = s; bx = x; bz = z; }
    }
    if (best > -1e8 && set(bx, bz)) return;
    set(i.handlerX + fx * rnd(2, 6), i.handlerZ + fz * rnd(2, 6));
  }

  public search(i: BrainInput): BrainMove {
    const b = this.body, f = this.field, P = this.posture;
    this.clock += i.dt;
    this.visited.set(this.key(b.x, b.z), this.clock);
    this.moodT -= i.dt;
    this.sinceStop += i.dt;
    const drift = 1 + this.drive.step(i.dt), veer = this.veer.step(i.dt), nd = this.nose.step(i.dt);
    P.gesture = 'none';
    P.glance = false;
    P.low = 0;
    P.air = 0;

    // Something faint in the air: not enough to follow, enough to slow down and lift the head
    this.smooth += (i.scent - this.smooth) * Math.min(1, i.dt * 3);
    const hint = clamp((this.smooth / i.threshold - 0.3) / 0.7, 0, 1);
    if (hint > 0.35 && this.mood !== 'interest' && this.mood !== 'vent' && this.mood !== 'check' && Math.random() < i.dt * 1.6) { this.mood = Math.random() < 0.4 ? 'vent' : 'interest'; this.moodT = rnd(1.2, 3.2); this.hasGoal = false; }

    if (this.moodT <= 0 && !b.leap && !b.jumpAhead) this.change(i);
    const still = this.mood === 'check' || this.mood === 'glance' || this.mood === 'shake';
    if (still) {
      this.sinceStop = 0;
      P.noseHigh = this.mood === 'check' ? clamp(0.95 + nd, 0, 1.1) : 0.7;
      P.headYaw = this.mood === 'shake' ? 0 : this.look(i.dt, 0.95, 1.1);
      P.glance = this.mood === 'glance';
      P.gesture = this.mood === 'shake' ? (this.moodT < 0.95 ? 'shake' : 'none') : this.mood === 'check' && this.moodT > 0.4 && this.pace > 1 ? 'paw' : 'none';
      P.tail = this.mood === 'check' ? 0.1 : 0.3;
      return { heading: b.yaw, speed: 0, turn: 2, accel: 6 };
    }
    if (this.mood === 'vent') {
      // Plants itself, neck up and muzzle to the sky, turning little by little into whatever the wind brings
      this.sinceStop = 0;
      P.noseHigh = 1;
      P.air = clamp(0.85 + nd * 1.4 - 0.5 * this.nod(i.dt, 0.5), 0.2, 1);
      P.headYaw = this.look(i.dt, 0.7, 0.8);
      P.tail = clamp(0.62 + hint * 0.3 + veer * 0.6, 0.4, 1);
      const up = Math.atan2(-i.windX, -i.windZ), e = wrap(up - b.yaw);
      return { heading: b.yaw + clamp(e, -0.9, 0.9), speed: Math.abs(e) > 1 ? 0.35 : 0, turn: 1.5, accel: 5 };
    }
    if (this.mood === 'interest') {
      // Tests the air: drifts upwind at a careful walk, head working
      P.noseHigh = clamp(0.9 + nd, 0, 1);
      P.air = clamp(0.3 + nd * 2 + hint * 0.25, 0, 0.7);
      P.headYaw = this.look(i.dt, 0.8, 1.7);
      P.tail = 0.7;
      const h = b.avoid(Math.atan2(-i.windX, -i.windZ) + veer * 2.4, 1.3);
      return { heading: h, speed: i.walk * (0.75 + 0.45 * (1 - hint)) * drift, turn: 3.6, accel: 4 };
    }
    if (this.mood === 'circle') {
      P.noseHigh = clamp(0.45 + nd, 0, 1);
      P.headYaw = this.circleDir * 0.35 + this.look(i.dt, 0.3, 1);
      P.tail = 0.4;
      return { heading: b.avoid(b.yaw + this.circleDir * 0.6, 0.9), speed: i.walk * 1.35 * this.pace * drift, turn: 3, accel: 4 };
    }

    if (b.fedUp) {
      // Enough of this corner: off to work somewhere else
      b.fedUp = false;
      this.hasGoal = false;
      this.hot = 0;
      this.mood = 'range';
      this.moodT = 6;
    }
    let d = this.hasGoal ? Math.hypot(this.gx - b.x, this.gz - b.z) : 0;
    if (!this.hasGoal || d < 0.5 || b.stuck > 1.4) {
      if (this.mood === 'poke' && this.hasGoal && d < 0.6) {
        // Muzzle into the gap, a few seconds of sniffing
        if (this.moodT > 2.6) { this.moodT = rnd(0.7, 2.5); this.faceYaw = this.tightest(); }
        this.sinceStop = 0;
        this.sniffGap(i.dt, 0.6);
        return { heading: this.faceYaw + veer * 1.5, speed: 0, turn: 2.6, accel: 5 };
      }
      this.goalFor(i);
      d = Math.hypot(this.gx - b.x, this.gz - b.z);
    }
    let h = this.hasGoal ? b.steer(i.dt, this.gx, this.gz, this.gy) : null;
    // A long way round is not worth it: works what is near instead
    if (h !== null && this.detours < 4 && this.mood !== 'return' && b.left > d * 1.7 + 3.5) {
      this.detours++;
      this.goalFor(i);
      d = Math.hypot(this.gx - b.x, this.gz - b.z);
      h = b.steer(i.dt, this.gx, this.gz, this.gy);
    } else if (h !== null) this.detours = Math.max(0, this.detours - i.dt * 2);
    if (h === null) { this.hasGoal = false; h = b.avoid(b.yaw + veer, 1.2); }
    const low = f.headroom(b.x, b.z, b.y) < 0.95, room = f.roomAt(b.x, b.z, b.y);
    let v: number, turn = 4, accel = 5;
    if (this.mood === 'range') { v = i.gallop * 0.92; accel = 6.5; turn = 4.4; P.noseHigh = clamp(0.62 + nd, 0, 1); P.headYaw = this.look(i.dt, 0.3, 0.6); P.tail = 0.45; }
    else if (this.mood === 'edges' || this.mood === 'poke') { v = i.walk * 1.05; accel = 3.2; turn = 3.2; P.noseHigh = clamp(0.16 + nd, 0, 0.6); P.headYaw = this.look(i.dt, 0.6, 1.6); P.low = 0.25; P.tail = clamp(0.62 + veer * 0.8, 0.4, 0.85); }
    else if (this.mood === 'return') { v = i.trot * 1.15; P.noseHigh = 0.6; P.headYaw = this.look(i.dt, 0.4, 0.7); P.glance = Math.random() < 0.5 && this.moodT > 5; P.tail = 0.3; }
    else { v = i.trot; P.noseHigh = clamp(0.6 + nd * 1.6, 0, 1); P.headYaw = this.look(i.dt, 0.62, 1); P.tail = clamp(0.55 + veer * 0.8, 0.35, 0.8); }
    if (this.mood !== 'range') {
      const dip = this.nod(i.dt, room < 1 ? 1.6 : 0.8);
      P.noseHigh *= 1 - 0.9 * dip;
      v *= 1 - 0.3 * dip;
    }
    v *= this.pace * this.temper * drift * (1 - 0.5 * hint);
    // Careful between tight walls and under roofs, collected before a jump, easing into the goal
    if (room < 0.55) v = Math.min(v, 1.5 + room * 1.6);
    if (low) { v = Math.min(v, 0.75 * drift); P.noseHigh *= 0.4; }
    if (b.jumpAhead) v = Math.min(v, 1.5);
    if (this.mood !== 'range') v = Math.min(v, 0.7 + d * 1.7);
    const wob = b.left > 1.5 && room > 0.8 ? veer * (this.mood === 'range' ? 0.5 : 1.1) : 0;
    return { heading: h + wob, speed: v, turn, accel };
  }

  /** Direction of the closest tight spot, to put the nose in. */
  private tightest(): number {
    const b = this.body;
    let best = b.yaw, bd = 9;
    for (let k = 0; k < 16; k++) {
      const a = b.yaw + (k / 16) * Math.PI * 2, d = this.field.free(b.x, b.z, b.y, Math.sin(a), Math.cos(a), 1.6) + Math.abs(wrap(a - b.yaw)) * 0.25;
      if (d < bd) { bd = d; best = a; }
    }
    return best;
  }

  /** (goalX, goalZ) is where the scent escapes; the dog only goes straight for it once it is close enough to pinpoint. */
  public track(i: BrainInput, scent: ScentField, sources: ScentSource[], goalX: number, goalZ: number, goalY: number): BrainMove {
    const b = this.body, f = this.field, P = this.posture;
    this.clock += i.dt;
    this.contact += i.dt;
    this.visited.set(this.key(b.x, b.z), this.clock);
    const drift = 1 + this.drive.step(i.dt), veer = this.veer.step(i.dt), nd = this.nose.step(i.dt);
    const wl = Math.hypot(i.windX, i.windZ) || 1, upX = -i.windX / wl, upZ = -i.windZ / wl;
    const nx = b.x + Math.sin(b.yaw) * 0.45, nz = b.z + Math.cos(b.yaw) * 0.45;
    const here = scent.sample(nx, nz, sources).value * i.gain;
    P.gesture = 'none';
    P.glance = false;
    P.low = 0;
    P.tail = clamp(0.72 + here * 0.45, 0, 1);
    P.air = 0;
    if (this.contact < this.halt) {
      // Head snap: the unmistakable change of behaviour a handler watches for
      P.noseHigh = 1;
      P.air = 0.45;
      P.headYaw = clamp(wrap(Math.atan2(upX, upZ) - b.yaw), -1.2, 1.2);
      return { heading: b.yaw + clamp(wrap(Math.atan2(upX, upZ) - b.yaw), -0.6, 0.6), speed: 0, turn: 2.2, accel: 9 };
    }
    const dSrc = Math.hypot(goalX - b.x, goalZ - b.z);
    const deciding = this.contact < this.halt + this.decide;
    if (here > i.threshold * 0.75 || (dSrc < 2.6 && this.lost < 2.5) || (this.sure && this.lost < 7)) {
      this.lost = here > i.threshold * 0.75 ? 0 : this.lost + i.dt;
      this.castT = 0;
      this.castN = 0;
      this.castPause = 0;
      if (here >= this.peak * 0.9) { this.peak = Math.max(this.peak, here); this.peakX = b.x; this.peakZ = b.z; }
      // Compare the air on either side of the nose
      const lx = Math.cos(b.yaw), lz = -Math.sin(b.yaw);
      const l = scent.sample(nx + lx * 0.6, nz + lz * 0.6, sources).value, r = scent.sample(nx - lx * 0.6, nz - lz * 0.6, sources).value;
      const strong = clamp((here - i.threshold) / 0.5, 0, 1);
      let h: number | null = null;
      // Once it knows where the scent comes out it goes there, even if the way in is round the other side
      if (dSrc < 5.5 && (strong > 0.12 || dSrc < 3)) this.sure = true;
      if (this.sure) h = b.steer(i.dt, goalX, goalZ, goalY);
      const way = h === null ? dSrc : Math.max(dSrc, b.left * 0.85);
      if (h === null) {
        // Weaves up the cone from edge to edge, tighter as it narrows toward the source
        this.weaveT -= i.dt;
        if (this.weaveT <= 0 || (here < this.peak * 0.45 && this.weaveT < 0.5)) { this.weaveT = rnd(0.7, 1.7) * (1.25 - 0.6 * strong); this.weaveTo = -Math.sign(this.weaveTo || 1) * rnd(0.35, 0.95) * (1.1 - 0.75 * strong); }
        this.weave += (this.weaveTo - this.weave) * (1 - Math.exp(-3.2 * i.dt));
        h = b.avoid(Math.atan2(upX + lx * (l - r) * 7, upZ + lz * (l - r) * 7) + this.weave + veer * (1.2 - strong), 1.4);
      }
      // Weak and far: keen. Strong and near: slower and slower, down to a creep with the nose on the ground
      const near = 0.24 + 0.42 * Math.pow(Math.max(0, way - 0.7), 0.95);
      let v = Math.min(i.trot * (0.85 + 0.55 * strong) * this.temper, near) * drift;
      if (deciding) v *= 0.52;
      const c = clamp((way - 1.2) / 3.2, 0, 1);
      P.noseHigh = clamp((deciding ? 0.45 : 0.9) * c + 0.03 + nd * (0.4 + c), 0, 1);
      const dip = this.nod(i.dt, 1.3);
      P.noseHigh *= 1 - 0.85 * dip;
      v *= 1 - 0.25 * dip;
      P.headYaw = this.look(i.dt, 0.42 + 0.45 * (1 - strong), 2.2) + clamp((l - r) * 3, -0.5, 0.5);
      P.low = 0.55 * (1 - c);
      if (f.headroom(b.x, b.z, b.y) < 0.95) v = Math.min(v, 0.7);
      if (b.jumpAhead) v = Math.min(v, 1.4);
      return { heading: h, speed: v, turn: 5.2, accel: strong > 0.5 ? 6.5 : 4.5 };
    }
    // Out of the plume: overshoots a moment, then casts across the wind, legs uneven and widening, with a stop to think
    this.lost += i.dt;
    if (this.lost < 0.35) return { heading: b.avoid(b.yaw, 0.9), speed: Math.max(0.6, b.speed * 0.93), turn: 5, accel: 5 };
    if (this.castPause > 0) {
      this.castPause -= i.dt;
      P.noseHigh = 1;
      P.air = 0.8;
      P.headYaw = this.look(i.dt, 1.1, 1.6);
      return { heading: b.yaw, speed: 0, turn: 2, accel: 7 };
    }
    this.castT -= i.dt;
    if (this.castT <= 0) {
      this.castN += 1;
      this.castSide *= Math.random() < 0.85 ? -1 : 1;
      this.castT = (0.55 + this.castN * 0.5) * rnd(0.7, 1.4);
      this.pace = rnd(0.55, 1.05);
      if (this.castN > 1 && Math.random() < 0.35) this.castPause = rnd(0.35, 1.1);
    }
    P.noseHigh = clamp(0.72 + nd * 1.5, 0, 1);
    P.headYaw = this.castSide * -0.25 + this.look(i.dt, 0.7, 1.8);
    P.tail = 0.45;
    const h = Math.atan2(-upZ * this.castSide + upX * 0.25, upX * this.castSide + upZ * 0.25) + veer * 1.4;
    return { heading: b.avoid(h, 1.4), speed: i.trot * this.pace * drift, turn: 5, accel: 6 };
  }
}
