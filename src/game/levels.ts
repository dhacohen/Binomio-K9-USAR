import { OPS } from './ops';
import type { AreaOrders } from './ops';
import { SCENARIOS } from './data';
import type { Language, ScenarioId, WeatherId } from './types';

/**
 * Five practice levels for handlers.
 *
 * What is measured in each one comes from published tests, read in 2026: the FCI/IRO international trial rules for
 * rescue dogs (2025), the IRO guideline for the national mission readiness test in rubble, and FEMA's canine search
 * specialist readiness evaluation (a public copy that may not be the edition in force). Where the game had to
 * simplify, `ours` says so. Passing a level is practice: it certifies nobody.
 */

type T = Record<Language, string>;
const t = (es: string, en: string): T => ({ es, en });

export type LevelId = 1 | 2 | 3 | 4 | 5;
export type LessonId = 'wind' | 'harness' | 'recall' | 'scent' | 'hold' | 'bark' | 'decide' | 'mark' | 'clear' | 'interview' | 'tactic' | 'report' | 'rest' | 'streak' | 'night' | 'false';

const FCI = t('FCI/IRO, reglamento de pruebas 2025', 'FCI/IRO trial rules 2025');
const FEMA = t('FEMA, evaluación de binomios caninos', 'FEMA canine readiness evaluation');
const MRT = t('IRO, prueba nacional MRT en escombros', 'IRO national MRT, rubble');
const ARG = t('Reglamento argentino de búsqueda con vida 2024', 'Argentine live search rules 2024');
const INS = t('INSARAG, manual de operaciones 2020', 'INSARAG operations manual 2020');

export const LESSONS: Record<LessonId, { text: T; source: T }> = {
  wind: { text: t('Vea hacia dónde lleva el polvo. El olor de una persona viaja igual.', 'See where the dust goes. A person\'s scent travels the same way.'), source: MRT },
  harness: { text: t('En escombros el perro busca sin arnés ni collar.', 'On rubble the dog searches with no harness or collar.'), source: FCI },
  recall: { text: t('Llámelo una sola vez. Si hay que evacuar, el perro debe volver al primer llamado.', 'Call once. If you must evacuate, the dog has to come back on the first call.'), source: ARG },
  scent: { text: t('El perro captó olor. Hablarle ahora cuenta como falla.', 'The dog has scent. Talking to it now counts as a fault.'), source: FEMA },
  hold: { text: t('El perro ladra 30 segundos sin ayuda del guía. Quédese en silencio.', 'The dog barks for 30 seconds with no help from the handler. Stay silent.'), source: FEMA },
  bark: { text: t('El ladrido sigue, cerca de la persona, hasta que usted llega.', 'The barking goes on, close to the person, until you arrive.'), source: FCI },
  decide: { text: t('Decida usted por lo que hace el perro. ¿Ladra sin parar o solo olfatea?', 'You decide, from what the dog does. Is it barking without a break, or only sniffing?'), source: FCI },
  mark: { text: t('La V señala a una persona. L-1 es la primera persona viva, y la flecha indica hacia dónde está.', 'The V marks a person. L-1 is the first live one, and the arrow shows which way.'), source: INS },
  clear: { text: t('Declarar vacía un área donde hay alguien descalifica al binomio.', 'Calling an area clear with someone inside disqualifies the team.'), source: ARG },
  interview: { text: t('Pregunte antes de entrar: hora del colapso, uso del edificio, quién entró, riesgos y apoyo médico.', 'Ask before you go in: time of collapse, use of the building, who went in, hazards and medical support.'), source: FEMA },
  tactic: { text: t('Anuncie su táctica antes de mandar al perro.', 'State your tactic before you send the dog.'), source: FCI },
  report: { text: t('Al terminar un sitio, el guía entrega croquis e informe.', 'When a site is finished, the handler hands over a sketch and a report.'), source: FEMA },
  rest: { text: t('Entre un sitio y otro hay 10 minutos de descanso. Aquí pasan solos.', 'There are 10 minutes of rest between sites. Here they pass on their own.'), source: FEMA },
  streak: { text: t('Tres de las cinco búsquedas van seguidas. El perro llega con el cansancio de la anterior.', 'Three of the five searches run back to back. The dog arrives tired from the last one.'), source: MRT },
  night: { text: t('Al menos una de las cinco búsquedas es de noche.', 'At least one of the five searches is at night.'), source: MRT },
  false: { text: t('Fue una falsa alarma. En la prueba oficial, la segunda termina todo.', 'That was a false alarm. In the official test, a second one ends it.'), source: FCI },
};

export interface LevelSpec {
  id: LevelId;
  name: T;
  goal: T;
  /** Shown on the card before starting: what it takes to pass. */
  pass: T;
  learn: T[];
  sources: T[];
  /** What the game changed or made up. */
  ours: T;
  limitSec: number | null;
  /** Yes or no to a person is the handler's call, with neutral words on screen. */
  decide: boolean;
  /** Seconds of bark without help before the find can be confirmed. */
  holdSec: number;
  tactic: boolean;
  quiz: boolean;
  drill: boolean;
}

export const LEVELS: LevelSpec[] = [
  {
    id: 1, name: t('Bases', 'Basics'), goal: t('Leer el viento, mandar al perro, llamarlo y localizar a una persona.', 'Read the wind, send the dog, call it back and locate one person.'),
    pass: t('El perro vuelve al primer llamado y localizan a una persona.', 'The dog returns on the first call and you locate one person.'),
    learn: [t('Comprobar el viento antes de entrar', 'Check the wind before going in'), t('Llamar al perro una sola vez', 'Call the dog only once'), t('Pintar y reportar el hallazgo', 'Paint and report the find')],
    sources: [FCI, ARG, INS], ours: t('Es una mezcla propia de ejercicios, no una prueba oficial. No tiene límite de tiempo.', 'Our own mix of exercises, not an official test. There is no time limit.'),
    limitSec: null, decide: false, holdSec: 0, tactic: false, quiz: false, drill: true,
  },
  {
    id: 2, name: t('Ladrido', 'Bark alert'), goal: t('Confirmar por el ladrido, sin ayudar al perro.', 'Confirm from the bark alone, with no help to the dog.'),
    pass: t('2 personas en 15 minutos, sin ayuda al perro y sin falsas alarmas.', '2 people in 15 minutes, no help to the dog and no false alarms.'),
    learn: [t('Esperar 30 segundos de ladrido en silencio', 'Wait in silence for 30 seconds of barking'), t('Distinguir ladrido de curiosidad', 'Tell a bark alert from curiosity'), t('Cerrar un área vacía', 'Clear an empty area')],
    sources: [FEMA, FCI], ours: t('Solo se practica el ladrido y la búsqueda. La prueba de FEMA también mide obediencia, dirección y agilidad.', 'Only the bark and the search are practised. FEMA\'s test also covers obedience, direction and agility.'),
    limitSec: 900, decide: true, holdSec: 30, tactic: false, quiz: false, drill: false,
  },
  {
    id: 3, name: t('Táctica', 'Tactics'), goal: t('Preguntar, elegir por dónde entrar y cubrir el área.', 'Ask, choose where to go in, and cover the ground.'),
    pass: t('2 personas ocultas en 20 minutos y 70 de 100 puntos.', '2 hidden people in 20 minutes and 70 points out of 100.'),
    learn: [t('Entrevistar al jefe de comando', 'Interview the officer in charge'), t('Entrar con el viento de frente', 'Go in facing the wind'), t('Cubrir todo y reportar', 'Cover it all and report')],
    sources: [FCI, FEMA], ours: t('El reparto de los 100 puntos es nuestro. El mínimo de 70 y los 40 puntos menos por la primera falsa alarma vienen de las pruebas FCI/IRO.', 'The split of the 100 points is ours. The 70 to pass and the 40 lost for a first false alarm come from the FCI/IRO trials.'),
    limitSec: 1200, decide: true, holdSec: 0, tactic: true, quiz: false, drill: false,
  },
  {
    id: 4, name: t('Operación', 'Operation'), goal: t('Trabajar tres sitios con comando, y rendir informe de cada uno.', 'Work three sites with command, and report on each.'),
    pass: t('5 de 6 personas en tres sitios de 20 minutos, con una falsa alarma como máximo.', '5 of 6 people over three 20-minute sites, one false alarm at most.'),
    learn: [t('Aceptar que un área puede estar vacía', 'Accept that an area can be empty'), t('Rendir un informe claro', 'Give a clear report'), t('Organizar varios sitios', 'Organise several sites')],
    sources: [FEMA, INS], ours: t('El croquis se dibuja solo en su celular. Los 10 minutos de descanso entre sitios pasan sin esperar.', 'The sketch draws itself on your phone. The 10 minutes of rest between sites pass without waiting.'),
    limitSec: 1200, decide: true, holdSec: 0, tactic: true, quiz: true, drill: false,
  },
  {
    id: 5, name: t('Listo para misión', 'Mission ready'), goal: t('Cinco búsquedas, tres seguidas y una de noche, cuidando al perro.', 'Five searches, three back to back and one at night, looking after the dog.'),
    pass: t('70% de las personas, una falsa alarma como máximo y el perro nunca agotado.', '70% of the people, one false alarm at most, and the dog never exhausted.'),
    learn: [t('Dosificar al perro', 'Pace the dog'), t('Buscar de noche', 'Search at night'), t('Mantener el método con cansancio', 'Keep the method when tired')],
    sources: [MRT], ours: t('La prueba real dura dos días e incluye primeros auxilios al perro y más ejercicios. La medida de cansancio es del juego.', 'The real test takes two days and includes first aid for the dog and more exercises. The tiredness gauge belongs to the game.'),
    limitSec: 1200, decide: true, holdSec: 0, tactic: true, quiz: true, drill: false,
  },
];

export const levelSpec = (id: LevelId): LevelSpec => LEVELS[id - 1];

/** The FEMA text read for this is a public copy. */
export const FEMA_NOTE = t('El texto de FEMA que se usó es una copia pública y puede no ser el vigente.', 'The FEMA text used here is a public copy and may not be the edition in force.');
export const isFema = (s: T): boolean => s === FEMA;

export const NOT_OFFICIAL = t('Es práctica. No certifica ni reemplaza el entrenamiento con un instructor y un perro reales.', 'This is practice. It certifies nobody and does not replace training with a real instructor and dog.');

/** One search inside a level, drawn afresh on every attempt so that nobody learns it by heart. */
export interface StagePlan {
  level: LevelId;
  stage: number;
  stages: number;
  scenario: ScenarioId;
  weather: WeatherId | null;
  areas: Array<{ spec: string; alive: boolean }>;
  /** Victims of the scenario that are not here today and leave no scent. */
  vacant: string[];
  /** The dog comes straight from the previous search. */
  tired: boolean;
}

function shuffle<X>(list: X[]): X[] {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

function drawStage(level: LevelId, stage: number, stages: number, scenario: ScenarioId, people: number, areas: number, weather: WeatherId | null = null, tired = false): StagePlan {
  const all = SCENARIOS[scenario].victims, live = shuffle(all.filter((v) => v.isLive)), decoys = all.filter((v) => !v.isLive);
  const here = live.slice(0, people), rest = [...decoys, ...live.slice(people)];
  const empty = rest.slice(0, Math.max(0, areas - people));
  return {
    level, stage, stages, scenario, weather, tired,
    areas: shuffle([...here.map((v) => ({ spec: v.id, alive: true })), ...empty.map((v) => ({ spec: v.id, alive: false }))]),
    // Left-over voids are empty; a pack with old scent stays only where the plan has it as an area
    vacant: all.filter((v) => !here.includes(v) && !(decoys.includes(v) && empty.includes(v))).map((v) => v.id),
  };
}

export function planLevel(id: LevelId): StagePlan[] {
  if (id === 1) return [drawStage(1, 1, 1, 'training', 1, 1)];
  if (id === 2) return [drawStage(2, 1, 1, 'training', 2, 3)];
  if (id === 3) return [drawStage(3, 1, 1, shuffle<ScenarioId>(['hatay', 'mexico'])[0], 2, 3)];
  if (id === 4) {
    const split = shuffle(shuffle([[3, 3, 0], [3, 2, 1], [2, 2, 2]])[0]);
    return (['mexico', 'atlas', 'hatay'] as ScenarioId[]).map((s, i) => drawStage(4, i + 1, 3, s, split[i], 3));
  }
  const split = shuffle(shuffle([[3, 3, 2, 2, 0], [3, 2, 2, 2, 1], [3, 3, 2, 1, 1]])[0]);
  return (['hatay', 'loma_prieta', 'atlas', 'ecuador', 'mexico'] as ScenarioId[]).map((s, i) => drawStage(5, i + 1, 5, s, split[i], 3, s === 'ecuador' ? 'night_blackout' : null, i === 1 || i === 2));
}

/** What people say about an area. It never tells whether someone is really there. */
const INTEL: T[] = [
  t('Un vecino cree que había gente. Nadie lo confirma.', 'A neighbour thinks people were in. Nobody confirms it.'),
  t('Se oyeron golpes hace horas. Ya no se repiten.', 'Tapping was heard hours ago. It has not come back.'),
  t('Sin sonidos. Hay huecos donde alguien pudo quedar.', 'No sounds. There are gaps where someone could be.'),
  t('Un familiar insiste en que alguien estaba aquí.', 'A relative insists that someone was here.'),
  t('Nadie ha revisado este lado.', 'Nobody has checked this side.'),
  t('Hay versiones distintas. Trabájela como si hubiera alguien.', 'Accounts differ. Work it as if someone were there.'),
];

export function stageOrders(plan: StagePlan): AreaOrders[] {
  const base = OPS[plan.scenario].areas, intel = shuffle(INTEL);
  return plan.areas.map((a, i) => ({ ...base.find((o) => o.spec === a.spec)!, category: 'C' as const, intel: intel[i % intel.length], hidden: true }));
}

export function stageSituation(plan: StagePlan, lang: Language): string {
  const n = plan.areas.length;
  if (plan.level === 1) return lang === 'es' ? 'Hoy es práctica. Hay una persona escondida en su área.' : 'Today is practice. One person is hidden in your area.';
  const es = `${plan.stages > 1 ? `Es la búsqueda ${plan.stage} de ${plan.stages}. ` : ''}Tienen ${n} áreas. No sabemos cuántas personas hay, y alguna puede estar vacía.`;
  return lang === 'es' ? es : `${plan.stages > 1 ? `This is search ${plan.stage} of ${plan.stages}. ` : ''}You have ${n} areas. We do not know how many people there are, and some may be empty.`;
}

/** The interview of the readiness evaluations, on top of the questions every mission has. */
export const INTERVIEW: Array<{ id: string; ask: T; answers: T[] }> = [
  { id: 'when', ask: t('¿A qué hora colapsó y qué uso tenía?', 'When did it collapse, and what was it used for?'), answers: [t('Hace unas seis horas. Eran viviendas, y a esa hora había gente en casa.', 'About six hours ago. These were homes, and people were in at that hour.'), t('Anoche. Abajo había comercio y arriba viviendas.', 'Last night. Shops below, homes above.')] },
  { id: 'engineer', ask: t('¿Ya lo revisó un ingeniero?', 'Has an engineer checked it?'), answers: [t('Sí. Pueden trabajar por fuera y en los accesos. No suban a losas inclinadas.', 'Yes. You can work outside and at the openings. Stay off leaning slabs.'), t('Solo por fuera. Si oyen crujidos, salgan y avisen.', 'Only from outside. If you hear cracking, get out and tell us.')] },
  { id: 'medical', ask: t('¿Hay apoyo médico y veterinario?', 'Is there medical and vet support?'), answers: [t('Médico sí, en el puesto. El veterinario está a veinte minutos.', 'A medic, yes, at the post. The vet is twenty minutes away.'), t('Los dos están en la base.', 'Both are at the base.')] },
];

/** How one search went, as the engine saw it. */
export interface SearchResult {
  found: number;
  total: number;
  falseAlarms: number;
  /** Areas declared empty, or alerts turned down, with someone there. */
  missed: number;
  /** Orders given to the dog once it was on scent or barking. */
  helped: number;
  recall: boolean;
  wind: boolean;
  /** Questions asked at the command post, out of the ones on offer. */
  asked: number;
  askable: number;
  /** 0 to 1: how well the chosen side faced the wind, and whether the dog was sent from there. */
  entry: number;
  entered: boolean;
  covered: number;
  reported: boolean;
  quiz: { right: number; of: number } | null;
  timedOut: boolean;
  elapsedSec: number;
  /** Seconds the dog worked exhausted or overheated. */
  strainSec: number;
  stamina: number;
  heat: number;
}

export interface Check { ok: boolean; must: boolean; label: string; value: string; tip: string | null; source: string | null }
export interface Verdict { passed: boolean; score: number | null; checks: Check[] }

/** Seconds of overwork that a level allows in all. */
const STRAIN_MAX = 20;

export function judge(id: LevelId, results: SearchResult[], lang: Language): Verdict {
  const es = lang === 'es', L = levelSpec(id), sum = (k: 'found' | 'total' | 'falseAlarms' | 'missed' | 'helped' | 'strainSec') => results.reduce((a, r) => a + r[k], 0);
  const found = sum('found'), total = sum('total'), falses = sum('falseAlarms'), late = results.some((r) => r.timedOut), r0 = results[0];
  const c: Check[] = [], add = (ok: boolean, must: boolean, label: T, value: string, tip: T | null, source: T | null) => c.push({ ok, must, label: label[lang], value, tip: ok || !tip ? null : tip[lang], source: source ? source[lang] : null });
  const need = id === 1 ? 1 : id <= 3 ? 2 : id === 4 ? 5 : Math.ceil(total * 0.7), of = es ? 'de' : 'of';
  add(found >= need, true, t('Personas localizadas', 'People located'), `${found} ${of} ${total}`, t('Mande al perro contra el viento y cubra toda el área antes de darla por vacía.', 'Send the dog into the wind, and cover the whole area before calling it empty.'), id === 5 ? MRT : id === 3 ? FCI : id === 1 ? null : FEMA);
  let score: number | null = null;
  if (id === 1) {
    add(r0.recall, true, t('Vuelve al primer llamado', 'Returns on the first call'), r0.recall ? (es ? 'sí' : 'yes') : 'no', t('Llámelo una vez y espere. Repetir el llamado le enseña que el primero no cuenta.', 'Call once and wait. Repeating the call teaches the dog that the first one does not count.'), ARG);
    add(r0.wind, false, t('Viento comprobado', 'Wind checked'), r0.wind ? (es ? 'sí' : 'yes') : 'no', t('Suelte polvo antes de entrar para saber por dónde viene el olor.', 'Release dust before going in, to know where scent will come from.'), MRT);
  } else {
    const max = id >= 4 ? 1 : 0;
    add(id === 3 ? falses < 2 : falses <= max, true, t('Falsas alarmas', 'False alarms'), String(falses), t('Olfatear sin ladrar no es un hallazgo. Espere el ladrido sostenido.', 'Sniffing without barking is not a find. Wait for the sustained bark.'), id === 5 ? MRT : id === 3 ? FCI : FEMA);
  }
  if (id === 2) add(sum('helped') === 0, true, t('Sin ayuda al perro', 'No help to the dog'), sum('helped') === 0 ? (es ? 'en silencio' : 'silent') : es ? `habló ${sum('helped')} ${sum('helped') === 1 ? 'vez' : 'veces'}` : `spoke ${sum('helped')}×`, t('Cuando el perro capta olor o ladra, no dé más órdenes.', 'Once the dog has scent or barks, give no more orders.'), FCI);
  if (id === 3) {
    const pts = { find: Math.min(2, found) * 25, ask: r0.askable ? Math.round(Math.min(1, r0.asked / Math.max(1, r0.askable - 2)) * 10) : 0, wind: r0.wind ? 10 : 0, entry: Math.round(r0.entry * 12) + (r0.entered ? 8 : 0), cover: Math.round((Math.min(1, r0.covered / 0.7) * 5)) + (r0.reported ? 5 : 0) };
    score = Math.max(0, pts.find + pts.ask + pts.wind + pts.entry + pts.cover - (falses > 0 ? 40 : 0));
    add(score >= 70, true, t('Puntos', 'Points'), `${score} ${of} 100`, null, FCI);
    add(pts.ask >= 8, false, t('Entrevista', 'Interview'), `${pts.ask} ${of} 10`, t('Pregunte más antes de entrar.', 'Ask more before going in.'), FEMA);
    add(r0.wind, false, t('Viento comprobado', 'Wind checked'), `${pts.wind} ${of} 10`, t('Compruebe el viento antes de mandar al perro.', 'Check the wind before you send the dog.'), MRT);
    add(pts.entry >= 15, false, t('Entrada', 'Way in'), `${pts.entry} ${of} 20`, t('Elija el lado hacia donde sopla el viento, y mande al perro desde ahí.', 'Choose the side the wind blows towards, and send the dog from there.'), FCI);
    add(pts.cover >= 9, false, t('Cobertura e informe', 'Coverage and report'), `${pts.cover} ${of} 10`, t('Cubra al menos 70% de cada área y repórtela.', 'Cover at least 70% of each area and report it.'), FCI);
  }
  if (id >= 4) {
    const q = results.reduce((a, r) => ({ right: a.right + (r.quiz?.right ?? 0), of: a.of + (r.quiz?.of ?? 0) }), { right: 0, of: 0 });
    add(q.of > 0 && q.right === q.of, false, t('Informe al comando', 'Report to command'), q.of ? `${q.right} ${of} ${q.of}` : es ? 'sin informe' : 'no report', t('Revise el mapa del celular antes de volver al puesto.', 'Check the map on your phone before you go back to the post.'), FEMA);
  }
  if (id === 5) add(sum('strainSec') <= STRAIN_MAX, true, t('Cuidado del perro', 'Care of the dog'), sum('strainSec') <= STRAIN_MAX ? (es ? 'bien' : 'good') : es ? 'agotado' : 'exhausted', t('Dele agua y descanso cuando baje el ritmo, antes de que se agote.', 'Give water and rest when it slows down, before it is spent.'), null);
  if (sum('missed') > 0) add(false, false, t('Personas dadas por ausentes', 'People declared absent'), String(sum('missed')), t('Antes de cerrar un área, dele otra pasada desde otro lado.', 'Before you close an area, give it another pass from another side.'), ARG);
  if (L.limitSec) add(!late, false, t('Tiempo', 'Time'), late ? (es ? 'se agotó' : 'ran out') : es ? 'a tiempo' : 'in time', t('Decida el orden de las áreas antes de entrar.', 'Decide the order of the areas before you go in.'), id === 5 ? MRT : id === 3 ? FCI : FEMA);
  return { passed: c.every((x) => x.ok || !x.must), score, checks: c };
}

// ---------------------------------------------------------------- progress kept on this device

const KEY = 'binomio_k9_levels_v1';
export interface LevelRun { level: LevelId; plans: StagePlan[]; results: SearchResult[] }
export interface LevelProgress { passed: Partial<Record<LevelId, string>>; run: LevelRun | null }

export function loadLevels(): LevelProgress {
  try {
    const raw = JSON.parse(window.localStorage.getItem(KEY) ?? 'null') as LevelProgress | null;
    if (raw && typeof raw === 'object' && raw.passed) return { passed: raw.passed, run: raw.run && raw.run.plans?.length > raw.run.results?.length ? raw.run : null };
  } catch { /* nothing saved, or storage is closed */ }
  return { passed: {}, run: null };
}

export function saveLevels(p: LevelProgress): void {
  try { window.localStorage.setItem(KEY, JSON.stringify(p)); } catch { /* the level still plays */ }
}

/** What the screens show while a level is being played. */
export interface LevelHud {
  id: LevelId;
  name: string;
  stage: number;
  stages: number;
  leftSec: number | null;
  found: number;
  lesson: { id: LessonId; text: string; source: string } | null;
  goal: string;
}
