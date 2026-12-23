import * as THREE from 'three';
import { occlude } from './occlusion';
import { buildShard } from './rubble';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { applyPacked, SurfaceMaps, worldUniforms } from './surfaces';

type Rand = () => number;
type Disposable = { dispose: () => void };

function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function lcg(seed: number): Rand {
  let s = seed;
  return () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
}

/** Foliage sways a little with the live wind; roots stay put. */
function addSway(mat: THREE.MeshStandardMaterial, amount: number): void {
  mat.onBeforeCompile = (s) => {
    occlude(s as never);
    s.uniforms.uTime = worldUniforms.uTime;
    s.uniforms.uWind = worldUniforms.uWind;
    // Leaves are lit as one soft volume: both sides of a card share its normal
    s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWind;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
{
  vec3 o_ = vec3(0.0);
  #ifdef USE_INSTANCING
    o_ = instanceMatrix[3].xyz;
  #endif
  float ph_ = o_.x * 0.7 + o_.z * 0.9 + position.x * 0.8;
  float k_ = ${amount.toFixed(4)} * max(position.y, 0.0) * (0.35 + 0.13 * length(uWind));
  transformed.x += (sin(uTime * 1.7 + ph_) * 0.6 + sin(uTime * 4.1 + ph_ * 1.7) * 0.4 + 0.5 * uWind.x * 0.2) * k_;
  transformed.z += (cos(uTime * 1.4 + ph_) * 0.6 + 0.5 * uWind.y * 0.2) * k_;
}`
      );
  };
  mat.customProgramCacheKey = () => `sway-${amount}`;
}

function setCardNormals(g: THREE.BufferGeometry, centre: THREE.Vector3): void {
  const p = g.attributes.position, n = g.attributes.normal;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).sub(centre).normalize();
    v.y += 0.35;
    v.normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
}

function leafTexture(): THREE.CanvasTexture {
  return canvasTexture(256, 256, (g) => {
    const r = lcg(77);
    g.clearRect(0, 0, 256, 256);
    g.strokeStyle = '#4a3b2a';
    for (let b = 0; b < 9; b++) {
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(128, 236);
      g.quadraticCurveTo(128 + (r() - 0.5) * 90, 130, 24 + r() * 208, 20 + r() * 120);
      g.stroke();
    }
    for (let i = 0; i < 420; i++) {
      const a = r() * Math.PI * 2, d = Math.sqrt(r()) * 112;
      const x = 128 + Math.cos(a) * d, y = 122 + Math.sin(a) * d * 0.92;
      const l = 62 + r() * 70, w = r();
      g.fillStyle = `rgb(${l * (0.78 + w * 0.2)},${l * 0.94},${l * (0.5 + w * 0.12)})`;
      g.save();
      g.translate(x, y);
      g.rotate(r() * Math.PI * 2);
      g.beginPath();
      g.ellipse(0, 0, 3.2 + r() * 2, 9 + r() * 6, 0, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  });
}

function needleTexture(snow: boolean): THREE.CanvasTexture {
  return canvasTexture(256, 128, (g) => {
    const r = lcg(31);
    g.clearRect(0, 0, 256, 128);
    const twig = (x0: number, y0: number, x1: number, y1: number, len: number) => {
      const n = 90;
      for (let i = 0; i < n; i++) {
        const t = i / n, x = x0 + (x1 - x0) * t, y = y0 + (y1 - y0) * t;
        for (const s of [-1, 1]) {
          const a = Math.atan2(y1 - y0, x1 - x0) + s * (0.75 + r() * 0.35);
          const l = len * (0.75 + r() * 0.5) * (1 - t * 0.55);
          const c = 34 + r() * 44;
          g.strokeStyle = snow && r() < 0.42 ? `rgb(${205 + r() * 40},${214 + r() * 36},${226 + r() * 28})` : `rgb(${c * 0.74},${c * 1.14},${c * 0.72})`;
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(x, y);
          g.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
          g.stroke();
        }
      }
      g.strokeStyle = '#3a2b1d';
      g.lineWidth = 2;
      g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
    };
    twig(4, 64, 250, 64, 20);
    for (let k = 0; k < 7; k++) {
      const x = 26 + k * 28;
      twig(x, 64, x + 44, 64 - 44 * (1 - k * 0.09), 13);
      twig(x + 8, 64, x + 52, 64 + 44 * (1 - k * 0.09), 13);
    }
  });
}

export interface TreePlacement { x: number; y: number; z: number; s: number }

/** Broadleaf and conifer stands made of alpha-tested foliage cards, instanced per species. */
export function buildTrees(kind: 'broadleaf' | 'pine', at: TreePlacement[], rand: Rand, snow: boolean, disposables: Disposable[]): THREE.Group {
  const out = new THREE.Group();
  const bark = new THREE.MeshStandardMaterial({ color: kind === 'pine' ? 0x453527 : 0x7a6c5c, roughness: 0.95 });
  const tex = kind === 'pine' ? needleTexture(snow) : leafTexture();
  const leaf = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.86, envMapIntensity: 0.55 });
  addSway(leaf, kind === 'pine' ? 0.006 : 0.014);
  const r = lcg(kind === 'pine' ? 911 : 517);
  const variants = 3;
  disposables.push(bark, tex, leaf);
  for (let v = 0; v < variants; v++) {
    const cards: THREE.BufferGeometry[] = [];
    const wood: THREE.BufferGeometry[] = [];
    if (kind === 'pine') {
      const H = 8.4 + v * 0.9;
      const t = new THREE.CylinderGeometry(0.035, 0.24, H, 7);
      t.translate(0, H / 2, 0);
      wood.push(t);
      const whorls = 17;
      for (let w = 0; w < whorls; w++) {
        const f = w / (whorls - 1);
        const y = 1.1 + f * (H - 1.5);
        const len = (2.35 - 0.2 * v) * Math.pow(1 - f, 0.82) + 0.28;
        const n = w < 11 ? 9 : 6;
        for (let i = 0; i < n; i++) {
          const a = (i / n) * Math.PI * 2 + w * 0.7 + r() * 0.5;
          const c = new THREE.PlaneGeometry(len, len * 0.78, 2, 1);
          c.translate(len / 2, 0, 0);
          const p = c.attributes.position;
          for (let q = 0; q < p.count; q++) p.setZ(q, p.getZ(q) - Math.pow(Math.max(0, p.getX(q) / len), 1.6) * len * 0.12);
          c.rotateX(-Math.PI / 2 + (r() - 0.5) * 0.5);
          c.rotateZ(-0.24 + f * 0.6 + (r() - 0.5) * 0.12);
          c.rotateY(a);
          c.translate(0, y, 0);
          cards.push(c);
        }
      }
    } else {
      const H = 6.2 + v * 1.1;
      const t = new THREE.CylinderGeometry(0.11, 0.25, H * 0.5, 9, 3);
      t.translate(0, H * 0.25, 0);
      const tp = t.attributes.position;
      for (let q = 0; q < tp.count; q++) { const y = tp.getY(q); tp.setX(q, tp.getX(q) + Math.sin(y * 0.9 + v * 2) * 0.12); tp.setZ(q, tp.getZ(q) + Math.cos(y * 0.7 + v) * 0.08); }
      wood.push(t);
      // Every limb carries its own mass of leaves, with sky showing between them
      const limbs = 8 + v;
      for (let i = 0; i < limbs; i++) {
        const top = i === 0, a = (i / limbs) * Math.PI * 2 * 1.62 + r(), lean = top ? 0.1 : 0.45 + r() * 0.55, L = top ? H * 0.5 : 1.7 + r() * 1.5, y0 = H * (0.36 + 0.14 * r());
        const b = new THREE.CylinderGeometry(0.022, 0.08, L, 5);
        b.translate(0, L / 2, 0); b.rotateZ(-lean); b.rotateY(-a); b.translate(0, y0, 0);
        wood.push(b);
        const cx = Math.cos(a) * Math.sin(lean) * L, cy = y0 + Math.cos(lean) * L, cz = Math.sin(a) * Math.sin(lean) * L, R = 0.75 + r() * 0.5;
        for (let k = 0; k < 11; k++) {
          const s = 0.95 + r() * 0.6, c = new THREE.PlaneGeometry(s, s), u = r() * 1.7 - 0.85, h = r() * Math.PI * 2, q = Math.sqrt(1 - u * u) * R * (0.5 + r() * 0.5);
          c.rotateX((r() - 0.5) * 1.9); c.rotateY(r() * Math.PI * 2);
          c.translate(cx + Math.cos(h) * q, cy + u * R * 0.72, cz + Math.sin(h) * q);
          cards.push(c);
        }
      }
    }
    const lg = mergeGeometries(cards)!;
    lg.computeBoundingBox();
    setCardNormals(lg, new THREE.Vector3(0, kind === 'pine' ? 3.4 : 4.6, 0));
    const wg = mergeGeometries(wood)!;
    cards.forEach((c) => c.dispose());
    wood.forEach((c) => c.dispose());
    const mine = at.filter((_, i) => i % variants === v);
    if (!mine.length) { lg.dispose(); wg.dispose(); continue; }
    const im = new THREE.InstancedMesh(lg, leaf, mine.length), wm = new THREE.InstancedMesh(wg, bark, mine.length);
    const d = new THREE.Object3D(), tint = new THREE.Color();
    mine.forEach((p, i) => {
      d.position.set(p.x, p.y - 0.15, p.z);
      d.rotation.set((rand() - 0.5) * 0.07, rand() * Math.PI * 2, (rand() - 0.5) * 0.07);
      d.scale.set(p.s * (0.9 + rand() * 0.2), p.s, p.s * (0.9 + rand() * 0.2));
      d.updateMatrix();
      im.setMatrixAt(i, d.matrix);
      wm.setMatrixAt(i, d.matrix);
      const b = 0.85 + rand() * 0.4;
      im.setColorAt(i, tint.setRGB(b * (0.95 + rand() * 0.14), b, b * 0.92));
    });
    im.computeBoundingSphere();
    wm.computeBoundingSphere();
    out.add(im, wm);
    disposables.push(lg, wg, im, wm);
  }
  return out;
}

/** Real grass blades in tufts instead of green cones. */
export function buildGrass(
  count: number, spot: () => [number, number] | null, height: (x: number, z: number) => number, dry: number, rand: Rand, disposables: Disposable[]
): THREE.InstancedMesh {
  const tex = canvasTexture(128, 128, (g) => {
    const r = lcg(13);
    g.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 46; i++) {
      const x = 10 + r() * 108, lean = (r() - 0.5) * 58, h = 50 + r() * 74, l = 90 + r() * 92;
      const gr = g.createLinearGradient(0, 128, 0, 128 - h);
      const col = (k: number) => `rgb(${l * k * (0.72 + dry * 0.4)},${l * k * (0.86 + dry * 0.02)},${l * k * (0.46 + dry * 0.12)})`;
      gr.addColorStop(0, col(0.5));
      gr.addColorStop(1, col(1.05));
      g.fillStyle = gr;
      g.beginPath();
      g.moveTo(x - 2, 128);
      g.quadraticCurveTo(x + lean * 0.3, 128 - h * 0.6, x + lean, 128 - h);
      g.quadraticCurveTo(x + lean * 0.3 + 3, 128 - h * 0.55, x + 2.4, 128);
      g.fill();
    }
  });
  const quads: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const q = new THREE.PlaneGeometry(0.52, 0.4);
    q.translate(0, 0.19, 0);
    q.rotateY((i / 3) * Math.PI);
    quads.push(q);
  }
  const geo = mergeGeometries(quads)!;
  quads.forEach((q) => q.dispose());
  const n = geo.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  const mat = new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, envMapIntensity: 0.5 });
  addSway(mat, 0.16);
  const im = new THREE.InstancedMesh(geo, mat, count);
  const d = new THREE.Object3D(), c = new THREE.Color();
  let k = 0;
  for (let i = 0; i < count * 3 && k < count; i++) {
    const p = spot();
    if (!p) continue;
    const s = 0.55 + rand() * rand() * 1.3;
    d.position.set(p[0], height(p[0], p[1]) - 0.01, p[1]);
    d.rotation.set(0, rand() * Math.PI, 0);
    d.scale.set(s, s * (0.75 + rand() * 0.6), s);
    d.updateMatrix();
    im.setMatrixAt(k, d.matrix);
    const b = 0.75 + rand() * 0.4;
    im.setColorAt(k++, c.setRGB(b * (1 + rand() * 0.15), b, b * 0.9));
  }
  im.count = k;
  im.receiveShadow = true;
  im.computeBoundingSphere();
  disposables.push(tex, geo, mat, im);
  return im;
}

/** Large angular rock: many cleavage planes with eroded edges, no two faces alike. */
export function buildBoulderGeometry(seed: number): THREE.BufferGeometry {
  const r = lcg(seed * 4391 + 77);
  const g = new THREE.IcosahedronGeometry(1, 7);
  const p = g.attributes.position;
  const planes: Array<[THREE.Vector3, number]> = [];
  for (let i = 0; i < 17; i++) planes.push([new THREE.Vector3(r() * 2 - 1, r() * 2 - 1, r() * 2 - 1).normalize(), 0.62 + r() * 0.3]);
  const v = new THREE.Vector3();
  const o = r() * 20;
  for (let i = 0; i < p.count; i++) {
    v.set(p.getX(i), p.getY(i), p.getZ(i)).multiplyScalar(1.12);
    for (const [n, d] of planes) {
      const k = v.dot(n) - d;
      if (k > 0) v.addScaledVector(n, -k * 0.93);
    }
    const q = 0.05 * Math.sin(v.x * 5 + o) * Math.cos(v.z * 6 - o) + 0.03 * Math.sin(v.y * 13 + v.x * 9 + o) + 0.014 * Math.sin(v.z * 31 + v.y * 27);
    v.multiplyScalar(1.75 * (1 + q));
    p.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

export interface RubbleHeap { x: number; z: number; r: number }

/** Thousands of fragments from fist-size to furniture-size, denser around every collapse. */
export function buildDebris(
  density: number, heaps: RubbleHeap[], radius: number, clear: Array<[number, number, number]>,
  height: (x: number, z: number) => number, mat: THREE.Material, brickTint: number | null, rand: Rand, disposables: Disposable[], top?: (x: number, z: number) => number
): THREE.Group {
  const out = new THREE.Group();
  const shapes = [
    buildShard(1, 1, 0.55, 0.8), buildShard(2, 1, 0.3, 0.9), buildShard(3, 0.8, 0.7, 0.7), buildShard(4, 1.2, 0.24, 0.6), buildShard(5, 1.0, 0.42, 0.62), buildShard(6, 0.9, 0.5, 0.9),
  ];
  const d = new THREE.Object3D(), c = new THREE.Color();
  const place = (): [number, number, number] | null => {
    let x: number, z: number, near = 0;
    if (rand() < 0.74 && heaps.length) {
      const h = heaps[Math.floor(rand() * heaps.length)];
      const a = rand() * Math.PI * 2, q = h.r * (0.35 + Math.abs(rand() + rand() - 1) * 1.55);
      x = h.x + Math.cos(a) * q;
      z = h.z + Math.sin(a) * q;
      near = Math.max(0, 1 - q / (h.r * 1.5));
    } else {
      const a = rand() * Math.PI * 2, q = Math.sqrt(rand()) * radius;
      x = Math.cos(a) * q;
      z = Math.sin(a) * q;
    }
    for (const [cx, cz, cr] of clear) if (Math.hypot(x - cx, z - cz) < cr) return null;
    return [x, z, near];
  };
  for (const [kind, g] of shapes.entries()) {
    // Flat flakes lie flat, half set into the ground, instead of balancing on a corner
    const flat = kind === 1 || kind === 3, small = kind > 3;
    const n = Math.round((small ? 1500 : 620) * density);
    const im = new THREE.InstancedMesh(g, mat, n);
    let k = 0;
    for (let i = 0; i < n * 2 && k < n; i++) {
      const p = place();
      if (!p) continue;
      const s = small ? 0.012 + rand() * rand() * 0.05 : 0.028 + Math.pow(rand(), 3.6) * (0.3 + p[2] * 0.7);
      d.position.set(p[0], height(p[0], p[1]) + s * (flat ? -0.01 : 0.1), p[1]);
      const tilt = flat ? 0.24 : 0.9;
      d.rotation.set((rand() - 0.5) * tilt, rand() * Math.PI * 2, (rand() - 0.5) * tilt);
      d.scale.setScalar(s);
      d.updateMatrix();
      im.setMatrixAt(k, d.matrix);
      const b = 0.78 + rand() * 0.4;
      im.setColorAt(k++, c.setRGB(b, b * (0.97 + rand() * 0.04), b * (0.92 + rand() * 0.08)));
    }
    im.count = k;
    im.castShadow = density > 0.8 && !small;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    out.add(im);
    disposables.push(g, im);
  }
  // Talus: pieces up to forearm size piled on and around every collapse, half buried in each other
  if (heaps.length) {
    const kinds = [shapes[0], shapes[2], shapes[5]], per = Math.round(170 * density);
    kinds.forEach((g, kind) => {
      const im = new THREE.InstancedMesh(g, mat, per * heaps.length);
      let k = 0;
      for (const h of heaps) for (let i = 0; i < per; i++) {
        const a = rand() * Math.PI * 2, t = Math.pow(rand(), 0.55) * 1.3, q = h.r * t, x = h.x + Math.cos(a) * q, z = h.z + Math.sin(a) * q;
        if (Math.hypot(x, z) > radius + 24 || clear.some(([cx, cz, cr]) => Math.hypot(x - cx, z - cz) < cr * 1.25)) continue;
        const s = (0.05 + Math.pow(rand(), 2.1) * 0.21) * (1.1 - t * 0.45), y = (top ? top(x, z) : height(x, z));
        d.position.set(x, y + s * (0.02 + rand() * 0.22), z);
        d.rotation.set((rand() - 0.5) * 1.1, rand() * Math.PI * 2, (rand() - 0.5) * 1.1);
        d.scale.set(s, s * (0.7 + rand() * 0.6), s);
        d.updateMatrix();
        im.setMatrixAt(k, d.matrix);
        const b = 0.74 + rand() * 0.42, w = brickTint !== null && kind === 1 && rand() < 0.22;
        im.setColorAt(k++, w ? c.setHex(brickTint!).multiplyScalar(0.9 + rand() * 0.5) : c.setRGB(b, b * 0.99, b * (0.94 + rand() * 0.06)));
      }
      im.count = k;
      im.userData.soft = true;
      im.castShadow = density > 0.8;
      im.receiveShadow = true;
      im.computeBoundingSphere();
      out.add(im);
      disposables.push(im);
    });
  }
  if (brickTint !== null) {
    const g = new THREE.BoxGeometry(0.22, 0.07, 0.11);
    const n = Math.round(420 * density);
    const im = new THREE.InstancedMesh(g, mat, n);
    let k = 0;
    const base = new THREE.Color(brickTint);
    for (let i = 0; i < n * 2 && k < n; i++) {
      const p = place();
      if (!p) continue;
      d.position.set(p[0], height(p[0], p[1]) + 0.03, p[1]);
      d.rotation.set((rand() - 0.5) * (rand() < 0.3 ? 2.6 : 0.4), rand() * Math.PI * 2, (rand() - 0.5) * 0.5);
      d.scale.set(0.45 + rand() * 0.6, 1, 1);
      d.updateMatrix();
      im.setMatrixAt(k, d.matrix);
      im.setColorAt(k++, c.copy(base).multiplyScalar(0.8 + rand() * 0.7));
    }
    im.count = k;
    im.castShadow = density > 0.8;
    im.receiveShadow = true;
    im.computeBoundingSphere();
    out.add(im);
    disposables.push(g, im);
  }
  return out;
}

/** Low mound of compacted rubble that seats a collapse into the ground. */
export function buildHeapGeometry(heaps: RubbleHeap[], heightOf: (x: number, z: number) => number, rand: Rand, hollows: Array<[number, number]> = []): THREE.BufferGeometry | null {
  const gs: THREE.BufferGeometry[] = [];
  for (const h of heaps) {
    const R = 9, S = 26;
    const pos: number[] = [], idx: number[] = [];
    const top = Math.min(0.85, h.r * 0.17);
    const ph = rand() * 9;
    for (let i = 0; i <= R; i++) for (let j = 0; j <= S; j++) {
      const t = i / R, a = (j / S) * Math.PI * 2;
      const lob = 1 + 0.2 * Math.sin(a * 3 + ph) + 0.12 * Math.sin(a * 5 + ph * 2);
      const x = h.x + Math.cos(a) * h.r * t * lob, z = h.z + Math.sin(a) * h.r * t * lob;
      const bump = (Math.sin(x * 3.1 + ph) * Math.cos(z * 2.7) * 0.5 + Math.sin(x * 7.3) * Math.sin(z * 6.1 + ph) * 0.3) * 0.16;
      // The rubble opens up around every void so a dog can get in
      let open = 1;
      for (const [hx, hz] of hollows) open = Math.min(open, Math.max(0, Math.min(1, (Math.hypot(x - hx, z - hz) - 1.5) / 1.1)));
      const y = heightOf(x, z) - (1 - open) * 0.12 + open * top * Math.pow(Math.max(0, 1 - t * t), 1.4) * (1 + bump) + (t < 0.96 ? bump * 0.35 : -0.08);
      pos.push(x, y, z);
    }
    for (let i = 0; i < R; i++) for (let j = 0; j < S; j++) {
      const a = i * (S + 1) + j, b = a + S + 1;
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    gs.push(g);
  }
  const m = gs.length ? mergeGeometries(gs) : null;
  gs.forEach((g) => g.dispose());
  return m;
}

/** Damaged apartment blocks around the sector: real window bays, broken crowns, tilted and pancaked floors. */
export function buildCityBlocks(count: number, height: (x: number, z: number) => number, rand: Rand, roof: THREE.Material, face: SurfaceMaps, disposables: Disposable[], feet: RubbleHeap[] = []): THREE.Group {
  const out = new THREE.Group();
  const tones = [0xf2ece2, 0xe8cfae, 0xc9d0cf];
  const batches: THREE.BufferGeometry[][] = tones.map(() => []);
  const slabs: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  for (let i = 0; i < count; i++) {
    const ang = (i / count) * Math.PI * 2 + 0.12;
    const dist = 41 + rand() * 13;
    const x = Math.cos(ang) * dist, z = Math.sin(ang) * dist;
    const floors = 3 + Math.floor(rand() * 5), bays = 3 + Math.floor(rand() * 3), deep = 2 + Math.floor(rand() * 2);
    const w = bays * 3.3, d = deep * 3.6, fh = 3.05;
    const lean = rand() < 0.3 ? (rand() - 0.5) * 0.34 : (rand() - 0.5) * 0.03;
    e.set((rand() - 0.5) * 0.04, -ang + Math.PI / 2 + (rand() - 0.5) * 0.35, lean);
    q.setFromEuler(e);
    m.compose(new THREE.Vector3(x, height(x, z) - 0.6 - Math.abs(lean) * w * 0.4, z), q, new THREE.Vector3(1, 1, 1));
    // What fell off lies at its foot, on the side of the street
    const foot = dist - d / 2 - 1.2;
    for (let k = 0; k < 2; k++) { const b = ang + ((k ? 1 : -1) * w * (0.18 + rand() * 0.14)) / foot; feet.push({ x: Math.cos(b) * foot, z: Math.sin(b) * foot, r: 3.4 + rand() * 2.6 }); }
    // Each bay column loses a different number of storeys: a broken skyline, not a clean box
    const tone = Math.floor(rand() * 3);
    for (let b = 0; b < bays; b++) {
      const cut = rand() < 0.42 ? Math.floor(rand() * floors * 0.65) : 0;
      const h = Math.max(1, floors - cut) * fh + rand() * 0.7;
      const g = new THREE.BoxGeometry(3.3, h, d);
      const uv = g.attributes.uv, nor = g.attributes.normal;
      const o = Math.floor(rand() * 4) / 4, up = Math.floor(rand() * 4) / 4;
      for (let k = 0; k < uv.count; k++) {
        const side = Math.abs(nor.getX(k)) > 0.5;
        if (Math.abs(nor.getY(k)) > 0.5) uv.setXY(k, 0.01, 0.99);
        else uv.setXY(k, (side ? uv.getX(k) * deep : uv.getX(k)) * 0.25 + o + b * 0.25, (uv.getY(k) * h) / (fh * 4) + up);
      }
      g.translate((b - (bays - 1) / 2) * 3.3, h / 2, 0);
      g.applyMatrix4(m);
      batches[tone].push(g);
      for (let k = 0; k < 2 + (cut ? 2 : 0); k++) {
        const s = new THREE.BoxGeometry(2.2 + rand() * 2, 0.22, 1.6 + rand() * 2.2);
        s.rotateZ((rand() - 0.5) * (cut ? 1.3 : 0.1));
        s.rotateX((rand() - 0.5) * 0.4);
        s.translate((b - (bays - 1) / 2) * 3.3 + (rand() - 0.5) * 1.4, h + (cut ? rand() * 0.9 - 0.2 : 0.1), (rand() - 0.5) * d * 0.7);
        s.applyMatrix4(m);
        slabs.push(s);
      }
    }
  }
  tones.forEach((t, i) => {
    if (!batches[i].length) return;
    const mat = applyPacked(new THREE.MeshStandardMaterial({ color: t, roughness: 1, metalness: 0 }), face, 1.2);
    const g = mergeGeometries(batches[i])!;
    batches[i].forEach((b) => b.dispose());
    const mesh = new THREE.Mesh(g, mat);
    out.add(mesh);
    disposables.push(mat, g);
  });
  const sg = mergeGeometries(slabs)!;
  slabs.forEach((s) => s.dispose());
  out.add(new THREE.Mesh(sg, roof));
  disposables.push(sg);
  return out;
}

/** Merges static meshes that share a material into single draw calls; phones render a fraction of the calls. */
export function batchStatic(root: THREE.Object3D, keep: Set<THREE.Object3D>, disposables: Disposable[]): void {
  root.updateMatrixWorld(true);
  const inv = root.matrixWorld.clone().invert();
  const groups = new Map<string, { mat: THREE.Material; cast: boolean; recv: boolean; meshes: THREE.Mesh[] }>();
  const visit = (o: THREE.Object3D) => {
    if (keep.has(o) || !o.visible) return;
    const m = o as THREE.Mesh;
    if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh && !(m as unknown as THREE.SkinnedMesh).isSkinnedMesh && !Array.isArray(m.material) && m.renderOrder === 0) {
      const attrs = Object.keys(m.geometry.attributes).sort().join();
      const key = `${m.material.uuid}|${m.castShadow}|${m.receiveShadow}|${attrs}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { mat: m.material, cast: m.castShadow, recv: m.receiveShadow, meshes: [] }));
      g.meshes.push(m);
    }
    for (const c of o.children) visit(c);
  };
  visit(root);
  for (const g of groups.values()) {
    if (g.meshes.length < 2) continue;
    const geos = g.meshes.map((m) => {
      const c = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone();
      c.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld));
      return c;
    });
    const merged = mergeGeometries(geos);
    geos.forEach((x) => x.dispose());
    if (!merged) continue;
    const mesh = new THREE.Mesh(merged, g.mat);
    mesh.castShadow = g.cast;
    mesh.receiveShadow = g.recv;
    for (const m of g.meshes) {
      if (m.children.length) { m.geometry = new THREE.BufferGeometry(); } else m.parent?.remove(m);
    }
    root.add(mesh);
    disposables.push(merged);
  }
}
