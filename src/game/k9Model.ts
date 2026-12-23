import * as THREE from 'three';
import {
  BONE_NAMES,
  BoneName,
  boneParent,
  createFurMaterial,
  FurUniforms,
  getStrandTexture,
  sculptDog,
  SculptedDog, buildLocks, createLockMaterial } from './k9Sculpt';
import { K9Posture } from './k9Brain';
import { createContactShadowTexture, createSarVestTexture, createTacticalFabricTextureSet } from './textures';
import { BreedSpec, K9BehaviorState } from './types';

type FootId = 'fl' | 'fr' | 'bl' | 'br';
const FEET: FootId[] = ['bl', 'fl', 'br', 'fr'];

interface Foot {
  id: FootId;
  front: boolean;
  side: number;
  plant: THREE.Vector3; // world position while on the ground
  lift: THREE.Vector3; // world position when it left the ground
  now: THREE.Vector3; // current world position
  swing: number; // 0 = planted, >0 = progress through the swing
  offset: number; // touchdown time within the stride
  curl: number;
  stepT: number; // idle re-placement step
  stepFrom: THREE.Vector3;
  rough: number;
  wide: number;
}

export interface K9Environment {
  groundHeightAt?: (x: number, z: number) => number;
  /** Underside of what is overhead, and whether a point is inside something rigid. */
  roofAt?: (x: number, z: number) => number;
  solidAt?: (x: number, y: number, z: number) => boolean;
  wetness?: number;
  windX?: number;
  windZ?: number;
}

export interface K9QualityOptions {
  detail: number;
  shells: number;
  /** Locks of guard hair over the coat. */
  locks: number;
}

const _v4c = new THREE.Vector3();
const _v3b = new THREE.Vector3();
const _qh = new THREE.Quaternion();
const _eh = new THREE.Euler();
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _v4 = new THREE.Vector3();
const _v5 = new THREE.Vector3();
const _q1 = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _q3 = new THREE.Quaternion();
const _q4 = new THREE.Quaternion();
const _qs = new THREE.Quaternion();
const _qc = new THREE.Quaternion();
const _qe = new THREE.Quaternion();
const X = new THREE.Vector3(1, 0, 0);
const Y = new THREE.Vector3(0, 1, 0);
const Z = new THREE.Vector3(0, 0, 1);
const damp = THREE.MathUtils.damp;
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const fract = (x: number) => x - Math.floor(x);

/** Stride timing by gait. Phase lags follow measured dog footfall sequences (Maes et al. 2008). */
const GAIT_PHASES: Record<'walk' | 'trot' | 'gallop', Record<FootId, number>> = {
  walk: { bl: 0, fl: 0.16, br: 0.5, fr: 0.66 },
  trot: { bl: 0, fl: 0.5, br: 0.5, fr: 0 },
  gallop: { bl: 0, br: 0.15, fr: 0.5, fl: 0.68 },
};

export class K9UnitModel {
  public readonly root: THREE.Group;
  public readonly cameraMount: THREE.Object3D;
  /** The harness once it is off the dog: open buckles, straps hanging from the back panel. Origin at the handle. */
  public readonly looseHarness = new THREE.Group();
  public readonly breed: BreedSpec;

  private readonly rig: THREE.Group;
  private readonly bones = {} as Record<BoneName, THREE.Bone>;
  private readonly bind: Record<BoneName, THREE.Vector3>;
  private readonly off = {} as Record<BoneName, THREE.Vector3>;
  private readonly dog: SculptedDog;
  private readonly furUniforms: FurUniforms;
  private readonly shellGeo: THREE.InstancedBufferGeometry;
  private readonly maxShells: number;
  private readonly beaconMat: THREE.MeshStandardMaterial;
  private readonly worn: THREE.Object3D[] = [];
  private readonly grip = new THREE.Object3D();
  private harnessOn = true;
  private readonly tongue: THREE.Group;
  private readonly tongueSegs: THREE.Object3D[] = [];
  private readonly lids: THREE.Object3D[] = [];
  private readonly contactShadow: THREE.Mesh;
  private readonly bowl: THREE.Group;
  private readonly toy: THREE.Mesh;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private feet: Record<FootId, Foot>;
  private env: K9Environment = {};
  private currentState: K9BehaviorState = 'heel';
  private phase = 0;
  private lastPos = new THREE.Vector3(1e9, 0, 0);
  private lastYaw = 0;
  private vel = new THREE.Vector3();
  private speed = 0;
  private yawRate = 0;
  private accel = 0;
  private gaitOff: Record<FootId, number> = { bl: 0, fl: 0.16, br: 0.5, fr: 0.66 };
  private idleTime = 0;
  private barkEnv = 0;
  private barkPose = 0;
  private pant = 0;
  private blinkT = 2;
  private sniff = 0;
  private wSit = 0;
  private wDown = 0;
  private wDrink = 0;
  private wPlay = 0;
  private digW = 0;
  private pelvisY = 0;
  private pelvisPitch = 0;
  private pelvisRoll = 0;
  private neckE = 0;
  private headP = 0;
  private headY = 0;
  private tailLift = 0;
  private jawOpen = 0;
  private earBack = 0;
  private spineBend = 0;
  private lookTarget: THREE.Vector3 | null = null;
  private noseHigh = 0;

  constructor(breed: BreedSpec, teamCode: string, anisotropy: number, quality: K9QualityOptions = { detail: 1, shells: 14, locks: 9000 }) {
    this.breed = breed;
    this.root = new THREE.Group();
    this.rig = new THREE.Group();
    this.root.add(this.rig);

    const dog = sculptDog(breed, quality.detail);
    this.dog = dog;
    this.bind = dog.spec.bind;
    const b = breed.bulkScale, h = breed.heightScale, l = breed.lengthScale;
    const hs = dog.spec.headScale;

    // Skeleton (every bone is axis-aligned in the bind pose, so world rotation == deformation)
    for (const n of BONE_NAMES) {
      const bone = new THREE.Bone();
      bone.name = n;
      this.bones[n] = bone;
      const p = boneParent(n);
      this.off[n] = this.bind[n].clone();
      if (p) {
        this.off[n].sub(this.bind[p]);
        this.bones[p].add(bone);
      } else this.rig.add(bone);
      bone.position.copy(this.off[n]);
    }
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(BONE_NAMES.map((n) => this.bones[n]));
    this.disposables.push(skeleton);

    // --- Skin + layered fur ---
    this.furUniforms = {
      uShells: { value: quality.shells },
      uStrand: { value: getStrandTexture() },
      uSway: { value: new THREE.Vector3() },
      uWet: { value: 0 },
      uHarness: { value: 1 },
    };
    const skinMat = createFurMaterial(quality.shells, false, this.furUniforms);
    const skin = new THREE.SkinnedMesh(dog.geometry, skinMat);
    skin.castShadow = true;
    skin.receiveShadow = true;
    skin.frustumCulled = false;
    this.rig.add(skin);
    skin.bind(skeleton);

    const shellGeo = new THREE.InstancedBufferGeometry();
    shellGeo.index = dog.geometry.index;
    for (const name of Object.keys(dog.geometry.attributes)) shellGeo.setAttribute(name, dog.geometry.attributes[name]);
    shellGeo.instanceCount = quality.shells;
    this.shellGeo = shellGeo;
    this.maxShells = quality.shells;
    const furMat = createFurMaterial(quality.shells, true, this.furUniforms);
    const fur = new THREE.SkinnedMesh(shellGeo, furMat);
    fur.receiveShadow = true;
    fur.castShadow = false;
    fur.frustumCulled = false;
    this.rig.add(fur);
    fur.bind(skeleton);
    this.disposables.push(skinMat, furMat);
    const lockGeo = buildLocks(dog, quality.locks), lockMat = createLockMaterial(this.furUniforms), locks = new THREE.SkinnedMesh(lockGeo, lockMat);
    locks.receiveShadow = true;
    locks.frustumCulled = false;
    this.rig.add(locks);
    locks.bind(skeleton);
    this.disposables.push(lockGeo, lockMat);

    // --- Small anatomical parts ---
    const headO = this.bind.head;
    const local = (bone: BoneName, v: THREE.Vector3) => v.clone().sub(this.bind[bone]);

    const noseMat = new THREE.MeshPhysicalMaterial({ color: 0x0b0a0a, roughness: 0.55, clearcoat: 0.8, clearcoatRoughness: 0.3 });
    if (breed.id === 'brittany' || breed.id === 'bloodhound') noseMat.color.setHex(0x2a1712);
    const noseGeo = this.buildNose(hs * dog.morph.muzzleDepth ** 0.5);
    const nose = new THREE.Mesh(noseGeo, noseMat);
    nose.position.copy(local('head', dog.spec.nose));
    nose.castShadow = true;
    this.bones.head.add(nose);
    this.disposables.push(noseMat, noseGeo);

    // Eyes with real iris texture, wet cornea and moving eyelids
    const eyeR = 0.0122 * hs;
    const irisTex = this.buildIrisTexture(
      breed.id === 'border_collie' ? '#3a2312' : breed.id === 'bloodhound' ? '#5a3c1a' : breed.id === 'brittany' ? '#6a451c' : '#523314'
    );
    const eyeGeo = new THREE.SphereGeometry(eyeR, 20, 16);
    const ep = eyeGeo.attributes.position, eu = eyeGeo.attributes.uv;
    for (let i = 0; i < ep.count; i++) {
      const z = ep.getZ(i);
      if (z < 0) eu.setXY(i, 0.01, 0.01);
      else eu.setXY(i, 0.5 + (ep.getX(i) / eyeR) * 0.5, 0.5 + (ep.getY(i) / eyeR) * 0.5);
    }
    const eyeMat = new THREE.MeshPhysicalMaterial({ map: irisTex, roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 1.6 });
    const lidGeo = new THREE.SphereGeometry(eyeR * 1.055, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
    const lidMat = new THREE.MeshStandardMaterial({ color: breed.coatPattern === 'solid' || breed.coatPattern === 'golden' || breed.coatPattern === 'hound' ? 0x2c1d14 : 0x16110e, roughness: 0.75, side: THREE.DoubleSide });
    for (const s of [-1, 1]) {
      const g = new THREE.Group();
      const e = dog.spec.eye;
      g.position.set(s * Math.abs(e.x) - this.bind.head.x, e.y - headO.y, e.z - headO.z);
      g.rotation.set(-0.06, s * 0.42, 0);
      const ball = new THREE.Mesh(eyeGeo, eyeMat);
      const up = new THREE.Group();
      const lidU = new THREE.Mesh(lidGeo, lidMat);
      up.add(lidU);
      const lidL = new THREE.Mesh(lidGeo, lidMat);
      lidL.rotation.x = Math.PI + 0.34;
      up.rotation.x = -0.42;
      g.add(ball, up, lidL);
      this.lids.push(up);
      this.bones.head.add(g);
    }
    this.disposables.push(irisTex, eyeGeo, eyeMat, lidGeo, lidMat);

    // Whiskers and brow vibrissae
    const wh: number[] = [];
    let ws = 77;
    const wr = () => { ws = (ws * 16807) % 2147483647; return ws / 2147483647; };
    const hair = (x: number, y: number, z: number, dx: number, dy: number, dz: number, L: number) => {
      const a = new THREE.Vector3(x, y, z), d = new THREE.Vector3(dx, dy, dz).normalize(), side = new THREE.Vector3(0.2, 1, 0.1).cross(d).normalize().multiplyScalar(0.00028), up = new THREE.Vector3().crossVectors(d, side).normalize().multiplyScalar(0.00028);
      for (let i = 0; i < 3; i++) {
        const p0 = a.clone().addScaledVector(d, (L * i) / 3), p1 = a.clone().addScaledVector(d, (L * (i + 1)) / 3);
        p0.y -= L * 0.22 * (i / 3) ** 2; p1.y -= L * 0.22 * ((i + 1) / 3) ** 2;
        const k0 = 1 - i / 3, k1 = 1 - (i + 1) / 3;
        for (const w of [side, up]) for (const [q, m] of [[p0, k0], [p0, -k0], [p1, k1], [p1, k1], [p0, -k0], [p1, -k1]] as Array<[THREE.Vector3, number]>) wh.push(q.x + w.x * m, q.y + w.y * m, q.z + w.z * m);
      }
    };
    const nz0 = dog.spec.nose;
    for (const s of [-1, 1]) {
      for (let i = 0; i < 13; i++) {
        const row = i % 3, col = Math.floor(i / 3), dir = new THREE.Vector3(s, -0.12 - row * 0.12, -0.35 - col * 0.12).normalize();
        const o = new THREE.Vector3(0, nz0.y - (0.011 + row * 0.0065) * hs, nz0.z - (0.02 + col * 0.011 + wr() * 0.004) * hs);
        let t = 0;
        while (t < 0.05 && dog.sdf(o.x + s * t, o.y, o.z) < 0) t += 0.0008;
        hair(o.x + s * (t - 0.001), o.y - headO.y, o.z - headO.z, dir.x, dir.y + (wr() - 0.5) * 0.3, dir.z + (wr() - 0.5) * 0.3, (0.026 + wr() * 0.024) * hs);
      }
      for (let i = 0; i < 3; i++) hair(s * (Math.abs(dog.spec.eye.x) - 0.002 * i), dog.spec.eye.y - headO.y + 0.0135 * hs, dog.spec.eye.z - headO.z - 0.002, s * 0.5, 0.75, 0.35 - i * 0.2, 0.02 * hs);
    }
    const whGeo = new THREE.BufferGeometry();
    whGeo.setAttribute('position', new THREE.Float32BufferAttribute(wh, 3));
    whGeo.computeVertexNormals();
    const pale = breed.coatPattern === 'tuxedo' || breed.coatPattern === 'brittany' || breed.coatPattern === 'solid' || breed.coatPattern === 'golden';
    const whMat = new THREE.MeshStandardMaterial({ color: pale ? 0xcfc4b0 : 0x17120f, roughness: 0.5, side: THREE.DoubleSide });
    this.bones.head.add(new THREE.Mesh(whGeo, whMat));
    this.disposables.push(whGeo, whMat);

    // Mouth: teeth, gums and a segmented tongue
    const mz = dog.spec.muzzle;
    const jawO = this.bind.jaw;
    const toothMat = new THREE.MeshStandardMaterial({ color: 0xe8dfc8, roughness: 0.35 });
    const gumMat = new THREE.MeshStandardMaterial({ color: 0x3a1a1c, roughness: 0.5 });
    const canineGeo = new THREE.ConeGeometry(0.0033 * hs, 0.0145 * hs, 7);
    const incGeo = new THREE.ConeGeometry(0.0018 * hs, 0.0055 * hs, 5);
    const molGeo = new THREE.ConeGeometry(0.0032 * hs, 0.0075 * hs, 5);
    const gumGeo = new THREE.CapsuleGeometry(0.0105 * hs, mz * 0.62, 4, 10);
    gumGeo.rotateX(Math.PI / 2);
    const zTip = dog.spec.nose.z;
    const lowGum = new THREE.Mesh(gumGeo, gumMat);
    lowGum.scale.set(0.95, 0.4, 1);
    lowGum.position.set(0, headO.y - 0.0125 * hs - jawO.y, zTip - 0.02 * hs - mz * 0.4 - jawO.z);
    this.bones.jaw.add(lowGum);
    for (const s of [-1, 1]) {
      const uc = new THREE.Mesh(canineGeo, toothMat);
      uc.rotation.x = Math.PI;
      uc.position.set(s * 0.0108 * hs, headO.y - 0.0205 * hs - headO.y, zTip - 0.017 * hs - headO.z);
      this.bones.head.add(uc);
      const lc = new THREE.Mesh(canineGeo, toothMat);
      lc.position.set(s * 0.0085 * hs, headO.y - 0.0085 * hs - jawO.y, zTip - 0.0245 * hs - jawO.z);
      this.bones.jaw.add(lc);
      for (let i = 0; i < 4; i++) {
        const m = new THREE.Mesh(molGeo, toothMat);
        m.position.set(s * (0.0098 + i * 0.0012) * hs, headO.y - 0.0098 * hs - jawO.y, zTip - (0.036 + i * 0.0105) * hs - jawO.z);
        this.bones.jaw.add(m);
      }
      for (let i = 0; i < 3; i++) {
        const m = new THREE.Mesh(incGeo, toothMat);
        m.position.set(s * (0.0014 + i * 0.0024) * hs, headO.y - 0.011 * hs - jawO.y, zTip - 0.0195 * hs - jawO.z);
        this.bones.jaw.add(m);
      }
    }
    this.disposables.push(toothMat, gumMat, canineGeo, incGeo, molGeo, gumGeo);

    const tongueMat = new THREE.MeshPhysicalMaterial({ color: 0xb9505c, roughness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.3 });
    this.tongue = new THREE.Group();
    this.tongue.position.set(0, headO.y - 0.0085 * hs - jawO.y, zTip - mz * 0.92 - jawO.z);
    const segL = mz * 0.27;
    let par: THREE.Object3D = this.tongue;
    for (let i = 0; i < 5; i++) {
      const sg = new THREE.Group();
      sg.position.z = i === 0 ? 0 : segL;
      const w = (i === 4 ? 0.0148 : i === 3 ? 0.015 : 0.0118) * hs;
      const g = new THREE.SphereGeometry(1, 12, 8);
      g.scale(w, 0.0031 * hs, segL * 0.78);
      g.translate(0, 0, segL * 0.5);
      const m = new THREE.Mesh(g, tongueMat);
      sg.add(m);
      par.add(sg);
      par = sg;
      this.tongueSegs.push(sg);
      this.disposables.push(g);
    }
    this.bones.jaw.add(this.tongue);
    this.disposables.push(tongueMat);

    // Claws
    const clawGeo = new THREE.ConeGeometry(0.0034, 0.0135, 6);
    clawGeo.rotateX(Math.PI / 2 + 0.45);
    const clawMat = new THREE.MeshStandardMaterial({ color: 0x191512, roughness: 0.45 });
    for (const n of ['pawL', 'pawR', 'hpawL', 'hpawR'] as BoneName[]) {
      const q = dog.morph.bone * (0.6 + 0.4 * b) * (n[0] === 'h' ? 0.93 : 1);
      for (const [tx, tz] of [[-0.0215, 0.0445], [-0.0079, 0.0575], [0.0079, 0.0575], [0.0215, 0.0445]]) {
        const c = new THREE.Mesh(clawGeo, clawMat);
        c.position.set(tx * q, 0.0125 - this.bind[n].y, tz * q);
        this.bones[n].add(c);
      }
    }
    this.disposables.push(clawGeo, clawMat);

    // --- Harness, fitted to this dog's own body surface ---
    const vestTex = createSarVestTexture(teamCode, breed.vestAccent, anisotropy);
    const strapSet = createTacticalFabricTextureSet(0x1b1e22, anisotropy, 0.14);
    const vestMat = new THREE.MeshStandardMaterial({ map: vestTex, bumpMap: strapSet.bumpMap, bumpScale: 0.6, roughness: 0.82, side: THREE.DoubleSide });
    const plainVest = new THREE.MeshStandardMaterial({ color: breed.vestAccent, bumpMap: strapSet.bumpMap, bumpScale: 0.6, roughness: 0.82, side: THREE.DoubleSide });
    const strapMat = new THREE.MeshStandardMaterial({ map: strapSet.map, bumpMap: strapSet.bumpMap, bumpScale: 0.6, roughness: 0.86, side: THREE.DoubleSide });
    const gunmetal = new THREE.MeshStandardMaterial({ color: 0x26292e, roughness: 0.42, metalness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.28, metalness: 0.9 });
    const reflective = new THREE.MeshStandardMaterial({ color: 0xc9ced3, roughness: 0.35, metalness: 0.35, side: THREE.DoubleSide });
    this.disposables.push(vestTex, strapSet.map, strapSet.bumpMap, strapSet.roughnessMap, vestMat, plainVest, strapMat, gunmetal, steel, reflective);

    const addBand = (geo: THREE.BufferGeometry, mat: THREE.Material) => {
      const m = new THREE.SkinnedMesh(geo, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.frustumCulled = false;
      this.rig.add(m);
      m.bind(skeleton);
      this.worn.push(m);
      this.disposables.push(geo);
      return geo;
    };
    const axisY = 0.5 * h;
    const ring = (z0: number, z1: number, a0: number, a1: number, nA: number, nW: number, offs: number) =>
      this.fitBand(
        (w) => new THREE.Vector3(0, axisY, lerp(z0, z1, w) * l),
        () => new THREE.Vector3(1, 0, 0), () => Y, a0, a1, nA, nW, offs
      );
    const panelGeo = addBand(ring(-0.075, 0.13, -1.12, 1.12, 34, 12, 0.0085), vestMat);
    addBand(ring(-0.06, -0.03, -Math.PI, Math.PI, 56, 2, 0.0115), strapMat);
    addBand(ring(0.02, 0.05, -Math.PI, Math.PI, 56, 2, 0.0115), strapMat);
    addBand(ring(-0.0495, -0.0405, 0.5, 1.6, 14, 1, 0.0128), reflective);
    addBand(ring(-0.0495, -0.0405, -1.6, -0.5, 14, 1, 0.0128), reflective);
    // Y-front: from the withers down around the point of the sternum
    const top = new THREE.Vector3(0, 0.6 * h, 0.105 * l), bot = new THREE.Vector3(0, 0.405 * h, 0.262 * l);
    const vv = top.clone().sub(bot).normalize();
    const nn = new THREE.Vector3().crossVectors(new THREE.Vector3(1, 0, 0), vv).normalize();
    const mid = top.clone().lerp(bot, 0.5);
    const yf = (w0: number, w1: number, a0: number, a1: number, nA: number, nW: number, offs: number) =>
      this.fitBand((w) => mid.clone().addScaledVector(nn, lerp(w0, w1, w)), () => new THREE.Vector3(1, 0, 0), () => vv, a0, a1, nA, nW, offs, dog.sdf);
    addBand(yf(-0.026, 0.026, 0.9, Math.PI * 2 - 0.9, 52, 5, 0.0105), plainVest);
    addBand(yf(-0.011, 0.011, 0.35, Math.PI * 2 - 0.35, 56, 2, 0.0135), strapMat);

    const surfTop = (z: number) => {
      let y = axisY;
      while (y < 0.8 * h && dog.sdf(0, y, z) < 0.0) y += 0.002;
      return y;
    };
    const chestB = this.bones.chest;
    const at = (o: THREE.Object3D, x: number, y: number, z: number) => {
      o.position.set(x - this.bind.chest.x, y - this.bind.chest.y, z - this.bind.chest.z);
      chestB.add(o);
    };
    const wear = (o: THREE.Object3D, x: number, y: number, z: number) => { at(o, x, y, z); this.worn.push(o); };
    const handleCurve = new THREE.CatmullRomCurve3([
      new THREE.Vector3(0, 0, -0.045), new THREE.Vector3(0, 0.026, -0.03), new THREE.Vector3(0, 0.032, 0), new THREE.Vector3(0, 0.026, 0.03), new THREE.Vector3(0, 0, 0.045),
    ]);
    const handleGeo = new THREE.TubeGeometry(handleCurve, 16, 0.0062, 8);
    const handle = new THREE.Mesh(handleGeo, strapMat);
    handle.scale.x = 1.9;
    handle.castShadow = true;
    wear(handle, 0, surfTop(-0.02 * l) + 0.008, -0.012 * l);
    const dGeo = new THREE.TorusGeometry(0.013, 0.0022, 7, 16);
    const dr = new THREE.Mesh(dGeo, steel);
    dr.rotation.x = -1.2;
    wear(dr, 0, surfTop(-0.065 * l) + 0.013, -0.068 * l);
    const buckleGeo = new THREE.BoxGeometry(0.0085, 0.033, 0.026);
    for (const s of [-1, 1]) {
      for (const bz of [-0.045, 0.035]) {
        let x = 0.02;
        while (x < 0.2 && dog.sdfTrunk(x, 0.425 * h, bz * l) < 0) x += 0.002;
        const bk = new THREE.Mesh(buckleGeo, gunmetal);
        bk.rotation.z = s * -0.1;
        wear(bk, s * (x + 0.0125), 0.425 * h, bz * l);
      }
    }
    this.beaconMat = new THREE.MeshStandardMaterial({ color: 0xff6a1a, emissive: 0xff5500, emissiveIntensity: 0.9, roughness: 0.25 });
    const beaconGeo = new THREE.CapsuleGeometry(0.0058, 0.012, 4, 10);
    beaconGeo.rotateX(Math.PI / 2);
    const beacon = new THREE.Mesh(beaconGeo, this.beaconMat);
    wear(beacon, 0, surfTop(0.05 * l) + 0.016, 0.046 * l);
    this.disposables.push(handleGeo, dGeo, buckleGeo, this.beaconMat, beaconGeo);

    const gripAt = new THREE.Vector3(0, surfTop(-0.02 * l) + 0.034, -0.012 * l);
    at(this.grip, gripAt.x, gripAt.y, gripAt.z);
    this.buildLooseHarness(panelGeo, gripAt, l, h, { vestMat, plainVest, strapMat, gunmetal }, [handle, dr, beacon]);

    // Eye level of the dog, between the eyes
    this.cameraMount = new THREE.Object3D();
    this.cameraMount.position.set(0, dog.spec.eye.y - headO.y + 0.012, dog.spec.eye.z - headO.z);
    this.bones.head.add(this.cameraMount);

    // Soft contact shadow
    const shadowTex = createContactShadowTexture();
    const shadowGeo = new THREE.PlaneGeometry(0.44 * b, 0.95 * l);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.6 });
    this.contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    this.contactShadow.position.y = 0.024;
    this.root.add(this.contactShadow);
    this.disposables.push(shadowTex, shadowGeo, shadowMat);

    // Collapsible water bowl and reward tug (shown only when used)
    this.bowl = new THREE.Group();
    const bowlGeo = new THREE.CylinderGeometry(0.105, 0.075, 0.062, 26, 1, true);
    const bowlMat = new THREE.MeshStandardMaterial({ color: breed.vestAccent, roughness: 0.6, side: THREE.DoubleSide });
    const waterGeo = new THREE.CircleGeometry(0.096, 26);
    waterGeo.rotateX(-Math.PI / 2);
    const waterMat = new THREE.MeshPhysicalMaterial({ color: 0x4b6470, roughness: 0.05, transparent: true, opacity: 0.8 });
    const bw = new THREE.Mesh(bowlGeo, bowlMat);
    bw.position.y = 0.031;
    bw.castShadow = true;
    const wt = new THREE.Mesh(waterGeo, waterMat);
    wt.position.y = 0.045;
    this.bowl.add(bw, wt);
    this.bowl.visible = false;
    this.root.add(this.bowl);
    const toyGeo = new THREE.CapsuleGeometry(0.0165, 0.15, 6, 12);
    toyGeo.rotateZ(Math.PI / 2);
    const toyMat = new THREE.MeshStandardMaterial({ map: strapSet.map, color: 0xffb27a, roughness: 0.9 });
    this.toy = new THREE.Mesh(toyGeo, toyMat);
    this.toy.position.set(0, headO.y - 0.011 * hs - jawO.y, zTip - 0.036 * hs - jawO.z);
    this.toy.visible = false;
    this.toy.castShadow = true;
    this.bones.jaw.add(this.toy);
    this.disposables.push(bowlGeo, bowlMat, waterGeo, waterMat, toyGeo, toyMat);

    const mk = (id: FootId): Foot => ({
      id, front: id[0] === 'f', side: id[1] === 'l' ? -1 : 1,
      plant: new THREE.Vector3(), lift: new THREE.Vector3(), now: new THREE.Vector3(), swing: 0, offset: 0, curl: 0, stepT: 0, stepFrom: new THREE.Vector3(), rough: 1, wide: 0,
    });
    this.feet = { fl: mk('fl'), fr: mk('fr'), bl: mk('bl'), br: mk('br') };
    this.pelvisY = this.bind.pelvis.y;
  }

  /** Wraps a band of webbing or fabric around the sculpted body by ray-marching to its surface. */
  private fitBand(
    centre: (w: number) => THREE.Vector3,
    side: () => THREE.Vector3,
    up: () => THREE.Vector3,
    a0: number, a1: number, nA: number, nW: number, offs: number, sdf = this.dog.sdfTrunk
  ): THREE.BufferGeometry {
    const pos: number[] = [], uv: number[] = [], si: number[] = [], sw: number[] = [], idx: number[] = [];
    const rows = nW + 3; // extra tucked rows close the edges against the coat
    const s = side(), u = up();
    for (let i = 0; i < rows; i++) {
      const w = clamp((i - 1) / nW, 0, 1);
      const off = i === 0 || i === rows - 1 ? 0.001 : offs;
      const c = centre(w);
      for (let j = 0; j <= nA; j++) {
        const a = lerp(a0, a1, j / nA);
        const d = s.clone().multiplyScalar(Math.sin(a)).addScaledVector(u, Math.cos(a));
        let t = 0.02;
        for (let k = 0; k < 40; k++) {
          const p = c.clone().addScaledVector(d, t);
          const dist = sdf(p.x, p.y, p.z);
          if (dist > off - 0.0004) break;
          t += Math.max(0.0008, (off - dist) * 0.8);
          if (t > 0.26) break;
        }
        const edge = a1 - a0 < Math.PI * 1.99 && (j === 0 || j === nA) ? 0.007 : 0;
        const p = c.clone().addScaledVector(d, t - edge);
        pos.push(p.x, p.y, p.z);
        uv.push(j / nA, w);
        const sk = this.dog.weightsAt(p.x, p.y, p.z);
        for (let q = 0; q < 4; q++) { si.push(sk.idx[q]); sw.push(sk.w[q]); }
      }
    }
    for (let i = 0; i < rows - 1; i++) for (let j = 0; j < nA; j++) {
      const a = i * (nA + 1) + j, b = a + 1, c = a + nA + 1, d = c + 1;
      idx.push(a, b, d, a, d, c);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  private buildNose(s: number): THREE.BufferGeometry {
    const g = new THREE.SphereGeometry(1, 24, 18);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) {
      let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
      // Broad top, narrow philtrum below, flat wet front with a central groove
      const wide = y > -0.1 ? 1 : 1 + (y + 0.1) * 0.62;
      x *= wide;
      if (z > 0.55) z = 0.55 + (z - 0.55) * 0.5;
      z -= Math.exp(-x * x * 90) * 0.1 * (z > 0 ? 1 : 0);
      for (const sd of [-1, 1]) {
        const dx = x - sd * 0.47, dy = y - 0.03;
        z -= Math.exp(-(dx * dx * 26 + dy * dy * 20)) * 0.26 * (z > 0 ? 1 : 0);
      }
      p.setXYZ(i, x * 0.0162 * s, y * 0.0128 * s, z * 0.0125 * s);
    }
    g.computeVertexNormals();
    return g;
  }

  private buildIrisTexture(color: string): THREE.CanvasTexture {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const x = c.getContext('2d')!;
    x.fillStyle = '#1a1210';
    x.fillRect(0, 0, 128, 128);
    const g = x.createRadialGradient(64, 64, 18, 64, 64, 57);
    g.addColorStop(0, '#3a1f0c');
    g.addColorStop(0.35, color);
    g.addColorStop(0.8, color);
    g.addColorStop(1, '#0d0705');
    x.fillStyle = g;
    x.beginPath();
    x.arc(64, 64, 57, 0, Math.PI * 2);
    x.fill();
    x.globalAlpha = 0.28;
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      x.strokeStyle = i % 3 ? '#1c0d04' : '#d59a55';
      x.lineWidth = 1;
      x.beginPath();
      x.moveTo(64 + Math.cos(a) * 25, 64 + Math.sin(a) * 25);
      x.lineTo(64 + Math.cos(a + 0.05) * (46 + (i % 5) * 1.6), 64 + Math.sin(a + 0.05) * (46 + (i % 5) * 1.6));
      x.stroke();
    }
    x.globalAlpha = 1;
    x.fillStyle = '#030202';
    x.beginPath();
    x.arc(64, 64, 25, 0, Math.PI * 2);
    x.fill();
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }

  public setEnvironment(env: K9Environment): void {
    this.env = env;
  }

  /** Fewer hair layers as the dog gets farther away: same silhouette for a fraction of the work. */
  public setViewDistance(metres: number): void {
    const n = Math.max(3, Math.round(this.maxShells * Math.min(1, 2.4 / Math.max(metres, 0.1) + 0.12)));
    this.shellGeo.instanceCount = n;
    this.furUniforms.uShells.value = n;
  }

  /** Point (world space) the dog should look toward, or null to look where it is going. */
  public setLookTarget(p: THREE.Vector3 | null): void {
    this.lookTarget = p;
  }

  /** 0 = nose to the ground, 1 = nose high reading the wind. */
  public setNoseHigh(v: number): void {
    this.noseHigh = v;
  }

  /** What the dog is doing with its body: head, tail, crouch, small gestures. */
  public setPosture(p: K9Posture | null): void { this.post = p; }

  /** Height of the roof above the ground here; low roofs make it crouch and crawl. */
  public setHeadroom(m: number): void { this.headroom = m; }

  /** Progress of a jump 0..1, or null with its feet on the ground. */
  public setLeap(s: number | null, rise: number): void { this.leapS = s; this.leapRise = rise; }

  /** How far the dog still has to turn: the head leads and the spine follows. */
  public setTurn(err: number): void { this.turnErr = err; }

  /** One bark: call together with the sound so mouth, chest and voice agree. */
  public triggerBark(): void {
    this.barkEnv = 1;
  }

  private post: K9Posture | null = null;
  private headroom = 9;
  private leapS: number | null = null;
  private leapRise = 0;
  private turnErr = 0;
  private crouch = 0;
  private hF = 0;
  private tuckF = 0;
  private air = 0;
  /** 1 while something close keeps the head from moving freely. */
  private hemmed = 0;
  private tuckB = 0;
  private readonly tails = [0, 0];
  private hB = 0;
  private wagPh = 0;
  private shake = 0;
  private poke = 0;
  private pawUp = 0;
  private pawSide: FootId = 'fl';
  private stride = 1;
  private strideTo = 1;
  private strideT = 0;
  private lean = 0;
  private leanTo = 0;
  private gaitNow: 'walk' | 'trot' | 'gallop' = 'walk';

  private groundAt(x: number, z: number): number {
    return this.env.groundHeightAt ? this.env.groundHeightAt(x, z) : this.root.position.y;
  }

  private toWorld(v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.root.rotation.y), s = Math.sin(this.root.rotation.y);
    return out.set(this.root.position.x + v.x * c + v.z * s, v.y + this.root.position.y, this.root.position.z - v.x * s + v.z * c);
  }

  private toRoot(v: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const c = Math.cos(this.root.rotation.y), s = Math.sin(this.root.rotation.y);
    const dx = v.x - this.root.position.x, dz = v.z - this.root.position.z;
    return out.set(dx * c - dz * s, v.y - this.root.position.y, dx * s + dz * c);
  }

  /** Where each paw wants to stand for the current posture (root space, y = 0). */
  private neutral(f: Foot, out: THREE.Vector3): THREE.Vector3 {
    const n = (f.front ? (f.side < 0 ? 'pawL' : 'pawR') : f.side < 0 ? 'hpawL' : 'hpawR') as BoneName;
    const p = this.bind[n];
    const l = this.breed.lengthScale;
    out.set(p.x, 0, p.z);
    if (f.front) {
      out.z = lerp(lerp(out.z, 0.115 * l, this.wSit), 0.345 * l, this.wDown);
      out.x *= 1 + 0.12 * this.wDown + 0.25 * this.wPlay;
    } else {
      out.z = lerp(lerp(out.z, -0.045 * l, this.wSit), -0.09 * l, this.wDown);
      out.x *= 1 + 0.75 * this.wSit + 0.85 * this.wDown;
    }
    return out;
  }

  private resetFeet(): void {
    for (const id of FEET) {
      const f = this.feet[id];
      this.toWorld(this.neutral(f, _v1), f.plant);
      f.plant.y = this.groundAt(f.plant.x, f.plant.z);
      f.now.copy(f.plant);
      f.lift.copy(f.plant);
      f.swing = 0;
      f.stepT = 0;
      f.curl = 0;
    }
  }

  public updateAnimation(
    dt: number, speedMs: number, state: K9BehaviorState, heatStress: number, scentStrength: number, timeSec: number
  ): void {
    this.currentState = state;
    const h = this.breed.heightScale, l = this.breed.lengthScale;
    const pos = this.root.position;

    // Actual motion (not commanded speed) drives the legs, so paws never skate
    if (Math.hypot(pos.x - this.lastPos.x, pos.z - this.lastPos.z) > 1.2) {
      this.lastPos.copy(pos);
      this.lastYaw = this.root.rotation.y;
      this.vel.set(0, 0, 0);
      this.speed = 0;
      this.resetFeet();
    }
    const inv = 1 / Math.max(dt, 1e-3);
    _v1.set((pos.x - this.lastPos.x) * inv, 0, (pos.z - this.lastPos.z) * inv);
    const prevSpeed = this.speed;
    const ease = 1 - Math.exp(-14 * dt);
    this.vel.lerp(_v1, ease);
    this.speed = Math.min(8, this.vel.length());
    if (speedMs < 0.05) this.speed = Math.min(this.speed, 0.6);
    this.accel = damp(this.accel, (this.speed - prevSpeed) * inv, 6, dt);
    let dy = this.root.rotation.y - this.lastYaw;
    dy = Math.atan2(Math.sin(dy), Math.cos(dy));
    this.yawRate = damp(this.yawRate, clamp(dy * inv, -6, 6), 9, dt);
    this.lastPos.copy(pos);
    this.lastYaw = this.root.rotation.y;
    const u = this.speed;
    const moving = u > 0.16;
    this.idleTime = moving ? 0 : this.idleTime + dt;

    // --- Posture ---
    const isDown = state === 'aftershock_down';
    const sit = !moving && !isDown && (state === 'staying' || (state === 'heel' && this.idleTime > 2.2));
    const drink = state === 'hydrating' && !moving;
    const play = state === 'rewarded';
    this.wSit = damp(this.wSit, sit ? 1 : 0, sit ? 3.4 : 6, dt);
    this.wDown = damp(this.wDown, isDown ? 1 : 0, isDown ? 5 : 5, dt);
    this.wDrink = damp(this.wDrink, drink ? 1 : 0, 4, dt);
    this.wPlay = damp(this.wPlay, play ? 1 : 0, 5, dt);
    const alert = state === 'alerting';
    this.digW = damp(this.digW, alert && this.barkPose < 0.15 && fract(timeSec * 0.17) > 0.62 ? 1 : 0, 6, dt);

    // --- Gait timing from measured dog data: stride rate and ground contact vs. speed ---
    const lnU = Math.log(Math.max(0.35, u / Math.sqrt(h)));
    const freq = clamp(1.31 + 0.76 * lnU, 0.75, 3.1) / Math.sqrt(h);
    const duty = clamp(0.65 - 0.21 * lnU, 0.27, 0.74);
    // Changes gait late, as animals do, instead of flickering around a threshold
    const g0 = this.gaitNow;
    if (g0 === 'walk' ? u > 1.5 : g0 === 'trot' && u < 1.15) this.gaitNow = g0 === 'walk' ? 'trot' : 'walk';
    else if (g0 === 'trot' ? u > 3.25 : g0 === 'gallop' && u < 2.75) this.gaitNow = g0 === 'trot' ? 'gallop' : 'trot';
    const gait = this.gaitNow;
    // Stride length wanders from step to step
    this.strideT -= dt;
    if (this.strideT <= 0) { this.strideT = 0.3 + Math.random() * 0.8; this.strideTo = 0.9 + Math.random() * 0.22; }
    this.stride = damp(this.stride, this.strideTo, 3, dt);
    const target = GAIT_PHASES[gait];
    for (const id of FEET) {
      let d = target[id] - this.gaitOff[id];
      d -= Math.round(d);
      this.gaitOff[id] = fract(this.gaitOff[id] + d * (1 - Math.exp(-5 * dt)));
    }
    const beat = freq / this.stride;
    if (moving) this.phase = fract(this.phase + beat * dt);
    const stanceT = duty / beat, swingT = (1 - duty) / beat;
    const gallopW = clamp((u - 2.8) / 1.2, 0, 1);
    const P = this.post;
    const leap = this.leapS;
    this.shake = damp(this.shake, P?.gesture === 'shake' ? 1 : 0, 9, dt);
    this.poke = damp(this.poke, P?.gesture === 'poke' ? 1 : 0, 5, dt);
    if (P?.gesture === 'paw' && this.pawUp < 0.02) this.pawSide = Math.random() < 0.5 ? 'fl' : 'fr';
    this.pawUp = damp(this.pawUp, P?.gesture === 'paw' && !moving ? 1 : 0, 6, dt);

    for (const id of FEET) {
      const f = this.feet[id];
      this.neutral(f, _v1);
      if (leap !== null) {
        // Gathers, springs off the hind legs, reaches for the landing with the front ones
        const s = leap, a = f.front ? 0.12 : 0.24, z = f.front ? 0.8 : 0.96;
        const air = clamp((s - a) / 0.16, 0, 1) * clamp((z + 0.04 - s) / 0.14, 0, 1);
        _v1.z += (f.front ? lerp(0.05, 0.2, s) : lerp(-0.2, 0.12, s)) * air;
        this.toWorld(_v1, _v2);
        const g = this.groundAt(_v2.x, _v2.z);
        _v2.y = lerp(g, Math.max(g + 0.02, pos.y + (f.front ? 0.2 : 0.13) * h), air);
        if (air < 0.02 && s < 0.5) _v2.copy(f.now);
        f.now.lerp(_v2, 1 - Math.exp(-26 * dt));
        f.curl = damp(f.curl, air * (f.front ? 0.9 - s * 0.7 : 1), 18, dt);
        f.plant.copy(f.now);
        f.lift.copy(f.now);
        f.swing = 0.5;
        f.stepT = 0;
        continue;
      }
      if (!moving) {
        // Standing: re-place a paw only when it is out of position, one at a time
        this.toWorld(_v1, _v2);
        _v2.y = this.groundAt(_v2.x, _v2.z);
        if (f.swing > 0) { f.swing = 0; f.stepFrom.copy(f.now); f.stepT = 0.001; }
        const others = FEET.some((o) => o !== id && this.feet[o].stepT > 0 && this.feet[o].front === f.front);
        if (f.stepT === 0 && f.plant.distanceTo(_v2) > 0.055 && !others) { f.stepT = 0.001; f.stepFrom.copy(f.now); }
        if (f.stepT > 0) {
          f.stepT = Math.min(1, f.stepT + dt / 0.24);
          const e = f.stepT * f.stepT * (3 - 2 * f.stepT);
          f.now.lerpVectors(f.stepFrom, _v2, e);
          f.now.y += Math.sin(f.stepT * Math.PI) * 0.05;
          f.curl = Math.sin(f.stepT * Math.PI) * 0.7;
          if (f.stepT >= 1) { f.stepT = 0; f.plant.copy(_v2); f.now.copy(_v2); }
        } else { f.now.copy(f.plant); f.curl = damp(f.curl, 0, 12, dt); }
        continue;
      }
      f.stepT = 0;
      const p = fract(this.phase - this.gaitOff[id]);
      if (p < duty) {
        if (f.swing > 0 || f.plant.distanceTo(pos) > 1.4) {
          f.plant.copy(f.now);
          f.plant.y = this.groundAt(f.plant.x, f.plant.z);
        }
        f.swing = 0;
        // A leg reaches only so far: in a hard turn or a sudden stop the paw drags along instead of stretching
        this.toWorld(_v1, _v2);
        const ox = f.plant.x - _v2.x, oz = f.plant.z - _v2.z, od = Math.hypot(ox, oz), far = 0.17 * h + u * stanceT * 0.62;
        if (od > far) {
          f.plant.x = _v2.x + (ox / od) * far; f.plant.z = _v2.z + (oz / od) * far;
          f.plant.y = this.groundAt(f.plant.x, f.plant.z);
        }
        f.now.copy(f.plant);
        f.curl = damp(f.curl, 0, 26, dt);
      } else {
        const s = (p - duty) / (1 - duty);
        if (f.swing === 0) { f.lift.copy(f.now); f.rough = 0.75 + Math.random() * 0.65; f.wide = (Math.random() - 0.5) * 0.03; }
        f.swing = Math.max(0.001, s);
        const remain = (1 - s) * swingT;
        // Land ahead so the paw passes under its joint at mid-stance
        const reach = remain + stanceT * (f.front ? 0.52 : 0.46);
        _v1.x += f.wide;
        this.toWorld(_v1, _v2);
        _v2.addScaledVector(this.vel, reach);
        _v2.y = this.groundAt(_v2.x, _v2.z);
        const e = s < 0.5 ? 2 * s * s : 1 - Math.pow(-2 * s + 2, 2) / 2;
        const liftH = (0.035 + 0.026 * Math.min(u, 4.5)) * h * (f.front ? 1.05 : 0.95);
        f.now.lerpVectors(f.lift, _v2, e);
        // Clears whatever lies between where the paw was and where it goes
        const bump = Math.max(0, this.groundAt((f.lift.x + _v2.x) / 2, (f.lift.z + _v2.z) / 2) - Math.max(f.lift.y, _v2.y));
        f.now.y += Math.sin(Math.min(1, s * 1.08) * Math.PI) * (liftH * f.rough + Math.min(0.2, bump * 1.15 + Math.abs(_v2.y - f.lift.y) * 0.25));
        f.curl = Math.sin(Math.pow(s, 0.75) * Math.PI) * clamp(0.5 + u * 0.24, 0.5, 1.35);
      }
    }
    if (this.pawUp > 0.02 && !moving) {
      const f = this.feet[this.pawSide];
      f.now.y += (0.115 + Math.sin(timeSec * 2.3) * 0.008) * h * this.pawUp;
      f.now.x += Math.sin(this.root.rotation.y) * -0.02 * this.pawUp;
      f.curl = 1.05 * this.pawUp;
    }
    // Penetration behaviour: the dog scrapes at the source between barks
    if (this.digW > 0.02 && !moving) {
      const f = Math.sin(timeSec * 2.2) > 0 ? this.feet.fl : this.feet.fr;
      const a = Math.sin(timeSec * 13);
      const c = Math.cos(this.root.rotation.y), sn = Math.sin(this.root.rotation.y);
      f.now.x += sn * (0.07 + a * 0.07) * this.digW;
      f.now.z += c * (0.07 + a * 0.07) * this.digW;
      f.now.y += (0.045 + 0.05 * Math.cos(timeSec * 13)) * this.digW;
      f.curl = 0.5 * this.digW;
    }

    // --- Trunk ---
    const y0 = pos.y;
    const fwdX = Math.sin(this.root.rotation.y), fwdZ = Math.cos(this.root.rotation.y);
    // Height under each pair of legs, averaged so that one loose stone does not tip the whole dog
    const under = (o: number) => {
      let sum = 0;
      for (const [q, w] of [[-0.12, 0], [0, 0.08], [0, -0.08], [0.12, 0]]) sum += this.groundAt(pos.x + fwdX * (o + q) + fwdZ * w, pos.z + fwdZ * (o + q) - fwdX * w);
      return sum / 4 - y0;
    };
    const lp = leap === null ? 0 : 1;
    this.hF = damp(this.hF, lp ? 0 : under(0.14 * l), 14, dt);
    this.hB = damp(this.hB, lp ? 0 : under(-0.27 * l), 14, dt);
    const hF = this.hF, hB = this.hB;
    // Room for the back, front and rear separately: it folds only as much as the roof asks, and follows its slope
    const press = (a: number, b: number, rise: number) => {
      if (!this.env.roofAt || lp) return 0;
      let r = 9;
      for (let o = a; o <= b + 1e-3; o += (b - a) / 3) for (const w of [-0.12, 0, 0.12]) r = Math.min(r, this.env.roofAt(pos.x + fwdX * o * l + fwdZ * w, pos.z + fwdZ * o * l - fwdX * w) - y0);
      return clamp(rise + 0.735 * h + 0.03 - r, 0, 0.33 * h);
    };
    this.tuckF = damp(this.tuckF, press(-0.02, 0.32, hF), 12, dt);
    this.tuckB = damp(this.tuckB, press(-0.44, -0.08, hB), 12, dt);
    const slope = lp ? clamp((0.62 - leap!) * 1.1 * (0.45 + Math.max(0, this.leapRise)) + this.leapRise * 0.25, -0.5, 0.6) : Math.atan2(hF - hB, 0.4 * l);
    const ph = this.phase * Math.PI * 2;
    const walkW = moving ? 1 : 0;
    const trotBob = Math.cos(ph * 2) * 0.011 * clamp(u / 2.4, 0, 1) * (1 - gallopW) * walkW;
    const galBob = Math.sin(ph + 0.6) * 0.03 * gallopW;
    const galPitch = Math.sin(ph - 0.5) * 0.15 * gallopW;
    const breathe = Math.sin(this.pant * 0.5) * 0.0022;
    this.barkEnv = Math.max(0, this.barkEnv - dt / 0.2);
    const bk = this.barkEnv > 0 ? Math.sin((1 - this.barkEnv) * Math.PI) : 0;
    this.barkPose = damp(this.barkPose, bk, 30, dt);

    const standY = this.bind.pelvis.y * (1 - 0.018 * walkW - 0.05 * gallopW);
    // Folds down to pass under a roof, stalks while pinning a scent
    const tuck = Math.max((P?.low ?? 0) * 0.055 * h, this.poke * 0.025 * h, lp ? (leap! < 0.14 ? 0.07 : leap! > 0.88 ? 0.06 : 0) * h : 0);
    this.crouch = damp(this.crouch, tuck, lp ? 16 : 6, dt);
    const trackCrouch = Math.max(this.crouch, this.tuckB);
    let pY = lerp(standY + hB - trackCrouch, 0.162 * h + hB, this.wSit);
    pY = lerp(pY, 0.152 * h + hB, this.wDown);
    let pP = -slope + galPitch + clamp(-this.accel * 0.013, -0.13, 0.15) + this.poke * (0.3 - 0.36 * this.noseHigh) + Math.atan2(this.tuckF - Math.max(this.tuckB, this.crouch * 0.6), 0.44 * l) * (this.tuckF + this.tuckB > 0.005 ? 1 : 0);
    pP = lerp(pP, -0.94 - slope, this.wSit);
    pP = lerp(pP, -0.13 - slope, this.wDown);
    pP += (this.digW * 0.1 + this.wDrink * 0.14) - this.barkPose * 0.055 + this.wPlay * (0.12 + Math.sin(timeSec * 9) * 0.05);
    this.pelvisY = damp(this.pelvisY, pY, 11, dt);
    this.pelvisPitch = damp(this.pelvisPitch, pP, gallopW > 0.3 ? 30 : 10, dt);
    this.pelvisRoll = damp(this.pelvisRoll, clamp(-this.yawRate * u * 0.022, -0.22, 0.22) + Math.sin(ph) * (u < 1.3 ? 0.05 : 0.026) * walkW * (1 - gallopW), 9, dt);
    if (Math.random() < dt * 0.6) this.leanTo = moving ? 0 : (Math.random() - 0.5) * 0.03;
    this.lean = damp(this.lean, this.leanTo, 2.2, dt);
    const wring = this.shake * Math.sin(timeSec * 46) * 0.26;
    this.spineBend = damp(this.spineBend, clamp(this.yawRate * 0.1 + this.turnErr * 0.16, -0.52, 0.52), 7, dt);

    const pelvis = this.bones.pelvis, spine = this.bones.spine, chest = this.bones.chest;
    const sway = Math.sin(ph) * (u < 1.3 ? 0.013 : 0.007) * walkW * (1 - gallopW) + this.lean;
    pelvis.position.set(sway, this.pelvisY + trotBob + galBob + breathe, lerp(lerp(this.bind.pelvis.z, -0.145 * l, this.wSit), -0.2 * l, this.wDown) + this.barkPose * -0.012);
    _qe.setFromEuler(new THREE.Euler(this.pelvisPitch, -this.spineBend * 0.5 + Math.sin(ph) * 0.03 * walkW * (1 - gallopW), this.pelvisRoll + wring * 0.8, 'YXZ'));
    pelvis.quaternion.copy(_qe);
    const flex = Math.sin(ph + 1.1) * 0.2 * gallopW;
    _qs.setFromEuler(new THREE.Euler(lerp(flex, 0.12, this.wSit) - this.wDown * 0.03, this.spineBend * 0.7, 0));
    spine.quaternion.copy(_qs);
    _qc.setFromEuler(new THREE.Euler(lerp(flex * 0.7, 0.2, this.wSit) - this.barkPose * 0.05, this.spineBend * 0.7 - Math.sin(ph) * 0.03 * walkW * (1 - gallopW), -this.pelvisRoll * 0.4 - wring * 1.7));
    chest.quaternion.copy(_qc);

    const spineQ = _q1.copy(pelvis.quaternion).multiply(spine.quaternion);
    const spineP = _v3.copy(this.off.spine).applyQuaternion(pelvis.quaternion).add(pelvis.position);
    const chestP = _v4c.copy(this.off.chest).applyQuaternion(spineQ).add(spineP);
    const chestQ = spineQ.clone().multiply(chest.quaternion);
    const chestPitch = Math.atan2(-_v5.copy(Z).applyQuaternion(chestQ).y, Math.hypot(_v5.x, _v5.z));

    // --- Limbs ---
    for (const id of FEET) {
      const f = this.feet[id];
      this.toRoot(f.now, _v1);
      const S = f.side < 0 ? 'L' : 'R';
      if (f.front) this.solveFront(S, _v1, f, chestP, chestQ, slope);
      else this.solveHind(S, _v1, f, pelvis.position, pelvis.quaternion, slope);
    }

    // --- Neck and head: carriage by task, head stabilised in space ---
    let neckE = 0.2, headP = 0.04, headY = 0;
    const seek = timeSec * 1.0;
    if (moving) { neckE = 0.28 + 0.24 * clamp(u / 4, 0, 1); headP = 0.06; }
    if (state === 'searching' || state === 'fan_searching' || state === 'directed') {
      // Air scenting: nose about level with the back, sampling side to side
      neckE = lerp(1.46, 0.1, Math.min(1, this.noseHigh * 1.08));
      headP = lerp(0.72, -0.2, Math.min(1, this.noseHigh * 1.08));
      headY = P?.headYaw ?? 0;
    } else if (state === 'scent_tracking') {
      neckE = lerp(1.48, 0.2, Math.min(1, this.noseHigh * 1.08));
      headP = lerp(0.74, -0.2, Math.min(1, this.noseHigh * 1.08));
      headY = P?.headYaw ?? 0;
    } else if (alert) {
      this.air = damp(this.air, 0, 6, dt);
      neckE = 0.18 + this.digW * 0.8;
      headP = 0.3 + this.digW * 0.3;
    } else if (state === 'false_interest') {
      neckE = lerp(1.14, 0.4, this.noseHigh); headP = lerp(0.72, 0.1, this.noseHigh); headY = P?.headYaw ?? 0;
    } else if (isDown) { neckE = 0.42; headP = 0.1; }
    else if (sit) { neckE = 0.02; headP = 0.0; headY = Math.sin(seek * 0.37) * 0.35 * (fract(seek * 0.06) > 0.4 ? 1 : 0.1); }
    neckE = lerp(neckE, 1.5 - this.noseHigh * 1.3, this.poke);
    headP = lerp(headP, 0.66 - this.noseHigh * 0.8 + Math.sin(timeSec * 7.3) * 0.05, this.poke);
    // Air scenting on the spot: neck almost upright, muzzle well above the horizontal
    this.air = damp(this.air, P?.air ?? 0, 6, dt);
    neckE = lerp(neckE, -0.42, this.air);
    headP = lerp(headP, -0.55 + Math.sin(timeSec * 1.7) * 0.07, this.air);
    // Under a roof the head goes no higher than the back
    const squeeze = clamp((1.02 * h - Math.min(this.headroom, 9)) / 0.3, 0, 1);
    neckE = lerp(neckE, Math.max(neckE, 0.86), squeeze);
    headP = lerp(headP, Math.max(headP, 0.12), squeeze);
    if (lp) { neckE = 0.34; headP = 0.1 - slope * 0.4; headY *= 0.3; }
    // Eyes and nose go into a turn before the shoulders do
    if (moving) headY = clamp(headY + this.turnErr * 0.55, -1.15, 1.15);
    if (this.wDrink > 0.02) { neckE = lerp(neckE, 1.75, this.wDrink); headP = lerp(headP, 1.0 + Math.sin(timeSec * 17) * 0.05, this.wDrink); headY *= 1 - this.wDrink; }
    if (play) { headY = Math.sin(timeSec * 13) * 0.42 * (1 - this.hemmed * 0.85); neckE = 0.4 + Math.sin(timeSec * 6.5) * 0.12; headP = 0.15; }

    // Look toward a point of interest (handler at heel, source while alerting)
    if (this.lookTarget && this.wDrink < 0.5 && !play) {
      this.toRoot(this.lookTarget, _v2);
      _v2.sub(_v5.set(0, this.bind.head.y, 0.3 * l));
      const yw = Math.atan2(_v2.x, _v2.z);
      const pit = -Math.atan2(_v2.y, Math.hypot(_v2.x, _v2.z));
      const w = alert ? 0.9 * (1 - this.digW) : sit || state === 'heel' ? (moving ? 0.35 : 0.85) : P?.glance ? 0.92 : 0.5;
      if (Math.abs(yw) < 2.3) {
        headY = lerp(headY, clamp(yw, -1.35, 1.35), w);
        headP = lerp(headP, clamp(pit, -0.75, 0.6), w);
      }
    }
    // Sniffing: quick shallow nods while working scent
    this.sniff += dt * 5.4 * Math.PI * 2;
    const sn = (state === 'scent_tracking' || state === 'searching' || state === 'fan_searching' || state === 'false_interest') && heatStress < 72 ? Math.sin(this.sniff) * (0.012 + this.poke * 0.02 + (1 - clamp(this.noseHigh, 0, 1)) * 0.012) : 0;
    this.neckE = damp(this.neckE, neckE, 9.5, dt);
    this.headP = damp(this.headP, headP, 11, dt);
    this.headY = damp(this.headY, headY, 11, dt);

    if (this.env.solidAt) {
      // The head goes where there is room for it: up, down or aside, whichever is the smallest change
      const hits = (nE: number, hY: number, hP: number): number => {
        const np = nE - chestPitch * 0.82;
        const a = _v1.copy(this.off.neck1).applyQuaternion(chestQ).add(chestP);
        const q = _q1.copy(chestQ).multiply(_qh.setFromEuler(_eh.set(np * 0.52, hY * 0.22 + this.spineBend * 0.35, 0, 'YXZ')));
        a.add(_v2.copy(this.off.neck2).applyQuaternion(q));
        q.multiply(_qh.setFromEuler(_eh.set(np * 0.48, hY * 0.26, 0, 'YXZ')));
        a.add(_v2.copy(this.off.head).applyQuaternion(q));
        _qh.setFromEuler(_eh.set(hP, hY, 0, 'YXZ'));
        let n = 0;
        const L = this.dog.spec.nose.z - this.bind.head.z, D = this.dog.spec.nose.y - this.bind.head.y;
        for (const [z, y, x] of [[-0.02, 0.07, 0], [0.04, 0.03, 0.06], [0.04, 0.03, -0.06], [0.45 * L, D * 0.5 + 0.03, 0], [0.45 * L, D * 0.5 - 0.05, 0], [L + 0.01, D, 0.02], [L + 0.01, D - 0.045, -0.02]]) {
          _v2.set(x, y, z).applyQuaternion(_qh).add(a);
          this.toWorld(_v2, _v3b);
          if (this.env.solidAt!(_v3b.x, _v3b.y, _v3b.z)) n++;
        }
        return n;
      };
      let best = hits(neckE, headY, headP), cost = best;
      this.hemmed = best > 0 ? 1 : Math.max(0, this.hemmed - dt * 0.4);
      if (best > 0) {
        let e1 = neckE, y1 = headY, p1 = headP;
        for (const dE of [0, -0.25, 0.25, -0.5, 0.5, -0.8, 0.8, -1.1]) for (const k of [1, 0.5, 0, -0.5]) for (const dP of [0, -0.35, 0.35]) {
          const e = clamp(neckE + dE, -0.35, 1.55), y = k === -0.5 ? -Math.sign(headY || 1) * 0.6 : headY * k, p = clamp(headP + dP, -0.5, 0.95);
          const c = hits(e, y, p) + Math.abs(dE) * 0.35 + Math.abs(y - headY) * 0.25 + Math.abs(dP) * 0.15 - (Math.abs(e - this.neckE) < 0.2 ? 0.05 : 0);
          if (c < cost) { cost = c; e1 = e; y1 = y; p1 = p; }
        }
        // Really hemmed in: any clear place for the head, starting from where it is now
        if (cost >= 1) for (const y of [this.headY, 0, 0.6, -0.6, 1.1, -1.1, 1.5, -1.5]) for (let e = -0.35; e < 1.6; e += 0.24) for (const p of [-0.4, 0.1, 0.55, 0.95]) {
          const c = hits(e, y, p) + (Math.abs(e - this.neckE) + Math.abs(y - this.headY) * 0.6 + Math.abs(p - this.headP) * 0.4) * 0.2;
          if (c < cost) { cost = c; e1 = e; y1 = y; p1 = p; }
        }
        neckE = e1; headY = y1; headP = p1;
        best = 1;
      }
      const fast = best > 0 && hits(this.neckE, this.headY, this.headP) > 0 ? 26 : 0;
      if (fast) { this.neckE = damp(this.neckE, neckE, fast, dt); this.headP = damp(this.headP, headP, fast, dt); this.headY = damp(this.headY, headY, fast, dt); }
    }

    const nPitch = this.neckE - chestPitch * 0.82 - this.barkPose * 0.16 + (moving ? Math.cos(ph * (gait === 'trot' ? 2 : 1)) * 0.02 : 0);
    const n1 = this.bones.neck1, n2 = this.bones.neck2, head = this.bones.head;
    n1.quaternion.setFromEuler(new THREE.Euler(nPitch * 0.52, this.headY * 0.22 + this.spineBend * 0.35, 0, 'YXZ'));
    n2.quaternion.setFromEuler(new THREE.Euler(nPitch * 0.48, this.headY * 0.26, 0, 'YXZ'));
    const nq = _q2.copy(chestQ).multiply(n1.quaternion).multiply(n2.quaternion);
    _q3.setFromEuler(new THREE.Euler(this.headP + sn - this.barkPose * 0.22, this.headY, this.shake * Math.sin(timeSec * 46 + 0.9) * 0.55, 'YXZ'));
    head.quaternion.copy(nq.invert()).multiply(_q3);

    // --- Mouth, tongue, eyes, ears ---
    const panting = clamp((heatStress - 28) / 45, 0, 1) * (alert || play || drink ? 0 : 1) * (state === 'scent_tracking' ? 0.15 : 1) * (1 - this.air * 0.9);
    this.pant += dt * lerp(5, 27, panting);
    const jawT = Math.max(this.barkPose * 0.6, panting * (0.2 + 0.055 * Math.sin(this.pant)), drink ? 0.1 + 0.06 * Math.sin(timeSec * 17) : 0, play ? 0.24 : 0);
    this.jawOpen = damp(this.jawOpen, jawT, 32, dt);
    this.bones.jaw.quaternion.setFromAxisAngle(X, this.jawOpen);
    const out = Math.max(panting, drink ? 0.45 + 0.4 * Math.sin(timeSec * 17) : 0);
    this.tongue.visible = this.jawOpen > 0.045 && !play;
    this.tongue.position.z = this.dog.spec.nose.z - this.dog.spec.muzzle * lerp(1.0, 0.72, out) - this.bind.jaw.z;
    for (let i = 0; i < this.tongueSegs.length; i++) {
      this.tongueSegs[i].rotation.x = i < 2 ? -0.03 : out * (0.52 + 0.1 * Math.sin(this.pant - i * 0.5));
      this.tongueSegs[i].scale.setScalar(i > 2 ? lerp(0.6, 1, out) : 1);
    }
    this.toy.visible = play;

    this.blinkT -= dt;
    if (this.blinkT < -0.14) this.blinkT = 1.6 + Math.random() * 3.6;
    const blink = this.blinkT < 0 ? Math.sin((-this.blinkT / 0.14) * Math.PI) : 0;
    const squint = this.barkPose * 0.3 + (isDown ? 0.18 : 0);
    for (const lid of this.lids) lid.rotation.x = lerp(-0.2, 1.12, Math.min(1, Math.max(blink, squint)));

    const earT = isDown ? 0.7 : alert ? -0.06 : state === 'scent_tracking' ? 0.1 : moving ? 0.16 + 0.26 * clamp(u / 5, 0, 1) : 0.02;
    this.earBack = damp(this.earBack, earT, 7, dt);
    const flop = this.breed.earStyle === 'floppy' ? 1 : 0;
    const bounce = Math.sin(ph * 2 + 0.8) * (0.03 + flop * 0.13) * clamp(u / 2.5, 0, 1);
    const tw = fract(timeSec * 0.23) < 0.03 ? 0.16 : 0;
    this.bones.earL.quaternion.setFromEuler(new THREE.Euler(-this.earBack * (flop ? 0.3 : 1), -this.earBack * 0.6 + tw, (flop ? -1 : 1) * (this.earBack * 0.35 + bounce)));
    this.bones.earR.quaternion.setFromEuler(new THREE.Euler(-this.earBack * (flop ? 0.3 : 1), this.earBack * 0.6, (flop ? 1 : -1) * (this.earBack * 0.35 + bounce)));

    // --- Tail: reads the dog's mind for the handler ---
    let tl = -0.05, wagA = 0.1, wagF = 3.4;
    if (alert) { tl = -1.25; wagA = 0.34; wagF = 15; }
    else if (state === 'scent_tracking') { tl = -0.95 - scentStrength * 0.4; wagA = 0.42 + scentStrength * 0.2; wagF = 17 + scentStrength * 8; }
    else if (state === 'searching' || state === 'fan_searching' || state === 'directed') { tl = -0.62; wagA = 0.22; wagF = 9; }
    else if (state === 'false_interest') { tl = -0.45; wagA = 0.16; wagF = 6; }
    else if (play) { tl = -1.2; wagA = 0.6; wagF = 19; }
    else if (isDown) { tl = 0.35; wagA = 0.02; wagF = 2; }
    else if (moving) { tl = -0.4; wagA = 0.13; wagF = freq * 6.28; }
    if (this.wSit > 0.5) { tl = -0.7; wagA = 0.12; wagF = 5; }
    if (P && (state === 'scent_tracking' || state === 'searching' || state === 'fan_searching')) {
      // Tail height and rate follow how interested the dog is, moment to moment
      tl = -0.36 - 1.25 * P.tail - gallopW * 0.05;
      wagA = 0.12 + P.tail * 0.42;
      wagF = 3.5 + P.tail * P.tail * 14;
    }
    if (lp) { tl = -0.9 + leap! * 0.7; wagA = 0.05; }
    this.wagPh += dt * wagF;
    if (this.env.solidAt) {
      // Nothing behind it to bang against: lifts or tucks the tail in tight places
      const L = this.bind.tail0.distanceTo(this.bind.tail4) * 1.25, b = this.bind.tail0;
      const free = (a: number): boolean => {
        for (const t of [0.35, 0.7, 1]) {
          this.toWorld(_v1.set(0, this.pelvisY + b.y - this.bind.pelvis.y - Math.sin(a) * L * t, b.z - Math.cos(a) * L * t), _v2);
          if (this.env.solidAt!(_v2.x, _v2.y, _v2.z)) return false;
        }
        return true;
      };
      if (!free(tl)) { tl = free(-1.45) ? -1.45 : free(0.95) ? 0.95 : 1.25; wagA *= 0.25; }
    }
    this.tailLift = damp(this.tailLift, tl, 7, dt);
    for (let i = 0; i < 5; i++) {
      // At a gallop the tail pumps: up as the back rounds, level as it stretches
      const pump = -(0.4 + Math.sin(ph + 0.8)) * 0.66 * gallopW * (i === 0 ? 0.8 : i === 1 ? 0.45 : 0.1);
      const lift = pump + this.tailLift * (i === 0 ? 0.62 : i === 1 ? 0.3 : 0.13) + (i === 0 ? this.wSit * -0.72 : this.wSit * -0.12);
      const w = Math.sin(this.wagPh - i * 0.62) * wagA * (i === 0 ? 0.9 : 0.55) - this.yawRate * 0.035;
      this.bones[`tail${i}` as BoneName].quaternion.setFromEuler(new THREE.Euler(-lift, w, 0, 'YXZ'));
    }

    this.beaconMat.emissiveIntensity = fract(timeSec * 1.1) < 0.12 ? 3.2 : 0.35;

    // Coat: wind, wetness and motion lag
    const c = Math.cos(this.root.rotation.y), s = Math.sin(this.root.rotation.y);
    const wx = (this.env.windX ?? 0) - this.vel.x, wz = (this.env.windZ ?? 0) - this.vel.z;
    const gust = 0.06 + 0.035 * Math.sin(timeSec * 3.1) + 0.02 * Math.sin(timeSec * 7.7);
    this.furUniforms.uSway.value.set((wx * c - wz * s) * gust, trotBob * -12, (wx * s + wz * c) * gust).clampLength(0, 0.7);
    this.furUniforms.uHarness.value = damp(this.furUniforms.uHarness.value, this.harnessOn ? 1 : 0, this.harnessOn ? 20 : 2.2, dt);
    this.furUniforms.uWet.value = damp(this.furUniforms.uWet.value, this.env.wetness ?? 0, 0.35, dt);

    this.contactShadow.rotation.x = -slope;
    this.contactShadow.position.y = 0.022 + (hF + hB) * 0.5;
    this.bowl.visible = this.wDrink > 0.3;
    if (this.bowl.visible) {
      const bx = pos.x + fwdX * 0.42 * l, bz = pos.z + fwdZ * 0.42 * l;
      this.bowl.position.set(0, this.groundAt(bx, bz) - y0 + 0.005, 0.42 * l);
    }
  }

  /** Two-bone limb solve in the plane of motion; `bend` picks elbow-back or stifle-forward. */
  private twoBone(
    a: THREE.Vector3, target: THREE.Vector3, v1: THREE.Vector3, v2: THREE.Vector3, bend: number, fwd: THREE.Vector3, q1: THREE.Quaternion, q2: THREE.Quaternion
  ): void {
    const L1 = v1.length(), L2 = v2.length();
    const d = target.clone().sub(a);
    let D = d.length();
    const maxD = (L1 + L2) * 0.998;
    if (D > maxD) { d.multiplyScalar(maxD / D); D = maxD; }
    const minD = Math.abs(L1 - L2) * 1.05 + 0.01;
    if (D < minD) { d.multiplyScalar(minD / Math.max(D, 1e-4)); D = minD; }
    const e1 = d.clone().divideScalar(D);
    const e2 = fwd.clone().addScaledVector(e1, -fwd.dot(e1)).normalize();
    const x = (D * D + L1 * L1 - L2 * L2) / (2 * D);
    const y = Math.sqrt(Math.max(0, L1 * L1 - x * x));
    const k = e1.clone().multiplyScalar(x).addScaledVector(e2, y * bend);
    q1.setFromUnitVectors(v1.clone().divideScalar(L1), k.clone().normalize());
    q2.setFromUnitVectors(v2.clone().divideScalar(L2), d.sub(k).normalize());
  }

  private solveFront(S: 'L' | 'R', foot: THREE.Vector3, f: Foot, chestP: THREE.Vector3, chestQ: THREE.Quaternion, slope: number): void {
    const B = this.bones, O = this.off;
    const scap = B[`scap${S}` as BoneName], hum = B[`hum${S}` as BoneName], rad = B[`rad${S}` as BoneName], met = B[`meta${S}` as BoneName], paw = B[`paw${S}` as BoneName];
    const scapP = O[`scap${S}` as BoneName].clone().applyQuaternion(chestQ).add(chestP);
    const reach = Math.atan2(foot.z - scapP.z, Math.max(0.05, scapP.y - foot.y));
    const bindReach = Math.atan2(this.bind[`paw${S}` as BoneName].z - this.bind[`scap${S}` as BoneName].z, this.bind[`scap${S}` as BoneName].y);
    // Shoulder blade glides with the stride
    const sq = _q4.copy(chestQ).multiply(new THREE.Quaternion().setFromAxisAngle(X, clamp(-(reach - bindReach) * 0.34, -0.42, 0.42)));
    const humP = O[`hum${S}` as BoneName].clone().applyQuaternion(sq).add(scapP);
    const mcp = foot.clone();
    mcp.y += this.bind[`paw${S}` as BoneName].y;
    const planted = 1 - Math.min(1, f.curl * 1.4);
    // Pastern angle: slopes under load, folds back while the paw swings through
    const lean = clamp((reach - bindReach) * -0.42 * planted, -0.35, 0.5) + f.curl * 0.95 - this.wDown * 1.25;
    const mq = new THREE.Quaternion().setFromAxisAngle(X, lean);
    const car = mcp.clone().sub(O[`paw${S}` as BoneName].clone().applyQuaternion(mq));
    const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    this.twoBone(humP, car, O[`rad${S}` as BoneName], O[`meta${S}` as BoneName], -1, Z, q1, q2);
    scap.quaternion.copy(chestQ).invert().multiply(sq);
    hum.quaternion.copy(sq).invert().multiply(q1);
    rad.quaternion.copy(q1).invert().multiply(q2);
    met.quaternion.copy(q2).invert().multiply(mq);
    const pq = new THREE.Quaternion().setFromAxisAngle(X, -slope * planted + f.curl * 1.25);
    paw.quaternion.copy(mq).invert().multiply(pq);
  }

  private solveHind(S: 'L' | 'R', foot: THREE.Vector3, f: Foot, pelvisP: THREE.Vector3, pelvisQ: THREE.Quaternion, slope: number): void {
    const B = this.bones, O = this.off;
    const fem = B[`fem${S}` as BoneName], tib = B[`tib${S}` as BoneName], mt = B[`mt${S}` as BoneName], paw = B[`hpaw${S}` as BoneName];
    const hipP = O[`fem${S}` as BoneName].clone().applyQuaternion(pelvisQ).add(pelvisP);
    const mtp = foot.clone();
    mtp.y += this.bind[`hpaw${S}` as BoneName].y;
    const reach = Math.atan2(foot.z - hipP.z, Math.max(0.05, hipP.y - foot.y));
    const bindReach = Math.atan2(this.bind[`hpaw${S}` as BoneName].z - this.bind[`fem${S}` as BoneName].z, this.bind[`fem${S}` as BoneName].y);
    const planted = 1 - Math.min(1, f.curl * 1.4);
    let lean = clamp(-(reach - bindReach) * 0.62, -0.45, 0.75) * (0.4 + 0.6 * planted) + f.curl * 0.55;
    lean = lerp(lean, -1.12, this.wSit);
    lean = lerp(lean, -1.42, this.wDown);
    const mq = new THREE.Quaternion().setFromAxisAngle(X, lean);
    const hock = mtp.clone().sub(O[`hpaw${S}` as BoneName].clone().applyQuaternion(mq));
    const fwd = new THREE.Vector3((S === 'L' ? -1 : 1) * (0.12 + 0.5 * Math.max(this.wSit, this.wDown)), 0.15, 1).normalize();
    const q1 = new THREE.Quaternion(), q2 = new THREE.Quaternion();
    this.twoBone(hipP, hock, O[`tib${S}` as BoneName], O[`mt${S}` as BoneName], 1, fwd, q1, q2);
    fem.quaternion.copy(pelvisQ).invert().multiply(q1);
    tib.quaternion.copy(q1).invert().multiply(q2);
    mt.quaternion.copy(q2).invert().multiply(mq);
    const pq = new THREE.Quaternion().setFromAxisAngle(X, -slope * planted + f.curl * 1.0);
    paw.quaternion.copy(mq).invert().multiply(pq);
  }

  /** Puts the working harness on the dog or takes it off; the coat under it springs back. */
  public setHarness(on: boolean): void {
    this.harnessOn = on;
    for (const o of this.worn) o.visible = on;
  }

  public get wearsHarness(): boolean {
    return this.harnessOn;
  }

  /** Where the handler takes hold of the harness, in world space. */
  public harnessGrip(pos: THREE.Vector3, quat: THREE.Quaternion): void {
    this.grip.updateWorldMatrix(true, false);
    this.grip.getWorldPosition(pos);
    this.grip.getWorldQuaternion(quat);
  }

  private buildLooseHarness(
    panel: THREE.BufferGeometry, grip: THREE.Vector3, l: number, h: number,
    m: Record<'vestMat' | 'plainVest' | 'strapMat' | 'gunmetal', THREE.Material>, hardware: THREE.Mesh[]
  ): void {
    const add = (g: THREE.BufferGeometry, mat: THREE.Material) => {
      const o = new THREE.Mesh(g, mat);
      o.castShadow = true;
      this.looseHarness.add(o);
      this.disposables.push(g);
    };
    const src = panel.attributes.position as THREE.BufferAttribute;
    const p = new THREE.BufferGeometry();
    p.setAttribute('position', src.clone());
    p.setAttribute('uv', panel.attributes.uv);
    p.setIndex(panel.index);
    p.translate(-grip.x, -grip.y, -grip.z);
    p.computeVertexNormals();
    add(p, m.vestMat);
    // Lower edge of the panel nearest a given distance along the back
    const edge = (s: number, z: number) => {
      const e = new THREE.Vector3(0, 0, 0);
      let best = Infinity;
      for (let i = 0; i < src.count; i++) {
        const c = Math.abs(src.getZ(i) - z) * 3 + (src.getX(i) * s < 0 ? 1 : 0) + src.getY(i) - Math.abs(src.getX(i)) * 0.4;
        if (c < best) { best = c; e.fromBufferAttribute(src, i); }
      }
      return e.sub(grip);
    };
    const strip = (from: THREE.Vector3, s: number, len: number, width: number, fwd: number, mat: THREE.Material, buckle: boolean) => {
      const n = 10, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = from.x + s * (0.012 * Math.sin(t * 5.2) - 0.03 * t * t), y = from.y + 0.02 - len * t, z = from.z + fwd * t + 0.008 * Math.sin(t * 4 + s);
        pos.push(x, y, z - width / 2, x, y, z + width / 2);
        uv.push(t * 4, 0, t * 4, 1);
        if (i < n) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(idx);
      g.computeVertexNormals();
      add(g, mat);
      if (buckle) {
        const b = new THREE.BoxGeometry(0.0085, 0.036, 0.028);
        b.translate(pos[n * 6], pos[n * 6 + 1] + 0.006, pos[n * 6 + 2] + width / 2);
        add(b, m.gunmetal);
      }
    };
    for (const s of [-1, 1]) {
      strip(edge(s, -0.045 * l), s, (s < 0 ? 0.3 : 0.19) * h, 0.03 * l, 0, m.strapMat, true);
      strip(edge(s, 0.035 * l), s, (s < 0 ? 0.19 : 0.3) * h, 0.03 * l, 0, m.strapMat, true);
      strip(edge(s, 0.115 * l), s, 0.26 * h, 0.05 * l, 0.05 * l, m.plainVest, s > 0);
    }
    for (const o of hardware) {
      const c = new THREE.Mesh(o.geometry, o.material);
      c.position.copy(o.position).add(this.bind.chest).sub(grip);
      c.rotation.copy(o.rotation);
      c.scale.copy(o.scale);
      this.looseHarness.add(c);
    }
  }

  public getState(): K9BehaviorState {
    return this.currentState;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
