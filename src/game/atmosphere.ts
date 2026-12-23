import * as THREE from 'three';

/** Sky, image-based light taken from that same sky, and rain/snow/dust computed on the GPU. */

export const SUN_DIR = new THREE.Vector3(0.74, 0.56, 0.38).normalize();

const SKY_VERT = `
  varying vec3 vDir;
  void main() {
    vDir = (modelMatrix * vec4(position, 0.0)).xyz;
    vec4 p = projectionMatrix * mat4(mat3(viewMatrix)) * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;
const SKY_FRAG = `
  uniform vec3 topColor, bottomColor, sunDir, sunColor, groundColor;
  uniform float uTime, uCover, uSun, uHaze;
  uniform vec2 uDrift;
  varying vec3 vDir;
  float hash(vec2 p) { p = fract(p * vec2(123.34, 345.45)); p += dot(p, p + 34.345); return fract(p.x * p.y); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p), u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0, a = 0.5;
    mat2 r = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = r * p * 2.03 + 17.0; a *= 0.5; }
    return v;
  }
  void main() {
    vec3 d = normalize(vDir);
    float h = clamp(d.y, 0.0, 1.0);
    vec3 sky = mix(bottomColor, topColor, 1.0 - pow(1.0 - h, 3.2));
    float sd = max(dot(d, sunDir), 0.0);
    // Forward scattering warms the haze around the sun
    sky += sunColor * uSun * (pow(sd, 6.0) * 0.12 + pow(sd, 48.0) * 0.25);
    float cl = 0.0;
    if (d.y > 0.0) {
      vec2 uv = d.xz / (d.y + 0.16) * 0.85 + uDrift;
      vec2 warp = vec2(fbm(uv * 0.9 + 3.1), fbm(uv * 0.9 + 9.7));
      float n = fbm(uv + warp * 0.9);
      cl = smoothstep(1.0 - uCover - 0.18, 1.0 - uCover + 0.2, n) * smoothstep(0.0, 0.16, d.y);
      // Lit edge toward the sun, dense shaded core
      float n2 = fbm(uv + warp * 0.9 + sunDir.xz * 0.16);
      float lit = clamp(0.62 + (n - n2) * 3.2, 0.0, 1.25);
      vec3 shade = mix(topColor, bottomColor, 0.55) * 0.82;
      vec3 bright = bottomColor * 0.55 + sunColor * uSun * 0.42 + 0.06 * uSun;
      vec3 cc = mix(shade, bright, lit * (1.0 - 0.45 * smoothstep(0.55, 0.85, n)));
      sky = mix(sky, cc, cl * 0.88);
    }
    sky += sunColor * uSun * smoothstep(0.99955, 0.9998, sd) * 9.0 * (1.0 - cl);
    // Haze swallows the lower sky; in dense fog it takes all of it
    sky = mix(sky, bottomColor, uHaze * (1.0 - smoothstep(0.0, 0.12 + uHaze * uHaze * 0.9, h)));
    sky = mix(sky, groundColor, smoothstep(0.0, -0.12, d.y));
    // Breaks up colour banding in the smooth gradient
    sky += (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(sky, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

export class Sky {
  public readonly mesh: THREE.Mesh;
  public readonly uniforms = {
    topColor: { value: new THREE.Color(0x5c6f82) },
    bottomColor: { value: new THREE.Color(0xc2b097) },
    groundColor: { value: new THREE.Color(0x6a5f50) },
    sunDir: { value: SUN_DIR.clone() },
    sunColor: { value: new THREE.Color(0xffeed6) },
    uTime: { value: 0 },
    uCover: { value: 0.42 },
    uSun: { value: 1 },
    uHaze: { value: 0.4 },
    uDrift: { value: new THREE.Vector2() },
  };
  private readonly mat: THREE.ShaderMaterial;
  private readonly geo = new THREE.SphereGeometry(1, 32, 24);
  private readonly pmrem: THREE.PMREMGenerator;
  private readonly envScene = new THREE.Scene();
  private envTarget: THREE.WebGLRenderTarget | null = null;

  constructor(renderer: THREE.WebGLRenderer) {
    this.mat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
    });
    this.mesh = new THREE.Mesh(this.geo, this.mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -2;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const probe = new THREE.Mesh(this.geo, this.mat);
    probe.frustumCulled = false;
    this.envScene.add(probe);
  }

  /** Re-lights every surface from the current sky. Costs a few milliseconds, so only on weather changes. */
  public bakeEnvironment(scene: THREE.Scene): void {
    const next = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 10);
    scene.environment = next.texture;
    this.envTarget?.dispose();
    this.envTarget = next;
  }

  public dispose(): void {
    this.geo.dispose();
    this.mat.dispose();
    this.envTarget?.dispose();
    this.pmrem.dispose();
  }
}

const BOX = new THREE.Vector3(30, 16, 30);

/** One volume of drops, flakes or dust that wraps around the camera; motion lives entirely in the shader. */
export class Precipitation {
  public readonly group = new THREE.Group();
  private readonly rain: THREE.LineSegments;
  private readonly soft: THREE.Points;
  private readonly uniforms = {
    uShift: { value: new THREE.Vector3() },
    uCam: { value: new THREE.Vector3() },
    uVel: { value: new THREE.Vector3(0, -9, 0) },
    uColor: { value: new THREE.Color() },
    uOpacity: { value: 0.5 },
    uSize: { value: 1 },
    uScale: { value: 600 },
    uTime: { value: 0 },
  };
  private readonly disposables: Array<{ dispose: () => void }> = [];

  constructor(count: number) {
    const wrap = `
      uniform vec3 uShift, uCam, uVel; uniform float uSize, uScale, uTime;
      const vec3 BOX = vec3(${BOX.x.toFixed(1)}, ${BOX.y.toFixed(1)}, ${BOX.z.toFixed(1)});
      vec3 place(vec3 s) { vec3 o = uCam - BOX * 0.5; return o + mod(s * BOX + uShift - o, BOX); }
    `;
    const rnd = (n: number) => { const a = new Float32Array(n * 3); for (let i = 0; i < a.length; i++) a[i] = Math.random(); return a; };
    const seeds = rnd(count);
    const rp = new Float32Array(count * 6), end = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) rp[i * 6 + k] = rp[i * 6 + 3 + k] = seeds[i * 3 + k];
      end[i * 2 + 1] = 1;
    }
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.BufferAttribute(rp, 3));
    rg.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
    const rm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: `${wrap}
        attribute float aEnd; varying float vA;
        void main() {
          vec3 p = place(position) - uVel * 0.028 * aEnd;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = (1.0 - aEnd) * smoothstep(0.5, 2.0, d) * (1.0 - smoothstep(9.0, 15.0, d));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main() { gl_FragColor = vec4(uColor, vA * uOpacity);
          #include <colorspace_fragment>
        }`,
    });
    this.rain = new THREE.LineSegments(rg, rm);
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
    const pm = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: this.uniforms,
      vertexShader: `${wrap}
        varying float vA;
        void main() {
          vec3 p = place(position);
          float ph = position.x * 40.0 + position.z * 23.0;
          p.x += sin(uTime * 0.9 + ph) * 0.35; p.z += cos(uTime * 0.7 + ph * 1.3) * 0.35;
          vec4 mv = viewMatrix * vec4(p, 1.0);
          float d = -mv.z;
          vA = smoothstep(0.3, 1.4, d) * (1.0 - smoothstep(10.0, 15.0, d));
          gl_PointSize = max(1.5, uSize * uScale * (0.6 + 0.8 * fract(ph)) / max(d, 0.1));
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `uniform vec3 uColor; uniform float uOpacity; varying float vA;
        void main() {
          float r = length(gl_PointCoord - 0.5) * 2.0;
          gl_FragColor = vec4(uColor, vA * uOpacity * pow(max(0.0, 1.0 - r), 1.2));
          #include <colorspace_fragment>
        }`,
    });
    this.soft = new THREE.Points(pg, pm);
    this.rain.frustumCulled = this.soft.frustumCulled = false;
    this.group.add(this.rain, this.soft);
    this.disposables.push(rg, rm, pg, pm);
  }

  public update(dt: number, time: number, cam: THREE.Vector3, kind: 'rain' | 'snow' | 'dust' | 'none', windX: number, windZ: number, light: THREE.Color, viewH: number): void {
    this.rain.visible = kind === 'rain';
    this.soft.visible = kind === 'snow' || kind === 'dust';
    if (kind === 'none') return;
    const u = this.uniforms;
    const f = kind === 'rain' ? 0.75 : kind === 'snow' ? 0.5 : 0.8;
    u.uVel.value.set(windX * f, kind === 'rain' ? -9.5 : kind === 'snow' ? -1.25 : -0.05, windZ * f);
    u.uShift.value.addScaledVector(u.uVel.value, dt);
    // Keeps numbers small on long missions; the pattern repeats every box, so this is invisible
    for (const k of ['x', 'y', 'z'] as const) u.uShift.value[k] %= BOX[k];
    u.uCam.value.copy(cam);
    u.uTime.value = time;
    u.uScale.value = viewH;
    u.uSize.value = kind === 'snow' ? 0.022 : 0.012;
    u.uOpacity.value = kind === 'rain' ? 0.34 : kind === 'snow' ? 0.9 : 0.3;
    u.uColor.value.setHex(kind === 'rain' ? 0xc3d0dc : kind === 'snow' ? 0xf4f7fb : 0xd9c6a6).multiply(light);
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
