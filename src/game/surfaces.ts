import * as THREE from 'three';
import { occlude } from './occlusion';

/**
 * Terrain and rubble surfaces: tileable material maps (tools/arte) plus a shared material patch
 * (no stretched textures, dust on upward faces, wet ground and puddles when it rains).
 */

export type NaturalSurface = 'calle' | 'tierra' | 'grava' | 'nieve' | 'concreto' | 'fractura' | 'adobe' | 'roca' | 'escombro' | 'madera' | 'fachada';

export interface SurfaceMaps {
  map: THREE.Texture;
  reliefMap: THREE.Texture;
  /** Tiles per metre. */
  perMetre: number;
}

export const worldUniforms = {
  uWet: { value: 0 },
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2(1, 0) },
};

const PATH = '/src/assets/mat/';
/** Mean colour of each surface, shown for the instant before its picture arrives, and metres per tile. */
const INFO: Record<NaturalSurface, { mean: number; metres: number }> = {
  calle: { mean: 0x918b83, metres: 3 }, tierra: { mean: 0x836a50, metres: 3 }, grava: { mean: 0x877e71, metres: 2.4 },
  nieve: { mean: 0xd7dce3, metres: 5 }, concreto: { mean: 0xa39e96, metres: 2.4 }, fractura: { mean: 0xada89f, metres: 0.9 },
  madera: { mean: 0x81705d, metres: 1.6 }, fachada: { mean: 0x918a80, metres: 13.2 },
  escombro: { mean: 0x9f978b, metres: 2 }, adobe: { mean: 0xa18770, metres: 2.4 }, roca: { mean: 0x8a8882, metres: 2.4 },
};

/** A single-file build can carry the pictures inside itself. */
export const packed = (url: string): string => (globalThis as unknown as { K9_FILES?: Record<string, string> }).K9_FILES?.[url] ?? url;

const pictures = new Map<string, Promise<HTMLImageElement>>();

function picture(url: string): Promise<HTMLImageElement> {
  let im = pictures.get(url);
  if (!im) { im = new THREE.ImageLoader().loadAsync(packed(url)); im.catch(() => pictures.delete(url)); pictures.set(url, im); }
  return im;
}

/** A picture file as a texture: a plain colour until it arrives. */
export function fileTexture(url: string, color: boolean, first: [number, number, number, number], anisotropy: number): THREE.Texture {
  const t = new THREE.Texture();
  t.colorSpace = color ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = Math.max(1, Math.min(8, anisotropy));
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const g = c.getContext('2d')!, d = g.createImageData(1, 1);
  d.data.set(first);
  g.putImageData(d, 0, 0);
  t.image = c;
  t.needsUpdate = true;
  void picture(url).then((im) => { t.dispose(); t.image = im; t.needsUpdate = true; }, () => undefined);
  return t;
}

/**
 * Colour (with part of its own shadow) and relief (normal x, normal y, roughness) of a surface.
 * Any photographed or scanned material packed the same way can take the place of these files.
 */
export function createNaturalSurface(type: NaturalSurface, anisotropy: number): SurfaceMaps {
  const tex = (kind: 'c' | 'n'): THREE.Texture => {
    const m = INFO[type].mean, t = fileTexture(`${PATH}${type}_${kind}.webp`, kind === 'c', kind === 'c' ? [m >> 16, (m >> 8) & 255, m & 255, 255] : [128, 128, 230, 255], anisotropy);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    return t;
  };
  return { map: tex('c'), reliefMap: tex('n'), perMetre: 1 / INFO[type].metres };
}

export interface WorldSurfaceOptions {
  mode: 'ground' | 'block';
  /** Depth of the relief, 1 = as sculpted. */
  relief: number;
  /** Surface of broken faces; blocks only. */
  broken?: SurfaceMaps;
  /** Settled dust on upward faces, 0..1, and its colour. */
  dust?: number;
  dustColor?: number;
  /** Snow lying on upward faces, 0..1. */
  snow?: number;
}

/**
 * Lays a surface on terrain (seen from above) or on blocks. Blocks dressed with `aSurf` keep the texture on their own
 * faces and show torn aggregate where they broke; anything else is projected from the world.
 */
export function applyWorldSurface(mat: THREE.MeshStandardMaterial, set: SurfaceMaps, opt: WorldSurfaceOptions): THREE.MeshStandardMaterial {
  const ground = opt.mode === 'ground', br = opt.broken ?? set;
  const own = {
    uRel: { value: set.reliefMap },
    uMapB: { value: br.map },
    uRelB: { value: br.reliefMap },
    uScale: { value: new THREE.Vector2(set.perMetre, br.perMetre) },
    uDepth: { value: opt.relief },
    uDust: { value: opt.dust ?? 0 },
    uDustCol: { value: new THREE.Color(opt.dustColor ?? 0xa89a86) },
    uSnow: { value: opt.snow ?? 0 },
  };
  mat.map = set.map;
  mat.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, own, { uWet: worldUniforms.uWet, uTime: worldUniforms.uTime });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aSurf; varying vec3 vSurf; varying vec3 vWPos; varying vec3 vWN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp_ = vec4(transformed, 1.0); vec3 wn_ = objectNormal;
  #ifdef USE_INSTANCING
    wp_ = instanceMatrix * wp_; wn_ = mat3(instanceMatrix) * wn_;
  #endif
  vWPos = (modelMatrix * wp_).xyz; vWN = mat3(modelMatrix) * wn_; vSurf = aSurf;
}`
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos; varying vec3 vWN; varying vec3 vSurf;
uniform sampler2D uRel, uMapB, uRelB; uniform vec2 uScale;
uniform float uDepth, uDust, uSnow, uWet, uTime; uniform vec3 uDustCol;
vec2 wUv_; vec2 wUvB_; vec3 wN_; vec3 wRel_; vec3 wRelB_; float wPud_ = 0.0; float wSnow_ = 0.0; float wBrk_ = 0.0;
vec2 wProj(vec3 p, vec3 n) { vec3 a = abs(n); return (a.y > a.x && a.y > a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy); }
// Tilts the normal by a relief laid on any mapping of the surface
vec3 wTilt(vec3 n, vec2 uv, vec2 r, float f_) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0);
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B)); float k = d == 0.0 ? 0.0 : inversesqrt(d);
  return normalize(n + (T * r.x + B * r.y) * k * f_);
}`
      )
      .replace(
        '#include <map_fragment>',
        `wN_ = normalize(vWN);
{
  vec2 p_ = ${ground ? 'vWPos.xz' : 'vSurf.z > 0.5 ? vSurf.xy : wProj(vWPos, wN_)'};
  wUv_ = p_ * uScale.x;
  vec3 macro = texture2D(map, wUv_ * 0.083 + 0.31).rgb;
  float mean = dot(texture2D(map, wUv_, 9.0).rgb, vec3(0.333));
  float m = dot(macro, vec3(0.333));
  vec3 col = texture2D(map, wUv_).rgb; wRel_ = texture2D(uRel, wUv_).rgb;
  ${ground ? `// A second, turned copy breaks the repetition
  vec2 u2 = mat2(0.8, 0.6, -0.6, 0.8) * wUv_ * 0.71 + 0.43;
  vec3 b_ = texture2D(map, u2).rgb; vec3 rb_ = texture2D(uRel, u2).rgb;
  float k_ = smoothstep(-0.035, 0.035, m - mean + (dot(col - b_, vec3(0.333))) * 0.25);
  col = mix(col, b_, k_); wRel_ = mix(wRel_, rb_, k_);` : `
  wBrk_ = smoothstep(1.35, 1.65, vSurf.z);
  wUvB_ = p_ * uScale.y;
  if (wBrk_ > 0.0) { col = mix(col, texture2D(uMapB, wUvB_).rgb, wBrk_); wRelB_ = texture2D(uRelB, wUvB_).rgb; }`}
  col *= clamp(0.55 + 0.45 * m / max(mean, 0.02), 0.62, 1.35);
  float up = smoothstep(0.55, 0.95, wN_.y);
  col = mix(col, uDustCol * (0.72 + 0.55 * col.g), up * uDust * (1.0 - uWet * 0.75));
  wSnow_ = uSnow * smoothstep(0.35, 0.75, wN_.y + (m - mean) * 1.6 + (wRel_.y - 0.5) * 0.3);
  col = mix(col, vec3(0.8, 0.84, 0.9), wSnow_);
  // Rain darkens porous ground and collects in the low spots
  wPud_ = ${ground ? 'uWet * smoothstep(0.02, -0.035, m - mean) * smoothstep(0.93, 0.985, wN_.y)' : '0.0'};
  col *= mix(1.0, 0.56, uWet * (1.0 - wSnow_));
  col *= mix(1.0, 0.5, wPud_);
  diffuseColor.rgb *= col;
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * mix(wRel_.z, wRelB_.z, wBrk_);
roughnessFactor = mix(roughnessFactor, 0.42, uWet * 0.75 * (1.0 - wSnow_));
roughnessFactor = mix(roughnessFactor, 0.05, wPud_);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  float fade = uDepth * (1.0 - wPud_ * 0.96) * (1.0 - wSnow_ * 0.7);
  vec3 a_ = wTilt(normal, wUv_, (wRel_.xy * 2.0 - 1.0) * fade, faceDirection);
  ${ground ? 'normal = a_;' : 'normal = wBrk_ > 0.0 ? normalize(mix(a_, wTilt(normal, wUvB_, (wRelB_.xy * 2.0 - 1.0) * fade * 1.25, faceDirection), wBrk_)) : a_;'}
}`
      );
  };
  mat.customProgramCacheKey = () => `world-${opt.mode}`;
  return mat;
}

/** Gives a block the texture coordinates of its own faces, in metres; `broken` says where a face shows torn concrete. */
export function dressBlock(geo: THREE.BufferGeometry, scale: THREE.Vector3 | null = null, broken: (n: THREE.Vector3, p: THREE.Vector3) => boolean = () => false, shift = 0): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (geo.index) geo.dispose();
  const P = g.attributes.position, S = new Float32Array(P.count * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3(), mid = new THREE.Vector3();
  const get = (v: THREE.Vector3, i: number): THREE.Vector3 => { v.fromBufferAttribute(P as THREE.BufferAttribute, i); return scale ? v.multiply(scale) : v; };
  for (let i = 0; i < P.count; i += 3) {
    get(a, i); get(b, i + 1); get(c, i + 2);
    mid.copy(a).add(b).add(c).divideScalar(3);
    n.copy(c).sub(b).cross(_t.copy(a).sub(b)).normalize();
    const br = broken(n, mid) ? 2 : 1, x = Math.abs(n.x), y = Math.abs(n.y), z = Math.abs(n.z);
    [a, b, c].forEach((v, k) => {
      const o = (i + k) * 3;
      if (y >= x && y >= z) { S[o] = v.x; S[o + 1] = v.z; } else if (x > z) { S[o] = v.z; S[o + 1] = v.y; } else { S[o] = v.x; S[o + 1] = v.y; }
      S[o] += shift; S[o + 1] += shift * 0.37; S[o + 2] = br;
    });
  }
  g.setAttribute('aSurf', new THREE.BufferAttribute(S, 3));
  return g;
}
const _t = new THREE.Vector3();

/** A packed surface on a model's own texture coordinates. */
export function applyPacked(mat: THREE.MeshStandardMaterial, set: SurfaceMaps, relief = 1): THREE.MeshStandardMaterial {
  const own = { uRel: { value: set.reliefMap } };
  mat.map = set.map;
  mat.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, own);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D uRel; vec3 pR_;
vec3 pTilt(vec3 n, vec2 uv, vec2 r) {
  vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(uv), s1 = dFdy(uv);
  vec3 a = cross(q1, n), b = cross(n, q0);
  vec3 T = a * s0.x + b * s1.x, B = a * s0.y + b * s1.y;
  float d = max(dot(T, T), dot(B, B)); float k = d == 0.0 ? 0.0 : inversesqrt(d);
  return normalize(n + (T * r.x + B * r.y) * k);
}`)
      .replace('#include <roughnessmap_fragment>', 'pR_ = texture2D(uRel, vMapUv).rgb;\nfloat roughnessFactor = roughness * pR_.z;')
      .replace('#include <normal_fragment_maps>', `normal = pTilt(normal, vMapUv, (pR_.xy * 2.0 - 1.0) * ${relief.toFixed(2)} * faceDirection);`);
  };
  mat.customProgramCacheKey = () => `packed-${relief}`;
  return mat;
}
