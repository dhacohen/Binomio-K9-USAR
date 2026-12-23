import { Language, ScenarioId, ScenarioSpec } from './types';

/**
 * Mission flow with the incident command: opening orders, one work area at a time, report by radio, next area.
 *
 * Follows public guidance: sector letter plus worksite number, triage categories A to D, search levels and the
 * worksite box (INSARAG Guidelines Vol. II, Man. B, 2020); situation, objective, safety message and sketch in the
 * opening orders (ICS form 201); hazards of the area told to the handler, buried people nobody can see and areas that
 * turn out empty (Argentine rules for live search in collapsed structures, 2024).
 *
 * Every person, building and report below is part of an exercise. None of it describes what happened in a real event.
 */

type T = Record<Language, string>;

export type TriageCategory = 'A' | 'B' | 'C';

export interface AreaOrders {
  /** Victim spec this area is built around; the last one of each scenario holds nobody. */
  spec: string;
  name: T;
  category: TriageCategory;
  /** What neighbours and first responders say. It can be wrong. */
  intel: T;
  hazard: T;
  /** Nobody to be seen from outside: only the dog can tell. */
  hidden?: boolean;
}

export interface ScenarioOps {
  situation: T;
  /** People reported missing, which is not the same as people buried. */
  missing: number;
  /** Who went in before the dog. */
  entered: T;
  utilities: T;
  /** In the order command assigns them. */
  areas: AreaOrders[];
}

const t = (es: string, en: string): T => ({ es, en });

export const OPS: Record<ScenarioId, ScenarioOps> = {
  training: {
    situation: t('Práctica con dos figurantes escondidos. Una de las tres áreas está vacía.', 'Practice with two hidden helpers. One of the three areas is empty.'),
    missing: 3,
    entered: t('Los instructores caminaron toda la pista esta mañana. Habrá olor humano viejo.', 'Instructors walked the whole yard this morning. Expect old human scent.'),
    utilities: t('Sin gas ni electricidad en la pista.', 'No gas or power in the yard.'),
    areas: [
      { spec: 'tr-v1', name: t('Caños de hormigón', 'Concrete culverts'), category: 'A', intel: t('El instructor oyó golpes dentro de un caño.', 'The instructor heard tapping inside a culvert.'), hazard: t('Bordes de caño resbalosos.', 'Slippery culvert edges.') },
      { spec: 'tr-f1', name: t('Zona de mochilas', 'Backpack corner'), category: 'C', intel: t('Dicen que alguien pasó por ahí. Nadie lo confirma.', 'Someone was said to pass through. Nobody confirms it.'), hazard: t('Tablas sueltas.', 'Loose boards.') },
      { spec: 'tr-v2', name: t('Pila de losas', 'Slab pile'), category: 'C', intel: t('No hay sonidos. Trabaje como si hubiera alguien enterrado.', 'No sounds. Work it as if someone were buried.'), hazard: t('Losas apiladas: no suba.', 'Stacked slabs: stay off them.'), hidden: true },
    ],
  },
  mexico: {
    situation: t('Edificios de departamentos colapsados sobre una avenida. Vecinos hablan de cuatro personas.', 'Apartment blocks down across an avenue. Neighbours speak of four people.'),
    missing: 4,
    entered: t('Voluntarios quitaron escombro a mano en el frente durante la noche.', 'Volunteers cleared rubble by hand along the front overnight.'),
    utilities: t('Gas cortado en la cuadra. Cables caídos sin confirmar corte.', 'Gas shut off on the block. Downed cables, cut-off not confirmed.'),
    areas: [
      { spec: 'mx-v3', name: t('Sótano parcial', 'Partial basement'), category: 'A', intel: t('Una brigada oyó una voz hace veinte minutos.', 'A crew heard a voice twenty minutes ago.'), hazard: t('Losa inclinada sobre el acceso.', 'Leaning slab over the way in.') },
      { spec: 'mx-v2', name: t('Bloque oriente', 'East block'), category: 'B', intel: t('Golpes metálicos, sin ritmo claro.', 'Metallic tapping with no clear rhythm.'), hazard: t('Varilla expuesta.', 'Exposed rebar.'), hidden: true },
      { spec: 'mx-f1', name: t('Entrada de la avenida', 'Avenue entrance'), category: 'C', intel: t('Un familiar cree que su hermano salió por aquí.', 'A relative thinks a brother left this way.'), hazard: t('Vidrio en el suelo.', 'Glass on the ground.') },
      { spec: 'mx-v1', name: t('Cubo de escaleras', 'Stairwell'), category: 'C', intel: t('Nadie responde. Vivía una persona mayor en el primer piso.', 'No answer. An older person lived on the first floor.'), hazard: t('Escalera colgada.', 'Hanging stairs.'), hidden: true },
    ],
  },
  guatemala: {
    situation: t('Viviendas de adobe caídas en una aldea. La auxiliatura reporta cuatro personas sin ubicar.', 'Adobe homes down in a village. Local leaders report four people unaccounted for.'),
    missing: 4,
    entered: t('Vecinos excavaron con azadones en dos casas. Ya se retiraron.', 'Neighbours dug by hoe at two houses. They have pulled back.'),
    utilities: t('Sin luz en la aldea. Cilindros de gas de cocina entre los restos.', 'No power in the village. Cooking gas cylinders among the debris.'),
    areas: [
      { spec: 'gt-v3', name: t('Casa del fondo', 'Far house'), category: 'A', intel: t('Oyeron respirar a alguien bajo el techo.', 'Someone was heard breathing under the roof.'), hazard: t('Muro de adobe por caer.', 'Adobe wall about to fall.') },
      { spec: 'gt-v1', name: t('Casa de la puerta', 'Doorframe house'), category: 'C', intel: t('El marco quedó en pie. Podría haber espacio debajo.', 'The doorframe held. There may be space beneath.'), hazard: t('Vigas sueltas y polvo.', 'Loose beams and dust.'), hidden: true },
      { spec: 'gt-f1', name: t('Bodega de granos', 'Grain store'), category: 'C', intel: t('Guardaban ropa y comida. Nadie sabe si había gente.', 'Clothes and food were kept there. Nobody knows if anyone was in.'), hazard: t('Cilindro de gas cerca.', 'Gas cylinder nearby.') },
      { spec: 'gt-v2', name: t('Patio colonial', 'Colonial courtyard'), category: 'C', intel: t('Una niña dice que su tía estaba en el corredor.', 'A child says an aunt was in the corridor.'), hazard: t('Tejas sueltas.', 'Loose roof tiles.'), hidden: true },
    ],
  },
  venezuela: {
    situation: t('Edificio de concreto colapsado con estacionamiento. Hay cuatro personas sin ubicar y mucho calor.', 'Concrete building with parking deck down. Four people unaccounted for, and heavy heat.'),
    missing: 4,
    entered: t('Bomberos revisaron el frente y salieron hace una hora.', 'Firefighters checked the front and left an hour ago.'),
    utilities: t('Posible fuga de gasolina de los vehículos.', 'Possible petrol leak from the vehicles.'),
    areas: [
      { spec: 've-v3', name: t('Fondo del edificio', 'Back of the building'), category: 'A', intel: t('Vieron una luz débil entre los escombros.', 'A faint light was seen in the rubble.'), hazard: t('Techo bajo e inestable.', 'Low, unstable ceiling.') },
      { spec: 've-f1', name: t('Vehículo del acceso', 'Car at the entrance'), category: 'C', intel: t('El dueño del carro no aparece.', 'The car owner is missing.'), hazard: t('Olor a gasolina.', 'Smell of petrol.') },
      { spec: 've-v1', name: t('Estacionamiento', 'Parking deck'), category: 'B', intel: t('El vigilante estaba de turno aquí.', 'The guard was on shift here.'), hazard: t('Losa apoyada en vehículos.', 'Slab resting on vehicles.'), hidden: true },
      { spec: 've-v2', name: t('Columnas del este', 'East columns'), category: 'C', intel: t('Sin sonidos. Hay huecos entre las columnas.', 'No sounds. There are gaps between the columns.'), hazard: t('Columnas partidas.', 'Broken columns.'), hidden: true },
    ],
  },
  valdivia: {
    situation: t('Casas de madera desplazadas por el sismo, con lluvia. Faltan cuatro personas.', 'Timber houses shifted by the quake, in the rain. Four people missing.'),
    missing: 4,
    entered: t('Una patrulla cruzó el área antes de que lloviera. El olor viejo se lavó.', 'A patrol crossed before the rain. The old scent has washed out.'),
    utilities: t('Electricidad cortada en todo el sector.', 'Power is off across the sector.'),
    areas: [
      { spec: 'vl-v3', name: t('Refugio alto', 'Upper shelter'), category: 'A', intel: t('Hubo señas con un pañuelo antes de anochecer.', 'Someone waved a cloth before dusk.'), hazard: t('Barro y pendiente.', 'Mud and slope.') },
      { spec: 'vl-v1', name: t('Cabaña desplazada', 'Shifted cabin'), category: 'B', intel: t('Golpes en la madera, cada vez menos.', 'Knocks on wood, fewer each time.'), hazard: t('Clavos y tablas.', 'Nails and planks.'), hidden: true },
      { spec: 'vl-f1', name: t('Equipo mojado', 'Wet gear'), category: 'C', intel: t('Hay mochilas. No se sabe de quién son.', 'There are packs. Nobody knows whose.'), hazard: t('Suelo inundado.', 'Flooded ground.') },
      { spec: 'vl-v2', name: t('Tablones y roca', 'Planks and rock'), category: 'C', intel: t('Nadie ha podido acercarse.', 'Nobody has been able to get close.'), hazard: t('Rocas sueltas.', 'Loose rock.'), hidden: true },
    ],
  },
  peru: {
    situation: t('Deslizamiento de roca sobre una ruta de altura. Un grupo de cuatro no regresó.', 'Rockslide over a mountain trail. A group of four did not return.'),
    missing: 4,
    entered: t('Dos guardaparques cruzaron por la parte baja.', 'Two park rangers crossed along the lower side.'),
    utilities: t('Sin servicios en la zona. El riesgo es la roca suelta.', 'No utilities here. The risk is loose rock.'),
    areas: [
      { spec: 'pe-v2', name: t('Cabaña de piedra', 'Stone hut'), category: 'A', intel: t('Un arriero oyó gritos hace una hora.', 'A muleteer heard shouting an hour ago.'), hazard: t('Muro de piedra seca.', 'Dry-stone wall.') },
      { spec: 'pe-v1', name: t('Pie de la roca madre', 'Foot of the bedrock'), category: 'C', intel: t('El sendero pasaba por aquí.', 'The trail ran through here.'), hazard: t('Bloques inestables.', 'Unstable boulders.'), hidden: true },
      { spec: 'pe-f1', name: t('Campamento bajo', 'Lower camp'), category: 'C', intel: t('Quedó equipo del grupo. Puede que nadie esté aquí.', 'The group left gear. There may be nobody here.'), hazard: t('Grava suelta.', 'Loose gravel.') },
      { spec: 'pe-v3', name: t('Parte alta', 'Upper slope'), category: 'C', intel: t('Rastro débil. Nadie ha subido.', 'Faint trail. Nobody has gone up.'), hazard: t('Caída de piedras.', 'Rockfall.'), hidden: true },
    ],
  },
  haiti: {
    situation: t('Viviendas y un comercio colapsados. Se busca a cuatro personas, con calor extremo.', 'Homes and a shop collapsed. Four people sought, in extreme heat.'),
    missing: 4,
    entered: t('Familiares entraron y salieron todo el día. Hay mucho olor humano.', 'Relatives went in and out all day. There is a lot of human scent.'),
    utilities: t('Cables caídos sin energía, según la empresa eléctrica.', 'Downed cables, dead according to the power company.'),
    areas: [
      { spec: 'hi-v1', name: t('Vivienda oeste', 'West house'), category: 'A', intel: t('Una voz responde cuando hay silencio.', 'A voice answers when it is quiet.'), hazard: t('Bloques sueltos.', 'Loose blocks.') },
      { spec: 'hi-v3', name: t('Vivienda del fondo', 'Back house'), category: 'B', intel: t('Golpes débiles, difíciles de ubicar.', 'Faint knocks, hard to place.'), hazard: t('Techo hundido.', 'Sagging roof.'), hidden: true },
      { spec: 'hi-f1', name: t('Frente del comercio', 'Shop front'), category: 'C', intel: t('Dicen que quedó un empleado. Otros lo vieron salir.', 'A worker is said to be inside. Others saw them leave.'), hazard: t('Mercancía apilada.', 'Stacked goods.') },
      { spec: 'hi-v2', name: t('Comercio', 'Shop'), category: 'C', intel: t('Sin respuesta desde ayer.', 'No answer since yesterday.'), hazard: t('Losa partida.', 'Broken slab.'), hidden: true },
    ],
  },
  ecuador: {
    situation: t('Edificios de pórticos colapsados, de noche y sin luz. Faltan cuatro personas.', 'Concrete frame buildings down, at night with no lights. Four people missing.'),
    missing: 4,
    entered: t('El turno anterior revisó la calle, no los edificios.', 'The last shift checked the street, not the buildings.'),
    utilities: t('Apagón general. Tanques de gas sin revisar.', 'General blackout. Gas tanks not checked.'),
    areas: [
      { spec: 'ec-v2', name: t('Pórtico oriente', 'East frame'), category: 'A', intel: t('Se vio una pantalla encendida entre las losas.', 'A lit phone screen was seen between the slabs.'), hazard: t('Losa colgada.', 'Hanging slab.') },
      { spec: 'ec-v1', name: t('Pórtico occidente', 'West frame'), category: 'B', intel: t('Golpes espaciados desde el turno anterior.', 'Spaced knocks since the last shift.'), hazard: t('Varilla y vidrio.', 'Rebar and glass.'), hidden: true },
      { spec: 'ec-f1', name: t('Vereda', 'Sidewalk'), category: 'C', intel: t('Quedaron pertenencias. No hay reporte de persona.', 'Belongings were left. No person reported.'), hazard: t('Poca visibilidad.', 'Low visibility.') },
      { spec: 'ec-v3', name: t('Parte trasera', 'Rear side'), category: 'C', intel: t('Nadie ha entrado aquí.', 'Nobody has been in here.'), hazard: t('Muro inclinado.', 'Leaning wall.'), hidden: true },
    ],
  },
  loma_prieta: {
    situation: t('Tramo de viaducto colapsado con niebla. Cuatro personas sin ubicar.', 'Viaduct section down in the fog. Four people unaccounted for.'),
    missing: 4,
    entered: t('Grúas trabajaron en un extremo. Ya están detenidas.', 'Cranes worked at one end. They are now stopped.'),
    utilities: t('Alumbrado cortado. Combustible en el suelo.', 'Lighting is cut. Fuel on the ground.'),
    areas: [
      { spec: 'lp-v1', name: t('Extremo oeste', 'West end'), category: 'A', intel: t('Una persona pidió ayuda por teléfono desde aquí.', 'Someone phoned for help from here.'), hazard: t('Losa pesada sobre apoyos dañados.', 'Heavy slab on damaged supports.') },
      { spec: 'lp-f1', name: t('Rampa de acceso', 'Access ramp'), category: 'C', intel: t('Un auto vacío con la puerta abierta.', 'An empty car with an open door.'), hazard: t('Combustible.', 'Fuel.') },
      { spec: 'lp-v3', name: t('Bajo el tablero', 'Under the deck'), category: 'C', intel: t('Sin sonidos. Hay espacios de vida posibles.', 'No sounds. There are possible survival spaces.'), hazard: t('Concreto por desprenderse.', 'Concrete about to break off.'), hidden: true },
      { spec: 'lp-v2', name: t('Extremo este', 'East end'), category: 'C', intel: t('La cámara no llegó hasta el fondo.', 'The search camera did not reach the end.'), hazard: t('Acero torcido.', 'Twisted steel.'), hidden: true },
    ],
  },
  hatay: {
    situation: t('Bloque de seis pisos colapsado sobre la calle. Faltan cuatro personas.', 'Six-storey block down across the street. Four people missing.'),
    missing: 4,
    entered: t('Voluntarios trabajaron en la fachada. Salieron hace media hora.', 'Volunteers worked on the facade. They left half an hour ago.'),
    utilities: t('Gas cortado. Agua acumulada en el lado este.', 'Gas shut off. Standing water on the east side.'),
    areas: [
      { spec: 'ht-v1', name: t('Ala oeste', 'West wing'), category: 'A', intel: t('Responde con golpes cuando se le llama.', 'Taps back when called.'), hazard: t('Losa inclinada.', 'Leaning slab.') },
      { spec: 'ht-v2', name: t('Ala este', 'East wing'), category: 'C', intel: t('Una familia vivía aquí. No contestan.', 'A family lived here. No answer.'), hazard: t('Viga maestra partida.', 'Broken main beam.'), hidden: true },
      { spec: 'ht-f1', name: t('Portal', 'Entrance hall'), category: 'C', intel: t('Hay ropa y maletas. Quizá ya salieron.', 'Clothes and suitcases. They may have left.'), hazard: t('Vidrio y varilla.', 'Glass and rebar.') },
      { spec: 'ht-v3', name: t('Patio interior', 'Inner courtyard'), category: 'B', intel: t('El equipo acústico oyó algo una sola vez.', 'The listening team heard something only once.'), hazard: t('Muro sin apoyo.', 'Unsupported wall.'), hidden: true },
    ],
  },
  atlas: {
    situation: t('Casas de adobe escalonadas en una ladera. Faltan cuatro personas.', 'Terraced adobe houses on a hillside. Four people missing.'),
    missing: 4,
    entered: t('Vecinos retiraron escombro en la casa baja.', 'Neighbours moved rubble at the lower house.'),
    utilities: t('Sin servicios. El riesgo es la ladera.', 'No utilities. The slope is the risk.'),
    areas: [
      { spec: 'at-v2', name: t('Casa de arriba', 'Upper house'), category: 'A', intel: t('Una vecina oyó llorar al amanecer.', 'A neighbour heard crying at dawn.'), hazard: t('Ladera inestable.', 'Unstable slope.') },
      { spec: 'at-v1', name: t('Casa del camino', 'Roadside house'), category: 'C', intel: t('No saben si la familia estaba dentro.', 'It is not known if the family was in.'), hazard: t('Adobe suelto.', 'Loose adobe.'), hidden: true },
      { spec: 'at-f1', name: t('Corral', 'Animal pen'), category: 'C', intel: t('Había mantas y animales. Puede confundir.', 'Blankets and animals were here. It may mislead.'), hazard: t('Piedras sueltas.', 'Loose stones.') },
      { spec: 'at-v3', name: t('Casa del fondo', 'Back house'), category: 'B', intel: t('Golpes en un cántaro, ya sin repetirse.', 'Knocks on a jar, not repeated since.'), hazard: t('Techo de troncos.', 'Log roof.'), hidden: true },
    ],
  },
  maule: {
    situation: t('Alud de roca sobre un refugio. Cuatro senderistas sin ubicar, con frío intenso.', 'Rockslide over a refuge. Four hikers unaccounted for, in severe cold.'),
    missing: 4,
    entered: t('Nadie ha entrado desde el alud.', 'Nobody has gone in since the slide.'),
    utilities: t('Cilindro de gas dentro del refugio.', 'Gas cylinder inside the refuge.'),
    areas: [
      { spec: 'ma-v2', name: t('Refugio', 'Refuge'), category: 'A', intel: t('Hubo un aviso por radio desde adentro.', 'A radio call came from inside.'), hazard: t('Gas y madera partida.', 'Gas and split timber.') },
      { spec: 'ma-v3', name: t('Parte alta del alud', 'Top of the slide'), category: 'B', intel: t('Vieron una señal de auxilio. El frío apremia.', 'A distress signal was seen. The cold is pressing.'), hazard: t('Nueva caída de roca.', 'More rockfall.'), hidden: true },
      { spec: 'ma-f1', name: t('Sendero bajo', 'Lower trail'), category: 'C', intel: t('Hay una mochila. No se sabe del dueño.', 'There is a backpack. Its owner is unknown.'), hazard: t('Hielo.', 'Ice.') },
      { spec: 'ma-v1', name: t('Bloque y pino', 'Boulder and pine'), category: 'C', intel: t('Sin señales. Quedaron huecos bajo la roca.', 'No signs. There are gaps under the rock.'), hazard: t('Bloque sin apoyo.', 'Unsupported boulder.'), hidden: true },
    ],
  },
};

export type AreaState = 'pending' | 'assigned' | 'worked';
export type ExtractionState = 'none' | 'queued' | 'moving' | 'working' | 'carrying' | 'done';

/** Live state of one work area, shared by the simulation and the screens. */
export interface WorkArea {
  orders: AreaOrders;
  /** Sector letter and worksite number, as in A-1. */
  code: string;
  node: number;
  x: number;
  z: number;
  r: number;
  state: AreaState;
  result: 'none' | 'found' | 'clear';
  reported: boolean;
  /** Command has already asked for another pass over a clear area. */
  secondPass: boolean;
  extraction: ExtractionState;
  /** Ground a dog can stand on inside the area, and how much of it has been covered. */
  cells: Array<{ x: number; z: number; y: number; done: boolean }>;
  covered: number;
  surveyed: boolean;
}

export interface AreaView {
  code: string;
  name: string;
  x: number;
  z: number;
  r: number;
  state: AreaState;
  result: 'none' | 'found' | 'clear';
  category: TriageCategory;
  extraction: ExtractionState;
}

/** The handler's map: same areas, marks and reports as command's log, plus where the pair has actually been. */
export interface SectorMap {
  areas: Array<AreaView & {
    covered: number;
    /** Painted by the handler, reported or not. */
    painted: 'none' | 'found' | 'clear';
    /** Seen from the air: way in and hazard are then drawn. */
    access: number | null;
    hazard: string | null;
  }>;
  current: string | null;
  cells: Array<[number, number]>;
  handlerTrail: Array<[number, number]>;
  dogTrail: Array<[number, number]>;
  handler: { x: number; z: number; yawDeg: number };
  dog: [number, number];
  crew: [number, number] | null;
  drone: [number, number] | null;
  photo: string | null;
  base: [number, number];
  windToDeg: number;
  radius: number;
}

export interface CommandLine { tone: 'body' | 'order' | 'risk' | 'care'; label: string; text: string }

/** What the command panel shows. The engine writes it, the screens only draw it. */
export interface CommandPanel {
  kind: 'orders' | 'report' | 'reply' | 'final';
  title: string;
  /** Set for scenarios inspired by a real event. */
  disclaimer: string | null;
  lines: CommandLine[];
  questions: Array<{ id: string; ask: string; answer: string | null }>;
  confirm: string;
  areas: AreaView[];
  current: string | null;
  base: [number, number];
  windToDeg: number;
  radius: number;
}

/** Coverage at which an empty area can be declared worked. */
export const COVER_NEEDED = 0.7;

const COMPASS: Record<Language, string[]> = {
  es: ['norte', 'noreste', 'este', 'sureste', 'sur', 'suroeste', 'oeste', 'noroeste'],
  en: ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'],
};

export function bearingWord(dx: number, dz: number, lang: Language): string {
  const a = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return COMPASS[lang][((Math.round(a / 45) % 8) + 8) % 8];
}

const S = {
  es: {
    ordersTitle: 'Indicaciones de comando',
    exercise: 'Ejercicio: personas y edificios son ficticios.',
    situation: 'Situación', assignment: 'Su área', known: 'Lo que se sabe', risk: 'Riesgo', signals: 'Señales', report: 'Reporte', wind: 'Viento',
    ready: 'Recibido, entro',
    signalText: 'Un toque largo: silencio y alto. Tres cortos: evacúe.',
    reportText: 'Pinte el resultado y repórtelo a comando antes de cambiar de área.',
    cat: { A: 'prioridad A, persona viva confirmada', B: 'prioridad B, persona viva, rescate largo', C: 'prioridad C, posible persona' },
    askEntered: '¿Quién entró antes?', askUtilities: '¿Gas o electricidad?', askWhere: '¿Por dónde empiezo?',
    where: (d: string) => `Por el lado ${d} del área: es el acceso más abierto. Entre con el viento de frente si puede.`,
    reportTitle: (c: string) => `Reporte de ${c}`,
    you: 'Usted', command: 'Comando',
    found: (c: string, seen: boolean) => `Binomio a comando. ${c}: una persona viva marcada por ladrido sostenido${seen ? '' : '. No se ve desde afuera'}. Acceso pintado.`,
    clear: (c: string, p: number) => `Binomio a comando. ${c}: sin marcación del perro. Área cubierta al ${p}%. Resultado pintado.`,
    send: 'Enviar reporte',
    replyFound: (c: string) => `Recibido. El equipo de extracción entra a ${c}. Retire al perro y deje libre el acceso.`,
    replyClear: (c: string) => `Recibido. ${c} queda como trabajada, sin personas localizadas.`,
    worked: (c: string) => `${c} queda como trabajada.`,
    second: (c: string) => `Recibido, pero los familiares insisten en que hay alguien. Dé una segunda pasada a ${c} con el viento a favor del perro.`,
    keep: (c: string) => `Buen hallazgo fuera de su área. Siga con ${c}.`,
    next: 'Siguiente área',
    care: 'Perro', careText: 'Antes de entrar, agua y descanso para el perro.',
    go: 'Recibido, voy',
    finalTitle: 'Sector trabajado',
    final: 'Todas las áreas del sector quedaron trabajadas. Regrese con el perro para revisión y descanso.',
    finalPending: (c: string) => `Era la última área. Descanse al perro mientras el equipo de extracción saca a la persona de ${c}.`,
    close: 'Cerrar operación',
    dist: (m: number, d: string) => `a ${m} m al ${d} del puesto de comando`,
    distHere: (m: number, d: string) => `a ${m} m al ${d} de usted`,
  },
  en: {
    ordersTitle: 'Orders from command',
    exercise: 'Exercise: people and buildings are fictional.',
    situation: 'Situation', assignment: 'Your area', known: 'What is known', risk: 'Risk', signals: 'Signals', report: 'Report', wind: 'Wind',
    ready: 'Copy, going in',
    signalText: 'One long blast: quiet and stop. Three short: evacuate.',
    reportText: 'Paint the result and report it to command before changing area.',
    cat: { A: 'priority A, confirmed live person', B: 'priority B, live person, long rescue', C: 'priority C, possible person' },
    askEntered: 'Who went in before?', askUtilities: 'Gas or power?', askWhere: 'Where do I start?',
    where: (d: string) => `From the ${d} side of the area: it is the most open access. Work into the wind if you can.`,
    reportTitle: (c: string) => `Report on ${c}`,
    you: 'You', command: 'Command',
    found: (c: string, seen: boolean) => `K9 team to command. ${c}: one live person indicated by sustained barking${seen ? '' : '. Not visible from outside'}. Access painted.`,
    clear: (c: string, p: number) => `K9 team to command. ${c}: no indication from the dog. Area ${p}% covered. Result painted.`,
    send: 'Send report',
    replyFound: (c: string) => `Copy. The extraction team is entering ${c}. Pull the dog back and keep the access clear.`,
    replyClear: (c: string) => `Copy. ${c} is logged as worked, nobody located.`,
    worked: (c: string) => `${c} is logged as worked.`,
    second: (c: string) => `Copy, but relatives insist someone is there. Give ${c} a second pass with the wind helping the dog.`,
    keep: (c: string) => `Good find outside your area. Carry on with ${c}.`,
    next: 'Next area',
    care: 'Dog', careText: 'Water and rest for the dog before going in.',
    go: 'Copy, on my way',
    finalTitle: 'Sector worked',
    final: 'Every area in the sector has been worked. Bring the dog back for a check and rest.',
    finalPending: (c: string) => `That was the last area. Rest the dog while the extraction team brings the person out of ${c}.`,
    close: 'Close operation',
    dist: (m: number, d: string) => `${m} m ${d} of the command post`,
    distHere: (m: number, d: string) => `${m} m ${d} of you`,
  },
} as const;

export const opsText = (lang: Language) => S[lang];

/** The same orders, said out loud at the command post. */
export const SPOKEN = {
  es: {
    greet: 'Binomio K9, bienvenidos. Estoy a cargo del incidente.',
    askArea: '¿Cuál es nuestra área?',
    area: (c: string, name: string, m: number, d: string) => `Empiezan en ${c}, ${name}. Está a ${m} metros al ${d} de aquí.`,
    now: (c: string, name: string, m: number, d: string) => `Su área es ${c}, ${name}. Está a ${m} metros al ${d} de aquí.`,
    cat: { A: 'Es prioridad A: hay una persona viva confirmada.', B: 'Es prioridad B: hay una persona viva y el rescate será largo.', C: 'Es prioridad C: puede haber una persona.' },
    risk: (h: string) => `Cuidado ahí. ${h}`,
    wind: (d: string, v: string) => `El viento viene del ${d}, a ${v} m/s. Aprovéchelo para el perro.`,
    signals: 'Un toque largo es silencio y alto. Tres cortos, evacúe de inmediato.',
    report: 'Pinte el resultado y repórtelo por radio antes de cambiar de área.',
    any: '¿Alguna pregunta?',
    more: '¿Algo más?',
    go: 'Recibido. Entramos.',
    bye: 'Cuídense. Las indicaciones quedan en su celular.',
    goLabel: 'Recibido, entramos',
    back: 'Bienvenidos de vuelta. ¿Cómo quedó el sector?',
    done: (n: number, p: number) => `Las ${n} áreas quedaron trabajadas. ${p === 0 ? 'No localizamos a nadie.' : p === 1 ? 'Localizamos a una persona viva.' : `Localizamos a ${p} personas vivas.`}`,
    pending: (c: string) => `Bien hecho. El equipo de extracción sigue en ${c}, ya no los necesitan ahí.`,
    noPending: 'Bien hecho. Ya están con el equipo médico.',
    rest: 'Revise al perro, dele agua y descansen. Se lo ganaron.',
    exercise: 'Ejercicio. Las personas y los edificios son ficticios.',
    tactic: '¿Cuál es su táctica? ¿Por qué lado entran?',
    side: (d: string) => `Por el ${d}`,
    sideSay: (d: string) => `Entramos por el ${d}, con el perro suelto y sin arnés.`,
    sideOk: 'Recibido. Esa es su táctica.',
    quizFound: '¿A cuántas personas marcó el perro?',
    quizEmpty: '¿Qué área quedó sin marcación?',
    quizNone: 'Ninguna',
    quizRight: 'Coincide con el croquis.',
    quizWrong: 'No coincide con el croquis. Revíselo antes de informar.',
    late: 'Se cumplió el tiempo de esta búsqueda. Regresen con el perro.',
    lateYou: (n: number, m: number) => `Quedaron trabajadas ${n} de ${m} áreas.`,
  },
  en: {
    greet: 'K9 team, welcome. I am in charge of this incident.',
    askArea: 'Which area is ours?',
    area: (c: string, name: string, m: number, d: string) => `You start at ${c}, ${name}. It is ${m} metres ${d} of here.`,
    now: (c: string, name: string, m: number, d: string) => `Your area is ${c}, ${name}. It is ${m} metres ${d} of here.`,
    cat: { A: 'It is priority A: one confirmed live person.', B: 'It is priority B: one live person, and a long rescue.', C: 'It is priority C: there may be someone.' },
    risk: (h: string) => `Take care there. ${h}`,
    wind: (d: string, v: string) => `The wind is from the ${d}, ${v} m/s. Use it for the dog.`,
    signals: 'One long blast means quiet and stop. Three short ones, evacuate at once.',
    report: 'Paint the result and report it by radio before you change area.',
    any: 'Any questions?',
    more: 'Anything else?',
    go: 'Copy. Going in.',
    bye: 'Stay safe. The orders are on your phone.',
    goLabel: 'Copy, going in',
    back: 'Welcome back. How did the sector go?',
    done: (n: number, p: number) => `All ${n} areas are worked. ${p === 0 ? 'We located nobody.' : p === 1 ? 'We located one live person.' : `We located ${p} live people.`}`,
    pending: (c: string) => `Well done. The extraction team is still at ${c}, they no longer need you there.`,
    noPending: 'Well done. They are with the medical team now.',
    rest: 'Check the dog, give it water and get some rest. You earned it.',
    exercise: 'Exercise. People and buildings are fictional.',
    tactic: 'What is your tactic? Which side are you going in from?',
    side: (d: string) => `From the ${d}`,
    sideSay: (d: string) => `We go in from the ${d}, dog off lead and no harness.`,
    sideOk: 'Copy. That is your tactic.',
    quizFound: 'How many people did the dog indicate?',
    quizEmpty: 'Which area had no indication?',
    quizNone: 'None',
    quizRight: 'That matches the sketch.',
    quizWrong: 'That does not match the sketch. Check it before you report.',
    late: 'Time is up for this search. Come back with the dog.',
    lateYou: (n: number, m: number) => `${n} of ${m} areas were worked.`,
  },
} as const;

/** What the screen needs while the orders are given in person. */
export interface BriefView {
  stage: 'site' | 'walk' | 'talk' | 'ask' | 'bye';
  who: 'cmd' | 'you' | null;
  text: string;
  /** Opening card: place and event. */
  title: string;
  sub: string;
  choices: Array<{ id: string; label: string }>;
}

export type PhoneTab = 'orders' | 'map' | 'drone';
export interface PhoneRule { text: string; source: string }
export interface PhoneView {
  tab: PhoneTab;
  title: string;
  disclaimer: string | null;
  lines: CommandLine[];
  questions: Array<{ id: string; ask: string; answer: string | null }>;
  canReplay: boolean;
  map: SectorMap | null;
  /** What the level being played asks for, and what it has taught so far. */
  level: { name: string; pass: string; rules: PhoneRule[] } | null;
}

/** Lines that hand over one area: where it is, what is known, what can hurt you. */
export function areaLines(a: WorkArea, lang: Language, from: [number, number], fromPost: boolean, label: string): CommandLine[] {
  const s = S[lang], o = a.orders;
  const dx = a.x - from[0], dz = a.z - from[1], m = Math.round(Math.hypot(dx, dz)), d = bearingWord(dx, dz, lang);
  return [
    { tone: 'order', label, text: `${a.code} · ${o.name[lang]}, ${fromPost ? s.dist(m, d) : s.distHere(m, d)} (${s.cat[o.category]}).` },
    { tone: 'body', label: s.known, text: o.intel[lang] },
    { tone: 'risk', label: s.risk, text: o.hazard[lang] },
  ];
}

export function opsFor(scenario: ScenarioSpec): ScenarioOps {
  return OPS[scenario.id];
}
