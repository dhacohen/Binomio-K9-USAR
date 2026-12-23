import * as THREE from 'three';
import { occlude } from './occlusion';
import { blend, box, capsule, ellipsoid, Field, limb, meshField, P3, smax, smin, tint } from './sdfMesh';

/** Shared cloth, glove and hand modelling for the handler's own arms and the USAR team. */

function weaveTexture(): THREE.DataTexture {
  const n = 64, d = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const k = (y * n + x) * 4;
    const twill = Math.sin(((x + y * 0.5) / 8) * Math.PI * 2) * 0.5 + 0.5;
    const rip = x % 32 < 2 || y % 32 < 2 ? 0.35 : 0;
    const v = Math.min(255, (0.35 + twill * 0.35 + rip) * 255);
    d[k] = d[k + 1] = d[k + 2] = v;
    d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

let weave: THREE.DataTexture | null = null;

export interface ClothOptions {
  roughness?: number;
  /** Weave repeats per metre. */
  scale?: number;
  bump?: number;
  dust?: number;
  /** Art projected front and back in the XY plane: [minX, minY, width, height]; back half of the image is the back. */
  decal?: { map: THREE.Texture; rect: [number, number, number, number] };
}

/** Vertex-coloured cloth with a real weave up close, dust settling low and worn edges. */
export function clothMaterial(o: ClothOptions = {}): THREE.MeshStandardMaterial {
  weave ??= weaveTexture();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: o.roughness ?? 0.9, metalness: 0 });
  const own = {
    uWeave: { value: weave },
    uCS: { value: o.scale ?? 9 },
    uCB: { value: o.bump ?? 0.6 },
    uCD: { value: o.dust ?? 0.35 },
    uDecal: { value: o.decal?.map ?? null },
    uRect: { value: new THREE.Vector4(...(o.decal?.rect ?? [0, 0, 1, 1])) },
  };
  m.onBeforeCompile = (s) => {
    occlude(s as never);
    Object.assign(s.uniforms, own);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vOP; varying vec3 vON; uniform sampler2D uWeave; uniform float uCS, uCB, uCD;
${o.decal ? 'uniform sampler2D uDecal; uniform vec4 uRect; float dcM = 0.0;' : ''}
vec2 clUv() { vec3 a = abs(normalize(vON)); return ((a.z > a.x && a.z > a.y) ? vOP.xy : (a.x > a.y ? vOP.zy : vOP.xz)) * uCS; }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
{
  float w = texture2D(uWeave, clUv()).r;
  diffuseColor.rgb *= 0.86 + 0.28 * w;
  ${o.decal ? `vec2 du = (vOP.xy - uRect.xy) / uRect.zw; float fr = step(0.0, vON.z);
  du.x = fr > 0.5 ? du.x * 0.5 : 1.0 - du.x * 0.5;
  vec4 dc = texture2D(uDecal, du);
  float side = smoothstep(0.12, 0.3, abs(vON.z)) * step(0.0, du.y) * step(du.y, 1.0);
  dcM = dc.a * side; diffuseColor.rgb = mix(diffuseColor.rgb, dc.rgb * (0.9 + 0.16 * w), dcM);` : ''}
  float n = fract(sin(dot(floor(vOP * 140.0), vec3(12.9, 78.2, 37.7))) * 43758.5);
  float up = smoothstep(0.2, 0.9, normalize(vON).y);
  float d = uCD * (0.25 + 0.55 * up + 0.45 * smoothstep(0.75, 0.0, vOP.y)) * (0.75 + 0.35 * n);
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.44, 0.39, 0.32), clamp(d, 0.0, 0.7));
}`)
      .replace('#include <normal_fragment_maps>', `{
  vec2 u = clUv(); vec2 dx = dFdx(u), dy = dFdy(u);
  float h0 = texture2D(uWeave, u).r;
  vec2 dH = vec2(texture2D(uWeave, u + dx).r - h0, texture2D(uWeave, u + dy).r - h0) * uCB * 0.0016;
  normal = perturbNormalArb(-vViewPosition, normal, dH * (1.0 - smoothstep(1.5, 5.0, length(vViewPosition))), faceDirection);
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
${o.decal ? 'if (dcM > 0.5 && min(diffuseColor.r, diffuseColor.b) > 0.45) roughnessFactor = 0.38;' : ''}`)
      // perturbNormalArb only exists with a bump map
      .replace('#include <bumpmap_pars_fragment>', `vec3 perturbNormalArb(vec3 surf_pos, vec3 surf_norm, vec2 dHdxy, float fd) {
  vec3 vSigmaX = normalize(dFdx(surf_pos.xyz)); vec3 vSigmaY = normalize(dFdy(surf_pos.xyz));
  vec3 R1 = cross(vSigmaY, surf_norm), R2 = cross(surf_norm, vSigmaX);
  float fDet = dot(vSigmaX, R1) * fd;
  vec3 g = sign(fDet) * (dHdxy.x * R1 + dHdxy.y * R2) * 320.0;
  return normalize(abs(fDet) * surf_norm - g);
}`);
  };
  m.customProgramCacheKey = () => `cloth-${o.decal ? 1 : 0}`;
  return m;
}

/** Cloth folds: tight rings at a bent joint, long soft drapes elsewhere. */
export function folds(f: Field, amp: number, joints: Array<[P3, number]>): Field {
  return (x, y, z) => {
    const d = f(x, y, z);
    if (d > 0.05 || d < -0.05) return d;
    let w = 0.35;
    for (const [c, r] of joints) w += Math.exp(-((x - c[0]) ** 2 + (y - c[1]) ** 2 + (z - c[2]) ** 2) / (r * r));
    const n = Math.sin(y * 58 + 3.2 * Math.sin(x * 21 + z * 17) + 2 * Math.sin(z * 33)) * 0.6 + Math.sin(y * 97 + x * 45 - z * 38 + 2 * Math.sin(y * 20)) * 0.4;
    return d + n * amp * Math.min(1.3, w);
  };
}

const polar = (R: number, deg: number, y: number, side: number): P3 => [side * R * Math.cos((deg * Math.PI) / 180), y, -R * Math.sin((deg * Math.PI) / 180)];

/**
 * Gloved hand closed around an upright cylinder of radius R at the origin.
 * side 1 = right hand (palm on +x), -1 = left. The index finger can rest on top at height `press`.
 */
export function buildGripHand(side: 1 | -1, R: number, press: number | null, step: number): { glove: THREE.BufferGeometry; pads: THREE.BufferGeometry } {
  const t = 0.0098;
  const fingers: Field[] = [];
  const rows = press === null ? [0.036, 0.0155, -0.005, -0.0245] : [0.0155, -0.005, -0.0245];
  const knuckles: P3[] = [];
  rows.forEach((y, i) => {
    const th = t * (i === rows.length - 1 ? 0.88 : 1);
    const c = R + th * 0.86;
    const p = [polar(c + 0.008, -4, y + 0.002, side), polar(c + 0.003, 52, y, side), polar(c, 104, y - 0.001, side), polar(c - 0.001, 146, y - 0.002, side)];
    knuckles.push(p[0]);
    // Slight swelling at every joint
    fingers.push(blend(0.004, limb(0.002, p, [th * 1.12, th * 1.02, th * 0.95, th * 0.84]), ellipsoid(p[1], [th * 1.1, th * 1.06, th * 1.1])));
  });
  if (press !== null) {
    const p: P3[] = [[side * (R + 0.017), 0.036, -0.004], [side * (R + 0.012), press - 0.022, -0.01], [side * (R * 0.72), press + 0.006, -0.008], [side * 0.004, press + 0.008, -0.002]];
    knuckles.unshift(p[0]);
    fingers.unshift(blend(0.004, limb(0.002, p, [t * 1.12, t, t * 0.95, t * 0.84]), ellipsoid(p[1], [t * 1.08, t * 1.1, t * 1.08])));
  }
  const c = R + 0.011;
  const thumb = limb(0.004, [[side * (R + 0.026), -0.012, 0.03], polar(c + 0.008, -52, 0.008, side), polar(c, -98, 0.022, side), polar(c - 0.001, -134, 0.028, side)], [0.0165, 0.0138, 0.0115, 0.0098]);
  const palm = blend(
    0.012,
    ellipsoid([side * (R + 0.018), 0.006, 0.012], [0.0165, 0.043, 0.036]),
    capsule([side * (R + 0.02), 0.034, 0.0], [side * (R + 0.018), -0.026, 0.002], 0.0125, 0.0115),
    capsule([side * (R + 0.024), -0.012, 0.034], [side * (R + 0.034), -0.03, 0.064], 0.0245, 0.0255)
  );
  const cuffA: P3 = [side * (R + 0.034), -0.03, 0.064], cuffB: P3 = [side * (R + 0.046), -0.054, 0.108];
  const cuff = capsule(cuffA, cuffB, 0.0275, 0.0345);
  const strap = capsule([side * (R + 0.032), -0.026, 0.057], [side * (R + 0.0345), -0.031, 0.067], 0.0295, 0.0295);
  const digits = blend(0.006, blend(0.007, blend(0.012, palm, thumb), ...fingers), cuff);
  let hand: Field = (x, y, z) => {
    const d = digits(x, y, z);
    return smin(d, strap(x, y, z), 0.0015);
  };
  // Fingers stay separate from each other: a groove runs between them
  const base = hand;
  const inner = Math.max(0.001, R - 0.0005);
  hand = (x, y, z) => {
    const d = base(x, y, z);
    if (d > 0.03) return d;
    const crease = Math.sin(y * 620 + x * 190) * 0.00028 + Math.sin(z * 410 + y * 230) * 0.00028;
    // The held object only fills the grip below the fingertip that rests on its top
    if (press !== null && y > press - 0.028) return d + crease;
    return smax(d + crease, inner - Math.hypot(x, z), 0.002);
  };
  const s = side;
  const lo: P3 = [Math.min(-0.05, s * 0.05) - (s < 0 ? 0.07 : 0), -0.1, -0.075], hi: P3 = [Math.max(0.05, s * 0.05) + (s > 0 ? 0.07 : 0), (press ?? 0.05) + 0.03, 0.16];
  const glove = tint(meshField(hand, lo, hi, step), (x, y, z, o) => {
    const palmSide = Math.hypot(x, z) < R + 0.012;
    if (strap(x, y, z) < 0.0014) o.setHex(0x1c1d1f);
    else if (palmSide) o.setHex(0x7a5f3e);
    else o.setHex(0x353a3b);
    o.multiplyScalar(0.92 + 0.12 * Math.sin(x * 300 + z * 200));
  });
  const padField = blend(0.003, ...knuckles.map((k) => ellipsoid([k[0] + s * 0.008, k[1], k[2] - 0.002], [0.0062, 0.0082, 0.0115])));
  const pads = tint(meshField(padField, lo, hi, step), 0x17181a);
  return { glove, pads };
}

/** Sleeve from the wrist back past the elbow, with real folds and a cuff hem. */
export function buildSleeve(wrist: P3, elbow: P3, color: number, step: number): THREE.BufferGeometry {
  const dir = new THREE.Vector3(elbow[0] - wrist[0], elbow[1] - wrist[1], elbow[2] - wrist[2]);
  const L = dir.length();
  dir.normalize();
  const core = capsule(wrist, elbow, 0.036, 0.056);
  const hem = capsule([wrist[0] + dir.x * 0.012, wrist[1] + dir.y * 0.012, wrist[2] + dir.z * 0.012], [wrist[0] + dir.x * 0.022, wrist[1] + dir.y * 0.022, wrist[2] + dir.z * 0.022], 0.0395, 0.0395);
  const f: Field = (x, y, z) => {
    const t = (x - wrist[0]) * dir.x + (y - wrist[1]) * dir.y + (z - wrist[2]) * dir.z;
    let d = smin(core(x, y, z), hem(x, y, z), 0.004);
    if (d < 0.03) {
      const a = Math.sin(t * 78 + 2.6 * Math.sin(x * 34 + y * 27) + 1.4 * Math.sin(y * 60)) * 0.6 + Math.sin(t * 143 + x * 70 - y * 50) * 0.3;
      d += a * 0.0034 * Math.min(1, Math.max(0, (t - 0.03) * 12)) * (0.6 + 0.4 * Math.sin(t * 17));
    }
    return Math.max(d, -t);
  };
  const m = 0.07;
  const lo: P3 = [Math.min(wrist[0], elbow[0]) - m, Math.min(wrist[1], elbow[1]) - m, Math.min(wrist[2], elbow[2]) - m];
  const hi: P3 = [Math.max(wrist[0], elbow[0]) + m, Math.max(wrist[1], elbow[1]) + m, Math.max(wrist[2], elbow[2]) + m];
  void L;
  return tint(meshField(f, lo, hi, step), color);
}

/** Rest of the arm above the forearm sleeve; only in frame when the hands reach far out. */
export function buildUpperArm(wrist: P3, elbow: P3, len: number, color: number, step: number): THREE.BufferGeometry {
  const w = new THREE.Vector3(...wrist), e = new THREE.Vector3(...elbow);
  const dir = e.clone().sub(w).normalize();
  const a = e.clone().addScaledVector(dir, -0.03), b = e.clone().addScaledVector(dir, len).add(new THREE.Vector3(0, -len * 0.12, 0));
  const f = folds(capsule([a.x, a.y, a.z], [b.x, b.y, b.z], 0.055, 0.068), 0.0035, [[elbow, 0.09]]);
  const m = 0.08;
  const lo: P3 = [Math.min(a.x, b.x) - m, Math.min(a.y, b.y) - m, Math.min(a.z, b.z) - m];
  const hi: P3 = [Math.max(a.x, b.x) + m, Math.max(a.y, b.y) + m, Math.max(a.z, b.z) + m];
  return tint(meshField(f, lo, hi, step), color);
}

export { box, capsule, ellipsoid, limb, blend };
