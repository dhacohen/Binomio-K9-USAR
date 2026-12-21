import * as THREE from 'three';
import {
  createBreedFurBumpTexture,
  createBreedFurTexture,
  createContactShadowTexture,
  createSarVestTexture,
  createTacticalFabricTextureSet,
} from './textures';
import { BreedSpec, K9BehaviorState } from './types';

interface LegRig {
  upper: THREE.Group;
  lower: THREE.Group;
  paw: THREE.Group;
}

/**
 * Generates a continuous, organically sculpted canine torso BufferGeometry
 * transitioning smoothly from deep chest & brisket → ribcage → tucked flank → muscular croup.
 * Eliminates blocky capsule seams so light sweeps realistically across the dog's silhouette.
 */
function buildSculptedCanineTorsoGeometry(length: number, bulk: number, height: number): THREE.BufferGeometry {
  const rings = 18;
  const segs = 20;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let i = 0; i <= rings; i++) {
    const t = i / rings; // 0 = rear croup, 1 = front chest/shoulders
    const z = (t - 0.5) * length;

    // Anatomical canine width & vertical depth envelopes
    let rx = 0.12;
    let ry = 0.13;
    let yOff = 0;

    if (t < 0.12) {
      // Rounded rump cap
      const u = t / 0.12;
      rx = Math.sin(u * Math.PI * 0.5) * 0.126;
      ry = Math.sin(u * Math.PI * 0.5) * 0.122;
      yOff = 0.012;
    } else if (t < 0.42) {
      // Muscular pelvis & tucked athletic abdominal flank (wasp waist!)
      const u = (t - 0.12) / 0.3;
      rx = THREE.MathUtils.lerp(0.126, 0.104, Math.sin(u * Math.PI * 0.85));
      ry = THREE.MathUtils.lerp(0.122, 0.118, u);
      yOff = THREE.MathUtils.lerp(0.015, 0.032, Math.sin(u * Math.PI));
    } else if (t < 0.84) {
      // Deep sprung ribcage & broad shoulders
      const u = (t - 0.42) / 0.42;
      rx = THREE.MathUtils.lerp(0.112, 0.148, Math.sin(u * Math.PI * 0.72));
      ry = THREE.MathUtils.lerp(0.12, 0.172, Math.sin(u * Math.PI * 0.78));
      yOff = THREE.MathUtils.lerp(0.025, -0.022, u);
    } else {
      // Sculpted rounded brisket closing front
      const u = (t - 0.84) / 0.16;
      const cap = Math.cos(u * Math.PI * 0.5);
      rx = 0.142 * cap;
      ry = 0.162 * cap;
      yOff = -0.018 + u * 0.025;
    }

    for (let j = 0; j <= segs; j++) {
      const a = (j / segs) * Math.PI * 2;
      // Slightly flatten top spine and broaden upper shoulders organically
      const cosA = Math.cos(a);
      const sinA = Math.sin(a);
      const spineFlat = sinA > 0 ? 0.88 : 1.08;
      const x = cosA * rx * bulk;
      const y = sinA * ry * spineFlat * height + yOff * height;
      positions.push(x, y, z);
      uvs.push(j / segs, t);
    }
  }

  for (let i = 0; i < rings; i++) {
    for (let j = 0; j < segs; j++) {
      const a = i * (segs + 1) + j;
      const b = a + segs + 1;
      const c = b + 1;
      const d = a + 1;
      indices.push(a, b, d);
      indices.push(b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  return geo;
}

/**
 * Generates a curved contoured canine paw with sculpted toes & dark pads.
 */
function buildSculptedPaw(
  scaleB: number,
  scaleH: number,
  mat: THREE.Material,
  padMat: THREE.Material,
  disposables: Array<{ dispose: () => void }>
): THREE.Group {
  const pg = new THREE.Group();
  const baseGeo = new THREE.SphereGeometry(0.036 * scaleB, 8, 6);
  const base = new THREE.Mesh(baseGeo, mat);
  base.scale.set(1.05, 0.56, 1.32);
  base.position.set(0, 0.01 * scaleH, 0.012);
  base.castShadow = true;
  pg.add(base);

  const toeGeo = new THREE.SphereGeometry(0.013 * scaleB, 6, 5);
  [-0.022, -0.008, 0.008, 0.022].forEach((tx, idx) => {
    const t = new THREE.Mesh(toeGeo, padMat);
    t.position.set(tx * scaleB, 0.004, idx === 1 || idx === 2 ? 0.046 * scaleB : 0.038 * scaleB);
    t.scale.set(0.9, 0.65, 1.2);
    pg.add(t);
  });

  disposables.push(baseGeo, toeGeo);
  return pg;
}

export class K9UnitModel {
  public readonly root: THREE.Group;
  public readonly cameraMount: THREE.Object3D;
  public readonly harnessLight: THREE.SpotLight;
  private readonly harnessLightTarget: THREE.Object3D;
  private readonly bodyGroup: THREE.Group;
  private readonly neckPivot: THREE.Group;
  private readonly headGroup: THREE.Group;
  private readonly jawPivot: THREE.Group;
  private readonly tongueMesh: THREE.Mesh;
  private readonly tailPivot: THREE.Group;
  private readonly earLeft: THREE.Group;
  private readonly earRight: THREE.Group;
  private readonly legs: { fl: LegRig; fr: LegRig; bl: LegRig; br: LegRig };
  private readonly beaconMat: THREE.MeshStandardMaterial;
  private readonly camLedMat: THREE.MeshStandardMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private gaitPhase = 0;
  private barkAnim = 0;
  private pantAnim = 0;
  private currentState: K9BehaviorState = 'heel';
  public readonly breed: BreedSpec;

  constructor(breed: BreedSpec, teamCode: string, anisotropy: number) {
    this.breed = breed;
    this.root = new THREE.Group();
    this.bodyGroup = new THREE.Group();
    this.root.add(this.bodyGroup);

    const h = breed.heightScale;
    const l = breed.lengthScale;
    const b = breed.bulkScale;

    const furTex = createBreedFurTexture(breed, anisotropy);
    const furBump = createBreedFurBumpTexture(breed.id.length * 41 + breed.coatBase.charCodeAt(1), anisotropy);
    const vestTex = createSarVestTexture(teamCode, breed.vestAccent, anisotropy);
    const strapSet = createTacticalFabricTextureSet(0x1b1e22, anisotropy, 0.14);
    const shadowTex = createContactShadowTexture();
    this.disposables.push(
      furTex,
      furBump,
      vestTex,
      strapSet.map,
      strapSet.bumpMap,
      strapSet.roughnessMap,
      shadowTex
    );

    // Soft ambient occlusion ground contact shadow
    const shadowGeo = new THREE.PlaneGeometry(1.25 * b, 1.68 * l);
    shadowGeo.rotateX(-Math.PI / 2);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    });
    const contactShadow = new THREE.Mesh(shadowGeo, shadowMat);
    contactShadow.position.y = 0.026;
    this.root.add(contactShadow);
    this.disposables.push(shadowGeo, shadowMat);

    // Tactile fur PBR material with high-frequency hair-strand bump & directional grazing sheen
    const furMat = new THREE.MeshPhysicalMaterial({
      map: furTex,
      bumpMap: furBump,
      bumpScale: 0.028,
      roughness: breed.coatRoughness,
      metalness: 0.02,
      sheen: 0.62,
      sheenRoughness: 0.78,
      sheenColor: new THREE.Color(breed.coatBase).lerp(new THREE.Color(0xffffff), 0.42),
    });
    const maskMat = new THREE.MeshPhysicalMaterial({
      color: breed.coatMask,
      bumpMap: furBump,
      bumpScale: 0.024,
      roughness: Math.min(0.96, breed.coatRoughness + 0.05),
      metalness: 0.02,
      sheen: 0.35,
      sheenColor: new THREE.Color(breed.coatSecondary),
    });
    const secondaryMat = new THREE.MeshPhysicalMaterial({
      color: breed.coatSecondary,
      bumpMap: furBump,
      bumpScale: 0.026,
      roughness: breed.coatRoughness,
      metalness: 0.02,
      sheen: 0.5,
      sheenColor: new THREE.Color(breed.coatBase),
    });
    const vestMat = new THREE.MeshStandardMaterial({
      map: vestTex,
      bumpMap: strapSet.bumpMap,
      bumpScale: 0.025,
      roughness: 0.72,
      metalness: 0.06,
    });
    const harnessStrapMat = new THREE.MeshStandardMaterial({
      map: strapSet.map,
      bumpMap: strapSet.bumpMap,
      bumpScale: 0.03,
      roughness: 0.76,
      metalness: 0.12,
    });
    const metalClipMat = new THREE.MeshStandardMaterial({
      color: 0x9aa3ad,
      roughness: 0.24,
      metalness: 0.92,
    });
    const gunmetalMat = new THREE.MeshStandardMaterial({
      color: 0x26292e,
      roughness: 0.36,
      metalness: 0.78,
    });
    const noseMat = new THREE.MeshPhysicalMaterial({
      color: 0x0f0f11,
      roughness: 0.14,
      metalness: 0.06,
      clearcoat: 1.0,
      clearcoatRoughness: 0.12,
    });
    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: breed.id === 'brittany' || breed.id === 'labrador' ? 0x452611 : 0x26150b,
      roughness: 0.04,
      metalness: 0.14,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
    });
    const eyeGlintMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const tongueMat = new THREE.MeshPhysicalMaterial({
      color: 0xd15f70,
      roughness: 0.28,
      clearcoat: 0.65,
      clearcoatRoughness: 0.25,
    });
    const padMat = new THREE.MeshStandardMaterial({ color: 0x1a1817, roughness: 0.78 });
    this.beaconMat = new THREE.MeshStandardMaterial({
      color: 0xff5f00,
      emissive: 0xff5500,
      emissiveIntensity: 0.9,
      roughness: 0.2,
    });
    this.camLedMat = new THREE.MeshStandardMaterial({
      color: 0x22c55e,
      emissive: 0x16a34a,
      emissiveIntensity: 0.65,
      roughness: 0.2,
    });
    this.disposables.push(
      furMat,
      maskMat,
      secondaryMat,
      vestMat,
      harnessStrapMat,
      metalClipMat,
      gunmetalMat,
      noseMat,
      eyeMat,
      eyeGlintMat,
      tongueMat,
      padMat,
      this.beaconMat,
      this.camLedMat
    );

    const hipY = 0.56 * h;
    this.bodyGroup.position.y = hipY;

    // 1. Continuous organically lofted canine torso
    const torsoGeo = buildSculptedCanineTorsoGeometry(0.84 * l, b, h);
    const torso = new THREE.Mesh(torsoGeo, furMat);
    torso.castShadow = true;
    torso.receiveShadow = true;
    this.bodyGroup.add(torso);

    // Subtle saddle back blanket for GSD/Malinois realism
    if (breed.coatPattern === 'saddle' || breed.coatPattern === 'malinois') {
      const saddleGeo = new THREE.CylinderGeometry(0.145 * b, 0.132 * b, 0.38 * l, 14, 1, true, -1.1, 2.2);
      saddleGeo.rotateX(Math.PI / 2);
      const saddle = new THREE.Mesh(saddleGeo, breed.coatPattern === 'saddle' ? maskMat : secondaryMat);
      saddle.position.set(0, 0.036 * h, -0.02 * l);
      saddle.scale.set(1.0, 1.08, 1.0);
      this.bodyGroup.add(saddle);
      this.disposables.push(saddleGeo);
    }

    // Defined muscular shoulder blades & hind thigh contours blending seamlessly
    const shGeo = new THREE.SphereGeometry(0.105 * b, 12, 10);
    const shL = new THREE.Mesh(shGeo, breed.coatPattern === 'brittany' ? secondaryMat : furMat);
    shL.position.set(-0.088 * b, 0.042 * h, 0.2 * l);
    shL.scale.set(0.62, 1.18, 0.92);
    const shR = new THREE.Mesh(shGeo, breed.coatPattern === 'brittany' ? secondaryMat : furMat);
    shR.position.set(0.088 * b, 0.042 * h, 0.2 * l);
    shR.scale.set(0.62, 1.18, 0.92);
    const thGeo = new THREE.SphereGeometry(0.118 * b, 12, 10);
    const thL = new THREE.Mesh(thGeo, furMat);
    thL.position.set(-0.092 * b, 0.022 * h, -0.22 * l);
    thL.scale.set(0.68, 1.16, 1.05);
    const thR = new THREE.Mesh(thGeo, furMat);
    thR.position.set(0.092 * b, 0.022 * h, -0.22 * l);
    thR.scale.set(0.68, 1.16, 1.05);
    this.bodyGroup.add(shL, shR, thL, thR);
    this.disposables.push(torsoGeo, shGeo, thGeo);

    // 2. Contoured Tactical K9 MOLLE Plate-Carrier Vest & Harness
    const vestGeo = new THREE.CylinderGeometry(0.165 * b, 0.148 * b, 0.36 * l, 18, 1, false, 0.46, Math.PI * 2 - 0.92);
    vestGeo.rotateX(Math.PI / 2);
    vestGeo.rotateZ(Math.PI);
    const vest = new THREE.Mesh(vestGeo, vestMat);
    vest.position.set(0, 0.044 * h, 0.04 * l);
    vest.scale.set(1.03, 1.08, 1.0);
    vest.castShadow = true;
    this.bodyGroup.add(vest);

    // Padded grab handle with side anchor plates
    const handleGeo = new THREE.TorusGeometry(0.056 * b, 0.015, 8, 14, Math.PI);
    handleGeo.rotateY(Math.PI / 2);
    const handle = new THREE.Mesh(handleGeo, harnessStrapMat);
    handle.position.set(0, 0.218 * b, 0.06 * l);
    this.bodyGroup.add(handle);

    // Ribbed MOLLE side pouches with polymer Cobra buckles
    const pouchGeo = new THREE.BoxGeometry(0.052 * b, 0.118 * b, 0.175 * l);
    const buckleGeo = new THREE.BoxGeometry(0.028, 0.036, 0.018);
    [-1, 1].forEach((side) => {
      const p = new THREE.Mesh(pouchGeo, harnessStrapMat);
      p.position.set(side * 0.174 * b, 0.04 * h, 0.04 * l);
      const bk = new THREE.Mesh(buckleGeo, gunmetalMat);
      bk.position.set(side * 0.168 * b, 0.025 * h, 0.145 * l);
      this.bodyGroup.add(p, bk);
    });

    // Dual girth webbing straps + steel V-ring carabiner
    const strapGeo = new THREE.TorusGeometry(0.155 * b, 0.015, 8, 18);
    const strap1 = new THREE.Mesh(strapGeo, harnessStrapMat);
    strap1.position.set(0, 0.022 * h, 0.165 * l);
    strap1.scale.set(0.99, 1.12, 1);
    const strap2 = new THREE.Mesh(strapGeo, harnessStrapMat);
    strap2.position.set(0, 0.028 * h, -0.065 * l);
    strap2.scale.set(0.95, 1.04, 1);
    const dRingGeo = new THREE.TorusGeometry(0.026, 0.0055, 8, 14);
    const dRing = new THREE.Mesh(dRingGeo, metalClipMat);
    dRing.position.set(0, 0.22 * b, 0.158 * l);
    this.bodyGroup.add(strap1, strap2, dRing);

    // Dorsal SAR strobe beacon
    const beaconGeo = new THREE.CylinderGeometry(0.022, 0.028, 0.024, 12);
    const beacon = new THREE.Mesh(beaconGeo, this.beaconMat);
    beacon.position.set(0, 0.22 * b, -0.075 * l);
    this.bodyGroup.add(beacon);

    // Detailed Harness-Mounted Tactical Action Camera (K9-CAM) with bezel, lens optics & dual IR diodes
    const camGroup = new THREE.Group();
    camGroup.position.set(0, 0.236 * b, 0.19 * l);
    const camBaseGeo = new THREE.BoxGeometry(0.095, 0.026, 0.082);
    const camBase = new THREE.Mesh(camBaseGeo, gunmetalMat);
    const camBodyGeo = new THREE.BoxGeometry(0.078, 0.052, 0.056);
    const camBody = new THREE.Mesh(camBodyGeo, harnessStrapMat);
    camBody.position.set(0, 0.035, 0.004);
    const bezelGeo = new THREE.CylinderGeometry(0.02, 0.021, 0.024, 14);
    bezelGeo.rotateX(Math.PI / 2);
    const bezel = new THREE.Mesh(bezelGeo, gunmetalMat);
    bezel.position.set(-0.01, 0.035, 0.034);
    const lensGeo = new THREE.CylinderGeometry(0.014, 0.014, 0.012, 14);
    lensGeo.rotateX(Math.PI / 2);
    const lens = new THREE.Mesh(lensGeo, noseMat);
    lens.position.set(-0.01, 0.035, 0.044);
    const camLedGeo = new THREE.BoxGeometry(0.013, 0.013, 0.008);
    const camLed = new THREE.Mesh(camLedGeo, this.camLedMat);
    camLed.position.set(0.024, 0.042, 0.033);
    camGroup.add(camBase, camBody, bezel, lens, camLed);
    this.bodyGroup.add(camGroup);

    this.cameraMount = new THREE.Object3D();
    this.cameraMount.position.set(0, 0.275 * b, 0.25 * l);
    this.bodyGroup.add(this.cameraMount);

    this.harnessLight = new THREE.SpotLight(0xfff3de, 0, 24, Math.PI / 3.0, 0.62, 1.35);
    this.harnessLight.position.set(0, 0.285 * b, 0.26 * l);
    this.harnessLightTarget = new THREE.Object3D();
    this.harnessLightTarget.position.set(0, 0.08 * b, 6.8);
    this.bodyGroup.add(this.harnessLight, this.harnessLightTarget);
    this.harnessLight.target = this.harnessLightTarget;

    this.disposables.push(
      vestGeo,
      handleGeo,
      pouchGeo,
      buckleGeo,
      strapGeo,
      dRingGeo,
      beaconGeo,
      camBaseGeo,
      camBodyGeo,
      bezelGeo,
      lensGeo,
      camLedGeo
    );

    // 3. Sculpted Canine Neck, Skull, Stop, Cheeks, Tapered Muzzle, Flews, Eyes, Tongue & Ears
    this.neckPivot = new THREE.Group();
    this.neckPivot.position.set(0, 0.085 * h, 0.28 * l);
    this.bodyGroup.add(this.neckPivot);

    const neckGeo = new THREE.CylinderGeometry(0.08 * b, 0.125 * b, 0.28 * h, 14);
    const neck = new THREE.Mesh(neckGeo, furMat);
    neck.position.set(0, 0.11 * h, 0.075 * l);
    neck.rotation.x = 0.56;
    neck.castShadow = true;
    this.neckPivot.add(neck);

    // Tactical padded collar + GPS telemetry unit
    const collarGeo = new THREE.TorusGeometry(0.098 * b, 0.016, 8, 16);
    const collar = new THREE.Mesh(collarGeo, harnessStrapMat);
    collar.position.set(0, 0.125 * h, 0.09 * l);
    collar.rotation.x = Math.PI / 2 + 0.56;
    const gpsGeo = new THREE.BoxGeometry(0.056, 0.036, 0.04);
    const gpsBox = new THREE.Mesh(gpsGeo, vestMat);
    gpsBox.position.set(0, 0.16 * h, 0.025 * l);
    const gpsAntGeo = new THREE.CylinderGeometry(0.003, 0.004, 0.085, 6);
    const gpsAnt = new THREE.Mesh(gpsAntGeo, gunmetalMat);
    gpsAnt.position.set(0.018, 0.21 * h, 0.022 * l);
    this.neckPivot.add(collar, gpsBox, gpsAnt);

    this.headGroup = new THREE.Group();
    this.headGroup.position.set(0, 0.225 * h, 0.135 * l);
    this.neckPivot.add(this.headGroup);

    const skullMat = breed.coatPattern === 'brittany' ? secondaryMat : furMat;
    const skullGeo = new THREE.SphereGeometry(0.1 * b, 18, 14);
    const skull = new THREE.Mesh(skullGeo, skullMat);
    skull.scale.set(0.92, 0.88, 1.15);
    skull.castShadow = true;
    this.headGroup.add(skull);

    // Cheek zygomatic fullness for realistic canine face
    const cheekGeo = new THREE.SphereGeometry(0.052 * b, 10, 8);
    const chL = new THREE.Mesh(cheekGeo, skullMat);
    chL.position.set(-0.052 * b, -0.018 * b, 0.035 * b);
    chL.scale.set(0.85, 0.8, 1.15);
    const chR = new THREE.Mesh(cheekGeo, skullMat);
    chR.position.set(0.052 * b, -0.018 * b, 0.035 * b);
    chR.scale.set(0.85, 0.8, 1.15);
    this.headGroup.add(chL, chR);

    if (breed.coatPattern === 'brittany') {
      const blazeGeo = new THREE.CapsuleGeometry(0.024 * b, 0.082 * b, 6, 8);
      blazeGeo.rotateX(0.32);
      const blaze = new THREE.Mesh(blazeGeo, furMat);
      blaze.position.set(0, 0.038 * b, 0.082 * b);
      this.headGroup.add(blaze);
      this.disposables.push(blazeGeo);
    }

    // Brow ridges
    const browGeo = new THREE.SphereGeometry(0.036 * b, 10, 8);
    const browL = new THREE.Mesh(browGeo, skullMat);
    browL.position.set(-0.045 * b, 0.045 * b, 0.07 * b);
    browL.scale.set(1.12, 0.72, 1.0);
    const browR = new THREE.Mesh(browGeo, skullMat);
    browR.position.set(0.045 * b, 0.045 * b, 0.07 * b);
    browR.scale.set(1.12, 0.72, 1.0);
    this.headGroup.add(browL, browR);

    // Tapered upper muzzle bridge + soft side whisker pads
    const mLen = 0.136 * breed.muzzleLength;
    const muzzleGeo = new THREE.CylinderGeometry(0.028 * b, 0.048 * b, mLen, 14);
    muzzleGeo.rotateX(Math.PI / 2);
    const muzzleMat =
      breed.coatPattern === 'malinois' || breed.coatPattern === 'saddle' || breed.coatPattern === 'hound'
        ? maskMat
        : furMat;
    const muzzle = new THREE.Mesh(muzzleGeo, muzzleMat);
    muzzle.position.set(0, -0.013 * b, 0.076 * b + mLen * 0.42);
    muzzle.scale.set(1.06, 0.88, 1.0);
    muzzle.castShadow = true;
    this.headGroup.add(muzzle);

    // Wet sculpted nose leather with nostrils suggested by contour
    const noseGeo = new THREE.SphereGeometry(0.024 * b, 12, 10);
    const nose = new THREE.Mesh(noseGeo, noseMat);
    nose.position.set(0, 0.002 * b, 0.078 * b + mLen * 0.92);
    nose.scale.set(1.24, 0.9, 0.84);
    this.headGroup.add(nose);

    // Lower jaw & glistening panting tongue
    this.jawPivot = new THREE.Group();
    this.jawPivot.position.set(0, -0.036 * b, 0.05 * b);
    const jawGeo = new THREE.CapsuleGeometry(0.022 * b, mLen * 0.65, 6, 8);
    jawGeo.rotateX(Math.PI / 2);
    const jaw = new THREE.Mesh(jawGeo, muzzleMat);
    jaw.position.set(0, 0, mLen * 0.42);
    jaw.scale.set(1.1, 0.56, 1);
    const tongueGeo = new THREE.CapsuleGeometry(0.017 * b, mLen * 0.48, 5, 8);
    tongueGeo.rotateX(Math.PI / 2 + 0.18);
    this.tongueMesh = new THREE.Mesh(tongueGeo, tongueMat);
    this.tongueMesh.position.set(0, 0.01, mLen * 0.56);
    this.tongueMesh.scale.set(1.2, 0.36, 0.4);
    this.jawPivot.add(jaw, this.tongueMesh);
    this.headGroup.add(this.jawPivot);

    // Glossy eyes with specular glint
    const eyeGeo = new THREE.SphereGeometry(0.0155 * b, 12, 10);
    const glintGeo = new THREE.SphereGeometry(0.0045 * b, 6, 6);
    const eyeL = new THREE.Mesh(eyeGeo, eyeMat);
    eyeL.position.set(-0.048 * b, 0.027 * b, 0.081 * b);
    const glintL = new THREE.Mesh(glintGeo, eyeGlintMat);
    glintL.position.set(-0.051 * b, 0.033 * b, 0.094 * b);
    const eyeR = new THREE.Mesh(eyeGeo, eyeMat);
    eyeR.position.set(0.048 * b, 0.027 * b, 0.081 * b);
    const glintR = new THREE.Mesh(glintGeo, eyeGlintMat);
    glintR.position.set(0.045 * b, 0.033 * b, 0.094 * b);
    this.headGroup.add(eyeL, eyeR, glintL, glintR);

    // Ears
    this.earLeft = new THREE.Group();
    this.earRight = new THREE.Group();
    if (breed.earStyle === 'erect') {
      const earGeo = new THREE.ConeGeometry(0.038 * b, 0.13 * h, 8);
      const eL = new THREE.Mesh(earGeo, maskMat);
      eL.position.set(0, 0.058 * h, 0);
      eL.scale.set(0.75, 1, 0.44);
      const eR = new THREE.Mesh(earGeo, maskMat);
      eR.position.set(0, 0.058 * h, 0);
      eR.scale.set(0.75, 1, 0.44);
      this.earLeft.add(eL);
      this.earRight.add(eR);
      this.earLeft.position.set(-0.058 * b, 0.068 * b, -0.01);
      this.earRight.position.set(0.058 * b, 0.068 * b, -0.01);
      this.earLeft.rotation.set(0.18, 0, 0.2);
      this.earRight.rotation.set(0.18, 0, -0.2);
      this.disposables.push(earGeo);
    } else if (breed.earStyle === 'semi') {
      const earGeo = new THREE.CapsuleGeometry(0.026 * b, 0.068 * h, 5, 8);
      const eL = new THREE.Mesh(earGeo, maskMat);
      eL.position.set(-0.012, 0.032, 0.01);
      eL.rotation.z = 0.62;
      eL.scale.set(0.85, 1, 0.42);
      const eR = new THREE.Mesh(earGeo, maskMat);
      eR.position.set(0.012, 0.032, 0.01);
      eR.rotation.z = -0.62;
      eR.scale.set(0.85, 1, 0.42);
      this.earLeft.add(eL);
      this.earRight.add(eR);
      this.earLeft.position.set(-0.064 * b, 0.06 * b, -0.01);
      this.earRight.position.set(0.064 * b, 0.06 * b, -0.01);
      this.disposables.push(earGeo);
    } else {
      const earLen = breed.id === 'bloodhound' ? 0.19 * h : 0.125 * h;
      const earGeo = new THREE.CapsuleGeometry(0.028 * b, earLen, 6, 10);
      const eL = new THREE.Mesh(earGeo, secondaryMat);
      eL.position.set(-0.012, -earLen * 0.42, 0.01);
      eL.rotation.z = 0.16;
      eL.scale.set(0.55, 1, 1.15);
      const eR = new THREE.Mesh(earGeo, secondaryMat);
      eR.position.set(0.012, -earLen * 0.42, 0.01);
      eR.rotation.z = -0.16;
      eR.scale.set(0.55, 1, 1.15);
      this.earLeft.add(eL);
      this.earRight.add(eR);
      this.earLeft.position.set(-0.075 * b, 0.042 * b, 0.01);
      this.earRight.position.set(0.075 * b, 0.042 * b, 0.01);
      this.disposables.push(earGeo);
    }
    this.headGroup.add(this.earLeft, this.earRight);
    this.disposables.push(
      neckGeo,
      collarGeo,
      gpsGeo,
      gpsAntGeo,
      skullGeo,
      cheekGeo,
      browGeo,
      muzzleGeo,
      noseGeo,
      jawGeo,
      tongueGeo,
      eyeGeo,
      glintGeo
    );

    // 4. Tail (supports docked Bretón bob tail)
    this.tailPivot = new THREE.Group();
    this.tailPivot.position.set(0, 0.075 * h, -0.37 * l);
    const isBob = breed.tailStyle === 'bob';
    const tailThickness = isBob
      ? 0.032
      : breed.tailStyle === 'bushy'
      ? 0.046
      : breed.tailStyle === 'otter'
      ? 0.038
      : 0.026;
    const tailLen = isBob ? 0.095 * l : breed.tailStyle === 'hound' ? 0.44 * l : 0.36 * l;
    const tailGeo = new THREE.CapsuleGeometry(tailThickness * b, tailLen, 8, 12);
    tailGeo.rotateX(-Math.PI / 2 - (isBob ? 0.14 : 0.38));
    const tailMesh = new THREE.Mesh(
      tailGeo,
      breed.coatPattern === 'tuxedo' || breed.coatPattern === 'brittany' ? secondaryMat : furMat
    );
    tailMesh.position.set(0, isBob ? 0.02 : 0.04, -tailLen * 0.48);
    tailMesh.castShadow = true;
    this.tailPivot.add(tailMesh);
    this.bodyGroup.add(this.tailPivot);
    this.disposables.push(tailGeo);

    // 5. Four Articulated Multi-Segment Canine Legs with tapered muscle & sculpted paws/toes
    const makeLeg = (x: number, z: number, isFront: boolean): LegRig => {
      const upper = new THREE.Group();
      upper.position.set(x, -0.042 * h, z);
      const uLen = 0.275 * h;
      const lLen = 0.27 * h;
      const uRad = (isFront ? 0.046 : 0.058) * b;
      const lRad = 0.032 * b;

      const uGeo = new THREE.CylinderGeometry(uRad * 0.72, uRad * 1.08, uLen, 12);
      const uMesh = new THREE.Mesh(uGeo, furMat);
      uMesh.position.set(0, -uLen * 0.46, isFront ? 0 : -0.01);
      uMesh.castShadow = true;
      upper.add(uMesh);

      const lower = new THREE.Group();
      lower.position.set(0, -uLen * 0.9, isFront ? 0.012 : -0.032);
      const lGeo = new THREE.CylinderGeometry(lRad * 0.85, lRad * 1.15, lLen, 10);
      const lMesh = new THREE.Mesh(
        lGeo,
        breed.coatPattern === 'tuxedo' || breed.coatPattern === 'brittany' ? furMat : secondaryMat
      );
      lMesh.position.set(0, -lLen * 0.48, 0);
      lMesh.castShadow = true;
      lower.add(lMesh);

      const pawMat = breed.coatPattern === 'tuxedo' || breed.coatPattern === 'brittany' ? furMat : maskMat;
      const paw = buildSculptedPaw(b, h, pawMat, padMat, this.disposables);
      paw.position.set(0, -lLen * 0.98, 0.01);
      lower.add(paw);

      upper.add(lower);
      this.bodyGroup.add(upper);
      this.disposables.push(uGeo, lGeo);
      return { upper, lower, paw };
    };

    this.legs = {
      fl: makeLeg(-0.114 * b, 0.215 * l, true),
      fr: makeLeg(0.114 * b, 0.215 * l, true),
      bl: makeLeg(-0.118 * b, -0.225 * l, false),
      br: makeLeg(0.118 * b, -0.225 * l, false),
    };
  }

  public updateAnimation(
    dt: number,
    speedMs: number,
    state: K9BehaviorState,
    heatStress: number,
    scentStrength: number,
    timeSec: number
  ): void {
    this.currentState = state;
    const h = this.breed.heightScale;

    const strideFreq = speedMs > 3.2 ? 12.5 : speedMs > 1.2 ? 8.5 : speedMs > 0.15 ? 5.2 : 0;
    this.gaitPhase += dt * strideFreq;

    const amp = Math.min(0.62, speedMs * 0.18);
    const sA = Math.sin(this.gaitPhase);
    const sB = Math.sin(this.gaitPhase + Math.PI);

    const isDown = state === 'aftershock_down' || state === 'hydrating';
    const isTracking = state === 'scent_tracking';
    const targetBodyY = isDown ? 0.28 * h : state === 'staying' ? 0.44 * h : isTracking ? 0.50 * h : 0.56 * h;
    this.bodyGroup.position.y = THREE.MathUtils.damp(this.bodyGroup.position.y, targetBodyY, 7, dt);

    if (state === 'alerting') {
      this.barkAnim += dt * 11;
      const bounce = Math.abs(Math.sin(this.barkAnim)) * 0.05;
      this.bodyGroup.position.y += bounce;
      this.bodyGroup.rotation.x = THREE.MathUtils.damp(this.bodyGroup.rotation.x, -0.14, 10, dt);
      this.beaconMat.emissiveIntensity = 1.9 + Math.sin(timeSec * 8) * 0.8;
    } else {
      this.beaconMat.emissiveIntensity = state === 'scent_tracking' ? 1.35 : 0.7;
      const bob = strideFreq > 0 ? Math.abs(Math.cos(this.gaitPhase)) * amp * 0.065 : Math.sin(timeSec * 2.1) * 0.006;
      this.bodyGroup.position.y += bob;
      this.bodyGroup.rotation.x = THREE.MathUtils.damp(this.bodyGroup.rotation.x, isTracking ? 0.08 : 0, 6, dt);
    }

    if (isDown) {
      this.legs.fl.upper.rotation.x = THREE.MathUtils.damp(this.legs.fl.upper.rotation.x, -1.25, 8, dt);
      this.legs.fr.upper.rotation.x = THREE.MathUtils.damp(this.legs.fr.upper.rotation.x, -1.25, 8, dt);
      this.legs.fl.lower.rotation.x = THREE.MathUtils.damp(this.legs.fl.lower.rotation.x, 1.35, 8, dt);
      this.legs.fr.lower.rotation.x = THREE.MathUtils.damp(this.legs.fr.lower.rotation.x, 1.35, 8, dt);
      this.legs.bl.upper.rotation.x = THREE.MathUtils.damp(this.legs.bl.upper.rotation.x, 1.15, 8, dt);
      this.legs.br.upper.rotation.x = THREE.MathUtils.damp(this.legs.br.upper.rotation.x, 1.15, 8, dt);
      this.legs.bl.lower.rotation.x = THREE.MathUtils.damp(this.legs.bl.lower.rotation.x, -1.25, 8, dt);
      this.legs.br.lower.rotation.x = THREE.MathUtils.damp(this.legs.br.lower.rotation.x, -1.25, 8, dt);
    } else if (state === 'alerting') {
      const pawScrape = Math.max(0, Math.sin(timeSec * 9.5)) * 0.45;
      this.legs.fl.upper.rotation.x = THREE.MathUtils.damp(this.legs.fl.upper.rotation.x, -0.35 - pawScrape, 12, dt);
      this.legs.fr.upper.rotation.x = THREE.MathUtils.damp(this.legs.fr.upper.rotation.x, -0.1, 8, dt);
      this.legs.fl.lower.rotation.x = THREE.MathUtils.damp(this.legs.fl.lower.rotation.x, 0.35 + pawScrape * 0.5, 12, dt);
      this.legs.fr.lower.rotation.x = THREE.MathUtils.damp(this.legs.fr.lower.rotation.x, 0.1, 8, dt);
      this.legs.bl.upper.rotation.x = THREE.MathUtils.damp(this.legs.bl.upper.rotation.x, 0.22, 8, dt);
      this.legs.br.upper.rotation.x = THREE.MathUtils.damp(this.legs.br.upper.rotation.x, 0.22, 8, dt);
      this.legs.bl.lower.rotation.x = THREE.MathUtils.damp(this.legs.bl.lower.rotation.x, -0.12, 8, dt);
      this.legs.br.lower.rotation.x = THREE.MathUtils.damp(this.legs.br.lower.rotation.x, -0.12, 8, dt);
    } else if (speedMs > 0.12) {
      this.legs.fl.upper.rotation.x = sA * amp;
      this.legs.br.upper.rotation.x = sA * amp;
      this.legs.fr.upper.rotation.x = sB * amp;
      this.legs.bl.upper.rotation.x = sB * amp;
      this.legs.fl.lower.rotation.x = Math.max(0, -sA * amp * 0.7);
      this.legs.fr.lower.rotation.x = Math.max(0, -sB * amp * 0.7);
      this.legs.bl.lower.rotation.x = Math.min(0, sB * amp * 0.55);
      this.legs.br.lower.rotation.x = Math.min(0, sA * amp * 0.55);
    } else {
      const rest = state === 'staying' ? 0.35 : 0;
      this.legs.fl.upper.rotation.x = THREE.MathUtils.damp(this.legs.fl.upper.rotation.x, -rest * 0.4, 7, dt);
      this.legs.fr.upper.rotation.x = THREE.MathUtils.damp(this.legs.fr.upper.rotation.x, -rest * 0.4, 7, dt);
      this.legs.bl.upper.rotation.x = THREE.MathUtils.damp(this.legs.bl.upper.rotation.x, rest * 0.7, 7, dt);
      this.legs.br.upper.rotation.x = THREE.MathUtils.damp(this.legs.br.upper.rotation.x, rest * 0.7, 7, dt);
      this.legs.fl.lower.rotation.x = THREE.MathUtils.damp(this.legs.fl.lower.rotation.x, rest * 0.4, 7, dt);
      this.legs.fr.lower.rotation.x = THREE.MathUtils.damp(this.legs.fr.lower.rotation.x, rest * 0.4, 7, dt);
      this.legs.bl.lower.rotation.x = THREE.MathUtils.damp(this.legs.bl.lower.rotation.x, -rest * 0.6, 7, dt);
      this.legs.br.lower.rotation.x = THREE.MathUtils.damp(this.legs.br.lower.rotation.x, -rest * 0.6, 7, dt);
    }

    let targetNeckPitch = 0.0;
    let targetHeadYaw = 0.0;
    let targetHeadPitch = 0.0;

    if (isTracking) {
      targetNeckPitch = 0.52;
      targetHeadPitch = 0.16;
      targetHeadYaw = Math.sin(timeSec * 5.2) * (0.28 + scentStrength * 0.18);
    } else if (state === 'searching' || state === 'fan_searching') {
      targetNeckPitch = state === 'fan_searching' ? 0.34 : 0.22;
      targetHeadYaw = Math.sin(timeSec * (state === 'fan_searching' ? 4.4 : 2.6)) * (state === 'fan_searching' ? 0.44 : 0.34);
    } else if (state === 'alerting') {
      targetNeckPitch = -0.22;
      targetHeadPitch = -0.15 + Math.sin(this.barkAnim) * 0.16;
    } else if (state === 'false_interest') {
      targetNeckPitch = 0.45;
      targetHeadYaw = Math.sin(timeSec * 3.8) * 0.2;
    } else if (state === 'hydrating') {
      targetNeckPitch = 0.72;
      targetHeadPitch = 0.25 + Math.sin(timeSec * 8) * 0.08;
    } else if (state === 'aftershock_down') {
      targetNeckPitch = 0.42;
      targetHeadPitch = 0.22;
    }

    this.neckPivot.rotation.x = THREE.MathUtils.damp(this.neckPivot.rotation.x, targetNeckPitch, 7, dt);
    this.headGroup.rotation.y = THREE.MathUtils.damp(this.headGroup.rotation.y, targetHeadYaw, 7, dt);
    this.headGroup.rotation.x = THREE.MathUtils.damp(this.headGroup.rotation.x, targetHeadPitch, 8, dt);

    this.pantAnim += dt * (heatStress > 60 ? 11 : 6);
    let jawOpen = 0;
    if (state === 'alerting') {
      jawOpen = 0.12 + Math.abs(Math.sin(this.barkAnim)) * 0.48;
    } else if (heatStress > 35 || state === 'hydrating') {
      const pantAmp = Math.min(0.28, (heatStress - 30) / 220);
      jawOpen = pantAmp * (0.55 + Math.sin(this.pantAnim) * 0.45);
    }
    this.jawPivot.rotation.x = THREE.MathUtils.damp(this.jawPivot.rotation.x, jawOpen, 14, dt);
    const tongueOut = Math.min(1, jawOpen * 3.1);
    this.tongueMesh.visible = tongueOut > 0.06;
    this.tongueMesh.scale.z = 0.28 + tongueOut * 0.95;

    const tailWagFreq = state === 'alerting' ? 14 : isTracking ? 9.5 : state === 'searching' || state === 'fan_searching' ? 6.2 : 2.2;
    const tailWagAmp = state === 'aftershock_down' ? 0.05 : state === 'alerting' ? 0.55 : isTracking ? 0.42 : 0.24;
    const tailLift = state === 'alerting' ? 0.65 : isTracking ? 0.35 : state === 'aftershock_down' ? -0.5 : 0.12;
    this.tailPivot.rotation.y = Math.sin(timeSec * tailWagFreq) * tailWagAmp;
    this.tailPivot.rotation.x = THREE.MathUtils.damp(this.tailPivot.rotation.x, tailLift, 6, dt);

    if (this.breed.earStyle !== 'floppy') {
      const earBase = state === 'aftershock_down' ? 0.42 : state === 'alerting' ? -0.1 : 0.14;
      this.earLeft.rotation.x = THREE.MathUtils.damp(this.earLeft.rotation.x, earBase, 8, dt);
      this.earRight.rotation.x = THREE.MathUtils.damp(this.earRight.rotation.x, earBase, 8, dt);
    }
  }

  public setHarnessCamActive(active: boolean, irBoost = false): void {
    this.harnessLight.intensity = active ? (irBoost ? 10.5 : 7.8) : 0;
    this.harnessLight.color.setHex(irBoost ? 0xa7f3d0 : 0xfff3de);
    this.camLedMat.color.setHex(active ? 0xff4500 : 0x22c55e);
    this.camLedMat.emissive.setHex(active ? 0xe85d04 : 0x16a34a);
    this.camLedMat.emissiveIntensity = active ? 1.5 : 0.55;
  }

  public getState(): K9BehaviorState {
    return this.currentState;
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
