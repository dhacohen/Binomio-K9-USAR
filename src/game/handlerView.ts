import * as THREE from 'three';
import { createSprayCanTexture, createTacticalFabricTextureSet } from './textures';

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

  constructor(camera: THREE.PerspectiveCamera) {
    this.group = new THREE.Group();
    camera.add(this.group);

    const fabricSet = createTacticalFabricTextureSet(0x232930, 4, 0.22);
    const gloveSet = createTacticalFabricTextureSet(0x1f2226, 4, 0.14);
    const canTex = createSprayCanTexture(4);
    this.disposables.push(
      fabricSet.map,
      fabricSet.bumpMap,
      fabricSet.roughnessMap,
      gloveSet.map,
      gloveSet.bumpMap,
      gloveSet.roughnessMap,
      canTex
    );

    const sleeveMat = new THREE.MeshStandardMaterial({
      map: fabricSet.map,
      bumpMap: fabricSet.bumpMap,
      bumpScale: 0.035,
      roughnessMap: fabricSet.roughnessMap,
      roughness: 0.88,
      metalness: 0.04,
    });
    const cuffOrangeMat = new THREE.MeshStandardMaterial({ color: 0xe85d04, roughness: 0.62, metalness: 0.05 });
    const gloveMat = new THREE.MeshStandardMaterial({
      map: gloveSet.map,
      bumpMap: gloveSet.bumpMap,
      bumpScale: 0.04,
      roughness: 0.82,
      metalness: 0.08,
    });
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
      knuckleMat,
      canMat,
      metalMat,
      radioMat,
      screenMat,
      amberLedMat
    );

    const buildGlovedHand = (side: -1 | 1): THREE.Group => {
      const hg = new THREE.Group();
      const palmGeo = new THREE.BoxGeometry(0.072, 0.06, 0.086);
      const palm = new THREE.Mesh(palmGeo, gloveMat);
      const knuckleGeo = new THREE.BoxGeometry(0.074, 0.018, 0.024);
      const knuckle = new THREE.Mesh(knuckleGeo, knuckleMat);
      knuckle.position.set(0, 0.03, -0.022);
      const fingerGeo = new THREE.CapsuleGeometry(0.0095, 0.036, 4, 6);
      fingerGeo.rotateX(Math.PI / 2 - 0.5);
      for (let i = 0; i < 4; i++) {
        const f = new THREE.Mesh(fingerGeo, gloveMat);
        f.position.set(-0.024 + i * 0.016, -0.004, -0.048);
        hg.add(f);
      }
      const thumbGeo = new THREE.CapsuleGeometry(0.011, 0.032, 4, 6);
      thumbGeo.rotateZ(side * -0.55);
      const thumb = new THREE.Mesh(thumbGeo, gloveMat);
      thumb.position.set(side * -0.036, 0.012, -0.012);
      hg.add(palm, knuckle, thumb);
      this.disposables.push(palmGeo, knuckleGeo, fingerGeo, thumbGeo);
      return hg;
    };

    // RIGHT ARM: Labelled INSARAG Marking Paint Spray Can
    this.rightArm = new THREE.Group();
    this.rightArm.position.set(0.32, -0.34, -0.48);

    const rSleeveGeo = new THREE.CylinderGeometry(0.05, 0.064, 0.36, 14);
    rSleeveGeo.rotateX(Math.PI / 2);
    const rSleeve = new THREE.Mesh(rSleeveGeo, sleeveMat);
    rSleeve.position.set(0.05, -0.05, 0.16);
    const rCuffGeo = new THREE.CylinderGeometry(0.053, 0.053, 0.036, 14);
    rCuffGeo.rotateX(Math.PI / 2);
    const rCuff = new THREE.Mesh(rCuffGeo, cuffOrangeMat);
    rCuff.position.set(0.045, -0.04, 0.02);
    const rBandGeo = new THREE.TorusGeometry(0.054, 0.006, 6, 14);
    const rBand = new THREE.Mesh(rBandGeo, knuckleMat);
    rBand.position.set(0.045, -0.04, 0.004);

    const rHand = buildGlovedHand(1);
    rHand.position.set(0.02, -0.015, -0.04);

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

    this.rightArm.add(rSleeve, rCuff, rBand, rHand, canBody, canRim, canTop, nozzle, this.sprayMist);
    this.group.add(this.rightArm);

    // LEFT ARM: Tactical Radio Handset + GPS Wrist Computer
    this.leftArm = new THREE.Group();
    this.leftArm.position.set(-0.34, -0.36, -0.46);

    const lSleeve = new THREE.Mesh(rSleeveGeo, sleeveMat);
    lSleeve.position.set(-0.05, -0.05, 0.16);
    const lCuff = new THREE.Mesh(rCuffGeo, cuffOrangeMat);
    lCuff.position.set(-0.045, -0.04, 0.02);
    const lBand = new THREE.Mesh(rBandGeo, knuckleMat);
    lBand.position.set(-0.045, -0.04, 0.004);
    const lHand = buildGlovedHand(-1);
    lHand.position.set(-0.02, -0.01, -0.04);

    const radioGeo = new THREE.BoxGeometry(0.056, 0.125, 0.034);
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
    watchStrap.position.set(-0.042, 0.01, 0.044);
    const watchCase = new THREE.Mesh(watchCaseGeo, radioMat);
    watchCase.position.set(-0.042, 0.025, 0.044);
    const watchScreen = new THREE.Mesh(watchScreenGeo, screenMat);
    watchScreen.rotation.x = -Math.PI / 2;
    watchScreen.position.set(-0.042, 0.035, 0.044);

    this.leftArm.add(
      lSleeve,
      lCuff,
      lBand,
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

    // Tactical Helmet Headlamp Spotlight attached to camera
    this.headlamp = new THREE.SpotLight(0xfff1dc, 0, 42, Math.PI / 4.1, 0.54, 1.35);
    this.headlamp.position.set(0.06, 0.1, -0.1);
    this.headlampTarget = new THREE.Object3D();
    this.headlampTarget.position.set(0, -0.1, -12);
    camera.add(this.headlamp);
    camera.add(this.headlampTarget);
    this.headlamp.target = this.headlampTarget;

    this.disposables.push(
      rSleeveGeo,
      rCuffGeo,
      rBandGeo,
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

  public setHeadlamp(on: boolean): void {
    this.headlamp.intensity = on ? 7.2 : 0;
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
  }

  public dispose(): void {
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}
