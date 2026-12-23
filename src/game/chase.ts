import * as THREE from 'three';
import { SolidField } from './solids';

/** Camera beside the handler: over one shoulder, never inside a wall, and always leaving the dog in sight. */

const { damp, lerp, clamp } = THREE.MathUtils;
const _from = new THREE.Vector3(), _to = new THREE.Vector3(), _p = new THREE.Vector3(), _look = new THREE.Vector3(), _d = new THREE.Vector3();

export interface ChaseInput {
  pos: THREE.Vector3;
  eye: number;
  yaw: number; pitch: number;
  dog: THREE.Vector3;
  field: SolidField;
  /** People and gear the camera must not sit inside: x, z, radius. */
  bodies: Array<[number, number, number]>;
  /** 0 to 1: how much the camera swings round to show hands at work with the dog. */
  close: number;
  /** Side the dog sits on while the hands work: 1 = left of the handler. */
  dogSide: number;
  aspect: number;
}

export class ChaseCamera {
  public readonly camera = new THREE.PerspectiveCamera(52, 1, 0.06, 260);
  /** 1 = over the right shoulder. */
  private side = 1;
  private sideNow = 1;
  private hold = 0;
  private dist = 2.6;
  private up = 0;
  private upWant = 0;
  private look = 0;
  /** How far round the camera swings for the hands at work; rubble decides. */
  private closing = false;
  private turn = 1.3;
  private turnWant = 1.3;
  private ready = false;
  private readonly at = new THREE.Vector3();
  private readonly aim = new THREE.Vector3();

  public reset(): void { this.ready = false; }
  public get distance(): number { return this.dist; }

  /** Free distance along a segment before something solid, in metres. */
  private free(f: SolidField, a: THREE.Vector3, b: THREE.Vector3, bodies: ChaseInput['bodies']): number {
    const L = a.distanceTo(b), n = Math.max(3, Math.ceil(L / 0.12));
    for (let i = 1; i <= n; i++) {
      _p.copy(a).lerp(b, i / n);
      const r = 0.16;
      const hit = f.solid(_p.x, _p.z, _p.y - 0.18, _p.y + 0.18) || f.solid(_p.x + r, _p.z, _p.y - 0.1, _p.y + 0.1) || f.solid(_p.x - r, _p.z, _p.y - 0.1, _p.y + 0.1)
        || f.solid(_p.x, _p.z + r, _p.y - 0.1, _p.y + 0.1) || f.solid(_p.x, _p.z - r, _p.y - 0.1, _p.y + 0.1)
        || _p.y < f.floor(_p.x, _p.z, _p.y, 0.1) + 0.22 || bodies.some(([x, z, q]) => _p.y < f.floor(x, z, a.y, 0.5) + 1.9 && Math.hypot(x - _p.x, z - _p.z) < q + 0.12);
      if (hit) return (L * (i - 1)) / n;
    }
    return L;
  }

  public update(dt: number, s: ChaseInput): void {
    const cam = this.camera, tall = s.aspect < 0.8;
    const fov = tall ? 64 : 50;
    if (cam.aspect !== s.aspect || cam.fov !== fov) { cam.aspect = s.aspect; cam.fov = fov; cam.updateProjectionMatrix(); }
    const c = s.close, yaw = s.yaw, sn = Math.sin(yaw), cs = Math.cos(yaw);
    // Dog behind the handler's own body: move to the other shoulder
    this.hold = Math.max(0, this.hold - dt);
    if (this.ready && this.hold <= 0) {
      const ax = s.pos.x - cam.position.x, az = s.pos.z - cam.position.z, bx = s.dog.x - cam.position.x, bz = s.dog.z - cam.position.z;
      const da = Math.hypot(ax, az), db = Math.hypot(bx, bz);
      const cross = (ax * bz - az * bx) / Math.max(0.1, db);
      if (db > da && db < 16 && ax * bx + az * bz > 0 && Math.abs(cross) < 0.34) { this.side = -this.side; this.hold = 1.6; }
    }
    // With the dog at heel, stand on its side so that both are in the picture
    const hx = s.dog.x - s.pos.x, hz = s.dog.z - s.pos.z, lateral = hx * cs - hz * sn;
    if (this.hold <= 0 && Math.hypot(hx, hz) < 3.2 && Math.abs(lateral) > 0.45 && Math.sign(lateral) !== this.side) { this.side = Math.sign(lateral); this.hold = 1.6; if (!this.ready) this.sideNow = this.side; }
    // Hands at work are seen from the dog's side, a little ahead
    const wantSide = c > 0.3 ? -s.dogSide : this.side;
    this.sideNow = this.ready ? damp(this.sideNow, wantSide, 4.2, dt) : wantSide;
    const pitch = clamp(s.pitch, -1.1, 0.55) * (1 - c * 0.7);
    const reach = lerp(tall ? 2.6 : 2.4, tall ? 2.4 : 2.1, c), y0 = lerp(s.eye - 0.1, 0.86, c);
    /** Lays the arm of the camera out for one shoulder and height; returns how far back it can go. */
    const lay = (side: number, up: number): number => {
      const a = yaw + lerp(tall ? 0.14 : 0.42, this.turn, c) * side, fx = -Math.sin(a), fz = -Math.cos(a), off = lerp(tall ? 0.3 : 0.62, 0.1, c) * side;
      _from.set(s.pos.x, s.pos.y + Math.min(s.eye, y0 + 0.1), s.pos.z);
      // First out to the shoulder, then back
      _to.set(_from.x + cs * off, _from.y + 0.12, _from.z - sn * off);
      const out = this.free(s.field, _from, _to, []), L0 = Math.max(0.01, _from.distanceTo(_to));
      _from.lerp(_to, clamp(out / L0, 0, 1) * 0.98);
      const p2 = pitch - up * 0.75;
      _to.set(_from.x - fx * Math.cos(p2) * reach, _from.y + Math.sin(-p2) * reach + lerp(0.1, 0.28, c), _from.z - fz * Math.cos(p2) * reach);
      return this.free(s.field, _from, _to, s.bodies);
    };
    // Walls close behind: over the other shoulder, or from higher up
    let room = lay(this.sideNow, this.up);
    this.look -= dt;
    if (this.look <= 0 && c < 0.3) {
      this.look = 0.25;
      if (room < 1.5) {
        let best = room + 0.5, side = this.side, up = this.up;
        for (const [q, u] of [[this.side, 0], [-this.side, 0], [this.side, 1], [-this.side, 1]]) { const k = lay(q, u) - u * 0.25; if (k > best) { best = k; side = q; up = u; } }
        if (side !== this.side) this.hold = 2;
        this.side = side;
        this.upWant = up;
      } else if (this.upWant > 0 && lay(this.sideNow, 0) > 1.9) this.upWant = 0;
    }
    if (c >= 0.02 && !this.closing) this.look = 0;
    this.closing = c >= 0.02;
    if (this.look <= 0 && c >= 0.02 && (c >= 0.3 || room < 1.5 || this.look === 0)) {
      this.look = 0.3;
      let best = -1; const keep = this.turn;
      for (const [k, u] of [[1.3, 0], [0.8, 0], [-1.3, 0], [-0.8, 0], [0.4, 0], [0.8, 1], [-0.8, 1], [0, 1]]) {
        this.turn = k;
        const q = Math.min(1.7, lay(this.sideNow, u)) - u * 0.2 - Math.abs(k - 1.3) * 0.06 + (k === this.turnWant ? 0.15 : 0);
        if (q > best) { best = q; this.turnWant = k; this.upWant = u; }
      }
      this.turn = keep;
    }
    this.turn = c < 0.05 ? this.turnWant : damp(this.turn, this.turnWant, 5, dt);
    this.up = damp(this.up, this.upWant, 3, dt);
    room = lay(this.sideNow, this.up);
    const full = _from.distanceTo(_to);
    const want = clamp(room - 0.06, 0.25, full);
    this.dist = !this.ready ? want : want < this.dist ? damp(this.dist, want, 26, dt) : damp(this.dist, want, 3.2, dt);
    this.dist = Math.min(this.dist, want + 0.04);
    _d.copy(_to).sub(_from).normalize();
    this.at.copy(_from).addScaledVector(_d, this.dist);
    // Looks where the player looks; while the hands work, at the hands
    _look.set(_from.x - Math.sin(yaw) * Math.cos(pitch) * 6, _from.y + Math.sin(pitch) * 6 + 0.02, _from.z - Math.cos(yaw) * Math.cos(pitch) * 6);
    if (c > 0.001) _look.lerp(_p.set((s.pos.x + s.dog.x) / 2, s.pos.y + 0.6, (s.pos.z + s.dog.z) / 2), Math.min(1, c * 1.1));
    if (!this.ready) { cam.position.copy(this.at); this.aim.copy(_look); this.ready = true; }
    const k = 1 - Math.exp(-(want < full - 0.1 ? 22 : 13) * dt);
    cam.position.lerp(this.at, k);
    this.aim.lerp(_look, 1 - Math.exp(-16 * dt));
    // Smoothing must not carry it through a corner
    const slip = this.free(s.field, _from, cam.position, []);
    if (slip < _from.distanceTo(cam.position) - 0.02) cam.position.sub(_from).setLength(Math.max(0.2, slip - 0.04)).add(_from);
    cam.lookAt(this.aim);
    cam.updateMatrixWorld();
  }
}
