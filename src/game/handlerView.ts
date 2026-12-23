import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { buildGripHand, buildSleeve, buildUpperArm, clothMaterial } from './gear';
import { createSprayCanTexture } from './textures';

/** Centre of each closed hand inside its arm group. */
const _gripR = new THREE.Vector3(0.01, 0.042, -0.055);
const _grip = new THREE.Vector3();
const _x = new THREE.Vector3(1, 0, 0);
const _gripL = new THREE.Vector3(-0.015, 0.018, -0.045);

/**
 * First-person handler tactical arms upgraded with ripstop PBR sleeves,
 * articulated gloved fingers, stitched cuffs, labelled INSARAG spray can,
 * rugged radio handset, tactical GPS wrist computer, and helmet headlamp.
 */
export class HandlerFirstPersonRig {
  public readonly group: THREE.Group;
  public readonly headlamp: THREE.SpotLight;
  public readonly headlampTarget: THREE.Object3D;
  private readonly rightArm: THREE.Group;
  private readonly leftArm: THREE.Group;
  private readonly sprayMist: THREE.Mesh;
  private readonly sprayMistMat: THREE.MeshBasicMaterial;
  private readonly disposables: Array<{ dispose: () => void }> = [];

  private bobPhase = 0;
  private sprayTimer = 0;
  private whistleTimer = 0;
  private gestureType: 'none' | 'cast' | 'fan' | 'stay' | 'recall' = 'none';
  private gestureTimer = 0;
  private readonly upperArms: THREE.Object3D[] = [];
  private readonly held: THREE.Object3D[] = [];
  private readonly strapHand = new THREE.Group();
  private reachW = 0;
  private reachTilt = 0;
  private readonly reachR = new THREE.Vector3();
  private readonly reachL = new THREE.Vector3();

  constructor(camera: THREE.PerspectiveCamera, detail = 0.0028) {
    this.group = new THREE.Group();
    camera.add(this.group);

    const canTex = createSprayCanTexture(4);
    this.disposables.push(canTex);

    const sleeveMat = clothMaterial({ scale: 11, bump: 0.9, dust: 0.1 });
    const cuffOrangeMat = new THREE.MeshStandardMaterial({ color: 0xe85d04, roughness: 0.62, metalness: 0.05 });
    const gloveMat = clothMaterial({ roughness: 0.78, scale: 16, bump: 0.7, dust: 0.1 });
    const padMat = clothMaterial({ roughness: 0.55, scale: 20, bump: 0.2, dust: 0.08 });
    const knuckleMat = new THREE.MeshStandardMaterial({ color: 0x111316, roughness: 0.36, metalness: 0.35 });
    const canMat = new THREE.MeshStandardMaterial({ map: canTex, roughness: 0.38, metalness: 0.38 });
    const metalMat = new THREE.MeshStandardMaterial({ color: 0xc2cbd4, roughness: 0.24, metalness: 0.88 });
    const radioMat = new THREE.MeshStandardMaterial({ color: 0x15181c, roughness: 0.58, metalness: 0.28 });
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x0f2d23,
      emissive: 0x22c55e,
      emissiveIntensity: 0.65,
      roughness: 0.18,
    });
    const amberLedMat = new THREE.MeshStandardMaterial({
      color: 0xf59e0b,
      emissive: 0xf97316,
      emissiveIntensity: 1.2,
    });
    this.disposables.push(
      sleeveMat,
      cuffOrangeMat,
      gloveMat,
      padMat,
      knuckleMat,
      canMat,
      metalMat,
      radioMat,
      screenMat,
      amberLedMat
    );

    const buildArm = (side: 1 | -1, R: number, press: number | null, at: THREE.Vector3): THREE.Group => {
      const g = new THREE.Group();
      g.position.copy(at);
      const hand = buildGripHand(side, R, press, detail);
      const wrist: [number, number, number] = [side * (R + 0.04), -0.043, 0.088];
      const elbow: [number, number, number] = [side * (R + 0.125), -0.21, 0.4];
      const sleeve = buildSleeve(wrist, elbow, 0x39424c, detail * 1.7);
      const upper = buildUpperArm(wrist, elbow, 0.34, 0x39424c, detail * 3);
      const upperMesh = new THREE.Mesh(upper, sleeveMat);
      upperMesh.visible = false;
      this.upperArms.push(upperMesh);
      this.disposables.push(upper);
      g.add(upperMesh);
      g.add(new THREE.Mesh(hand.glove, gloveMat), new THREE.Mesh(hand.pads, padMat), new THREE.Mesh(sleeve, sleeveMat));
      this.disposables.push(hand.glove, hand.pads, sleeve);
      return g;
    };

    // RIGHT ARM: Labelled INSARAG Marking Paint Spray Can
    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.32, -0.34, -0.48);

    const rHand = buildArm(1, 0.031, 0.112, new THREE.Vector3(0.01, 0.042, -0.055));

    // Spray can body + crimped steel dome + nozzle cap
    const canGeo = new THREE.CylinderGeometry(0.031, 0.031, 0.16, 18);
    const canBody = new THREE.Mesh(canGeo, canMat);
    canBody.position.set(0.01, 0.05, -0.055);
    canBody.rotation.y = Math.PI * 0.85;
    const canRimGeo = new THREE.TorusGeometry(0.031, 0.003, 6, 16);
    canRimGeo.rotateX(Math.PI / 2);
    const canRim = new THREE.Mesh(canRimGeo, metalMat);
    canRim.position.set(0.01, 0.128, -0.055);
    const canTopGeo = new THREE.CylinderGeometry(0.024, 0.031, 0.022, 16);
    const canTop = new THREE.Mesh(canTopGeo, metalMat);
    canTop.position.set(0.01, 0.138, -0.055);
    const nozzleGeo = new THREE.CylinderGeometry(0.0085, 0.012, 0.018, 10);
    const nozzle = new THREE.Mesh(nozzleGeo, cuffOrangeMat);
    nozzle.position.set(0.01, 0.156, -0.055);

    // Spray mist cone
    const mistGeo = new THREE.ConeGeometry(0.095, 0.44, 12, 1, true);
    mistGeo.rotateX(-Math.PI / 2);
    this.sprayMistMat = new THREE.MeshBasicMaterial({
      color: 0xff6b00,
      transparent: true,
      opacity: 0,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.sprayMist = new THREE.Mesh(mistGeo, this.sprayMistMat);
    this.sprayMist.position.set(0.01, 0.15, -0.28);

    // The same hand closed on webbing, for when the can is stowed
    const strapHand = buildGripHand(1, 0.012, null, detail);
    this.strapHand.add(new THREE.Mesh(strapHand.glove, gloveMat), new THREE.Mesh(strapHand.pads, padMat));
    this.strapHand.position.copy(rHand.position);
    this.strapHand.position.x += 0.014;
    this.strapHand.visible = false;
    this.disposables.push(strapHand.glove, strapHand.pads);
    this.rightArm.add(this.strapHand);

    this.rightArm.add(rHand, canBody, canRim, canTop, nozzle, this.sprayMist);
    this.group.add(this.rightArm);

    // LEFT ARM: Tactical Radio Handset + GPS Wrist Computer
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.34, -0.36, -0.46);

    const lHand = buildArm(-1, 0.027, null, new THREE.Vector3(-0.015, 0.018, -0.045));

    const radioGeo = new RoundedBoxGeometry(0.056, 0.125, 0.034, 3, 0.007);
    const radio = new THREE.Mesh(radioGeo, radioMat);
    radio.position.set(-0.015, 0.04, -0.045);
    radio.rotation.z = -0.14;
    const radioKnobGeo = new THREE.CylinderGeometry(0.008, 0.008, 0.022, 8);
    const knob = new THREE.Mesh(radioKnobGeo, knuckleMat);
    knob.position.set(-0.03, 0.11, -0.045);
    const radioLedGeo = new THREE.SphereGeometry(0.004, 6, 6);
    const radioLed = new THREE.Mesh(radioLedGeo, amberLedMat);
    radioLed.position.set(-0.006, 0.095, -0.028);
    const antennaGeo = new THREE.CylinderGeometry(0.0038, 0.0065, 0.14, 8);
    const antenna = new THREE.Mesh(antennaGeo, knuckleMat);
    antenna.position.set(0.004, 0.155, -0.045);
    antenna.rotation.z = -0.14;
    const screenGeo = new THREE.PlaneGeometry(0.04, 0.032);
    const screen = new THREE.Mesh(screenGeo, screenMat);
    screen.position.set(-0.015, 0.068, -0.027);
    screen.rotation.y = Math.PI;
    screen.rotation.z = 0.14;

    // Ruggedized Garmin/ATAK style tactical GPS wrist computer
    const watchStrapGeo = new THREE.BoxGeometry(0.105, 0.024, 0.048);
    const watchCaseGeo = new THREE.BoxGeometry(0.052, 0.018, 0.048);
    const watchScreenGeo = new THREE.PlaneGeometry(0.04, 0.036);
    const watchStrap = new THREE.Mesh(watchStrapGeo, knuckleMat);
    watchStrap.position.set(-0.09, -0.034, 0.075);
    watchStrap.visible = false;
    const watchCase = new THREE.Mesh(watchCaseGeo, radioMat);
    watchCase.position.set(-0.092, 0.004, 0.072);
    watchCase.rotation.set(0.45, 0.2, 0.25);
    const watchScreen = new THREE.Mesh(watchScreenGeo, screenMat);
    watchScreen.position.set(-0.0945, 0.0131, 0.0676);
    watchScreen.rotation.copy(watchCase.rotation);
    watchScreen.rotateX(-Math.PI / 2);

    this.leftArm.add(
      lHand,
      radio,
      knob,
      radioLed,
      antenna,
      screen,
      watchStrap,
      watchCase,
      watchScreen
    );
    this.group.add(this.leftArm);
    this.held.push(rHand.children[1], rHand.children[2], canBody, canRim, canTop, nozzle, radio, knob, radioLed, antenna, screen);

    // Tactical Helmet Headlamp Spotlight attached to camera
    this.headlamp = new THREE.SpotLight(0xfff1dc, 0, 42, Math.PI / 4.1, 0.54, 1.35);
    this.headlamp.position.set(0.06, 0.1, -0.1);
    this.headlampTarget = new THREE.Object3D();
    this.headlampTarget.position.set(0, -0.1, -12);
    camera.add(this.headlamp);
    camera.add(this.headlampTarget);
    this.headlamp.target = this.headlampTarget;

    this.disposables.push(
      canGeo,
      canRimGeo,
      canTopGeo,
      nozzleGeo,
      mistGeo,
      this.sprayMistMat,
      radioGeo,
      radioKnobGeo,
      radioLedGeo,
      antennaGeo,
      screenGeo,
      watchStrapGeo,
      watchCaseGeo,
      watchScreenGeo
    );
  }

  public triggerSpray(): void {
    this.sprayTimer = 0.58;
  }

  public triggerRadio(): void {
    this.whistleTimer = 0.48;
  }

  public triggerGesture(type: 'cast' | 'fan' | 'stay' | 'recall'): void {
    this.gestureType = type;
    this.gestureTimer = 0.72;
  }

  /** Both hands work at a point given in camera space; whatever they carried is stowed meanwhile. */
  public reach(weight: number, right: THREE.Vector3, left: THREE.Vector3, tilt = 0): void {
    this.reachTilt = tilt;
    this.reachW = weight;
    this.reachR.copy(right).sub(_grip.copy(_gripR).applyAxisAngle(_x, tilt));
    this.reachL.copy(left).sub(_gripL);
  }

  public setHeadlamp(on: boolean): void {
    this.headlamp.intensity = on ? 46 : 0;
  }

  public update(dt: number, moveSpeed: number, crouching: boolean, timeSec: number, visible: boolean): void {
    this.group.visible = visible;
    if (!visible) return;

    const walkFactor = Math.min(1, moveSpeed / 4.2);
    this.bobPhase += dt * (walkFactor > 0.1 ? 8.2 : 1.8);

    const bobX = Math.cos(this.bobPhase * 0.5) * (0.008 + walkFactor * 0.018);
    const bobY = Math.sin(this.bobPhase) * (0.006 + walkFactor * 0.02);
    const crouchY = crouching ? -0.045 : 0;

    if (this.sprayTimer > 0) {
      this.sprayTimer = Math.max(0, this.sprayTimer - dt);
      const p = Math.sin((this.sprayTimer / 0.58) * Math.PI);
      this.rightArm.position.y = THREE.MathUtils.damp(this.rightArm.position.y, -0.22 + p * 0.07, 14, dt);
      this.rightArm.position.x = THREE.MathUtils.damp(this.rightArm.position.x, 0.21, 14, dt);
      this.rightArm.rotation.x = THREE.MathUtils.damp(this.rightArm.rotation.x, 0.14, 14, dt);
      this.sprayMistMat.opacity = p * 0.48;
      this.sprayMist.rotation.z = timeSec * 12;
    } else {
      this.rightArm.position.x = THREE.MathUtils.damp(this.rightArm.position.x, 0.32 + bobX, 10, dt);
      this.rightArm.position.y = THREE.MathUtils.damp(this.rightArm.position.y, -0.34 + bobY + crouchY, 10, dt);
      this.rightArm.rotation.x = THREE.MathUtils.damp(this.rightArm.rotation.x, 0, 10, dt);
      this.sprayMistMat.opacity = 0;
    }

    if (this.gestureTimer > 0) {
      this.gestureTimer = Math.max(0, this.gestureTimer - dt);
      const phase = 1 - this.gestureTimer / 0.72;
      const env = Math.sin(phase * Math.PI);
      if (this.gestureType === 'cast') {
        this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.14, 14, dt);
        this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.18 + env * 0.08, 14, dt);
        this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.62 - env * 0.12, 14, dt);
        this.leftArm.rotation.x = THREE.MathUtils.damp(this.leftArm.rotation.x, -0.25, 14, dt);
      } else if (this.gestureType === 'fan') {
        const sweep = Math.sin(phase * Math.PI * 2.5) * 0.18;
        this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.16 + sweep, 16, dt);
        this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.2 + env * 0.04, 14, dt);
        this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.58, 12, dt);
        this.leftArm.rotation.z = THREE.MathUtils.damp(this.leftArm.rotation.z, -sweep * 1.4, 16, dt);
      } else if (this.gestureType === 'stay') {
        this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.18, 14, dt);
        this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.16 + env * 0.05, 14, dt);
        this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.54, 12, dt);
        this.leftArm.rotation.x = THREE.MathUtils.damp(this.leftArm.rotation.x, 0.35, 12, dt);
      } else {
        this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.22, 14, dt);
        this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.22 + Math.sin(phase * Math.PI * 3) * 0.05, 14, dt);
        this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.42, 12, dt);
      }
    } else if (this.whistleTimer > 0) {
      this.whistleTimer = Math.max(0, this.whistleTimer - dt);
      const p = Math.sin((this.whistleTimer / 0.48) * Math.PI);
      this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.22 + p * 0.09, 14, dt);
      this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.22, 14, dt);
      this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.46, 12, dt);
      this.leftArm.rotation.set(0, 0, 0);
    } else {
      this.leftArm.position.x = THREE.MathUtils.damp(this.leftArm.position.x, -0.34 + bobX * 0.8, 10, dt);
      this.leftArm.position.y = THREE.MathUtils.damp(this.leftArm.position.y, -0.36 - bobY + crouchY, 10, dt);
      this.leftArm.position.z = THREE.MathUtils.damp(this.leftArm.position.z, -0.46, 10, dt);
      this.leftArm.rotation.set(0, 0, 0);
    }

    const w = this.reachW;
    for (const o of this.held) o.visible = w < 0.12;
    this.strapHand.visible = w >= 0.12;
    for (const o of this.upperArms) o.visible = w > 0;
    if (w > 0) {
      this.rightArm.rotation.x = THREE.MathUtils.lerp(this.rightArm.rotation.x, this.reachTilt, w);
      this.rightArm.position.lerp(this.reachR, w);
      this.leftArm.position.lerp(this.reachL, w);
      this.leftArm.rotation.set(0, 0, 0);
    }
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
