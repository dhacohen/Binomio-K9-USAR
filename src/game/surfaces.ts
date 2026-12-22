import * as THREE from 'three';

/**
 * Terrain and rubble surfaces: tileable procedural maps plus a shared world-space material patch
 * (no stretched textures, dust on upward faces, wet ground and puddles when it rains).
 */

export type NaturalSurface = 'asphalt' | 'gravel' | 'dirt' | 'snow_rock' | 'concrete' | 'adobe' | 'granite';

export interface SurfaceMaps {
  map: THREE.Texture;
  bumpMap: THREE.Texture;
  roughnessMap: THREE.Texture;
}

export const worldUniforms = {
  uWet: { value: 0 },
  uTime: { value: 0 },
  uWind: { value: new THREE.Vector2(1, 0) },
};

const SIZE = 512;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const mix = (a: number, b: number, t: number) => a + (b - a) * t;
const sstep = (a: number, b: number, x: number) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function hash(x: number, y: number, s: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Tileable value-noise octaves accumulated over the whole texture at once (fast on phones). */
function fbmField(period: number, octaves: number, seed: number, gain = 0.5): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 1, tot = 0, p = period;
  for (let o = 0; o < octaves && p <= SIZE; o++, p *= 2, amp *= gain) {
    tot += amp;
    const lat = new Float32Array(p * p);
    for (let i = 0; i < p * p; i++) lat[i] = hash(i % p, (i / p) | 0, seed + o * 31);
    const sc = p / SIZE;
    for (let y = 0; y < SIZE; y++) {
      const fy = y * sc, y0 = fy | 0, y1 = (y0 + 1) % p;
      let v = fy - y0; v = v * v * (3 - 2 * v);
      for (let x = 0; x < SIZE; x++) {
        const fx = x * sc, x0 = fx | 0, x1 = (x0 + 1) % p;
        let u = fx - x0; u = u * u * (3 - 2 * u);
        const a = lat[y0 * p + x0], b = lat[y0 * p + x1], c = lat[y1 * p + x0], d = lat[y1 * p + x1];
        out[y * SIZE + x] += (a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v) * amp;
      }
    }
  }
  for (let i = 0; i < out.length; i++) out[i] /= tot;
  return out;
}

/** Tileable cells: distance to the nearest stone, distance to its border, and a per-stone random id. */
function cellField(n: number, seed: number, jitter = 0.9): { f1: Float32Array; edge: Float32Array; id: Float32Array } {
  const f1 = new Float32Array(SIZE * SIZE), edge = new Float32Array(SIZE * SIZE), id = new Float32Array(SIZE * SIZE);
  const px = new Float32Array(n * n), py = new Float32Array(n * n), pid = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) {
    px[i] = 0.5 + (hash(i % n, (i / n) | 0, seed) - 0.5) * jitter;
    py[i] = 0.5 + (hash(i % n, (i / n) | 0, seed + 1) - 0.5) * jitter;
    pid[i] = hash(i % n, (i / n) | 0, seed + 2);
  }
  const sc = n / SIZE;
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const fx = x * sc, fy = y * sc, cx = fx | 0, cy = fy | 0;
    let a = 9, b = 9, best = 0;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const gx = (cx + i + n) % n, gy = (cy + j + n) % n, k = gy * n + gx;
      const dx = cx + i + px[k] - fx, dy = cy + j + py[k] - fy;
      const d = dx * dx + dy * dy;
      if (d < a) { b = a; a = d; best = k; } else if (d < b) b = d;
    }
    const q = y * SIZE + x;
    f1[q] = Math.sqrt(a);
    edge[q] = Math.sqrt(b) - f1[q];
    id[q] = pid[best];
  }
  return { f1, edge, id };
}

type RGB = [number, number, number];

function paint(fn: (i: number, x: number, y: number, out: { c: RGB; h: number; r: number }) => void): { color: ImageData; bump: ImageData; rough: ImageData } {
  const c = document.createElement('canvas');
  c.width = c.height = SIZE;
  const g = c.getContext('2d')!;
  const color = g.createImageData(SIZE, SIZE), bump = g.createImageData(SIZE, SIZE), rough = g.createImageData(SIZE, SIZE);
  const o = { c: [0, 0, 0] as RGB, h: 0.5, r: 0.9 };
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) {
    const i = y * SIZE + x, k = i * 4;
    fn(i, x, y, o);
    color.data[k] = o.c[0] * 255; color.data[k + 1] = o.c[1] * 255; color.data[k + 2] = o.c[2] * 255; color.data[k + 3] = 255;
    const h = clamp01(o.h) * 255, r = clamp01(o.r) * 255;
    bump.data[k] = bump.data[k + 1] = bump.data[k + 2] = h; bump.data[k + 3] = 255;
    rough.data[k] = rough.data[k + 1] = rough.data[k + 2] = r; rough.data[k + 3] = 255;
  }
  return { color, bump, rough };
}

function generate(type: NaturalSurface): { color: ImageData; bump: ImageData; rough: ImageData } {
  const big = fbmField(4, 5, 11), slow = fbmField(3, 2, 61), mid = fbmField(16, 5, 23), fine = fbmField(96, 3, 37);
  const L = (a: RGB, b: RGB, t: number, o: RGB) => { o[0] = mix(a[0], b[0], t); o[1] = mix(a[1], b[1], t); o[2] = mix(a[2], b[2], t); };
  const M = (o: RGB, s: number) => { o[0] *= s; o[1] *= s; o[2] *= s; };
  const T = (o: RGB, b: RGB, t: number) => { o[0] = mix(o[0], b[0], t); o[1] = mix(o[1], b[1], t); o[2] = mix(o[2], b[2], t); };

  if (type === 'asphalt') {
    const agg = cellField(88, 5), grit = cellField(34, 15);
    return paint((i, _x, _y, o) => {
      const s = 1 - sstep(0.18, 0.5, agg.f1[i]);
      L([0.33, 0.325, 0.31], [0.43, 0.42, 0.4], mid[i], o.c);
      T(o.c, [0.53, 0.52, 0.49], s * agg.id[i] * 0.32);
      // Wandering hairline cracks that fade in and out
      const ck = (1 - sstep(0, 0.006, Math.abs(slow[i] - 0.5 + (mid[i] - 0.5) * 0.09))) * sstep(0.42, 0.56, big[i]) * 0.8;
      const dust = sstep(0.42, 0.68, big[i] * 0.65 + mid[i] * 0.35);
      T(o.c, [0.62, 0.575, 0.5], dust * 0.7);
      const st = (grit.id[i] > 0.72 ? 1 - sstep(0.16, 0.3, grit.f1[i]) : 0) * sstep(0.35, 0.55, big[i]);
      T(o.c, [0.64, 0.61, 0.56], st * 0.55);
      M(o.c, (0.82 + fine[i] * 0.36) * (1 - ck * 0.75));
      o.h = 0.42 + s * 0.12 + fine[i] * 0.12 - ck * 0.4 + dust * 0.06 + st * 0.35;
      o.r = 0.86 + dust * 0.12;
    });
  }
  if (type === 'gravel') {
    const a = cellField(26, 3), b = cellField(58, 7), c = cellField(120, 13);
    return paint((i, _x, _y, o) => {
      const ra = 1 - sstep(0.2, 0.46, a.f1[i] + (a.id[i] - 0.5) * 0.12), rb = 1 - sstep(0.24, 0.5, b.f1[i]), rc = 1 - sstep(0.26, 0.52, c.f1[i]);
      const big1 = a.id[i] > 0.55 ? ra : 0;
      L([0.4, 0.365, 0.315], [0.49, 0.45, 0.395], mid[i], o.c);
      const tone = (id: number): RGB => (id < 0.3 ? [0.44, 0.42, 0.39] : id < 0.55 ? [0.58, 0.555, 0.51] : id < 0.8 ? [0.5, 0.47, 0.42] : [0.36, 0.345, 0.33]);
      T(o.c, tone(c.id[i]), rc * 0.55);
      T(o.c, tone(b.id[i]), rb * 0.8);
      T(o.c, tone(a.id[i] * 1.8 - 0.8), big1 * 0.9);
      const gap = 1 - Math.max(big1, rb * 0.9, rc * 0.6);
      M(o.c, (1 - gap * 0.32) * (0.86 + fine[i] * 0.28));
      T(o.c, [0.47, 0.43, 0.36], sstep(0.45, 0.7, big[i]) * 0.38);
      o.h = 0.2 + rc * 0.14 + rb * 0.24 + big1 * 0.4 + fine[i] * 0.08;
      o.r = 0.93;
    });
  }
  if (type === 'dirt') {
    const st = cellField(30, 17), sm = cellField(80, 19);
    return paint((i, _x, _y, o) => {
      L([0.33, 0.255, 0.18], [0.52, 0.415, 0.3], mid[i] * 0.6 + big[i] * 0.4, o.c);
      const a = st.id[i] > 0.78 ? 1 - sstep(0.14, 0.32, st.f1[i]) : 0, b = sm.id[i] > 0.6 ? 1 - sstep(0.2, 0.42, sm.f1[i]) : 0;
      T(o.c, [0.55, 0.49, 0.41], b * 0.5); T(o.c, [0.5, 0.455, 0.4], a * 0.9);
      T(o.c, [0.36, 0.35, 0.2], sstep(0.56, 0.72, big[i]) * 0.3);
      M(o.c, 0.8 + fine[i] * 0.42);
      o.h = 0.3 + mid[i] * 0.3 + fine[i] * 0.18 + a * 0.36 + b * 0.16;
      o.r = 0.95;
    });
  }
  if (type === 'snow_rock') {
    const st = cellField(14, 21), sm = cellField(60, 27);
    return paint((i, _x, _y, o) => {
      const rock = sstep(0.6, 0.7, big[i] * 0.55 + mid[i] * 0.45);
      L([0.78, 0.82, 0.87], [0.9, 0.92, 0.94], mid[i], o.c);
      M(o.c, 0.94 + fine[i] * 0.12);
      const rk: RGB = [0.33, 0.335, 0.34];
      const g = 0.7 + st.id[i] * 0.5;
      T(o.c, [rk[0] * g, rk[1] * g, rk[2] * g], rock * (0.7 + 0.3 * fine[i]));
      const p = sm.id[i] > 0.93 ? (1 - sstep(0.1, 0.3, sm.f1[i])) * sstep(0.5, 0.62, big[i]) : 0;
      T(o.c, [0.42, 0.42, 0.43], p * 0.7);
      o.h = 0.5 + mid[i] * 0.3 + big[i] * 0.15 - rock * 0.2 + rock * (1 - st.f1[i]) * 0.25 + p * 0.2;
      o.r = rock > 0.4 ? 0.88 : 0.72;
    });
  }
  if (type === 'adobe') {
    const straw = cellField(70, 33);
    return paint((i, x, y, o) => {
      const rows = 12, cols = 5;
      const wob = (mid[i] - 0.5) * 0.12;
      const ry = (y / SIZE) * rows + wob, row = Math.floor(ry);
      const rx = (x / SIZE) * cols + (((row % 2) + 2) % 2) * 0.5 + wob * 0.5, col = Math.floor(rx);
      const fy = ry - row, fx = rx - col;
      const m = Math.min(sstep(0.02, 0.09, fy) * sstep(0.02, 0.09, 1 - fy), sstep(0.012, 0.04, fx) * sstep(0.012, 0.04, 1 - fx));
      const id = hash(((col % cols) + cols) % cols, ((row % rows) + rows) % rows, 5);
      L([0.44, 0.3, 0.19], [0.62, 0.45, 0.3], id * 0.6 + mid[i] * 0.4, o.c);
      T(o.c, [0.5, 0.4, 0.29], (1 - m) * 0.8);
      const plaster = sstep(0.56, 0.6, big[i] * 0.7 + mid[i] * 0.3);
      T(o.c, [0.72, 0.66, 0.56], plaster * 0.75);
      T(o.c, [0.7, 0.58, 0.36], (straw.id[i] > 0.85 ? 1 - sstep(0.08, 0.2, straw.f1[i]) : 0) * 0.4);
      M(o.c, 0.82 + fine[i] * 0.36);
      o.h = 0.25 + m * 0.35 * (1 - plaster) + plaster * 0.5 + fine[i] * 0.12;
      o.r = 0.96;
    });
  }
  if (type === 'granite') {
    const s = cellField(110, 41), fr = cellField(6, 43, 1);
    return paint((i, _x, _y, o) => {
      L([0.36, 0.365, 0.37], [0.56, 0.56, 0.55], mid[i], o.c);
      T(o.c, s.id[i] > 0.7 ? [0.74, 0.73, 0.71] : s.id[i] < 0.22 ? [0.15, 0.15, 0.16] : [0.48, 0.47, 0.46], (1 - sstep(0.2, 0.5, s.f1[i])) * 0.55);
      T(o.c, [0.33, 0.35, 0.24], sstep(0.58, 0.72, big[i]) * 0.45);
      const ck = (1 - sstep(0.01, 0.045, fr.edge[i] + (mid[i] - 0.5) * 0.5)) * 0.55 * sstep(0.35, 0.6, mid[i]);
      M(o.c, (0.86 + fine[i] * 0.28) * (1 - ck * 0.55));
      o.h = 0.4 + mid[i] * 0.35 + fine[i] * 0.12 - ck * 0.35;
      o.r = 0.88;
    });
  }
  // concrete
  const pit = cellField(64, 51);
  return paint((i, x, _y, o) => {
    L([0.46, 0.45, 0.43], [0.64, 0.63, 0.6], mid[i] * 0.5 + big[i] * 0.5, o.c);
    const p = pit.id[i] > 0.9 ? 1 - sstep(0.08, 0.2, pit.f1[i]) : 0;
    const c = (1 - sstep(0, 0.0045, Math.abs(slow[i] - 0.5 + (mid[i] - 0.5) * 0.08))) * sstep(0.4, 0.56, big[i]) * 0.85;
    const seam = 1 - sstep(0, 0.008, Math.abs((x / SIZE) % 0.5 - 0.25));
    T(o.c, [0.44, 0.3, 0.2], sstep(0.62, 0.78, big[i]) * 0.3);
    M(o.c, (0.86 + fine[i] * 0.28) * (1 - p * 0.45) * (1 - c * 0.6) * (1 - seam * 0.12));
    o.h = 0.55 + fine[i] * 0.16 + mid[i] * 0.1 - p * 0.35 - c * 0.45 + seam * 0.12;
    o.r = 0.9;
  });
}

const cache = new Map<NaturalSurface, ReturnType<typeof generate>>();

export function createNaturalSurface(type: NaturalSurface, anisotropy: number): SurfaceMaps {
  let d = cache.get(type);
  if (!d) { d = generate(type); cache.set(type, d); }
  const tex = (img: ImageData, srgb: boolean): THREE.Texture => {
    const t = new THREE.DataTexture(new Uint8Array(img.data.buffer), SIZE, SIZE, THREE.RGBAFormat);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.anisotropy = Math.max(1, Math.min(8, anisotropy));
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(d.color, true), bumpMap: tex(d.bump, false), roughnessMap: tex(d.rough, false) };
}

export interface WorldSurfaceOptions {
  mode: 'ground' | 'block';
  /** Texture repeats per metre. */
  scale: number;
  bump: number;
  /** Settled dust on upward faces, 0..1, and its colour. */
  dust?: number;
  dustColor?: number;
  /** Snow lying on upward faces, 0..1. */
  snow?: number;
}

/** Projects a surface in world space so slabs, rocks and terrain share one believable texel size. */
export function applyWorldSurface(mat: THREE.MeshStandardMaterial, opt: WorldSurfaceOptions): THREE.MeshStandardMaterial {
  const ground = opt.mode === 'ground';
  const own = {
    uScale: { value: opt.scale },
    uBumpM: { value: opt.bump },
    uDust: { value: opt.dust ?? 0 },
    uDustCol: { value: new THREE.Color(opt.dustColor ?? 0xa89a86) },
    uSnow: { value: opt.snow ?? 0 },
  };
  mat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, own, { uWet: worldUniforms.uWet, uTime: worldUniforms.uTime });
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWN;')
      .replace(
        '#include <project_vertex>',
        `#include <project_vertex>
{
  vec4 wp_ = vec4(transformed, 1.0); vec3 wn_ = objectNormal;
  #ifdef USE_INSTANCING
    wp_ = instanceMatrix * wp_; wn_ = mat3(instanceMatrix) * wn_;
  #endif
  vWPos = (modelMatrix * wp_).xyz; vWN = mat3(modelMatrix) * wn_;
}`
      );
    s.fragmentShader = s.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
varying vec3 vWPos; varying vec3 vWN;
uniform float uScale, uBumpM, uDust, uSnow, uWet, uTime; uniform vec3 uDustCol;
vec2 wUv_; vec3 wN_; float wPud_ = 0.0; float wSnow_ = 0.0; float wBlend_ = 0.0;
vec2 wProj(vec3 p, vec3 n) { vec3 a = abs(n); return (a.y > a.x && a.y > a.z) ? p.xz : (a.x > a.z ? p.zy : p.xy); }`
      )
      .replace(
        '#include <map_fragment>',
        `wN_ = normalize(vWN);
wUv_ = ${ground ? 'vWPos.xz' : 'wProj(vWPos, wN_)'} * uScale;
{
  vec3 macro = texture2D(map, wUv_ * 0.071 + 0.31).rgb;
  float m = dot(macro, vec3(0.333));
  vec3 a = texture2D(map, wUv_).rgb;
  vec3 b = texture2D(map, mat2(0.8, 0.6, -0.6, 0.8) * wUv_ * 0.57 + 0.43).rgb;
  float mean = dot(texture2D(map, wUv_, 8.0).rgb, vec3(0.333));
  wBlend_ = smoothstep(-0.05, 0.05, m - mean + 0.0);
  vec3 col = mix(a, b, wBlend_ * ${ground ? '0.85' : '0.4'});
  col *= clamp(0.62 + 0.38 * m / max(mean, 0.02), 0.6, 1.4);
  float up = smoothstep(0.55, 0.95, wN_.y);
  col = mix(col, uDustCol * (0.75 + 0.5 * col.g), up * uDust * (1.0 - uWet * 0.7));
  wSnow_ = uSnow * smoothstep(0.35, 0.75, wN_.y + (m - mean) * 1.6);
  col = mix(col, vec3(0.8, 0.84, 0.9), wSnow_);
  // Rain darkens porous ground and collects in the low spots
  wPud_ = ${ground ? 'uWet * smoothstep(0.03, -0.045, m - mean) * smoothstep(0.93, 0.985, wN_.y)' : '0.0'};
  col *= mix(1.0, 0.56, uWet * (1.0 - wSnow_));
  col *= mix(1.0, 0.5, wPud_);
  diffuseColor.rgb *= col;
}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `float roughnessFactor = roughness * texture2D(roughnessMap, wUv_).g;
roughnessFactor = mix(roughnessFactor, 0.42, uWet * 0.75 * (1.0 - wSnow_));
roughnessFactor = mix(roughnessFactor, 0.05, wPud_);`
      )
      .replace(
        '#include <normal_fragment_maps>',
        `{
  vec2 dx = dFdx(wUv_), dy = dFdy(wUv_);
  mat2 r_ = mat2(0.8, 0.6, -0.6, 0.8);
  float k = wBlend_ * ${ground ? '0.85' : '0.4'};
  #define WH(u) mix(texture2D(bumpMap, u).x, texture2D(bumpMap, r_ * (u) * 0.57 + 0.43).x, k)
  float h0 = WH(wUv_);
  vec2 dH = vec2(WH(wUv_ + dx) - h0, WH(wUv_ + dy) - h0) * uBumpM * (1.0 - wPud_ * 0.96) * (1.0 - wSnow_ * 0.7);
  float fade = 1.0 - smoothstep(14.0, 46.0, length(vViewPosition));
  normal = perturbNormalArb(-vViewPosition, normal, dH * fade, faceDirection);
}`
      );
  };
  mat.customProgramCacheKey = () => `world-${opt.mode}`;
  return mat;
}
