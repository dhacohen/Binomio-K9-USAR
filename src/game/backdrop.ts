import * as THREE from 'three';
import { ScenarioSpec } from './types';

export interface BackdropHandle {
  mesh: THREE.Mesh;
  /** haze 0..1, its colour, and how much light reaches the landscape. */
  setAtmosphere: (haze: number, hazeColor: THREE.Color, light: THREE.Color) => void;
  dispose: () => void;
}

/** Row of each photograph (0 top, 1 bottom) that sits level with the ground at the map edge. */
const GROUND_ROW: Record<ScenarioSpec['visualArchetype'], number> = { training: 0.46, urban: 0.6, rural: 0.66, alpine: 0.62 };

/** Finds the skyline of the photograph so its own sky can give way to the game's changing one. */
function skylineMask(img: CanvasImageSource, w: number, h: number): THREE.DataTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(img, 0, 0, w, h);
  const px = g.getImageData(0, 0, w, h).data;
  const lum = (x: number, y: number) => {
    const k = (y * w + x) * 4;
    return px[k] * 0.3 + px[k + 1] * 0.5 + px[k + 2] * 0.2;
  };
  const line = new Float32Array(w);
  for (let x = 0; x < w; x++) {
    let ref = lum(x, 0), y = 1;
    for (; y < h * 0.62; y++) {
      const v = lum(x, y);
      if (v < ref - 26 || (v < 92 && v < ref - 14)) break;
      ref += (v - ref) * 0.12;
    }
    line[x] = y;
  }
  // Neighbouring columns agree: removes stray wires and noise
  const out = new Uint8Array(w * h * 4);
  const win: number[] = [];
  for (let x = 0; x < w; x++) {
    win.length = 0;
    for (let k = -4; k <= 4; k++) win.push(line[Math.min(w - 1, Math.max(0, x + k))]);
    win.sort((a, b) => a - b);
    const s = win[3];
    for (let y = 0; y < h; y++) {
      const t = Math.min(1, Math.max(0, (y - s + 1.5) / 3));
      const k = ((h - 1 - y) * w + x) * 4;
      out[k] = out[k + 1] = out[k + 2] = t * 255;
      out[k + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(out, w, h, THREE.RGBAFormat);
  tex.wrapS = THREE.MirroredRepeatWrapping;
  tex.magFilter = tex.minFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  return tex;
}

export function buildBackdrop(url: string, arch: ScenarioSpec['visualArchetype'], anisotropy: number): BackdropHandle {
  const R = 104, REPEAT = 4;
  const H = ((2 * Math.PI * R) / REPEAT) * (768 / 1376);
  const geo = new THREE.CylinderGeometry(R, R, H, 72, 1, true);
  const uniforms = {
    map: { value: null as THREE.Texture | null },
    mask: { value: null as THREE.Texture | null },
    haze: { value: 0.4 },
    hazeColor: { value: new THREE.Color(0xb7a790) },
    light: { value: new THREE.Color(1, 1, 1) },
    keepSky: { value: arch === 'alpine' ? 0.6 : 0.0 },
  };
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
    `,
    fragmentShader: `
      uniform sampler2D map, mask;
      uniform float haze, keepSky;
      uniform vec3 hazeColor, light;
      varying vec2 vUv;
      void main() {
        vec2 u = vec2(vUv.x * ${REPEAT}.0, vUv.y);
        vec3 c = texture2D(map, u).rgb;
        // The weather, not the hour of the photograph, sets the colour of the light
        c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), 0.38) * light;
        float m = texture2D(mask, u).r;
        // Mist lies in the valleys: thicker low, thinner on the peaks
        float k = clamp(haze * mix(1.18, 0.82, smoothstep(0.35, 0.8, vUv.y)), 0.0, 1.0);
        c = mix(c, hazeColor, k);
        float top = 1.0 - smoothstep(0.72, 0.97, vUv.y);
        gl_FragColor = vec4(c, mix(keepSky * top * (1.0 - haze), 1.0, m) * top);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.y = (GROUND_ROW[arch] - 0.5) * H + 1.5;
  mesh.renderOrder = -1;
  mesh.visible = false;
  mesh.frustumCulled = false;
  let disposed = false;
  new THREE.TextureLoader().load(url, (t) => {
    if (disposed) { t.dispose(); return; }
    t.wrapS = THREE.MirroredRepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = Math.max(1, Math.min(8, anisotropy));
    t.needsUpdate = true;
    uniforms.map.value = t;
    try {
      uniforms.mask.value = skylineMask(t.image as CanvasImageSource, 688, 384);
      mesh.visible = true;
    } catch {
      // Without pixel access the horizon stays plain haze, and the game goes on
      mesh.visible = false;
    }
  });
  return {
    mesh,
    setAtmosphere: (haze, hazeColor, light) => {
      uniforms.haze.value = haze;
      uniforms.hazeColor.value.copy(hazeColor);
      uniforms.light.value.copy(light);
    },
    dispose: () => {
      disposed = true;
      uniforms.map.value?.dispose();
      uniforms.mask.value?.dispose();
      geo.dispose();
      mat.dispose();
    },
  };
}
