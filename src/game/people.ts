import * as THREE from 'three';
import { occlude } from './occlusion';
import { fileTexture, packed } from './surfaces';

/**
 * Everyone in the game: real body proportions, faces with photographed skin, and work clothes whose folds come from a
 * cloth simulation. Bodies, skins and hair start from MakeHuman (CC0); see tools/arte.
 */

const PATH = '/src/assets/modelos/';
export type Who = 'guia' | 'jefe' | 'marta' | 'tomas' | 'luis' | 'ana' | 'raul' | 'elias';
/** Faces for whoever works at the site, in no particular order. */
export const CREW: Who[] = ['tomas', 'luis', 'marta', 'raul', 'ana', 'guia', 'jefe'];

export const BONES = ['pelvis', 'spine', 'chest', 'head', 'thighL', 'shinL', 'footL', 'armL', 'foreL', 'handL', 'fingL', 'thighR', 'shinR', 'footR', 'armR', 'foreR', 'handR', 'fingR'];
/** Joints of a person standing at rest, metres. */
const JOINTS: Record<string, [string | null, number, number, number]> = {
  pelvis: [null, 0, 0.93, 0], spine: ['pelvis', 0, 1.0, -0.01], chest: ['spine', 0, 1.22, -0.01], head: ['chest', 0, 1.545, 0.006],
};
/** Wrist of the right hand at rest and the way the fingers point. */
export const WRIST: [number, number, number] = [0.262, 0.9, 0.05];
export const HAND_DIR: [number, number, number] = [-0.145, -0.966, 0.2126];
for (const [k, s] of [['L', -1], ['R', 1]] as const) {
  Object.assign(JOINTS, {
    [`thigh${k}`]: ['pelvis', s * 0.09, 0.91, 0], [`shin${k}`]: [`thigh${k}`, s * 0.108, 0.5, 0.02], [`foot${k}`]: [`shin${k}`, s * 0.118, 0.13, -0.024],
    [`arm${k}`]: ['chest', s * 0.186, 1.42, -0.012], [`fore${k}`]: [`arm${k}`, s * 0.255, 1.145, -0.035], [`hand${k}`]: [`fore${k}`, s * WRIST[0], WRIST[1], WRIST[2]],
    [`fing${k}`]: [`hand${k}`, s * (WRIST[0] + HAND_DIR[0] * 0.088), WRIST[1] + HAND_DIR[1] * 0.088, WRIST[2] + HAND_DIR[2] * 0.088],
  });
}

export function restBones(): Record<string, THREE.Bone> {
  const out: Record<string, THREE.Bone> = {};
  for (const n of BONES) {
    const [parent, x, y, z] = JOINTS[n], b = new THREE.Bone();
    b.userData.at = new THREE.Vector3(x, y, z);
    b.position.set(x, y, z);
    if (parent) { b.position.sub(out[parent].userData.at as THREE.Vector3); out[parent].add(b); }
    out[n] = b;
  }
  return out;
}

const HEAD_AT = new THREE.Vector3(0, 1.545, 0.006);

type Part = 'uniforme' | 'bota' | 'mano' | 'guante' | 'braga' | 'rodillera' | 'cinturon' | 'chaleco' | 'radio' | 'casco' | 'correa' | 'lampara' | 'gafas';
const KIT: Record<Dress, Part[]> = {
  rescate: ['uniforme', 'bota', 'guante', 'braga', 'rodillera', 'cinturon', 'chaleco', 'radio', 'casco', 'correa', 'lampara', 'gafas'],
  base: ['uniforme', 'bota', 'mano', 'braga', 'cinturon', 'chaleco', 'radio', 'casco', 'correa', 'lampara'],
  civil: ['uniforme', 'bota', 'mano'],
};
export type Dress = 'rescate' | 'base' | 'civil';

type Ref = [number, number, string];
interface RawMesh { n: number; pos: Ref; nor: Ref; uv: Ref; idx: Ref; hueso?: Ref; peso?: Ref; gestos?: Record<string, [Ref, Ref]>; partes?: Record<string, [number, number]>; iris?: string }
interface Pack { pos: number; meshes: Record<string, RawMesh>; read: (r: Ref) => ArrayLike<number> & { buffer: ArrayBufferLike } }

let pack: Pack | null = null;
let asked = false;
const waiting: Array<() => void> = [];

function open(buf: ArrayBuffer): Pack {
  const n = new DataView(buf).getUint32(4, true), head = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, n))) as { pos: number; mallas: Record<string, RawMesh> };
  const kinds: Record<string, new (b: ArrayBuffer, o: number, l: number) => ArrayLike<number> & { buffer: ArrayBufferLike }> = { int16: Int16Array, uint16: Uint16Array, int8: Int8Array, uint8: Uint8Array };
  return { pos: head.pos, meshes: head.mallas, read: ([o, l, k]) => new kinds[k](buf, 8 + n + o, l) };
}

/** Runs as soon as the models are in memory, at once when they already are. */
function whenReady(f: () => void): void {
  if (pack) { f(); return; }
  waiting.push(f);
  if (asked) return;
  asked = true;
  const done = (b: ArrayBuffer) => { pack = open(b); for (const w of waiting.splice(0)) w(); };
  const url = packed(`${PATH}gente.bin`);
  if (url.startsWith('data:')) {
    const s = atob(url.slice(url.indexOf(',') + 1)), b = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
    done(b.buffer);
  } else void fetch(url).then((r) => r.arrayBuffer()).then(done, () => { asked = false; });
}
/** Starts bringing the models while the player is still in the menu. */
export const preloadPeople = (): void => { whenReady(() => undefined); };

const geometries = new Map<string, THREE.BufferGeometry>();
export const GESTURES = ['habla', 'cierra', 'ceno', 'sube'] as const;

function baseGeometry(name: string, at?: THREE.Vector3): THREE.BufferGeometry {
  const key = name + (at ? '@' : '');
  const hit = geometries.get(key);
  if (hit) return hit;
  const P = pack!, m = P.meshes[name], g = new THREE.BufferGeometry();
  const raw = P.read(m.pos), pos = new Float32Array(raw.length);
  for (let i = 0; i < pos.length; i += 3) { pos[i] = raw[i] * P.pos - (at?.x ?? 0); pos[i + 1] = raw[i + 1] * P.pos - (at?.y ?? 0); pos[i + 2] = raw[i + 2] * P.pos - (at?.z ?? 0); }
  const nor = P.read(m.nor), n3 = new Int8Array(m.n * 4), cls = new Float32Array(m.n);
  for (let i = 0; i < m.n; i++) { n3[i * 4] = nor[i * 4]; n3[i * 4 + 1] = nor[i * 4 + 1]; n3[i * 4 + 2] = nor[i * 4 + 2]; cls[i] = nor[i * 4 + 3]; }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(n3, 4), 3, 0, true));
  g.setAttribute('uv', new THREE.BufferAttribute(new Uint16Array(P.read(m.uv)), 2, true));
  if (m.partes) g.setAttribute('aCls', new THREE.BufferAttribute(cls, 1));
  if (m.hueso && m.peso) {
    g.setAttribute('skinIndex', new THREE.BufferAttribute(new Uint8Array(P.read(m.hueso)), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(new Uint8Array(P.read(m.peso)), 4, true));
  }
  if (m.gestos) {
    g.morphTargetsRelative = true;
    g.morphAttributes.position = GESTURES.map((k) => {
      const d = new Float32Array(m.n * 3), [ri, rv] = m.gestos![k], ids = P.read(ri), v = P.read(rv);
      for (let i = 0; i < ids.length; i++) for (let c = 0; c < 3; c++) d[ids[i] * 3 + c] = v[i * 3 + c] * (P.pos / 4);
      return new THREE.BufferAttribute(d, 3);
    });
  }
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(P.read(m.idx)), 1));
  // Bones carry the vertices anywhere: one generous ball around the standing person
  g.boundingSphere = at ? new THREE.Sphere(new THREE.Vector3(0, 0.08, 0), 0.25) : new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.6);
  geometries.set(key, g);
  return g;
}

/** The clothes and gear this person wears, out of the full set. */
function bodyGeometry(dress: Dress, lod: 0 | 1): THREE.BufferGeometry {
  const key = `${dress}${lod}`, hit = geometries.get(key);
  if (hit) return hit;
  const all = baseGeometry(`cuerpo${lod}`), parts = pack!.meshes[`cuerpo${lod}`].partes!, src = all.index!.array;
  const g = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(all.attributes)) g.setAttribute(k, a);
  const n = KIT[dress].reduce((s, p) => s + parts[p][1], 0), idx = new Uint16Array(n);
  let o = 0;
  for (const p of KIT[dress]) { const [from, len] = parts[p]; idx.set(src.subarray(from, from + len), o); o += len; }
  g.setIndex(new THREE.BufferAttribute(idx, 1));
  g.boundingSphere = all.boundingSphere;
  geometries.set(key, g);
  return g;
}

const textures = new Map<string, THREE.Texture>();
const tex = (name: string, color: boolean, first: [number, number, number, number]): THREE.Texture => {
  let t = textures.get(name);
  if (!t) { t = fileTexture(`${PATH}${name}`, color, first, 4); textures.set(name, t); }
  return t;
};

const TILT = `vec3 pTilt(vec3 n, vec2 uv, vec2 r) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0);
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B)); float k = d == 0.0 ? 0.0 : inversesqrt(d);
  return normalize(n * sqrt(max(0.05, 1.0 - dot(r, r))) + (T * r.x + B * r.y) * k);
}`;

/** Lettering on the back and a name strip on the chest. */
function label(text: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.fillStyle = 'rgba(238,240,240,0.95)';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const fit = (s: string, y: number, size: number, max: number, weight = 700) => {
    g.font = `${weight} ${size}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    const w = g.measureText(s).width;
    if (w > max) g.font = `${weight} ${Math.floor((size * max) / w)}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    g.fillText(s, 128, y);
  };
  fit('USAR', 46, 92, 236);
  fit(text, 114, 52, 236);
  g.fillStyle = 'rgba(20,22,26,0.95)';
  g.fillRect(0, 168, 256, 88);
  g.fillStyle = 'rgba(232,234,234,0.95)';
  fit(text, 214, 60, 232);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export interface Outfit { who: Who; dress: Dress; cloth: number; vest: number; helmet: number; label: string }

function outfitMaterial(o: Outfit, own: Array<{ dispose: () => void }>): THREE.MeshStandardMaterial {
  const civil = o.dress === 'civil';
  const m = new THREE.MeshStandardMaterial({ map: tex(civil ? 'civil_c.webp' : 'ropa_c.webp', true, [70, 74, 80, 255]), roughness: 1, metalness: 0, side: THREE.DoubleSide });
  const u = {
    uRel: { value: tex('ropa_n.webp', false, [128, 128, 220, 255]) },
    uTint: { value: [o.who === 'luis' ? new THREE.Color(0.24, 0.18, 0.165) : TAN, new THREE.Color(o.cloth), new THREE.Color(o.vest), new THREE.Color(o.helmet)] },
    uLabel: { value: null as THREE.Texture | null },
  };
  if (!civil) { u.uLabel.value = label(o.label); own.push(u.uLabel.value); }
  m.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aCls; varying vec3 vRest; varying float vCls; varying float vBack;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vCls = aCls; vBack = normal.z;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vRest; varying float vCls; varying float vBack; uniform sampler2D uRel; uniform vec3 uTint[4]; ${civil ? '' : 'uniform sampler2D uLabel;'} vec3 pR_;
${TILT}`)
      .replace('#include <map_fragment>', `vec4 tx_ = texture2D(map, vMapUv);
float dy_ = saturate(tx_.a * 2.0 - 1.0);
vec3 tc_ = vCls > 3.5 ? vec3(1.0) : vCls > 2.5 ? uTint[3] : vCls > 1.5 ? uTint[2] : vCls > 0.5 ? uTint[1] : vec3(1.0);
diffuseColor.rgb *= tx_.rgb * mix(vec3(1.0), tc_, dy_) * (vCls > 3.5 ? uTint[0] : vec3(1.0));
${civil ? '' : `if (vCls > 1.5 && vCls < 2.5) {
  vec2 lu_ = vBack < 0.0 ? vec2(0.5 - vRest.x / 0.176, 0.375 + (vRest.y - 1.232) / 0.24) : vec2((vRest.x - 0.05) / 0.08, (vRest.y - 1.338) / 0.0275 * 0.34);
  float in_ = vBack < 0.0 ? step(0.36, lu_.y) * step(vRest.y, 1.4) : step(lu_.y, 0.34);
  if (in_ > 0.5 && lu_.x > 0.0 && lu_.x < 1.0 && lu_.y > 0.0) { vec4 lb_ = texture2D(uLabel, lu_); diffuseColor.rgb = mix(diffuseColor.rgb, lb_.rgb * (0.55 + 0.45 * tx_.g), lb_.a * 0.9); }
}`}`)
      .replace('#include <roughnessmap_fragment>', 'pR_ = texture2D(uRel, vMapUv).rgb;\nfloat roughnessFactor = pR_.z;')
      .replace('#include <normal_fragment_maps>', 'normal = pTilt(normal, vMapUv, (pR_.xy * 2.0 - 1.0) * faceDirection);');
  };
  m.customProgramCacheKey = () => `gente-${civil ? 1 : 0}`;
  return m;
}

/** People who work outdoors. */
const TAN = new THREE.Color(0.86, 0.75, 0.68);

function skinMaterial(who: Who): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ map: tex(`${who}_c.webp`, true, [150, 110, 90, 255]), roughness: 1, metalness: 0 });
  if (who !== 'luis') m.color.copy(TAN);
  const u = { uRel: { value: tex(`${who}_n.webp`, false, [128, 128, 150, 255]) } };
  m.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, u);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform sampler2D uRel; vec3 pR_;\n${TILT}`)
      .replace('#include <roughnessmap_fragment>', 'pR_ = texture2D(uRel, vMapUv).rgb;\nfloat roughnessFactor = pR_.z;')
      .replace('#include <normal_fragment_maps>', 'normal = pTilt(normal, vMapUv, (pR_.xy * 2.0 - 1.0) * 0.8 * faceDirection);')
      // Light that enters the skin comes out red where the sun turns to shade
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
#if NUM_DIR_LIGHTS > 0
{ float sN_ = dot(normal, directionalLights[0].direction); reflectedLight.directDiffuse += diffuseColor.rgb * directionalLights[0].color * vec3(0.007, 0.002, 0.001) * exp(-pow((sN_ - 0.05) * 3.4, 2.0)); }
#endif`);
  };
  m.customProgramCacheKey = () => 'piel';
  return m;
}

const HAIR: Partial<Record<Who, [string, number]>> = { marta: ['pelo_cola', 0x2a1d17], ana: ['pelo_cola', 0x5a3c28], tomas: ['pelo_corto', 0x1d1714], guia: ['pelo_corto', 0x35261c], raul: ['pelo_corto', 0x231b17], elias: ['pelo_corto', 0xb9b4ac] };

/** Head on its own, origin at the base of the skull and looking along +z: people under a blanket, for one. */
export function looseHead(who: Who, own: Array<{ dispose: () => void }>, dusty = 0): THREE.Group {
  const g = new THREE.Group(), skin = skinMaterial(who), h = new THREE.Mesh(EMPTY, skin);
  if (dusty) skin.color.lerp(new THREE.Color(0x9a9082), dusty);
  h.castShadow = h.receiveShadow = true;
  g.add(h);
  own.push(skin);
  whenReady(() => { h.geometry = baseGeometry(`${who}0`, HEAD_AT); h.updateMorphTargets(); });
  addEyes(who, g, own);
  addHair(who, g, own, dusty);
  return g;
}

function addEyes(who: Who, to: THREE.Object3D, own: Array<{ dispose: () => void }>): THREE.Mesh {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.08, metalness: 0, envMapIntensity: 0.8 }), e = new THREE.Mesh(EMPTY, m);
  own.push(m);
  m.map = tex(who === 'jefe' || who === 'ana' || who === 'elias' ? 'ojos_brown.webp' : 'ojos_darkbrown.webp', true, [90, 70, 60, 255]);
  m.color.setScalar(0.78);
  to.add(e);
  whenReady(() => { e.geometry = baseGeometry(`${who}_ojos`, HEAD_AT); });
  return e;
}

function addHair(who: Who, to: THREE.Object3D, own: Array<{ dispose: () => void }>, dusty: number): void {
  const spec = HAIR[who];
  if (!spec) return;
  const m = new THREE.MeshStandardMaterial({ color: spec[1], roughness: 0.62, side: THREE.DoubleSide, alphaTest: 0.45, map: tex(`${spec[0]}.webp`, true, [255, 255, 255, 0]) });
  m.color.lerp(new THREE.Color(0x8d8578), dusty);
  const o = new THREE.Mesh(EMPTY, m);
  o.castShadow = true;
  own.push(m);
  to.add(o);
  whenReady(() => { o.geometry = baseGeometry(spec[0], HEAD_AT); });
}

/** A model from the same file with no picture of its own. */
export function plainMesh(name: string, mat: THREE.Material): THREE.Mesh {
  const m = new THREE.Mesh(EMPTY, mat);
  m.castShadow = m.receiveShadow = true;
  whenReady(() => { m.geometry = baseGeometry(name); });
  return m;
}

const EMPTY = new THREE.BufferGeometry();
EMPTY.setAttribute('position', new THREE.BufferAttribute(new Float32Array(9), 3));
const _w = new THREE.Vector3();

export interface PersonOptions extends Outfit { who: Who; /** Metres at which the light version takes over. */ near: number; dusty?: number }

/** Body, head, eyes and hair hung from a skeleton that is standing at rest. */
export class Person {
  /** Speech, blink, frown and raised brows, 0 to 1. */
  public readonly face: number[] = [0, 0, 0, 0];

  constructor(group: THREE.Object3D, bones: Record<string, THREE.Bone>, o: PersonOptions, own: Array<{ dispose: () => void }>) {
    group.updateMatrixWorld(true);
    // Rest positions are written with the person at the origin, whatever they are standing on now
    const inverses = BONES.map((n) => { const p = bones[n].userData.at as THREE.Vector3; return new THREE.Matrix4().makeTranslation(-p.x, -p.y, -p.z); });
    const skeleton = new THREE.Skeleton(BONES.map((n) => bones[n]), inverses);
    own.push(skeleton);
    const cloth = outfitMaterial(o, own), skin = skinMaterial(o.who);
    if (o.dusty) skin.color.lerp(new THREE.Color(0x9a9082), o.dusty);
    own.push(cloth, skin);
    const body = new THREE.SkinnedMesh(EMPTY, cloth), head = new THREE.SkinnedMesh(EMPTY, skin);
    let lod: 0 | 1 = 1;
    const wear = () => {
      body.geometry = bodyGeometry(o.dress, lod);
      head.geometry = baseGeometry(`${o.who}${lod}`);
    };
    for (const m of [body, head]) {
      m.castShadow = m.receiveShadow = true;
      m.frustumCulled = false;
      m.bind(skeleton, new THREE.Matrix4());
      group.add(m);
    }
    head.morphTargetInfluences = this.face;
    whenReady(wear);
    const center = bones.chest;
    body.onBeforeRender = (_r, _s, cam) => {
      if (!pack) return;
      const d = center.getWorldPosition(_w).distanceTo((cam as THREE.PerspectiveCamera).position), want: 0 | 1 = d < o.near * (lod ? 1 : 1.12) ? 0 : 1;
      if (want !== lod) { lod = want; wear(); }
    };
    addEyes(o.who, bones.head, own);
    if (o.dress === 'civil') addHair(o.who, bones.head, own, o.dusty ?? 0);
  }
}

const v = () => new THREE.Vector3();
const _a = v(), _b = v(), _c = v(), _d = v(), _e = v(), _f = v(), _g = v();
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion();

/** Axes with y along the bone and z toward the pole. */
export function boneFrame(y: THREE.Vector3, pole: THREE.Vector3, out: THREE.Quaternion): THREE.Quaternion {
  _e.copy(y).normalize();
  _f.copy(pole).addScaledVector(_e, -pole.dot(_e));
  if (_f.lengthSq() < 1e-6) _f.set(1, 0, 0).addScaledVector(_e, -_e.x);
  _f.normalize();
  _g.crossVectors(_e, _f);
  return out.setFromRotationMatrix(_m.makeBasis(_g, _e, _f));
}

/**
 * Puts the end of a two-bone limb on a point, in the space of the group's root. The joint in between leans to `pole`.
 * Meant for people who hold one pose; those who move use the actor's own solver.
 */
export function reach(up: THREE.Bone, low: THREE.Bone, end: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3, restPole: THREE.Vector3): void {
  up.updateWorldMatrix(true, false);
  up.getWorldPosition(_a);
  const L1 = low.position.length(), L2 = end.position.length();
  const d = _b.copy(target).sub(_a), len = THREE.MathUtils.clamp(d.length(), 0.12, (L1 + L2) * 0.998);
  d.normalize();
  const cos = THREE.MathUtils.clamp((L1 * L1 + len * len - L2 * L2) / (2 * L1 * len), -1, 1);
  _c.copy(pole).addScaledVector(d, -pole.dot(d)).normalize();
  const mid = _d.copy(_a).addScaledVector(d, cos * L1).addScaledVector(_c, Math.sqrt(1 - cos * cos) * L1).clone(), tip = _a.clone().addScaledVector(d, len), bend = _c.clone();
  const turn = (b: THREE.Bone, restDir: THREE.Vector3, dir: THREE.Vector3) => {
    const rest = boneFrame(restDir, restPole, new THREE.Quaternion()).invert();
    boneFrame(dir, bend, _q).multiply(rest);
    b.parent!.getWorldQuaternion(_q2).invert();
    b.quaternion.copy(_q2.multiply(_q));
    b.updateWorldMatrix(false, true);
  };
  turn(up, low.position.clone(), mid.clone().sub(_a));
  turn(low, end.position.clone(), tip.sub(mid));
}

/** Turns a bone so that the body's rest axes line up with these world axes. */
export function orient(b: THREE.Bone, up: THREE.Vector3, forward: THREE.Vector3): void {
  b.parent!.updateWorldMatrix(true, false);
  b.parent!.getWorldQuaternion(_q2).invert();
  b.quaternion.copy(_q2.multiply(boneFrame(up, forward, _q)));
  b.updateWorldMatrix(false, true);
}

/** Points a hand and closes its fingers; curl 0 flat, 1 a fist. */
export function setHand(bones: Record<string, THREE.Bone>, k: 'L' | 'R', dir: THREE.Vector3, palm: THREE.Vector3, curl: number): void {
  const s = k === 'R' ? 1 : -1, h = bones[`hand${k}`];
  const rest = boneFrame(_a.set(-HAND_DIR[0] * s, -HAND_DIR[1], -HAND_DIR[2]), _b.set(-s, 0, 0), new THREE.Quaternion()).invert();
  boneFrame(_a.copy(dir).negate(), palm, _q).multiply(rest);
  h.parent!.updateWorldMatrix(true, false);
  h.parent!.getWorldQuaternion(_q2).invert();
  h.quaternion.copy(_q2.multiply(_q));
  bones[`fing${k}`].quaternion.setFromAxisAngle(_a.set(0.14 * s, 0.19, 0.97).normalize(), -s * curl * 0.95);
  h.updateWorldMatrix(false, true);
}
