import type { BriefView, CommandPanel, ExtractionState, PhoneView } from './ops';
import type { LevelHud, SearchResult } from './levels';

export type Language = 'es' | 'en';

export type ScenarioId =
  | 'training'
  | 'mexico'
  | 'guatemala'
  | 'venezuela'
  | 'valdivia'
  | 'peru'
  | 'haiti'
  | 'ecuador'
  | 'loma_prieta'
  | 'hatay'
  | 'atlas'
  | 'maule';

export type RegionGroup = 'training' | 'americas' | 'world';

export type WeatherId = 'clear_dust' | 'heavy_rain' | 'dense_fog' | 'alpine_snow' | 'night_blackout';

export type BreedId = 'malinois' | 'gsd' | 'labrador' | 'golden' | 'border_collie' | 'bloodhound' | 'brittany';

export type UsarTeamLevel = 'light' | 'medium' | 'heavy';

export type GamePhase = 'briefing' | 'playing' | 'paused' | 'debrief';

export type K9Command = 'search' | 'fan_search' | 'direct' | 'recall' | 'stay' | 'bark' | 'confirm' | 'hydrate';

export type CameraViewMode = 'handler' | 'side' | 'k9_cam' | 'drone';

export type K9BehaviorState =
  | 'heel'
  | 'searching'
  | 'fan_searching'
  | 'directed'
  | 'scent_tracking'
  | 'alerting'
  | 'false_interest'
  | 'staying'
  | 'aftershock_down'
  | 'hydrating'
  | 'rewarded';

export type InsaragPhase = 'ASR-2' | 'ASR-3' | 'ASR-4' | 'COMPLETE';

export interface BreedSpec {
  id: BreedId;
  name: Record<Language, string>;
  origin: Record<Language, string>;
  certification: Record<Language, string>;
  summary: Record<Language, string>;
  // Physical morphology
  heightScale: number;
  lengthScale: number;
  bulkScale: number;
  earStyle: 'erect' | 'semi' | 'floppy';
  tailStyle: 'saber' | 'bushy' | 'otter' | 'hound' | 'bob';
  muzzleLength: number;
  coatBase: string;
  coatSecondary: string;
  coatMask: string;
  coatRoughness: number;
  coatPattern: 'malinois' | 'saddle' | 'solid' | 'golden' | 'tuxedo' | 'hound' | 'brittany';
  // Gameplay handling specs (1..100)
  stats: {
    scentRange: number;     // Detection cone reach & precision
    speed: number;          // Movement & scrambling pace
    stamina: number;        // Endurance before panting/fatigue
    agility: number;        // Steep rubble/mountain handling
    heatTolerance: number;  // Resistance to warm dust / cold
    obedience: number;      // Command responsiveness & calm in aftershocks
  };
  vestAccent: string;
}

export interface VictimSpec {
  id: string;
  position: [number, number, number];
  voidLabel: string;
  isLive: boolean;       // True = real trapped survivor; False = distraction/false scent pocket
  depthMeters: number;
  statusNote: Record<Language, string>;
  markingOffset: [number, number, number];
  markingRotationY: number;
}

export interface DeploymentZoneSpec {
  id: string;
  label: Record<Language, string>;
  note: Record<Language, string>;
  position: [number, number, number];
  yaw: number;
  exposureTag: Record<Language, string>;
}

export interface UsarMemberRole {
  id: string;
  role: 'ic' | 'rescue' | 'medical' | 'engineer' | 'acoustic' | 'logistics';
  label: Record<Language, string>;
  helmetColor: number;
  vestColor: number;
  minLevel: UsarTeamLevel;
}

export interface UsarTeamSpec {
  level: UsarTeamLevel;
  label: Record<Language, string>;
  code: string;
  personnelCount: number;
  k9Slots: number;
  description: Record<Language, string>;
  supportCharges: number;
  acousticRangeM: number;
  hydrateBonus: number;
}

export interface ScenarioSpec {
  id: ScenarioId;
  regionGroup: RegionGroup;
  year?: number;
  magnitudeMw?: string;
  visualArchetype: 'training' | 'urban' | 'rural' | 'alpine';
  recommendedTeamLevel: UsarTeamLevel;
  accentTint: string;
  name: Record<Language, string>;
  region: Record<Language, string>;
  referenceEvent: Record<Language, string>;
  terrainType: Record<Language, string>;
  briefing: Record<Language, string>;
  imagePath?: string;
  defaultWeather: WeatherId;
  teamCode: string;
  sectorCode: string;
  windBaseDeg: number;     // Direction wind blows FROM (degrees, 0 = North/-Z)
  windBaseSpeed: number;   // m/s
  ambientTempC: number;
  playRadius: number;
  spawnPos: [number, number, number];
  spawnYaw: number;
  deploymentZones?: DeploymentZoneSpec[];
  victims: VictimSpec[];
  aftershockIntervalSec: [number, number];
  isTraining?: boolean;
}

export interface WeatherSpec {
  id: WeatherId;
  label: Record<Language, string>;
  skyTop: number;
  skyHorizon: number;
  fogColor: number;
  fogDensity: number;
  sunColor: number;
  sunIntensity: number;
  hemiSky: number;
  hemiGround: number;
  hemiIntensity: number;
  exposure: number;
  tempDeltaC: number;
  scentRangeFactor: number;
  windSpeedFactor: number;
  precipitation: 'none' | 'rain' | 'snow' | 'dust';
  nightMode: boolean;
}

export interface ContextualPrompt {
  key: string;
  label: string;
  action: 'mark' | 'confirm' | 'false_dismiss' | 'report' | 'none' | 'send' | 'go' | 'dog' | 'panel' | 'base' | 'brace' | 'wind' | 'recall' | 'deny';
  targetId?: string;
  /** A second answer, when the call is the handler's to make. */
  alt?: { label: string; action: 'deny' };
}

export interface HudSnapshot {
  phase: GamePhase;
  elapsedSec: number;
  headingDeg: number;
  windFromDeg: number;
  windSpeedMs: number;
  ambientTempC: number;
  weatherId: WeatherId;
  dynamicWeather: boolean;
  insaragPhase: InsaragPhase;
  /** Orders, reports and replies from incident command; the game waits for the handler while one is up. */
  panel: CommandPanel | null;
  area: { code: string; name: string; covered: number; result: 'none' | 'found' | 'clear'; distanceM: number; relBearingDeg: number; inside: boolean } | null;
  phone: PhoneView | null;
  level: LevelHud | null;
  /** One line on what comes next, in the handler's words. */
  next: string;
  brief: BriefView | null;
  voice: { on: boolean; available: boolean };
  drone: { flying: boolean; returning: boolean; battery: number; packs: number; heightM: number; tiles: number } | null;
  areasWorked: number;
  areasTotal: number;
  reportPending: boolean;
  extraction: Array<{ code: string; state: ExtractionState }>;
  victimsTotal: number;
  victimsConfirmed: number;
  markingsPainted: number;
  falseAlerts: number;
  aftershockActive: boolean;
  aftershockIntensity: number;
  aftershockCooldown: number;
  headlampOn: boolean;
  crouching: boolean;
  pointerLocked: boolean;
  cameraMode: CameraViewMode;
  k9InVoid: boolean;
  k9Barking: boolean;
  k9CamNightVision: boolean;
  // K9 telemetry
  k9State: K9BehaviorState;
  k9DistanceM: number;
  k9Stamina: number;       // 0..100
  k9HeatStress: number;    // 0..100
  k9Drive: number;         // 0..100
  k9Bond: number;          // 0..100
  k9ScentStrength: number; // 0..1
  k9ActiveCommand: K9Command;
  k9AlertVoidLabel: string | null;
  // Tactical aids
  windCheckActive: boolean;
  scentHintBearingDeg: number | null;
  contextualPrompt: ContextualPrompt | null;
  radioMessage: { text: string; tone: 'neutral' | 'alert' | 'success' | 'warning' } | null;
  // Coordinates for compass/display
  playerX: number;
  playerZ: number;
  dogRelBearingDeg: number;
  // Interactive ACECC training checklist
  isTraining: boolean;
  trainingSteps: {
    windCheck: boolean;
    fanSearch: boolean;
    directCast: boolean;
    k9Cam: boolean;
    barkOrConfirm: boolean;
    markInsarag: boolean;
    report: boolean;
    hydrate: boolean;
  };
  // Incident Command (ICS/SCI) & USAR Team Support
  teamLevel: UsarTeamLevel;
  teamMemberCount: number;
  deploymentZoneLabel: string;
  supportChargesLeft: number;
  supportChargesMax: number;
  acousticPingBearingDeg: number | null;
  acousticPingDistM: number | null;
  acousticPingTimer: number;
}

export interface MissionDebrief {
  scenarioId: ScenarioId;
  breedId: BreedId;
  teamLevel: UsarTeamLevel;
  weatherId: WeatherId;
  victimsConfirmed: number;
  victimsTotal: number;
  areasWorked: number;
  areasTotal: number;
  extracted: number;
  markingsPainted: number;
  falseAlerts: number;
  aftershocksSurvivedSafely: number;
  aftershocksTotal: number;
  elapsedSec: number;
  k9WelfareScore: number;   // 0..100
  overallScore: number;     // 0..100
  grade: 'A+' | 'A' | 'B' | 'C';
  completedAt: string;
  /** Set while a level is being played. */
  search: SearchResult | null;
}
