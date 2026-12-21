import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { SARAudioEngine } from './audio';
import { BREEDS, getDeploymentZones, SCENARIOS, UI_TEXT, USAR_TEAMS, WEATHER_ORDER, WEATHERS } from './data';
import { HandlerFirstPersonRig } from './handlerView';
import { K9UnitModel } from './k9Model';
import { drawInsaragMarkingCanvas } from './textures';
import {
  BreedId,
  CameraViewMode,
  ContextualPrompt,
  GamePhase,
  HudSnapshot,
  InsaragPhase,
  K9BehaviorState,
  K9Command,
  Language,
  MissionDebrief,
  ScenarioId,
  UsarTeamLevel,
  WeatherId,
} from './types';
import { buildDisasterWorld, BuiltWorld, VictimWorldNode } from './worldBuilder';

const _vecA = new THREE.Vector3();
const _vecB = new THREE.Vector3();
const _vecC = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function normalizeDeg(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  let d = ((b - a + 180) % 360) - 180;
  if (d < -180) d += 360;
  return d;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMissionComplete: (debrief: MissionDebrief) => void;
  onContextLost: () => void;
}

export class SARGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly k9Camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly skyMat: THREE.ShaderMaterial;
  private readonly handlerRig: HandlerFirstPersonRig;
  public readonly audio: SARAudioEngine;

  private readonly maxAnisotropy: number;
  private world: BuiltWorld | null = null;
  private k9: K9UnitModel | null = null;
  private readonly raycaster = new THREE.Raycaster();
  private readonly k9CamWorldPos = new THREE.Vector3();
  private readonly k9CamLookAt = new THREE.Vector3();
  private readonly k9CamQuat = new THREE.Quaternion();
  private readonly k9CamForward = new THREE.Vector3();

  // Weather & FX particle pools
  private readonly precipPoints: THREE.Points;
  private readonly precipMat: THREE.PointsMaterial;
  private readonly precipGeo: THREE.BufferGeometry;
  private readonly precipVelocities: Float32Array;
  private readonly chalkPoints: THREE.Points;
  private readonly chalkMat: THREE.PointsMaterial;
  private readonly chalkGeo: THREE.BufferGeometry;
  private readonly chalkVel: Float32Array;
  private readonly directRing: THREE.Mesh;
  private readonly directRingMat: THREE.MeshBasicMaterial;
  private directRingTimer = 0;
  private chalkActiveTimer = 0;

  // Game configuration
  private language: Language = 'es';
  private scenarioId: ScenarioId = 'hatay';
  private breedId: BreedId = 'malinois';
  private teamLevel: UsarTeamLevel = 'heavy';
  private deploymentZoneId = 'boo';
  private weatherId: WeatherId = 'clear_dust';
  private dynamicWeather = true;
  private phase: GamePhase = 'briefing';
  private cameraMode: CameraViewMode = 'handler';
  private k9CamIr = false;
  // Incident Command acoustic support state
  private supportChargesLeft = 4;
  private acousticPingBearingDeg: number | null = null;
  private acousticPingDistM: number | null = null;
  private acousticPingTimer = 0;

  // Simulation runtime state
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = 0;
  private elapsedTotal = 0;
  private missionElapsed = 0;
  private hudEmitAccum = 0;
  private dynamicWeatherTimer = 65;

  // Player state
  private playerPos = new THREE.Vector3(0, 0, 21);
  private playerYaw = 0;
  private playerPitch = -0.05;
  private crouching = false;
  private headlampOn = false;
  private moveSpeed = 0;
  private stepAccum = 0;
  private pointerLocked = false;
  private draggingLook = false;
  private lastMouseX = 0;
  private lastMouseY = 0;
  private touchMoveX = 0;
  private touchMoveY = 0;
  private touchSprinting = false;
  private readonly keys: Record<string, boolean> = {};

  // K9 state
  private k9Pos = new THREE.Vector3(-1.3, 0, 20.4);
  private k9Yaw = 0;
  private k9Speed = 0;
  private k9State: K9BehaviorState = 'heel';
  private k9Command: K9Command = 'recall';
  private k9Target = new THREE.Vector3();
  private k9Stamina = 100;
  private k9HeatStress = 12;
  private k9Drive = 90;
  private k9Bond = 82;
  private k9ScentStrength = 0;
  private k9ActiveVictim: VictimWorldNode | null = null;
  private k9BarkTimer = 0;
  private k9BarkBurstTimer = 0;
  private k9InVoid = false;
  private k9VoidNotified = false;
  private k9SearchArcAngle = 0;
  private fanAnchorPos = new THREE.Vector3(0, 0, 21);
  private fanAnchorYaw = 0;
  private fanPhase = 0;
  private k9HydrateTimer = 0;
  private victimTapTimer = 3.5;

  // Wind & aftershock state
  private windFromDeg = 35;
  private windSpeedMs = 4.8;
  private aftershockTimer = 42;
  private aftershockActive = false;
  private aftershockDuration = 0;
  private aftershockIntensity = 0;
  private aftershocksTotal = 0;
  private aftershocksSafe = 0;
  private aftershockWasSafe = true;

  // Mission telemetry
  private falseAlerts = 0;
  private radioMsg: { text: string; tone: 'neutral' | 'alert' | 'success' | 'warning'; timer: number } | null = null;
  private briefingOrbitAngle = 0;
  private contextualPrompt: ContextualPrompt | null = null;
  private completionSent = false;
  private trainingSteps = {
    windCheck: false,
    fanSearch: false,
    directCast: false,
    k9Cam: false,
    barkOrConfirm: false,
    markInsarag: false,
    hydrate: false,
  };

  // Current interpolated weather colors
  private readonly curSkyTop = new THREE.Color();
  private readonly curSkyHorizon = new THREE.Color();
  private readonly curFogColor = new THREE.Color();
  private readonly curSunColor = new THREE.Color();
  private readonly curHemiSky = new THREE.Color();
  private readonly curHemiGround = new THREE.Color();
  private readonly tmpColor = new THREE.Color();

  constructor(container: HTMLElement, callbacks: EngineCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.audio = new SARAudioEngine();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xb7a790, 0.0155);

    // Mandatory RoomEnvironment IBL
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Cameras: Handler first-person + K9 harness-mounted wide-angle bodycam
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.12, 240);
    this.scene.add(this.camera);
    this.k9Camera = new THREE.PerspectiveCamera(86, aspect, 0.08, 160);

    // Realistic atmospheric sky dome with Sun disc, Mie scattering glow, and soft cloud strata
    const skyGeo = new THREE.SphereGeometry(180, 32, 20);
    this.skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x5c6f82) },
        bottomColor: { value: new THREE.Color(0xc2b097) },
        sunDir: { value: new THREE.Vector3(0.55, 0.42, 0.72).normalize() },
        sunColor: { value: new THREE.Color(0xffeed6) },
      },
      vertexShader: `
        varying vec3 vWorldPos;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPos = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 bottomColor;
        uniform vec3 sunDir;
        uniform vec3 sunColor;
        varying vec3 vWorldPos;
        float hash(vec2 p) {
          return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
        }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          vec2 u = f * f * (3.0 - 2.0 * f);
          return mix(
            mix(hash(i + vec2(0.0, 0.0)), hash(i + vec2(1.0, 0.0)), u.x),
            mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x),
            u.y
          );
        }
        void main() {
          vec3 d = normalize(vWorldPos);
          float h = clamp(d.y, 0.0, 1.0);
          vec3 sky = mix(bottomColor, topColor, smoothstep(0.0, 0.56, h));

          // Subtle layered overcast/cirrus clouds
          if (d.y > 0.02) {
            vec2 uv = d.xz / (d.y + 0.18) * 1.4;
            float c1 = noise(uv * 1.5);
            float c2 = noise(uv * 3.1 + 4.2);
            float clouds = smoothstep(0.38, 0.85, c1 * 0.65 + c2 * 0.35) * smoothstep(0.02, 0.25, d.y);
            sky = mix(sky, mix(bottomColor, vec3(0.95, 0.96, 0.98), 0.35), clouds * 0.32);
          }

          // Mie solar scattering & soft disc
          float sunDot = max(dot(d, normalize(sunDir)), 0.0);
          sky += sunColor * pow(sunDot, 10.0) * 0.22;
          sky += sunColor * smoothstep(0.9965, 0.9992, sunDot) * 0.85;

          gl_FragColor = vec4(sky, 1.0);
        }
      `,
    });
    const skyDome = new THREE.Mesh(skyGeo, this.skyMat);
    this.scene.add(skyDome);

    // 3-Point Warm/Cool Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0xd9cdb8, 0x4b4238, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffdfba, 2.55);
    this.sunLight.position.set(28, 36, 22);
    this.sunLight.castShadow = !this.isSoftwareGl;
    this.sunLight.shadow.mapSize.width = 2048;
    this.sunLight.shadow.mapSize.height = 2048;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 110;
    this.sunLight.shadow.camera.left = -36;
    this.sunLight.shadow.camera.right = 36;
    this.sunLight.shadow.camera.top = 36;
    this.sunLight.shadow.camera.bottom = -36;
    this.sunLight.shadow.bias = -0.0005;
    this.sunLight.shadow.normalBias = 0.03;
    this.sunLight.shadow.radius = 3;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xa3bfd9, 0.55);
    this.rimLight.position.set(-24, 18, -28);
    this.scene.add(this.rimLight);

    // First-person handler rig attached to camera
    this.handlerRig = new HandlerFirstPersonRig(this.camera);

    // Dynamic weather precipitation pool (rain / snow / dust)
    const pCount = 900;
    const pPositions = new Float32Array(pCount * 3);
    this.precipVelocities = new Float32Array(pCount);
    for (let i = 0; i < pCount; i++) {
      pPositions[i * 3] = (Math.random() - 0.5) * 44;
      pPositions[i * 3 + 1] = Math.random() * 20;
      pPositions[i * 3 + 2] = (Math.random() - 0.5) * 44;
      this.precipVelocities[i] = 0.7 + Math.random() * 0.6;
    }
    this.precipGeo = new THREE.BufferGeometry();
    this.precipGeo.setAttribute('position', new THREE.BufferAttribute(pPositions, 3));
    this.precipMat = new THREE.PointsMaterial({
      color: 0xd8dee4,
      size: 0.14,
      transparent: true,
      opacity: 0.45,
      depthWrite: false,
    });
    this.precipPoints = new THREE.Points(this.precipGeo, this.precipMat);
    this.precipPoints.frustumCulled = false;
    this.scene.add(this.precipPoints);

    // Tactical wind-check chalk puff particle pool
    const cCount = 90;
    const cPositions = new Float32Array(cCount * 3);
    this.chalkVel = new Float32Array(cCount * 3);
    this.chalkGeo = new THREE.BufferGeometry();
    this.chalkGeo.setAttribute('position', new THREE.BufferAttribute(cPositions, 3));
    this.chalkMat = new THREE.PointsMaterial({
      color: 0xffedd5,
      size: 0.34,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    this.chalkPoints = new THREE.Points(this.chalkGeo, this.chalkMat);
    this.chalkPoints.frustumCulled = false;
    this.scene.add(this.chalkPoints);

    // Tactical ground target reticle for [2] Direct cast command
    const ringGeo = new THREE.RingGeometry(0.45, 0.62, 24);
    ringGeo.rotateX(-Math.PI / 2);
    this.directRingMat = new THREE.MeshBasicMaterial({
      color: 0xe85d04,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    this.directRing = new THREE.Mesh(ringGeo, this.directRingMat);
    this.scene.add(this.directRing);

    // Build initial world & K9 unit
    this.rebuildWorld();
    this.rebuildK9();
    this.applyWeatherImmediate(this.weatherId);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.bindEvents();
    this.lastTimeMs = performance.now();
    this.loop();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    document.addEventListener('pointerlockchange', this.onPointerLockChange);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
  }

  private readonly onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.k9Camera.aspect = w / h;
    this.k9Camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private readonly onContextLost = (e: Event): void => {
    e.preventDefault();
    this.callbacks.onContextLost();
  };

  private readonly onPointerLockChange = (): void => {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
  };

  private readonly onPointerDown = (e: PointerEvent): void => {
    this.audio.unlock();
    if (this.phase !== 'playing') return;
    // Touch look is handled by multi-touch controls so mobile browsers never trigger pointer lock errors
    if (e.pointerType === 'touch') return;
    this.draggingLook = true;
    this.lastMouseX = e.clientX;
    this.lastMouseY = e.clientY;
    // Try pointer lock smoothly; drag fallback guarantees look works in sandboxed iframes too
    if (!this.pointerLocked && document.pointerLockElement !== this.renderer.domElement) {
      try {
        this.renderer.domElement.requestPointerLock?.();
      } catch {
        // Fallback drag handles it
      }
    }
  };

  private readonly onPointerMove = (e: PointerEvent): void => {
    if (this.phase !== 'playing') return;
    const sens = 0.0022;
    if (this.pointerLocked) {
      this.playerYaw -= e.movementX * sens;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - e.movementY * sens, -1.15, 1.15);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.playerYaw -= dx * sens * 1.45;
      this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens * 1.45, -1.15, 1.15);
    }
  };

  private readonly onPointerUp = (): void => {
    this.draggingLook = false;
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    this.keys[e.code] = true;
    if (this.phase !== 'playing') {
      if (e.code === 'Escape' && this.phase === 'paused') {
        this.setPaused(false);
      }
      return;
    }

    this.audio.unlock();
    switch (e.code) {
      case 'Digit1':
        this.issueCommand('search');
        break;
      case 'Digit2':
        this.issueCommand('direct');
        break;
      case 'KeyQ':
      case 'Digit7':
        this.issueCommand('fan_search');
        break;
      case 'Digit3':
        this.issueCommand('recall');
        break;
      case 'Digit4':
        this.issueCommand('stay');
        break;
      case 'KeyB':
        this.issueCommand('bark');
        break;
      case 'Digit5':
      case 'KeyX':
        this.issueCommand('confirm');
        break;
      case 'Digit6':
        this.issueCommand('hydrate');
        break;
      case 'KeyT':
        this.toggleCameraMode();
        break;
      case 'KeyN':
        if (this.cameraMode === 'k9_cam') this.toggleK9CamIr();
        break;
      case 'KeyC':
        this.crouching = !this.crouching;
        break;
      case 'KeyF':
        this.toggleHeadlamp();
        break;
      case 'KeyG':
        this.triggerWindCheck();
        break;
      case 'KeyM':
        this.tryMarkNearbyVoid();
        break;
      case 'KeyV':
        this.cycleWeather();
        break;
      case 'KeyR':
        this.triggerIcsSupport();
        break;
      case 'KeyP':
        this.setPaused(true);
        break;
    }
  };

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    this.keys[e.code] = false;
  };

  private rebuildWorld(): void {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
      this.world = null;
    }
    const scenario = SCENARIOS[this.scenarioId];
    this.world = buildDisasterWorld(scenario, this.maxAnisotropy, this.teamLevel);
    this.scene.add(this.world.group);
    this.resetPositions();
  }

  private rebuildK9(): void {
    if (this.k9) {
      this.scene.remove(this.k9.root);
      this.k9.dispose();
      this.k9 = null;
    }
    const scenario = SCENARIOS[this.scenarioId];
    const breed = BREEDS[this.breedId];
    this.k9 = new K9UnitModel(breed, scenario.teamCode, this.maxAnisotropy);
    this.scene.add(this.k9.root);
    this.placeK9OnGround(this.k9Pos.x, this.k9Pos.z);
  }

  private resetPositions(): void {
    const scenario = SCENARIOS[this.scenarioId];
    const zones = getDeploymentZones(scenario);
    const zone = zones.find((z) => z.id === this.deploymentZoneId) ?? zones[0];
    this.deploymentZoneId = zone.id;
    const [sx, , sz] = zone.position;
    this.playerPos.set(sx, this.world?.groundHeightAt(sx, sz) ?? 0, sz);
    this.playerYaw = zone.yaw;
    this.playerPitch = -0.04;
    this.crouching = false;

    const sinY = Math.sin(zone.yaw);
    const cosY = Math.cos(zone.yaw);
    this.k9Pos.set(sx - cosY * 1.35 - sinY * 0.7, 0, sz + sinY * 1.35 - cosY * 0.7);
    this.k9Yaw = zone.yaw;
    this.k9State = 'heel';
    this.k9Command = 'recall';
    this.k9ActiveVictim = null;
    this.k9Stamina = 100;
    this.k9HeatStress = 12;
    this.k9Drive = 92;
    this.k9Bond = 82;
    this.k9ScentStrength = 0;
    this.k9HydrateTimer = 0;
    this.k9InVoid = false;
    this.k9VoidNotified = false;
    this.k9BarkBurstTimer = 0;
    this.cameraMode = 'handler';
    this.k9CamIr = false;
    this.k9?.setHarnessCamActive(false, false);
    this.placeK9OnGround(this.k9Pos.x, this.k9Pos.z);

    this.windFromDeg = scenario.windBaseDeg;
    this.windSpeedMs = scenario.windBaseSpeed;
    this.missionElapsed = 0;
    this.falseAlerts = 0;
    this.completionSent = false;
    this.aftershockActive = false;
    this.aftershockIntensity = 0;
    this.aftershocksTotal = 0;
    this.aftershocksSafe = 0;
    this.aftershockTimer = 38 + Math.random() * 20;
    this.supportChargesLeft = USAR_TEAMS[this.teamLevel].supportCharges;
    this.acousticPingBearingDeg = null;
    this.acousticPingDistM = null;
    this.acousticPingTimer = 0;
    this.trainingSteps = {
      windCheck: false,
      fanSearch: false,
      directCast: false,
      k9Cam: false,
      barkOrConfirm: false,
      markInsarag: false,
      hydrate: false,
    };
  }

  private placeK9OnGround(x: number, z: number): void {
    if (!this.k9 || !this.world) return;
    const gy = this.world.groundHeightAt(x, z);
    this.k9Pos.set(x, gy, z);
    this.k9.root.position.set(x, gy, z);
    this.k9.root.rotation.y = this.k9Yaw;
  }

  private applyWeatherImmediate(id: WeatherId): void {
    const w = WEATHERS[id];
    this.curSkyTop.setHex(w.skyTop);
    this.curSkyHorizon.setHex(w.skyHorizon);
    this.curFogColor.setHex(w.fogColor);
    this.curSunColor.setHex(w.sunColor);
    this.curHemiSky.setHex(w.hemiSky);
    this.curHemiGround.setHex(w.hemiGround);
    this.headlampOn = w.nightMode;
    this.handlerRig.setHeadlamp(this.headlampOn);
  }

  // ---- Public Control API ----

  public setLanguage(lang: Language): void {
    this.language = lang;
    this.emitHud();
  }

  public setScenario(id: ScenarioId): void {
    if (this.scenarioId === id) return;
    this.scenarioId = id;
    const sc = SCENARIOS[id];
    this.weatherId = sc.defaultWeather;
    this.teamLevel = sc.recommendedTeamLevel;
    this.deploymentZoneId = getDeploymentZones(sc)[0].id;
    this.applyWeatherImmediate(this.weatherId);
    this.rebuildWorld();
    this.rebuildK9();
    this.emitHud();
  }

  public setBreed(id: BreedId): void {
    if (this.breedId === id) return;
    this.breedId = id;
    this.rebuildK9();
    this.emitHud();
  }

  public setTeamLevel(level: UsarTeamLevel): void {
    if (this.teamLevel === level) return;
    this.teamLevel = level;
    this.rebuildWorld();
    this.rebuildK9();
    this.emitHud();
  }

  public setDeploymentZone(zoneId: string): void {
    if (this.deploymentZoneId === zoneId) return;
    this.deploymentZoneId = zoneId;
    this.resetPositions();
    this.emitHud();
  }

  public triggerIcsSupport(): void {
    if (this.phase !== 'playing' || !this.world) return;
    this.audio.unlock();
    const txt = UI_TEXT[this.language];
    if (this.supportChargesLeft <= 0) {
      this.audio.playRadioConfirm(false);
      this.showRadio(txt.msgSupportEmpty, 'warning', 3.0);
      this.emitHud();
      return;
    }
    this.supportChargesLeft -= 1;
    this.handlerRig.triggerRadio();
    const maxR = USAR_TEAMS[this.teamLevel].acousticRangeM;
    const nearest = this.findNearestVictimNode(maxR, (v) => v.spec.isLive && !v.confirmed);
    if (nearest) {
      const dx = nearest.spec.position[0] - this.playerPos.x;
      const dz = nearest.spec.position[2] - this.playerPos.z;
      this.acousticPingBearingDeg = Math.round(normalizeDeg(THREE.MathUtils.radToDeg(Math.atan2(dx, -dz))));
      this.acousticPingDistM = Math.round(Math.hypot(dx, dz));
      this.acousticPingTimer = 11.0;
      this.audio.playRadioConfirm(true);
      this.showRadio(
        `${txt.msgSupportAcousticHit} (${this.acousticPingBearingDeg}° · ${this.acousticPingDistM}m)`,
        'alert',
        5.0
      );
    } else {
      this.acousticPingBearingDeg = null;
      this.acousticPingDistM = null;
      this.acousticPingTimer = 0;
      this.audio.playRadioConfirm(false);
      this.showRadio(txt.msgSupportAcousticClear, 'neutral', 3.4);
    }
    this.emitHud();
  }

  public setWeather(id: WeatherId): void {
    this.weatherId = id;
    if (WEATHERS[id].nightMode && !this.headlampOn) {
      this.headlampOn = true;
      this.handlerRig.setHeadlamp(true);
    }
    this.emitHud();
  }

  public setDynamicWeather(enabled: boolean): void {
    this.dynamicWeather = enabled;
    this.emitHud();
  }

  public cycleWeather(): void {
    const idx = WEATHER_ORDER.indexOf(this.weatherId);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.setWeather(next);
  }

  public toggleHeadlamp(): void {
    this.headlampOn = !this.headlampOn;
    this.handlerRig.setHeadlamp(this.headlampOn);
    this.audio.playRadioConfirm(this.headlampOn);
    this.emitHud();
  }

  public setVirtualMove(strafe: number, forward: number): void {
    this.touchMoveX = THREE.MathUtils.clamp(strafe, -1, 1);
    this.touchMoveY = THREE.MathUtils.clamp(forward, -1, 1);
  }

  public setTouchSprint(sprinting: boolean): void {
    this.touchSprinting = sprinting;
  }

  public rotateLookBy(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    const sens = 0.0046;
    this.playerYaw -= dx * sens;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy * sens, -1.15, 1.15);
  }

  public toggleCrouch(): void {
    this.crouching = !this.crouching;
    this.audio.playRadioConfirm(this.crouching);
    this.emitHud();
  }

  public triggerContextAction(): void {
    this.audio.unlock();
    if (this.contextualPrompt?.action === 'mark') {
      this.tryMarkNearbyVoid();
    } else {
      this.issueCommand('confirm');
    }
  }

  public toggleCameraMode(): void {
    if (this.phase !== 'playing' || !this.k9) return;
    this.cameraMode = this.cameraMode === 'handler' ? 'k9_cam' : 'handler';
    const isK9 = this.cameraMode === 'k9_cam';
    if (isK9) this.trainingSteps.k9Cam = true;
    this.k9.setHarnessCamActive(isK9, this.k9CamIr);
    this.audio.playRadioConfirm(isK9);
    const txt = UI_TEXT[this.language];
    this.showRadio(isK9 ? txt.msgK9CamOn : txt.msgK9CamOff, 'neutral', 3.0);
    if (isK9 && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public toggleK9CamIr(): void {
    this.k9CamIr = !this.k9CamIr;
    this.k9?.setHarnessCamActive(this.cameraMode === 'k9_cam', this.k9CamIr);
    this.audio.playRadioConfirm(this.k9CamIr);
    this.emitHud();
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
  }

  public startMission(): void {
    this.audio.unlock();
    this.rebuildWorld();
    this.rebuildK9();
    this.applyWeatherImmediate(this.weatherId);
    this.phase = 'playing';
    this.showRadio(UI_TEXT[this.language].msgSearch, 'neutral', 4.0);
    // Start dog at heel ready for handler command
    this.k9Command = 'recall';
    this.k9State = 'heel';
    this.emitHud();
  }

  public setPaused(paused: boolean): void {
    if (this.phase !== 'playing' && this.phase !== 'paused') return;
    this.phase = paused ? 'paused' : 'playing';
    if (paused && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public returnToBriefing(): void {
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.phase = 'briefing';
    this.resetPositions();
    this.emitHud();
  }

  public issueCommand(cmd: K9Command): void {
    if (this.phase !== 'playing' || !this.world || !this.k9) return;
    this.audio.unlock();
    this.handlerRig.triggerRadio();
    const txt = UI_TEXT[this.language];

    if (cmd === 'search') {
      this.k9Command = 'search';
      this.k9State = 'searching';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('cast');
      this.audio.playWhistleCommand('single');
      this.showRadio(txt.msgSearch, 'neutral', 3.5);
    } else if (cmd === 'fan_search') {
      this.trainingSteps.fanSearch = true;
      this.k9Command = 'fan_search';
      this.k9State = 'fan_searching';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.fanAnchorPos.copy(this.playerPos);
      this.fanAnchorYaw = this.playerYaw;
      this.fanPhase = 0;
      this.handlerRig.triggerGesture('fan');
      this.audio.playWhistleCommand('double');
      this.showRadio(txt.msgFanSearch, 'neutral', 3.6);
    } else if (cmd === 'direct') {
      this.trainingSteps.directCast = true;
      this.k9Command = 'direct';
      this.k9State = 'directed';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('cast');
      // Raycast center crosshair forward onto ground/rubble
      this.raycaster.setFromCamera(_vecC.set(0, 0, 0) as unknown as THREE.Vector2, this.camera);
      const planeY = this.playerPos.y;
      const dir = this.raycaster.ray.direction;
      const origin = this.raycaster.ray.origin;
      let tx = origin.x + dir.x * 16;
      let tz = origin.z + dir.z * 16;
      if (dir.y < -0.05) {
        const t = THREE.MathUtils.clamp((planeY - origin.y) / dir.y, 4, 30);
        tx = origin.x + dir.x * t;
        tz = origin.z + dir.z * t;
      }
      const r = Math.hypot(tx, tz);
      const maxR = SCENARIOS[this.scenarioId].playRadius - 2;
      if (r > maxR) {
        tx *= maxR / r;
        tz *= maxR / r;
      }
      this.k9Target.set(tx, this.world.groundHeightAt(tx, tz), tz);
      this.directRing.position.set(tx, this.k9Target.y + 0.12, tz);
      this.directRingTimer = 3.2;
      this.audio.playWhistleCommand('double');
      this.showRadio(txt.msgDirect, 'neutral', 3.0);
    } else if (cmd === 'recall') {
      this.k9Command = 'recall';
      this.k9State = 'heel';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('recall');
      this.audio.playWhistleCommand('recall');
      this.showRadio(txt.msgRecall, 'neutral', 3.0);
    } else if (cmd === 'stay') {
      this.k9Command = 'stay';
      this.k9State = this.aftershockActive ? 'aftershock_down' : 'staying';
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('stay');
      this.audio.playWhistleCommand('stay');
      this.showRadio(txt.msgStay, 'neutral', 2.8);
    } else if (cmd === 'bark') {
      this.trainingSteps.barkOrConfirm = true;
      this.k9BarkBurstTimer = 1.1;
      const dist = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
      this.audio.playDogBark(dist, true);
      const scent = this.evaluateScentAt(this.k9Pos.x, this.k9Pos.z);
      if (scent.victim && scent.victim.spec.isLive && scent.strength > 0.35) {
        this.k9ActiveVictim = scent.victim;
        this.k9State = 'alerting';
        scent.victim.beaconLight.visible = true;
        this.showRadio(txt.msgDogAlert, 'alert', 4.5);
      } else {
        this.showRadio(txt.msgBark, 'neutral', 2.8);
      }
    } else if (cmd === 'hydrate') {
      this.trainingSteps.hydrate = true;
      this.k9Command = 'hydrate';
      this.k9State = 'hydrating';
      this.k9HydrateTimer = 3.6;
      const teamBonus = USAR_TEAMS[this.teamLevel].hydrateBonus;
      this.k9Stamina = Math.min(100, this.k9Stamina + teamBonus);
      this.k9HeatStress = Math.max(4, this.k9HeatStress - (teamBonus + 8));
      this.k9Drive = Math.min(100, this.k9Drive + 14);
      this.k9Bond = Math.min(100, this.k9Bond + 5);
      this.audio.playRadioConfirm(true);
      this.showRadio(txt.msgHydrate, 'success', 3.2);
    } else if (cmd === 'confirm') {
      this.handleConfirmAction();
    }
    this.emitHud();
  }

  public tryMarkNearbyVoid(): void {
    if (this.phase !== 'playing' || !this.world) return;
    const node = this.findNearestVictimNode(7.0, (v) => !v.marked);
    if (!node) return;
    const txt = UI_TEXT[this.language];

    node.marked = true;
    this.trainingSteps.markInsarag = true;
    const scenario = SCENARIOS[this.scenarioId];
    drawInsaragMarkingCanvas(
      node.markingCanvas,
      scenario.teamCode,
      node.spec.voidLabel,
      node.spec.isLive ? 'confirmed' : 'cleared',
      node.spec.isLive,
      node.spec.depthMeters
    );
    node.markingTexture.needsUpdate = true;
    node.beaconLight.visible = true;
    node.beaconMat.color.setHex(node.spec.isLive ? 0x22c55e : 0xeab308);
    node.beaconMat.emissive.setHex(node.spec.isLive ? 0x16a34a : 0xca8a04);
    node.beaconMat.emissiveIntensity = 1.0;

    if (node.spec.isLive && !node.confirmed) {
      node.confirmed = true;
      this.k9Bond = Math.min(100, this.k9Bond + 4);
    } else if (!node.spec.isLive && !node.dismissed) {
      node.dismissed = true;
    }

    this.handlerRig.triggerSpray();
    this.audio.playSprayPaint();
    this.showRadio(txt.msgMarked, 'success', 3.4);
    this.checkMissionCompletion();
    this.emitHud();
  }

  private handleConfirmAction(): void {
    if (!this.world) return;
    const txt = UI_TEXT[this.language];

    // Prefer the node the dog is actively alerting/inspecting, or nearest within 6.5m
    const node = this.k9ActiveVictim ?? this.findNearestVictimNode(6.5, (v) => !v.confirmed && !v.dismissed);
    if (!node) return;

    if (node.spec.isLive) {
      if (!node.confirmed) {
        node.confirmed = true;
        this.trainingSteps.barkOrConfirm = true;
        node.beaconLight.visible = true;
        node.beaconMat.color.setHex(0xff5f00);
        node.beaconMat.emissive.setHex(0xff5500);
        node.beaconMat.emissiveIntensity = 1.2;
        this.k9Drive = Math.min(100, this.k9Drive + 12);
        this.k9Bond = Math.min(100, this.k9Bond + 6);
        this.audio.playRadioConfirm(true);
        this.showRadio(txt.msgConfirmed, 'success', 4.0);
        // Dog returns briefly to ready search after reward
        if (this.k9Command !== 'stay') {
          this.k9State = 'heel';
          this.k9Command = 'recall';
          this.k9ActiveVictim = null;
        }
        this.checkMissionCompletion();
      }
    } else {
      // False scent pocket
      if (this.k9State === 'false_interest') {
        node.dismissed = true;
        this.k9Bond = Math.min(100, this.k9Bond + 3);
        this.audio.playRadioConfirm(true);
        this.showRadio(txt.msgDismissed, 'neutral', 3.6);
      } else {
        this.falseAlerts += 1;
        node.dismissed = true;
        this.audio.playRadioConfirm(false);
        this.showRadio(txt.msgFalseAlert, 'warning', 4.0);
      }
      this.k9ActiveVictim = null;
      this.k9State = 'searching';
    }
  }

  public triggerWindCheck(): void {
    if (this.phase !== 'playing') return;
    this.trainingSteps.windCheck = true;
    this.audio.unlock();
    this.audio.playWindPuff();
    this.chalkActiveTimer = 4.2;

    const posAttr = this.chalkGeo.attributes.position as THREE.BufferAttribute;
    // Release tracer powder puff just in front of handler
    const fwdX = -Math.sin(this.playerYaw);
    const fwdZ = -Math.cos(this.playerYaw);
    const originX = this.playerPos.x + fwdX * 1.4;
    const originY = this.playerPos.y + (this.crouching ? 1.0 : 1.5);
    const originZ = this.playerPos.z + fwdZ * 1.4;

    // Wind blows TOWARD = windFromDeg + 180
    const towardRad = THREE.MathUtils.degToRad(this.windFromDeg + 180);
    const wx = Math.sin(towardRad) * this.windSpeedMs;
    const wz = -Math.cos(towardRad) * this.windSpeedMs;

    for (let i = 0; i < posAttr.count; i++) {
      posAttr.setXYZ(
        i,
        originX + (Math.random() - 0.5) * 0.4,
        originY + (Math.random() - 0.5) * 0.35,
        originZ + (Math.random() - 0.5) * 0.4
      );
      this.chalkVel[i * 3] = wx * (0.45 + Math.random() * 0.55) + (Math.random() - 0.5) * 0.9;
      this.chalkVel[i * 3 + 1] = 0.2 + Math.random() * 0.45;
      this.chalkVel[i * 3 + 2] = wz * (0.45 + Math.random() * 0.55) + (Math.random() - 0.5) * 0.9;
    }
    posAttr.needsUpdate = true;
    this.showRadio(UI_TEXT[this.language].msgWindCheck, 'neutral', 3.0);
  }

  private findNearestVictimNode(
    maxDist: number,
    predicate: (n: VictimWorldNode) => boolean
  ): VictimWorldNode | null {
    if (!this.world) return null;
    let best: VictimWorldNode | null = null;
    let bestD = maxDist;
    for (const node of this.world.victimNodes) {
      if (!predicate(node)) continue;
      const d = Math.hypot(node.spec.position[0] - this.playerPos.x, node.spec.position[2] - this.playerPos.z);
      if (d < bestD) {
        bestD = d;
        best = node;
      }
    }
    return best;
  }

  private checkMissionCompletion(): void {
    if (!this.world || this.completionSent) return;
    const liveNodes = this.world.victimNodes.filter((v) => v.spec.isLive);
    const allConfirmed = liveNodes.every((v) => v.confirmed);
    const allMarked = liveNodes.every((v) => v.marked);
    if (allConfirmed && allMarked) {
      this.completionSent = true;
      this.phase = 'debrief';
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.showRadio(UI_TEXT[this.language].msgMissionComplete, 'success', 5.0);

      const welfareScore = Math.round(
        THREE.MathUtils.clamp((this.k9Stamina * 0.4 + (100 - this.k9HeatStress) * 0.4 + this.k9Bond * 0.2), 20, 100)
      );
      const timeBonus = Math.max(0, 100 - Math.max(0, this.missionElapsed - 110) * 0.35);
      const falsePenalty = this.falseAlerts * 12;
      const aftershockBonus =
        this.aftershocksTotal > 0 ? (this.aftershocksSafe / this.aftershocksTotal) * 15 : 15;
      const overall = Math.round(
        THREE.MathUtils.clamp(welfareScore * 0.38 + timeBonus * 0.25 + aftershockBonus + 22 - falsePenalty, 30, 100)
      );
      const grade: MissionDebrief['grade'] =
        overall >= 90 ? 'A+' : overall >= 78 ? 'A' : overall >= 62 ? 'B' : 'C';

      const debrief: MissionDebrief = {
        scenarioId: this.scenarioId,
        breedId: this.breedId,
        teamLevel: this.teamLevel,
        weatherId: this.weatherId,
        victimsConfirmed: liveNodes.length,
        victimsTotal: liveNodes.length,
        markingsPainted: this.world.victimNodes.filter((v) => v.marked).length,
        falseAlerts: this.falseAlerts,
        aftershocksSurvivedSafely: this.aftershocksSafe,
        aftershocksTotal: this.aftershocksTotal,
        elapsedSec: Math.round(this.missionElapsed),
        k9WelfareScore: welfareScore,
        overallScore: overall,
        grade,
        completedAt: new Date().toISOString(),
      };
      this.callbacks.onMissionComplete(debrief);
      this.emitHud();
    }
  }

  private showRadio(text: string, tone: 'neutral' | 'alert' | 'success' | 'warning', duration: number): void {
    this.radioMsg = { text, tone, timer: duration };
  }

  /**
   * Computes realistic downwind scent intensity at world point (x, z)
   * factoring in live wind direction, weather, and dog breed olfactory range.
   */
  private evaluateScentAt(x: number, z: number): { strength: number; victim: VictimWorldNode | null } {
    if (!this.world) return { strength: 0, victim: null };
    const weather = WEATHERS[this.weatherId];
    const breed = BREEDS[this.breedId];
    const rangeBase = (10.5 + (breed.stats.scentRange / 100) * 11.5) * weather.scentRangeFactor;

    // Wind blows TOWARD vector
    const towardRad = THREE.MathUtils.degToRad(this.windFromDeg + 180);
    const wx = Math.sin(towardRad);
    const wz = -Math.cos(towardRad);

    let bestStrength = 0;
    let bestNode: VictimWorldNode | null = null;

    for (const node of this.world.victimNodes) {
      if (node.confirmed || node.dismissed) continue;
      const dx = x - node.spec.position[0];
      const dz = z - node.spec.position[2];
      const dist = Math.hypot(dx, dz);
      const effectiveRange = node.spec.isLive ? rangeBase : rangeBase * 0.48;
      if (dist > effectiveRange) continue;

      if (dist < 2.2) {
        const s = node.spec.isLive ? 1.0 : 0.65;
        if (s > bestStrength) {
          bestStrength = s;
          bestNode = node;
        }
        continue;
      }

      // Check alignment downwind of victim
      const inv = 1 / dist;
      const dot = (dx * inv) * wx + (dz * inv) * wz; // 1 = directly downwind
      const coneBoost = THREE.MathUtils.smoothstep(dot, -0.35, 0.92);
      const distFalloff = 1 - dist / effectiveRange;
      const s = distFalloff * (0.28 + 0.72 * coneBoost) * (node.spec.isLive ? 1.0 : 0.62);
      if (s > bestStrength) {
        bestStrength = s;
        bestNode = node;
      }
    }
    return { strength: Math.min(1, bestStrength), victim: bestNode };
  }

  private resolveCollisions(pos: THREE.Vector3, radius: number, isDog = false): void {
    if (!this.world) return;
    for (const c of this.world.colliders) {
      if (isDog && c.humanOnly) continue; // Dogs can crawl inside low collapsed voids!
      const closestX = THREE.MathUtils.clamp(pos.x, c.minX, c.maxX);
      const closestZ = THREE.MathUtils.clamp(pos.z, c.minZ, c.maxZ);
      const dx = pos.x - closestX;
      const dz = pos.z - closestZ;
      const dSq = dx * dx + dz * dz;
      if (dSq < radius * radius) {
        const d = Math.sqrt(dSq);
        if (d > 0.0001) {
          pos.x = closestX + (dx / d) * radius;
          pos.z = closestZ + (dz / d) * radius;
        } else {
          pos.z = c.maxZ + radius;
        }
      }
    }

    const maxR = SCENARIOS[this.scenarioId].playRadius - 1.5;
    const r = Math.hypot(pos.x, pos.z);
    if (r > maxR) {
      pos.x *= maxR / r;
      pos.z *= maxR / r;
    }
  }

  private updateWeatherVisuals(dt: number): void {
    const w = WEATHERS[this.weatherId];
    // Smooth color & density transitions
    const lerpSpeed = Math.min(1, dt * 1.4);
    this.curSkyTop.lerp(this.tmpColor.setHex(w.skyTop), lerpSpeed);
    this.curSkyHorizon.lerp(this.tmpColor.setHex(w.skyHorizon), lerpSpeed);
    this.curFogColor.lerp(this.tmpColor.setHex(w.fogColor), lerpSpeed);
    this.curSunColor.lerp(this.tmpColor.setHex(w.sunColor), lerpSpeed);
    this.curHemiSky.lerp(this.tmpColor.setHex(w.hemiSky), lerpSpeed);
    this.curHemiGround.lerp(this.tmpColor.setHex(w.hemiGround), lerpSpeed);

    this.skyMat.uniforms.topColor.value.copy(this.curSkyTop);
    this.skyMat.uniforms.bottomColor.value.copy(this.curSkyHorizon);
    this.skyMat.uniforms.sunColor.value.copy(this.curSunColor);
    const fog = this.scene.fog as THREE.FogExp2;
    fog.color.copy(this.curFogColor);
    fog.density = THREE.MathUtils.damp(fog.density, w.fogDensity, 1.4, dt);

    this.sunLight.color.copy(this.curSunColor);
    this.sunLight.intensity = THREE.MathUtils.damp(this.sunLight.intensity, w.sunIntensity, 1.4, dt);
    this.hemiLight.color.copy(this.curHemiSky);
    this.hemiLight.groundColor.copy(this.curHemiGround);
    this.hemiLight.intensity = THREE.MathUtils.damp(this.hemiLight.intensity, w.hemiIntensity, 1.4, dt);
    this.renderer.toneMappingExposure = THREE.MathUtils.damp(this.renderer.toneMappingExposure, w.exposure, 1.4, dt);

    // Subtle wind drift
    const scenario = SCENARIOS[this.scenarioId];
    this.windFromDeg = normalizeDeg(scenario.windBaseDeg + Math.sin(this.elapsedTotal * 0.08) * 28);
    this.windSpeedMs = scenario.windBaseSpeed * w.windSpeedFactor * (0.86 + Math.sin(this.elapsedTotal * 0.21) * 0.16);

    // Dynamic weather cycle during active mission
    if (this.phase === 'playing' && this.dynamicWeather) {
      this.dynamicWeatherTimer -= dt;
      if (this.dynamicWeatherTimer <= 0) {
        this.dynamicWeatherTimer = 68;
        this.cycleWeather();
      }
    }

    // Precipitation particles anchored around camera
    const posAttr = this.precipGeo.attributes.position as THREE.BufferAttribute;
    const isRain = w.precipitation === 'rain';
    const isSnow = w.precipitation === 'snow';
    const isDust = w.precipitation === 'dust';
    this.precipPoints.visible = isRain || isSnow || isDust;

    if (this.precipPoints.visible) {
      this.precipMat.color.setHex(isRain ? 0xcad6e2 : isSnow ? 0xf1f5f9 : 0xd6c3a5);
      this.precipMat.size = isRain ? 0.14 : isSnow ? 0.19 : 0.16;
      this.precipMat.opacity = isRain ? 0.55 : isSnow ? 0.72 : 0.34;
      const towardRad = THREE.MathUtils.degToRad(this.windFromDeg + 180);
      const wx = Math.sin(towardRad) * this.windSpeedMs * 0.45;
      const wz = -Math.cos(towardRad) * this.windSpeedMs * 0.45;
      const fallRate = isRain ? 18 : isSnow ? 2.4 : 0.55;

      for (let i = 0; i < posAttr.count; i++) {
        let px = posAttr.getX(i);
        let py = posAttr.getY(i);
        let pz = posAttr.getZ(i);
        const vm = this.precipVelocities[i];
        px += wx * vm * dt;
        py -= fallRate * vm * dt;
        pz += wz * vm * dt;

        // Keep volume wrapped near camera
        if (py < 0) py += 20;
        if (px - this.camera.position.x > 22) px -= 44;
        if (px - this.camera.position.x < -22) px += 44;
        if (pz - this.camera.position.z > 22) pz -= 44;
        if (pz - this.camera.position.z < -22) pz += 44;
        posAttr.setXYZ(i, px, py, pz);
      }
      posAttr.needsUpdate = true;
    }

    // Chalk wind puff update
    if (this.chalkActiveTimer > 0) {
      this.chalkActiveTimer = Math.max(0, this.chalkActiveTimer - dt);
      this.chalkMat.opacity = Math.min(0.68, this.chalkActiveTimer / 1.4);
      const cPos = this.chalkGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < cPos.count; i++) {
        cPos.setXYZ(
          i,
          cPos.getX(i) + this.chalkVel[i * 3] * dt,
          cPos.getY(i) + this.chalkVel[i * 3 + 1] * dt,
          cPos.getZ(i) + this.chalkVel[i * 3 + 2] * dt
        );
      }
      cPos.needsUpdate = true;
    } else {
      this.chalkMat.opacity = 0;
    }

    // Direct cast ring decay
    if (this.directRingTimer > 0) {
      this.directRingTimer = Math.max(0, this.directRingTimer - dt);
      this.directRingMat.opacity = Math.min(0.85, this.directRingTimer * 0.5);
      const sc = 1 + Math.sin(this.elapsedTotal * 6) * 0.08;
      this.directRing.scale.set(sc, sc, sc);
    } else {
      this.directRingMat.opacity = 0;
    }

    this.audio.updateAmbience(this.windSpeedMs, isRain, this.elapsedTotal);
  }

  private updatePlayer(dt: number): void {
    const kbForward = (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) - (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const kbStrafe = (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) - (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
    const forward = kbForward !== 0 ? kbForward : this.touchMoveY;
    const strafe = kbStrafe !== 0 ? kbStrafe : this.touchMoveX;
    const sprinting =
      (Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) || this.touchSprinting) && !this.crouching;

    const mag = Math.min(1, Math.hypot(forward, strafe));
    const baseSpeed = (this.crouching ? 2.1 : sprinting ? 5.1 : 3.4) * (kbForward !== 0 || kbStrafe !== 0 ? 1 : mag);
    const len = Math.hypot(forward, strafe);
    if (len > 0.02) {
      const nf = forward / len;
      const ns = strafe / len;
      const sin = Math.sin(this.playerYaw);
      const cos = Math.cos(this.playerYaw);
      const vx = (-sin * nf + cos * ns) * baseSpeed;
      const vz = (-cos * nf - sin * ns) * baseSpeed;
      this.playerPos.x += vx * dt;
      this.playerPos.z += vz * dt;
      this.resolveCollisions(this.playerPos, 0.55);
      this.moveSpeed = THREE.MathUtils.damp(this.moveSpeed, baseSpeed, 10, dt);

      this.stepAccum += dt * (sprinting ? 2.6 : this.crouching ? 1.2 : 1.9);
      if (this.stepAccum >= 1) {
        this.stepAccum = 0;
        const surf = this.weatherId === 'alpine_snow' ? 'snow' : this.scenarioId === 'hatay' ? 'concrete' : 'gravel';
        this.audio.playFootstep(surf);
      }
    } else {
      this.moveSpeed = THREE.MathUtils.damp(this.moveSpeed, 0, 12, dt);
    }

    const groundY = this.world?.groundHeightAt(this.playerPos.x, this.playerPos.z) ?? 0;
    this.playerPos.y = THREE.MathUtils.damp(this.playerPos.y, groundY, 14, dt);

    const eyeH = this.crouching ? 1.05 : 1.66;
    const bob = this.moveSpeed > 0.2 ? Math.sin(this.elapsedTotal * 9.5) * 0.032 : Math.sin(this.elapsedTotal * 1.6) * 0.006;

    // Aftershock camera shake
    let shakeX = 0;
    let shakeY = 0;
    if (this.aftershockActive) {
      const mag = this.aftershockIntensity * (this.crouching ? 0.055 : 0.12);
      shakeX = (Math.random() - 0.5) * mag;
      shakeY = (Math.random() - 0.5) * mag;
    }

    this.camera.position.set(this.playerPos.x + shakeX, this.playerPos.y + eyeH + bob + shakeY, this.playerPos.z);
    _euler.set(this.playerPitch + shakeY * 0.35, this.playerYaw + shakeX * 0.35, 0, 'YXZ');
    this.camera.quaternion.setFromEuler(_euler);
  }

  private updateK9(dt: number): void {
    if (!this.k9 || !this.world) return;
    const breed = BREEDS[this.breedId];
    const weather = WEATHERS[this.weatherId];
    const scenario = SCENARIOS[this.scenarioId];

    // Live ambient temp & thermal stress
    const tempC = scenario.ambientTempC + weather.tempDeltaC;
    const heatFactor = Math.max(0.2, (tempC - 8) / 22) * (1.28 - breed.stats.heatTolerance / 140);
    const workRate = this.k9State === 'searching' || this.k9State === 'directed' || this.k9State === 'scent_tracking' ? 1.0 : 0.18;

    if (this.k9State === 'hydrating') {
      this.k9HydrateTimer -= dt;
      this.k9Speed = THREE.MathUtils.damp(this.k9Speed, 0, 8, dt);
      if (this.k9HydrateTimer <= 0) {
        this.k9State = 'heel';
        this.k9Command = 'recall';
      }
    } else {
      this.k9Stamina = THREE.MathUtils.clamp(
        this.k9Stamina - dt * (1.65 - (breed.stats.stamina / 100) * 0.72) * workRate + (workRate < 0.3 ? dt * 2.2 : 0),
        8,
        100
      );
      this.k9HeatStress = THREE.MathUtils.clamp(
        this.k9HeatStress + dt * heatFactor * (workRate > 0.5 ? 1.85 : -0.85),
        4,
        100
      );
    }

    // Evaluate scent plume at dog's nose
    const scent = this.evaluateScentAt(this.k9Pos.x, this.k9Pos.z);
    this.k9ScentStrength = scent.strength;

    const dogMoveMax = (2.9 + (breed.stats.speed / 100) * 2.7) * (this.k9Stamina < 25 ? 0.65 : 1.0);
    let desiredX = this.k9Pos.x;
    let desiredZ = this.k9Pos.z;
    let moveNow = false;
    let speedGoal = dogMoveMax;

    if (this.k9State === 'staying' || this.k9State === 'aftershock_down' || this.k9State === 'hydrating') {
      moveNow = false;
    } else if (this.k9Command === 'recall') {
      // Heel slightly to left-front of handler
      const sin = Math.sin(this.playerYaw);
      const cos = Math.cos(this.playerYaw);
      desiredX = this.playerPos.x - cos * 1.45 - sin * 1.1;
      desiredZ = this.playerPos.z + sin * 1.45 - cos * 1.1;
      const d = Math.hypot(desiredX - this.k9Pos.x, desiredZ - this.k9Pos.z);
      if (d > 0.45) {
        moveNow = true;
        speedGoal = d > 4 ? dogMoveMax : Math.min(dogMoveMax, Math.max(1.2, d * 1.8));
      }
    } else if (this.k9Command === 'direct' && this.k9State === 'directed') {
      desiredX = this.k9Target.x;
      desiredZ = this.k9Target.z;
      const d = Math.hypot(desiredX - this.k9Pos.x, desiredZ - this.k9Pos.z);
      if (scent.victim && scent.strength > 0.45) {
        this.k9State = 'scent_tracking';
        this.k9ActiveVictim = scent.victim;
      } else if (d > 1.2) {
        moveNow = true;
      } else {
        this.k9Command = 'search';
        this.k9State = 'searching';
      }
    } else if (this.k9State === 'alerting' && this.k9ActiveVictim) {
      // Circle/hold right at victim void and bark!
      const vPos = this.k9ActiveVictim.spec.position;
      this.k9Yaw = Math.atan2(vPos[0] - this.k9Pos.x, vPos[2] - this.k9Pos.z);
      this.k9BarkTimer -= dt;
      if (this.k9BarkTimer <= 0) {
        this.k9BarkTimer = 1.45;
        const distToPlayer = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
        this.audio.playDogBark(distToPlayer, true);
      }
    } else if (this.k9State === 'false_interest' && this.k9ActiveVictim) {
      // Brief unsure sniffing — does NOT emit sustained bark!
      const vPos = this.k9ActiveVictim.spec.position;
      this.k9Yaw = Math.atan2(vPos[0] - this.k9Pos.x, vPos[2] - this.k9Pos.z);
      this.k9BarkTimer -= dt;
      if (this.k9BarkTimer <= 0) {
        this.k9BarkTimer = 4.2;
        const distToPlayer = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
        this.audio.playDogBark(distToPlayer, false);
      }
    } else if (this.k9State === 'scent_tracking' && this.k9ActiveVictim) {
      const v = this.k9ActiveVictim;
      const dist = Math.hypot(v.spec.position[0] - this.k9Pos.x, v.spec.position[2] - this.k9Pos.z);
      if (dist < 2.2) {
        if (v.spec.isLive) {
          this.k9State = 'alerting';
          this.k9BarkTimer = 0.25;
          v.beaconLight.visible = true;
          v.beaconMat.color.setHex(0xf59e0b);
          v.beaconMat.emissive.setHex(0xd97706);
          v.beaconMat.emissiveIntensity = 1.25;
          this.showRadio(UI_TEXT[this.language].msgDogAlert, 'alert', 4.5);
        } else {
          this.k9State = 'false_interest';
          this.k9BarkTimer = 1.8;
          this.showRadio(UI_TEXT[this.language].msgDogInterest, 'warning', 4.2);
        }
      } else {
        desiredX = v.spec.position[0];
        desiredZ = v.spec.position[2];
        moveNow = true;
        speedGoal = dogMoveMax * 0.88;
      }
    } else if (this.k9State === 'searching') {
      // Check if nose hit a live or false scent cone
      if (scent.victim && scent.strength > 0.26) {
        this.k9ActiveVictim = scent.victim;
        this.k9State = 'scent_tracking';
      } else {
        // Forward advance search ahead of handler
        this.k9SearchArcAngle += dt * 0.72;
        const fwdX = -Math.sin(this.playerYaw);
        const fwdZ = -Math.cos(this.playerYaw);
        const rightX = Math.cos(this.playerYaw);
        const rightZ = -Math.sin(this.playerYaw);
        const lateral = Math.sin(this.k9SearchArcAngle) * 5.2;
        const depth = 9.0 + Math.cos(this.k9SearchArcAngle * 0.5) * 4.0;
        desiredX = this.playerPos.x + fwdX * depth + rightX * lateral;
        desiredZ = this.playerPos.z + fwdZ * depth + rightZ * lateral;
        moveNow = true;
        speedGoal = dogMoveMax * 0.9;
      }
    } else if (this.k9State === 'fan_searching') {
      // Wide tactical crosswind fan sweep anchored to handler's cast axis
      if (scent.victim && scent.strength > 0.22) {
        this.k9ActiveVictim = scent.victim;
        this.k9State = 'scent_tracking';
      } else {
        this.fanPhase += dt * 0.58;
        const fwdX = -Math.sin(this.fanAnchorYaw);
        const fwdZ = -Math.cos(this.fanAnchorYaw);
        const rightX = Math.cos(this.fanAnchorYaw);
        const rightZ = -Math.sin(this.fanAnchorYaw);
        const band = Math.floor(this.fanPhase / Math.PI) % 3;
        const depth = 5.5 + band * 5.5;
        const sweepWidth = 10.5 + band * 2.5;
        const lateral = Math.sin(this.fanPhase) * sweepWidth;
        desiredX = this.fanAnchorPos.x + fwdX * depth + rightX * lateral;
        desiredZ = this.fanAnchorPos.z + fwdZ * depth + rightZ * lateral;
        moveNow = true;
        speedGoal = dogMoveMax * 0.94;
      }
    }

    if (moveNow) {
      const dx = desiredX - this.k9Pos.x;
      const dz = desiredZ - this.k9Pos.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.15) {
        const targetYaw = Math.atan2(dx, dz);
        const diff = Math.atan2(Math.sin(targetYaw - this.k9Yaw), Math.cos(targetYaw - this.k9Yaw));
        this.k9Yaw += diff * Math.min(1, dt * 6.5);
        this.k9Speed = THREE.MathUtils.damp(this.k9Speed, speedGoal, 8, dt);
        this.k9Pos.x += (dx / d) * this.k9Speed * dt;
        this.k9Pos.z += (dz / d) * this.k9Speed * dt;
        this.resolveCollisions(this.k9Pos, 0.45, true);
      }
    } else {
      this.k9Speed = THREE.MathUtils.damp(this.k9Speed, 0, 10, dt);
    }

    // Track whether K9 is inside an inaccessible collapsed void chamber
    let insideVoid = false;
    for (const v of this.world.victimNodes) {
      if (!v.spec.isLive) continue;
      if (Math.hypot(this.k9Pos.x - v.spec.position[0], this.k9Pos.z - v.spec.position[2]) < 2.2) {
        insideVoid = true;
        break;
      }
    }
    this.k9InVoid = insideVoid;
    if (this.k9InVoid && !this.k9VoidNotified && this.cameraMode === 'handler') {
      this.k9VoidNotified = true;
      this.showRadio(UI_TEXT[this.language].msgK9InVoid, 'alert', 4.4);
    } else if (!this.k9InVoid) {
      this.k9VoidNotified = false;
    }

    if (this.k9BarkBurstTimer > 0) {
      this.k9BarkBurstTimer = Math.max(0, this.k9BarkBurstTimer - dt);
    }

    // Ground clamp & animate K9
    this.placeK9OnGround(this.k9Pos.x, this.k9Pos.z);
    const animState = this.k9BarkBurstTimer > 0 ? 'alerting' : this.k9State;
    this.k9.updateAnimation(dt, this.k9Speed, animState, this.k9HeatStress, this.k9ScentStrength, this.elapsedTotal);

    // Subtle panting audio
    this.audio.playDogPant(this.k9HeatStress, this.elapsedTotal);

    // Subtle muffled survivor tapping cue when handler is near unconfirmed live survivor
    this.victimTapTimer -= dt;
    if (this.victimTapTimer <= 0) {
      this.victimTapTimer = 3.8 + Math.random() * 2.2;
      const liveNear = this.findNearestVictimNode(13, (v) => v.spec.isLive && !v.confirmed);
      if (liveNear) {
        const dist = Math.hypot(liveNear.spec.position[0] - this.playerPos.x, liveNear.spec.position[2] - this.playerPos.z);
        this.audio.playVictimTap(dist);
      }
    }
  }

  private updateAftershocks(dt: number): void {
    if (SCENARIOS[this.scenarioId].isTraining) return; // Safe practice yard with zero aftershocks
    const txt = UI_TEXT[this.language];
    if (this.aftershockActive) {
      this.aftershockDuration -= dt;
      this.aftershockIntensity = Math.min(1, this.aftershockDuration * 0.45);
      if (this.k9Command !== 'stay' && this.k9Command !== 'recall') {
        this.aftershockWasSafe = false;
      } else if (this.k9Command === 'stay') {
        this.k9State = 'aftershock_down';
      }
      if (this.aftershockDuration <= 0) {
        this.aftershockActive = false;
        this.aftershockIntensity = 0;
        const [minI, maxI] = SCENARIOS[this.scenarioId].aftershockIntervalSec;
        this.aftershockTimer = minI + Math.random() * (maxI - minI);
        if (this.aftershockWasSafe) {
          this.aftershocksSafe += 1;
          this.k9Bond = Math.min(100, this.k9Bond + 4);
          this.showRadio(txt.msgAftershockGood, 'success', 3.5);
        } else {
          this.k9Drive = Math.max(25, this.k9Drive - 12);
          this.showRadio(txt.msgAftershockRisk, 'warning', 3.8);
        }
        if (this.k9State === 'aftershock_down') {
          this.k9State = 'staying';
        }
      }
    } else {
      this.aftershockTimer -= dt;
      if (this.aftershockTimer <= 0) {
        this.aftershockActive = true;
        this.aftershockDuration = 4.6;
        this.aftershockIntensity = 1.0;
        this.aftershocksTotal += 1;
        this.aftershockWasSafe = true;
        this.audio.playAftershockRumble(4.5);
        this.showRadio(txt.msgAftershock, 'alert', 4.6);
      }
    }
  }

  private updateContextualPrompt(): void {
    const txt = UI_TEXT[this.language];
    // Priority 1: Confirm live survivor or dismiss false pocket if dog is alerting
    if (this.k9ActiveVictim && (this.k9State === 'alerting' || this.k9State === 'false_interest')) {
      if (this.k9ActiveVictim.spec.isLive && !this.k9ActiveVictim.confirmed) {
        this.contextualPrompt = {
          key: 'X',
          label: `${txt.confirmPrompt} (${this.k9ActiveVictim.spec.voidLabel})`,
          action: 'confirm',
          targetId: this.k9ActiveVictim.spec.id,
        };
        return;
      }
      if (!this.k9ActiveVictim.spec.isLive && !this.k9ActiveVictim.dismissed) {
        this.contextualPrompt = {
          key: 'X',
          label: `${txt.dismissPrompt} (${this.k9ActiveVictim.spec.voidLabel})`,
          action: 'false_dismiss',
          targetId: this.k9ActiveVictim.spec.id,
        };
        return;
      }
    }
    // Priority 2: INSARAG spray marking nearby void
    const markable = this.findNearestVictimNode(6.8, (v) => !v.marked);
    if (markable) {
      this.contextualPrompt = {
        key: 'M',
        label: `${txt.markPrompt} (${markable.spec.voidLabel})`,
        action: 'mark',
        targetId: markable.spec.id,
      };
      return;
    }
    this.contextualPrompt = null;
  }

  private updateBriefingCamera(dt: number): void {
    if (!this.k9) return;
    this.briefingOrbitAngle += dt * 0.24;
    const focusX = this.k9Pos.x;
    const focusY = this.k9Pos.y + 0.72;
    const focusZ = this.k9Pos.z;
    const radius = 3.25;
    this.camera.position.set(
      focusX + Math.sin(this.briefingOrbitAngle) * radius,
      focusY + 0.92,
      focusZ + Math.cos(this.briefingOrbitAngle) * radius
    );
    this.camera.lookAt(focusX, focusY - 0.1, focusZ);
    this.k9.updateAnimation(dt, 0, 'heel', 18, 0.2, this.elapsedTotal);
  }

  private emitHud(): void {
    if (!this.world) return;
    const liveNodes = this.world.victimNodes.filter((v) => v.spec.isLive);
    const confirmedCount = liveNodes.filter((v) => v.confirmed).length;
    const markedCount = this.world.victimNodes.filter((v) => v.marked).length;
    const weather = WEATHERS[this.weatherId];
    const scenario = SCENARIOS[this.scenarioId];

    const headingDeg = normalizeDeg(-THREE.MathUtils.radToDeg(this.playerYaw));
    const dogDx = this.k9Pos.x - this.playerPos.x;
    const dogDz = this.k9Pos.z - this.playerPos.z;
    const dogDist = Math.hypot(dogDx, dogDz);
    const dogWorldDeg = normalizeDeg(THREE.MathUtils.radToDeg(Math.atan2(dogDx, -dogDz)));
    const dogRelBearingDeg = angleDiffDeg(headingDeg, dogWorldDeg);

    let insaragPhase: InsaragPhase = 'ASR-2';
    if (confirmedCount === liveNodes.length && markedCount >= liveNodes.length) insaragPhase = 'COMPLETE';
    else if (confirmedCount > 0) insaragPhase = 'ASR-4';
    else if (this.missionElapsed > 12) insaragPhase = 'ASR-3';

    let scentHintBearingDeg: number | null = null;
    if (this.k9ActiveVictim) {
      const vx = this.k9ActiveVictim.spec.position[0] - this.playerPos.x;
      const vz = this.k9ActiveVictim.spec.position[2] - this.playerPos.z;
      scentHintBearingDeg = normalizeDeg(THREE.MathUtils.radToDeg(Math.atan2(vx, -vz)));
    }

    this.callbacks.onHudUpdate({
      phase: this.phase,
      elapsedSec: Math.floor(this.missionElapsed),
      headingDeg: Math.round(headingDeg),
      windFromDeg: Math.round(this.windFromDeg),
      windSpeedMs: Number(this.windSpeedMs.toFixed(1)),
      ambientTempC: scenario.ambientTempC + weather.tempDeltaC,
      weatherId: this.weatherId,
      dynamicWeather: this.dynamicWeather,
      insaragPhase,
      victimsTotal: liveNodes.length,
      victimsConfirmed: confirmedCount,
      markingsPainted: markedCount,
      falseAlerts: this.falseAlerts,
      aftershockActive: this.aftershockActive,
      aftershockIntensity: this.aftershockIntensity,
      aftershockCooldown: Math.max(0, Math.ceil(this.aftershockTimer)),
      headlampOn: this.headlampOn,
      crouching: this.crouching,
      pointerLocked: this.pointerLocked,
      cameraMode: this.cameraMode,
      k9InVoid: this.k9InVoid,
      k9Barking: this.k9State === 'alerting' || this.k9BarkBurstTimer > 0,
      k9CamSignalPct: Math.round(THREE.MathUtils.clamp(100 - dogDist * 1.4 - (this.k9InVoid ? 14 : 0), 38, 100)),
      k9CamNightVision: this.k9CamIr,
      k9State: this.k9State,
      k9DistanceM: Number(dogDist.toFixed(1)),
      k9Stamina: Math.round(this.k9Stamina),
      k9HeatStress: Math.round(this.k9HeatStress),
      k9Drive: Math.round(this.k9Drive),
      k9Bond: Math.round(this.k9Bond),
      k9ScentStrength: this.k9ScentStrength,
      k9ActiveCommand: this.k9Command,
      k9AlertVoidLabel: this.k9State === 'alerting' && this.k9ActiveVictim ? this.k9ActiveVictim.spec.voidLabel : null,
      windCheckActive: this.chalkActiveTimer > 0,
      scentHintBearingDeg,
      contextualPrompt: this.contextualPrompt,
      radioMessage: this.radioMsg ? { text: this.radioMsg.text, tone: this.radioMsg.tone } : null,
      playerX: Math.round(this.playerPos.x),
      playerZ: Math.round(this.playerPos.z),
      dogRelBearingDeg,
      isTraining: Boolean(scenario.isTraining),
      trainingSteps: { ...this.trainingSteps },
      teamLevel: this.teamLevel,
      teamMemberCount: USAR_TEAMS[this.teamLevel].personnelCount,
      deploymentZoneLabel:
        (getDeploymentZones(scenario).find((z) => z.id === this.deploymentZoneId) ??
          getDeploymentZones(scenario)[0]).label[this.language],
      supportChargesLeft: this.supportChargesLeft,
      supportChargesMax: USAR_TEAMS[this.teamLevel].supportCharges,
      acousticPingBearingDeg: this.acousticPingTimer > 0 ? this.acousticPingBearingDeg : null,
      acousticPingDistM: this.acousticPingTimer > 0 ? this.acousticPingDistM : null,
      acousticPingTimer: Math.max(0, Math.ceil(this.acousticPingTimer)),
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl.fenceSync) {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private readonly loop = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.elapsedTotal += dt;

    this.updateWeatherVisuals(dt);

    if (this.phase === 'briefing' || this.phase === 'debrief') {
      this.updateBriefingCamera(dt);
      this.handlerRig.update(dt, 0, false, this.elapsedTotal, false);
    } else if (this.phase === 'playing') {
      this.missionElapsed += dt;
      this.updatePlayer(dt);
      this.updateK9(dt);
      this.updateAftershocks(dt);
      this.updateContextualPrompt();
      this.handlerRig.update(dt, this.moveSpeed, this.crouching, this.elapsedTotal, true);
      if (this.radioMsg) {
        this.radioMsg.timer -= dt;
        if (this.radioMsg.timer <= 0) this.radioMsg = null;
      }
      if (this.acousticPingTimer > 0) {
        this.acousticPingTimer = Math.max(0, this.acousticPingTimer - dt);
      }
    } else {
      // Paused
      this.handlerRig.update(dt, 0, this.crouching, this.elapsedTotal, true);
    }

    // Subtle idle animation on deployed 3D USAR team NPCs (scanning rubble, checking ICS tablet)
    if (this.world) {
      for (const npc of this.world.usarNpcs) {
        npc.headGroup.rotation.y = Math.sin(this.elapsedTotal * 0.75 + npc.phaseOffset) * 0.28;
        npc.armRight.rotation.x =
          npc.role === 'ic' || npc.role === 'engineer'
            ? -0.35 + Math.sin(this.elapsedTotal * 1.1 + npc.phaseOffset) * 0.14
            : -0.18 + Math.sin(this.elapsedTotal * 0.9 + npc.phaseOffset) * 0.06;
      }
    }

    // Keep shadow map centered around action
    _vecA.set(this.playerPos.x + 28, 36, this.playerPos.z + 22);
    this.sunLight.position.copy(_vecA);
    _vecB.set(this.playerPos.x, 0, this.playerPos.z);
    this.sunLight.target.position.copy(_vecB);
    this.sunLight.target.updateMatrixWorld();

    // Update & render active camera (Handler first-person OR K9 Harness Camera!)
    if (this.phase === 'playing' && this.cameraMode === 'k9_cam' && this.k9) {
      this.k9.cameraMount.getWorldPosition(this.k9CamWorldPos);
      this.k9.cameraMount.getWorldQuaternion(this.k9CamQuat);
      this.k9CamForward.set(0, -0.05, 1).applyQuaternion(this.k9CamQuat).normalize();
      this.k9Camera.position.copy(this.k9CamWorldPos);
      this.k9CamLookAt.copy(this.k9CamWorldPos).addScaledVector(this.k9CamForward, 4.5);
      // If alerting near trapped survivor inside void, angle camera smoothly toward them
      if (this.k9ActiveVictim && this.k9InVoid) {
        const vp = this.k9ActiveVictim.spec.position;
        this.k9CamLookAt.lerp(_vecC.set(vp[0], this.k9Pos.y + 0.36, vp[2]), 0.55);
      }
      this.k9Camera.lookAt(this.k9CamLookAt);
      this.handlerRig.group.visible = false;
      this.renderer.render(this.scene, this.k9Camera);
    } else {
      this.renderer.render(this.scene, this.camera);
    }

    this.hudEmitAccum += dt;
    if (this.hudEmitAccum >= 0.1) {
      this.hudEmitAccum = 0;
      this.emitHud();
    }

    if (this.isSoftwareGl) {
      this.afterDraw(this.loop);
    } else {
      this.frameId = requestAnimationFrame(this.loop);
    }
  };

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    window.clearTimeout(this.frameId);

    const dom = this.renderer.domElement;
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    document.removeEventListener('pointerlockchange', this.onPointerLockChange);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);

    this.world?.dispose();
    this.k9?.dispose();
    this.handlerRig.dispose();
    this.precipGeo.dispose();
    this.precipMat.dispose();
    this.chalkGeo.dispose();
    this.chalkMat.dispose();
    this.directRing.geometry.dispose();
    this.directRingMat.dispose();
    this.skyMat.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
