import * as THREE from 'three';
import { TONE } from './tone';
import { SARAudioEngine } from './audio';
import { BREEDS, getDeploymentZones, SCENARIOS, UI_TEXT, USAR_TEAMS, WEATHER_ORDER, WEATHERS } from './data';
import { HandlerFirstPersonRig } from './handlerView';
import { worldUniforms } from './surfaces';
import { Precipitation, Sky, SUN_DIR } from './atmosphere';
import { K9Body } from './k9Body';
import { K9Brain } from './k9Brain';
import { NavPoint } from './solids';
import { K9QualityOptions, K9UnitModel } from './k9Model';
import { ScentField, ScentSource } from './scent';
import { createDustPlumeTexture, drawVictimMark, drawWorksiteBox } from './textures';
import { ExtractionCrew } from './crew';
import { SurveyDrone } from './drone';
import { HandlerBody } from './handlerBody';
import { ChaseCamera } from './chase';
import { CommandPost, Gesture, Shot } from './commandPost';
import { areaLines, AreaView, BriefView, PhoneTab, PhoneView, SectorMap, SPOKEN, bearingWord, CommandLine, CommandPanel, COVER_NEEDED, opsFor, opsText, WorkArea } from './ops';
import { INTERVIEW, LESSONS, LessonId, LevelHud, levelSpec, LevelSpec, SearchResult, StagePlan, stageOrders, stageSituation } from './levels';
import { RADIO, SceneActivity } from './activity';
import { AreaBoards } from './areaBoards';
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
const _sunRight = new THREE.Vector3();
const _sunUp = new THREE.Vector3();
const _vecD = new THREE.Vector3();
const _vecE = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _mat = new THREE.Matrix4();
const _quatA = new THREE.Quaternion();
const _quatB = new THREE.Quaternion();

interface BriefLine { who: 'cmd' | 'you'; text: string; shot: Shot; gesture: Gesture; area?: WorkArea }
interface Brief {
  stage: BriefView['stage'];
  lines: BriefLine[];
  i: number;
  t: number;
  need: number;
  speaking: boolean;
  heard: boolean;
  final: boolean;
  back: { pos: THREE.Vector3; yaw: number; dog: [number, number, number] } | null;
  /** What the choices on screen are about. */
  ask: 'questions' | 'tactic' | 'found' | 'empty';
}
/** The level being played, and what it has seen so far. */
interface LevelState {
  plan: StagePlan;
  spec: LevelSpec;
  res: SearchResult;
  seen: Set<LessonId>;
  lesson: { id: LessonId; t: number } | null;
  /** Side announced to command, as a direction from the area. */
  side: [number, number] | null;
  judged: boolean;
  drill: 'wind' | 'send' | 'out' | 'recall' | 'back' | 'done';
  drillT: number;
  holdT: number;
  missed: Set<number>;
  late: boolean;
}
const SIDES: Array<[number, number]> = [[0, -1], [1, 0], [0, 1], [-1, 0]];
/** Seconds from kneeling: buckles open, harness clear of the dog, harness on the belt. */
const SEND_OPEN = 1.15, SEND_LIFT = 1.75, SEND_END = 2.2;
const _colA = new THREE.Color();

/** Image-based light from the sky already carries part of the ambient. */
const HEMI_SHARE = 0.42;

/** Cloud cover, how clearly the sun shows, and how much haze sits between the site and the horizon. */
const SKY_LOOK: Record<WeatherId, { cover: number; sun: number; haze: number; key: number; env: number }> = {
  clear_dust: { cover: 0.42, sun: 1, haze: 0.42, key: 2.3, env: 0.95 },
  heavy_rain: { cover: 0.92, sun: 0.05, haze: 0.7, key: 0.75, env: 1.15 },
  dense_fog: { cover: 0.8, sun: 0.12, haze: 0.97, key: 0.8, env: 0.95 },
  alpine_snow: { cover: 0.74, sun: 0.3, haze: 0.72, key: 1, env: 0.85 },
  night_blackout: { cover: 0.5, sun: 0.04, haze: 0.62, key: 1, env: 1 },
};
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

/** Phones and tablets get lighter fur, shadows and resolution than desktops. */
function detectHandheld(): boolean {
  try {
    const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
    return coarse || (navigator.maxTouchPoints > 1 && Math.min(window.innerWidth, window.innerHeight) < 820);
  } catch {
    return false;
  }
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onMissionComplete: (debrief: MissionDebrief) => void;
  onContextLost: () => void;
}

export type GraphicsQuality = 'baja' | 'media' | 'alta';
const QUALITY_KEY = 'binomio_k9_graficas';

/** The player's choice, or the one that suits the device: medium on phones, high on computers. */
export function savedQuality(): GraphicsQuality {
  try {
    const q = window.localStorage.getItem(QUALITY_KEY);
    if (q === 'baja' || q === 'media' || q === 'alta') return q;
  } catch { /* storage blocked */ }
  return detectHandheld() ? 'media' : 'alta';
}
export function saveQuality(q: GraphicsQuality): void {
  try { window.localStorage.setItem(QUALITY_KEY, q); } catch { /* lasts for this visit only */ }
}

export class SARGameEngine {
  private readonly container: HTMLElement;
  private readonly callbacks: EngineCallbacks;
  private readonly isSoftwareGl: boolean;
  /** Phone budget: fewer hair shells, smaller shadow map, coarser hands. Off in the high setting. */
  private readonly lean: boolean;
  private readonly k9Quality: K9QualityOptions;
  private readonly maxPixelRatio: number;
  private pixelRatio = 1;
  private slowFrames = 0;
  private fastFrames = 0;
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene: THREE.Scene;
  private readonly camera: THREE.PerspectiveCamera;
  private readonly k9Camera: THREE.PerspectiveCamera;
  private readonly sunLight: THREE.DirectionalLight;
  private readonly hemiLight: THREE.HemisphereLight;
  private readonly rimLight: THREE.DirectionalLight;
  private readonly sky: Sky;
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
  private readonly precip: Precipitation;
  private readonly shadowHalf: number;
  private readonly voidGlow = new THREE.PointLight(0xdbeafe, 0, 5.2, 1.8);
  private envBakes: number[] = [];
  private curHaze = 0.4;
  private shadowTick = false;
  private skyLight = new THREE.Color(1, 1, 1);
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
  private body!: K9Body;
  private brain!: K9Brain;
  private readonly scentField = new ScentField();
  private scentSources: ScentSource[] = [];
  private accessPoints: NavPoint[][] = [];
  private k9AlertT = 0;
  private k9Footing = 1;
  private k9NearD = 9;
  private k9NearT = 0;
  private k9PinpointNeed = 1.2;
  private k9AlertYaw = 0;
  private k9AlertPoke = false;
  private k9AlertSpot: NavPoint | null = null;
  /** Another gap of the same void that the dog checks before it commits. */
  private k9Compare: NavPoint | null = null;
  private k9Compared = 0;
  private k9ReactTimer = 0;
  /** Taking the harness off, as part of the first send: the order that waits for it and how far along it is. */
  private send: { cmd: K9Command; t: number; wait: number; ok: number; side: number } | null = null;
  private k9ViewReady = false;
  private k9PinpointTimer = 0;
  private k9RewardTimer = 0;
  private k9BarksInBout = 0;
  private k9NoseHigh = 0;
  private castYaw = 0;
  private heelYaw = 0;
  private heelSettled = false;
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

  // Incident command: sector split in work areas, one assigned at a time
  private areas: WorkArea[] = [];
  private areaIdx = 0;
  private panel: CommandPanel | null = null;
  private crew: ExtractionCrew | null = null;
  private boards: AreaBoards | null = null;
  private activity: SceneActivity | null = null;
  /** One long blast: everybody stops and listens. Seconds left. */
  private hush = 0;
  private hushed = false;
  private chatter = 26;
  private chatterN = 0;
  private asked: Record<string, boolean> = {};
  private coverTimer = 0;
  private drone: SurveyDrone | null = null;
  /** The handler as others see them, and the camera beside them. */
  private body3: HandlerBody | null = null;
  private readonly chase = new ChaseCamera();
  /** The view the player chose; other cameras come back to it. */
  private ownView: 'handler' | 'side' = 'side';
  private readonly vel = new THREE.Vector2();
  private readonly workR = new THREE.Vector3();
  private readonly workL = new THREE.Vector3();
  private errand: { path: THREE.Vector3[]; i: number; stop: number; then: (() => void) | null; t: number; end: THREE.Vector3; best: number; still: number } | null = null;
  /** The handler's phone: orders, map and the drone's picture. */
  private phone: PhoneTab | null = null;
  private get mapOpen(): boolean { return this.phone !== null; }
  private post: CommandPost | null = null;
  private brief: Brief | null = null;
  private climb = 0;
  private trails: { handler: Array<[number, number]>; dog: Array<[number, number]> } = { handler: [], dog: [] };
  private repliesNext: 'area' | 'stay' | 'final' = 'stay';
  private completionSent = false;
  private trainingSteps = {
    report: false,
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

  constructor(container: HTMLElement, callbacks: EngineCallbacks, quality: GraphicsQuality = savedQuality()) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.lean = quality !== 'alta';
    const low = quality === 'baja';
    this.k9Quality = this.isSoftwareGl
      ? { detail: 0.7, shells: 5, locks: 3500 }
      : this.lean
        ? low ? { detail: 0.66, shells: 5, locks: 3500 } : { detail: 0.78, shells: 8, locks: 7000 }
        : { detail: 1, shells: 16, locks: 14000 };
    this.maxPixelRatio = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, low ? 1.1 : this.lean ? 1.6 : 2);
    this.pixelRatio = this.maxPixelRatio;
    this.audio = new SARAudioEngine();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = TONE;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(container.clientWidth || window.innerWidth, container.clientHeight || window.innerHeight);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    container.appendChild(this.renderer.domElement);

    this.maxAnisotropy = this.renderer.capabilities.getMaxAnisotropy();

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xb7a790, 0.0155);

    this.sky = new Sky(this.renderer);
    this.scene.add(this.sky.mesh);

    // Cameras: Handler first-person + the dog's own eye level
    const aspect = (container.clientWidth || window.innerWidth) / Math.max(1, container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.12, 240);
    this.scene.add(this.camera);
    this.k9Camera = new THREE.PerspectiveCamera(86, aspect, 0.08, 160);

    // 3-Point Warm/Cool Lighting Rig
    this.hemiLight = new THREE.HemisphereLight(0xd9cdb8, 0x4b4238, 0.95);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffdfba, 2.55);
    this.sunLight.position.copy(SUN_DIR).multiplyScalar(50);
    this.sunLight.castShadow = !this.isSoftwareGl;
    const sh = this.sunLight.shadow;
    sh.mapSize.setScalar(this.lean ? 1024 : 2048);
    this.shadowHalf = low ? 13 : this.lean ? 17 : 24;
    sh.camera.near = 2;
    sh.camera.far = 120;
    sh.camera.left = sh.camera.bottom = -this.shadowHalf;
    sh.camera.right = sh.camera.top = this.shadowHalf;
    sh.bias = -0.00012;
    sh.normalBias = 0.012;
    sh.radius = 2.2;
    this.scene.add(this.sunLight);

    this.rimLight = new THREE.DirectionalLight(0xa3bfd9, 0.55);
    this.rimLight.position.set(-24, 18, -28);
    this.scene.add(this.rimLight);

    // First-person handler rig attached to camera
    this.handlerRig = new HandlerFirstPersonRig(this.camera, this.isSoftwareGl ? 0.0045 : this.lean ? 0.0034 : 0.0026);

    this.precip = new Precipitation(this.isSoftwareGl ? 700 : this.lean ? 1500 : 3200);
    this.scene.add(this.precip.group);
    this.scene.add(this.voidGlow);

    // Tactical wind-check chalk puff particle pool
    const cCount = 90;
    const cPositions = new Float32Array(cCount * 3);
    this.chalkVel = new Float32Array(cCount * 3);
    this.chalkGeo = new THREE.BufferGeometry();
    this.chalkGeo.setAttribute('position', new THREE.BufferAttribute(cPositions, 3));
    this.chalkMat = new THREE.PointsMaterial({
      map: createDustPlumeTexture(),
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
      this.look(e.movementX * sens, e.movementY * sens);
    } else if (this.draggingLook) {
      const dx = e.clientX - this.lastMouseX;
      const dy = e.clientY - this.lastMouseY;
      this.lastMouseX = e.clientX;
      this.lastMouseY = e.clientY;
      this.look(dx * sens * 1.45, dy * sens * 1.45);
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
    if (this.brief) {
      if (e.code === 'Escape') this.skipBrief();
      else if (this.brief.stage === 'ask') { const c = this.briefView()!.choices, n = Number(e.code.replace('Digit', '')) - 1; if (c[n]) this.answerBrief(c[n].id); else if (e.code === 'Enter') this.answerBrief('go'); }
      else if (e.code === 'Enter' || e.code === 'Space') this.advanceBrief();
      if (this.brief) return;
    }
    if (this.panel) {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyO') this.confirmPanel();
      return;
    }
    if (this.mapOpen) {
      if (e.code === 'Tab' || e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); this.openPhone(null); }
      return;
    }
    switch (e.code) {
      case 'KeyO':
        this.openRadio();
        break;
      case 'Tab':
        e.preventDefault();
        this.toggleMap();
        break;
      case 'KeyE':
        this.triggerContextAction();
        break;
      case 'KeyJ':
        this.toggleDrone();
        break;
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
      case 'KeyZ':
        this.denyAlert();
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
        if (this.cameraMode === 'drone') break;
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
    this.clearField();
    this.world = buildDisasterWorld(
      scenario,
      this.maxAnisotropy,
      this.teamLevel,
      this.isSoftwareGl
        ? { density: 0.35, terrainSegments: 72 }
        : this.lean
          ? { density: 0.55, terrainSegments: 96 }
          : { density: 1, terrainSegments: 144 }
    );
    this.scene.add(this.world.group);
    // Voids that hold nobody in this search
    if (this.lvl) for (const n of this.world.victimNodes) if (this.lvl.plan.vacant.includes(n.spec.id)) {
      n.spec = { ...n.spec, isLive: false };
      if (n.trapped) n.trapped.visible = false;
    }
    this.resetPositions();
  }

  private rebuildK9(): void {
    if (this.k9) {
      this.scene.remove(this.k9.root, this.k9.looseHarness);
      this.k9.dispose();
      this.k9 = null;
    }
    const scenario = SCENARIOS[this.scenarioId];
    const breed = BREEDS[this.breedId];
    this.k9 = new K9UnitModel(breed, scenario.teamCode, this.maxAnisotropy, this.k9Quality);
    this.k9.looseHarness.visible = false;
    this.scene.add(this.k9.root, this.k9.looseHarness);
    if (this.body) this.body.len = breed.lengthScale;
    this.syncK9();
  }

  private resetPositions(): void {
    const scenario = SCENARIOS[this.scenarioId];
    const zones = getDeploymentZones(scenario);
    const zone = zones.find((z) => z.id === this.deploymentZoneId) ?? zones[0];
    this.deploymentZoneId = zone.id;
    const [sx, , sz] = zone.position;
    this.playerPos.set(sx, this.world?.solids.floor(sx, sz, this.world.groundHeightAt(sx, sz)) ?? 0, sz);
    this.playerYaw = zone.yaw;
    this.playerPitch = -0.04;
    this.crouching = false;

    const sinY = Math.sin(zone.yaw);
    const cosY = Math.cos(zone.yaw);
    if (this.world) {
      this.body = new K9Body(this.world.solids);
      this.body.len = BREEDS[this.breedId].lengthScale;
      this.brain = new K9Brain(this.world.solids, this.body);
      const kx = sx - cosY * 1.35 - sinY * 0.7, kz = sz + sinY * 1.35 - cosY * 0.7;
      this.body.place(kx, kz, zone.yaw + Math.PI, this.world.groundHeightAt(kx, kz));
    }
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
    this.cameraMode = this.ownView;
    this.errand = null;
    this.vel.set(0, 0);
    this.chase.reset();
    this.k9CamIr = false;
    this.k9ViewReady = false;
    this.dressK9();
    this.syncK9();

    this.windFromDeg = scenario.windBaseDeg;
    this.windSpeedMs = scenario.windBaseSpeed;
    this.castYaw = zone.yaw;
    this.heelYaw = zone.yaw;
    this.heelSettled = false;
    this.k9ReactTimer = 0;
    this.k9PinpointTimer = 0;
    this.k9RewardTimer = 0;
    this.k9Speed = 0;
    this.brain?.reset();
    if (this.world) {
      this.scentSources = this.world.victimNodes.map((n) => ({
        x: n.spec.position[0], z: n.spec.position[2], strength: n.spec.isLive ? 1 : this.lvl?.plan.vacant.includes(n.spec.id) ? 0 : 0.5, active: true,
      }));
      this.accessPoints = this.world.victimNodes.map((n) => this.findAccess(n.spec.position[0], n.spec.position[2]));
      // The scent gets out through the gaps and runs along the walls it meets
      this.scentSources.forEach((s, i) => { s.vents = this.accessPoints[i]?.slice(0, 5); });
      const world = this.world;
      this.scentField.wall = (x, z) => { const g = world.groundHeightAt(x, z); return world.solids.solid(x, z, g + 0.35, g + 0.5) && world.solids.solid(x, z, g + 1.15, g + 1.35); };
      const [wx, wz] = this.windVector();
      this.scentField.reset(this.scentSources, wx, wz);
    }
    this.missionElapsed = 0;
    this.falseAlerts = 0;
    this.completionSent = false;
    this.aftershockActive = false;
    this.aftershockIntensity = 0;
    this.aftershocksTotal = 0;
    this.aftershocksSafe = 0;
    this.aftershockTimer = 38 + Math.random() * 20;
    this.supportChargesLeft = this.lvl ? 0 : USAR_TEAMS[this.teamLevel].supportCharges;
    this.acousticPingBearingDeg = null;
    this.acousticPingDistM = null;
    this.acousticPingTimer = 0;
    this.setupOps();
    this.trainingSteps = {
      report: false,
      windCheck: false,
      fanSearch: false,
      directCast: false,
      k9Cam: false,
      barkOrConfirm: false,
      markInsarag: false,
      hydrate: false,
    };
  }

  /** Splits the sector into numbered work areas around each structure, in the order command wants them worked. */
  private setupOps(): void {
    this.panel = null;
    this.areas = [];
    this.areaIdx = 0;
    this.asked = {};
    if (!this.world) return;
    const world = this.world, nodes = world.victimNodes, f = world.solids;
    // Confirmed live people first, then possible ones (worksite triage A, B, C)
    const orders = this.lvl ? stageOrders(this.lvl.plan) : [...opsFor(SCENARIOS[this.scenarioId]).areas].sort((a, b) => a.category.localeCompare(b.category));
    const radius = SCENARIOS[this.scenarioId].playRadius - 2;
    orders.forEach((o, i) => {
      const node = nodes.findIndex((n) => n.spec.id === o.spec);
      const [x, , z] = nodes[node].spec.position;
      const gap = Math.min(...nodes.filter((_, k) => k !== node).map((n) => Math.hypot(n.spec.position[0] - x, n.spec.position[2] - z)));
      const r = Math.min(7.5, gap / 2);
      const cells: WorkArea['cells'] = [];
      for (let cx = -r; cx <= r; cx += 1.1) for (let cz = -r; cz <= r; cz += 1.1) {
        if (Math.hypot(cx, cz) > r || Math.hypot(x + cx, z + cz) > radius) continue;
        const k = f.nearest(x + cx, z + cz, world.groundHeightAt(x + cx, z + cz), 0.45);
        if (k >= 0) { const p = f.point(k); cells.push({ x: p.x, z: p.z, y: p.y, done: false }); }
      }
      this.areas.push({
        orders: o, code: `A-${i + 1}`, node, x, z, r, state: i === 0 ? 'assigned' : 'pending', result: 'none', reported: false, secondPass: false, extraction: 'none', cells, covered: 0, surveyed: false,
      });
    });
  }

  private crewTeam(): string {
    return SCENARIOS[this.scenarioId].teamCode;
  }

  private aheadPoint(d: number): THREE.Vector3 {
    return new THREE.Vector3(this.playerPos.x - Math.sin(this.playerYaw) * d, this.playerPos.y + 0.4, this.playerPos.z - Math.cos(this.playerYaw) * d);
  }

  private readonly groundAt = (x: number, z: number, y: number): number => this.world?.solids.floor(x, z, y, 0.55) ?? 0;

  /** Walks the handler to a point by a clear way; any touch of the stick takes over. */
  private walkTo(x: number, z: number, stop: number, then: (() => void) | null): void {
    const path = this.crew?.route(this.playerPos.clone(), x, z) ?? [new THREE.Vector3(x, this.playerPos.y, z)];
    this.errand = { path, i: 0, stop, then, t: 0, end: new THREE.Vector3(x, this.playerPos.y, z), best: Infinity, still: 0 };
  }

  /** People and boards that only exist once the mission is on the ground. */
  private deployField(): void {
    this.clearField();
    if (!this.world) return;
    const f = this.world.solids, scenario = SCENARIOS[this.scenarioId];
    const zone = getDeploymentZones(scenario).find((z) => z.id === this.deploymentZoneId) ?? getDeploymentZones(scenario)[0];
    const npcs = this.world.usarNpcs.map((n): [number, number] => [n.group.position.x, n.group.position.z]);
    this.boards = new AreaBoards(this.areas, [zone.position[0], zone.position[2]], f, this.crewTeam(), this.maxAnisotropy);
    this.scene.add(this.boards.root);
    // Officer in charge, by the command tent, with the sector on a whiteboard
    const ic = this.world.usarNpcs.find((n) => n.role === 'ic')?.group.position ?? null;
    const q3 = this.isSoftwareGl ? 0.5 : this.lean ? 0.7 : 1;
    this.post = new CommandPost(f, this.playerPos, ic, [...npcs, ...this.boards.posts.map((p): [number, number] => [p[0], p[1]])], scenario.playRadius, q3, this.maxAnisotropy);
    this.scene.add(this.post.root);
    this.redrawBoard();
    npcs.push(...this.post.posts.map((p): [number, number] => [p[0], p[1]]), [this.post.spot.x, this.post.spot.z]);
    // Staging area: behind the handler's right shoulder, where three people and a litter fit
    const s = Math.sin(zone.yaw), c = Math.cos(zone.yaw);
    let home: THREE.Vector3 | null = null;
    for (const [side, back] of [[4.2, 0.6], [-4.4, 0.6], [5.2, -1.5], [-5.4, -1.5], [3.2, 2.4], [-3.2, 2.4], [6.5, 1], [-6.5, 1]]) {
      const x = zone.position[0] + c * side + s * back, z = zone.position[2] - s * side + c * back;
      if (Math.hypot(x, z) > scenario.playRadius - 3) continue;
      const y = f.floor(x, z, this.playerPos.y, 0.8);
      const ok = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([a, b]) => f.personFits(x + a, z + b, f.floor(x + a, z + b, y, 0.5), 1.75) && npcs.every(([nx, nz]) => Math.hypot(nx - x - a, nz - z - b) > 0.8));
      if (ok) { home = new THREE.Vector3(x, y, z); break; }
    }
    home ??= new THREE.Vector3(zone.position[0] + c * 2.6, this.playerPos.y, zone.position[2] - s * 2.6);
    this.crew = new ExtractionCrew(f, home, zone.yaw + Math.PI, npcs, this.isSoftwareGl ? 0.5 : this.lean ? 0.62 : 1);
    this.scene.add(this.crew.root);
    // The drone waits on the ground on the other side of the handler
    const dx = zone.position[0] * 2 - home.x, dz = zone.position[2] * 2 - home.z;
    const spot = f.nearest(dx, dz, this.playerPos.y, 4), at = spot >= 0 ? f.point(spot) : { x: dx, y: this.playerPos.y, z: dz };
    const by = f.nearest(at.x + 1, at.z + 0.6, at.y, 2.5), pl = by >= 0 ? f.point(by) : { x: at.x + 1, y: at.y, z: at.z + 0.6 };
    this.drone = new SurveyDrone(new THREE.Vector3(at.x, at.y, at.z), new THREE.Vector3(pl.x, pl.y, pl.z), this.isSoftwareGl ? 0.5 : this.lean ? 0.62 : 1, scenario.playRadius + 1, this.lean);
    this.scene.add(this.drone.root, this.drone.crew);
    const crew = this.crew;
    this.activity = new SceneActivity({
      field: f, world: this.world.group, ground: this.world.groundHeightAt, areas: this.areas, base: [zone.position[0], zone.position[2]],
      posts: [...npcs, [pl.x, pl.z], [home.x, home.z], [zone.position[0], zone.position[2]]], route: (from, x, z) => crew.route(from, x, z), radius: scenario.playRadius, detail: this.isSoftwareGl ? 0.5 : this.lean ? 0.55 : 0.85,
      practice: Boolean(scenario.isTraining),
    });
    this.scene.add(this.activity.root);
    crew.onLoaded = () => this.activity?.release();
    this.hush = 0;
    this.hushed = false;
    this.chatter = 26;
    this.chatterN = Math.floor(Math.random() * RADIO.es.length);
    this.body3 = new HandlerBody(this.isSoftwareGl ? 0.5 : this.lean ? 0.7 : 1);
    this.scene.add(this.body3.root);
    this.body3.place(this.playerPos, this.playerYaw + Math.PI, this.groundAt);
    this.trails = { handler: [], dog: [] };
    this.phone = null;
  }

  private clearField(): void {
    this.leaveDrone();
    this.audio.setDrone(0);
    if (this.drone) { this.scene.remove(this.drone.root, this.drone.crew); this.drone.dispose(); this.drone = null; }
    this.brief = null;
    this.audio.voice.stop();
    if (this.post) { this.scene.remove(this.post.root); this.post.dispose(); this.post = null; }
    if (this.body3) { this.scene.remove(this.body3.root); this.body3.dispose(); this.body3 = null; }
    this.audio.setEngine(0, 0);
    if (this.activity) { this.scene.remove(this.activity.root); this.activity.dispose(); this.activity = null; }
    if (this.crew) { this.scene.remove(this.crew.root); this.crew.dispose(); this.crew = null; }
    if (this.boards) { this.scene.remove(this.boards.root); this.boards.dispose(); this.boards = null; }
  }

  private get area(): WorkArea | null {
    return this.areas[this.areaIdx] ?? null;
  }

  private areaOf(node: number): WorkArea | null {
    return this.areas.find((a) => a.node === node) ?? null;
  }

  private labelOf(node: VictimWorldNode): string {
    return (this.world && this.areaOf(this.world.victimNodes.indexOf(node))?.code) || node.spec.voidLabel;
  }

  /** What is painted but command does not know yet. */
  private unreported(): WorkArea[] {
    return this.areas.filter((a) => a.result !== 'none' && !a.reported);
  }

  private views(): AreaView[] {
    return this.areas.map((a) => ({ code: a.code, name: a.orders.name[this.language], x: a.x, z: a.z, r: a.r, state: a.state, result: a.reported ? a.result : 'none', category: a.orders.category, extraction: a.extraction }));
  }

  private makePanel(kind: CommandPanel['kind'], title: string, lines: CommandLine[], confirm: string, questions: CommandPanel['questions'] = []): CommandPanel {
    const sc = SCENARIOS[this.scenarioId];
    const zone = getDeploymentZones(sc).find((z) => z.id === this.deploymentZoneId) ?? getDeploymentZones(sc)[0];
    return {
      kind, title, lines, confirm, questions, disclaimer: kind === 'orders' && !sc.isTraining ? opsText(this.language).exercise : null,
      areas: this.views(), current: this.area?.code ?? null, base: [zone.position[0], zone.position[2]], windToDeg: Math.round(normalizeDeg(this.windFromDeg + 180)), radius: sc.playRadius,
    };
  }

  private showPanel(p: CommandPanel): void {
    this.panel = p;
    this.phone = null;
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    for (const k of Object.keys(this.keys)) this.keys[k] = false;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.();
    this.emitHud();
  }

  /** Takes the phone out on a given screen, or puts it away. */
  public openPhone(tab: PhoneTab | null): void {
    if (this.phase !== 'playing' || this.panel || this.brief) return;
    if (tab && this.cameraMode === 'drone') { this.drone?.recall(); this.leaveDrone(); }
    this.phone = tab;
    if (tab) {
      this.touchMoveX = this.touchMoveY = 0;
      for (const k of Object.keys(this.keys)) this.keys[k] = false;
      if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public toggleMap(): void { this.openPhone(this.phone ? null : 'map'); }

  private phoneView(): PhoneView | null {
    if (!this.phone) return null;
    const o = this.ordersContent();
    return {
      tab: this.phone, title: o.title, disclaimer: SCENARIOS[this.scenarioId].isTraining ? null : opsText(this.language).exercise, lines: o.lines, questions: o.questions,
      canReplay: this.k9State === 'heel' && !this.send && !!this.post, map: this.phone === 'map' ? this.mapData() : null,
      level: this.lvl && { name: this.lvl.spec.name[this.language], pass: this.lvl.spec.pass[this.language], rules: [...this.lvl.seen].map((id) => ({ text: LESSONS[id].text[this.language], source: LESSONS[id].source[this.language] })) },
    };
  }

  private mapData(): SectorMap {
    const sc = SCENARIOS[this.scenarioId];
    const zone = getDeploymentZones(sc).find((z) => z.id === this.deploymentZoneId) ?? getDeploymentZones(sc)[0];
    const r1 = (v: number) => Math.round(v * 10) / 10;
    return {
      areas: this.views().map((v, i) => {
        const a = this.areas[i], mk = this.world!.victimNodes[a.node].spec.markingOffset;
        return { ...v, covered: a.covered, painted: a.result, access: a.surveyed ? THREE.MathUtils.radToDeg(Math.atan2(mk[0] - a.x, -(mk[2] - a.z))) : null, hazard: a.surveyed ? a.orders.hazard[this.language] : null };
      }),
      current: this.area?.code ?? null,
      cells: this.areas.flatMap((a) => a.cells.filter((c) => c.done).map((c): [number, number] => [r1(c.x), r1(c.z)])),
      handlerTrail: this.trails.handler, dogTrail: this.trails.dog,
      handler: { x: r1(this.playerPos.x), z: r1(this.playerPos.z), yawDeg: Math.round(normalizeDeg(-THREE.MathUtils.radToDeg(this.playerYaw))) },
      dog: [r1(this.k9Pos.x), r1(this.k9Pos.z)],
      crew: this.crew && this.crew.stage !== 'idle' ? [r1(this.crew.people[0].pos.x), r1(this.crew.people[0].pos.z)] : null,
      drone: this.drone?.flying ? [r1(this.drone.pos.x), r1(this.drone.pos.z)] : null,
      photo: this.drone?.photoUrl() ?? null,
      base: [zone.position[0], zone.position[2]], windToDeg: Math.round(normalizeDeg(this.windFromDeg + 180)), radius: sc.playRadius + 1,
    };
  }

  private updateTrails(): void {
    const add = (t: Array<[number, number]>, p: THREE.Vector3) => {
      const l = t[t.length - 1];
      if (l && Math.hypot(l[0] - p.x, l[1] - p.z) < 1.1) return;
      t.push([Math.round(p.x * 10) / 10, Math.round(p.z * 10) / 10]);
      // Long missions keep the whole route, coarser in its oldest half
      if (t.length > 1400) for (let i = 1; i < 500; i++) t.splice(i, 1);
    };
    add(this.trails.handler, this.playerPos);
    if (this.k9 && !this.k9.wearsHarness) add(this.trails.dog, this.k9Pos);
  }

  /** Asks the pilot for the drone, or gives its camera back. */
  public toggleDrone(): void {
    if (this.phase !== 'playing' || this.panel || this.brief || !this.drone || this.send) return;
    this.phone = null;
    const txt = UI_TEXT[this.language], d = this.drone;
    if (this.cameraMode === 'drone') { d.recall(); this.leaveDrone(); this.emitHud(); return; }
    if (d.flying) {
      if (d.returning) { this.showRadio(txt.msgDroneBusy, 'neutral', 3); return; }
    } else {
      const p = WEATHERS[this.weatherId].precipitation;
      if (p === 'rain' || p === 'snow') { this.showRadio(txt.msgDroneRain, 'warning', 3.4); this.emitHud(); return; }
      if (d.packs <= 0) { this.showRadio(txt.msgDroneEmpty, 'warning', 3.4); this.emitHud(); return; }
      d.launch(this.playerYaw);
    }
    this.cameraMode = 'drone';
    this.audio.playRadioConfirm(true);
    this.showRadio(txt.msgDroneUp, 'neutral', 3.6);
    this.emitHud();
  }

  public setClimb(v: number): void { this.climb = v; }

  private leaveDrone(): void {
    if (this.cameraMode === 'drone') this.cameraMode = this.ownView;
    this.climb = 0;
    this.handlerRig.headlamp.intensity = this.headlampOn ? 46 : 0;
  }

  private updateDrone(dt: number): void {
    const d = this.drone;
    if (!d) return;
    d.animateCrew(dt, this.elapsedTotal, this.playerPos);
    if (!d.flying) return;
    const own = this.cameraMode === 'drone' && !this.mapOpen;
    const k = this.keys, ax = (a: string, b: string, c: string, e: string) => (k[a] || k[b] ? 1 : 0) - (k[c] || k[e] ? 1 : 0);
    const fwd = own ? ax('KeyW', 'ArrowUp', 'KeyS', 'ArrowDown') || this.touchMoveY : 0, side = own ? ax('KeyD', 'ArrowRight', 'KeyA', 'ArrowLeft') || this.touchMoveX : 0;
    const climb = own ? (k['Space'] ? 1 : k['KeyC'] ? -1 : this.climb) : 0;
    const [wx, wz] = this.windVector();
    d.update(dt, side, fwd, climb, wx, wz, this.world!.groundHeightAt(d.pos.x, d.pos.z), this.elapsedTotal);
    const near = this.cameraMode === 'drone' ? 0.55 : 1 / (1 + (d.pos.distanceTo(this.camera.position) / 9) ** 2);
    this.audio.setDrone(d.flying ? near : 0, Math.hypot(fwd, side));
    if (d.survey(this.renderer, this.scene, [this.k9?.root, this.crew?.root, this.handlerRig.group, this.precip.group, this.directRing, this.chalkPoints, this.world!.backdrop.mesh])) {
      for (const a of this.areas) if (!a.surveyed && d.hasSeen(a.x, a.z)) {
        a.surveyed = true;
        this.showRadio(UI_TEXT[this.language].msgDroneArea.replace('{c}', a.code).replace('{h}', a.orders.hazard[this.language]), 'warning', 4.4);
      }
    }
    if (d.returning && this.cameraMode === 'drone') this.leaveDrone();
    if (!d.flying) { this.audio.setDrone(0); this.showRadio(UI_TEXT[this.language].msgDroneHome, 'success', 3.4); }
  }

  /** What command has told the pair so far, as it reads on the phone. */
  private ordersContent(): { title: string; lines: CommandLine[]; questions: PhoneView['questions'] } {
    const t = opsText(this.language), L = this.language, a = this.area, o = opsFor(SCENARIOS[this.scenarioId]);
    if (!a) return { title: t.ordersTitle, lines: [], questions: [] };
    const [wx, wz] = this.windVector(), first = this.areaIdx === 0 && this.missionElapsed < 1;
    const base = this.basePoint(), answers = this.answersFor(a);
    const all = this.areas.every((q) => q.state === 'worked');
    return {
      title: t.ordersTitle,
      lines: [
        { tone: 'body', label: t.situation, text: this.lvl ? stageSituation(this.lvl.plan, L) : o.situation[L] },
        ...(all ? [{ tone: 'order' as const, label: t.command, text: t.final }] : areaLines(a, L, first ? base : [this.playerPos.x, this.playerPos.z], first, t.assignment)),
        { tone: 'body', label: t.wind, text: `${L === 'es' ? 'Del' : 'From the'} ${bearingWord(-wx, -wz, L)}, ${this.windSpeedMs.toFixed(0)} m/s.` },
        { tone: 'body', label: t.signals, text: t.signalText },
        { tone: 'body', label: t.report, text: t.reportText },
      ],
      questions: all ? [] : this.questionList().map(([id, ask]) => ({ id, ask, answer: this.asked[id] ? answers[id] : null })),
    };
  }

  private questionList(): Array<[string, string]> {
    const t = opsText(this.language);
    const more = this.lvl?.spec.tactic ? INTERVIEW.map((q): [string, string] => [q.id, q.ask[this.language]]) : [];
    // Where to go in is for the handler to work out in the levels that ask for a tactic
    return more.length ? [['entered', t.askEntered], ['utilities', t.askUtilities], ...more] : [['entered', t.askEntered], ['utilities', t.askUtilities], ['where', t.askWhere]];
  }

  private answersFor(a: WorkArea): Record<string, string> {
    const L = this.language, o = opsFor(SCENARIOS[this.scenarioId]), mk = this.world!.victimNodes[a.node].spec.markingOffset;
    // The painted panel stands on the open side of each structure
    const more = Object.fromEntries(INTERVIEW.map((q) => [q.id, q.answers[(this.lvl?.plan.stage ?? 0) % q.answers.length][L]]));
    return { ...more, entered: o.entered[L], utilities: o.utilities[L], where: opsText(L).where(bearingWord(mk[0] - a.x, mk[2] - a.z, L)) };
  }

  private basePoint(): [number, number] {
    const zones = getDeploymentZones(SCENARIOS[this.scenarioId]), z = zones.find((q) => q.id === this.deploymentZoneId) ?? zones[0];
    return [z.position[0], z.position[2]];
  }

  /** The officer's whiteboard follows the operation. */
  private redrawBoard(): void {
    const [wx, wz] = this.windVector();
    this.post?.draw(this.areas, this.areas.every((a) => a.state === 'worked') ? null : this.area?.code ?? null, this.basePoint(), Math.atan2(wx, -wz), this.language, SCENARIOS[this.scenarioId].name[this.language]);
  }

  // ---------------------------------------------------------------- orders in person

  private briefLines(): BriefLine[] {
    const t = SPOKEN[this.language], L = this.language, a = this.area!, o = opsFor(SCENARIOS[this.scenarioId]), at = this.post!.at;
    const dx = a.x - at.x, dz = a.z - at.z, m = Math.round(Math.hypot(dx, dz)), d = bearingWord(dx, dz, L);
    const [wx, wz] = this.windVector(), first = this.areaIdx === 0;
    const name = a.orders.name[L], low = name.charAt(0).toLowerCase() + name.slice(1);
    return [
      { who: 'cmd', text: t.greet, shot: 'wide', gesture: 'greet' },
      { who: 'cmd', text: this.lvl ? stageSituation(this.lvl.plan, L) : o.situation[L], shot: 'ots', gesture: 'open' },
      { who: 'you', text: t.askArea, shot: 'you', gesture: 'rest' },
      { who: 'cmd', text: (first ? t.area : t.now)(a.code, low, m, d), shot: 'board', gesture: 'point', area: a },
      { who: 'cmd', text: `${t.cat[a.orders.category]} ${a.orders.intel[L]}`, shot: 'close', gesture: 'open' },
      { who: 'cmd', text: t.risk(a.orders.hazard[L]), shot: 'board', gesture: 'point', area: a },
      { who: 'cmd', text: t.wind(bearingWord(-wx, -wz, L), this.windSpeedMs.toFixed(0)), shot: 'dog', gesture: 'open' },
      { who: 'cmd', text: t.signals, shot: 'close', gesture: 'warn' },
      { who: 'cmd', text: t.report, shot: 'two', gesture: 'open' },
      { who: 'cmd', text: t.any, shot: 'ots', gesture: 'rest' },
    ];
  }

  private startBrief(replay: boolean): void {
    if (!this.post) return;
    this.phone = null;
    this.brief = { stage: replay ? 'talk' : 'site', lines: [], i: 0, t: 0, need: 0, speaking: false, heard: false, final: false, back: null, ask: 'questions' };
    if (replay) {
      this.brief.back = { pos: this.playerPos.clone(), yaw: this.playerYaw, dog: [this.body.x, this.body.z, this.body.yaw] };
      const q = this.post.spot;
      this.playerPos.copy(q);
      this.vel.set(0, 0);
      this.playerYaw = Math.atan2(-(this.post.at.x - q.x), -(this.post.at.z - q.z));
      const c = Math.cos(this.playerYaw), n = Math.sin(this.playerYaw), kx = q.x - c * 0.95 - n * 0.4, kz = q.z + n * 0.95 - c * 0.4;
      this.body.place(kx, kz, this.playerYaw + Math.PI, this.world!.groundHeightAt(kx, kz));
      this.syncK9();
      this.body3?.place(this.playerPos, this.playerYaw + Math.PI, this.groundAt);
      this.beginTalk();
    } else this.post.cut('site');
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock?.();
    this.emitHud();
  }

  private beginTalk(): void {
    const b = this.brief;
    if (!b || b.lines.length) return;
    this.errand = null;
    this.vel.set(0, 0);
    b.stage = 'talk';
    b.lines = this.briefLines();
    b.i = -1;
    this.nextLine();
  }

  private nextLine(): void {
    const b = this.brief!;
    b.i++;
    b.t = 0;
    const l = b.lines[b.i];
    if (!l) {
      if (b.final && this.askQuiz()) return;
      if (b.stage === 'bye') { if (b.final) { this.brief = null; this.audio.voice.stop(); this.finishMission(); } else this.finishBrief(); return; }
      b.stage = 'ask';
      b.i = b.lines.length - 1;
      this.emitHud();
      return;
    }
    this.post!.cut(l.shot);
    this.post!.say(l.gesture, l.area);
    if (l.who === 'you') this.body3?.trigger('nod');
    b.need = 0.9 + l.text.length * 0.052;
    b.heard = this.audio.voice.say(l.text, this.language, l.who, () => { if (this.brief === b) b.speaking = false; });
    b.speaking = b.heard;
    this.emitHud();
  }

  /** A tap on the scene: next line. */
  public advanceBrief(): void {
    const b = this.brief;
    if (!b) return;
    this.audio.unlock();
    if (b.stage === 'site') { b.t = 99; return; }
    if (b.stage === 'talk' || b.stage === 'bye') this.nextLine();
  }

  /** One of the handler's questions, or the go-ahead. */
  public answerBrief(id: string): void {
    const b = this.brief, a = this.area;
    if (!b || b.stage !== 'ask' || !a) return;
    const t = SPOKEN[this.language], lv = this.lvl;
    if (b.ask === 'found' || b.ask === 'empty') { this.answerQuiz(id); return; }
    if (id === 'go' && lv?.spec.tactic && !lv.side && this.areaIdx === 0 && !b.back) {
      // Nobody goes in without saying how
      b.ask = 'tactic';
      b.stage = 'talk';
      b.lines = [{ who: 'cmd', text: t.tactic, shot: 'board', gesture: 'point', area: a }];
      this.teach('tactic');
    } else if (b.ask === 'tactic') {
      const k = SIDES[Number(id)];
      if (!k || !lv) return;
      const [wx, wz] = this.windVector(), w = Math.hypot(wx, wz) || 1, c = (k[0] * wx + k[1] * wz) / w;
      lv.side = k;
      lv.res.entry = c > 0.6 ? 1 : c > -0.1 ? 0.5 : 0;
      b.ask = 'questions';
      b.stage = 'bye';
      b.lines = [{ who: 'you', text: t.sideSay(bearingWord(k[0], k[1], this.language)), shot: 'you', gesture: 'rest' }, { who: 'cmd', text: t.sideOk, shot: 'close', gesture: 'open' }, { who: 'cmd', text: t.bye, shot: 'two', gesture: 'open' }];
    } else if (id === 'go') {
      b.stage = 'bye';
      b.lines = [{ who: 'you', text: t.go, shot: 'you', gesture: 'rest' }, { who: 'cmd', text: t.bye, shot: 'two', gesture: 'open' }];
    } else {
      const q = this.questionList().find(([k]) => k === id);
      if (!q) return;
      if (!this.asked[id] && this.areaIdx === 0 && lv) lv.res.asked += 1;
      this.asked[id] = true;
      b.stage = 'talk';
      b.lines = [
        { who: 'you', text: q[1], shot: 'you', gesture: 'rest' },
        { who: 'cmd', text: this.answersFor(a)[id], shot: id === 'where' ? 'board' : 'close', gesture: id === 'where' ? 'point' : 'open', area: id === 'where' ? a : undefined },
        { who: 'cmd', text: t.more, shot: 'ots', gesture: 'rest' },
      ];
    }
    b.i = -1;
    this.nextLine();
  }

  public skipBrief(): void {
    if (!this.brief) return;
    if (this.brief.final) { this.brief = null; this.audio.voice.stop(); this.finishMission(); return; }
    const lv = this.lvl;
    if (lv?.spec.tactic && !lv.side && !this.brief.back) {
      // The scene can be skipped, the tactic cannot
      if (this.brief.ask === 'tactic' && this.brief.stage === 'ask') return;
      this.audio.voice.stop();
      if (this.brief.stage === 'site' || this.brief.stage === 'walk') this.beginTalk();
      this.brief.stage = 'ask';
      this.answerBrief('go');
      return;
    }
    this.finishBrief();
  }

  /** Questions of the final report: what the pair found and what it left empty. */
  private askQuiz(): boolean {
    const b = this.brief!, lv = this.lvl;
    if (!lv?.spec.quiz || lv.late || lv.res.quiz?.of === 2 || b.stage === 'ask') return false;
    const t = SPOKEN[this.language], first = !lv.res.quiz;
    if (first) this.teach('report');
    lv.res.quiz ??= { right: 0, of: 0 };
    b.ask = lv.res.quiz.of === 0 ? 'found' : 'empty';
    b.stage = 'talk';
    b.i = 0;
    b.t = 0;
    b.lines = [{ who: 'cmd', text: b.ask === 'found' ? t.quizFound : t.quizEmpty, shot: 'close', gesture: 'open' }];
    b.need = 0.4;
    b.heard = this.audio.voice.say(b.lines[0].text, this.language, 'cmd', () => { if (this.brief === b) b.speaking = false; });
    b.speaking = false;
    this.post!.cut('close');
    b.stage = 'ask';
    this.emitHud();
    return true;
  }

  private answerQuiz(id: string): void {
    const b = this.brief!, q = this.lvl!.res.quiz!, t = SPOKEN[this.language];
    const empty = this.areas.filter((a) => a.result === 'clear').map((a) => a.code);
    const ok = b.ask === 'found' ? Number(id) === this.areas.filter((a) => a.result === 'found').length : id === 'none' ? empty.length === 0 : empty.includes(id);
    q.of += 1;
    if (ok) q.right += 1;
    const say = this.quizChoices().find((c) => c.id === id)?.label ?? id;
    b.stage = 'talk';
    b.ask = 'questions';
    b.lines = [{ who: 'you', text: `${say}.`, shot: 'you', gesture: 'rest' }, { who: 'cmd', text: ok ? t.quizRight : t.quizWrong, shot: 'board', gesture: 'point' }];
    b.i = -1;
    this.nextLine();
  }

  private quizChoices(): Array<{ id: string; label: string }> {
    const t = SPOKEN[this.language];
    if (this.brief?.ask === 'found') return this.areas.map((_, i) => i).concat(this.areas.length).map((n) => ({ id: String(n), label: String(n) }));
    return [...this.areas.map((a) => ({ id: a.code, label: a.code })), { id: 'none', label: t.quizNone }];
  }

  /** Back at the post: the pair tells the officer how the sector was left. */
  private closingTalk(): void {
    if (!this.post || this.brief) return;
    const t = SPOKEN[this.language], open = this.areas.filter((a) => a.result === 'found' && a.extraction !== 'done').map((a) => a.code);
    this.phone = null;
    if (this.k9State !== 'heel') this.issueCommand('recall');
    const worked = this.areas.filter((a) => a.state === 'worked').length;
    this.brief = { stage: 'bye', lines: this.lvl?.late ? [
      { who: 'cmd', text: t.late, shot: 'wide', gesture: 'warn' },
      { who: 'you', text: t.lateYou(worked, this.areas.length), shot: 'you', gesture: 'rest' },
      { who: 'cmd', text: t.rest, shot: 'close', gesture: 'open' },
    ] : [
      { who: 'cmd', text: t.back, shot: 'wide', gesture: 'greet' },
      { who: 'you', text: t.done(this.areas.length, this.areas.filter((a) => a.result === 'found').length), shot: 'you', gesture: 'rest' },
      { who: 'cmd', text: open.length ? t.pending(open.join(', ')) : t.noPending, shot: 'close', gesture: 'open' },
      { who: 'cmd', text: t.rest, shot: this.k9State === 'heel' ? 'dog' : 'two', gesture: 'open' },
    ], i: -1, t: 0, need: 0, speaking: false, heard: false, final: true, back: null, ask: 'questions' };
    this.errand = null;
    this.vel.set(0, 0);
    this.nextLine();
  }

  public replayBrief(): void {
    if (this.phase !== 'playing' || this.brief || this.panel || this.k9State !== 'heel' || this.send) return;
    this.startBrief(true);
  }

  private finishBrief(): void {
    const b = this.brief!, a = this.area;
    this.audio.voice.stop();
    this.brief = null;
    this.errand = null;
    if (b.back) {
      this.playerPos.copy(b.back.pos);
      this.playerYaw = b.back.yaw;
      this.body.place(b.back.dog[0], b.back.dog[1], b.back.dog[2], this.world!.groundHeightAt(b.back.dog[0], b.back.dog[1]));
      this.syncK9();
    } else if (a) {
      // The view opens onto the ground they are sent to
      this.playerYaw = Math.atan2(-(a.x - this.playerPos.x), -(a.z - this.playerPos.z));
      this.playerPitch = -0.05;
      this.showRadio(`${a.code} · ${a.orders.name[this.language]}`, 'neutral', 4);
    }
    this.body3?.place(this.playerPos, this.playerYaw + Math.PI, this.groundAt);
    this.chase.reset();
    this.audio.playRadioConfirm(true);
    this.emitHud();
  }

  private updateBrief(dt: number): void {
    const b = this.brief, post = this.post;
    if (!post || !this.world) return;
    const talking = b !== null && (b.stage === 'talk' || b.stage === 'bye');
    const l = talking ? b.lines[b.i] : null;
    const mouth = l && (b!.speaking || (!b!.heard && b!.t < b!.need - 0.7)) ? 1 : 0;
    const eye = this.body3 && this.body3.actor.placed ? this.body3.actor.eye(this.eyeB) : this.eyeB.copy(this.playerPos).setY(this.playerPos.y + 1.6);
    post.updateOfficer(dt, this.elapsedTotal, l?.who === 'cmd' ? mouth : 0, eye, this.k9Pos, b !== null && b.stage !== 'site' && b.stage !== 'walk');
    this.youTalk = l?.who === 'you' ? mouth : 0;
    if (!b) return;
    b.t += dt;
    if (b.stage === 'site' && b.t > 3.6) {
      b.stage = 'walk';
      b.t = 0;
      this.chase.reset();
      this.walkTo(post.spot.x, post.spot.z, 0.3, () => this.beginTalk());
    } else if (b.stage === 'walk') {
      const d = Math.hypot(post.spot.x - this.playerPos.x, post.spot.z - this.playerPos.z);
      if (d < 0.75) this.beginTalk();
      else if (!this.errand && this.vel.length() < 0.05 && b.t > 3) { b.t = 0; this.walkTo(post.spot.x, post.spot.z, 0.3, () => this.beginTalk()); }
      else if (this.vel.length() > 0.05) b.t = Math.min(b.t, 1);
    } else if (talking && b.t > b.need && !b.speaking) this.nextLine();
    else if (talking && b.t > 16) this.nextLine();
    if (!this.brief || this.brief.stage === 'walk') return;
    if (this.brief.stage !== 'site') {
      const want = Math.atan2(-(post.at.x - this.playerPos.x), -(post.at.z - this.playerPos.z));
      this.playerYaw += Math.atan2(Math.sin(want - this.playerYaw), Math.cos(want - this.playerYaw)) * Math.min(1, dt * 5);
    }
    const a = this.area;
    post.updateCamera(dt, this.elapsedTotal, this.playerPos, this.k9Pos, _vecA.set(a?.x ?? 0, 0, a?.z ?? 0), this.camera.aspect);
  }

  private readonly eyeB = new THREE.Vector3();
  private youTalk = 0;
  private get cine(): boolean { return this.brief !== null && this.brief.stage !== 'walk'; }

  private briefView(): BriefView | null {
    const b = this.brief;
    if (!b) return null;
    const l = b.lines[b.i], sc = SCENARIOS[this.scenarioId], L = this.language;
    return {
      stage: b.stage, who: b.stage === 'site' || b.stage === 'walk' ? null : l?.who ?? null, text: b.stage === 'site' || b.stage === 'walk' ? '' : l?.text ?? '',
      title: sc.name[L], sub: sc.isTraining ? sc.region[L] : `${sc.referenceEvent[L]}. ${SPOKEN[L].exercise}`,
      choices: b.stage !== 'ask' ? [] : b.ask === 'tactic' ? SIDES.map((k, i) => ({ id: String(i), label: SPOKEN[L].side(bearingWord(k[0], k[1], L)) })) : b.ask !== 'questions' ? this.quizChoices() : [...this.questionList().filter(([id]) => !this.asked[id]).map(([id, label]) => ({ id, label })), { id: 'go', label: SPOKEN[L].goLabel }],
    };
  }

  public setVoice(on: boolean): void { this.audio.voice.setEnabled(on); this.emitHud(); }

  public askCommand(id: string): void {
    if (this.phone !== 'orders') return;
    this.asked[id] = true;
    this.audio.playRadioConfirm(true);
    this.body3?.trigger('radio');
    this.emitHud();
  }

  /** Radio button: the report if there is something to report, otherwise the current orders. */
  public openRadio(): void {
    if (this.phase !== 'playing' || this.panel || this.brief) return;
    this.handlerRig.triggerRadio();
    this.body3?.trigger('radio');
    this.audio.playRadioConfirm(true);
    const list = this.unreported();
    if (!list.length) {
      if (this.areas.every((a) => a.state === 'worked')) this.showFinal();
      else this.openPhone('orders');
      return;
    }
    const t = opsText(this.language);
    this.showPanel(this.makePanel('report', t.reportTitle(list.map((a) => a.code).join(', ')), list.map((a) => ({
      tone: 'order' as const, label: t.you,
      text: a.result === 'found' ? t.found(a.code, !a.orders.hidden) : t.clear(a.code, Math.round(a.covered * 100)),
    })), t.send));
  }

  /** The single button of the command panel. */
  public confirmPanel(): void {
    const p = this.panel;
    if (!p) return;
    this.panel = null;
    this.audio.unlock();
    if (p.kind === 'report') { this.sendReport(); return; }
    if (p.kind === 'final') { this.finishMission(); return; }
    this.audio.playRadioConfirm(true);
    this.emitHud();
  }

  private sendReport(): void {
    const t = opsText(this.language), L = this.language;
    const lines: CommandLine[] = [], say = (text: string, tone: CommandLine['tone'] = 'body') => lines.push({ tone, label: t.command, text });
    this.trainingSteps.report = true;
    this.audio.playRadioConfirm(true);
    const was = this.area;
    for (const a of this.unreported()) {
      const n = this.world!.victimNodes[a.node];
      if (a.result === 'clear' && n.spec.isLive) this.lvl?.missed.add(a.node);
      if (a.result === 'clear' && n.spec.isLive && !a.secondPass && !this.lvl) {
        // Command does not know better, but the relatives do: a blank area gets a second pass
        a.secondPass = true;
        a.result = 'none';
        a.cells.forEach((c) => { c.done = false; });
        a.covered = 0;
        say(t.second(a.code), 'risk');
        continue;
      }
      a.reported = true;
      a.state = 'worked';
      this.boards?.update(this.areas.indexOf(a), a, false);
      if (a.result === 'found') {
        say(`${t.replyFound(a.code)} ${t.worked(a.code)}`);
        a.extraction = 'queued';
        const acc = this.world!.solids, mk = n.spec.markingOffset;
        const dx = mk[0] - a.x, dz = mk[2] - a.z, d = Math.hypot(dx, dz) || 1;
        let ax = a.x + (dx / d) * 1.7, az = a.z + (dz / d) * 1.7;
        for (let k = 1.4; k < 3; k += 0.2) {
          const x = a.x + (dx / d) * k, z = a.z + (dz / d) * k;
          if (acc.personFits(x, z, acc.floor(x, z, this.world!.groundHeightAt(x, z), 0.6), 1.75)) { ax = x; az = z; break; }
        }
        this.crew?.send({
          area: this.areas.indexOf(a), x: a.x, z: a.z, ax, az,
          onFreed: () => {
            if (n.trapped) n.trapped.visible = false;
            if (n.cover) n.cover.visible = false;
            drawVictimMark(n.markingCanvas, a.code, n.spec.depthMeters, true);
            n.markingTexture.needsUpdate = true;
          },
        });
      } else {
        say(t.replyClear(a.code));
        this.boards?.update(this.areas.indexOf(a), a, true);
      }
    }
    if (was && was.state === 'worked') {
      const next = this.areas.findIndex((a) => a.state !== 'worked');
      if (next < 0) this.repliesNext = 'final';
      else {
        this.areaIdx = next;
        this.areas[next].state = 'assigned';
        lines.push(...areaLines(this.areas[next], L, [this.playerPos.x, this.playerPos.z], false, t.next));
        if (this.k9HeatStress > 62 || this.k9Stamina < 40) lines.push({ tone: 'care', label: t.care, text: t.careText });
        this.repliesNext = 'area';
        this.asked = {};
      }
    } else {
      this.repliesNext = 'stay';
      if (was && !lines.some((l) => l.tone === 'risk')) say(t.keep(was.code));
    }
    this.redrawBoard();
    if (this.repliesNext === 'final') {
      const open = this.areas.filter((a) => a.result === 'found' && a.extraction !== 'done').map((a) => a.code);
      lines.push({ tone: 'order', label: t.command, text: open.length ? t.finalPending(open.join(', ')) : t.final });
      this.showPanel(this.makePanel('reply', t.command, lines, t.go));
    } else this.showPanel(this.makePanel('reply', t.command, lines, t.go));
  }

  private showFinal(lines: CommandLine[] = []): void {
    const t = opsText(this.language);
    this.showPanel(this.makePanel('final', t.finalTitle, [...lines, { tone: 'order', label: t.command, text: t.final }], t.close));
  }

  /** Ground the dog has checked: where it has been, and what the wind brought to its nose. */
  private updateCoverage(dt: number): void {
    this.coverTimer -= dt;
    if (this.coverTimer > 0) return;
    this.coverTimer = 0.2;
    const st = this.k9State;
    if (st !== 'searching' && st !== 'fan_searching' && st !== 'directed' && st !== 'scent_tracking') return;
    const [wx, wz] = this.windVector(), w = Math.hypot(wx, wz) || 1;
    for (const a of this.areas) {
      if (a.state === 'worked' || Math.hypot(this.k9Pos.x - a.x, this.k9Pos.z - a.z) > a.r + 6) continue;
      let n = 0;
      for (const c of a.cells) {
        if (!c.done) {
          const dx = c.x - this.k9Pos.x, dz = c.z - this.k9Pos.z, d = Math.hypot(dx, dz);
          const up = d > 0.01 ? -(dx * wx + dz * wz) / (d * w) : 1;
          if (d < 2 || (d < 4.5 && up > 0.75)) c.done = true;
        }
        if (c.done) n++;
      }
      a.covered = a.cells.length ? n / a.cells.length : 1;
    }
  }

  private updateCrew(dt: number): void {
    if (!this.crew) return;
    this.crew.dock = this.activity?.dock ?? null;
    this.crew.update(dt, this.elapsedTotal, this.aftershockActive, this.playerPos);
    this.updateActivity(dt);
    const job = this.crew.job;
    this.areas.forEach((a, i) => {
      if (a.extraction === 'none' || a.extraction === 'done') return;
      if (job?.area === i) a.extraction = this.crew!.stage === 'in' ? 'moving' : this.crew!.stage === 'work' ? 'working' : this.crew!.stage === 'handover' ? 'done' : 'carrying';
      else if (!this.crew!.queued(i)) a.extraction = 'done';
      if ((a.extraction as string) === 'done') {
        this.boards?.update(i, a, true);
        if (!this.panel) this.showRadio(UI_TEXT[this.language].msgExtracted.replace('{c}', a.code), 'success', 4);
      }
    });
  }

  /** The rest of the operation: other people, the ambulance, the radio, and the silence after a find. */
  private updateActivity(dt: number): void {
    const act = this.activity;
    if (!act || !this.crew) return;
    if (this.hush > 0) {
      const was = this.hush;
      this.hush -= dt;
      if (was > 7.5 && this.hush <= 7.5) this.showRadio(UI_TEXT[this.language].msgHush, 'neutral', 3.6);
      for (const at of [6, 5.3, 4.6]) if (was > at && this.hush <= at) this.audio.playVictimTap(4);
      if (was > 3.6 && this.hush <= 3.6) this.showRadio(UI_TEXT[this.language].msgHushHeard, 'success', 3.4);
      if (this.hush <= 0) this.audio.playHorn('resume');
    }
    act.update(dt, this.elapsedTotal, { hush: this.hush > 0, freeze: this.aftershockActive, player: this.playerPos, dog: this.k9Pos, crew: this.crew.bodies(), weather: WEATHERS[this.weatherId], wind: this.windVector() });
    if (this.crew.stage === 'work') act.call();
    const e = act.engineAt(this.playerPos);
    this.audio.setEngine(e.level, e.effort);
    // Other people's radio traffic, only when nothing else needs the ear
    const st = this.k9State, busy = this.panel || this.brief || this.phone || this.radioMsg || this.hush > 0 || this.aftershockActive || this.send || (this.lvl?.spec.holdSec ?? 0) > 0 || st === 'alerting' || st === 'false_interest' || st === 'scent_tracking' || st === 'rewarded';
    if (!busy) this.chatter -= dt;
    if (this.chatter <= 0 && !busy) {
      this.chatter = 38 + Math.random() * 26;
      this.showRadio(RADIO[this.language][this.chatterN++ % RADIO.es.length], 'neutral', 4.2);
      this.audio.playRadioConfirm(true);
    }
  }

  /** Air velocity (m/s) in world axes; the compass gives where the wind comes FROM. */
  private windVector(): [number, number] {
    const toward = THREE.MathUtils.degToRad(this.windFromDeg + 180);
    return [Math.sin(toward) * this.windSpeedMs, -Math.cos(toward) * this.windSpeedMs];
  }

  /** Copies the simulated body to everything that draws or listens to the dog. */
  private syncK9(): void {
    if (!this.k9 || !this.body) return;
    this.k9Pos.set(this.body.x, this.body.y, this.body.z);
    this.k9Yaw = this.body.yaw;
    this.k9Speed = Math.abs(this.body.speed);
    this.k9.root.position.copy(this.k9Pos);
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
    const look = SKY_LOOK[id];
    this.sky.uniforms.uCover.value = look.cover;
    this.sky.uniforms.uSun.value = look.sun;
    this.curHaze = look.haze;
    (this.scene.fog as THREE.FogExp2).density = w.fogDensity;
    this.sunLight.intensity = w.sunIntensity * look.key;
    this.scene.environmentIntensity = look.env;
    this.hemiLight.intensity = w.hemiIntensity * HEMI_SHARE;
    this.renderer.toneMappingExposure = w.exposure;
    worldUniforms.uWet.value = w.precipitation === 'rain' ? 1 : 0;
    this.applyAtmosphere();
    this.sky.bakeEnvironment(this.scene);
    this.envBakes = [];
    this.headlampOn = w.nightMode;
    this.setFloodlights(id);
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
    this.body3?.trigger('radio');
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

  /** The tower is run up when there is no daylight to work by. */
  private setFloodlights(id: WeatherId): void {
    const k = WEATHERS[id].nightMode ? 110 : id === 'clear_dust' ? 8 : 30;
    this.world?.group.traverse((o) => { if (o.name === 'floodlight') { const l = o as THREE.PointLight; l.intensity = k; l.distance = k > 100 ? 32 : 22; } });
  }

  public setWeather(id: WeatherId): void {
    this.setFloodlights(id);
    this.weatherId = id;
    this.envBakes = [0.8, 2, 4.5].map((t) => this.elapsedTotal + t);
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
    if (this.lvl) return;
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
    this.look(dx * sens, dy * sens);
  }

  /** Turns the handler's head, or the drone and its camera while the pilot is showing it. */
  private look(dx: number, dy: number): void {
    if (this.mapOpen || this.cine) return;
    if (this.cameraMode === 'drone' && this.drone) {
      this.drone.yaw -= dx;
      this.drone.pitch = THREE.MathUtils.clamp(this.drone.pitch - dy, -1.5, 0.05);
      return;
    }
    this.playerYaw -= dx;
    this.playerPitch = THREE.MathUtils.clamp(this.playerPitch - dy, -1.15, 1.15);
  }

  public toggleCrouch(): void {
    this.crouching = !this.crouching;
    this.audio.playRadioConfirm(this.crouching);
    this.emitHud();
  }

  public triggerContextAction(): void {
    this.audio.unlock();
    if (this.cameraMode === 'drone' || this.mapOpen) return;
    const act = this.contextualPrompt?.action, a = this.area;
    if (act === 'brace') {
      this.issueCommand('stay');
      if (!this.crouching) { this.crouching = true; this.braced = true; }
      return;
    }
    if (act === 'base' && this.post) { this.walkTo(this.post.spot.x, this.post.spot.z, 0.4, () => this.closingTalk()); return; }
    if (act === 'wind') { this.triggerWindCheck(); return; }
    if (act === 'send' || act === 'recall') { this.issueCommand(act === 'send' ? 'search' : 'recall'); return; }
    if (act === 'dog') { this.walkTo(this.k9Pos.x, this.k9Pos.z, 1.7, null); return; }
    if ((act === 'go' || act === 'panel') && a && this.world) {
      const mk = this.world.victimNodes[a.node].spec.markingOffset;
      if (act === 'panel') this.walkTo(mk[0], mk[2], 1.3, null);
      else {
        // To the open side of the area, a few steps short of the rubble
        const [dx, dz] = this.lvl?.side ?? [mk[0] - a.x, mk[2] - a.z], d = Math.hypot(dx, dz) || 1, r = a.r * 0.85;
        this.walkTo(a.x + (dx / d) * r, a.z + (dz / d) * r, 1.2, null);
      }
      return;
    }
    if (act === 'mark') {
      this.tryMarkNearbyVoid();
    } else if (this.contextualPrompt?.action === 'report') {
      this.openRadio();
    } else {
      this.issueCommand('confirm');
    }
  }

  public toggleCameraMode(): void {
    if (this.phase !== 'playing' || !this.k9) return;
    if (this.cameraMode === 'drone') { this.toggleDrone(); return; }
    const order: CameraViewMode[] = ['side', 'handler', 'k9_cam'];
    this.setView(order[(order.indexOf(this.cameraMode) + 1) % order.length]);
  }

  /** Beside the handler, through the handler's eyes, or through the dog's. */
  public setView(view: CameraViewMode): void {
    if (this.phase !== 'playing' || !this.k9 || view === this.cameraMode || view === 'drone' || this.cine) return;
    if (this.cameraMode === 'drone') this.drone?.recall();
    this.cameraMode = view;
    if (view !== 'k9_cam') { this.ownView = view as 'handler' | 'side'; this.chase.reset(); }
    const isK9 = view === 'k9_cam';
    if (isK9) this.trainingSteps.k9Cam = true;
    this.k9ViewReady = false;
    if (isK9) this.showRadio(UI_TEXT[this.language].msgK9CamOn, 'neutral', 2.6);
    if (isK9 && document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock?.();
    }
    this.emitHud();
  }

  public toggleK9CamIr(): void {
    this.k9CamIr = !this.k9CamIr;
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
    this.radioMsg = null;
    this.deployField();
    // Start dog at heel ready for handler command
    this.k9Command = 'recall';
    this.k9State = 'heel';
    if (this.lvl) { const l = this.lvl; this.setStage(l.plan, this.carry); }
    if (this.carry) { this.k9Stamina = Math.min(100, this.carry.stamina + 12); this.k9HeatStress = Math.max(12, this.carry.heat - 12); }
    this.startBrief(false);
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
    this.clearField();
    this.resetPositions();
    this.emitHud();
  }

  public issueCommand(cmd: K9Command): void {
    if (this.phase !== 'playing' || !this.world || !this.k9 || this.panel || this.brief) return;
    this.audio.unlock();
    this.levelHears(cmd);
    this.handlerRig.triggerRadio();
    this.body3?.trigger('radio');
    const txt = UI_TEXT[this.language];
    if (cmd !== 'confirm' && cmd !== 'bark') this.k9RewardTimer = 0;

    // Obedience and distance set how fast the dog answers a new order
    const breedStats = BREEDS[this.breedId].stats;
    const dogDist = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
    if (cmd !== 'confirm' && cmd !== 'bark') {
      this.k9ReactTimer = 0.18 + (100 - breedStats.obedience) * 0.012 + Math.min(0.5, dogDist * 0.02);
    }
    // Once the dog is committed to scent the handler stays quiet and lets it work
    if ((cmd === 'bark' || cmd === 'search' || cmd === 'fan_search') && this.k9State === 'scent_tracking') {
      this.k9Drive = Math.max(20, this.k9Drive - 4);
      this.showRadio(txt.msgLetHimWork, 'warning', 3.4);
      this.emitHud();
      return;
    }

    // A dog works bare: the first send starts with the handler taking the harness off
    const sends = cmd === 'search' || cmd === 'fan_search' || cmd === 'direct';
    if (sends && this.k9.wearsHarness) {
      if (this.aftershockActive) return;
      if (this.send) this.send.cmd = cmd;
      else this.beginSend(cmd);
      return;
    }
    if (this.send && cmd !== 'confirm') {
      // Once the buckles are open the harness comes off anyway
      if (this.send.t > 0) return;
      this.send = null;
    }

    if (cmd === 'search') {
      this.k9Command = 'search';
      this.k9State = 'searching';
      this.castYaw = this.playerYaw;
      this.brain.newCast();
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('cast');
      this.body3?.trigger('cast', this.aheadPoint(8));
      this.audio.playWhistleCommand('single');
      this.showRadio(txt.msgSearch, 'neutral', 3.5);
    } else if (cmd === 'fan_search') {
      this.trainingSteps.fanSearch = true;
      this.k9Command = 'fan_search';
      this.k9State = 'fan_searching';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.castYaw = this.playerYaw;
      this.brain.newCast();
      this.handlerRig.triggerGesture('fan');
      this.body3?.trigger('fan', this.aheadPoint(8));
      this.audio.playWhistleCommand('double');
      this.showRadio(txt.msgFanSearch, 'neutral', 3.6);
    } else if (cmd === 'direct') {
      this.trainingSteps.directCast = true;
      this.k9Command = 'direct';
      this.k9State = 'directed';
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('cast');
      this.body3?.trigger('cast', this.aheadPoint(8));
      // Raycast center crosshair forward onto ground/rubble
      this.camera.quaternion.setFromEuler(_euler.set(this.playerPitch, this.playerYaw, 0, 'YXZ'));
      this.camera.updateMatrixWorld();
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
      const spot = this.world.solids.nearest(tx, tz, this.world.groundHeightAt(tx, tz), 5);
      if (spot >= 0) { const p = this.world.solids.point(spot); tx = p.x; tz = p.z; this.k9Target.set(p.x, p.y, p.z); }
      else this.k9Target.set(tx, this.world.groundHeightAt(tx, tz), tz);
      this.directRing.position.set(tx, this.k9Target.y + 0.12, tz);
      this.body3?.trigger('cast', this.k9Target);
      this.directRingTimer = 3.2;
      this.audio.playWhistleCommand('double');
      this.showRadio(txt.msgDirect, 'neutral', 3.0);
    } else if (cmd === 'recall') {
      this.k9Command = 'recall';
      this.k9State = 'heel';
      this.heelSettled = false;
      this.k9ActiveVictim = null;
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('recall');
      this.body3?.trigger('recall');
      this.audio.playWhistleCommand('recall');
      this.showRadio(txt.msgRecall, 'neutral', 3.0);
    } else if (cmd === 'stay') {
      this.k9Command = 'stay';
      this.k9State = this.aftershockActive ? 'aftershock_down' : 'staying';
      this.k9HydrateTimer = 0;
      this.handlerRig.triggerGesture('stay');
      this.body3?.trigger('stay');
      this.audio.playWhistleCommand('stay');
      this.showRadio(txt.msgStay, 'neutral', 2.8);
    } else if (cmd === 'bark') {
      this.trainingSteps.barkOrConfirm = true;
      this.k9BarkBurstTimer = 0.7;
      const dist = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
      this.audio.playDogBark(dist, false);
      this.k9.triggerBark();
      const scent = this.evaluateScentAt(this.k9Pos.x, this.k9Pos.z);
      if (scent.victim && scent.victim.spec.isLive && scent.strength > 0.6) {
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

  public tryMarkNearbyVoid(near = false): void {
    if (this.phase !== 'playing' || !this.world || this.panel || this.brief) return;
    const txt = UI_TEXT[this.language];
    const node = this.findNearestVictimNode(7.0, (v) => !v.marked && this.isLocated(v));
    const clear = node ? null : this.clearableArea();
    if (!node && !clear) {
      const a = this.area;
      const short = a && a.result === 'none' && Math.hypot(a.x - this.playerPos.x, a.z - this.playerPos.z) < a.r + 2;
      this.showRadio(short ? txt.msgCoverMore.replace('{c}', a.code).replace('{p}', String(Math.round(a.covered * 100))) : txt.msgNothingToMark, 'neutral', 3.4);
      return;
    }
    const target = node ?? this.world.victimNodes[clear!.node];
    // Paint reaches as far as an arm does: first walk up to the panel
    const mk = target.spec.markingOffset;
    if (this.body3 && !near && Math.hypot(mk[0] - this.playerPos.x, mk[2] - this.playerPos.z) > 1.9) {
      this.walkTo(mk[0], mk[2], 1.25, () => this.tryMarkNearbyVoid(true));
      this.emitHud();
      return;
    }
    this.vel.set(0, 0);
    const area = this.areaOf(this.world.victimNodes.indexOf(target));

    this.trainingSteps.markInsarag = true;
    if (node) {
      node.marked = true;
      drawVictimMark(node.markingCanvas, this.labelOf(node), node.spec.depthMeters, false);
      node.beaconLight.visible = true;
      node.beaconMat.color.setHex(0x22c55e);
      node.beaconMat.emissive.setHex(0x16a34a);
      node.beaconMat.emissiveIntensity = 1.0;
      if (!node.confirmed) {
        node.confirmed = true;
        this.k9Bond = Math.min(100, this.k9Bond + 4);
      }
      if (area) { area.result = 'found'; area.reported = false; }
    } else if (clear) {
      drawWorksiteBox(target.markingCanvas, { code: clear.code, team: this.crewTeam(), levels: ['ASR 3'], date: AreaBoards.today(), closed: false, note: this.language === 'es' ? '0 PERSONAS' : '0 PERSONS' });
      if (!target.spec.isLive) target.dismissed = true;
      clear.result = 'clear';
    }
    target.markingTexture.needsUpdate = true;
    target.markingMesh.visible = true;

    this.handlerRig.triggerSpray();
    this.body3?.trigger('spray', target.markingMesh.getWorldPosition(new THREE.Vector3()));
    this.audio.playSprayPaint();
    this.showRadio(node ? txt.msgMarked : txt.msgMarkedClear, 'success', 4.2);
    this.emitHud();
  }

  /** An area can be written off only when the dog has really covered it and shows no interest there. */
  private clearableArea(): WorkArea | null {
    const a = this.area;
    if (!a || a.result !== 'none' || a.covered < COVER_NEEDED || !this.world) return null;
    if (this.k9State === 'alerting' || (this.k9ActiveVictim && this.world.victimNodes.indexOf(this.k9ActiveVictim) === a.node)) return null;
    if (this.world.victimNodes[a.node].confirmed) return null;
    const mk = this.world.victimNodes[a.node].spec.markingOffset;
    return Math.hypot(mk[0] - this.playerPos.x, mk[2] - this.playerPos.z) < 5.5 ? a : null;
  }

  /** A void gets its victim mark once the dog has indicated a live person there. Seeing them is not needed. */
  private isLocated(v: VictimWorldNode): boolean {
    return v.spec.isLive && (v.confirmed || v.beaconLight.visible);
  }

  private handleConfirmAction(near = false): void {
    if (!this.world) return;
    const txt = UI_TEXT[this.language];

    // Prefer the node the dog is actively alerting/inspecting, or nearest within 6.5m
    const node = this.k9ActiveVictim ?? this.findNearestVictimNode(6.5, (v) => !v.confirmed && !v.dismissed);
    if (!node) return;
    // The handler has to reach the dog to verify the alert; it cannot be called from across the site
    const reach = Math.hypot(node.spec.position[0] - this.playerPos.x, node.spec.position[2] - this.playerPos.z);
    if (reach > 9) {
      this.showRadio(`${txt.msgGoToDog} (${Math.round(reach)} m)`, 'warning', 3.2);
      return;
    }

    if (this.lvl && this.k9State === 'alerting' && this.lvl.holdT < this.lvl.spec.holdSec) {
      this.showRadio(UI_TEXT[this.language].lvHoldOn, 'warning', 3);
      return;
    }
    // Close to the dog before saying yes: the handler listens and looks from there
    const gap = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
    if (this.body3 && !near && this.k9State === 'alerting' && gap > 2.3) {
      this.walkTo(this.k9Pos.x, this.k9Pos.z, 1.5, () => this.handleConfirmAction(true));
      return;
    }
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
        // The first find stops the whole site for a moment, to listen
        if (!this.hushed && !this.aftershockActive && this.activity) { this.hushed = true; this.hush = 11; this.audio.playHorn('quiet'); }
        // The find is paid at the source with the dog's toy, then it returns to the handler
        if (this.k9Command !== 'stay') {
          this.k9State = 'rewarded';
          this.k9RewardTimer = 5.4;
          this.k9Command = 'recall';
          this.k9ActiveVictim = null;
        }
      }
    } else {
      // False scent pocket
      if (this.k9State === 'false_interest' && !this.lvl?.spec.decide) {
        node.dismissed = true;
        this.k9Bond = Math.min(100, this.k9Bond + 3);
        this.audio.playRadioConfirm(true);
        this.showRadio(txt.msgDismissed, 'neutral', 3.6);
      } else {
        this.falseAlerts += 1;
        node.dismissed = true;
        this.audio.playRadioConfirm(false);
        if (this.lvl) this.teach('false');
        this.showRadio(txt.msgFalseAlert, 'warning', 4.0);
      }
      this.k9ActiveVictim = null;
      this.k9State = 'searching';
      this.k9Command = 'search';
      this.brain.newCast();
    }
  }

  /** The handler reads the dog and says there is nobody here. */
  public denyAlert(): void {
    const v = this.k9ActiveVictim;
    if (!this.world || !v || !this.lvl?.spec.decide || (this.k9State !== 'alerting' && this.k9State !== 'false_interest')) return;
    if (v.spec.isLive) this.lvl.missed.add(this.world.victimNodes.indexOf(v));
    v.dismissed = true;
    v.beaconLight.visible = false;
    this.audio.playRadioConfirm(true);
    this.showRadio(UI_TEXT[this.language].lvDenied, 'neutral', 3.4);
    this.k9ActiveVictim = null;
    this.k9State = 'searching';
    this.k9Command = 'search';
    this.brain.newCast();
    this.emitHud();
  }

  // ---------------------------------------------------------------- levels

  /** Sets up one search of a level, or goes back to free missions with null. */
  public setStage(plan: StagePlan | null, carry: { stamina: number; heat: number } | null = null): void {
    this.carry = plan?.tired ? carry : null;
    this.lvl = plan && {
      plan, spec: levelSpec(plan.level), seen: new Set(), lesson: null, side: null, judged: false, drill: 'wind', drillT: 0, holdT: 0, missed: new Set(), late: false,
      res: { found: 0, total: plan.areas.filter((a) => a.alive).length, falseAlarms: 0, missed: 0, helped: 0, recall: false, wind: false, asked: 0, askable: 0, entry: 0, entered: false, covered: 0, reported: false, quiz: null, timedOut: false, elapsedSec: 0, strainSec: 0, stamina: 100, heat: 12 },
    };
    if (!plan) return;
    const sc = SCENARIOS[plan.scenario];
    this.scenarioId = plan.scenario;
    this.weatherId = plan.weather ?? sc.defaultWeather;
    this.teamLevel = sc.recommendedTeamLevel;
    this.deploymentZoneId = getDeploymentZones(sc)[0].id;
    this.dynamicWeather = false;
  }

  /** Puts the menu back on the free mission that was chosen. */
  public showScenario(id: ScenarioId, weather: WeatherId, dynamic: boolean): void {
    const sc = SCENARIOS[id];
    this.scenarioId = id;
    this.weatherId = weather;
    this.dynamicWeather = dynamic;
    this.teamLevel = sc.recommendedTeamLevel;
    this.deploymentZoneId = getDeploymentZones(sc)[0].id;
    this.applyWeatherImmediate(weather);
    this.rebuildWorld();
    this.rebuildK9();
    this.emitHud();
  }

  private carry: { stamina: number; heat: number } | null = null;

  /** Shows a lesson once per search, with where it comes from. */
  private teach(id: LessonId): void {
    const lv = this.lvl;
    if (!lv || lv.seen.has(id)) return;
    lv.seen.add(id);
    lv.lesson = { id, t: 11 };
  }

  /** What an order means for the level: a second call, or a word to a dog that is already on scent. */
  private levelHears(cmd: K9Command): void {
    const lv = this.lvl, st = this.k9State;
    if (!lv || cmd === 'confirm' || this.aftershockActive) return;
    if (cmd !== 'hydrate' && (st === 'scent_tracking' || st === 'alerting')) { lv.res.helped += 1; lv.holdT = 0; this.teach('scent'); }
    if (cmd === 'recall') {
      const far = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z) > 3.5;
      if (lv.drill === 'back') { lv.drill = 'send'; this.showRadio(UI_TEXT[this.language].lvTwice, 'warning', 4.2); }
      else if (lv.drill !== 'done' && far && st !== 'heel' && st !== 'rewarded') lv.drill = 'back';
    }
  }

  private updateLevel(dt: number): void {
    const lv = this.lvl, st = this.k9State;
    if (!lv) return;
    if (lv.lesson && (lv.lesson.t -= this.panel || this.phone ? 0 : dt) <= 0) lv.lesson = null;
    if (this.brief || this.panel) return;
    const txt = UI_TEXT[this.language], S = lv.spec, a = this.area;
    if (this.trainingSteps.windCheck) this.teach('wind');
    if (this.send) this.teach('harness');
    if (st === 'scent_tracking') this.teach('scent');
    if (st === 'alerting') { lv.holdT += dt; this.teach(S.holdSec ? 'hold' : S.decide ? 'decide' : 'bark'); } else lv.holdT = 0;
    if (st === 'false_interest') this.teach('decide');
    if (this.contextualPrompt?.action === 'mark') this.teach(this.clearableArea() ? 'clear' : 'mark');
    if (st === 'searching' && !lv.judged && a) {
      // First send: was the wind read, and is the handler on the side that was announced?
      lv.judged = true;
      lv.res.wind = this.trainingSteps.windCheck;
      if (lv.side) {
        const dx = this.playerPos.x - a.x, dz = this.playerPos.z - a.z, d = Math.hypot(dx, dz) || 1;
        lv.res.entered = d < a.r + 9 && (dx * lv.side[0] + dz * lv.side[1]) / d > 0.45;
      }
      if (lv.plan.tired) this.teach('streak');
      if (lv.plan.weather === 'night_blackout') this.teach('night');
    }
    if (st !== 'heel' && st !== 'hydrating' && st !== 'staying' && (this.k9Stamina < 14 || this.k9HeatStress > 90)) lv.res.strainSec += dt;
    if (S.drill && lv.drill !== 'done') {
      const far = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
      lv.drillT += dt;
      if (lv.drill === 'wind' && this.trainingSteps.windCheck) lv.drill = 'send';
      else if (lv.drill === 'send' && (st === 'searching' || st === 'fan_searching')) { lv.drill = 'out'; lv.drillT = 0; }
      else if (lv.drill === 'out' && st === 'searching' && lv.drillT > 4 && far > 5) { lv.drill = 'recall'; this.teach('recall'); }
      else if ((lv.drill === 'out' || lv.drill === 'recall') && st !== 'searching' && st !== 'fan_searching') lv.drill = 'send';
      else if (lv.drill === 'back' && st === 'heel' && far < 2.6) { lv.drill = 'done'; lv.res.recall = true; this.showRadio(txt.lvRecallOk, 'success', 4); }
    }
    if (S.limitSec && !lv.late && this.missionElapsed >= S.limitSec && !this.areas.every((q) => q.state === 'worked')) {
      lv.late = true;
      this.errand = null;
      this.closingTalk();
    }
  }

  private levelResult(): SearchResult {
    const lv = this.lvl!, r = lv.res, qs = this.questionList();
    const live = this.world!.victimNodes.filter((n) => n.spec.isLive);
    return {
      ...r, found: live.filter((n) => n.confirmed).length, falseAlarms: this.falseAlerts, missed: [...lv.missed].filter((i) => !this.world!.victimNodes[i].confirmed).length,
      asked: lv.res.asked, askable: qs.length, covered: this.areas.reduce((q, a) => q + (a.result === 'found' ? 1 : a.covered), 0) / Math.max(1, this.areas.length),
      reported: this.areas.every((a) => a.reported), timedOut: lv.late, elapsedSec: Math.round(this.missionElapsed), strainSec: Math.round(r.strainSec), stamina: Math.round(this.k9Stamina), heat: Math.round(this.k9HeatStress),
    };
  }

  private levelHud(): LevelHud | null {
    const lv = this.lvl, L = this.language;
    if (!lv) return null;
    return {
      id: lv.plan.level, name: lv.spec.name[L], stage: lv.plan.stage, stages: lv.plan.stages, leftSec: lv.spec.limitSec ? Math.max(0, Math.ceil(lv.spec.limitSec - this.missionElapsed)) : null,
      found: this.world!.victimNodes.filter((n) => n.spec.isLive && n.confirmed).length, goal: lv.spec.pass[L],
      lesson: lv.lesson && { id: lv.lesson.id, text: LESSONS[lv.lesson.id].text[L], source: LESSONS[lv.lesson.id].source[L] },
    };
  }

  public triggerWindCheck(): void {
    if (this.phase !== 'playing') return;
    this.trainingSteps.windCheck = true;
    this.audio.unlock();
    this.audio.playWindPuff();
    this.chalkActiveTimer = 4.2;
    this.body3?.trigger('wind');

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

  private finishMission(): void {
    if (!this.world || this.completionSent) return;
    const liveNodes = this.world.victimNodes.filter((v) => v.spec.isLive);
    {
      this.completionSent = true;
      this.phase = 'debrief';
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock?.();
      }
      this.dressK9();
      const found = liveNodes.filter((v) => v.confirmed).length;

      const welfareScore = Math.round(
        THREE.MathUtils.clamp((this.k9Stamina * 0.4 + (100 - this.k9HeatStress) * 0.4 + this.k9Bond * 0.2), 20, 100)
      );
      const timeBonus = Math.max(0, 100 - Math.max(0, this.missionElapsed - 480) * 0.18);
      const falsePenalty = this.falseAlerts * 12;
      const aftershockBonus =
        this.aftershocksTotal > 0 ? (this.aftershocksSafe / this.aftershocksTotal) * 15 : 15;
      const overall = Math.round(
        THREE.MathUtils.clamp(welfareScore * 0.38 + timeBonus * 0.25 + aftershockBonus + 22 - falsePenalty - (liveNodes.length - found) * 18, 20, 100)
      );
      const grade: MissionDebrief['grade'] =
        overall >= 90 ? 'A+' : overall >= 78 ? 'A' : overall >= 62 ? 'B' : 'C';

      const debrief: MissionDebrief = {
        scenarioId: this.scenarioId,
        breedId: this.breedId,
        teamLevel: this.teamLevel,
        weatherId: this.weatherId,
        victimsConfirmed: found,
        areasWorked: this.areas.filter((a) => a.state === 'worked').length,
        areasTotal: this.areas.length,
        // The litter still on its way out counts: that team finishes on its own
        extracted: this.areas.filter((a) => a.extraction !== 'none').length,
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
        search: this.lvl ? this.levelResult() : null,
      };
      this.callbacks.onMissionComplete(debrief);
      this.emitHud();
    }
  }

  private showRadio(text: string, tone: 'neutral' | 'alert' | 'success' | 'warning', duration: number): void {
    this.radioMsg = { text, tone, timer: duration };
  }

  /** How keenly this dog smells right now: breed, weather, heat (a panting dog cannot sniff) and fatigue. */
  private noseGain(): number {
    const stats = BREEDS[this.breedId].stats;
    const heat = THREE.MathUtils.smoothstep(this.k9HeatStress, 55, 100) * 0.45;
    const tired = THREE.MathUtils.smoothstep(100 - this.k9Stamina, 60, 95) * 0.25;
    return (0.72 + stats.scentRange * 0.0045) * WEATHERS[this.weatherId].scentRangeFactor * (1 - heat) * (1 - tired);
  }

  /** Scent carried by the live plume to a point, and which void it comes from. */
  private evaluateScentAt(x: number, z: number): { strength: number; victim: VictimWorldNode | null } {
    if (!this.world) return { strength: 0, victim: null };
    this.world.victimNodes.forEach((n, i) => {
      if (this.scentSources[i]) this.scentSources[i].active = !(n.confirmed || n.dismissed);
    });
    const hit = this.scentField.sample(x, z, this.scentSources);
    return {
      strength: Math.min(1, hit.value * this.noseGain()),
      victim: hit.source >= 0 && hit.value > 0.02 ? this.world.victimNodes[hit.source] : null,
    };
  }

  /** Reachable ground closest to a buried victim: where scent escapes and where a dog can stand to alert. */
  private findAccess(vx: number, vz: number): NavPoint[] {
    const f = this.world!.solids, y = this.world!.groundHeightAt(vx, vz);
    const ring = f.ring(vx, vz, y, 4.5);
    if (ring.length) return ring;
    const i = f.nearest(vx, vz, y, 9);
    return [i >= 0 ? f.point(i) : { x: vx, y, z: vz, leap: false }];
  }

  private nearestAccess(idx: number, x: number, z: number): NavPoint {
    const list = this.accessPoints[idx] ?? [];
    let best = list[0] ?? { x, y: this.k9Pos.y, z, leap: false }, bd = Infinity;
    for (const p of list) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bd) { bd = d; best = p; }
    }
    return best;
  }

  /** The handler is solid too: slides along whatever stands in the way and never walks through the dog. */
  private settlePlayer(ox: number, oz: number): void {
    if (!this.world) return;
    const f = this.world.solids, p = this.playerPos;
    const tall = this.crouching ? 1.15 : 1.72;
    const maxR = SCENARIOS[this.scenarioId].playRadius - 1.5;
    const ok = (x: number, z: number): boolean => {
      // A person climbs waist-high ledges with their hands
      const y = f.floor(x, z, p.y, 0.9);
      return f.personFits(x, z, y, tall) && Math.hypot(x, z) <= maxR;
    };
    if (!ok(p.x, p.z) && ok(ox, oz)) {
      const dx = p.x - ox, dz = p.z - oz;
      let done = false;
      for (const a of [0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.5, -1.5]) {
        const c = Math.cos(a), s = Math.sin(a), k = Math.max(0.12, c);
        const x = ox + (dx * c - dz * s) * k, z = oz + (dx * s + dz * c) * k;
        if (ok(x, z)) { p.x = x; p.z = z; done = true; break; }
      }
      if (!done) { p.x = ox; p.z = oz; }
    } else {
      const r = Math.hypot(p.x, p.z);
      if (r > maxR) { p.x *= maxR / r; p.z *= maxR / r; }
    }
    // Nor through the people and gear of the command post
    for (const [x, z, q] of [...(this.post?.posts ?? []), ...(this.drone ? [[this.drone.pilot.pos.x, this.drone.pilot.pos.z, 0.22]] : []), ...(this.activity?.bodies() ?? [])]) {
      const d = Math.hypot(p.x - x, p.z - z), min = q + 0.2;
      if (d < min && d > 1e-3) { p.x = x + ((p.x - x) / d) * min; p.z = z + ((p.z - z) / d) * min; }
    }
    // Gives way to a dog that has nowhere to step aside
    this.body.setPeople([[p.x, p.z, 0.24]]);
    if (this.body.yieldTo(1 / 60)) {
      const gap = (x: number, z: number) => Math.min(...[-0.3, 0, 0.3, 0.5].map((o) => Math.hypot(this.body.x + Math.sin(this.body.yaw) * o - x, this.body.z + Math.cos(this.body.yaw) * o - z)));
      if (gap(p.x, p.z) < 0.36 && gap(ox, oz) > gap(p.x, p.z)) { p.x = ox; p.z = oz; }
    }
  }

  /** Sky, fog, sun and horizon always share the same colours. */
  private applyAtmosphere(): void {
    const u = this.sky.uniforms;
    u.topColor.value.copy(this.curSkyTop);
    u.bottomColor.value.copy(this.curSkyHorizon);
    u.sunColor.value.copy(this.curSunColor);
    u.groundColor.value.copy(this.curHemiGround);
    (this.scene.fog as THREE.FogExp2).color.copy(this.curFogColor).lerp(this.curSkyHorizon, 0.6);
    this.sunLight.color.copy(this.curSunColor);
    this.hemiLight.color.copy(this.curHemiSky);
    this.hemiLight.groundColor.copy(this.curHemiGround);
    this.skyLight
      .copy(this.curSunColor).multiplyScalar(this.sunLight.intensity * 0.12)
      .add(_colA.copy(this.curHemiSky).multiplyScalar(this.hemiLight.intensity * 0.75));
    u.uHaze.value = this.curHaze;
    this.world?.backdrop.setAtmosphere(this.curHaze, this.curSkyHorizon, this.skyLight);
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

    const fog = this.scene.fog as THREE.FogExp2;
    fog.density = THREE.MathUtils.damp(fog.density, w.fogDensity, 1.4, dt);

    this.sunLight.intensity = THREE.MathUtils.damp(this.sunLight.intensity, w.sunIntensity * SKY_LOOK[this.weatherId].key, 1.4, dt);
    this.scene.environmentIntensity = THREE.MathUtils.damp(this.scene.environmentIntensity, SKY_LOOK[this.weatherId].env, 1.4, dt);
    this.hemiLight.intensity = THREE.MathUtils.damp(this.hemiLight.intensity, w.hemiIntensity * HEMI_SHARE, 1.4, dt);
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

    const look = SKY_LOOK[this.weatherId];
    const su = this.sky.uniforms;
    su.uCover.value = THREE.MathUtils.damp(su.uCover.value, look.cover, 0.9, dt);
    su.uSun.value = THREE.MathUtils.damp(su.uSun.value, look.sun, 1.2, dt);
    this.curHaze = THREE.MathUtils.damp(this.curHaze, look.haze, 1.2, dt);
    const [wvx, wvz] = this.windVector();
    su.uDrift.value.x -= wvx * dt * 0.0011;
    su.uDrift.value.y -= wvz * dt * 0.0011;
    const isRain = w.precipitation === 'rain';
    worldUniforms.uTime.value = this.elapsedTotal;
    worldUniforms.uWind.value.set(wvx, wvz);
    // The ground wets quickly and dries slowly
    worldUniforms.uWet.value = THREE.MathUtils.damp(worldUniforms.uWet.value, isRain ? 1 : 0, isRain ? 0.35 : 0.03, dt);
    this.applyAtmosphere();
    if (this.envBakes.length && this.elapsedTotal > this.envBakes[0]) {
      this.envBakes.shift();
      this.sky.bakeEnvironment(this.scene);
    }
    const eye = this.cine && this.post ? this.post.camera : this.phase !== 'playing' || this.cameraMode === 'handler' ? this.camera : this.cameraMode === 'side' ? this.chase.camera : this.k9Camera;
    this.precip.update(
      dt, this.elapsedTotal, eye.position, w.precipitation, wvx, wvz, this.skyLight,
      this.renderer.domElement.height
    );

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

  private dressK9(): void {
    this.send = null;
    this.sendView = 0;
    if (!this.k9) return;
    this.k9.setHarness(true);
    this.k9.looseHarness.visible = false;
    this.handlerRig.reach(0, _vecA, _vecB);
  }

  private beginSend(cmd: K9Command): void {
    this.send = { cmd, t: 0, wait: 0, ok: 0, side: 1 };
    this.k9Command = 'recall';
    this.k9State = 'heel';
    this.heelSettled = false;
    this.k9ReactTimer = 0;
    this.k9HydrateTimer = 0;
    if (this.cameraMode === 'k9_cam') this.setView(this.ownView);
    const fits = (side: number) => {
      const p = this.sendSpot(side);
      return this.world!.solids.nearest(p.x, p.z, this.playerPos.y, 0.3) >= 0;
    };
    if (!fits(1) && fits(-1)) this.send.side = -1;
    this.showRadio(UI_TEXT[this.language].msgHarnessOff, 'neutral', 3.4);
    this.emitHud();
  }

  /** Beside the handler's knee, facing the ground it is about to search. side 1 = left. */
  private sendSpot(side: number): { x: number; z: number } {
    const s = Math.sin(this.playerYaw), c = Math.cos(this.playerYaw);
    return { x: this.playerPos.x - s * 0.5 - c * 0.46 * side, z: this.playerPos.z - c * 0.5 + s * 0.46 * side };
  }

  private sendView = 0;
  private readonly gripPos = new THREE.Vector3();
  private readonly gripQuat = new THREE.Quaternion();
  private readonly liftPos = new THREE.Vector3();
  private readonly liftQuat = new THREE.Quaternion();

  /** Kneel, open both buckles, lift the harness off and clip it to the belt. The order goes out as the dog is bare. */
  private updateSend(dt: number): void {
    const s = this.send, k9 = this.k9;
    if (!k9) return;
    const working = s !== null && s.t > 0 && s.t < SEND_LIFT + 0.3;
    this.sendView = THREE.MathUtils.damp(this.sendView, working ? 1 : 0, working ? 6.5 : 5, dt);
    // Until it goes back on, the harness hangs from the handler's belt
    if (!s && k9.looseHarness.visible) {
      if (this.cameraMode === 'handler' || !this.body3) k9.looseHarness.position.y = -50;
      else {
        this.body3.beltHook(k9.looseHarness.position, k9.looseHarness.quaternion);
        k9.looseHarness.position.y -= 0.16;
        k9.looseHarness.scale.set(0.4, 1, 0.86);
      }
    }
    if (this.sendView < 0.004 && !s) {
      this.sendView = 0;
      return;
    }
    const v = this.sendView, cam = this.camera;
    if (k9.wearsHarness) k9.harnessGrip(this.gripPos, this.gripQuat);
    cam.position.y -= (this.crouching ? 0.06 : 0.62) * v;
    _mat.lookAt(cam.position, _vecA.copy(this.gripPos).addScaledVector(_vecB.set(-Math.sin(this.playerYaw), 0, -Math.cos(this.playerYaw)), 0.22), _up);
    cam.quaternion.slerp(_quatA.setFromRotationMatrix(_mat), v * 0.92);
    cam.updateMatrixWorld();
    // Working at arm's length, the lamp is tipped away from the dog
    if (this.headlampOn) this.handlerRig.headlamp.intensity = 46 - 38 * v;

    const loose = k9.looseHarness;
    if (!s) {
      this.handlerRig.reach(0, _vecA, _vecB);
      return;
    }
    if (s.t <= 0) return;
    s.t += dt;
    const lift = THREE.MathUtils.smoothstep(s.t, SEND_OPEN, SEND_LIFT);
    const stow = THREE.MathUtils.smoothstep(s.t, SEND_LIFT - 0.12, SEND_END);
    if (s.t >= SEND_OPEN && k9.wearsHarness) {
      k9.setHarness(false);
      loose.visible = true;
      this.liftPos.copy(this.gripPos);
      this.liftQuat.copy(this.gripQuat);
      this.audio.playBuckle();
    }
    // Hands in camera space: at the buckles, then the right one carries the harness by its handle to the belt
    const toCam = (p: THREE.Vector3) => cam.worldToLocal(p);
    const across = _vecC.set(Math.cos(this.playerYaw), 0, -Math.sin(this.playerYaw));
    const right = _vecD, left = _vecE;
    if (k9.wearsHarness) {
      const work = Math.sin(s.t * 19) * 0.008 * THREE.MathUtils.smoothstep(s.t, 0.4, 0.6);
      right.copy(this.gripPos).addScaledVector(across, 0.13 + work);
      right.y -= 0.12;
      left.copy(this.gripPos).addScaledVector(across, -0.12 + work * 0.6);
      left.y -= 0.07 - work;
      this.workR.copy(right); this.workL.copy(left);
      toCam(right); toCam(left);
    } else {
      loose.position.copy(this.liftPos);
      loose.position.y += 0.24 * lift;
      if (this.cameraMode === 'side' && this.body3) this.body3.beltHook(_vecA, _quatB); else _vecA.set(0.46, -0.5, -0.34).applyMatrix4(cam.matrixWorld);
      loose.position.lerp(_vecA, stow);
      loose.quaternion.copy(this.liftQuat).slerp(_quatA.setFromAxisAngle(_up, this.playerYaw + Math.PI), lift);
      loose.scale.set(1 - 0.55 * lift, 1, 1 - 0.12 * lift);
      right.copy(loose.position);
      left.copy(this.liftPos).addScaledVector(across, -0.12);
      left.y += 0.02 - 0.05 * lift;
      this.workR.copy(right); this.workL.copy(left);
      toCam(right); toCam(left);
      left.lerp(_vecA.set(-0.36, -0.36, -0.5), THREE.MathUtils.smoothstep(lift, 0.1, 0.8));
    }
    this.handlerRig.reach(THREE.MathUtils.smoothstep(s.t, 0, 0.42) * (1 - THREE.MathUtils.smoothstep(s.t, SEND_END - 0.1, SEND_END + 0.12)), right, left, 0.2 + 0.62 * lift);
    if (s.t >= SEND_END + 0.12) {
      this.send = null;
      this.handlerRig.reach(0, right, left);
      if (!this.aftershockActive) this.issueCommand(s.cmd);
    }
  }

  private footing = 1;
  private readonly eyeA = new THREE.Vector3();

  private footfall(strength: number): void {
    const surf = this.weatherId === 'alpine_snow' ? 'snow' : this.scenarioId === 'hatay' ? 'concrete' : 'gravel';
    if (strength > 0.4) this.audio.playFootstep(surf);
  }

  /** One frame of an errand: which way to walk, slowing down on arrival. */
  private errandStep(dt: number): [number, number] {
    const e = this.errand!, p = this.playerPos;
    e.t += dt;
    const left = Math.hypot(e.end.x - p.x, e.end.z - p.z);
    // No way to get closer: this is as near as a person can stand
    if (this.moveSpeed > 0.4) e.still = Math.max(0, e.still - dt); else e.still += dt;
    if (left < e.stop || e.t > 40 || e.still > 1.1) {
      this.errand = null;
      e.then?.();
      return [0, 0];
    }
    while (e.i < e.path.length - 1 && Math.hypot(e.path[e.i].x - p.x, e.path[e.i].z - p.z) < 0.5) e.i++;
    const q = e.path[Math.min(e.i, e.path.length - 1)], dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz) || 1;
    const k = THREE.MathUtils.clamp((left - e.stop) / 0.8 + 0.3, 0.3, 1) * 0.72;
    // The view turns with the walk, without fighting the player
    const want = Math.atan2(-dx, -dz), turn = Math.atan2(Math.sin(want - this.playerYaw), Math.cos(want - this.playerYaw));
    this.playerYaw += turn * Math.min(1, dt * 2.4);
    return [(dx / d) * k, (dz / d) * k];
  }

  /** Hands, feet and eyes of the handler as seen from outside. */
  private updateBody(dt: number): void {
    const b = this.body3;
    if (!b || !this.world) return;
    // Legs follow what was really walked, not what the stick asked for
    const mx = (this.playerPos.x - this.lastPos.x) / Math.max(dt, 1e-3), mz = (this.playerPos.z - this.lastPos.y) / Math.max(dt, 1e-3), jump = Math.hypot(mx, mz) > 9;
    this.lastPos.set(this.playerPos.x, this.playerPos.z);
    this.shown.x = THREE.MathUtils.damp(this.shown.x, jump ? 0 : mx, 14, dt);
    this.shown.y = THREE.MathUtils.damp(this.shown.y, jump ? 0 : mz, 14, dt);
    const s = this.send, near = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
    b.actor.onStep = (k) => this.footfall(k);
    b.update(dt, {
      pos: this.playerPos, vx: this.shown.x, vz: this.shown.y, aim: this.playerYaw + Math.PI, crouching: this.crouching, shock: this.aftershockActive,
      dog: this.k9Pos, dogNear: near, rewarding: this.k9State === 'rewarded', watering: this.k9State === 'hydrating',
      phone: this.mapOpen, talkRadio: this.panel !== null, talk: this.youTalk,
      hands: s && s.t > 0 && s.t < SEND_LIFT + 0.25 ? { right: this.workR, left: this.workL, w: 1 } : null,
      eye: this.brief && this.brief.stage !== 'site' && this.brief.stage !== 'walk' && this.post ? this.post.officer.eye(this.eyeA) : null, ground: this.groundAt,
    }, this.elapsedTotal);
    const show = this.phase === 'playing' || this.phase === 'paused';
    b.root.visible = show && (this.cine || this.cameraMode !== 'handler') && !(!this.cine && this.cameraMode === 'side' && (this.chase.distance < 0.6 || this.chase.camera.position.distanceTo(b.actor.eye(this.eyeB)) < 0.85));
  }

  /** View from beside the handler. */
  private updateChase(dt: number): void {
    if (!this.world) return;
    const kneel = this.k9State === 'rewarded' && Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z) < 2.4 && this.moveSpeed < 0.4 ? 0.75 : 0;
    this.closeUp = THREE.MathUtils.damp(this.closeUp, Math.max(this.sendView, kneel), 5, dt);
    const px = this.playerPos.x, pz = this.playerPos.z, c = Math.cos(this.playerYaw), n = Math.sin(this.playerYaw);
    const dogSide = Math.sign((this.k9Pos.x - px) * -c + (this.k9Pos.z - pz) * n) || 1;
    this.chase.update(dt, {
      pos: this.playerPos, eye: this.crouching ? 1.15 : 1.62, yaw: this.playerYaw, pitch: this.playerPitch, dog: this.k9Pos, field: this.world.solids,
      bodies: [...(this.crew?.bodies() ?? []), ...(this.activity?.bodies() ?? []), ...(this.boards?.posts ?? []), ...(this.drone ? [[this.drone.pilot.pos.x, this.drone.pilot.pos.z, 0.24] as [number, number, number]] : []), ...this.world.usarNpcs.map((q): [number, number, number] => [q.group.position.x, q.group.position.z, 0.24]), ...(this.post?.posts ?? [])],
      close: this.closeUp, dogSide, aspect: this.camera.aspect,
    });
  }

  private closeUp = 0;
  private lvl: LevelState | null = null;
  private braced = false;
  private pushing = 0;
  private lunge = 0;
  /** Ground actually covered, which is what legs should show. */
  private readonly shown = new THREE.Vector2();
  private readonly lastPos = new THREE.Vector2();

  private updatePlayer(dt: number): void {
    const kbForward = (this.keys['KeyW'] || this.keys['ArrowUp'] ? 1 : 0) - (this.keys['KeyS'] || this.keys['ArrowDown'] ? 1 : 0);
    const kbStrafe = (this.keys['KeyD'] || this.keys['ArrowRight'] ? 1 : 0) - (this.keys['KeyA'] || this.keys['ArrowLeft'] ? 1 : 0);
    const hold = this.panel || this.mapOpen || this.cine || this.cameraMode === 'drone';
    const forward = hold ? 0 : kbForward !== 0 ? kbForward : this.touchMoveY;
    const strafe = hold ? 0 : kbStrafe !== 0 ? kbStrafe : this.touchMoveX;
    const sprinting =
      (Boolean(this.keys['ShiftLeft'] || this.keys['ShiftRight']) || this.touchSprinting) && !this.crouching;

    const mag = Math.min(1, Math.hypot(forward, strafe));
    const atDog = this.send && Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z) < 1.9;
    const len = Math.hypot(forward, strafe);
    let wx = 0, wz = 0;
    if (len > 0.02) {
      if (!hold) this.errand = null;
      const nf = forward / len, ns = strafe / len, sin = Math.sin(this.playerYaw), cos = Math.cos(this.playerYaw);
      wx = -sin * nf + cos * ns;
      wz = -cos * nf - sin * ns;
    } else if (this.errand) {
      [wx, wz] = this.errandStep(dt);
    }
    const going = Math.hypot(wx, wz);
    let pace = 0;
    if (going > 0.01 && !atDog) {
      // Nobody walks at one speed: broken or rising ground slows the step, firm ground lets it stretch
      const f = this.world?.solids, p = this.playerPos;
      if (f) {
        const h = [0.45, 0.9].map((q) => f.floor(p.x + (wx / going) * q, p.z + (wz / going) * q, p.y, 0.9));
        const rough = Math.abs(h[0] - p.y) + Math.abs(h[1] - h[0]), climb = Math.max(0, h[1] - p.y);
        this.footing = THREE.MathUtils.damp(this.footing, 1 - THREE.MathUtils.clamp(rough * 0.9 + climb * 0.35 - 0.04, 0, 0.5), 5, dt);
      }
      pace = (this.crouching ? 1.25 : sprinting ? 4.3 : 2.75) * this.footing * (kbForward !== 0 || kbStrafe !== 0 ? 1 : Math.max(0.3, len > 0.02 ? mag : Math.min(0.72, going))) * (1 + Math.sin(this.elapsedTotal * 0.9) * 0.04);
    }
    const tx = going > 0.01 ? (wx / going) * pace : 0, tz = going > 0.01 ? (wz / going) * pace : 0;
    // Weight has to be put in motion and stopped again
    const grip = pace > 0 ? 7 : 9.5;
    this.vel.x = THREE.MathUtils.damp(this.vel.x, tx, grip, dt);
    this.vel.y = THREE.MathUtils.damp(this.vel.y, tz, grip, dt);
    if (pace === 0 && this.vel.length() < 0.05) this.vel.set(0, 0);
    if (this.vel.lengthSq() > 1e-6) {
      const ox = this.playerPos.x, oz = this.playerPos.z;
      this.playerPos.x += this.vel.x * dt;
      this.playerPos.z += this.vel.y * dt;
      this.settlePlayer(ox, oz);
      let made = Math.hypot(this.playerPos.x - ox, this.playerPos.z - oz) / Math.max(dt, 1e-4);
      const v = this.vel.length();
      if (pace > 0.5 && made < v * 0.3 && this.world) {
        // Caught in a corner of the rubble: a longer step to whichever side opens the way
        const f = this.world.solids, tall = this.crouching ? 1.15 : 1.72, a0 = Math.atan2(this.vel.x, this.vel.y);
        for (const k of [0, 0.5, -0.5, 1, -1, 1.45, -1.45]) {
          const x = ox + Math.sin(a0 + k) * 0.2, z = oz + Math.cos(a0 + k) * 0.2;
          if (!f.personFits(x, z, f.floor(x, z, this.playerPos.y, 0.9), tall)) continue;
          this.playerPos.x += (x - this.playerPos.x) * Math.min(1, dt * 9);
          this.playerPos.z += (z - this.playerPos.z) * Math.min(1, dt * 9);
          this.lunge += dt;
          if (this.lunge > 0.25) { this.playerPos.x = x; this.playerPos.z = z; this.lunge = 0; }
          break;
        }
        made = Math.hypot(this.playerPos.x - ox, this.playerPos.z - oz) / Math.max(dt, 1e-4);
      } else this.lunge = 0;
      this.moveSpeed = THREE.MathUtils.damp(this.moveSpeed, made, 10, dt);
      // A dog told to stay in a narrow way makes room when its handler has to get by
      this.pushing = pace > 0.5 && made < 0.35 && Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z) < 1.3 ? this.pushing + dt : 0;
      if (this.pushing > 0.8 && this.k9State === 'staying') { this.k9State = 'heel'; this.k9Command = 'recall'; }
      if (!this.body3) {
        this.stepAccum += dt * (sprinting ? 2.6 : this.crouching ? 1.2 : 1.9);
        if (this.stepAccum >= 1) { this.stepAccum = 0; this.footfall(1); }
      }
    } else {
      this.moveSpeed = THREE.MathUtils.damp(this.moveSpeed, 0, 12, dt);
    }

    const groundY = this.world?.solids.floor(this.playerPos.x, this.playerPos.z, this.playerPos.y, 0.9) ?? 0;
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
    const workRate = this.k9State === 'searching' || this.k9State === 'fan_searching' || this.k9State === 'directed' || this.k9State === 'scent_tracking' ? 1.0 : 0.18;

    if (this.k9State === 'hydrating') {
      this.k9HydrateTimer -= dt;
      this.k9Speed = THREE.MathUtils.damp(this.k9Speed, 0, 8, dt);
      if (this.k9HydrateTimer <= 0) {
        this.k9State = 'heel';
        this.k9Command = 'recall';
      }
    } else {
      this.k9Stamina = THREE.MathUtils.clamp(
        this.k9Stamina - dt * (1.65 - (breed.stats.stamina / 100) * 0.72) * workRate * (this.lvl ? 0.42 : 1) + (workRate < 0.3 ? dt * (this.lvl ? 0.45 : 2.2) : 0),
        8,
        100
      );
      this.k9HeatStress = THREE.MathUtils.clamp(
        this.k9HeatStress + dt * heatFactor * (workRate > 0.5 ? (this.lvl ? 0.8 : 1.85) : this.lvl ? -0.4 : -0.85),
        4,
        100
      );
    }

    // The plume drifts with the live wind; the dog smells only what reaches its nose
    const [windX, windZ] = this.windVector();
    this.scentField.update(dt, this.scentSources, windX, windZ);
    const noseX = this.k9Pos.x + Math.sin(this.k9Yaw) * 0.45;
    const noseZ = this.k9Pos.z + Math.cos(this.k9Yaw) * 0.45;
    const scent = this.evaluateScentAt(noseX, noseZ);
    this.k9ScentStrength = THREE.MathUtils.damp(this.k9ScentStrength, scent.strength, 5, dt);

    // Gaits this dog has in it right now: breed, footing underfoot, tiredness and heat
    const field = this.world.solids, body = this.body;
    const agility = breed.stats.agility / 100, sp = breed.stats.speed / 100;
    const tired = THREE.MathUtils.smoothstep(this.k9Stamina, 5, 45) * (1 - 0.3 * THREE.MathUtils.smoothstep(this.k9HeatStress, 60, 95));
    let rough = 0;
    for (let k = 0; k < 6; k++) {
      const a = (k / 6) * Math.PI * 2;
      rough += Math.abs(field.floor(body.x + Math.cos(a) * 0.35, body.z + Math.sin(a) * 0.35, body.y) - body.y) / 6;
    }
    this.k9Footing = THREE.MathUtils.damp(this.k9Footing, 1 - Math.min(0.55, rough * (4.6 - 2.8 * agility)), 5, dt);
    const ease = this.k9Footing * (0.62 + 0.38 * tired);
    const walk = (0.95 + sp * 0.25) * (0.8 + 0.2 * ease), trot = (1.75 + sp * 0.75) * ease, gallop = (3.3 + sp * 2.1) * ease;

    let heading = body.yaw;
    let speedGoal = 0;
    let turnRate = 4.6;
    let accel = 5;
    let noseHigh = 0.4;
    let look: THREE.Vector3 | null = null;
    let posture = this.brain.posture;
    this.k9ReactTimer = Math.max(0, this.k9ReactTimer - dt);
    body.setPeople([[this.playerPos.x, this.playerPos.z, 0.24], ...(this.crew?.bodies() ?? []), ...(this.activity?.bodies() ?? []), ...(this.boards?.posts ?? []), ...(this.drone ? [[this.drone.pilot.pos.x, this.drone.pilot.pos.z, 0.24] as [number, number, number]] : []), ...(this.post?.posts ?? [])]);
    // Sent into its work area the dog ranges over that area, not around the handler's boots
    const cur = this.area;
    const onArea = cur && cur.state === 'assigned' && cur.result === 'none' && Math.hypot(cur.x - this.playerPos.x, cur.z - this.playerPos.z) < cur.r + 5 ? cur : null;
    const anchor = onArea ? [THREE.MathUtils.lerp(this.playerPos.x, onArea.x, 0.7), THREE.MathUtils.lerp(this.playerPos.z, onArea.z, 0.7)] : [this.playerPos.x, this.playerPos.z];
    const brainIn = {
      dt, handlerX: anchor[0], handlerZ: anchor[1], handlerMoving: this.moveSpeed > 0.4, castYaw: this.castYaw,
      windX, windZ, maxRadius: scenario.playRadius,
      range: onArea ? onArea.r + 1.5 : this.k9Command === 'fan_search' ? 16 : 13,
      gain: this.noseGain(), threshold: 0.17, scent: scent.strength,
      walk, trot, gallop, vigour: tired,
    };
    const beginTracking = (): void => {
      this.k9ActiveVictim = scent.victim;
      this.k9State = 'scent_tracking';
      this.k9PinpointTimer = 0;
      this.k9NearD = 9;
      this.k9NearT = 0;
      this.k9Compare = null;
      this.k9Compared = 0;
      this.brain.beginTrack();
    };
    const eyeY = this.playerPos.y + (this.crouching ? 1.0 : 1.6);
    const atHandler = () => _vecC.set(this.playerPos.x, eyeY, this.playerPos.z);
    const still = (): void => { posture = { noseHigh: 0.5, headYaw: 0, low: 0, tail: 0.3, gesture: 'none', glance: false }; };

    if (this.k9State === 'rewarded') {
      still();
      this.k9RewardTimer -= dt;
      look = atHandler();
      heading = Math.atan2(this.playerPos.x - body.x, this.playerPos.z - body.z);
      if (this.k9RewardTimer <= 0) {
        this.k9State = 'heel';
        this.heelSettled = false;
      }
    } else if (this.k9State === 'staying' || this.k9State === 'aftershock_down' || this.k9State === 'hydrating') {
      still();
      look = this.k9State === 'hydrating' ? null : atHandler();
    } else if (this.k9ReactTimer > 0) {
      // Hears the order: checks in with the handler, then goes
      still();
      posture.glance = true;
      look = atHandler();
      speedGoal = Math.max(0, body.speed) * 0.5;
    } else if (this.send) {
      // Stands beside the handler's knee and waits for the harness to come off
      still();
      posture.noseHigh = 0.62;
      posture.tail = 0.75;
      const s = this.send, p = this.sendSpot(s.side), d = Math.hypot(p.x - body.x, p.z - body.z);
      const ahead = this.playerYaw + Math.PI;
      heading = ahead;
      if (s.t <= 0) {
        s.wait += dt;
        const near = Math.hypot(this.playerPos.x - body.x, this.playerPos.z - body.z);
        const h = d > 0.2 ? body.steer(dt, p.x, p.z, this.playerPos.y) : null;
        const arrived = d <= 0.2 || s.ok > 0 || (near < 1.05 && (h === null || body.left < 0.12 || s.wait > 2.4));
        if (!arrived) {
          heading = h ?? body.avoid(Math.atan2(p.x - body.x, p.z - body.z), 1);
          speedGoal = d > 6 ? gallop : d > 2 ? trot : Math.min(trot, Math.max(0.55, d * 1.6));
          turnRate = 6;
        } else body.clear();
        const turned = Math.abs(Math.atan2(Math.sin(ahead - body.yaw), Math.cos(ahead - body.yaw)));
        s.ok = arrived && this.moveSpeed < 0.4 && !this.aftershockActive && (turned < 0.4 || s.ok > 0.9) ? s.ok + dt : arrived ? s.ok + dt * 0.4 : 0;
        if ((s.ok > 0.25 && (turned < 0.4 || s.ok > 1.2)) && this.moveSpeed < 0.4) s.t = 1e-3;
        else if (s.wait > 14 && near > 1.05) {
          // No way to reach the handler: tells them to go to the dog
          this.send = null;
          this.showRadio(UI_TEXT[this.language].msgHarnessFar, 'warning', 3.4);
        }
      } else body.clear();
    } else if (this.k9Command === 'recall') {
      // Close position at the handler's left. It follows the handler's path, not every glance
      still();
      const yawGap = Math.atan2(Math.sin(this.playerYaw - this.heelYaw), Math.cos(this.playerYaw - this.heelYaw));
      if (this.moveSpeed > 0.4 || Math.abs(yawGap) > 1.2) this.heelYaw += yawGap * Math.min(1, dt * 2.6);
      const sin = Math.sin(this.heelYaw);
      const cos = Math.cos(this.heelYaw);
      const hx = this.playerPos.x - cos * 0.95 - sin * 0.75;
      const hz = this.playerPos.z + sin * 0.95 - cos * 0.75;
      const d = Math.hypot(hx - body.x, hz - body.z);
      if (d < 0.32) this.heelSettled = true;
      else if (d > 0.95) this.heelSettled = false;
      if (!this.heelSettled) {
        const h = body.steer(dt, hx, hz, this.playerPos.y);
        heading = h ?? body.avoid(Math.atan2(hx - body.x, hz - body.z), 1);
        // No route to the exact spot (a wall at the handler's side): being close is good enough
        if (body.left < 0.25 && d < 2.2) this.heelSettled = true;
        speedGoal = d > 6 ? gallop : d > 2 ? Math.max(trot, this.moveSpeed * 1.1) : Math.min(trot, Math.max(0.6, d * 1.5 + this.moveSpeed * 0.75));
        accel = d > 6 ? 7 : 4.5;
        turnRate = 5.5;
      } else {
        body.clear();
        heading = this.heelYaw + Math.PI;
        turnRate = 2.6;
      }
      posture.noseHigh = 0.6;
      if (this.moveSpeed < 0.3) look = atHandler();
    } else if (this.k9Command === 'direct' && this.k9State === 'directed') {
      const d = Math.hypot(this.k9Target.x - body.x, this.k9Target.z - body.z);
      const h = body.steer(dt, this.k9Target.x, this.k9Target.z, this.k9Target.y);
      still();
      posture.noseHigh = 0.7;
      heading = h ?? body.yaw;
      speedGoal = body.left > 5 ? gallop : Math.max(0.9, Math.min(trot * 1.1, body.left * 1.3));
      accel = 6.5;
      if (scent.victim && scent.strength > 0.3) beginTracking();
      else if (d < 0.8 || h === null) {
        this.k9Command = 'search';
        this.k9State = 'searching';
        this.castYaw = this.playerYaw;
        this.brain.newCast();
      }
    } else if (this.k9State === 'alerting' && this.k9ActiveVictim) {
      // Focused bark alert: stays at the source and keeps barking until the handler arrives
      still();
      const vPos = this.k9ActiveVictim.spec.position;
      this.k9AlertT -= dt;
      if (this.k9AlertT <= 0) {
        // Never a statue: shuffles, squares up again, throws a look back at the handler
        this.k9AlertT = 0.7 + Math.random() * 2.2;
        this.k9AlertYaw = (Math.random() - 0.5) * 0.9;
        this.k9AlertPoke = Math.random() < 0.22;
        // Now and then works its way round to another opening of the same void
        const near = (this.accessPoints[this.world.victimNodes.indexOf(this.k9ActiveVictim)] ?? []).filter((p) => { const d = Math.hypot(p.x - body.x, p.z - body.z); return d > 0.35 && d < 1.2; });
        this.k9AlertSpot = Math.random() < 0.18 && near.length ? near[Math.floor(Math.random() * near.length)] : null;
      }
      heading = Math.atan2(vPos[0] - body.x, vPos[2] - body.z) + this.k9AlertYaw;
      turnRate = 2.4;
      if (this.k9AlertSpot) {
        const h = body.steer(dt, this.k9AlertSpot.x, this.k9AlertSpot.z, this.k9AlertSpot.y);
        if (h === null || body.left < 0.2) this.k9AlertSpot = null;
        else { heading = h; speedGoal = 0.85; turnRate = 5; }
      }
      const resting = this.k9BarkTimer > 0.6 && !this.k9AlertSpot;
      if (resting && this.k9AlertPoke) posture = this.brain.sniffGap(dt, 0.8);
      posture.glance = resting && !this.k9AlertPoke && this.k9AlertYaw > 0.3;
      posture.tail = 1;
      look = posture.gesture === 'poke' ? null : posture.glance ? atHandler() : _vecC.set(vPos[0], body.y + 0.25, vPos[2]);
      this.k9BarkTimer -= dt;
      if (this.k9BarkTimer <= 0) {
        const distToPlayer = Math.hypot(body.x - this.playerPos.x, body.z - this.playerPos.z);
        this.audio.playDogBark(distToPlayer, true);
        this.k9.triggerBark();
        this.k9BarksInBout += 1;
        const boutOver = this.k9BarksInBout >= 7 + Math.floor(Math.random() * 9);
        this.k9BarkTimer = boutOver ? 0.75 + Math.random() * 0.6 : 0.34 + Math.random() * 0.3;
        if (boutOver) this.k9BarksInBout = 0;
      }
    } else if (this.k9State === 'false_interest' && this.k9ActiveVictim) {
      // Residual scent: sniffs, finds no live person, never commits to a sustained bark
      still();
      const vPos = this.k9ActiveVictim.spec.position;
      this.k9AlertT -= dt;
      if (this.k9AlertT <= 0) {
        // Checks it from several sides, nose in and out, without committing
        this.k9AlertT = 0.4 + Math.random() * 1.3;
        this.k9AlertYaw = (Math.random() - 0.5) * 1.3;
        this.k9AlertPoke = Math.random() < 0.6;
        const near = (this.accessPoints[this.world.victimNodes.indexOf(this.k9ActiveVictim)] ?? []).filter((p) => { const d = Math.hypot(p.x - body.x, p.z - body.z); return d > 0.35 && d < 1.8; });
        this.k9AlertSpot = Math.random() < 0.45 && near.length ? near[Math.floor(Math.random() * near.length)] : null;
      }
      heading = Math.atan2(vPos[0] - body.x, vPos[2] - body.z) + this.k9AlertYaw;
      turnRate = 2;
      if (this.k9AlertPoke && !this.k9AlertSpot) posture = this.brain.sniffGap(dt, 0.05);
      else { posture.noseHigh = 0.35; posture.headYaw = this.k9AlertYaw * 0.8; posture.tail = 0.12; }
      if (this.k9AlertSpot) {
        const h = body.steer(dt, this.k9AlertSpot.x, this.k9AlertSpot.z, this.k9AlertSpot.y);
        if (h === null || body.left < 0.2) this.k9AlertSpot = null;
        else { heading = h; speedGoal = 0.7; turnRate = 4; look = null; }
      }
      this.k9BarkTimer -= dt;
      if (this.k9BarkTimer <= 0) {
        // After assessing it, a trained dog leaves dead scent on its own
        const node = this.k9ActiveVictim;
        const handlerFar = Math.hypot(vPos[0] - this.playerPos.x, vPos[2] - this.playerPos.z) > 8.5;
        if (handlerFar) {
          node.dismissed = true;
          this.k9ActiveVictim = null;
          this.k9State = 'searching';
          this.k9Command = 'search';
          this.brain.newCast();
        }
        this.k9BarkTimer = 5;
      }
    } else if (this.k9State === 'scent_tracking' && this.k9ActiveVictim) {
      const v = this.k9ActiveVictim;
      const idx = this.world.victimNodes.indexOf(v);
      if (this.k9Compare && this.k9NearT > 5) this.k9Compare = null;
      const ap = this.k9Compare ?? this.nearestAccess(idx, body.x, body.z);
      const dist = Math.hypot(ap.x - body.x, ap.z - body.z);
      if (v.confirmed || v.dismissed) {
        this.k9ActiveVictim = null;
        this.k9State = 'searching';
        this.k9Command = 'search';
      } else if (this.k9PinpointTimer > 0 || (dist < 0.5 && Math.abs(ap.y - body.y) < 0.4) || (this.k9NearT > 13 && dist < 3)) {
        // Pinpoints nose-down at the opening before it commits
        posture = this.brain.sniffGap(dt, 0.75);
        heading = Math.atan2(v.spec.position[0] - body.x, v.spec.position[2] - body.z) + Math.sin(this.k9PinpointTimer * 3.1) * 0.22;
        turnRate = 2.6;
        this.k9PinpointTimer += dt;
        if (this.k9PinpointTimer > this.k9PinpointNeed) {
          this.k9PinpointTimer = 0;
          this.k9PinpointNeed = 0.9 + Math.random() * 1.5;
          // Compares the scent at the other gaps and settles on the strongest one
          const alt = this.k9Compared >= 2 || !v.spec.isLive || this.k9NearT > 5 ? [] : this.accessPoints[idx].filter((p) => { const d = Math.hypot(p.x - body.x, p.z - body.z); return d > 0.6 && d < 2.6; });
          const from = (p: { x: number; z: number }) => Math.hypot(p.x - v.spec.position[0], p.z - v.spec.position[2]);
          const best = alt.reduce<NavPoint | null>((a, p) => (!a || from(p) < from(a) ? p : a), null);
          if (alt.length && (this.k9Compared === 0 ? Math.random() < 0.65 : from(best!) < from(body) - 0.15)) {
            this.k9Compare = this.k9Compared === 0 ? alt[Math.floor(Math.random() * alt.length)] : best;
            this.k9Compared += 1;
            this.k9PinpointNeed = 0.5 + Math.random() * 0.8;
            this.k9NearD = 9;
            this.k9NearT = 0;
          } else {
          this.k9Compare = null;
          this.k9AlertT = 1.5;
          this.k9AlertSpot = null;
          if (v.spec.isLive) {
            this.k9State = 'alerting';
            this.k9BarkTimer = 0.1;
            this.k9BarksInBout = 0;
            v.beaconLight.visible = true;
            v.beaconMat.color.setHex(0xf59e0b);
            v.beaconMat.emissive.setHex(0xd97706);
            v.beaconMat.emissiveIntensity = 1.25;
            this.showRadio(this.lvl?.spec.tactic ? UI_TEXT[this.language].lvDogMarks : UI_TEXT[this.language].msgDogAlert, 'alert', 4.5);
          } else {
            this.k9State = 'false_interest';
            this.k9BarkTimer = 6;
            this.showRadio(this.lvl?.spec.tactic ? UI_TEXT[this.language].lvDogMarks : UI_TEXT[this.language].msgDogInterest, this.lvl?.spec.tactic ? 'alert' : 'warning', 4.2);
          }
          }
        }
      } else {
        // Near the source but not getting any closer: tries another opening, and in the end indicates from where it is
        if (dist < 4) {
          if (dist < this.k9NearD - 0.25) { this.k9NearD = dist; this.k9NearT = 0; } else this.k9NearT += dt;
          const list = this.accessPoints[idx];
          if (this.k9NearT > 6 && this.k9NearT - dt <= 6 && list.length > 1) {
            const rest = list.filter((p) => Math.hypot(p.x - ap.x, p.z - ap.z) > 0.5);
            if (rest.length) this.accessPoints[idx] = rest;
          }
        } else { this.k9NearD = 9; this.k9NearT = 0; }
        const m = this.brain.track(brainIn, this.scentField, this.scentSources, ap.x, ap.z, ap.y);
        heading = m.heading;
        speedGoal = m.speed;
        turnRate = m.turn;
        accel = m.accel;
        if (scent.victim && scent.victim !== v && scent.strength > 0.45) this.k9ActiveVictim = scent.victim;
        if (this.brain.lostFor > 9) {
          // The scent is gone: back to covering ground
          this.k9ActiveVictim = null;
          this.k9State = this.k9Command === 'fan_search' ? 'fan_searching' : 'searching';
          this.brain.leaveTrack();
        }
      }
    } else if (this.k9State === 'searching' || this.k9State === 'fan_searching') {
      if (!body.leap && scent.victim && scent.strength > (this.k9State === 'fan_searching' ? 0.15 : 0.17)) {
        beginTracking();
      } else {
        const m = this.brain.search(brainIn);
        heading = m.heading;
        speedGoal = m.speed;
        turnRate = m.turn;
        accel = m.accel;
      }
    }
    // Broken ground: the head comes down to the level of the back and the eyes go to the next foothold
    const broken = THREE.MathUtils.clamp((1 - this.k9Footing) * 2.4, 0, 1);
    noseHigh = posture.noseHigh;
    if (this.k9Speed > 0.15 && this.k9State !== 'heel') noseHigh = THREE.MathUtils.lerp(noseHigh, Math.min(noseHigh, 0.32), broken);
    if (posture.glance && !look) look = atHandler();
    this.k9NoseHigh = THREE.MathUtils.damp(this.k9NoseHigh, noseHigh, 9, dt);
    this.k9.setNoseHigh(this.k9NoseHigh);
    this.k9.setLookTarget(look);
    this.k9.setPosture(posture);

    body.move(dt, heading, speedGoal, turnRate, accel);
    body.yieldTo(dt);
    this.k9.setTurn(speedGoal > 0.2 ? Math.atan2(Math.sin(heading - body.yaw), Math.cos(heading - body.yaw)) : 0);
    this.k9.setHeadroom(Math.min(field.headroom(body.x, body.z, body.y), field.headroom(body.x + Math.sin(body.yaw) * 0.4, body.z + Math.cos(body.yaw) * 0.4, body.y)));
    this.k9.setLeap(body.leap ? body.leap.t : null, body.leap ? body.leap.y1 - body.leap.y0 : 0);
    this.syncK9();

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

    const by = this.body.y;
    this.k9.setEnvironment({
      groundHeightAt: (x, z) => THREE.MathUtils.clamp(field.floor(x, z, by), by - 0.34, by + 0.34),
      roofAt: (x, z) => field.roof(x, z, by),
      solidAt: (x, y, z) => field.solid(x, z, y - 0.01, y + 0.01),
      wetness: weather.precipitation === 'rain' ? 1 : 0,
      windX, windZ,
    });
    const animState = this.send ? 'directed' : this.k9BarkBurstTimer > 0 && this.k9State !== 'scent_tracking' ? 'alerting' : this.k9State;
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
    if ((this.panel || this.brief) && !this.aftershockActive) return; // Nothing shakes while command is on the radio
    if (SCENARIOS[this.scenarioId].isTraining || (this.lvl && this.lvl.plan.level < 4)) return; // Safe practice yard with zero aftershocks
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
        if (this.braced) { this.crouching = false; this.braced = false; }
        this.audio.playHorn('resume');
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
          // Danger over: the dog comes back to be checked and sent again
          this.k9State = 'heel';
          this.k9Command = 'recall';
          this.k9ActiveVictim = null;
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
        this.audio.playHorn('quiet');
        this.showRadio(txt.msgAftershock, 'alert', 4.6);
      }
    }
  }

  private updateContextualPrompt(): void {
    const txt = UI_TEXT[this.language];
    if (this.aftershockActive) {
      this.contextualPrompt = this.k9Command === 'stay' && this.crouching ? null : { key: 'E', label: txt.act.brace, action: 'brace' };
      return;
    }
    // The find belongs to the dog first: nothing else is asked until it has had its reward
    if (this.k9State === 'rewarded' && this.k9RewardTimer > 1.6) {
      const d = Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z);
      if (d < 3) { this.contextualPrompt = null; return; }
    }
    if (this.body3?.busyWith === 'spray') { this.contextualPrompt = null; return; }
    // Priority 1: Confirm live survivor or dismiss false pocket if dog is alerting
    if (this.k9ActiveVictim && (this.k9State === 'alerting' || this.k9State === 'false_interest')) {
      const vp = this.k9ActiveVictim.spec.position;
      if (Math.hypot(vp[0] - this.playerPos.x, vp[2] - this.playerPos.z) > 9) {
        this.contextualPrompt = this.errand ? null : { key: 'E', label: txt.act.dog, action: 'dog' };
        return;
      }
      if (this.lvl?.spec.decide && !this.k9ActiveVictim.confirmed && !this.k9ActiveVictim.dismissed) {
        const wait = this.k9State === 'alerting' && this.lvl.holdT < this.lvl.spec.holdSec;
        this.contextualPrompt = wait || this.errand ? null : { key: 'X', label: `${txt.lvYes} (${this.labelOf(this.k9ActiveVictim)})`, action: 'confirm', targetId: this.k9ActiveVictim.spec.id, alt: { label: txt.lvNo, action: 'deny' } };
        return;
      }
      if (this.k9ActiveVictim.spec.isLive && !this.k9ActiveVictim.confirmed) {
        this.contextualPrompt = {
          key: 'X',
          label: `${txt.confirmPrompt} (${this.labelOf(this.k9ActiveVictim)})`,
          action: 'confirm',
          targetId: this.k9ActiveVictim.spec.id,
        };
        return;
      }
      if (!this.k9ActiveVictim.spec.isLive && !this.k9ActiveVictim.dismissed) {
        this.contextualPrompt = {
          key: 'X',
          label: `${txt.dismissPrompt} (${this.labelOf(this.k9ActiveVictim)})`,
          action: 'false_dismiss',
          targetId: this.k9ActiveVictim.spec.id,
        };
        return;
      }
    }
    // Priority 2: INSARAG spray marking nearby void
    const markable = this.findNearestVictimNode(6.8, (v) => !v.marked && this.isLocated(v));
    if (markable) {
      this.contextualPrompt = {
        key: 'M',
        label: `${txt.markPrompt} (${this.labelOf(markable)})`,
        action: 'mark',
        targetId: markable.spec.id,
      };
      return;
    }
    // Priority 3: whatever is painted goes to command before anything else
    const pending = this.unreported();
    if (pending.length) {
      this.contextualPrompt = { key: 'O', label: `${txt.reportPrompt} (${pending.map((a) => a.code).join(', ')})`, action: 'report' };
      return;
    }
    const clear = this.clearableArea();
    if (clear) {
      this.contextualPrompt = { key: 'M', label: `${txt.markClearPrompt} (${clear.code})`, action: 'mark' };
      return;
    }
    this.contextualPrompt = this.nextAction();
  }

  /** What a handler would do now when nothing on the ground asks for it: walk, send, or get closer. */
  private nextAction(): ContextualPrompt | null {
    const a = this.area, t = UI_TEXT[this.language].act;
    if (this.brief || this.send || this.errand || !a) return null;
    const drill = this.lvl?.spec.drill ? this.lvl.drill : 'done', free = (this.k9State === 'heel' || this.k9State === 'staying') && this.k9RewardTimer <= 0;
    if (drill !== 'done') {
      if (drill === 'wind') return { key: 'G', label: t.wind, action: 'wind' };
      if (drill === 'send' && free) return { key: 'E', label: t.send, action: 'send' };
      return drill === 'recall' ? { key: '3', label: t.recall, action: 'recall' } : null;
    }
    if (this.areas.every((q) => q.state === 'worked')) return this.post ? { key: 'E', label: t.base, action: 'base' } : null;
    if (a.state !== 'assigned') return null;
    const away = Math.hypot(a.x - this.playerPos.x, a.z - this.playerPos.z) - a.r;
    if (a.result === 'none' && a.covered >= COVER_NEEDED && this.k9State !== 'scent_tracking' && !this.k9ActiveVictim) return { key: 'E', label: t.panel, action: 'panel' };
    if (away > 3) return { key: 'E', label: t.go.replace('{c}', a.code), action: 'go' };
    if ((this.k9State === 'heel' || this.k9State === 'staying') && this.k9RewardTimer <= 0) return { key: 'E', label: t.send, action: 'send' };
    return null;
  }

  /** The same, as a line of text that is always there. */
  private nextLineText(): string {
    const t = UI_TEXT[this.language].next, a = this.area, act = this.contextualPrompt?.action;
    if (this.brief) return UI_TEXT[this.language].sceneWalk;
    if (this.send) return t.harness;
    const lv = this.lvl;
    if (lv && !this.aftershockActive) {
      const x = UI_TEXT[this.language], s1 = this.k9State;
      if (s1 === 'alerting' && this.k9ActiveVictim && lv.holdT < lv.spec.holdSec) return x.lvHold.replace('{s}', String(Math.floor(lv.holdT))).replace('{n}', String(lv.spec.holdSec));
      if (lv.spec.decide && this.k9ActiveVictim && (s1 === 'alerting' || s1 === 'false_interest')) return act === 'dog' ? x.lvSee : x.lvDecide;
      if (lv.spec.drill && lv.drill !== 'done' && act !== 'mark' && act !== 'report' && act !== 'confirm' && s1 !== 'rewarded' && s1 !== 'alerting' && s1 !== 'scent_tracking') return x.lvDrill[lv.drill];
    }
    const put = (q: string) => q.replace('{c}', a?.code ?? '').replace('{p}', String(Math.round((a?.covered ?? 0) * 100)));
    if (this.aftershockActive) return act === 'brace' ? t.brace : t.held;
    if (this.areas.length && this.areas.every((q) => q.state === 'worked') && this.k9State !== 'rewarded' && act !== 'mark' && act !== 'report') return t.all;
    const st = this.k9State;
    if ((st === 'alerting' || st === 'false_interest') && this.k9ActiveVictim) return act === 'confirm' || act === 'false_dismiss' ? t.confirm : t.dog;
    if (st === 'rewarded') return t.reward;
    if (act === 'mark') return t.mark;
    if (act === 'report') return t.report.replace('{c}', this.unreported().map((q) => q.code).join(', '));
    if (act === 'panel') return put(t.panel);
    if (st === 'heel' && this.k9 && !this.k9.wearsHarness && Math.hypot(this.k9Pos.x - this.playerPos.x, this.k9Pos.z - this.playerPos.z) > 3.5) return t.back;
    if (act === 'go') return put(t.go);
    if (st === 'scent_tracking') return t.scent;
    if (st === 'hydrating') return t.drink;
    if (st === 'searching' || st === 'fan_searching' || st === 'directed') return put(t.search);
    return act === 'send' ? t.send : put(t.go);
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
    this.k9.setLookTarget(null);
    this.k9.setPosture(null);
    this.k9.setEnvironment({ groundHeightAt: (x, z) => this.world?.solids.floor(x, z, this.k9Pos.y) ?? 0 });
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

    const insaragPhase: InsaragPhase = this.areas.length && this.areas.every((a) => a.state === 'worked') ? 'COMPLETE' : 'ASR-3';
    const cur = this.area;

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
      panel: this.panel,
      phone: this.phoneView(),
      level: this.levelHud(),
      next: this.nextLineText(),
      brief: this.briefView(),
      voice: { on: this.audio.voice.enabled, available: this.audio.voice.available(this.language) },
      drone: this.drone && {
        flying: this.drone.flying, returning: this.drone.returning, battery: Math.round(this.drone.battery * 100), packs: this.drone.packs,
        heightM: Math.round(this.drone.pos.y - this.world.groundHeightAt(this.drone.pos.x, this.drone.pos.z)), tiles: this.drone.seen.filter(Boolean).length,
      },
      area: cur && {
        code: cur.code, name: cur.orders.name[this.language], covered: Math.round(cur.covered * 100), result: cur.result,
        distanceM: Math.round(Math.hypot(cur.x - this.playerPos.x, cur.z - this.playerPos.z)),
        relBearingDeg: angleDiffDeg(headingDeg, normalizeDeg(THREE.MathUtils.radToDeg(Math.atan2(cur.x - this.playerPos.x, -(cur.z - this.playerPos.z))))),
        inside: Math.hypot(cur.x - this.playerPos.x, cur.z - this.playerPos.z) < cur.r + 1.5,
      },
      areasWorked: this.areas.filter((a) => a.state === 'worked').length,
      areasTotal: this.areas.length,
      reportPending: this.unreported().length > 0,
      extraction: this.areas.filter((a) => a.extraction !== 'none').map((a) => ({ code: a.code, state: a.extraction })),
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
      k9CamNightVision: this.k9CamIr,
      k9State: this.k9State,
      k9DistanceM: Number(dogDist.toFixed(1)),
      k9Stamina: Math.round(this.k9Stamina),
      k9HeatStress: Math.round(this.k9HeatStress),
      k9Drive: Math.round(this.k9Drive),
      k9Bond: Math.round(this.k9Bond),
      k9ScentStrength: this.k9ScentStrength,
      k9ActiveCommand: this.k9Command,
      k9AlertVoidLabel: this.k9State === 'alerting' && this.k9ActiveVictim ? this.labelOf(this.k9ActiveVictim) : null,
      windCheckActive: this.chalkActiveTimer > 0,
      scentHintBearingDeg,
      contextualPrompt: this.contextualPrompt,
      radioMessage: this.radioMsg ? { text: this.radioMsg.text, tone: this.radioMsg.tone } : null,
      playerX: Math.round(this.playerPos.x),
      playerZ: Math.round(this.playerPos.z),
      dogRelBearingDeg,
      isTraining: Boolean(scenario.isTraining) && !this.lvl,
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

  private lastFrameMs = 0;

  /** Keeps the game fluid on phones by trading resolution, never gameplay, when frames run long. */
  private tuneResolution(now: number): void {
    const ms = now - this.lastFrameMs;
    this.lastFrameMs = now;
    if (this.isSoftwareGl || ms <= 0 || ms > 400) return;
    if (ms > 27) { this.slowFrames += 1; this.fastFrames = 0; }
    else if (ms < 19) { this.fastFrames += 1; this.slowFrames = Math.max(0, this.slowFrames - 1); }
    let next = this.pixelRatio;
    if (this.slowFrames > 40) next = Math.max(0.75, this.pixelRatio * 0.86);
    else if (this.fastFrames > 900) next = Math.min(this.maxPixelRatio, this.pixelRatio * 1.08);
    if (this.slowFrames > 40 || this.fastFrames > 900) { this.slowFrames = 0; this.fastFrames = 0; }
    if (Math.abs(next - this.pixelRatio) > 0.01) {
      this.pixelRatio = next;
      this.renderer.setPixelRatio(next);
    }
  }

  private readonly loop = (): void => {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTimeMs) / 1000));
    this.lastTimeMs = now;
    this.elapsedTotal += dt;

    this.tuneResolution(now);
    this.updateWeatherVisuals(dt);

    if (this.phase === 'briefing' || this.phase === 'debrief') {
      this.updateBriefingCamera(dt);
      this.handlerRig.update(dt, 0, false, this.elapsedTotal, false);
    } else if (this.phase === 'playing') {
      if (!this.panel && !this.brief) this.missionElapsed += dt;
      this.updatePlayer(dt);
      this.updateK9(dt);
      this.updateSend(dt);
      this.updateBody(dt);
      this.updateBrief(dt);
      if (this.cameraMode === 'side' && !this.cine) this.updateChase(dt);
      this.updateCoverage(dt);
      this.updateCrew(dt);
      this.updateTrails();
      this.updateDrone(dt);
      this.updateAftershocks(dt);
      this.updateContextualPrompt();
      this.updateLevel(dt);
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
        npc.update(this.elapsedTotal);
      }
    }

    // One phone glow follows the nearest trapped person instead of a light per victim
    if (this.world) {
      let best = Infinity;
      const ref = this.cameraMode === 'k9_cam' ? this.k9Pos : this.playerPos;
      for (const n of this.world.victimNodes) {
        if (!n.spec.isLive) continue;
        const d = Math.hypot(n.spec.position[0] - ref.x, n.spec.position[2] - ref.z);
        if (d < best) {
          best = d;
          this.voidGlow.position.set(n.spec.position[0], this.world.groundHeightAt(n.spec.position[0], n.spec.position[2]) + 0.42, n.spec.position[2] - 0.4);
        }
      }
      this.voidGlow.intensity = best < Infinity && !this.lvl ? 1.1 : 0;
    }

    // Keep shadow map centered around action
    const inPlay = this.phase === 'playing' || this.phase === 'paused';
    const ahead = inPlay ? this.shadowHalf * 0.5 : 0;
    const air = this.cameraMode === 'drone' ? this.drone : null, focus = air ? air.pos : this.playerPos, focusYaw = air ? air.yaw : this.playerYaw;
    _vecB.set(
      (inPlay ? focus.x : 0) - Math.sin(focusYaw) * ahead,
      0,
      (inPlay ? focus.z : 6) - Math.cos(focusYaw) * ahead
    );
    // Snap to whole shadow texels so edges do not crawl while walking
    const texel = (this.shadowHalf * 2) / this.sunLight.shadow.mapSize.x;
    _sunRight.set(0, 1, 0).cross(SUN_DIR).normalize();
    _sunUp.copy(SUN_DIR).cross(_sunRight);
    const pr = _vecB.dot(_sunRight), pu = _vecB.dot(_sunUp);
    _vecB.addScaledVector(_sunRight, Math.round(pr / texel) * texel - pr);
    _vecB.addScaledVector(_sunUp, Math.round(pu / texel) * texel - pu);
    this.sunLight.position.copy(_vecB).addScaledVector(SUN_DIR, 52);
    this.sunLight.target.position.copy(_vecB);
    this.sunLight.target.updateMatrixWorld();

    // Phones refresh shadows every other frame
    if (this.lean) {
      this.shadowTick = !this.shadowTick;
      this.renderer.shadowMap.autoUpdate = false;
      this.renderer.shadowMap.needsUpdate = this.shadowTick;
    }

    this.k9?.setViewDistance(
      this.phase === 'playing' && this.cameraMode === 'k9_cam' ? 0 : (this.cine && this.post ? this.post.camera : this.cameraMode === 'side' && inPlay ? this.chase.camera : this.camera).position.distanceTo(this.k9Pos)
    );

    // Update & render active camera (Handler first-person OR the dog's own view)
    if (inPlay && this.cine && this.post) {
      this.handlerRig.group.visible = false;
      // A soft light by the camera keeps faces readable against the sky
      const lamp = this.handlerRig.headlamp, cam = this.post.camera, by = this.brief?.stage === 'site' ? 0 : WEATHERS[this.weatherId].nightMode ? 5 : 7.5, had = lamp.intensity;
      lamp.intensity = by;
      lamp.distance = 7;
      lamp.position.copy(this.camera.worldToLocal(_vecA.set(0.5, 0.35, 0).applyMatrix4(cam.matrixWorld)));
      this.handlerRig.headlampTarget.position.copy(this.camera.worldToLocal(_vecA.set(0, 0, -6).applyMatrix4(cam.matrixWorld)));
      this.renderer.render(this.scene, cam);
      lamp.intensity = had;
      lamp.distance = 42;
      lamp.position.set(0.06, 0.1, -0.1);
      this.handlerRig.headlampTarget.position.set(0, -0.1, -12);
    } else if (this.phase === 'playing' && this.cameraMode === 'k9_cam' && this.k9) {
      // What the dog sees: its own eye level, without the small shakes of a head at work
      this.k9.cameraMount.getWorldPosition(this.k9CamWorldPos);
      this.k9.cameraMount.getWorldQuaternion(this.k9CamQuat);
      this.k9CamForward.set(0, -0.1, 1).applyQuaternion(this.k9CamQuat).normalize();
      this.k9CamForward.y = THREE.MathUtils.clamp(this.k9CamForward.y, -0.5, 0.35);
      if (!this.k9ViewReady) {
        this.k9ViewReady = true;
        this.k9Camera.position.copy(this.k9CamWorldPos);
        this.k9CamLookAt.copy(this.k9CamForward);
      }
      this.k9Camera.position.lerp(this.k9CamWorldPos, 1 - Math.exp(-22 * dt));
      this.k9CamLookAt.lerp(this.k9CamForward, 1 - Math.exp(-4.5 * dt));
      this.k9Camera.lookAt(_vecC.copy(this.k9Camera.position).add(this.k9CamLookAt));
      this.handlerRig.group.visible = false;
      // Dogs see far better than people in the dark
      const base = this.renderer.toneMappingExposure;
      this.renderer.toneMappingExposure = base * (this.k9CamIr ? 2.7 : this.k9InVoid ? 1.6 : 1.15);
      this.k9.root.visible = false;
      this.renderer.render(this.scene, this.k9Camera);
      this.k9.root.visible = true;
      this.renderer.toneMappingExposure = base;
    } else if (this.phase === 'playing' && this.cameraMode === 'drone' && this.drone) {
      const d = this.drone, cam = this.k9Camera;
      cam.position.copy(d.pos);
      cam.position.y -= 0.1;
      cam.quaternion.setFromEuler(_euler.set(d.pitch, d.yaw, 0, 'YXZ'));
      d.root.visible = false;
      this.handlerRig.group.visible = false;
      // Its own spotlight at night: the lamp the handler wears is lent to the picture
      const lamp = this.handlerRig.headlamp, night = WEATHERS[this.weatherId].nightMode;
      if (night) {
        cam.updateMatrixWorld();
        lamp.intensity = 2600;
        lamp.distance = 60;
        lamp.position.copy(this.camera.worldToLocal(_vecA.copy(cam.position)));
        this.handlerRig.headlampTarget.position.copy(this.camera.worldToLocal(_vecA.set(0, 0, -20).applyMatrix4(cam.matrixWorld)));
      }
      // Looking down goes through far less haze than looking across it, and the camera exposes for the ground
      const fog = this.scene.fog as THREE.FogExp2, thick = fog.density, base = this.renderer.toneMappingExposure;
      fog.density = thick * 0.5;
      this.renderer.toneMappingExposure = base * 1.35;
      this.renderer.render(this.scene, cam);
      fog.density = thick;
      this.renderer.toneMappingExposure = base;
      if (night) {
        lamp.intensity = this.headlampOn ? 46 : 0;
        lamp.distance = 42;
        lamp.position.set(0.06, 0.1, -0.1);
        this.handlerRig.headlampTarget.position.set(0, -0.1, -12);
      }
      d.root.visible = true;
    } else if (inPlay && this.cameraMode === 'side') {
      this.handlerRig.group.visible = false;
      this.renderer.render(this.scene, this.chase.camera);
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

    this.clearField();
    this.world?.dispose();
    this.k9?.dispose();
    this.handlerRig.dispose();
    this.precip.dispose();
    this.chalkGeo.dispose();
    this.chalkMat.dispose();
    this.directRing.geometry.dispose();
    this.directRingMat.dispose();
    this.sky.dispose();
    this.audio.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss(); // a new graphics setting builds another renderer in the same page
    if (dom.parentNode === this.container) {
      this.container.removeChild(dom);
    }
  }
}
