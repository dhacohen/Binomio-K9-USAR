import * as THREE from 'three';
import { ANKLE_Y, CrewFigure, HAND_DIR, HIP_Y, KNEE_Y, WRIST } from './crew';

/**
 * A person who acts: feet that plant on the real ground, hands that go to things, eyes that follow the dog.
 * Used for the handler seen from outside and for the officer who gives the orders.
 */

const { clamp, damp, lerp, smoothstep } = THREE.MathUtils;
const SIDES = [-1, 1] as const, KEY = ['L', 'R'] as const;
const FOOT_X = 0.115;
const TOE = 0.15;

export type Stance = 'stand' | 'crouch' | 'kneel' | 'duck';
export type HandShape = 'relax' | 'open' | 'fist' | 'point';

export interface ArmGoal {
  /** World position for the wrist. */
  at: THREE.Vector3;
  shape?: HandShape;
  /** World direction of the fingers; left out, the hand follows the forearm. */
  dir?: THREE.Vector3;
  /** World direction the palm faces. */
  palm?: THREE.Vector3;
}

export interface ActorInput {
  x: number; y: number; z: number;
  /** Where the body should face. */
  yaw: number;
  vx: number; vz: number;
  ground: (x: number, z: number, y: number) => number;
  look: THREE.Vector3 | null;
  stance: Stance;
  right: ArmGoal | null;
  left: ArmGoal | null;
  /** 0 to 1 while speaking. */
  talk: number;
  /** Extra forward bend of the trunk, for work done low down. */
  bend?: number;
  /** Hands off the walking swing: phone, clipboard. */
  busy?: boolean;
}

interface Foot { p: THREE.Vector3; yaw: number; from: THREE.Vector3; fromYaw: number; to: THREE.Vector3; toYaw: number; t: number; dur: number; air: boolean; pitch: number; age: number; run: number }

const OPEN: Record<HandShape, number> = { relax: 0, open: 0.85, fist: -0.75, point: 0.5 };

const v = () => new THREE.Vector3();
const _a = v(), _b = v(), _c = v(), _d = v(), _e = v(), _f = v(), _g = v(), _pole = v(), _hip = v(), _ank = v(), _knee = v();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _q3 = new THREE.Quaternion(), _inv = new THREE.Quaternion(), _eu = new THREE.Euler();

function frame(y: THREE.Vector3, pole: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _e.copy(y).normalize();
  _f.copy(pole).addScaledVector(_e, -pole.dot(_e));
  if (_f.lengthSq() < 1e-6) _f.set(1, 0, 0).addScaledVector(_e, -_e.x);
  _f.normalize();
  _g.crossVectors(_e, _f);
  return out.setFromRotationMatrix(_m.makeBasis(_g, _e, _f));
}

/** Rotation that takes a rest direction and rest pole to new ones. */
class Aim {
  private readonly rest = new THREE.Quaternion();
  constructor(dir: THREE.Vector3, pole: THREE.Vector3) { frame(dir, pole, this.rest).invert(); }
  public to(dir: THREE.Vector3, pole: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
    return frame(dir, pole, out).multiply(this.rest);
  }
}

export class Actor extends CrewFigure {
  private readonly feet: Foot[];
  private readonly thighAim: Aim[] = [];
  private readonly shinAim: Aim[] = [];
  private readonly armAim: Aim[] = [];
  private readonly foreAim: Aim[] = [];
  private readonly handAim: Aim[] = [];
  private readonly L1: number; private readonly L2: number; private readonly A1: number; private readonly A2: number;
  private yaw = 0;
  private gait = 0;
  private moving = false;
  private pelvisY = HIP_Y;
  private lean = 0;
  private roll = 0;
  private accel = 0;
  private lastV = 0;
  private headYaw = 0;
  private headPitch = 0;
  private kneel = 0;
  private crouch = 0;
  private duck = 0;
  private readonly armW = [0, 0];
  private readonly shape = [0, 0];
  private readonly goal = [v(), v()];
  private readonly swing = [0, 0];
  private rough = 0;
  private busy = 0;
  private bend = 0;
  private jaw = 0;
  private blink = 2;
  private step = 0;
  private started = false;
  private readonly mouth: THREE.Mesh;
  private readonly lids: THREE.Mesh[] = [];
  private readonly idleSeed = Math.random() * 50;
  /** Called with the strength of each footfall. */
  public onStep: ((strength: number) => void) | null = null;
  /** Furthest a planted foot has moved, for tests. */
  public slip = 0;

  constructor(label: string, vest: number, helmet: number, skin: number, medic: boolean, detail: number, own: Array<{ dispose: () => void }>) {
    super(label, vest, helmet, skin, medic, detail, own);
    const b = this.bones, fwd = new THREE.Vector3(0, 0, 1), back = new THREE.Vector3(0, 0, -1);
    SIDES.forEach((s, i) => {
      const k = KEY[i];
      this.thighAim.push(new Aim(b[`shin${k}`].position.clone().negate(), fwd));
      this.shinAim.push(new Aim(b[`foot${k}`].position.clone().negate(), fwd));
      this.armAim.push(new Aim(b[`fore${k}`].position.clone().negate(), back));
      this.foreAim.push(new Aim(b[`hand${k}`].position.clone().negate(), back));
      const d = new THREE.Vector3(HAND_DIR[0] * s, HAND_DIR[1], HAND_DIR[2]);
      this.handAim.push(new Aim(d.clone().negate(), new THREE.Vector3(-s, 0, 0)));
    });
    this.L1 = b.shinR.position.length();
    this.L2 = b.footR.position.length();
    this.A1 = b.foreR.position.length();
    this.A2 = b.handR.position.length();
    this.feet = SIDES.map(() => ({ p: v(), yaw: 0, from: v(), fromYaw: 0, to: v(), toYaw: 0, t: 0, dur: 0.4, air: false, pitch: 0, age: 0, run: 0 }));

    // Mouth and eyelids, small but what makes someone who talks look alive
    const mg = new THREE.SphereGeometry(1, 16, 10), mm = new THREE.MeshStandardMaterial({ color: 0x2a0f0d, roughness: 0.7 });
    this.mouth = new THREE.Mesh(mg, mm);
    this.mouth.position.set(0, 0.0352, 0.0812);
    b.head.add(this.mouth);
    const lg = new THREE.SphereGeometry(0.0131, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const lm = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.62 });
    lm.color.multiplyScalar(0.8);
    for (const s of SIDES) {
      const l = new THREE.Mesh(lg, lm);
      l.position.set(s * 0.031, 0.0935, 0.0655);
      b.head.add(l);
      this.lids.push(l);
    }
    own.push(mg, mm, lg, lm);
  }

  public place(x: number, y: number, z: number, yaw: number, ground: ActorInput['ground']): void {
    this.yaw = yaw;
    this.group.position.set(x, y, z);
    this.group.rotation.y = yaw;
    this.pelvisY = y + HIP_Y - 0.02;
    this.moving = false;
    this.lastV = 0;
    SIDES.forEach((s, i) => {
      const f = this.feet[i];
      this.neutral(x, z, yaw, s, f.p);
      f.p.y = ground(f.p.x, f.p.z, y);
      f.yaw = yaw + s * 0.12;
      f.air = false;
      f.pitch = 0;
      f.age = 1;
    });
    this.started = true;
  }

  public get facing(): number { return this.yaw; }
  public get placed(): boolean { return this.started; }

  /** World position of a wrist, for props and tests. 0 = the person's right hand, 1 = left. */
  public wrist(i: 0 | 1, out: THREE.Vector3): THREE.Vector3 { return this.bones[`hand${KEY[i]}`].getWorldPosition(out); }
  public eye(out: THREE.Vector3): THREE.Vector3 { return this.bones.head.localToWorld(out.set(0, 0.094, 0.07)); }
  public footPoints(): THREE.Vector3[] { return this.feet.map((f) => f.p); }
  /** Something carried: 0 right hand, 1 left hand, in the hand's own space. */
  public hold(i: 0 | 1, o: THREE.Object3D): void { this.bones[`hand${KEY[i]}`].add(o); }
  public wear(bone: 'pelvis' | 'chest', o: THREE.Object3D): void { this.bones[bone].add(o); }

  public nod(by: number): void { this.bones.head.rotation.x += by; }
  /** A point on the pelvis given in standing coordinates, moved to the world. */
  public beltPoint(p: THREE.Vector3, q: THREE.Quaternion): void {
    const b = this.bones.pelvis;
    p.y -= HIP_Y;
    b.localToWorld(p);
    b.getWorldQuaternion(q);
  }

  private neutral(x: number, z: number, yaw: number, s: number, out: THREE.Vector3, ahead = 0): THREE.Vector3 {
    const c = Math.cos(yaw), n = Math.sin(yaw), w = FOOT_X * s;
    return out.set(x + c * w + n * ahead, out.y, z - n * w + c * ahead);
  }

  public act(dt: number, a: ActorInput, time: number): void {
    if (!this.started) this.place(a.x, a.y, a.z, a.yaw, a.ground);
    const speed = Math.hypot(a.vx, a.vz);
    const wrap = (q: number) => Math.atan2(Math.sin(q), Math.cos(q));
    // Turning: quicker on the move, with a natural limit
    const want = wrap(a.yaw - this.yaw), rate = speed > 0.3 ? 7.5 : 4.6;
    this.yaw += clamp(want * Math.min(1, dt * 7), -rate * dt, rate * dt);
    const turning = clamp(want, -1, 1);
    this.accel = damp(this.accel, clamp((speed - this.lastV) / Math.max(dt, 1e-3), -8, 8), 7, dt);
    this.lastV = speed;
    const run = smoothstep(speed, 2.3, 3.6);
    this.kneel = damp(this.kneel, a.stance === 'kneel' ? 1 : 0, 6.5, dt);
    this.crouch = damp(this.crouch, a.stance === 'crouch' ? 1 : 0, 7, dt);
    this.duck = damp(this.duck, a.stance === 'duck' ? 1 : 0, 9, dt);
    this.busy = damp(this.busy, a.busy ? 1 : 0, 6, dt);
    this.bend = damp(this.bend, a.bend ?? 0, 6, dt);
    const low = Math.max(this.kneel, this.duck);

    this.walk(dt, a, speed, run, low);

    // Pelvis rides on the feet that carry weight and can never be further than the legs reach
    const [fl, fr] = this.feet;
    const base = Math.min(fl.p.y, fr.p.y) * 0.65 + Math.max(fl.p.y, fr.p.y) * 0.35;
    const cyc = this.gait * Math.PI * 2;
    const go = clamp(speed / 0.8, 0, 1);
    const drop = 0.018 + go * (0.022 + run * 0.045) + this.rough * go * 0.035 + this.crouch * 0.3 + low * 0.44;
    const bob = go * (run > 0.5 ? Math.cos(cyc * 2 + 0.6) * 0.034 : -Math.cos(cyc * 2 - 0.35) * 0.016);
    let hip = base + HIP_Y - drop + bob + Math.sin(time * 1.5 + this.idleSeed) * 0.0025;
    const reach = (this.L1 + this.L2) * 0.997;
    for (const f of this.feet) {
      if (f.air) continue;
      const heel = Math.sin(Math.max(0, f.pitch)) * TOE;
      const d = Math.min(reach * 0.9, Math.hypot(f.p.x - a.x, f.p.z - a.z) - 0.02);
      hip = Math.min(hip, f.p.y + ANKLE_Y + heel + Math.sqrt(reach * reach - Math.max(0, d) ** 2) + 0.02);
    }
    this.pelvisY = Math.abs(this.pelvisY - hip) > 1.2 ? hip : damp(this.pelvisY, hip, hip > this.pelvisY ? 24 : 15, dt);

    const g = this.group, b = this.bones;
    g.position.set(a.x, this.pelvisY - HIP_Y, a.z);
    g.rotation.y = this.yaw;
    // Weight goes over the standing leg, hips turn with the stride
    const idleShift = Math.sin(time * 0.43 + this.idleSeed) * (1 - go) * (1 - low);
    const sway = go * Math.sin(cyc) * 0.02 * (1 - run * 0.5) + smoothstep(Math.abs(idleShift), 0.35, 0.9) * Math.sign(idleShift) * 0.028;
    const lateral = clamp((a.vx * Math.cos(this.yaw) - a.vz * Math.sin(this.yaw)) * 0.02, -0.06, 0.06);
    this.roll = damp(this.roll, -lateral + clamp(turning, -0.5, 0.5) * go * 0.1, 6, dt);
    const slope = (fl.p.y - fr.p.y) * 0;
    const lean = 0.02 + go * 0.035 + run * 0.12 + clamp(this.accel * 0.028, -0.14, 0.16) + this.rough * go * 0.08 + this.crouch * 0.5 + this.kneel * 0.16 + this.duck * 0.75 + this.bend + slope;
    this.lean = damp(this.lean, lean, 9, dt);
    b.pelvis.position.set(sway, HIP_Y, low * -0.02);
    b.pelvis.rotation.set(this.lean * 0.22, go * Math.sin(cyc + 0.3) * 0.09 * (1 + run * 0.4), sway * 1.4 + this.roll * 0.4, 'YXZ');
    b.spine.rotation.set(this.lean * 0.45, -b.pelvis.rotation.y * 0.8, -sway * 1.5 + this.roll * 0.3, 'YXZ');

    this.gaze(dt, a, speed, time);
    const twist = clamp(this.headYaw * 0.26, -0.34, 0.34);
    const breath = Math.sin(time * (1.45 + run * 2.4) + this.idleSeed);
    b.chest.rotation.set(this.lean * 0.33 + breath * 0.008, -go * Math.sin(cyc + 0.3) * 0.1 * (1 + run * 0.6) + twist, this.roll * 0.3, 'YXZ');
    b.head.rotation.set(this.headPitch - (b.pelvis.rotation.x + b.spine.rotation.x + b.chest.rotation.x) * 0.86, clamp(this.headYaw - twist, -1.15, 1.15), 0, 'YXZ');
    g.updateMatrixWorld(true);
    this.legs(low);
    this.arms(dt, a, speed, run, go, time);
    this.face(dt, a.talk, time);
  }

  private walk(dt: number, a: ActorInput, speed: number, run: number, low: number): void {
    const vx = a.vx, vz = a.vz;
    const cadence = speed < 0.05 ? 1.5 : (1.32 + speed * 0.42) * (1 + this.rough * 0.12) * (speed > 3 ? 0.94 : 1); // steps per second
    const was = this.moving;
    this.moving = speed > (was ? 0.08 : 0.16);
    const dir = speed > 0.05 ? Math.atan2(vx, vz) : this.yaw;
    if (this.moving) {
      if (!was) {
        // The foot further behind leaves first
        const s = Math.sin(dir), c = Math.cos(dir);
        const back = this.feet.map((f) => (f.p.x - a.x) * s + (f.p.z - a.z) * c);
        this.gait = back[0] < back[1] ? 0 : 0.5;
      }
      const before = this.gait;
      this.gait = (this.gait + (cadence / 2) * dt) % 1;
      const swingShare = lerp(0.4, 0.62, run);
      SIDES.forEach((s, i) => {
        const f = this.feet[i], start = i * 0.5;
        const passed = (before <= start && this.gait > start) || (before > this.gait && (start === 0 || start > before || start < this.gait));
        if (passed && !f.air) {
          f.air = true;
          f.t = 0;
          f.dur = (swingShare * 2) / cadence;
          f.from.copy(f.p);
          f.fromYaw = f.yaw;
          f.run = run;
        }
        if (f.air) {
          // Lands ahead of the body by half of what the body will travel over it
          const left = f.dur * (1 - f.t), stance = (2 / cadence) * (1 - swingShare);
          const lead = left + stance * 0.5;
          this.neutral(a.x + vx * lead, a.z + vz * lead, this.yaw, s * (1 - run * 0.45), f.to);
          f.toYaw = this.yaw + s * 0.1 * (1 - run);
        }
      });
    } else {
      // Standing: small corrective steps, one foot at a time
      const busy = this.feet.some((f) => f.air);
      SIDES.forEach((s, i) => {
        const f = this.feet[i];
        // Kneeling on the right knee puts that foot behind and the left one forward
        const ahead = low > 0.4 ? (s > 0 ? -0.34 : 0.3) : a.stance === 'crouch' ? (s > 0 ? -0.12 : 0.14) : i ? -0.03 : 0.05;
        this.neutral(a.x, a.z, this.yaw, s * (low > 0.4 ? 1.15 : 1.08), _a, ahead);
        const off = Math.hypot(f.p.x - _a.x, f.p.z - _a.z), tw = Math.abs(Math.atan2(Math.sin(this.yaw - f.yaw), Math.cos(this.yaw - f.yaw)));
        if (!f.air && !busy && (off > 0.1 || tw > 0.42) && !this.feet[1 - i].air) {
          f.air = true;
          f.t = 0;
          f.dur = clamp(0.24 + off * 0.35, 0.26, 0.46);
          f.from.copy(f.p);
          f.fromYaw = f.yaw;
          f.run = 0;
        }
        if (f.air) { f.to.x = _a.x; f.to.z = _a.z; f.toYaw = this.yaw + s * 0.14; }
      });
    }
    SIDES.forEach((_s, i) => {
      const f = this.feet[i];
      if (!f.air) {
        f.age += dt;
        // Heel comes off as the body passes over the foot
        const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
        const behind = -((f.p.x - a.x) * s + (f.p.z - a.z) * c);
        const kneeling = low > 0.4 && i === 1 ? 1.15 * low : 0;
        const heel = Math.max(kneeling, this.moving ? smoothstep(behind, 0.12, 0.62) * (0.95 + f.run * 0.15) : a.stance === 'crouch' && i === 1 ? 0.5 * this.crouch : 0);
        f.pitch = damp(f.pitch, heel, f.age < 0.12 ? 22 : 16, dt);
        return;
      }
      f.t = Math.min(1, f.t + dt / f.dur);
      const e = f.t * f.t * (3 - 2 * f.t);
      f.to.y = a.ground(f.to.x, f.to.z, a.y);
      const x = lerp(f.from.x, f.to.x, e), z = lerp(f.from.z, f.to.z, e);
      const line = lerp(f.from.y, f.to.y, e);
      // Clears whatever sticks out between both footholds
      const mid = Math.max(a.ground(lerp(f.from.x, f.to.x, 0.5), lerp(f.from.z, f.to.z, 0.5), a.y), Math.max(f.from.y, f.to.y));
      const rise = 0.05 + f.run * 0.11 + this.rough * 0.09 + Math.max(0, mid - (f.from.y + f.to.y) / 2);
      f.p.set(x, line + Math.sin(Math.PI * Math.pow(f.t, 0.85)) * rise, z);
      f.yaw = f.fromYaw + Math.atan2(Math.sin(f.toYaw - f.fromYaw), Math.cos(f.toYaw - f.fromYaw)) * e;
      // Toe trails, then lifts for the heel strike
      f.pitch = this.moving ? lerp(lerp(0.85 + f.run * 0.35, -0.3 + f.run * 0.32, smoothstep(f.t, 0.05, 0.75)), -0.06, smoothstep(f.t, 0.9, 1)) : Math.sin(Math.PI * f.t) * 0.25;
      if (f.t >= 1) {
        f.air = false;
        f.age = 0;
        f.p.copy(f.to);
        this.rough = damp(this.rough, clamp(Math.abs(f.to.y - f.from.y) * 3.4, 0, 1), 1.4, 0.4);
        this.step++;
        this.onStep?.(this.moving ? 0.55 + f.run * 0.45 : 0.25);
      }
    });
  }

  private legs(low: number): void {
    const b = this.bones, g = this.group;
    g.getWorldQuaternion(_q3);
    const pelvisQ = b.pelvis.getWorldQuaternion(_q2);
    SIDES.forEach((s, i) => {
      const k = KEY[i], f = this.feet[i], th = b[`thigh${k}`], sh = b[`shin${k}`], ft = b[`foot${k}`];
      th.getWorldPosition(_hip);
      const fy = f.yaw, sx = Math.sin(fy), cz = Math.cos(fy), p = f.pitch;
      // Rolling over the toe raises the ankle; a negative pitch rolls over the heel
      const back = p > 0 ? TOE - Math.cos(p) * TOE - Math.sin(p) * 0 : 0;
      const up = p > 0 ? Math.sin(p) * TOE : -Math.sin(p) * 0.02;
      const fore = p > 0 ? Math.sin(p) * ANKLE_Y * 0.9 + back : Math.sin(p) * ANKLE_Y * 0.7;
      _ank.set(f.p.x + sx * (fore - 0.024), f.p.y + ANKLE_Y * Math.cos(p * 0.8) + up, f.p.z + cz * (fore - 0.024));
      const d = _a.copy(_ank).sub(_hip);
      const max = (this.L1 + this.L2) * 0.999, len = clamp(d.length(), 0.18, max);
      d.setLength(len);
      _ank.copy(_hip).add(d);
      // Knees follow the toes, a little outward
      const ky = lerp(this.yaw, fy, 0.6) + s * (0.06 + low * 0.1 + this.crouch * 0.22);
      _pole.set(Math.sin(ky), 0.12, Math.cos(ky));
      const cosA = clamp((this.L1 ** 2 + len ** 2 - this.L2 ** 2) / (2 * this.L1 * len), -1, 1);
      const n = _b.copy(d).normalize();
      _c.copy(_pole).addScaledVector(n, -_pole.dot(n)).normalize();
      _knee.copy(_hip).addScaledVector(n, cosA * this.L1).addScaledVector(_c, Math.sqrt(1 - cosA * cosA) * this.L1);
      // Thigh, in the pelvis' space
      _inv.copy(pelvisQ).invert();
      _a.copy(_hip).sub(_knee).applyQuaternion(_inv);
      _d.copy(_pole).applyQuaternion(_inv);
      this.thighAim[i].to(_a, _d, th.quaternion);
      const thW = _q.copy(pelvisQ).multiply(th.quaternion);
      _inv.copy(thW).invert();
      _a.copy(_knee).sub(_ank).applyQuaternion(_inv);
      _d.copy(_pole).applyQuaternion(_inv);
      this.shinAim[i].to(_a, _d, sh.quaternion);
      thW.multiply(sh.quaternion).invert();
      ft.quaternion.copy(thW).multiply(_q3.setFromEuler(_eu.set(p, fy, 0, 'YXZ')));
    });
  }

  private gaze(dt: number, a: ActorInput, speed: number, time: number): void {
    let yaw = 0, pitch = 0.05;
    const p = this.group.position;
    if (a.look) {
      const dx = a.look.x - p.x, dz = a.look.z - p.z, d = Math.hypot(dx, dz);
      yaw = Math.atan2(dx, dz) - this.yaw;
      yaw = Math.atan2(Math.sin(yaw), Math.cos(yaw));
      pitch = -Math.atan2(a.look.y - (this.pelvisY + 0.72), Math.max(0.25, d));
      // Nobody turns their head like an owl: past that they look ahead again
      if (Math.abs(yaw) > 2.1) { yaw = 0; pitch = 0.08; }
    } else {
      const k = Math.floor(time / 2.7 + this.idleSeed);
      yaw = Math.sin(k * 12.99) * 0.5;
      pitch = 0.04 + Math.sin(k * 7.7) * 0.08;
    }
    // On broken ground the eyes keep coming back to the next foothold
    if (speed > 0.6 && this.rough > 0.25 && Math.sin(time * 2.1 + this.idleSeed) > 0.2 - this.rough * 0.7) { yaw *= 0.25; pitch = 0.42; }
    this.headYaw = damp(this.headYaw, clamp(yaw, -1.35, 1.35), 6.5, dt);
    this.headPitch = damp(this.headPitch, clamp(pitch, -0.6, 0.85), 6.5, dt);
  }

  private arms(dt: number, a: ActorInput, speed: number, run: number, go: number, time: number): void {
    const b = this.bones, cyc = this.gait * Math.PI * 2;
    b.chest.updateWorldMatrix(true, false);
    const chestQ = b.chest.getWorldQuaternion(_q2);
    SIDES.forEach((s, i) => {
      const k = KEY[i], arm = b[`arm${k}`], fore = b[`fore${k}`], hand = b[`hand${k}`], fing = b[`fing${k}`];
      const goal = i ? a.left : a.right; // facing +z, the model's +x side is the person's left
      const w = (this.armW[i] = damp(this.armW[i], goal ? 1 : 0, goal ? 9 : 6, dt));
      // Free arms: swing against the leg on the same side, and spread for balance on rubble
      const phase = cyc + (i ? 0 : Math.PI);
      const amp = go * clamp(0.16 + speed * 0.11, 0, 0.62) * (1 - this.busy * 0.8);
      const sw = Math.sin(phase + 0.25) * amp;
      this.swing[i] = damp(this.swing[i], sw, 14, dt);
      const q = this.swing[i];
      const crouchArm = this.crouch * 0.55 + this.duck * 1.5 + this.kneel * 0.35;
      const out = 0.03 + this.rough * go * 0.3 + run * 0.06 + this.crouch * 0.1;
      _eu.set(-q - this.lean * 0.55 - crouchArm + Math.sin(time * 0.8 + i * 2 + this.idleSeed) * 0.012, 0, s * out, 'YXZ');
      const elbow = 0.14 + go * 0.16 + run * 1.12 + Math.max(0, q) * 0.5 + this.rough * go * 0.35 + this.crouch * 0.5 + this.duck * 1.5 + this.kneel * 0.35;
      const armFree = _q.setFromEuler(_eu);
      if (w < 0.002) {
        arm.quaternion.copy(armFree);
        fore.quaternion.setFromEuler(_eu.set(-elbow, 0, -s * run * 0.35, 'YXZ'));
        hand.quaternion.identity();
      } else {
        if (goal) {
          if (w < 0.12) this.goal[i].copy(goal.at); else this.goal[i].lerp(goal.at, 1 - Math.exp(-13 * dt));
        }
        arm.getWorldPosition(_hip);
        const d = _a.copy(this.goal[i]).sub(_hip), max = (this.A1 + this.A2) * 0.995;
        const len = clamp(d.length(), 0.16, max);
        d.setLength(len);
        const wr = _ank.copy(_hip).add(d);
        // Elbow hangs down and out, and swings back when the hand comes near the body
        _pole.set(s * 0.55, -0.75, -0.45).applyQuaternion(_q3.setFromEuler(_eu.set(0, this.yaw, 0)));
        const cosA = clamp((this.A1 ** 2 + len ** 2 - this.A2 ** 2) / (2 * this.A1 * len), -1, 1);
        const n = _b.copy(d).normalize();
        _c.copy(_pole).addScaledVector(n, -_pole.dot(n)).normalize();
        _knee.copy(_hip).addScaledVector(n, cosA * this.A1).addScaledVector(_c, Math.sqrt(1 - cosA * cosA) * this.A1);
        _inv.copy(chestQ).invert();
        _d.copy(_c).applyQuaternion(_inv);
        const aq = this.armAim[i].to(_a.copy(_hip).sub(_knee).applyQuaternion(_inv), _d, new THREE.Quaternion());
        const armW = chestQ.clone().multiply(aq);
        _inv.copy(armW).invert();
        const fq = this.foreAim[i].to(_a.copy(_knee).sub(wr).applyQuaternion(_inv), _d.copy(_c).applyQuaternion(_inv), new THREE.Quaternion());
        const e = w * w * (3 - 2 * w);
        arm.quaternion.copy(armFree).slerp(aq, e);
        fore.quaternion.setFromEuler(_eu.set(-elbow, 0, -s * run * 0.35, 'YXZ')).slerp(fq, e);
        if (goal?.dir) {
          _inv.copy(armW.multiply(fq)).invert();
          this.handAim[i].to(_a.copy(goal.dir).negate().applyQuaternion(_inv), _d.copy(goal.palm ?? _pole).applyQuaternion(_inv), hand.quaternion);
          // A wrist only turns so far
          const ang = 2 * Math.acos(clamp(Math.abs(hand.quaternion.w), 0, 1));
          if (ang > 1.5) hand.quaternion.slerp(_q3.identity(), 1 - 1.5 / ang);
          hand.quaternion.slerp(_q3.identity(), 1 - e);
        } else hand.quaternion.slerp(_q3.identity(), Math.min(1, dt * 10));
      }
      this.shape[i] = damp(this.shape[i], goal ? OPEN[goal.shape ?? 'relax'] : -run * 0.4, 10, dt);
      // Fingers close toward the palm: around the line across the knuckles
      fing.quaternion.setFromAxisAngle(_a.set(0.14 * s, 0.19, 0.97).normalize(), s * this.shape[i]);
    });
  }

  private face(dt: number, talk: number, time: number): void {
    const syll = talk > 0.05 ? Math.max(0, Math.sin(time * 17.3) * 0.5 + Math.sin(time * 11.1 + 1) * 0.35 + Math.sin(time * 5.3) * 0.3) : 0;
    this.jaw = damp(this.jaw, syll * talk, 24, dt);
    this.mouth.scale.set(0.0135 + this.jaw * 0.002, 0.0004 + this.jaw * 0.0085, 0.0045);
    this.mouth.visible = this.jaw > 0.05;
    this.blink -= dt;
    const shut = this.blink < 0.13 ? Math.sin((clamp(this.blink, 0, 0.13) / 0.13) * Math.PI) : 0;
    if (this.blink <= 0) this.blink = 1.8 + Math.random() * 3.6;
    for (const l of this.lids) l.rotation.x = -0.32 + shut * 1.25;
    if (talk > 0.05) this.bones.head.rotation.x += Math.sin(time * 3.1) * 0.03 * talk;
  }

  /** Neutral pose of one wrist beside the body, in world space. */
  public restWrist(i: 0 | 1, out: THREE.Vector3): THREE.Vector3 {
    return this.group.localToWorld(out.set(SIDES[i] * WRIST[0], WRIST[1], WRIST[2]));
  }
}

export { HIP_Y, KNEE_Y };
