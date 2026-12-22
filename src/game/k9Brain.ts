import { ScentField, ScentSource } from './scent';

export interface BrainInput {
  dt: number;
  x: number;
  z: number;
  yaw: number;
  handlerX: number;
  handlerZ: number;
  castYaw: number; // direction the handler sent the dog
  windX: number; // direction the air moves toward
  windZ: number;
  maxRadius: number;
  range: number; // how far the dog ranges from the handler
  gain: number; // breed, weather, heat and fatigue combined
  threshold: number;
  blocked: (x: number, z: number) => boolean;
}

export interface BrainMove {
  heading: number;
  speed: number; // 0..1 of working speed
  noseHigh: number;
  hold: boolean;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Search logic modelled on how air-scent dogs work an area:
 *  - quarter across the wind, preferring ground not yet covered,
 *  - on first contact the head snaps toward the source of the air,
 *  - surge upwind while in scent; on losing it, cast side to side until it is found again,
 *  - pinpoint nose-down at the strongest point before committing to the alert.
 */
export class K9Brain {
  private visited = new Map<number, number>();
  private clock = 0;
  private wpX = 0;
  private wpZ = 0;
  private wpAge = 99;
  private bestD = 99;
  private airCheck = 0;
  private nextCheck = 5;
  private lost = 0;
  private castSide = 1;
  private castT = 0;
  private castN = 0;
  private contact = 0;
  private lastX = 0;
  private lastZ = 0;
  private stuck = 0;
  private detour = 0;
  private detourSide = 1;
  private peak = 0;
  private peakX = 0;
  private peakZ = 0;
  private hot = 0; // remaining casts around the last strong contact
  private hotX = 0;
  private hotZ = 0;

  public reset(): void {
    this.visited.clear();
    this.wpAge = 99;
    this.hot = 0;
    this.airCheck = 0;
    this.nextCheck = 4;
    this.beginTrack();
  }

  public newCast(): void {
    this.wpAge = 99;
  }

  /** Lost the plume for good: remember where it was strongest and work that corner, upwind first. */
  public leaveTrack(): void {
    if (this.peak > 0) {
      this.hotX = this.peakX;
      this.hotZ = this.peakZ;
      this.hot = 3;
    }
    this.wpAge = 99;
  }

  public beginTrack(): void {
    this.peak = 0;
    this.lost = 0;
    this.castT = 0;
    this.castN = 0;
    this.contact = 0;
    this.stuck = 0;
  }

  /** Seconds since the plume was last on the nose. */
  public get lostFor(): number {
    return this.lost;
  }

  private key(x: number, z: number): number {
    return (Math.floor(x / 3) + 64) * 128 + Math.floor(z / 3) + 64;
  }

  private tick(i: BrainInput): void {
    this.clock += i.dt;
    this.visited.set(this.key(i.x, i.z), this.clock);
    const moved = Math.hypot(i.x - this.lastX, i.z - this.lastZ);
    this.lastX = i.x;
    this.lastZ = i.z;
    this.stuck = moved < i.dt * 0.35 ? this.stuck + i.dt : Math.max(0, this.stuck - i.dt * 2);
    if (this.stuck > 0.55) {
      this.stuck = 0;
      this.detour = 0.9;
      this.detourSide = Math.random() < 0.5 ? -1 : 1;
      this.wpAge = 99;
    }
    this.detour = Math.max(0, this.detour - i.dt);
  }

  public search(i: BrainInput): BrainMove {
    this.tick(i);
    this.wpAge += i.dt;
    const d = Math.hypot(this.wpX - i.x, this.wpZ - i.z);
    this.bestD = Math.min(this.bestD, d);
    if (d < 1.3 || this.wpAge > 7) this.pickWaypoint(i);

    // Every so often the dog checks up, lifts its head and reads the air
    this.nextCheck -= i.dt;
    if (this.nextCheck <= 0) { this.airCheck = 0.7 + Math.random() * 0.7; this.nextCheck = 7 + Math.random() * 6; }
    if (this.airCheck > 0) {
      this.airCheck -= i.dt;
      return { heading: i.yaw, speed: 0, noseHigh: 1, hold: true };
    }
    let h = Math.atan2(this.wpX - i.x, this.wpZ - i.z);
    if (this.detour > 0) h += this.detourSide * 1.25;
    const far = Math.hypot(i.x - i.handlerX, i.z - i.handlerZ);
    return { heading: h, speed: 0.78 + 0.22 * Math.min(1, far / 8), noseHigh: 0.72 + 0.28 * Math.sin(this.clock * 0.9), hold: false };
  }

  private pickWaypoint(i: BrainInput): void {
    let best = -1e9;
    const wl = Math.hypot(i.windX, i.windZ) || 1;
    const wx = i.windX / wl, wz = i.windZ / wl;
    const fx = -Math.sin(i.castYaw), fz = -Math.cos(i.castYaw);
    if (this.hot > 0) {
      this.hot -= 1;
      for (let n = 0; n < 8; n++) {
        const up = 1.5 + Math.random() * 6, side = (Math.random() - 0.5) * 8;
        const x = this.hotX - wx * up + wz * side, z = this.hotZ - wz * up - wx * side;
        const d = Math.hypot(x - i.x, z - i.z);
        if (d < 2 || Math.hypot(x, z) > i.maxRadius - 1.5 || i.blocked(x, z)) continue;
        if (Math.hypot(x - i.handlerX, z - i.handlerZ) > i.range * 1.5) continue;
        this.wpX = x;
        this.wpZ = z;
        this.wpAge = 0;
        this.bestD = 99;
        return;
      }
    }
    for (let n = 0; n < 22; n++) {
      const a = i.castYaw + (Math.random() - 0.5) * 2.5;
      const r = 3.5 + Math.random() * (i.range - 3.5);
      const x = i.handlerX - Math.sin(a) * r, z = i.handlerZ - Math.cos(a) * r;
      if (Math.hypot(x, z) > i.maxRadius - 1.5 || i.blocked(x, z)) continue;
      const dx = x - i.x, dz = z - i.z;
      const d = Math.hypot(dx, dz);
      if (d < 3) continue;
      let seen = 0;
      for (let k = 1; k <= 3; k++) {
        const t = this.visited.get(this.key(i.x + (dx * k) / 3, i.z + (dz * k) / 3));
        if (t !== undefined) seen += Math.max(0, 1 - (this.clock - t) / 60);
      }
      const cross = Math.abs((dx * wz - dz * wx) / d); // 1 = running across the wind
      const turn = Math.abs(wrap(Math.atan2(dx, dz) - i.yaw)) / Math.PI;
      const ahead = ((x - i.handlerX) * fx + (z - i.handlerZ) * fz) / i.range;
      const score = -seen * 1.25 + cross * 0.75 - turn * 0.55 + ahead * 0.5 - Math.abs(d - 9) * 0.045 + Math.random() * 0.25;
      if (score > best) { best = score; this.wpX = x; this.wpZ = z; }
    }
    if (best === -1e9) {
      this.wpX = i.handlerX + fx * 5;
      this.wpZ = i.handlerZ + fz * 5;
    }
    this.wpAge = 0;
    this.bestD = 99;
  }

  public track(i: BrainInput, field: ScentField, sources: ScentSource[], goalX: number, goalZ: number): BrainMove {
    this.tick(i);
    this.contact += i.dt;
    const wl = Math.hypot(i.windX, i.windZ) || 1;
    const upX = -i.windX / wl, upZ = -i.windZ / wl;
    const nx = i.x + Math.sin(i.yaw) * 0.45, nz = i.z + Math.cos(i.yaw) * 0.45;
    const here = field.sample(nx, nz, sources).value * i.gain;
    if (this.contact < 0.45) {
      // Head snap: the unmistakable change of behaviour a handler watches for
      return { heading: Math.atan2(upX, upZ), speed: 0, noseHigh: 1, hold: true };
    }
    const dSrc = Math.hypot(goalX - i.x, goalZ - i.z);
    if (here > i.threshold * 0.75) {
      this.lost = 0;
      this.castT = 0;
      this.castN = 0;
      if (here >= this.peak * 0.9) { this.peak = Math.max(this.peak, here); this.peakX = i.x; this.peakZ = i.z; }
      // Compare the air on either side of the nose
      const lx = Math.cos(i.yaw), lz = -Math.sin(i.yaw);
      const l = field.sample(nx + lx * 0.6, nz + lz * 0.6, sources).value;
      const r = field.sample(nx - lx * 0.6, nz - lz * 0.6, sources).value;
      let hx = upX + lx * (l - r) * 7, hz = upZ + lz * (l - r) * 7;
      if (dSrc < 5) {
        const w = Math.min(1, 1.25 - dSrc / 5);
        hx = hx * (1 - w) + ((goalX - i.x) / dSrc) * 1.6 * w;
        hz = hz * (1 - w) + ((goalZ - i.z) / dSrc) * 1.6 * w;
      }
      let h = Math.atan2(hx, hz);
      if (this.detour > 0) h += this.detourSide * 1.2;
      return { heading: h, speed: dSrc < 3.4 ? 0.42 : 0.82, noseHigh: dSrc < 3.4 ? 0.05 : 0.85, hold: false };
    }
    // Out of the plume: cast across the wind with widening legs
    this.lost += i.dt;
    this.castT += i.dt;
    if (this.castT > 0.7 + this.castN * 0.55) { this.castT = 0; this.castN += 1; this.castSide *= -1; }
    let h = Math.atan2(-upZ * this.castSide + upX * 0.25, upX * this.castSide + upZ * 0.25);
    if (this.detour > 0) h += this.detourSide * 1.2;
    return { heading: h, speed: 0.66, noseHigh: 0.6, hold: false };
  }
}
