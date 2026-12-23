import * as THREE from 'three';
import { applyPacked, createNaturalSurface } from './surfaces';
import { WorkArea } from './ops';
import { SolidField } from './solids';
import { drawWorksiteBox } from './textures';

/** One staked plywood board per work area, painted with the INSARAG worksite box and updated as the work moves on. */
export class AreaBoards {
  public readonly root = new THREE.Group();
  /** Stakes, so that nobody walks through them. */
  public readonly posts: Array<[number, number, number]> = [];
  private readonly sheets: Array<{ canvas: HTMLCanvasElement; tex: THREE.CanvasTexture }> = [];
  private readonly disposables: Array<{ dispose: () => void }> = [];

  public static today(): string {
    const d = new Date();
    return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`;
  }

  constructor(areas: WorkArea[], base: [number, number], field: SolidField, private readonly team: string, anisotropy: number) {
    const grain = createNaturalSurface('madera', anisotropy);
    const dressed = (hex: number): THREE.MeshStandardMaterial => applyPacked(new THREE.MeshStandardMaterial({ color: new THREE.Color(hex).multiplyScalar(2), roughness: 1 }), grain, 0.9);
    const boardGeo = new THREE.BoxGeometry(0.72, 0.72, 0.018);
    const sheetGeo = new THREE.PlaneGeometry(0.7, 0.7);
    const postGeo = new THREE.BoxGeometry(0.055, 1.62, 0.04);
    const wood = dressed(0xb29468);
    const ply = new THREE.MeshStandardMaterial({ color: 0xcfb78f, roughness: 0.88 });
    this.disposables.push(grain.map, grain.reliefMap, boardGeo, sheetGeo, postGeo, wood, ply);
    for (const a of areas) {
      // On the side people come from, where there is room to stand
      const to = Math.atan2(base[0] - a.x, base[1] - a.z);
      let at: THREE.Vector3 | null = null;
      for (const k of [0, 0.25, -0.25, 0.5, -0.5, 0.8, -0.8, 1.2, -1.2]) for (const r of [a.r * 0.82, a.r * 0.68, a.r * 0.95]) {
        if (at) continue;
        const x = a.x + Math.sin(to + k) * r, z = a.z + Math.cos(to + k) * r, y = field.floor(x, z, 0, 1.5);
        if (field.personFits(x, z, y, 1.8) && Math.abs(field.floor(x + 0.3, z, y, 0.4) - y) < 0.12 && Math.abs(field.floor(x - 0.3, z, y, 0.4) - y) < 0.12) at = new THREE.Vector3(x, y, z);
      }
      at ??= new THREE.Vector3(a.x + Math.sin(to) * a.r, field.floor(a.x + Math.sin(to) * a.r, a.z + Math.cos(to) * a.r, 0, 1.5), a.z + Math.cos(to) * a.r);
      const g = new THREE.Group();
      g.position.copy(at);
      g.rotation.set(0, Math.atan2(base[0] - at.x, base[1] - at.z), 0.03);
      const post = new THREE.Mesh(postGeo, wood);
      post.position.set(0, 0.6, -0.03);
      const board = new THREE.Mesh(boardGeo, ply);
      board.position.y = 1.12;
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 512;
      const tex = new THREE.CanvasTexture(canvas);
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
      const mat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 });
      const sheet = new THREE.Mesh(sheetGeo, mat);
      sheet.position.set(0, 1.12, 0.0105);
      post.castShadow = board.castShadow = true;
      board.receiveShadow = true;
      g.add(post, board, sheet);
      this.root.add(g);
      this.posts.push([at.x, at.z, 0.06]);
      this.sheets.push({ canvas, tex });
      this.disposables.push(tex, mat);
      this.update(this.sheets.length - 1, a, false);
    }
  }

  /** Assessed at level 2 before the dog arrives, level 3 once worked, struck through when nothing is left to do. */
  public update(i: number, a: WorkArea, closed: boolean): void {
    const s = this.sheets[i];
    if (!s) return;
    drawWorksiteBox(s.canvas, {
      code: a.code, team: this.team, levels: a.state === 'worked' ? ['ASR 2', 'ASR 3'] : ['ASR 2'], date: AreaBoards.today(), closed,
      note: a.state === 'worked' ? undefined : `(${a.orders.category})`,
    });
    s.tex.needsUpdate = true;
  }

  public dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
