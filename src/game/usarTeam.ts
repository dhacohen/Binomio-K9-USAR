import * as THREE from 'three';
import {
  createContactShadowTexture,
  createTacticalFabricTextureSet,
  createTacticalFaceTexture,
} from './textures';
import { UsarMemberRole } from './types';

export interface UsarNpcHandle {
  group: THREE.Group;
  headGroup: THREE.Group;
  armRight: THREE.Group;
  phaseOffset: number;
  baseYaw: number;
  role: UsarMemberRole['role'];
  dispose: () => void;
}

/**
 * High-detail tactical USAR operator model inspired by modern tactical rescue shooters:
 * - Ripstop PBR fabric uniform with bump/roughness maps & concrete dust wear
 * - Contoured MOLLE rescue plate carrier with shoulder pads, pouches, radio PTT & glowstick
 * - Detailed face texture (eyes, brows, stubble) + sculpted nose & neck gaiter option
 * - High-cut tactical rescue helmet with side accessory rails, NVG/headlamp shroud,
 *   reflective dark-tint goggles resting on the brow, and comms headset with boom mic
 * - Articulated thighs/kneepads/calves/lace-up boots & gloved hands with role equipment
 */
export function buildUsarTeamNpc(
  spec: UsarMemberRole,
  position: [number, number, number],
  baseYaw: number,
  phaseOffset: number
): UsarNpcHandle {
  const group = new THREE.Group();
  group.position.set(position[0], position[1], position[2]);
  group.rotation.y = baseYaw;

  const disposables: Array<{ dispose: () => void }> = [];

  // Grounded contact shadow decal
  const shadowTex = createContactShadowTexture();
  const shadowGeo = new THREE.PlaneGeometry(1.05, 1.05);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    map: shadowTex,
    transparent: true,
    depthWrite: false,
    opacity: 0.56,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.position.y = 0.025;
  group.add(shadow);
  disposables.push(shadowTex, shadowGeo, shadowMat);

  // Procedural PBR ripstop fabric maps & face skin
  const uniformSet = createTacticalFabricTextureSet(0x28313b, 4, 0.24);
  const vestSet = createTacticalFabricTextureSet(spec.vestColor, 4, 0.16);
  const skinTones = ['#d2a68a', '#be8c6e', '#e0baa0', '#a67458'];
  const skinHex = skinTones[Math.abs(spec.id.charCodeAt(0) + spec.id.charCodeAt(spec.id.length - 1)) % skinTones.length];
  const faceTex = createTacticalFaceTexture(skinHex, 4);

  disposables.push(
    uniformSet.map,
    uniformSet.bumpMap,
    uniformSet.roughnessMap,
    vestSet.map,
    vestSet.bumpMap,
    vestSet.roughnessMap,
    faceTex
  );

  const uniformMat = new THREE.MeshStandardMaterial({
    map: uniformSet.map,
    bumpMap: uniformSet.bumpMap,
    bumpScale: 0.035,
    roughnessMap: uniformSet.roughnessMap,
    roughness: 0.88,
    metalness: 0.03,
  });
  const vestMat = new THREE.MeshStandardMaterial({
    map: vestSet.map,
    bumpMap: vestSet.bumpMap,
    bumpScale: 0.04,
    roughnessMap: vestSet.roughnessMap,
    roughness: 0.78,
    metalness: 0.06,
  });
  const gearDarkMat = new THREE.MeshStandardMaterial({ color: 0x1a1d22, roughness: 0.62, metalness: 0.28 });
  const padMat = new THREE.MeshStandardMaterial({ color: 0x16181c, roughness: 0.44, metalness: 0.25 });
  const stripeMat = new THREE.MeshStandardMaterial({ color: 0xdce3ea, roughness: 0.26, metalness: 0.58 });
  const bootMat = new THREE.MeshStandardMaterial({ color: 0x181513, roughness: 0.72, metalness: 0.08 });
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.74, metalness: 0.02 });
  const skinMat = new THREE.MeshStandardMaterial({ color: skinHex, roughness: 0.74 });
  const helmetMat = new THREE.MeshPhysicalMaterial({
    color: spec.helmetColor,
    roughness: 0.3,
    metalness: 0.14,
    clearcoat: 0.45,
    clearcoatRoughness: 0.28,
  });
  const visorMat = new THREE.MeshPhysicalMaterial({
    color: 0x111827,
    roughness: 0.08,
    metalness: 0.75,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0xfefce8,
    emissive: 0xfde047,
    emissiveIntensity: 1.25,
  });
  const chemMat = new THREE.MeshStandardMaterial({
    color: 0x22c55e,
    emissive: 0x16a34a,
    emissiveIntensity: 1.1,
  });
  disposables.push(
    uniformMat,
    vestMat,
    gearDarkMat,
    padMat,
    stripeMat,
    bootMat,
    faceMat,
    skinMat,
    helmetMat,
    visorMat,
    lampMat,
    chemMat
  );

  // Legs: distinct thighs, cargo pockets, tactical kneepads, calves, and lace-up boots
  const thighGeo = new THREE.CylinderGeometry(0.082, 0.102, 0.44, 12);
  const calfGeo = new THREE.CylinderGeometry(0.068, 0.082, 0.42, 12);
  const kneeGeo = new THREE.BoxGeometry(0.11, 0.13, 0.055);
  const cargoGeo = new THREE.BoxGeometry(0.045, 0.17, 0.14);
  const bootUpperGeo = new THREE.BoxGeometry(0.125, 0.11, 0.22);
  const soleGeo = new THREE.BoxGeometry(0.134, 0.036, 0.245);

  [-1, 1].forEach((s) => {
    const leg = new THREE.Group();
    leg.position.set(s * 0.118, 0, 0);
    const thigh = new THREE.Mesh(thighGeo, uniformMat);
    thigh.position.y = 0.72;
    thigh.castShadow = true;
    const calf = new THREE.Mesh(calfGeo, uniformMat);
    calf.position.y = 0.31;
    calf.castShadow = true;
    const knee = new THREE.Mesh(kneeGeo, padMat);
    knee.position.set(0, 0.5, 0.082);
    const cargo = new THREE.Mesh(cargoGeo, uniformMat);
    cargo.position.set(s * 0.098, 0.68, 0);
    const boot = new THREE.Mesh(bootUpperGeo, bootMat);
    boot.position.set(0, 0.075, 0.032);
    const sole = new THREE.Mesh(soleGeo, padMat);
    sole.position.set(0, 0.018, 0.038);
    leg.add(thigh, calf, knee, cargo, boot, sole);
    group.add(leg);
  });

  // Pelvis / tactical rigger belt with dump pouch & holster
  const pelvisGeo = new THREE.CylinderGeometry(0.19, 0.2, 0.2, 14);
  const pelvis = new THREE.Mesh(pelvisGeo, uniformMat);
  pelvis.position.y = 0.92;
  pelvis.scale.set(1.12, 1, 0.76);
  const beltGeo = new THREE.BoxGeometry(0.45, 0.075, 0.31);
  const belt = new THREE.Mesh(beltGeo, gearDarkMat);
  belt.position.y = 0.96;
  const dumpGeo = new THREE.BoxGeometry(0.12, 0.15, 0.09);
  const dump = new THREE.Mesh(dumpGeo, gearDarkMat);
  dump.position.set(-0.22, 0.89, -0.04);
  group.add(pelvis, belt, dump);

  // Broad upper torso + contoured MOLLE plate-carrier vest + silver reflective USAR bands
  const torsoGeo = new THREE.CylinderGeometry(0.225, 0.185, 0.54, 16);
  const torso = new THREE.Mesh(torsoGeo, vestMat);
  torso.position.y = 1.24;
  torso.scale.set(1.15, 1, 0.74);
  torso.castShadow = true;
  group.add(torso);

  const plateFrontGeo = new THREE.BoxGeometry(0.29, 0.34, 0.08);
  const plateF = new THREE.Mesh(plateFrontGeo, gearDarkMat);
  plateF.position.set(0, 1.26, 0.145);
  const plateB = new THREE.Mesh(plateFrontGeo, gearDarkMat);
  plateB.position.set(0, 1.26, -0.145);

  const stripeGeo = new THREE.BoxGeometry(0.47, 0.048, 0.32);
  const sLow = new THREE.Mesh(stripeGeo, stripeMat);
  sLow.position.y = 1.09;
  const sHigh = new THREE.Mesh(stripeGeo, stripeMat);
  sHigh.position.y = 1.38;

  // Front MOLLE utility pouches + glowstick chemlight
  const pouchGeo = new THREE.BoxGeometry(0.082, 0.13, 0.055);
  [-0.095, 0, 0.095].forEach((px) => {
    const p = new THREE.Mesh(pouchGeo, vestMat);
    p.position.set(px, 1.15, 0.19);
    group.add(p);
  });
  const chemGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.11, 6);
  const chem = new THREE.Mesh(chemGeo, chemMat);
  chem.position.set(0.14, 1.36, 0.185);
  chem.rotation.z = 0.25;

  // Shoulder-mounted tactical radio & whip antenna
  const radioGeo = new THREE.BoxGeometry(0.068, 0.14, 0.045);
  const radio = new THREE.Mesh(radioGeo, gearDarkMat);
  radio.position.set(-0.15, 1.44, 0.15);
  const antGeo = new THREE.CylinderGeometry(0.004, 0.006, 0.26, 6);
  const ant = new THREE.Mesh(antGeo, gearDarkMat);
  ant.position.set(-0.16, 1.6, 0.15);
  group.add(plateF, plateB, sLow, sHigh, chem, radio, ant);

  // Articulated shoulders, upper arms, elbow pads, forearms, gloved hands
  const buildArm = (side: -1 | 1): THREE.Group => {
    const ag = new THREE.Group();
    ag.position.set(side * 0.295, 1.44, 0);
    const shGeo = new THREE.SphereGeometry(0.082, 10, 8);
    const sh = new THREE.Mesh(shGeo, uniformMat);
    const upperGeo = new THREE.CylinderGeometry(0.058, 0.068, 0.28, 10);
    const upper = new THREE.Mesh(upperGeo, uniformMat);
    upper.position.y = -0.14;
    upper.castShadow = true;
    const elbowGeo = new THREE.SphereGeometry(0.058, 8, 8);
    const elbow = new THREE.Mesh(elbowGeo, padMat);
    elbow.position.set(0, -0.27, -0.015);
    const foreGeo = new THREE.CylinderGeometry(0.046, 0.056, 0.26, 10);
    const fore = new THREE.Mesh(foreGeo, uniformMat);
    fore.position.set(0, -0.39, 0.03);
    fore.rotation.x = -0.32;
    const gloveGeo = new THREE.BoxGeometry(0.072, 0.085, 0.052);
    const glove = new THREE.Mesh(gloveGeo, gearDarkMat);
    glove.position.set(0, -0.52, 0.078);
    ag.add(sh, upper, elbow, fore, glove);
    disposables.push(shGeo, upperGeo, elbowGeo, foreGeo, gloveGeo);
    return ag;
  };

  const armLeft = buildArm(-1);
  armLeft.rotation.x = spec.role === 'ic' || spec.role === 'engineer' ? -0.45 : -0.14;
  group.add(armLeft);

  const armRight = buildArm(1);
  armRight.rotation.x = -0.16;
  group.add(armRight);

  // Role-specific equipment props
  if (spec.role === 'ic' || spec.role === 'engineer') {
    const padGeo = new THREE.BoxGeometry(0.3, 0.025, 0.22);
    const tablet = new THREE.Mesh(padGeo, gearDarkMat);
    tablet.position.set(0.02, -0.5, 0.16);
    tablet.rotation.x = 0.48;
    const scrGeo = new THREE.PlaneGeometry(0.24, 0.16);
    const scrMat = new THREE.MeshStandardMaterial({
      color: 0x0c4a6e,
      emissive: 0x0284c7,
      emissiveIntensity: 0.7,
    });
    const scr = new THREE.Mesh(scrGeo, scrMat);
    scr.position.set(0, 0.015, 0);
    scr.rotation.x = -Math.PI / 2;
    tablet.add(scr);
    armLeft.add(tablet);
    disposables.push(padGeo, scrGeo, scrMat);
  } else if (spec.role === 'medical') {
    const packGeo = new THREE.BoxGeometry(0.34, 0.42, 0.18);
    const packMat = new THREE.MeshStandardMaterial({ color: 0x991b1b, roughness: 0.72 });
    const pack = new THREE.Mesh(packGeo, packMat);
    pack.position.set(0, 1.24, -0.25);
    pack.castShadow = true;
    const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.04, 0.02), stripeMat);
    crossH.position.set(0, 1.26, -0.345);
    const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.14, 0.02), stripeMat);
    crossV.position.set(0, 1.26, -0.345);
    group.add(pack, crossH, crossV);
    disposables.push(packGeo, packMat, crossH.geometry, crossV.geometry);
  } else if (spec.role === 'acoustic') {
    const caseGeo = new THREE.BoxGeometry(0.3, 0.24, 0.18);
    const caseMat = new THREE.MeshStandardMaterial({ color: 0x0369a1, roughness: 0.48 });
    const acBox = new THREE.Mesh(caseGeo, caseMat);
    acBox.position.set(0, -0.5, 0.12);
    armRight.add(acBox);
    disposables.push(caseGeo, caseMat);
  }

  // Head + textured weathered face + neck + high-cut tactical helmet + goggles + comms headset + boom mic
  const neckGeo = new THREE.CylinderGeometry(0.068, 0.082, 0.14, 10);
  const neck = new THREE.Mesh(neckGeo, skinMat);
  neck.position.y = 1.54;
  group.add(neck);

  const headGroup = new THREE.Group();
  headGroup.position.y = 1.66;

  const headGeo = new THREE.SphereGeometry(0.118, 16, 14);
  const head = new THREE.Mesh(headGeo, faceMat);
  head.scale.set(0.94, 1.08, 0.98);
  head.rotation.y = -Math.PI / 2; // Align painted eyes/mouth forward along +Z
  head.castShadow = true;

  const noseGeo = new THREE.ConeGeometry(0.018, 0.042, 6);
  noseGeo.rotateX(Math.PI / 2);
  const nose = new THREE.Mesh(noseGeo, skinMat);
  nose.position.set(0, -0.004, 0.116);

  // High-cut tactical rescue helmet shell
  const helmGeo = new THREE.SphereGeometry(0.136, 16, 12, 0, Math.PI * 2, 0, Math.PI * 0.56);
  const helm = new THREE.Mesh(helmGeo, helmetMat);
  helm.position.y = 0.024;
  helm.scale.set(1.04, 1.0, 1.1);
  helm.castShadow = true;

  // Side ARC rails & NVG/headlamp shroud mount
  const shroudGeo = new THREE.BoxGeometry(0.066, 0.048, 0.028);
  const shroud = new THREE.Mesh(shroudGeo, gearDarkMat);
  shroud.position.set(0, 0.082, 0.136);
  const railGeo = new THREE.BoxGeometry(0.02, 0.036, 0.14);
  const railL = new THREE.Mesh(railGeo, gearDarkMat);
  railL.position.set(-0.132, 0.042, 0.02);
  const railR = new THREE.Mesh(railGeo, gearDarkMat);
  railR.position.set(0.132, 0.042, 0.02);

  // Front LED headlamp
  const lampGeo = new THREE.BoxGeometry(0.056, 0.028, 0.026);
  const lamp = new THREE.Mesh(lampGeo, lampMat);
  lamp.position.set(0, 0.084, 0.15);

  // Dark-tint reflective tactical goggles on brow
  const goggleFrameGeo = new THREE.BoxGeometry(0.19, 0.068, 0.048);
  const goggleFrame = new THREE.Mesh(goggleFrameGeo, gearDarkMat);
  goggleFrame.position.set(0, 0.055, 0.112);
  goggleFrame.rotation.x = -0.22;
  const goggleLensGeo = new THREE.BoxGeometry(0.168, 0.05, 0.018);
  const goggleLens = new THREE.Mesh(goggleLensGeo, visorMat);
  goggleLens.position.set(0, 0.055, 0.136);
  goggleLens.rotation.x = -0.22;

  // Comms headset ear cups + boom mic
  const cupGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.032, 12);
  cupGeo.rotateZ(Math.PI / 2);
  const cupL = new THREE.Mesh(cupGeo, gearDarkMat);
  cupL.position.set(-0.118, 0.0, 0.0);
  const cupR = new THREE.Mesh(cupGeo, gearDarkMat);
  cupR.position.set(0.118, 0.0, 0.0);
  const micGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.13, 6);
  micGeo.rotateX(Math.PI / 2);
  const mic = new THREE.Mesh(micGeo, gearDarkMat);
  mic.position.set(-0.088, -0.042, 0.085);
  mic.rotation.y = 0.45;

  headGroup.add(head, nose, helm, shroud, railL, railR, lamp, goggleFrame, goggleLens, cupL, cupR, mic);
  group.add(headGroup);

  disposables.push(
    thighGeo,
    calfGeo,
    kneeGeo,
    cargoGeo,
    bootUpperGeo,
    soleGeo,
    pelvisGeo,
    beltGeo,
    dumpGeo,
    torsoGeo,
    plateFrontGeo,
    stripeGeo,
    pouchGeo,
    chemGeo,
    radioGeo,
    antGeo,
    neckGeo,
    headGeo,
    noseGeo,
    helmGeo,
    shroudGeo,
    railGeo,
    lampGeo,
    goggleFrameGeo,
    goggleLensGeo,
    cupGeo,
    micGeo
  );

  return {
    group,
    headGroup,
    armRight,
    phaseOffset,
    baseYaw,
    role: spec.role,
    dispose: () => {
      for (const d of disposables) d.dispose();
    },
  };
}
