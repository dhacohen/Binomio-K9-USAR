import * as THREE from 'three';
import { CrewFigure } from './crew';
import { clothMaterial } from './gear';
import { boneFrame, CREW, orient, Person, reach, restBones, setHand, Who } from './people';
import { blend, box, capsule, Field, limb, meshField, P3, tint } from './sdfMesh';
import { createContactShadowTexture } from './textures';
import { UsarMemberRole } from './types';

/** People who hold their post: the base team at work, and whoever is trapped. */

export interface UsarNpcHandle {
  group: THREE.Group;
  role: UsarMemberRole['role'];
  /** Breathing, weight shifts, looking around and small working gestures. */
  update: (time: number) => void;
  dispose: () => void;
}

type Pose = 'tablet' | 'radio' | 'hip' | 'carry' | 'relaxed';
const POSE_BY_ROLE = {
  ic: 'radio', rescue: 'hip', medical: 'relaxed', engineer: 'tablet', acoustic: 'carry', logistics: 'tablet',
} as Record<UsarMemberRole['role'], Pose>;

interface ArmPose { elbow: P3; wrist: P3; curl: number; dir: P3; palm: P3 }
/** Joint targets for the arm on the +x side of someone standing; the other side mirrors x. */
const ARMS: Record<string, ArmPose> = {
  down: { elbow: [0.255, 1.145, -0.05], wrist: [0.27, 0.9, 0.05], curl: 0.5, dir: [-0.12, -1, 0.2], palm: [-1, 0, 0] },
  hip: { elbow: [0.42, 1.2, -0.16], wrist: [0.225, 1.03, -0.01], curl: 0.65, dir: [-0.75, -0.55, 0.3], palm: [-0.4, 0.1, -0.9] },
  hold: { elbow: [0.27, 1.12, -0.02], wrist: [0.15, 1.13, 0.255], curl: 0.45, dir: [-0.5, 0.15, 0.85], palm: [-0.35, 0.9, -0.1] },
  chest: { elbow: [0.29, 1.14, 0.02], wrist: [0.135, 1.33, 0.215], curl: 0.85, dir: [-0.5, 0.75, 0.2], palm: [-0.55, 0, -0.85] },
  carry: { elbow: [0.27, 1.14, -0.05], wrist: [0.29, 0.885, 0.0], curl: 1, dir: [0, -1, 0.05], palm: [-1, 0, 0] },
};
const POSES: Record<Pose, { left: string; right: string }> = {
  tablet: { left: 'hold', right: 'hold' }, radio: { left: 'down', right: 'chest' }, hip: { left: 'hip', right: 'hip' }, carry: { left: 'down', right: 'carry' }, relaxed: { left: 'down', right: 'hip' },
};

const BACK_LABEL: Record<string, string> = {
  ic: 'OPERACIONES', rescue: 'RESCATE', medical: 'MÉDICO', engineer: 'ESTRUCTURAS', acoustic: 'BÚSQUEDA', logistics: 'LOGÍSTICA',
};
const BACK = new THREE.Vector3(0, 0, -1), FWD = new THREE.Vector3(0, 0, 1);

class PostedFigure extends CrewFigure {
  private readonly beat: number;
  constructor(label: string, vest: number, helmet: number, who: Who, medic: boolean, detail: number, own: Array<{ dispose: () => void }>, private readonly pose: Pose, lean: number) {
    super(label, vest, helmet, who, medic, detail, own, pose === 'hip' || pose === 'carry' ? 'rescate' : 'base');
    this.beat = lean * 7.1;
    const b = this.bones, k = lean % 2 < 1 ? 1 : -1;
    // Weight over one leg: hips to that side, the other knee loose and its foot turned out
    b.pelvis.position.x = 0.024 * k;
    b.pelvis.position.y -= 0.014;
    b.pelvis.rotation.z = -0.045 * k;
    b.spine.rotation.z = 0.055 * k;
    b.chest.rotation.z = 0.012 * k;
    b.chest.rotation.y = 0.05 * k;
    this.group.updateMatrixWorld(true);
    for (const s of [-1, 1] as const) {
      const K = s > 0 ? 'R' : 'L', loose = s !== k, foot = new THREE.Vector3(s * (loose ? 0.15 : 0.11), 0.13, loose ? 0.05 : -0.03), out = s * (loose ? 0.42 : 0.14);
      reach(b[`thigh${K}`], b[`shin${K}`], b[`foot${K}`], foot, new THREE.Vector3(Math.sin(out), 0, Math.cos(out)), FWD);
      orient(b[`foot${K}`], new THREE.Vector3(0, 1, 0), new THREE.Vector3(Math.sin(out), 0, Math.cos(out)));
      const a = ARMS[s > 0 ? POSES[pose].left : POSES[pose].right], m = (p: P3) => new THREE.Vector3(p[0] * s, p[1], p[2]), sh = new THREE.Vector3(s * 0.186, 1.42, -0.012);
      const mid = m(a.wrist).add(sh).multiplyScalar(0.5);
      reach(b[`arm${K}`], b[`fore${K}`], b[`hand${K}`], m(a.wrist), m(a.elbow).sub(mid).normalize(), BACK);
      setHand(b, K, m(a.dir).normalize(), m(a.palm).normalize(), a.curl);
    }
  }

  /** Something modelled in the standing person's coordinates, hung from a bone. */
  public attach(bone: string, o: THREE.Object3D): void {
    const holder = this.bones[bone];
    this.group.updateMatrixWorld(true);
    this.group.add(o);
    this.group.updateMatrixWorld(true);
    holder.attach(o);
  }

  public idle(time: number, dt: number): void {
    const b = this.bones, t = time + this.beat, breath = Math.sin(t * 1.35);
    this.blink(dt);
    b.spine.rotation.x = Math.sin(t * 0.23 + 1) * 0.008 + breath * 0.004;
    b.chest.rotation.x = breath * 0.008;
    // Look around: hold a direction, then turn to the next one
    const look = (k: number) => Math.sin(k * 12.9898 + this.beat) * 0.75;
    const seg = t / 4.2, k = Math.floor(seg), f = Math.min(1, (seg - k) * 5), e = f * f * (3 - 2 * f), L = THREE.MathUtils.lerp;
    const reading = this.pose === 'tablet' && k % 3 !== 0, before = this.pose === 'tablet' && (k - 1) % 3 !== 0;
    b.head.rotation.y = L(before ? 0 : look(k - 1), reading ? 0 : look(k), e);
    b.head.rotation.x = L(before ? 0.46 : 0.05, reading ? 0.46 : 0.05, e);
    this.look[0] = this.pose === 'radio' && Math.sin(t * 0.5) > 0.3 ? Math.max(0, Math.sin(t * 17.3) * 0.5 + Math.sin(t * 11.1) * 0.4) * 0.6 : 0;
  }
}

export function buildUsarTeamNpc(spec: UsarMemberRole, position: [number, number, number], baseYaw: number, phaseOffset: number, detail = 1): UsarNpcHandle {
  const own: Array<{ dispose: () => void }> = [];
  const pose = POSE_BY_ROLE[spec.role] ?? 'relaxed', code = spec.id.charCodeAt(0) * 7 + spec.id.charCodeAt(spec.id.length - 1) * 13;
  const f = new PostedFigure(BACK_LABEL[spec.role] ?? 'RESCATE', spec.vestColor, spec.helmetColor, CREW[(code + Math.round(phaseOffset)) % CREW.length], spec.role === 'medical', detail, own, pose, phaseOffset), group = f.group;

  const shadowTex = createContactShadowTexture(), shadowGeo = new THREE.PlaneGeometry(1.0, 0.85);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.5 }), shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.02;
  group.add(shadow);
  const hard = clothMaterial({ roughness: 0.55, scale: 14, bump: 0.25, dust: 0.2 });
  own.push(shadowTex, shadowGeo, shadowMat, hard);

  // What each specialist is holding or carrying
  const prop = (q: Field, lo: P3, hi: P3, col: number | ((x: number, y: number, z: number, o: THREE.Color) => void), st: number, bone: string) => {
    const g = tint(meshField(q, lo, hi, st), col), m = new THREE.Mesh(g, hard);
    own.push(g);
    m.castShadow = m.receiveShadow = true;
    f.attach(bone, m);
  };
  if (pose === 'tablet') {
    prop(box([0, 1.165, 0.36], [0.125, 0.009, 0.088], 0.006, 0, 0.5), [-0.15, 1.08, 0.25], [0.15, 1.26, 0.47], 0x1c1f22, 0.007, 'chest');
    const geo = new THREE.PlaneGeometry(0.225, 0.15), mat = new THREE.MeshStandardMaterial({ color: 0x0b1a22, emissive: 0x3f86a6, emissiveIntensity: 0.5, roughness: 0.2 }), scr = new THREE.Mesh(geo, mat);
    scr.position.set(0, 1.174, 0.355);
    scr.rotation.x = -Math.PI / 2 + 0.5;
    f.attach('chest', scr);
    own.push(geo, mat);
  } else if (pose === 'radio') {
    prop(blend(0, box([-0.09, 1.415, 0.262], [0.028, 0.06, 0.017], 0.007), capsule([-0.108, 1.47, 0.262], [-0.11, 1.61, 0.262], 0.0065, 0.0045)), [-0.15, 1.33, 0.22], [-0.04, 1.63, 0.3], 0x15171a, 0.006, 'handL');
  } else if (pose === 'carry') {
    prop(blend(0.004, box([-0.295, 0.62, 0.0], [0.09, 0.12, 0.17], 0.02), limb(0.01, [[-0.295, 0.735, -0.07], [-0.295, 0.785, -0.05], [-0.295, 0.785, 0.05], [-0.295, 0.735, 0.07]], [0.011, 0.011, 0.011, 0.011])), [-0.42, 0.46, -0.2], [-0.18, 0.82, 0.2], (_x, y, _z, o) => o.setHex(Math.abs(y - 0.66) < 0.008 ? 0x111111 : y > 0.745 ? 0x17181a : 0xb8860f), 0.01, 'handL');
  }
  const height = 0.965 + (code % 10) * 0.009;
  group.position.set(...position);
  group.rotation.y = baseYaw;
  group.scale.setScalar(height);
  let last = 0;
  return {
    group,
    role: spec.role,
    update: (time) => { f.idle(time, Math.min(0.1, Math.max(0, time - last))); last = time; },
    dispose: () => { for (const d of own) d.dispose(); },
  };
}

const TRAPPED: Who[] = ['ana', 'tomas', 'elias', 'marta', 'raul', 'luis'];

/** A trapped person lying propped against the rubble, one hand holding up a phone. Hips by the origin, head toward -x. */
export function buildSurvivor(seed: number, disposables: Array<{ dispose: () => void }>): THREE.Group {
  const g = new THREE.Group(), V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z), b = restBones();
  g.name = 'atrapado';
  g.add(b.pelvis);
  new Person(g, b, { who: TRAPPED[Math.abs(Math.floor(seed * 7.3 + 3.7)) % TRAPPED.length], dress: 'civil', cloth: 0xffffff, vest: 0xffffff, helmet: 0xffffff, label: '', near: 7, dusty: 0.3 }, disposables).face[2] = 0.7;
  b.pelvis.position.set(0.08, 0.125, 0);
  boneFrame(V(-0.985, 0.17, 0), V(0.17, 0.985, 0), b.pelvis.quaternion);
  g.updateMatrixWorld(true);
  orient(b.spine, V(-0.96, 0.27, 0), V(0.27, 0.96, 0.05));
  orient(b.chest, V(-0.9, 0.42, 0.02), V(0.42, 0.9, 0.12));
  orient(b.head, V(-0.74, 0.62, 0.05), V(0.3, 0.42, 0.86));
  // One knee up with the sole on the floor, the other leg stretched out
  reach(b.thighL, b.shinL, b.footL, V(0.62, 0.135, 0.16), V(0.1, 1, 0.12), FWD);
  orient(b.footL, V(-0.1, 1, 0), V(1, 0.08, 0.15));
  reach(b.thighR, b.shinR, b.footR, V(0.88, 0.09, -0.1), V(0, 1, -0.25), FWD);
  orient(b.footR, V(-1, 0.18, 0), V(0.2, 0.95, -0.3));
  reach(b.armL, b.foreL, b.handL, V(-0.25, 0.4, 0.38), V(0.25, -1, 0.3), BACK);
  setHand(b, 'L', V(-0.05, 1, 0.1).normalize(), V(0.35, 0.05, -0.95).normalize(), 0.55);
  reach(b.armR, b.foreR, b.handR, V(-0.02, 0.3, -0.02), V(0.1, 0.45, -1), BACK);
  setHand(b, 'R', V(0.55, -0.15, 0.8).normalize(), V(0.05, -1, 0).normalize(), 0.3);
  const phoneGeo = new THREE.BoxGeometry(0.074, 0.15, 0.009), phoneMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.3 });
  const glowGeo = new THREE.PlaneGeometry(0.066, 0.138), glowMat = new THREE.MeshStandardMaterial({ color: 0xdfeeff, emissive: 0xcfe4ff, emissiveIntensity: 1.1 });
  const phone = new THREE.Mesh(phoneGeo, phoneMat), glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.z = 0.0052;
  phone.add(glow);
  phone.position.set(-0.245, 0.51, 0.35);
  phone.rotation.set(-0.12, 2.8, 0.08);
  g.add(phone);
  g.updateMatrixWorld(true);
  b.handL.attach(phone);
  disposables.push(phoneGeo, phoneMat, glowGeo, glowMat);
  return g;
}
