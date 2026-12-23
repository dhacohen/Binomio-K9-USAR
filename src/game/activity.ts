import * as THREE from 'three';
import { CrewFigure } from './crew';
import { SolidField } from './solids';
import { createDustPlumeTexture } from './textures';
import { Language, WeatherSpec } from './types';
import { seat, Vehicle } from './vehicles';

/**
 * The rest of the operation, going on around the pair: another team on its own worksite, people crossing the base,
 * and an ambulance that takes the patients. What they do follows the public guides (worksites split between teams,
 * patients handed over to local medical services, one long blast for silence); names and radio lines are made up.
 */

type Disposable = { dispose: () => void };
const { damp, clamp, lerp } = THREE.MathUtils;
const _p = new THREE.Vector3(), _q = new THREE.Vector3();

export const RADIO: Record<Language, string[]> = {
  es: [
    'Equipo 2 a comando: seguimos en B-2, retirando escombro a mano.',
    'Comando a todos: próximo reporte en treinta minutos.',
    'Logística a comando: llegó la madera para apuntalar.',
    'Ingeniero a comando: la grieta del muro norte sigue igual.',
    'Médico a comando: puesto listo para recibir pacientes.',
    'Equipo 2 a comando: B-1 trabajada, sin personas.',
    'Seguridad a todos: casco y guantes puestos dentro del sector.',
    'Logística a comando: agua para personas y perros en la base.',
    'Comando a equipo 2: recibido, continúen.',
  ],
  en: [
    'Team 2 to command: still at B-2, moving rubble by hand.',
    'Command to all: next report in thirty minutes.',
    'Logistics to command: shoring timber has arrived.',
    'Engineer to command: the crack in the north wall has not moved.',
    'Medical to command: post ready to receive patients.',
    'Team 2 to command: B-1 worked, nobody located.',
    'Safety to all: helmet and gloves on inside the sector.',
    'Logistics to command: water for people and dogs at the base.',
    'Command to team 2: copy, carry on.',
  ],
};

export interface ActivitySetup {
  field: SolidField;
  world: THREE.Object3D;
  ground: (x: number, z: number) => number;
  areas: Array<{ x: number; z: number; r: number }>;
  base: [number, number];
  /** Where the people of the base stand, so that walkers have places to go. */
  posts: Array<[number, number]>;
  route: (from: THREE.Vector3, x: number, z: number) => THREE.Vector3[] | null;
  radius: number;
  detail: number;
  skins: number[];
  /** A practice yard has no second team and no patients to take away. */
  practice: boolean;
}

interface Walker { who: CrewFigure; path: THREE.Vector3[]; i: number; wait: number; v: number; stop: number }

export class SceneActivity {
  public readonly root = new THREE.Group();
  public readonly van: Vehicle | null = null;
  /** Behind the parked ambulance: where the litter goes in. Null when it cannot get here. */
  public dock: { x: number; z: number; inX: number; inZ: number } | null = null;
  private readonly disposables: Disposable[] = [];
  private readonly walkers: Walker[] = [];
  private readonly team: Array<{ who: CrewFigure; x: number; z: number; yaw: number; carrier: boolean }> = [];
  private readonly site: THREE.Vector3 | null = null;
  private readonly dump = new THREE.Vector3();
  private readonly puffs: Array<{ s: THREE.Sprite; m: THREE.SpriteMaterial; t: number; life: number; v: THREE.Vector3 }> = [];
  private road: THREE.CatmullRomCurve3 | null = null;
  private roadLen = 0;
  private parkS = 0;
  private s = 0;
  private v = 0;
  private state: 'away' | 'coming' | 'parked' | 'leaving' = 'away';
  private puffT = 0;

  constructor(private readonly o: ActivitySetup) {
    const ray = new THREE.Raycaster();
    const meshes: THREE.Object3D[] = [];
    o.world.traverse((k) => { const m = k as THREE.InstancedMesh; if (m.isMesh && m.visible && !k.userData.person && !(m.isInstancedMesh && m.count > 400)) meshes.push(m); });
    const top = (x: number, z: number): number => {
      ray.set(_p.set(x, 40, z), _q.set(0, -1, 0));
      ray.far = 60;
      const h = ray.intersectObjects(meshes, false)[0];
      return h ? h.point.y - o.ground(x, z) : 0;
    };
    const dustTex = createDustPlumeTexture();
    this.disposables.push(dustTex);
    for (let i = 0; i < 14; i++) {
      const m = new THREE.SpriteMaterial({ map: dustTex, color: 0xb7a58a, transparent: true, opacity: 0, depthWrite: false });
      const s = new THREE.Sprite(m);
      s.visible = false;
      this.root.add(s);
      this.disposables.push(m);
      this.puffs.push({ s, m, t: 9, life: 1, v: new THREE.Vector3() });
    }

    // Second team, just past the edge of the sector and in sight of it
    if (!o.practice) {
      const R = o.radius + 2.6, baseA = Math.atan2(o.base[1], o.base[0]);
      let best: { a: number; k: number } | null = null;
      for (let i = 0; i < 14; i++) {
        const a = (i / 14) * Math.PI * 2, x = Math.cos(a) * R, z = Math.sin(a) * R;
        const off = Math.abs(Math.atan2(Math.sin(a - baseA), Math.cos(a - baseA)));
        if (off < 0.5) continue;
        const far = Math.min(...o.areas.map((q) => Math.hypot(q.x - x, q.z - z) - q.r));
        if (far < 5) continue;
        // Seen from the base on the way to the areas
        const k = 1 / (1 + Math.abs(off - 1.15)) + Math.min(1, far / 20) * 0.3;
        if (best && k <= best.k) continue;
        if ([[0, 0], [1.6, 0], [-1.6, 0], [0, 1.6], [0, -1.6], [-3, 0], [3, 0]].some(([dx, dz]) => top(x + dx, z + dz) > 0.5)) continue;
        best = { a, k };
      }
      if (best) {
        const x = Math.cos(best.a) * R, z = Math.sin(best.a) * R;
        this.site = new THREE.Vector3(x, o.ground(x, z), z);
        this.buildSite(best.a);
      }
    }

    // Ambulance: passes along the back of the base; both ends of its way are far out, past the buildings or in the haze
    if (!o.practice) {
      const bx = o.base[0], bz = o.base[1], seen = new Map<number, boolean>();
      const busy = (x: number, z: number): boolean => {
        const k = Math.round(x * 2) * 4096 + Math.round(z * 2);
        let v = seen.get(k);
        if (v === undefined) { v = top(x, z) > 0.35; seen.set(k, v); }
        return v;
      };
      const G = 2, REACH = 44;
      const fits = (x: number, z: number): boolean => !busy(x, z) && !busy(x + 1.3, z) && !busy(x - 1.3, z) && !busy(x, z + 1.3) && !busy(x, z - 1.3) && o.posts.every(([a, b]) => Math.hypot(a - x, b - z) > 1.7);
      /** Shortest drivable way from the base out past everything, on one side. */
      const wayOut = (x0: number, z0: number, sg: number): THREE.Vector3[] | null => {
        const from = new Map<number, number>(), cost = new Map<number, number>([[0, 0]]), open: Array<[number, number, number]> = [[0, 0, 0]];
        const key = (a: number, b: number) => a * 512 + b;
        while (open.length && cost.size < 900) {
          let k = 0;
          for (let q = 1; q < open.length; q++) if (open[q][0] < open[k][0]) k = q;
          const [c, a, b] = open.splice(k, 1)[0];
          const x = x0 + a * G * sg, z = z0 + b * G;
          if (Math.hypot(x - bx, z - bz) > REACH) {
            const pts: THREE.Vector3[] = [];
            for (let q: number | undefined = key(a, b); q !== undefined; q = from.get(q)) { const B = ((q + 256) & 511) - 256, A = (q - B) / 512; pts.push(new THREE.Vector3(x0 + A * G * sg, 0, z0 + B * G)); }
            return pts.reverse();
          }
          for (const [da, db] of [[1, 0], [1, 1], [1, -1], [0, 1], [0, -1]]) {
            const na = a + da, nb = b + db, nx = x0 + na * G * sg, nz = z0 + nb * G, k2 = key(na, nb);
            if (nb < -2 || Math.abs(nb) > 40) continue;
            // Going straight is cheaper than weaving; driving in among the areas is not on
            const nc = c + Math.hypot(da, db) * G + (db ? 0.4 : 0) + (na < 3 && db ? 3 : 0);
            if (nc >= (cost.get(k2) ?? Infinity) || !fits(nx, nz)) continue;
            cost.set(k2, nc);
            from.set(k2, key(a, b));
            open.push([nc, na, nb]);
          }
        }
        return null;
      };
      for (const [px, pz] of [[4, 6.4], [1, 7.4], [7, 6.6], [4, 9], [-2, 9], [9, 10]]) {
        const x0 = bx + px, z0 = bz + pz;
        if (![-3, 0, 3].every((d) => fits(x0 + d, z0))) continue;
        const right = wayOut(x0, z0, 1), left = right && wayOut(x0, z0, -1);
        if (!right || !left) continue;
        let pts = [...right.slice(1).reverse(), new THREE.Vector3(x0, 0, z0), ...left.slice(1)];
        // Rounds the corners of the grid
        for (let r = 0; r < 6; r++) pts = pts.map((p, i) => (i === 0 || i === pts.length - 1 ? p : p.clone().multiplyScalar(2).add(pts[i - 1]).add(pts[i + 1]).multiplyScalar(0.25)));
        const c = new THREE.CatmullRomCurve3(pts.filter((_, i) => i % 3 === 0 || i === pts.length - 1), false, 'centripetal');
        c.arcLengthDivisions = 400;
        this.road = c;
        this.roadLen = c.getLength();
        let bestS = 0, bd = Infinity;
        for (let i = 0; i <= 200; i++) { const q = c.getPointAt(i / 200), d = Math.hypot(q.x - x0, q.z - z0); if (d < bd) { bd = d; bestS = i / 200; } }
        this.parkS = bestS * this.roadLen;
        break;
      }
    }
    if (this.road) {
      this.van = new Vehicle('ambulance', this.disposables, o.detail < 0.7 ? 0.7 : 1);
      this.van.root.visible = false;
      this.root.add(this.van.root);
    }

    // People crossing the base with things to do
    const near = (x: number, z: number): [number, number] | null => { const i = o.field.nearest(x, z, o.ground(x, z), 2.5); if (i < 0) return null; const p = o.field.point(i); return [p.x, p.z]; };
    const starts = [near(o.base[0] - 6, o.base[1] + 3), near(o.base[0] + 7, o.base[1] - 1.5)];
    starts.forEach((at, i) => {
      if (!at || (o.detail < 0.7 && i > 0)) return;
      const w = new CrewFigure(i ? 'APOYO' : 'LOGISTICA', i ? 0x2f6fa3 : 0x3d8a4e, i ? 0xf1f1ee : 0x2f8f4e, o.skins[(i + 2) % o.skins.length], false, o.detail, this.disposables);
      w.pos.set(at[0], o.field.floor(at[0], at[1], o.ground(at[0], at[1]), 0.8), at[1]);
      this.root.add(w.group);
      this.walkers.push({ who: w, path: [], i: 0, wait: 1.5 + i * 4, v: 0, stop: i });
    });
  }

  private buildSite(a: number): void {
    const o = this.o, S = this.site!, out = new THREE.Vector3(Math.cos(a), 0, Math.sin(a)), side = new THREE.Vector3(-out.z, 0, out.x);
    const mat = new THREE.MeshStandardMaterial({ color: 0x857a6b, roughness: 0.95 }), dark = new THREE.MeshStandardMaterial({ color: 0x5d564c, roughness: 0.95 });
    this.disposables.push(mat, dark);
    let seed = 7;
    const rnd = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const chunk = (x: number, y: number, z: number, w: number, h: number, d: number, m: THREE.Material): void => {
      const g = new THREE.DodecahedronGeometry(1, 1), p = g.attributes.position;
      // Broken concrete: a boxy lump with knocked-off corners
      for (let i = 0; i < p.count; i++) {
        const s = 1.35, q = (v: number) => clamp(v * s, -0.8 - 0.12 * Math.sin(v * 9 + seed), 0.8);
        p.setXYZ(i, q(p.getX(i)) * w, q(p.getY(i)) * h, q(p.getZ(i)) * d);
      }
      g.computeVertexNormals();
      const k = new THREE.Mesh(g, m);
      k.position.set(x, o.ground(x, z) + y, z);
      k.rotation.set(rnd() * 0.7 - 0.35, rnd() * 6, rnd() * 0.7 - 0.35);
      k.castShadow = k.receiveShadow = true;
      this.disposables.push(g);
      this.root.add(k);
    };
    for (let i = 0; i < (o.detail < 0.7 ? 11 : 18); i++) {
      const r = Math.sqrt(rnd()) * 1.9, b = rnd() * 6.28, h = Math.max(0, 0.75 - r * 0.38);
      chunk(S.x + out.x * 0.9 + Math.cos(b) * r, h * rnd(), S.z + out.z * 0.9 + Math.sin(b) * r, 0.25 + rnd() * 0.42, 0.12 + rnd() * 0.2, 0.22 + rnd() * 0.36, i % 3 ? mat : dark);
    }
    chunk(S.x + out.x * 1.2, 0.85, S.z + out.z * 1.2, 1.7, 0.15, 1.2, mat);
    // Rubble they have already moved
    this.dump.copy(S).addScaledVector(side, 4.6).addScaledVector(out, 0.4);
    for (let i = 0; i < 7; i++) chunk(this.dump.x + (rnd() - 0.5) * 1.3, 0.1 + rnd() * 0.2, this.dump.z + (rnd() - 0.5) * 1.3, 0.14 + rnd() * 0.14, 0.09 + rnd() * 0.08, 0.13 + rnd() * 0.12, i % 2 ? mat : dark);
    const bucket = new THREE.CylinderGeometry(0.15, 0.11, 0.26, 12, 1), bm = new THREE.MeshStandardMaterial({ color: 0x20242a, roughness: 0.7 });
    this.disposables.push(bucket, bm);
    const spots: Array<[number, number, boolean]> = [[-0.75, -1.15, false], [0.65, -1.25, false], [2.2, -0.9, true]];
    for (const [s, f, carrier] of spots.slice(0, o.detail < 0.7 ? 2 : 3)) {
      const x = S.x + side.x * s + out.x * f, z = S.z + side.z * s + out.z * f;
      const w = new CrewFigure('EQUIPO 2', 0x2f6fa3, 0xd8dadb, o.skins[(this.team.length * 2 + 1) % o.skins.length], false, o.detail, this.disposables);
      w.pos.set(x, o.ground(x, z), z);
      const yaw = Math.atan2(out.x, out.z);
      w.group.rotation.y = yaw;
      if (carrier) { const b = new THREE.Mesh(bucket, bm); b.castShadow = true; b.position.set(0.27, 0.58, 0.1); w.group.add(b); }
      this.root.add(w.group);
      this.team.push({ who: w, x, z, yaw, carrier });
    }
  }

  /** People and wheels in the way of the camera, the dog and the handler. */
  public bodies(): Array<[number, number, number]> {
    const out: Array<[number, number, number]> = this.walkers.map((w) => [w.who.pos.x, w.who.pos.z, 0.24]);
    if (this.van?.root.visible) {
      const p = this.van.root.position, y = this.van.root.rotation, s = Math.sin(new THREE.Euler().setFromQuaternion(this.van.root.quaternion, 'YXZ').y), c = Math.cos(new THREE.Euler().setFromQuaternion(this.van.root.quaternion, 'YXZ').y);
      void y;
      for (const k of [-2, -0.7, 0.7, 2]) out.push([p.x + s * k, p.z + c * k, 1.05]);
    }
    return out;
  }

  public call(): void { if (this.road && this.state === 'away') { this.state = 'coming'; this.s = 0; this.v = 7; } }
  /** Patient on board: it can go. */
  public release(): void { if (this.state === 'parked' || this.state === 'coming') this.leaveAt = 2.4; }
  private leaveAt = -1;
  public get waiting(): boolean { return this.state === 'parked'; }

  private puff(x: number, y: number, z: number, size: number, life: number, vx: number, vz: number): void {
    const p = this.puffs.find((q) => q.t >= q.life);
    if (!p) return;
    p.t = 0;
    p.life = life;
    p.s.position.set(x, y, z);
    p.s.userData.size = size;
    p.v.set(vx, 0.28, vz);
    p.s.visible = true;
  }

  public update(dt: number, time: number, q: { hush: boolean; freeze: boolean; player: THREE.Vector3; dog: THREE.Vector3; crew: Array<[number, number, number]>; weather: WeatherSpec; wind: [number, number] }): void {
    const still = q.hush || q.freeze, dry = q.weather.precipitation !== 'rain' && q.weather.precipitation !== 'snow', act = q.freeze ? 'duck' : 'stand';
    for (const p of this.puffs) if (p.t < p.life) {
      p.t += dt;
      const k = p.t / p.life;
      p.s.position.addScaledVector(p.v, dt);
      p.s.position.x += q.wind[0] * 0.18 * dt;
      p.s.position.z += q.wind[1] * 0.18 * dt;
      p.s.scale.setScalar((p.s.userData.size as number) * (0.5 + k * 1.6));
      p.m.opacity = 0.34 * Math.sin(Math.PI * Math.min(1, k * 1.15 + 0.08));
      if (k >= 1) { p.s.visible = false; p.m.opacity = 0; }
    }

    // Second team: two dig, one carries what they pass
    if (this.site) for (const m of this.team) {
      const w = m.who;
      if (still) { w.animate(dt, 0, act, time); continue; }
      if (!m.carrier) { w.animate(dt, 0, 'work', time); continue; }
      const cyc = (time * 0.055) % 1, go = cyc < 0.3 ? 0 : cyc < 0.5 ? (cyc - 0.3) / 0.2 : cyc < 0.72 ? 1 : cyc < 0.92 ? 1 - (cyc - 0.72) / 0.2 : 0;
      const tx = lerp(m.x, this.dump.x, go * 0.78), tz = lerp(m.z, this.dump.z, go * 0.78);
      const d = Math.hypot(tx - w.pos.x, tz - w.pos.z), v = Math.min(1.25, d / Math.max(dt, 1e-3));
      if (d > 0.004) { w.pos.x += ((tx - w.pos.x) / d) * v * dt; w.pos.z += ((tz - w.pos.z) / d) * v * dt; }
      w.pos.y = damp(w.pos.y, this.o.ground(w.pos.x, w.pos.z), 10, dt);
      const want = v > 0.1 ? Math.atan2(tx - w.pos.x, tz - w.pos.z) : go > 0.5 ? Math.atan2(this.dump.x - w.pos.x, this.dump.z - w.pos.z) : m.yaw;
      w.group.rotation.y += Math.atan2(Math.sin(want - w.group.rotation.y), Math.cos(want - w.group.rotation.y)) * Math.min(1, dt * 5);
      w.animate(dt, v > 0.1 ? v : 0, 'stand', time);
    }
    this.puffT -= dt;
    if (this.site && !still && dry && this.puffT <= 0) {
      this.puffT = 2.2 + Math.random() * 2.6;
      this.puff(this.site.x + (Math.random() - 0.5) * 1.6, this.site.y + 0.45, this.site.z + (Math.random() - 0.5) * 1.6, 1.0, 3.2, 0, 0);
    }

    // Base walkers
    for (const w of this.walkers) {
      const p = w.who.pos;
      const block = [q.player, q.dog].some((b) => { const dx = b.x - p.x, dz = b.z - p.z, d = Math.hypot(dx, dz), y = w.who.group.rotation.y; return d < 1.35 && (dx * Math.sin(y) + dz * Math.cos(y)) / (d || 1) > 0.1; });
      let goal = 0;
      if (!still && !block) {
        if (w.i >= w.path.length) {
          w.wait -= dt;
          if (w.wait <= 0) {
            w.wait = 5 + Math.random() * 7;
            w.stop += 1;
            const posts = this.o.posts, at = posts[(w.stop * 2 + (w === this.walkers[0] ? 0 : 3)) % Math.max(1, posts.length)];
            // Stops a step short of whoever is there
            const a = Math.atan2(p.x - at[0], p.z - at[1]), r = this.o.route(p.clone(), at[0] + Math.sin(a) * 1.15, at[1] + Math.cos(a) * 1.15);
            if (r && Math.hypot(at[0] - this.o.base[0], at[1] - this.o.base[1]) < 17) { w.path = r; w.i = 1; }
          }
        } else goal = 1.28;
      }
      w.v = damp(w.v, goal, 4, dt);
      let moved = 0;
      if (w.i < w.path.length && w.v > 0.02) {
        const t = w.path[w.i], d = Math.hypot(t.x - p.x, t.z - p.z), step = w.v * dt;
        if (d < Math.max(0.12, step)) w.i += 1;
        else {
          p.x += ((t.x - p.x) / d) * step;
          p.z += ((t.z - p.z) / d) * step;
          moved = w.v;
          const want = Math.atan2(t.x - p.x, t.z - p.z), y = w.who.group.rotation.y;
          w.who.group.rotation.y = y + Math.atan2(Math.sin(want - y), Math.cos(want - y)) * Math.min(1, dt * 5);
        }
        p.y = damp(p.y, this.o.field.floor(p.x, p.z, p.y, 0.6), 12, dt);
      }
      w.who.animate(dt, moved, act, time);
    }

    this.updateVan(dt, time, q, dry);
  }

  private updateVan(dt: number, time: number, q: { hush: boolean; freeze: boolean; player: THREE.Vector3; dog: THREE.Vector3; crew: Array<[number, number, number]>; wind: [number, number] }, dry: boolean): void {
    const van = this.van, road = this.road;
    if (!van || !road || this.state === 'away') return;
    van.root.visible = true;
    const u = clamp(this.s / this.roadLen, 0, 1), at = road.getPointAt(u), t = road.getTangentAt(u), yaw = Math.atan2(t.x, t.z);
    // Never drives at anybody
    const half = van.length / 2, clear = (x: number, z: number): boolean => { const dx = x - at.x, dz = z - at.z, f = dx * t.x + dz * t.z, r = Math.abs(dx * t.z - dz * t.x); return f < half - 0.3 || f > half + 3.4 || r > van.width / 2 + 0.55; };
    const free = clear(q.player.x, q.player.z) && clear(q.dog.x, q.dog.z) && q.crew.every(([x, z]) => clear(x, z)) && this.walkers.every((w) => clear(w.who.pos.x, w.who.pos.z));
    let goal = 0;
    if (this.state === 'coming') { const left = this.parkS - this.s; goal = Math.min(7, Math.sqrt(Math.max(0, left) * 2.4)); if (left < 0.06) { this.state = 'parked'; this.v = 0; } }
    if (this.leaveAt > 0 && this.state === 'parked' && (this.leaveAt -= dt) <= 0) this.state = 'leaving';
    if (this.state === 'leaving') { goal = Math.min(7.5, 1.2 + (this.s - this.parkS) * 0.45); if (this.s >= this.roadLen - 0.5) { this.state = 'away'; this.leaveAt = -1; van.root.visible = false; return; } }
    if (!free || q.freeze) goal = 0;
    this.v = this.v > goal ? Math.max(goal, this.v - 4.2 * dt) : Math.min(goal, this.v + 1.7 * dt);
    this.s += this.v * dt;
    seat(van.root, at.x, at.z, yaw, van.length, van.width, this.o.ground);
    van.update(dt, this.v, true, time);
    this.dock = this.state === 'parked' ? { x: at.x - t.x * (half + 1.5), z: at.z - t.z * (half + 1.5), inX: at.x - t.x * (half - 1.4), inZ: at.z - t.z * (half - 1.4) } : null;
    if (dry && this.v > 1.5 && Math.random() < dt * this.v * 1.1) this.puff(at.x - t.x * half, this.o.ground(at.x, at.z) + 0.35, at.z - t.z * half, 1.5, 2.6, -t.x * 0.4, -t.z * 0.4);
  }

  /** How loud the engine is from here, 0 to 1. */
  public engineAt(p: THREE.Vector3): { level: number; effort: number } {
    if (!this.van?.root.visible) return { level: 0, effort: 0 };
    const d = this.van.root.position.distanceTo(p);
    return { level: 1 / (1 + (d / 8) ** 2), effort: this.v / 7 };
  }

  public dispose(): void { for (const d of this.disposables) d.dispose(); }
}
