/**
 * Airborne human scent as drifting puffs.
 *
 * Every occupied void leaks scent that rides the live wind, meanders and spreads, so the plume is
 * patchy and always downwind of the source. The dog can only smell what actually reaches its nose:
 * working upwind or across the wind pays off, exactly as handlers are taught.
 */
export interface ScentSource {
  x: number;
  z: number;
  strength: number; // 1 = live person, lower = clothing / residual scent
  active: boolean;
  /** Gaps through which the scent gets out; it is rarely right above the person. */
  vents?: Array<{ x: number; z: number }>;
}

interface Puff {
  src: number;
  x: number;
  z: number;
  age: number;
  jitterX: number;
  jitterZ: number;
  side: number;
}

const LIFE = 15;
const EMIT = 0.42;

export class ScentField {
  private puffs: Puff[] = [];
  private emitT = 0;
  private t = 0;
  /** True where something stands too tall for the air near the ground to pass over. */
  public wall: ((x: number, z: number) => boolean) | null = null;

  public reset(sources: ScentSource[], windX: number, windZ: number): void {
    this.puffs = [];
    this.emitT = 0;
    for (let i = 0; i < LIFE / 0.1; i++) this.update(0.1, sources, windX, windZ);
  }

  /** windX/windZ: velocity the air is moving TOWARD, in m/s at head height. */
  public update(dt: number, sources: ScentSource[], windX: number, windZ: number): void {
    this.t += dt;
    // Close to the ground and between ruins the wind is slower and wanders
    const sp = Math.hypot(windX, windZ) || 1;
    const drift = Math.min(1.75, Math.max(0.55, sp * 0.34));
    const ux = windX / sp, uz = windZ / sp;
    const meander = Math.sin(this.t * 0.31) * 0.2 + Math.sin(this.t * 0.83 + 1.7) * 0.12;
    const vx = (ux - uz * meander) * drift, vz = (uz + ux * meander) * drift;
    let n = 0;
    for (const p of this.puffs) {
      p.age += dt;
      if (p.age > LIFE) continue;
      const mx = (vx + p.jitterX) * dt, mz = (vz + p.jitterZ) * dt;
      if (this.wall && this.wall(p.x + mx * 3, p.z + mz * 3) && !this.wall(p.x, p.z)) {
        // Runs along whatever is in the way and comes round its corner; in a pocket it simply collects
        for (const a of [0.9, 1.5, -0.9, -1.5]) {
          const c = Math.cos(a * p.side), s = Math.sin(a * p.side), x = mx * c - mz * s, z = mx * s + mz * c;
          if (!this.wall(p.x + x * 3, p.z + z * 3)) { p.x += x * 0.8; p.z += z * 0.8; if (a < 0) p.side *= -1; break; }
        }
      } else { p.x += mx; p.z += mz; }
      this.puffs[n++] = p;
    }
    this.puffs.length = n;
    this.emitT += dt;
    while (this.emitT > EMIT) {
      this.emitT -= EMIT;
      sources.forEach((s, i) => {
        if (!s.active) return;
        const v = s.vents?.length ? s.vents[Math.floor(Math.random() * s.vents.length)] : s;
        this.puffs.push({
          src: i,
          x: v.x + (Math.random() - 0.5) * 0.5,
          z: v.z + (Math.random() - 0.5) * 0.5,
          age: 0,
          jitterX: (Math.random() - 0.5) * 0.3,
          jitterZ: (Math.random() - 0.5) * 0.3,
          side: Math.random() < 0.5 ? -1 : 1,
        });
      });
    }
  }

  /** Concentration at the nose and the source that dominates it. */
  public sample(x: number, z: number, sources: ScentSource[]): { value: number; source: number } {
    const acc = new Float32Array(sources.length);
    for (const p of this.puffs) {
      if (!sources[p.src]?.active) continue;
      const sig = 0.75 + 0.125 * p.age;
      const dx = x - p.x, dz = z - p.z;
      const r2 = (dx * dx + dz * dz) / (sig * sig);
      if (r2 > 9) continue;
      acc[p.src] += (sources[p.src].strength * Math.exp(-0.5 * r2)) / (sig * sig) * (1 - p.age / (LIFE * 1.25));
    }
    let value = 0, source = -1;
    for (let i = 0; i < sources.length; i++) {
      // Scent pools right at the opening whatever the wind does
      if (sources[i].active) {
        let d = Math.hypot(x - sources[i].x, z - sources[i].z);
        for (const v of sources[i].vents ?? []) d = Math.min(d, Math.hypot(x - v.x, z - v.z));
        acc[i] += sources[i].strength * 1.7 * Math.exp(-d * d * 0.085);
      }
      if (acc[i] > value) { value = acc[i]; source = i; }
    }
    return { value: value / (value + 0.9), source };
  }
}
