import * as THREE from 'three';
import { CrewFigure } from './crew';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/**
 * Survey drone flown by the team's pilot. It looks from above and builds the photo map; it cannot see under slabs.
 *
 * What it does follows reports on the Surfside collapse (IEEE Spectrum, 2021): flights approved by one person, photo
 * maps used as the base layer by search teams, no use for finding people buried in rubble.
 * Simplified here: flight time, distance limits and the way tiles of the map appear.
 */

const { clamp, damp } = THREE.MathUtils;
export const DRONE_MIN = 12, DRONE_MAX = 26, DRONE_FLIGHT_S = 110;
export const MAP_TILES = 7;

export class SurveyDrone {
  public readonly root = new THREE.Group();
  public flying = false;
  /** On its own way back after the pilot lets go or the battery runs low. */
  public returning = false;
  public battery = 1;
  public packs = 2;
  public yaw = 0;
  public pitch = -0.95;
  public readonly pos = new THREE.Vector3();
  public height = 16;
  /** Photo map of the sector, filled in as the drone passes over. */
  public readonly photo: HTMLCanvasElement;
  public readonly seen: boolean[] = new Array(MAP_TILES * MAP_TILES).fill(false);
  public photoVersion = 0;
  /** The pilot by the launch spot and, only for the drone's own camera, the handler seen from outside. */
  public readonly crew = new THREE.Group();
  public readonly pilot: CrewFigure;
  private readonly handler: CrewFigure;
  private readonly controller = new THREE.Group();
  private wait = 0;
  private gain: number | null = null;
  private readonly vel = new THREE.Vector3();
  private readonly rotors: THREE.Object3D[] = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];
  private readonly target: THREE.WebGLRenderTarget;
  private readonly cam: THREE.OrthographicCamera;
  private readonly px: number;
  private url: string | null = null;
  private urlVersion = -1;

  constructor(private readonly home: THREE.Vector3, pilotAt: THREE.Vector3, detail: number, private readonly radius: number, handheld: boolean) {
    this.px = handheld ? 84 : 120;
    this.photo = document.createElement('canvas');
    this.photo.width = this.photo.height = this.px * MAP_TILES;
    this.target = new THREE.WebGLRenderTarget(this.px, this.px);
    const half = this.tile / 2;
    this.cam = new THREE.OrthographicCamera(-half, half, half, -half, 1, 90);
    this.cam.up.set(0, 0, -1);
    this.build();
    this.pilot = new CrewFigure('PILOTO', 0x1d4e89, 0xf2f2ee, 0xb98a68, false, detail, this.disposables);
    this.handler = new CrewFigure('K9', 0xe85d04, 0xe8b400, 0xc79a78, false, detail, this.disposables);
    this.pilot.group.position.copy(pilotAt);
    // Controller with its screen, held in front at chest height
    const caseGeo = new RoundedBoxGeometry(0.27, 0.035, 0.12, 3, 0.012), glassGeo = new THREE.PlaneGeometry(0.15, 0.085), stickGeo = new THREE.CylinderGeometry(0.005, 0.007, 0.022, 10);
    const black = new THREE.MeshStandardMaterial({ color: 0x1b1d20, roughness: 0.6 }), glass = new THREE.MeshStandardMaterial({ color: 0x16303f, emissive: 0x3f6f86, emissiveIntensity: 0.5, roughness: 0.2 });
    this.disposables.push(caseGeo, glassGeo, stickGeo, black, glass);
    this.controller.position.set(0, 1.215, 0.345);
    this.controller.rotation.x = 0.5;
    this.controller.visible = false;
    const box = new THREE.Mesh(caseGeo, black), screen = new THREE.Mesh(glassGeo, glass);
    box.castShadow = true;
    screen.rotation.x = -Math.PI / 2;
    screen.position.y = 0.0185;
    this.controller.add(box, screen);
    for (const sx of [-1, 1]) { const st = new THREE.Mesh(stickGeo, black); st.position.set(sx * 0.103, 0.026, 0.01); this.controller.add(st); }
    this.pilot.group.add(this.controller);
    const padGeo = new THREE.CircleGeometry(0.42, 32), padMat = new THREE.MeshStandardMaterial({ color: 0xe85d04, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    const pad = new THREE.Mesh(padGeo, padMat);
    pad.rotation.x = -Math.PI / 2;
    pad.position.set(home.x, home.y + 0.02, home.z);
    pad.receiveShadow = true;
    this.crew.add(pad);
    this.disposables.push(padGeo, padMat);
    this.handler.group.visible = false;
    this.crew.add(this.pilot.group, this.handler.group);
    this.disposables.push(this.target);
    this.park();
  }

  private get tile(): number { return (this.radius * 2) / MAP_TILES; }

  private build(): void {
    const shell = new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 0.5, metalness: 0.2 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.45, metalness: 0.3 });
    const orange = new THREE.MeshStandardMaterial({ color: 0xe85d04, roughness: 0.55 });
    const blur = new THREE.MeshBasicMaterial({ color: 0x1b1d20, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide });
    const red = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2010, emissiveIntensity: 2 });
    const green = new THREE.MeshStandardMaterial({ color: 0x35d07f, emissive: 0x18c060, emissiveIntensity: 2 });
    const body = new RoundedBoxGeometry(0.17, 0.075, 0.3, 4, 0.03);
    const pack = new RoundedBoxGeometry(0.1, 0.035, 0.16, 3, 0.012);
    const arm = new THREE.CapsuleGeometry(0.0105, 0.27, 4, 10);
    const motor = new THREE.CylinderGeometry(0.02, 0.022, 0.035, 16);
    const disc = new THREE.CircleGeometry(0.135, 28);
    const blade = new THREE.BoxGeometry(0.262, 0.003, 0.018);
    const eye = new THREE.SphereGeometry(0.032, 18, 14);
    const lens = new THREE.CylinderGeometry(0.014, 0.016, 0.02, 16);
    const leg = new THREE.CapsuleGeometry(0.006, 0.085, 3, 8);
    const lamp = new THREE.SphereGeometry(0.008, 8, 6);
    this.disposables.push(shell, dark, orange, blur, red, green, body, pack, arm, motor, disc, blade, eye, lens, leg, lamp);
    const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0, to: THREE.Object3D = this.root) => {
      const o = new THREE.Mesh(g, m);
      o.position.set(x, y, z);
      o.castShadow = m !== blur;
      to.add(o);
      return o;
    };
    add(body, shell);
    add(pack, orange, 0, 0.045, 0.02);
    add(eye, dark, 0, -0.045, -0.13);
    add(lens, dark, 0, -0.05, -0.158).rotation.x = Math.PI / 2;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const a = add(arm, dark, sx * 0.135, 0.016, sz * 0.15);
      a.rotation.set(Math.PI / 2, 0, 0);
      a.rotation.z = -sx * sz * 0.82;
      const mx = sx * 0.235, mz = sz * 0.245;
      add(motor, shell, mx, 0.032, mz);
      const r = new THREE.Group();
      r.position.set(mx, 0.054, mz);
      add(blade, dark, 0, 0, 0, r);
      add(disc, blur, 0, 0.002, 0, r).rotation.x = -Math.PI / 2;
      this.root.add(r);
      this.rotors.push(r);
      add(leg, dark, mx * 0.96, -0.02, mz * 0.96);
      add(lamp, sz < 0 ? red : green, mx, 0.008, mz);
    }
  }

  public animateCrew(dt: number, time: number, handler: THREE.Vector3): void {
    const p = this.pilot.group, to = this.flying ? this.pos : handler;
    const want = Math.atan2(to.x - p.position.x, to.z - p.position.z), d = Math.atan2(Math.sin(want - p.rotation.y), Math.cos(want - p.rotation.y));
    if (Math.abs(d) > 0.5 || this.flying) p.rotation.y += d * Math.min(1, dt * 2);
    this.controller.visible = this.flying;
    this.pilot.animate(dt, 0, this.flying ? 'pilot' : 'stand', time);
    this.handler.animate(dt, 0, 'stand', time);
  }

  public showHandler(at: THREE.Vector3, yaw: number): void {
    this.handler.group.visible = true;
    this.handler.group.position.copy(at);
    this.handler.group.rotation.y = yaw + Math.PI;
  }

  public hideHandler(): void { this.handler.group.visible = false; }

  private park(): void {
    this.pos.copy(this.home);
    this.root.position.copy(this.home).y += 0.075;
    this.root.rotation.set(0, this.yaw, 0);
  }

  public launch(yaw: number): void {
    this.flying = true;
    this.returning = false;
    this.battery = 1;
    this.packs -= 1;
    this.yaw = yaw;
    this.pitch = -0.95;
    this.height = 16;
    this.vel.set(0, 0, 0);
    this.pos.copy(this.home);
  }

  public recall(): void { if (this.flying) this.returning = true; }

  /** strafe, forward: -1 to 1 in the drone's own frame; climb: -1, 0 or 1. */
  public update(dt: number, strafe: number, forward: number, climb: number, windX: number, windZ: number, ground: number, time: number): void {
    if (!this.flying) return;
    this.battery = Math.max(0, this.battery - dt / DRONE_FLIGHT_S);
    if (this.battery <= 0.08) this.returning = true;
    const s = Math.sin(this.yaw), c = Math.cos(this.yaw);
    let vx = (-s * forward + c * strafe) * 7, vz = (-c * forward - s * strafe) * 7;
    let goalY = ground + this.height;
    if (this.returning) {
      const dx = this.home.x - this.pos.x, dz = this.home.z - this.pos.z, d = Math.hypot(dx, dz);
      const v = Math.min(9, d * 1.4);
      vx = d > 0.01 ? (dx / d) * v : 0;
      vz = d > 0.01 ? (dz / d) * v : 0;
      if (d < 0.6) goalY = this.home.y;
    } else {
      this.height = clamp(this.height + climb * dt * 5, DRONE_MIN, DRONE_MAX);
      goalY = ground + this.height;
    }
    this.vel.x = damp(this.vel.x, vx, 2.6, dt);
    this.vel.z = damp(this.vel.z, vz, 2.6, dt);
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    const r = Math.hypot(this.pos.x, this.pos.z), max = this.radius - 1;
    if (r > max && !this.returning) { this.pos.x *= max / r; this.pos.z *= max / r; }
    this.pos.y += clamp((goalY - this.pos.y) * 1.6, -3.4, 5) * dt;
    if (this.returning && this.pos.y - this.home.y < 0.06) { this.flying = false; this.returning = false; this.park(); return; }
    // Leans into its own speed and into the wind
    const lx = this.vel.x + windX * 0.35, lz = this.vel.z + windZ * 0.35;
    const fwd = -s * lx - c * lz, side = c * lx - s * lz;
    this.root.position.copy(this.pos);
    this.root.position.y += Math.sin(time * 2.3) * 0.03;
    this.root.rotation.set(-fwd * 0.045, this.yaw, -side * 0.045, 'YXZ');
    for (const [i, o] of this.rotors.entries()) o.rotation.y = time * (58 + i * 3) * (i % 2 ? 1 : -1);
  }

  /** Adds the ground under the drone to the photo map. Returns true when something new was photographed. */
  public survey(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: Array<THREE.Object3D | null | undefined>): boolean {
    // One photo at a time, so a phone never drops frames over it
    if (!this.flying || this.pos.y - this.home.y < 8 || ++this.wait < 9) return false;
    const T = this.tile, n = MAP_TILES;
    const ti = Math.floor((this.pos.x + this.radius) / T), tj = Math.floor((this.pos.z + this.radius) / T);
    for (let r = 0; r <= 1; r++) for (let i = ti - r; i <= ti + r; i++) for (let j = tj - r; j <= tj + r; j++) {
      if (i < 0 || j < 0 || i >= n || j >= n || this.seen[j * n + i]) continue;
      const cx = -this.radius + (i + 0.5) * T, cz = -this.radius + (j + 0.5) * T;
      if (Math.hypot(cx - this.pos.x, cz - this.pos.z) > this.height * 0.62) continue;
      this.wait = 0;
      this.shoot(renderer, scene, [...hide, this.crew], i, j, cx, cz);
      return true;
    }
    return false;
  }

  private shoot(renderer: THREE.WebGLRenderer, scene: THREE.Scene, hide: Array<THREE.Object3D | null | undefined>, i: number, j: number, cx: number, cz: number): void {
    // Drifting dust is not ground: keep it out of the map
    scene.traverse((o) => { if ((o as THREE.Sprite).isSprite && o.visible) hide.push(o); });
    const was = hide.map((o) => o?.visible ?? false), fog = scene.fog as THREE.FogExp2, density = fog.density, shadows = renderer.shadowMap.needsUpdate;
    hide.forEach((o) => { if (o) o.visible = false; });
    this.root.visible = false;
    fog.density = 0;
    this.cam.position.set(cx, 60, cz);
    this.cam.lookAt(cx, 0, cz);
    this.cam.updateMatrixWorld();
    const prev = renderer.getRenderTarget();
    renderer.setRenderTarget(this.target);
    renderer.render(scene, this.cam);
    const N = this.px, buf = new Uint8Array(N * N * 4);
    renderer.readRenderTargetPixels(this.target, 0, 0, N, N, buf);
    renderer.setRenderTarget(prev);
    renderer.shadowMap.needsUpdate = shadows;
    fog.density = density;
    this.root.visible = true;
    hide.forEach((o, k) => { if (o) o.visible = was[k]; });
    // Linear light to screen, with the exposure a survey camera would choose
    let sum = 0;
    for (let k = 0; k < buf.length; k += 4) sum += buf[k] + buf[k + 1] + buf[k + 2];
    // One exposure for the whole map, so its photos match at the seams
    this.gain ??= clamp(0.23 / Math.max(0.004, sum / (N * N * 3 * 255)), 0.5, 9);
    const gain = this.gain;
    const ctx = this.photo.getContext('2d')!, img = ctx.createImageData(N, N);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const a = ((N - 1 - y) * N + x) * 4, b = (y * N + x) * 4;
      for (let k = 0; k < 3; k++) img.data[b + k] = Math.pow(Math.min(1, (buf[a + k] / 255) * gain), 1 / 2.2) * 255;
      img.data[b + 3] = 255;
    }
    ctx.putImageData(img, i * N, j * N);
    this.seen[j * MAP_TILES + i] = true;
    this.photoVersion++;
  }

  /** Photo map as an image address, rebuilt only when it has changed. */
  public photoUrl(): string | null {
    if (!this.photoVersion) return null;
    if (this.urlVersion !== this.photoVersion) {
      this.url = this.photo.toDataURL('image/png');
      this.urlVersion = this.photoVersion;
    }
    return this.url;
  }

  public hasSeen(x: number, z: number): boolean {
    const n = MAP_TILES, i = Math.floor((x + this.radius) / this.tile), j = Math.floor((z + this.radius) / this.tile);
    return i >= 0 && j >= 0 && i < n && j < n && this.seen[j * n + i];
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
