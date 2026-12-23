import * as THREE from 'three';
import { Actor, ArmGoal } from './actor';
import { WorkArea } from './ops';
import { SolidField } from './solids';
import { Language } from './types';

/** The officer in charge, the sector board beside them, and the camera work while they give the orders. */

const { clamp, lerp, damp } = THREE.MathUtils;
export type Shot = 'site' | 'wide' | 'ots' | 'close' | 'board' | 'you' | 'two' | 'dog';
export type Gesture = 'rest' | 'open' | 'point' | 'greet' | 'warn';

const BW = 1.3, BH = 0.98, BY = 1.42;
const v = () => new THREE.Vector3();
const _a = v(), _b = v(), _c = v(), _p = v();

export class CommandPost {
  public readonly root = new THREE.Group();
  public readonly officer: Actor;
  /** Where the handler stands to receive the orders. */
  public readonly spot = v();
  public readonly at = v();
  public readonly camera = new THREE.PerspectiveCamera(36, 1, 0.05, 300);
  public readonly posts: Array<[number, number, number]> = [];
  private readonly u = v();
  private readonly s = v();
  private readonly boardAt = v();
  private readonly boardYaw: number;
  private readonly own: Array<{ dispose: () => void }> = [];
  private readonly canvas = document.createElement('canvas');
  private readonly tex: THREE.CanvasTexture;
  private readonly R: ArmGoal = { at: v(), shape: 'open', dir: v(), palm: v() };
  private readonly L: ArmGoal = { at: v(), shape: 'fist', dir: v(), palm: v() };
  private shot: Shot = 'wide';
  private shotT = 0;
  private gesture: Gesture = 'rest';
  private gestureT = 0;
  private readonly pointAt = v();
  private boardSide = 1;
  private readonly aim = v();
  private lookBoard = 0;
  private twoSide = 0;

  constructor(private readonly field: SolidField, start: THREE.Vector3, near: THREE.Vector3 | null, private readonly taken: Array<[number, number]>, private readonly radius: number, detail: number, anisotropy: number, skin: number) {
    this.place(start, near, taken);
    const g = Math.atan2(this.spot.x - this.at.x, this.spot.z - this.at.z);
    this.officer = new Actor('COMANDO', 0xf1f1ec, 0xf8fafc, skin, false, detail, this.own);
    this.officer.place(this.at.x, this.at.y, this.at.z, g, (x, z, y) => field.floor(x, z, y, 0.5));
    this.root.add(this.officer.group);

    // Whiteboard on an easel, turned a little toward whoever listens
    this.boardYaw = Math.atan2(this.spot.x + this.u.x * 0.6 - this.boardAt.x, this.spot.z + this.u.z * 0.6 - this.boardAt.z);
    const b = new THREE.Group();
    b.position.copy(this.boardAt);
    b.rotation.y = this.boardYaw;
    this.canvas.width = 1024;
    this.canvas.height = 772;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
    const sheet = new THREE.MeshStandardMaterial({ map: this.tex, roughness: 0.34 }), alu = new THREE.MeshStandardMaterial({ color: 0xa9afb4, roughness: 0.35, metalness: 0.8 });
    const face = new THREE.PlaneGeometry(BW, BH), back = new THREE.BoxGeometry(BW + 0.05, BH + 0.05, 0.022), leg = new THREE.CylinderGeometry(0.014, 0.014, 2.0, 10), tray = new THREE.BoxGeometry(BW * 0.7, 0.02, 0.06);
    this.own.push(this.tex, sheet, alu, face, back, leg, tray);
    const tilt = new THREE.Group();
    tilt.position.y = BY;
    tilt.rotation.x = -0.09;
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, to: THREE.Object3D = tilt) => {
      const o = new THREE.Mesh(geo, m);
      o.position.set(x, y, z);
      o.castShadow = o.receiveShadow = true;
      to.add(o);
      return o;
    };
    add(back, alu, 0, 0, -0.013);
    add(face, sheet, 0, 0, 0.001).castShadow = false;
    add(tray, alu, 0, -BH / 2 - 0.02, 0.03);
    for (const x of [-0.5, 0.5]) add(leg, alu, x, 0.98, -0.06, b).rotation.x = -0.09;
    add(leg, alu, 0, 0.96, -0.42, b).rotation.x = 0.36;
    b.add(tilt);
    this.root.add(b);
    this.posts.push([this.at.x, this.at.z, 0.26], [this.boardAt.x, this.boardAt.z, 0.3]);
    for (const k of [-0.5, 0.5]) this.posts.push([this.boardAt.x + Math.cos(this.boardYaw) * k, this.boardAt.z - Math.sin(this.boardYaw) * k, 0.2]);
  }

  /** Looks for level, open ground near the command tent where two people, a board and a dog fit. */
  private place(start: THREE.Vector3, near: THREE.Vector3 | null, taken: Array<[number, number]>): void {
    const f = this.field, ok = (x: number, z: number, y: number, r = 0.35) => {
      const q = f.floor(x, z, y, 0.5);
      return Math.abs(q - y) < 0.35 && Math.hypot(x, z) < this.radius - 1 && [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]].every(([a, b]) => f.personFits(x + a, z + b, f.floor(x + a, z + b, q, 0.4), 1.9)) && taken.every(([a, b]) => Math.hypot(a - x, b - z) > r + 0.3);
    };
    let best = -Infinity;
    for (let d = 4.6; d <= 9; d += 0.8) for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, x = start.x + Math.sin(a) * d, z = start.z + Math.cos(a) * d, y = f.floor(x, z, start.y, 1.2);
      const ux = -Math.sin(a), uz = -Math.cos(a);
      for (const sb of [1, -1]) {
        const sx = -uz * sb, sz = ux * sb; // towards the board
        const P = (fwd: number, side: number): [number, number] => [x + ux * fwd + sx * side, z + uz * fwd + sz * side];
        let score = 0;
        if (!ok(x, z, y)) continue;
        const list: Array<[number, number, number, number]> = [[...P(1.75, 0), 0.3, 6], [...P(-0.12, 1.16), 0.55, 6], [...P(2.6, -0.8), 0.3, 2], [...P(2.6, 0.8), 0.3, 2], [...P(3.3, 0), 0.2, 1], [...P(0.9, -2.6), 0.2, 2], [...P(-0.2, -0.9), 0.2, 1]];
        for (const [px, pz, r, w] of list) score += ok(px, pz, y, r) ? w : -w * 1.5;
        if (near) score -= Math.hypot(near.x - x, near.z - z) * 0.5;
        score -= Math.abs(y - start.y) * 2 + d * 0.12;
        if (score > best) {
          best = score;
          this.at.set(x, y, z);
          this.u.set(ux, 0, uz);
          this.s.set(sx, 0, sz);
          this.boardSide = sb;
          const [hx, hz] = P(1.75, 0), [bx, bz] = P(-0.12, 1.16);
          this.spot.set(hx, f.floor(hx, hz, y, 0.5), hz);
          this.boardAt.set(bx, f.floor(bx, bz, y, 0.5), bz);
        }
      }
    }
    if (best === -Infinity) {
      this.at.set(start.x, start.y, start.z - 4);
      this.u.set(0, 0, 1);
      this.s.set(-1, 0, 0);
      this.spot.copy(start).z -= 2.2;
      this.boardAt.copy(this.at).x -= 1.35;
    }
  }

  /** Sector plan drawn with markers; redrawn when an area changes. */
  public draw(areas: WorkArea[], current: string | null, base: [number, number], windToRad: number, lang: Language, title: string): void {
    const g = this.canvas.getContext('2d')!, W = 1024, H = 772;
    g.fillStyle = '#eef0ee';
    g.fillRect(0, 0, W, H);
    let k = 7;
    const r = () => { k = (k * 16807) % 2147483647; return k / 2147483647; };
    for (let i = 0; i < 26; i++) { g.fillStyle = `rgba(70,80,90,${0.012 + r() * 0.02})`; g.fillRect(r() * W, r() * H, 60 + r() * 260, 10 + r() * 34); }
    const F = (px: number, w = 600) => `${w} ${px}px "Barlow Condensed", "Arial Narrow", Arial, sans-serif`;
    const cx = 372, cy = 412, R = 318, span = Math.min(this.radius, Math.max(...areas.map((a) => Math.hypot(a.x, a.z) + a.r), Math.hypot(base[0], base[1])) + 1.5), q = R / span, X = (x: number) => cx + x * q, Y = (z: number) => cy + z * q;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    // A marker line is never quite straight
    const ring = (x: number, y: number, rad: number, col: string, w: number, from = 0) => {
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      for (let i = 0; i <= 40; i++) { const a = from + (i / 40) * (Math.PI * 2 + 0.12), d = rad + Math.sin(a * 3 + rad) * 1.6; g[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * d, y + Math.sin(a) * d); }
      g.stroke();
    };
    g.fillStyle = '#1c2733';
    g.textBaseline = 'alphabetic';
    g.font = F(46, 700);
    g.fillText(title.length > 36 ? `${title.slice(0, 35)}…` : title, 34, 58);
    ring(cx, cy, R, '#5b6670', 3);
    for (const a of areas) {
      const now = a.code === current, done = a.state === 'worked', x = X(a.x), y = Y(a.z), col = done ? (a.result === 'found' ? '#0b7a43' : '#5b6670') : now ? '#c81e1e' : '#1d4ed8';
      ring(x, y, a.r * q, col, now ? 7 : 4, a.x);
      g.fillStyle = col;
      g.textAlign = 'center';
      g.font = F(44, 700);
      g.fillText(a.code, x, y + 6);
      g.font = F(26);
      g.fillText(done ? (a.result === 'found' ? 'V' : '0') : `(${a.orders.category})`, x, y + 36);
      if (done) { g.lineWidth = 5; g.beginPath(); g.moveTo(x - a.r * q * 0.75, y + 14); g.lineTo(x + a.r * q * 0.75, y - 14); g.stroke(); }
    }
    g.fillStyle = '#0b5f8a';
    g.fillRect(X(base[0]) - 26, Y(base[1]) - 18, 52, 36);
    g.fillStyle = '#fff';
    g.font = F(28, 700);
    g.fillText(lang === 'es' ? 'PC' : 'CP', X(base[0]), Y(base[1]) + 10);
    const arrow = (x: number, y: number, a: number, len: number, col: string, w: number) => {
      g.save();
      g.translate(x, y);
      g.rotate(a);
      g.strokeStyle = col;
      g.lineWidth = w;
      g.beginPath();
      g.moveTo(0, len); g.lineTo(0, -len); g.moveTo(-len * 0.4, -len * 0.45); g.lineTo(0, -len); g.lineTo(len * 0.4, -len * 0.45);
      g.stroke();
      g.restore();
    };
    arrow(700, 140, 0, 30, '#1c2733', 6);
    g.fillStyle = '#1c2733';
    g.font = F(34, 700);
    g.fillText('N', 700, 212);
    arrow(716, 640, windToRad, 40, '#0b5f8a', 7);
    g.font = F(28);
    g.fillStyle = '#0b5f8a';
    g.fillText(lang === 'es' ? 'viento' : 'wind', 716, 720);
    // Assignments column
    g.textAlign = 'left';
    areas.forEach((a, i) => {
      const y = 330 + i * 62, done = a.state === 'worked';
      g.fillStyle = done ? '#5b6670' : a.code === current ? '#c81e1e' : '#1c2733';
      g.font = F(32, 700);
      g.fillText(a.code, 772, y);
      g.font = F(30);
      g.fillText(done ? (a.result === 'found' ? (lang === 'es' ? '1 persona' : '1 person') : lang === 'es' ? 'sin personas' : 'nobody') : a.code === current ? 'K9' : (lang === 'es' ? 'en espera' : 'waiting'), 836, y);
    });
    g.fillStyle = '#1c2733';
    g.font = F(30, 700);
    g.fillText(lang === 'es' ? 'Señales' : 'Signals', 772, 118);
    g.font = F(28);
    g.fillText(lang === 'es' ? '1 largo: silencio' : '1 long: quiet', 772, 156);
    g.fillText(lang === 'es' ? '3 cortos: evacuar' : '3 short: evacuate', 772, 192);
    g.fillRect(772, 250, 210, 3);
    this.tex.needsUpdate = true;
    this.mapTo = (x, z) => [(X(x) / W - 0.5) * BW, (0.5 - Y(z) / H) * BH];
  }

  private mapTo: (x: number, z: number) => [number, number] = () => [0, 0];

  /** A spot of the drawing, in the world. */
  private onBoard(lx: number, ly: number, out: THREE.Vector3, off = 0.04): THREE.Vector3 {
    const c = Math.cos(this.boardYaw), n = Math.sin(this.boardYaw);
    return out.set(this.boardAt.x + c * lx + n * off, this.boardAt.y + BY + ly, this.boardAt.z - n * lx + c * off);
  }

  public cut(shot: Shot): void { if (shot !== this.shot) { this.shot = shot; this.shotT = 0; } }

  public say(g: Gesture, area?: WorkArea): void {
    this.gesture = g;
    this.gestureT = 0;
    if (area) { const [x, y] = this.mapTo(area.x, area.z); this.onBoard(x, y, this.pointAt); }
  }

  public updateOfficer(dt: number, time: number, talk: number, handlerEye: THREE.Vector3, dog: THREE.Vector3, busy: boolean): void {
    this.gestureT += dt;
    const o = this.officer, t = this.gestureT, fx = this.u.x, fz = this.u.z, rx = -fz, rz = fx;
    let right: ArmGoal | null = null, left: ArmGoal | null = null, look: THREE.Vector3 = handlerEye;
    const side = (p: THREE.Vector3, r: number, up: number, a: number) => p.set(this.at.x + rx * r + fx * a, this.at.y + up, this.at.z + rz * r + fz * a);
    // The hand on the board's side does the pointing
    const boardRight = this.s.x * rx + this.s.z * rz > 0;
    const main = this.R, rest = this.L;
    let yaw = Math.atan2(fx, fz);
    const g = busy ? this.gesture : Math.sin(time * 0.21) > 0.4 ? 'point' : 'rest';
    if (g === 'point') {
      const tap = busy ? Math.max(0, Math.sin(t * 5)) * 0.03 * (t < 2.6 ? 1 : 0.2) : 0;
      const shoulder = side(_a, boardRight ? 0.19 : -0.19, 1.4, 0);
      if (!busy) this.onBoard(-0.35, 0, this.pointAt);
      _b.copy(this.pointAt).sub(shoulder);
      const d = _b.length();
      _b.normalize();
      main.at.copy(shoulder).addScaledVector(_b, Math.min(0.53, d - 0.17) - tap);
      main.shape = 'point';
      main.dir!.copy(_b);
      main.palm!.set(0, -1, 0);
      yaw += (boardRight ? -1 : 1) * 0.5;
      this.lookBoard = damp(this.lookBoard, !busy || t < 1.6 || Math.sin(t * 1.1) > 0.55 ? 1 : 0, 8, dt);
      if (this.lookBoard > 0.5) look = this.pointAt;
    } else if (g === 'open' || g === 'greet' || g === 'warn') {
      const beat = Math.sin(t * 2.7) * 0.05 * Math.max(0.2, talk), up = g === 'warn' ? 1.34 : 1.12;
      side(main.at, boardRight ? 0.2 : -0.2, up + beat, 0.33);
      main.shape = 'open';
      main.dir!.set(fx * (g === 'warn' ? 0.2 : 0.9), g === 'warn' ? 1 : 0.3, fz * (g === 'warn' ? 0.2 : 0.9));
      if (g === 'warn') main.palm!.set(fx, 0, fz); else main.palm!.set((boardRight ? -rx : rx) * 0.6, 0.8, (boardRight ? -rz : rz) * 0.6);
      if (g === 'greet' && t > 1.2 && t < 2.6) look = _c.copy(dog).setY(dog.y + 0.5);
    }
    if (g !== 'rest') { if (boardRight) right = main; else left = main; }
    // The other hand rests on the belt
    side(rest.at, boardRight ? -0.235 : 0.235, 1.0, 0.03);
    const io = boardRight ? 1 : -1;
    rest.dir!.set(rx * io * 0.7 + fx * 0.4, -0.5, rz * io * 0.7 + fz * 0.4);
    rest.palm!.set(rx * io, 0, rz * io);
    if (boardRight) left = rest; else right = rest;
    o.act(dt, {
      x: this.at.x, y: this.at.y, z: this.at.z, yaw, vx: 0, vz: 0, ground: (x, z, y) => this.field.floor(x, z, y, 0.5), look, stance: 'stand', right, left, talk, busy: true,
    }, time);
    if (g === 'greet' && t < 1) o.nod(Math.sin(t * Math.PI) * 0.18);
  }

  /** Pulls the camera forward along its line when something stands in the way. */
  private clear(from: THREE.Vector3, to: THREE.Vector3): void {
    const L = from.distanceTo(to), n = Math.ceil(L / 0.12), low = Math.min(from.y, to.y) < this.at.y + 1.95;
    for (let i = 3; i <= n; i++) {
      _p.copy(from).lerp(to, i / n);
      if (this.field.solid(_p.x, _p.z, _p.y - 0.12, _p.y + 0.12) || _p.y < this.field.floor(_p.x, _p.z, _p.y, 0.1) + 0.2 || (low && this.taken.some(([x, z]) => Math.hypot(x - _p.x, z - _p.z) < 0.5))) { to.copy(from).lerp(_p, Math.max(0.3, (i - 1.5) / i)); return; }
    }
  }

  public updateCamera(dt: number, time: number, handler: THREE.Vector3, dog: THREE.Vector3, sector: THREE.Vector3, aspect: number): void {
    this.shotT += dt;
    const cam = this.camera, tall = aspect < 0.8, C = this.at, H = handler, u = this.u, s = this.s, y = C.y, push = Math.min(1, this.shotT / 9);
    let fov = 36;
    const pos = _a, look = _b, focus = _c;
    const M = (base: THREE.Vector3, along: number, sideways: number, h: number) => pos.set(base.x + u.x * along + s.x * sideways, h, base.z + u.z * along + s.z * sideways);
    const shot = tall && this.shot === 'two' ? 'wide' : this.shot;
    switch (shot) {
      case 'site': {
        // High over the base, looking across the sector
        const bx = H.x - sector.x, bz = H.z - sector.z, d = Math.hypot(bx, bz) || 1;
        pos.set(H.x + (bx / d) * (3.4 - push * 1.4), y + 6.2 - push * 1.2, H.z + (bz / d) * (3.4 - push * 1.4));
        look.set(lerp(H.x, sector.x, 0.75), y + 0.6, lerp(H.z, sector.z, 0.75));
        focus.set(H.x, y + 4, H.z);
        fov = 48;
        break;
      }
      case 'wide':
        M(H, (tall ? 3.2 : 2.9) - push * 0.4, tall ? -0.95 : -1.25, y + 1.75);
        look.set((C.x + this.boardAt.x) / 2, y + 1.25, (C.z + this.boardAt.z) / 2);
        focus.set(H.x, y + 1.5, H.z);
        fov = 42;
        break;
      case 'ots':
        M(H, (tall ? 1.35 : 1.02) - push * 0.1, tall ? -0.42 : -0.78, y + 1.66);
        look.set(C.x + s.x * 0.22, y + 1.4, C.z + s.z * 0.22);
        focus.copy(C).setY(y + 1.6);
        fov = 38;
        break;
      case 'close':
        M(C, 1.42 - push * 0.14, -0.46, y + 1.6);
        look.set(C.x + s.x * 0.1, y + 1.5, C.z + s.z * 0.1);
        focus.copy(C).setY(y + 1.5);
        fov = 32;
        break;
      case 'board':
        M(C, 1.55 - push * 0.2, 0.5, y + 1.62);
        look.set(lerp(C.x, this.boardAt.x, 0.72), y + 1.4, lerp(C.z, this.boardAt.z, 0.72));
        focus.copy(look);
        fov = 42;
        break;
      case 'you':
        M(H, -1.3 + push * 0.1, 0.55, y + 1.58);
        look.set(H.x, y + 1.48, H.z);
        focus.copy(H).setY(y + 1.5);
        fov = 33;
        break;
      case 'two':
        if (this.twoSide === 0) {
          // From whichever side nobody stands in the way
          const room = [-1, 1].map((k) => { _c.set((C.x + H.x) / 2, y + 1.4, (C.z + H.z) / 2); pos.copy(_c).addScaledVector(s, 2.75 * k); this.clear(_c, pos); return _c.distanceTo(pos); });
          this.twoSide = room[1] > room[0] + 0.5 ? 1 : -1;
        }
        pos.set((C.x + H.x) / 2 + s.x * this.twoSide * (2.75 - push * 0.25), y + 1.42, (C.z + H.z) / 2 + s.z * this.twoSide * (2.75 - push * 0.25));
        look.set((C.x + H.x) / 2, y + 1.12, (C.z + H.z) / 2);
        focus.copy(look).setY(y + 1.4);
        fov = 40;
        break;
      case 'dog':
        _p.set(C.x - dog.x, 0, C.z - dog.z).normalize();
        pos.set(dog.x + _p.x * 1.35 - s.x * 0.55, dog.y + 0.62, dog.z + _p.z * 1.35 - s.z * 0.55);
        look.copy(dog).setY(dog.y + 0.55);
        focus.copy(dog).setY(dog.y + 0.6);
        fov = 38;
        break;
    }
    this.clear(focus, pos);
    // Subtitles take the lower third, so faces sit a little high; hands are never perfectly still
    const f = tall ? Math.min(66, fov * 1.5) : fov;
    if (cam.aspect !== aspect || Math.abs(cam.fov - f) > 0.01) { cam.aspect = aspect; cam.fov = f; cam.updateProjectionMatrix(); }
    look.y -= tall ? 0.16 : 0.09;
    look.x += Math.sin(time * 0.7) * 0.008;
    look.y += Math.sin(time * 0.9 + 1) * 0.007;
    if (this.shotT <= dt * 1.01) this.aim.copy(look); else this.aim.lerp(look, 1 - Math.exp(-6 * dt));
    cam.position.copy(pos);
    cam.lookAt(this.aim);
    cam.updateMatrixWorld();
    void clamp;
    void this.boardSide;
  }

  public dispose(): void { for (const o of this.own) o.dispose(); }
}
