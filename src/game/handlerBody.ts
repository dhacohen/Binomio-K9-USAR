import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Actor, ActorInput, ArmGoal, Stance } from './actor';
import { createSprayCanTexture } from './textures';

/** The handler seen from outside: what the body does with each order, tool and moment of the search. */

const { damp, smoothstep, clamp } = THREE.MathUtils;
export type HandlerAct = 'radio' | 'cast' | 'fan' | 'recall' | 'stay' | 'spray' | 'wind' | 'nod';
const LONG: Record<HandlerAct, number> = { radio: 1.3, cast: 1.5, fan: 2, recall: 1.5, stay: 1.3, spray: 2.2, wind: 1.6, nod: 0.8 };

export interface HandlerScene {
  pos: THREE.Vector3;
  vx: number; vz: number;
  /** Where the player looks, as a body heading (0 = +z). */
  aim: number;
  crouching: boolean;
  shock: boolean;
  dog: THREE.Vector3;
  dogNear: number;
  rewarding: boolean;
  watering: boolean;
  phone: boolean;
  talkRadio: boolean;
  talk: number;
  /** Both hands at work on the harness. */
  hands: { right: THREE.Vector3; left: THREE.Vector3; w: number } | null;
  /** Someone to look in the eye; beats looking at the dog. */
  eye: THREE.Vector3 | null;
  ground: ActorInput['ground'];
}

const _p = new THREE.Vector3(), _d = new THREE.Vector3(), _look = new THREE.Vector3();
const goal = (): Required<ArmGoal> => ({ at: new THREE.Vector3(), shape: 'relax', dir: new THREE.Vector3(), palm: new THREE.Vector3() });

export class HandlerBody {
  public readonly actor: Actor;
  private act: HandlerAct | null = null;
  private t = 0;
  private readonly target = new THREE.Vector3();
  private bodyYaw = 0;
  private readonly R = goal();
  private readonly L = goal();
  private readonly can = new THREE.Group();
  private readonly phone = new THREE.Group();
  private readonly toy = new THREE.Group();
  private readonly bowl = new THREE.Group();
  private readonly mist: THREE.Mesh;
  private readonly mistMat: THREE.MeshBasicMaterial;
  private readonly own: Array<{ dispose: () => void }> = [];
  private pet = 0;

  constructor(detail: number) {
    this.actor = new Actor('GUIA K9', 0xe85d04, 0xe8b400, 0xb98260, false, detail, this.own);
    const mat = (o: THREE.MeshStandardMaterialParameters) => { const m = new THREE.MeshStandardMaterial(o); this.own.push(m); return m; };
    const put = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D, x = 0, y = 0, z = 0) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = true;
      this.own.push(g);
      to.add(o);
      return o;
    };
    // Spray can: hangs from the closed hand, nozzle by the thumb
    const tex = createSprayCanTexture(4);
    this.own.push(tex);
    put(new THREE.CylinderGeometry(0.031, 0.031, 0.17, 20), mat({ map: tex, roughness: 0.38, metalness: 0.35 }), this.can);
    put(new THREE.CylinderGeometry(0.018, 0.03, 0.024, 16), mat({ color: 0xc2cbd4, roughness: 0.25, metalness: 0.85 }), this.can, 0, 0.096);
    put(new THREE.CylinderGeometry(0.009, 0.012, 0.018, 12), mat({ color: 0xe85d04, roughness: 0.6 }), this.can, 0, 0.116);
    this.mistMat = new THREE.MeshBasicMaterial({ color: 0xff6b00, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
    const cone = new THREE.ConeGeometry(0.1, 0.5, 14, 1, true);
    cone.rotateX(-Math.PI / 2);
    cone.translate(0, 0, 0.25);
    this.own.push(this.mistMat, cone);
    this.mist = new THREE.Mesh(cone, this.mistMat);
    this.mist.position.set(0, 0.118, 0.01);
    this.can.add(this.mist);
    // Phone in a thick rubber case
    put(new RoundedBoxGeometry(0.082, 0.165, 0.014, 4, 0.007), mat({ color: 0x14161a, roughness: 0.75 }), this.phone);
    const screen = put(new THREE.PlaneGeometry(0.07, 0.148), mat({ color: 0x0d2230, emissive: 0x6fb4d8, emissiveIntensity: 0.85, roughness: 0.15 }), this.phone, 0, 0, 0.0074);
    screen.castShadow = false;
    // Tug toy and folding bowl
    const rope = put(new THREE.CapsuleGeometry(0.018, 0.2, 5, 12), mat({ color: 0x2f6fb0, roughness: 0.95 }), this.toy);
    rope.rotation.z = Math.PI / 2;
    put(new THREE.CylinderGeometry(0.105, 0.085, 0.055, 24, 1, true), mat({ color: 0xd9480f, roughness: 0.8, side: THREE.DoubleSide }), this.bowl);
    const water = put(new THREE.CircleGeometry(0.098, 24), mat({ color: 0x51707d, roughness: 0.05, metalness: 0.1 }), this.bowl, 0, 0.012);
    water.rotation.x = -Math.PI / 2;
    // Closed hand: things sit across the palm, a little below the wrist
    for (const [o, x, y, z] of [[this.can, 0.23, 0.806, 0.075], [this.phone, 0.222, 0.79, 0.075], [this.toy, 0.235, 0.8, 0.075]] as Array<[THREE.Group, number, number, number]>) {
      o.position.set(0.262 - x, y - 0.9, z - 0.05);
      o.visible = false;
      this.actor.hold(0, o);
    }
    this.can.rotation.x = Math.PI / 2;
    this.phone.rotation.set(Math.PI, Math.PI / 2, 0);
    this.bowl.visible = false;
    this.actor.group.add(this.bowl);
  }

  public get root(): THREE.Group { return this.actor.group; }

  public place(p: THREE.Vector3, yaw: number, ground: ActorInput['ground']): void {
    this.bodyYaw = yaw;
    this.act = null;
    this.actor.place(p.x, p.y, p.z, yaw, ground);
  }

  /** target: where a point or a spray goes, in the world. */
  public trigger(act: HandlerAct, target?: THREE.Vector3): void {
    // A talk on the radio never cuts short something done with the arms
    if (act === 'radio' && this.act && this.act !== 'nod') return;
    this.act = act;
    this.t = 0;
    if (target) this.target.copy(target);
  }

  public get busyWith(): HandlerAct | null { return this.act; }

  public update(dt: number, s: HandlerScene, time: number): void {
    const a = this.actor, speed = Math.hypot(s.vx, s.vz);
    if (this.act) { this.t += dt; if (this.t > LONG[this.act]) this.act = null; }
    const act = this.act, k = act ? this.t / LONG[act] : 0;
    const wrap = (q: number) => Math.atan2(Math.sin(q), Math.cos(q));
    // Facing: the way it walks; standing, the head turns first and the feet follow only when it has to
    const toDog = Math.atan2(s.dog.x - s.pos.x, s.dog.z - s.pos.z);
    if (speed > 0.25) this.bodyYaw = Math.atan2(s.vx, s.vz);
    else if (s.eye) this.bodyYaw = Math.atan2(s.eye.x - s.pos.x, s.eye.z - s.pos.z);
    else if (s.hands) this.bodyYaw = s.aim;
    else if (act === 'cast' || act === 'fan' || act === 'spray') this.bodyYaw = Math.atan2(this.target.x - s.pos.x, this.target.z - s.pos.z);
    else if ((s.rewarding || s.watering) && s.dogNear < 2.4) this.bodyYaw = toDog;
    else if (Math.abs(wrap(s.aim - this.bodyYaw)) > 0.85) this.bodyYaw = s.aim;

    const fx = Math.sin(a.facing), fz = Math.cos(a.facing), rx = -fz, rz = fx;
    const side = (o: THREE.Vector3, right: number, up: number, ahead: number) => o.set(s.pos.x + rx * right + fx * ahead, s.pos.y + up, s.pos.z + rz * right + fz * ahead);
    let right: ArmGoal | null = null, left: ArmGoal | null = null, stance: Stance = s.shock ? (s.crouching ? 'duck' : 'crouch') : s.crouching ? 'crouch' : 'stand';
    let look: THREE.Vector3 | null = null, bend = 0;
    const { R, L } = this;
    const near = s.dogNear < 2.4 && speed < 0.3;

    if (s.eye) look = s.eye;
    else if (s.dogNear < 26) look = _look.copy(s.dog).setY(s.dog.y + 0.45);
    if (look && !s.eye && speed > 0.4 && Math.sin(time * 0.9) > 0.35) look = null;
    if (!look) look = _look.set(s.pos.x + Math.sin(s.aim) * 7, s.pos.y + 1.1, s.pos.z + Math.cos(s.aim) * 7);

    if (s.hands && s.hands.w > 0.05) {
      stance = 'kneel';
      right = R; left = L;
      R.at.copy(s.hands.right); L.at.copy(s.hands.left);
      R.shape = L.shape = 'fist';
      _d.set(fx * 0.75, -0.62, fz * 0.75).normalize();
      R.dir.copy(_d); L.dir.copy(_d);
      R.palm.set(-rx * 0.6, -0.8, -rz * 0.6); L.palm.set(rx * 0.6, -0.8, rz * 0.6);
      look = _look.copy(s.hands.right).lerp(s.hands.left, 0.5);
      bend = 0.18;
    } else if (s.rewarding && near) {
      // Down to the dog's level: toy in one hand, the other strokes the shoulder
      stance = 'kneel';
      this.pet += dt;
      const stroke = Math.sin(this.pet * 5) * 0.11;
      right = R; left = L;
      _p.copy(s.dog).setY(s.dog.y + 0.52);
      const dx = _p.x - s.pos.x, dz = _p.z - s.pos.z, d = Math.hypot(dx, dz) || 1, r = Math.min(0.62, d - 0.12);
      L.at.set(s.pos.x + (dx / d) * r - rx * 0.12 + fx * stroke, _p.y + 0.08, s.pos.z + (dz / d) * r - rz * 0.12 + fz * stroke);
      L.shape = 'open'; L.dir.set(fx, -0.25, fz); L.palm.set(0, -1, 0);
      R.at.set(s.pos.x + (dx / d) * (r - 0.1) + rx * 0.24, s.pos.y + 0.68 + Math.sin(this.pet * 7) * 0.05, s.pos.z + (dz / d) * (r - 0.1) + rz * 0.24);
      R.shape = 'fist'; R.dir.set(fx, -0.1, fz); R.palm.set(-rx, 0, -rz);
      look = _look.copy(_p);
    } else if (s.watering && near) {
      stance = 'kneel';
      right = R;
      side(R.at, 0.14, 0.34, 0.5);
      R.shape = 'fist'; R.dir.set(fx * 0.6, -0.8, fz * 0.6); R.palm.set(-rx, 0, -rz);
      look = _look.copy(s.dog).setY(s.dog.y + 0.2);
    } else if (act === 'spray') {
      // Short strokes over the panel, arm out
      right = R;
      _d.copy(this.target).sub(side(_p, 0.2, 1.4, 0)).normalize();
      const w = smoothstep(k, 0.06, 0.2) * (1 - smoothstep(k, 0.86, 0.98));
      const u = Math.sin(k * 21) * 0.14 * w, vv = Math.cos(k * 13) * 0.1 * w;
      R.at.copy(_p).addScaledVector(_d, 0.5);
      R.at.x += rx * u; R.at.z += rz * u; R.at.y += vv - 0.05;
      R.shape = 'fist'; R.dir.copy(_d); R.palm.set(-rx, 0, -rz);
      look = _look.copy(this.target);
    } else if (act === 'cast' || act === 'fan') {
      right = R;
      const up = smoothstep(k, 0, 0.18) * (1 - smoothstep(k, 0.8, 1));
      _d.copy(this.target).sub(side(_p, 0.2, 1.42, 0)).setY(0).normalize();
      if (act === 'fan') _d.applyAxisAngle(_look.set(0, 1, 0), Math.sin(k * Math.PI * 3) * 0.6);
      _d.y = 0.06;
      R.at.copy(_p).addScaledVector(_d, 0.3 + 0.24 * up);
      R.at.y -= (1 - up) * 0.35;
      R.shape = 'open'; R.dir.copy(_d); R.palm.set(-rx, 0.1, -rz);
      look = k < 0.55 ? _look.copy(this.target).setY(this.target.y + 0.6) : _look.copy(s.dog).setY(s.dog.y + 0.45);
    } else if (act === 'recall') {
      // Arm high to be seen, then the hand down to the thigh where the dog should come
      right = R;
      const h = k < 0.55 ? smoothstep(k, 0, 0.2) : 1 - smoothstep(k, 0.55, 0.72);
      side(R.at, 0.26 + h * 0.08, 0.86 + h * 1.02, 0.12 + (k > 0.72 ? Math.abs(Math.sin(k * 40)) * 0.05 : 0));
      R.shape = 'open'; R.dir.set(0, h > 0.5 ? 1 : -1, 0.2); R.palm.set(h > 0.5 ? fx : -rx, 0, h > 0.5 ? fz : -rz);
    } else if (act === 'stay') {
      right = R;
      const h = smoothstep(k, 0, 0.2) * (1 - smoothstep(k, 0.8, 1));
      side(R.at, 0.16, 1.0 + 0.36 * h, 0.2 + 0.34 * h);
      R.shape = 'open'; R.dir.set(fx * 0.12, 1, fz * 0.12); R.palm.set(fx, 0, fz);
    } else if (act === 'wind') {
      right = R;
      const h = smoothstep(k, 0, 0.2) * (1 - smoothstep(k, 0.8, 1));
      side(R.at, 0.14, 1.0 + 0.55 * h, 0.2 + 0.28 * h);
      R.shape = 'fist'; R.dir.set(0, 1, 0); R.palm.set(-rx, 0, -rz);
      look = _look.copy(R.at).setY(R.at.y + 0.2);
    } else if (s.phone) {
      right = R;
      side(R.at, 0.07, 1.14, 0.3);
      R.shape = 'relax'; R.dir.set(fx * 0.62 - rx * 0.12, 0.76, fz * 0.62 - rz * 0.12); R.palm.set(-fx * 0.78, 0.6, -fz * 0.78);
      look = _look.copy(R.at).addScaledVector(R.dir, 0.1);
      if (speed < 0.3) { left = L; side(L.at, -0.06, 1.2, 0.36); L.shape = 'point'; L.dir.set(fx * 0.3 + rx * 0.7, 0.35, fz * 0.3 + rz * 0.7); L.palm.set(fx * 0.4, -0.9, fz * 0.4); L.at.y += Math.max(0, Math.sin(time * 2.6)) * 0.03; }
    }
    if ((act === 'radio' || s.talkRadio) && !left && !s.hands) {
      // Microphone clipped on the left of the chest
      left = L;
      side(L.at, -0.05, 1.31 + (stance === 'stand' ? 0 : -0.3), 0.2 + (stance === 'stand' ? 0 : 0.1));
      L.shape = 'fist'; L.dir.set(rx * 0.25, 0.92, rz * 0.25); L.palm.set(-fx, 0, -fz);
    }
    const talk = Math.max(s.talk, act === 'radio' || act === 'recall' || act === 'cast' || act === 'fan' ? smoothstep(k, 0.05, 0.2) * (1 - smoothstep(k, 0.55, 0.75)) : 0);
    a.act(dt, {
      x: s.pos.x, y: s.pos.y, z: s.pos.z, yaw: this.bodyYaw, vx: s.vx, vz: s.vz, ground: s.ground, look, stance, right, left, talk, bend, busy: s.phone,
    }, time);
    if (act === 'nod') a.nod(Math.sin(k * Math.PI * 3) * 0.16 * (1 - k));

    this.can.visible = act === 'spray' || act === 'wind';
    this.phone.visible = s.phone && !this.can.visible;
    this.toy.visible = s.rewarding && near;
    this.bowl.visible = s.watering && near;
    if (this.bowl.visible) this.bowl.position.set(-0.02, s.ground(s.pos.x + fx * 0.72, s.pos.z + fz * 0.72, s.pos.y) + 0.035 - this.root.position.y, 0.72);
    this.mistMat.opacity = damp(this.mistMat.opacity, act === 'spray' && k > 0.2 && k < 0.86 ? 0.26 + Math.random() * 0.12 : 0, 18, dt);
    this.mist.visible = this.mistMat.opacity > 0.01;
    void clamp;
  }

  /** Where the taken-off harness hangs while the dog works: left hip, on the belt. */
  public beltHook(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    this.actor.beltPoint(pos.set(0.2, 0.9, -0.03), quat);
  }

  public dispose(): void {
    for (const o of this.own) o.dispose();
  }
}
