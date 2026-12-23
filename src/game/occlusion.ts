import * as THREE from 'three';
import { SolidField } from './solids';

/**
 * Sky light that reaches every point of the sector, worked out once per scenario from the solid volume.
 * Ground, slabs, people and dog all darken under a roof, in a crack or against a pile, at the cost of one texture read.
 */

const NX = 128, NY = 24;

const shared = {
  uOcc: { value: null as THREE.Data3DTexture | null },
  uOccMin: { value: new THREE.Vector3() },
  uOccInv: { value: new THREE.Vector3(1, 1, 1) },
};

function blank(): THREE.Data3DTexture {
  const t = new THREE.Data3DTexture(new Uint8Array([255]), 1, 1, 1);
  t.format = THREE.RedFormat;
  t.needsUpdate = true;
  return t;
}
shared.uOcc.value = blank();

/** Adds the volume to a standard material; every custom material has to call it from its own onBeforeCompile. */
export function occlude(s: { uniforms: Record<string, THREE.IUniform>; fragmentShader: string }): void {
  Object.assign(s.uniforms, shared);
  s.fragmentShader = s.fragmentShader
    .replace('#include <common>', '#include <common>\nprecision highp sampler3D;\nuniform sampler3D uOcc; uniform vec3 uOccMin, uOccInv;')
    .replace('#include <aomap_fragment>', `#include <aomap_fragment>
{
  vec3 oP = (-vViewPosition - viewMatrix[3].xyz) * mat3(viewMatrix);
  vec3 oN = normal * mat3(viewMatrix);
  vec3 oU = (oP + oN * 0.3 - uOccMin) * uOccInv;
  vec3 oE = min(oU, 1.0 - oU);
  float oI = smoothstep(0.0, 0.04, min(oE.x, oE.z));
  float o_ = mix(1.0, texture(uOcc, clamp(oU, 0.0, 1.0)).r, oI);
  // Light that bounces between pale walls keeps corners from going black
  vec3 oC = clamp(diffuseColor.rgb, 0.0, 0.8);
  vec3 oA = max(vec3(o_), ((oC * 2.04 - 0.33) * o_ + (oC * -4.79 + 0.64)) * o_ * o_ + (oC * 2.75 + 0.69) * o_);
  reflectedLight.indirectDiffuse *= oA;
  reflectedLight.indirectSpecular *= saturate(o_ * o_ * 1.1);
}`);
}

THREE.MeshStandardMaterial.prototype.onBeforeCompile = (s) => occlude(s as never);

const DIRS: Array<[number, number, number, number]> = [];
for (const [el, n, w] of [[80, 1, 0.12], [55, 5, 0.105], [28, 8, 0.055]] as const) {
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2 + el, e = (el * Math.PI) / 180;
    DIRS.push([Math.cos(a) * Math.cos(e), Math.sin(e), Math.sin(a) * Math.cos(e), w]);
  }
}
const W = DIRS.reduce((s, d) => s + d[3], 0);

export function bakeOcclusion(solids: SolidField, ground: (x: number, z: number) => number, radius: number): void {
  const half = radius + 1, dx = (half * 2) / NX;
  const gh = new Float32Array(NX * NX);
  let lo = Infinity;
  for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const h = ground(-half + (i + 0.5) * dx, -half + (k + 0.5) * dx);
    gh[k * NX + i] = h;
    lo = Math.min(lo, h);
  }
  let hi = -Infinity;
  for (const h of gh) hi = Math.max(hi, h);
  const y0 = lo - 0.2, tall = Math.min(13, Math.max(6.5, hi - lo + 5)), dy = tall / NY;
  // 1 = solid (or underground)
  const occ = new Uint8Array(NX * NX * NY), P = NX * NX;
  for (let j = 0; j < NY; j++) for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const y = y0 + (j + 0.5) * dy, g = gh[k * NX + i], q = j * P + k * NX + i;
    if (y < g - dy * 0.35) occ[q] = 1;
    else if (y < g + 7) {
      const x = -half + (i + 0.5) * dx, z = -half + (k + 0.5) * dx, o = dx * 0.27;
      let n = 0;
      if (solids.solid(x - o, z - o, y - 0.06, y + 0.06)) n++;
      if (solids.solid(x + o, z - o, y - 0.06, y + 0.06)) n++;
      if (solids.solid(x - o, z + o, y - 0.06, y + 0.06)) n++;
      if (solids.solid(x + o, z + o, y - 0.06, y + 0.06)) n++;
      if (n >= 2) occ[q] = 1;
    }
  }
  const out = new Uint8Array(P * NY);
  const STEPS = [0.6, 1.1, 1.7, 2.4, 3.3, 4.5];
  for (let j = 0; j < NY; j++) for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const q = j * P + k * NX + i;
    if (occ[q]) continue;
    let s = 0;
    for (const [ux, uy, uz, w] of DIRS) {
      let v = 1;
      for (let t = 0; t < STEPS.length; t++) {
        const d = STEPS[t], a = Math.round(i + (ux * d) / dx), b = Math.round(j + (uy * d) / dy), c = Math.round(k + (uz * d) / dx);
        if (a < 0 || c < 0 || a >= NX || c >= NX || b >= NY) break;
        if (b < 0 || occ[b * P + c * NX + a]) { v = t * 0.09; break; }
      }
      s += v * w;
    }
    out[q] = Math.round(255 * Math.max(0.03, s / W));
  }
  // Solid cells take the light of their open neighbours, so that no wall gets a dark halo
  const src = out.slice();
  for (let j = 0; j < NY; j++) for (let k = 0; k < NX; k++) for (let i = 0; i < NX; i++) {
    const q = j * P + k * NX + i;
    if (!occ[q]) continue;
    let s = 0, n = 0;
    for (const [a, b, c] of [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]]) {
      const x = i + a, y = j + b, z = k + c;
      if (x < 0 || y < 0 || z < 0 || x >= NX || y >= NY || z >= NX) continue;
      const p = y * P + z * NX + x;
      if (!occ[p]) { s += src[p]; n++; }
    }
    out[q] = n ? s / n : 90;
  }
  // Volume layout is x, y, z
  const vol = new Uint8Array(P * NY);
  for (let k = 0; k < NX; k++) for (let j = 0; j < NY; j++) vol.set(out.subarray(j * P + k * NX, j * P + k * NX + NX), k * NX * NY + j * NX);
  const t = new THREE.Data3DTexture(vol, NX, NY, NX);
  t.format = THREE.RedFormat;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  shared.uOcc.value?.dispose();
  shared.uOcc.value = t;
  shared.uOccMin.value.set(-half, y0, -half);
  shared.uOccInv.value.set(1 / (half * 2), 1 / tall, 1 / (half * 2));
}
