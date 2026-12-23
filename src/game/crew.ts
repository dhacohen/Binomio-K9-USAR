import * as THREE from 'three';
import { clothMaterial } from './gear';
import { SolidField } from './solids';
import { blend, box, capsule, ellipsoid, Field, limb, meshField, P3, smax, tint } from './sdfMesh';
import { buildBody, buildHead, SKINS, vestArt } from './usarTeam';

/** Extraction team: three people who walk in with a litter, free the person the dog found and carry them out. */

type Disposable = { dispose: () => void };
const { lerp, clamp, smoothstep, damp } = THREE.MathUtils;

export const HIP_Y = 0.93, KNEE_Y = 0.5, ANKLE_Y = 0.13;
/** Wrist and first finger joint of the right hand at rest, and the way the fingers point. */
export const WRIST: P3 = [0.262, 0.9, 0.05], HAND_DIR: P3 = [-0.145, -0.966, 0.2126];
const THIGH = HIP_Y - KNEE_Y, SHIN = KNEE_Y - ANKLE_Y;

interface Pose {
  drop: number; // how far the pelvis comes down
  lean: number; // whole trunk forward
  thigh: [number, number]; // left, right; forward is positive
  knee: [number, number];
  arm: [number, number];
  elbow: [number, number];
  look: number;
}
const STAND: Pose = { drop: 0, lean: 0, thigh: [0.02, 0.02], knee: [0.04, 0.04], arm: [0.03, 0.03], elbow: [0.12, 0.12], look: 0 };

/** One team member with working hips, knees, shoulders and elbows. */
export class CrewFigure {
  public readonly group = new THREE.Group();
  protected readonly bones: Record<string, THREE.Bone> = {};
  protected skin!: THREE.MeshStandardMaterial;
  private readonly now: Pose = { ...STAND, thigh: [0, 0], knee: [0, 0], arm: [0, 0], elbow: [0, 0] };
  private phase = Math.random() * 6;
  private seed = Math.random() * 9;

  constructor(label: string, vestColor: number, helmetColor: number, skin: number, medic: boolean, detail: number, disposables: Disposable[]) {
    const B = (name: string, parent: string | null, x: number, y: number, z: number) => {
      const b = new THREE.Bone();
      b.userData.at = new THREE.Vector3(x, y, z);
      const p = parent ? this.bones[parent] : null;
      b.position.set(x, y, z);
      if (p) { b.position.sub(p.userData.at as THREE.Vector3); p.add(b); }
      this.bones[name] = b;
      return b;
    };
    const root = B('pelvis', null, 0, HIP_Y, 0);
    B('spine', 'pelvis', 0, 1.0, -0.01);
    B('chest', 'spine', 0, 1.22, -0.01);
    B('head', 'chest', 0, 1.545, 0.006);
    for (const s of [-1, 1]) {
      const k = s < 0 ? 'L' : 'R';
      B(`thigh${k}`, 'pelvis', s * 0.09, HIP_Y - 0.02, 0);
      B(`shin${k}`, `thigh${k}`, s * 0.108, KNEE_Y, 0.02);
      B(`foot${k}`, `shin${k}`, s * 0.118, ANKLE_Y, -0.024);
      B(`arm${k}`, 'chest', s * 0.186, 1.42, -0.012);
      B(`fore${k}`, `arm${k}`, s * 0.255, 1.145, -0.035);
      B(`hand${k}`, `fore${k}`, s * WRIST[0], WRIST[1], WRIST[2]);
      B(`fing${k}`, `hand${k}`, s * (WRIST[0] + HAND_DIR[0] * 0.088), WRIST[1] + HAND_DIR[1] * 0.088, WRIST[2] + HAND_DIR[2] * 0.088);
    }
    const names = Object.keys(this.bones);
    this.group.add(root);
    root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(names.map((n) => this.bones[n]));
    disposables.push(skeleton);

    const armAxis = [capsule([0.186, 1.42, -0.012], [0.255, 1.145, -0.035], 0, 0), capsule([0.255, 1.145, -0.035], [0.262, 0.74, 0.06], 0, 0)];
    const weigh = (src: THREE.BufferGeometry): THREE.BufferGeometry => {
      const g = src.clone(), p = g.attributes.position, idx = new Uint16Array(p.count * 4), w = new Float32Array(p.count * 4);
      const id = (n: string) => names.indexOf(n);
      // Loose pieces first: a glove beside the thigh must follow the arm whole, and the trousers never
      const parent = new Int32Array(p.count).map((_, i) => i), index = g.index;
      const find = (i: number): number => { while (parent[i] !== i) i = parent[i] = parent[parent[i]]; return i; };
      const at = (i: number) => (index ? index.getX(i) : i);
      if (!index) {
        const seen = new Map<string, number>();
        for (let i = 0; i < p.count; i++) {
          const key = `${Math.round(p.getX(i) * 1e4)},${Math.round(p.getY(i) * 1e4)},${Math.round(p.getZ(i) * 1e4)}`, o = seen.get(key);
          if (o === undefined) seen.set(key, i); else parent[find(i)] = find(o);
        }
      }
      for (let i = 0, n = index ? index.count : p.count; i < n; i += 3) { parent[find(at(i + 1))] = find(at(i)); parent[find(at(i + 2))] = find(at(i)); }
      const lo = new Float32Array(p.count).fill(9), hi = new Float32Array(p.count).fill(-9), near = new Float32Array(p.count).fill(9);
      for (let i = 0; i < p.count; i++) {
        const c = find(i), y = p.getY(i);
        lo[c] = Math.min(lo[c], y);
        hi[c] = Math.max(hi[c], y);
        near[c] = Math.min(near[c], Math.abs(p.getX(i)));
      }
      for (let i = 0; i < p.count; i++) {
        const x = p.getX(i), y = p.getY(i), z = p.getZ(i), k = x < 0 ? 'L' : 'R', ax = Math.abs(x);
        const list: Array<[string, number]> = [];
        const da = Math.min(armAxis[0](ax, y, z), armAxis[1](ax, y, z));
        // Sleeve and glove hang clear of the trunk; they only blend at the shoulder
        const c = find(i), glove = near[c] > 0.17 && lo[c] < 0.8 && lo[c] > 0.5 && hi[c] < 1.02, trousers = hi[c] < 1.2 && !glove;
        const arm = glove ? 1 : trousers ? 0 : y < 1.0 ? (da < 0.085 && ax > 0.19 ? 1 : 0) : smoothstep(ax - 0.15 - Math.max(0, 1.36 - y) * 0.04, 0, 0.055) * (da < 0.11 ? 1 : 0);
        if (arm > 0) {
          const f = smoothstep(1.2 - y, 0, 0.11);
          // Wrist and knuckles
          const t = (ax - WRIST[0]) * HAND_DIR[0] + (y - WRIST[1]) * HAND_DIR[1] + (z - WRIST[2]) * HAND_DIR[2];
          const h = glove ? smoothstep(t, -0.012, 0.022) : 0, g2 = glove ? smoothstep(t, 0.083, 0.098) : 0;
          list.push([`arm${k}`, arm * (1 - f)], [`fore${k}`, arm * f * (1 - h)], [`hand${k}`, arm * f * h * (1 - g2)], [`fing${k}`, arm * f * h * g2]);
        }
        const rest = 1 - arm;
        if (rest > 0) {
          if (y > 0.86) {
            const up = smoothstep(y, 0.96, 1.12);
            const leg = smoothstep(0.96 - y, 0, 0.1) * 0.5;
            const ch = smoothstep(y, 1.12, 1.3);
            list.push(['spine', rest * up * (1 - ch)], ['chest', rest * up * ch], ['pelvis', rest * (1 - up) * (1 - leg)], [`thigh${k}`, rest * (1 - up) * leg]);
          } else {
            const hip = smoothstep(0.86 - y, -0.02, 0.1), kn = smoothstep(KNEE_Y + 0.055 - y, 0, 0.11), an = smoothstep(ANKLE_Y + 0.06 - y, 0, 0.06);
            const inner = smoothstep(ax, 0, 0.05);
            list.push(['pelvis', rest * (1 - hip * lerp(0.5, 1, inner))], [`thigh${k}`, rest * hip * lerp(0.5, 1, inner) * (1 - kn)], [`shin${k}`, rest * hip * kn * (1 - an)], [`foot${k}`, rest * hip * kn * an]);
          }
        }
        list.sort((a, b) => b[1] - a[1]);
        let sum = 0;
        for (let q = 0; q < 4; q++) sum += list[q]?.[1] ?? 0;
        for (let q = 0; q < 4; q++) { idx[i * 4 + q] = list[q] ? id(list[q][0]) : 0; w[i * 4 + q] = (list[q]?.[1] ?? 0) / (sum || 1); }
      }
      g.setAttribute('skinIndex', new THREE.BufferAttribute(idx, 4));
      g.setAttribute('skinWeight', new THREE.BufferAttribute(w, 4));
      disposables.push(g);
      return g;
    };
    const body = buildBody('crew', 0.0165 / detail);
    const art = vestArt(vestColor, label);
    const cloth = clothMaterial({ scale: 8, bump: 0.8, dust: 0.2 });
    const vest = clothMaterial({ scale: 10, bump: 0.6, dust: 0.2, roughness: 0.8, decal: { map: art, rect: [-0.25, 0.96, 0.5, 0.56] } });
    const hard = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.52, metalness: 0.12 });
    disposables.push(art, cloth, vest, hard);
    for (const [g, m] of [[body.cloth, cloth], [body.vest, vest], [body.hard, hard]] as Array<[THREE.BufferGeometry, THREE.Material]>) {
      const s = new THREE.SkinnedMesh(weigh(g), m);
      s.castShadow = s.receiveShadow = true;
      s.frustumCulled = false;
      this.group.add(s);
      s.bind(skeleton);
    }
    const head = buildHead(0.0062 / detail);
    const skinMat = new THREE.MeshStandardMaterial({ color: skin, vertexColors: true, roughness: 0.62 });
    const eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });
    const helmet = new THREE.MeshPhysicalMaterial({ color: helmetColor, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.35 });
    helmet.color.multiplyScalar(0.82);
    this.skin = skinMat;
    disposables.push(skinMat, eyeMat, helmet);
    for (const [g, m] of [[head.skin, skinMat], [head.eyes, eyeMat], [head.helmet, helmet], [head.hard, hard], [head.strap, hard]] as Array<[THREE.BufferGeometry, THREE.Material]>) {
      const o = new THREE.Mesh(g, m);
      o.castShadow = m !== eyeMat;
      this.bones.head.add(o);
    }
    if (medic) {
      const pack = blend(0.02, box([0, 0.25, -0.205], [0.155, 0.225, 0.085], 0.05), box([0, 0.16, -0.295], [0.11, 0.1, 0.03], 0.025));
      const g = tint(meshField(pack, [-0.2, -0.02, -0.36], [0.2, 0.52, -0.09], 0.011 / detail), (x, y, z, o) => {
        const cross = z < -0.28 && y > 0.29 && y < 0.41 && (Math.abs(x) < 0.018 || (Math.abs(y - 0.35) < 0.018 && Math.abs(x) < 0.055));
        o.setHex(cross ? 0xe8e8e6 : 0x8f1d1a);
      });
      const o = new THREE.Mesh(g, hard);
      o.castShadow = true;
      o.position.y = -0.22;
      this.bones.chest.add(o);
      disposables.push(g);
    }
  }

  public get pos(): THREE.Vector3 { return this.group.position; }

  /** speed: ground speed in m/s; act: what the hands and knees are doing. */
  public animate(dt: number, speed: number, act: 'stand' | 'carry' | 'kneel' | 'work' | 'duck' | 'pilot', time: number): void {
    const t = { ...STAND, thigh: [...STAND.thigh], knee: [...STAND.knee], arm: [...STAND.arm], elbow: [...STAND.elbow] } as Pose;
    const p = this.now;
    if (speed > 0.08) {
      // Step length grows with pace, so feet do not slide
      const step = 0.42 + speed * 0.24;
      this.phase += (speed / step) * Math.PI * dt;
      const A = Math.asin(clamp(step / 2 / (THIGH + SHIN), 0, 0.6));
      [0, 1].forEach((i) => {
        const a = this.phase + i * Math.PI, sw = Math.sin(a), lift = Math.max(0, Math.cos(a));
        t.thigh[i] = sw * A * 1.05 + lift * 0.22;
        t.knee[i] = 0.08 + lift * (0.62 + speed * 0.16) + Math.max(0, -sw) * 0.1;
        t.arm[i] = act === 'carry' ? 0.02 : -sw * A * 0.9;
        t.elbow[i] = act === 'carry' ? 0.05 : 0.3 + Math.max(0, -sw) * 0.25;
      });
      t.drop = 0.018 + Math.abs(Math.sin(this.phase)) * 0.018;
      t.lean = act === 'carry' ? 0.07 : 0.05 + speed * 0.02;
    } else if (act === 'carry') {
      t.arm = [0.02, 0.02]; t.elbow = [0.05, 0.05];
    } else if (act === 'kneel' || act === 'work') {
      // Right knee on the ground, left foot forward
      t.drop = THIGH - 0.02;
      t.thigh = [1.42, 0.06]; t.knee = [1.5, 1.5];
      const w = act === 'work' ? 1 : 0, q = time * 5.2 + this.seed;
      t.lean = 0.42 + w * Math.sin(q * 0.5) * 0.09;
      t.arm = [0.75 + w * Math.sin(q) * 0.24, 0.82 - w * Math.sin(q) * 0.24];
      t.elbow = [0.5 - w * Math.sin(q) * 0.26, 0.45 + w * Math.sin(q) * 0.26];
      t.look = 0.25;
    } else if (act === 'pilot') {
      // Both hands on the controller, eyes going from the screen to the sky
      t.arm = [0.12, 0.12]; t.elbow = [1.38, 1.38]; t.look = 0.18 - 0.42 * Math.max(0, Math.sin(time * 0.6 + this.seed));
    } else if (act === 'duck') {
      t.drop = THIGH - 0.02;
      t.thigh = [1.42, 0.06]; t.knee = [1.5, 1.5];
      t.lean = 0.75; t.arm = [1.9, 1.9]; t.elbow = [1.9, 1.9]; t.look = 0.4;
    } else {
      t.arm = [0.03 + Math.sin(time * 0.7 + this.seed) * 0.02, 0.05]; t.lean = Math.sin(time * 0.5 + this.seed) * 0.012;
      t.look = Math.sin(time * 0.35 + this.seed * 3) * 0.04;
    }
    const k = speed > 0.08 ? 16 : 5.5;
    p.drop = damp(p.drop, t.drop, k, dt);
    p.lean = damp(p.lean, t.lean, k, dt);
    p.look = damp(p.look, t.look, 5, dt);
    for (const i of [0, 1]) {
      p.thigh[i] = damp(p.thigh[i], t.thigh[i], k, dt);
      p.knee[i] = damp(p.knee[i], t.knee[i], k, dt);
      p.arm[i] = damp(p.arm[i], t.arm[i], k, dt);
      p.elbow[i] = damp(p.elbow[i], t.elbow[i], k, dt);
    }
    const b = this.bones;
    b.pelvis.position.y = HIP_Y - p.drop;
    b.spine.rotation.x = p.lean;
    b.head.rotation.x = p.look - p.lean * 0.55;
    b.head.rotation.y = speed > 0.08 ? 0 : Math.sin(time * 0.4 + this.seed * 5) * (act === 'stand' ? 0.5 : 0.08);
    ['L', 'R'].forEach((s, i) => {
      b[`thigh${s}`].rotation.x = -p.thigh[i];
      b[`shin${s}`].rotation.x = p.knee[i];
      b[`foot${s}`].rotation.x = clamp(p.thigh[i] - p.knee[i], -0.5, 0.7);
      b[`arm${s}`].rotation.x = -p.arm[i] - p.lean * 0.6;
      b[`arm${s}`].rotation.z = act === 'duck' ? (i ? -0.25 : 0.25) : 0;
      b[`fore${s}`].rotation.z = act === 'pilot' ? (i ? -0.34 : 0.34) : 0;
      b[`fore${s}`].rotation.x = -p.elbow[i];
    });
    // The kneeling shin rests on the ground, toes back
    if (p.drop > 0.25) b.footR.rotation.x = lerp(b.footR.rotation.x, 0.9, clamp((p.drop - 0.25) * 8, 0, 1));
  }
}

let litterCache: { frame: THREE.BufferGeometry; bed: THREE.BufferGeometry; blanket: THREE.BufferGeometry; hair: THREE.BufferGeometry } | null = null;

/** Folding litter with carrying poles along z, and a person under a blanket when loaded. Origin at grip height. */
export class Litter {
  public readonly group = new THREE.Group();
  private readonly patient = new THREE.Group();

  constructor(seed: number, disposables: Disposable[]) {
    if (!litterCache) {
      const poles: Field = blend(0, ...[-1, 1].map((s) => capsule([s * 0.262, 0, -1.32], [s * 0.262, 0, 1.32], 0.0165, 0.0165)), ...[-0.9, 0.9].map((z) => capsule([-0.262, -0.02, z], [0.262, -0.02, z], 0.012, 0.012)));
      const frame = tint(meshField(poles, [-0.3, -0.05, -1.36], [0.3, 0.04, 1.36], 0.011), (_x, _y, z, o) => o.setHex(Math.abs(z) > 1.12 ? 0x17181a : 0x9aa0a4));
      const sheet: Field = (x, y, z) => smax(Math.abs(y + 0.075 * (1 - (x / 0.262) ** 2)) - 0.006, Math.max(Math.abs(x) - 0.27, Math.abs(z) - 0.96), 0.004) * 0.8;
      const bed = tint(meshField(sheet, [-0.29, -0.1, -0.98], [0.29, 0.03, 0.98], 0.012), 0xd9541a);
      // Body under the blanket: shoulders, arms folded, knees a little up, feet
      const body = blend(0.07, ellipsoid([0, 0.045, -0.42], [0.2, 0.11, 0.2]), ellipsoid([0, 0.03, -0.1], [0.175, 0.1, 0.24]), capsule([0.16, 0.02, -0.4], [0.1, 0.1, -0.1], 0.05, 0.04), capsule([-0.16, 0.02, -0.4], [-0.08, 0.1, -0.12], 0.05, 0.04),
        limb(0.04, [[0.08, 0.02, 0.05], [0.09, 0.07, 0.4], [0.08, 0.0, 0.8]], [0.08, 0.062, 0.05]), limb(0.04, [[-0.08, 0.02, 0.05], [-0.09, 0.05, 0.4], [-0.08, 0.0, 0.8]], [0.08, 0.062, 0.05]), capsule([0.08, 0.03, 0.82], [0.09, 0.1, 0.84], 0.04, 0.035), capsule([-0.08, 0.03, 0.82], [-0.09, 0.1, 0.84], 0.04, 0.035));
      const blanketF: Field = (x, y, z) => {
        const drape = Math.max(body(x, y, z) - 0.012, -0.03 - y);
        const flat = smax(Math.abs(y + 0.035 + Math.abs(x) * 0.12) - 0.01, Math.max(Math.abs(x) - 0.25, Math.abs(z - 0.14) - 0.78), 0.01);
        return Math.min(drape, flat) + Math.sin(z * 31 + x * 14 + 2 * Math.sin(x * 22)) * 0.004;
      };
      const blanket = tint(meshField(blanketF, [-0.28, -0.1, -0.68], [0.28, 0.2, 0.96], 0.013), (_x, _y, z, o) => o.setHex(z < -0.56 ? 0xc9c4b8 : 0x5b6a4e));
      const hair = tint(meshField((x, y, z) => smax(ellipsoid([0, 0.118, -0.018], [0.083, 0.099, 0.1])(x, y, z), Math.max(0, z) * 1.3 + 0.085 - y - Math.max(0, -z) * 1.15, 0.006), [-0.11, -0.02, -0.14], [0.11, 0.24, 0.12], 0.009), 0xffffff);
      litterCache = { frame, bed, blanket, hair };
    }
    const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.5 });
    const fabric = clothMaterial({ scale: 12, bump: 0.5, dust: 0.25 });
    const add = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D) => {
      const o = new THREE.Mesh(g, m);
      o.castShadow = o.receiveShadow = true;
      to.add(o);
      return o;
    };
    add(litterCache.frame, metal, this.group);
    add(litterCache.bed, fabric, this.group);
    add(litterCache.blanket, fabric, this.patient);
    const head = buildHead(0.0075);
    const pick = Math.abs(Math.floor(seed * 7.3));
    const skin = new THREE.MeshStandardMaterial({ color: SKINS[pick % SKINS.length], vertexColors: true, roughness: 0.78 });
    skin.color.lerp(new THREE.Color(0x9a9082), 0.25);
    const eye = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.15 });
    const hair = new THREE.MeshStandardMaterial({ color: new THREE.Color([0x1c1512, 0x2c1e15, 0x4a3524][pick % 3]).lerp(new THREE.Color(0x8d8578), 0.25), vertexColors: true, roughness: 0.95 });
    const h = new THREE.Group();
    // Lying face up, crown towards -z
    h.rotation.x = -Math.PI / 2;
    h.position.set(0, -0.005, -0.62);
    add(head.skin, skin, h);
    add(head.eyes, eye, h);
    add(litterCache.hair, hair, h);
    this.patient.add(h);
    this.patient.visible = false;
    this.group.add(this.patient);
    disposables.push(metal, fabric, skin, eye, hair);
  }

  public load(): void { this.patient.visible = true; }
  public get loaded(): boolean { return this.patient.visible; }
}

export interface Job { area: number; x: number; z: number; ax: number; az: number; onFreed: () => void }
export type CrewStage = 'idle' | 'in' | 'work' | 'out' | 'handover' | 'home';

const GAP = 2.64; // between the two bearers, so hands meet the poles
const WORK_S = 17;

export class ExtractionCrew {
  public readonly root = new THREE.Group();
  public stage: CrewStage = 'idle';
  public job: Job | null = null;
  /** Back of the ambulance when it is waiting: patients go in there. */
  public dock: { x: number; z: number; inX: number; inZ: number } | null = null;
  private into: { x: number; z: number; inX: number; inZ: number } | null = null;
  /** The litter is on board. */
  public onLoaded: (() => void) | null = null;
  public readonly people: CrewFigure[] = [];
  private readonly litters: Litter[] = [];
  private litter: Litter;
  private queue: Job[] = [];
  private path: THREE.Vector3[] = [];
  private len: number[] = [];
  private s = 0;
  private t = 0;
  private held = 0;
  private walked = 0;
  private readonly disposables: Disposable[] = [];
  private speeds = [0, 0, 0];
  private seeds = 1;

  constructor(private readonly field: SolidField, private readonly home: THREE.Vector3, private readonly homeYaw: number, private readonly avoid: Array<[number, number]>, private readonly detail: number) {
    this.people.push(
      new CrewFigure('RESCATE', 0xe85d04, 0xe0b81e, SKINS[1], false, detail, this.disposables),
      new CrewFigure('RESCATE', 0xe85d04, 0xe0b81e, SKINS[0], false, detail, this.disposables),
      new CrewFigure('MEDICO', 0xb3261e, 0xf1f1ee, SKINS[3], true, detail, this.disposables)
    );
    for (const p of this.people) this.root.add(p.group);
    this.litter = this.newLitter();
    this.settle();
  }

  private newLitter(): Litter {
    const l = new Litter(this.seeds++ * 1.37 + this.home.x, this.disposables);
    this.litters.push(l);
    this.root.add(l.group);
    return l;
  }

  private at(forward: number, side: number): THREE.Vector3 {
    const s = Math.sin(this.homeYaw), c = Math.cos(this.homeYaw);
    const x = this.home.x + s * forward + c * side, z = this.home.z + c * forward - s * side;
    return new THREE.Vector3(x, this.field.floor(x, z, this.home.y, 0.6), z);
  }

  /** Waiting at the staging area, litter on the ground beside them. */
  private settle(): void {
    [[0.5, -0.7], [0.45, 0.35], [-0.5, 0.9]].forEach(([f, d], i) => {
      this.people[i].pos.copy(this.at(f, d));
      this.people[i].group.rotation.y = this.homeYaw + (i - 1) * 0.3;
    });
    this.litter.group.position.copy(this.at(-1.0, -0.4)).add(new THREE.Vector3(0, 0.13, 0));
    this.litter.group.rotation.set(0, this.homeYaw + Math.PI / 2, 0);
  }

  public send(job: Job): void { this.queue.push(job); }
  public get busy(): boolean { return this.stage !== 'idle' || this.queue.length > 0; }
  public queued(area: number): boolean { return this.queue.some((q) => q.area === area); }
  public get litterLoaded(): number { return this.litters.filter((l) => l.loaded).length; }

  /** Bodies the dog has to walk around. */
  public bodies(): Array<[number, number, number]> {
    return this.people.map((p) => [p.pos.x, p.pos.z, 0.24]);
  }

  private setPath(pts: THREE.Vector3[]): void {
    this.path = pts;
    this.len = [0];
    for (let i = 1; i < pts.length; i++) this.len.push(this.len[i - 1] + pts[i].distanceTo(pts[i - 1]));
  }

  private sample(s: number, out: THREE.Vector3): number {
    const L = this.len, n = L.length - 1;
    const c = clamp(s, 0, L[n]);
    let i = 0;
    while (i < n - 1 && L[i + 1] < c) i++;
    const k = L[i + 1] > L[i] ? (c - L[i]) / (L[i + 1] - L[i]) : 0;
    out.copy(this.path[i]).lerp(this.path[i + 1], k);
    // Before the start of the path the line simply extends back
    if (s < 0) out.addScaledVector(_d.copy(this.path[1]).sub(this.path[0]).setY(0).normalize(), s);
    out.y = this.field.floor(out.x, out.z, out.y, 0.7);
    return Math.atan2(this.path[i + 1].x - this.path[i].x, this.path[i + 1].z - this.path[i].z);
  }

  /** Walks a person-sized route over the rubble. */
  public route(from: THREE.Vector3, tx: number, tz: number): THREE.Vector3[] | null {
    const G = 0.45, f = this.field, key = (i: number, j: number) => i * 4096 + j + 2048 * 4097;
    const cell = (v: number) => Math.round(v / G);
    const start = [cell(from.x), cell(from.z)] as const, goal = [cell(tx), cell(tz)] as const;
    type N = { i: number; j: number; y: number; g: number; h: number; p: N | null };
    const open: N[] = [{ i: start[0], j: start[1], y: from.y, g: 0, h: 0, p: null }];
    const best = new Map<number, number>([[key(start[0], start[1]), 0]]);
    let near: N = open[0], nearH = Infinity, end: N | null = null;
    for (let it = 0; open.length && it < 9000; it++) {
      let bi = 0;
      for (let k = 1; k < open.length; k++) if (open[k].g + open[k].h < open[bi].g + open[bi].h) bi = k;
      const n = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      if (n.g > (best.get(key(n.i, n.j)) ?? Infinity) + 1e-6) continue;
      const hd = Math.hypot(n.i - goal[0], n.j - goal[1]);
      if (hd < nearH) { nearH = hd; near = n; }
      if (hd < 1) { end = n; break; }
      for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
        if (!di && !dj) continue;
        const i = n.i + di, j = n.j + dj, x = i * G, z = j * G;
        const y = f.floor(x, z, n.y, 0.5);
        if (Math.abs(y - n.y) > 0.5 || !f.personFits(x, z, y, 1.75)) continue;
        if (this.avoid.some(([ax, az]) => Math.hypot(ax - x, az - z) < 0.62)) continue;
        const g = n.g + Math.hypot(di, dj) + Math.abs(y - n.y) * 5;
        const k = key(i, j);
        if (g >= (best.get(k) ?? Infinity) - 1e-6) continue;
        best.set(k, g);
        open.push({ i, j, y, g, h: Math.hypot(i - goal[0], j - goal[1]), p: n });
      }
    }
    end ??= nearH < 7 ? near : null;
    if (!end) return null;
    let pts: THREE.Vector3[] = [];
    for (let n: N | null = end; n; n = n.p) pts.push(new THREE.Vector3(n.i * G, n.y, n.j * G));
    pts.reverse();
    pts[0].copy(from);
    // Straighten where there is room, then round the corners
    const clear = (a: THREE.Vector3, b: THREE.Vector3) => {
      const d = a.distanceTo(b), steps = Math.ceil(d / 0.25);
      let y = a.y;
      for (let k = 1; k <= steps; k++) {
        const x = lerp(a.x, b.x, k / steps), z = lerp(a.z, b.z, k / steps), ny = f.floor(x, z, y, 0.45);
        if (Math.abs(ny - y) > 0.3 || !f.personFits(x, z, ny, 1.75) || this.avoid.some(([ax, az]) => Math.hypot(ax - x, az - z) < 0.6)) return false;
        y = ny;
      }
      return true;
    };
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1;) {
      let j = Math.min(pts.length - 1, i + 24);
      while (j > i + 1 && !clear(pts[i], pts[j])) j--;
      out.push(pts[j]);
      i = j;
    }
    pts = out;
    for (let r = 0; r < 2; r++) {
      const q = [pts[0]];
      for (let i = 0; i < pts.length - 1; i++) {
        const a = pts[i], b = pts[i + 1], c = Math.min(0.25, 0.5 / Math.max(0.01, a.distanceTo(b)));
        if (i > 0) q.push(a.clone().lerp(b, c));
        if (i < pts.length - 2) q.push(b.clone().lerp(a, c));
      }
      q.push(pts[pts.length - 1]);
      pts = q;
    }
    return pts.length > 1 ? pts : null;
  }

  private follow(dt: number, want: number, lead: number[], act: 'carry' | 'stand', time: number, blocked: boolean): void {
    this.held = blocked ? this.held + dt : 0;
    const v = blocked && this.held < 4 ? 0 : want;
    this.walked = damp(this.walked, v, 5, dt);
    this.s += this.walked * dt;
    const end = this.len[this.len.length - 1];
    lead.forEach((who, k) => {
      const p = this.people[who], s = Math.min(end, this.s) - (k === 0 ? 0 : k === 1 ? GAP : GAP + 1.5);
      const yaw = this.sample(s, _p);
      const moved = Math.hypot(_p.x - p.pos.x, _p.z - p.pos.z) / Math.max(dt, 1e-3);
      this.speeds[who] = damp(this.speeds[who], Math.min(2, moved), 8, dt);
      // From where they were waiting they fall in behind the leader without jumping
      const pull = moved > 2.2 ? Math.min(1, (2.1 * dt) / Math.max(0.001, Math.hypot(_p.x - p.pos.x, _p.z - p.pos.z))) : 1;
      p.pos.x += (_p.x - p.pos.x) * pull;
      p.pos.z += (_p.z - p.pos.z) * pull;
      p.pos.y = damp(p.pos.y, this.field.floor(p.pos.x, p.pos.z, p.pos.y, 0.7), 12, dt);
      const dy = Math.atan2(Math.sin(yaw - p.group.rotation.y), Math.cos(yaw - p.group.rotation.y));
      p.group.rotation.y += dy * Math.min(1, dt * 6);
      p.animate(dt, this.speeds[who] < 0.1 ? 0 : this.speeds[who], who < 2 ? act : 'stand', time);
    });
  }

  /** The litter hangs from four hands. */
  private carryLitter(front: number, back: number, dt: number): void {
    const a = this.people[front].pos, b = this.people[back].pos, g = this.litter.group;
    const ya = a.y + 0.765, yb = b.y + 0.765;
    _p.set((a.x + b.x) / 2, (ya + yb) / 2, (a.z + b.z) / 2);
    g.position.lerp(_p, Math.min(1, dt * 9));
    const yaw = Math.atan2(a.x - b.x, a.z - b.z), flat = Math.hypot(a.x - b.x, a.z - b.z);
    // Feet first: the person's head stays by the rear bearer
    const pitch = -Math.atan2(ya - yb, Math.max(1, flat));
    _q.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ'));
    g.quaternion.slerp(_q, Math.min(1, dt * 9));
  }

  public update(dt: number, time: number, freeze: boolean, blocker: THREE.Vector3 | null): void {
    if (freeze) {
      // Long blast: everybody stops and gets low
      for (const p of this.people) p.animate(dt, 0, this.stage === 'out' || this.stage === 'in' ? 'kneel' : 'duck', time);
      return;
    }
    this.t += dt;
    if (this.stage === 'idle') {
      for (const p of this.people) p.animate(dt, 0, 'stand', time);
      const next = this.queue[0];
      if (!next) return;
      const start = this.people[0].pos.clone();
      const r = this.route(start, next.ax, next.az);
      this.queue.shift();
      if (!r) { next.onFreed(); return; }
      this.job = next;
      this.setPath(r);
      this.s = 0;
      this.t = 0;
      this.stage = 'in';
      return;
    }
    if (this.stage === 'home') {
      // Back to the staging area, where the next litter waits
      const L0 = this.people[0].pos, near = blocker !== null && Math.hypot(blocker.x - L0.x, blocker.z - L0.z) < 1.05;
      this.follow(dt, 1.3, [0, 1, 2], 'stand', time, near);
      if (this.s >= this.len[this.len.length - 1]) { this.stage = 'idle'; this.t = 0; }
      return;
    }
    const lead = this.stage === 'out' ? 1 : 0;
    const L = this.people[lead].pos;
    const ahead = blocker !== null && Math.hypot(blocker.x - L.x, blocker.z - L.z) < 1.05;
    if (this.stage === 'in') {
      const lifting = this.t < 1.4;
      if (lifting) {
        // Pick the litter up
        for (const p of this.people) p.animate(dt, 0, this.t < 0.7 ? 'kneel' : 'carry', time);
        if (this.t > 0.7) this.follow(dt, 0.6, [0, 1, 2], 'carry', time, ahead);
      } else this.follow(dt, 1.45, [0, 1, 2], 'carry', time, ahead);
      if (this.t > 0.6) this.carryLitter(0, 1, dt);
      if (this.s >= this.len[this.len.length - 1] && this.walked > 0) { this.stage = 'work'; this.t = 0; this.walked = 0; }
    } else if (this.stage === 'work') {
      const j = this.job!, g = this.litter.group;
      g.position.y = damp(g.position.y, this.field.floor(g.position.x, g.position.z, g.position.y, 0.3) + 0.13, 5, dt);
      this.people.forEach((p, i) => {
        // The second rescuer comes up beside the first; the medic waits by the litter
        let tx = p.pos.x, tz = p.pos.z;
        if (i === 1) {
          const a = this.people[0].pos, dx = j.x - a.x, dz = j.z - a.z, d = Math.hypot(dx, dz) || 1;
          for (const s of [0.75, -0.75]) {
            const x = a.x - (dz / d) * s, z = a.z + (dx / d) * s, y = this.field.floor(x, z, a.y, 0.4);
            if (Math.abs(y - a.y) < 0.4 && this.field.personFits(x, z, y, 1.6)) { tx = x; tz = z; break; }
          }
        }
        const d = Math.hypot(tx - p.pos.x, tz - p.pos.z), mv = i === 1 && this.t > 0.9 && this.t < WORK_S - 3.2 && d > 0.05 ? Math.min(1.1, d * 2.5) : 0;
        const back = i === 1 && this.t >= WORK_S - 3.2;
        let v = mv;
        if (back) {
          // Returns to the head of the litter to lift
          this.sample(this.len[this.len.length - 1] - GAP, _p);
          tx = _p.x; tz = _p.z;
          const e = Math.hypot(tx - p.pos.x, tz - p.pos.z);
          v = e > 0.05 ? Math.min(1.3, e * 2.5) : 0;
        }
        if (v > 0) {
          const e = Math.hypot(tx - p.pos.x, tz - p.pos.z) || 1;
          p.pos.x += ((tx - p.pos.x) / e) * v * dt;
          p.pos.z += ((tz - p.pos.z) / e) * v * dt;
          p.pos.y = damp(p.pos.y, this.field.floor(p.pos.x, p.pos.z, p.pos.y, 0.5), 10, dt);
        }
        const loaded = this.litter.loaded;
        const fx = v > 0 ? tx : i < 2 && !loaded ? j.x : g.position.x, fz = v > 0 ? tz : i < 2 && !loaded ? j.z : g.position.z;
        const yaw = Math.atan2(fx - p.pos.x, fz - p.pos.z), dy = Math.atan2(Math.sin(yaw - p.group.rotation.y), Math.cos(yaw - p.group.rotation.y));
        p.group.rotation.y += dy * Math.min(1, dt * 5);
        p.animate(dt, v, v > 0 ? 'stand' : i < 2 ? (loaded ? 'kneel' : 'work') : loaded ? 'work' : 'stand', time);
      });
      if (this.t > WORK_S * 0.72 && !this.litter.loaded) { this.litter.load(); j.onFreed(); }
      if (this.t > WORK_S) {
        // Out the same way: the rear bearer now leads
        const back = [...this.path].reverse();
        this.into = this.dock;
        const end = this.dock ?? this.at(-1.6 - (this.litters.length - 1) * 0.95, 1.4);
        const tail = this.route(back[back.length - 1].clone(), end.x, end.z);
        if (tail) back.push(...tail.slice(1));
        this.setPath(back);
        this.s = GAP;
        this.t = 0;
        this.stage = 'out';
      }
    } else if (this.stage === 'out') {
      if (this.t < 1.2) for (const p of this.people) p.animate(dt, 0, this.t < 0.6 ? 'kneel' : 'carry', time);
      else this.follow(dt, 1.0, [1, 0, 2], 'carry', time, ahead);
      if (this.t > 0.5) this.carryLitter(1, 0, dt);
      if (this.s >= this.len[this.len.length - 1]) { this.stage = 'handover'; this.t = 0; this.walked = 0; }
    } else if (this.stage === 'handover') {
      const g = this.litter.group;
      g.position.y = damp(g.position.y, this.field.floor(g.position.x, g.position.z, g.position.y, 0.3) + 0.13, 5, dt);
      _q.setFromEuler(_e.set(0, Math.atan2(2 * (g.quaternion.w * g.quaternion.y + g.quaternion.x * g.quaternion.z), 1 - 2 * (g.quaternion.y ** 2 + g.quaternion.x ** 2)), 0, 'YXZ'));
      g.quaternion.slerp(_q, Math.min(1, dt * 5));
      const van = this.into;
      if (van && this.litter.group.visible) {
        // Lifted onto the floor of the ambulance and pushed in
        const k = clamp((this.t - 1) / 2.6, 0, 1), y0 = this.field.floor(van.x, van.z, g.position.y, 1);
        g.position.y = damp(g.position.y, y0 + (k > 0 ? 0.78 : 0.13), 5, dt);
        if (k > 0.25) { g.position.x = damp(g.position.x, van.inX, 2.6, dt); g.position.z = damp(g.position.z, van.inZ, 2.6, dt); }
        if (k >= 1) { g.visible = false; this.onLoaded?.(); }
      }
      for (const [i, p] of this.people.entries()) p.animate(dt, 0, van ? 'stand' : this.t < 1.2 ? 'kneel' : i === 2 && this.t < 4.5 ? 'work' : 'stand', time);
      if (this.t > 4.5) {
        this.stage = 'home';
        this.t = 0;
        this.s = 0;
        this.walked = 0;
        this.into = null;
        const r = this.route(this.people[0].pos.clone(), this.at(0.5, -0.7).x, this.at(0.5, -0.7).z);
        if (r) this.setPath(r); else this.stage = 'idle';
        this.job = null;
        this.litter = this.newLitter();
        this.litter.group.position.copy(this.at(-1.0, -0.4)).add(new THREE.Vector3(0, 0.13, 0));
        this.litter.group.rotation.set(0, this.homeYaw + Math.PI / 2, 0);
      }
    }
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

const _d = new THREE.Vector3();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
