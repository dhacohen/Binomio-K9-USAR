import { OPS } from './ops';
import * as THREE from 'three';
import {
  getDeploymentZones,
  PANORAMA_BY_ARCHETYPE,
  USAR_MEMBER_ROLES,
  USAR_TEAMS,
} from './data';
import {
  createBarrierTapeTexture,
  createChainLinkTexture,
  createDustPlumeTexture,
  createIcsBoardTexture,
  createSurfaceTextureSet,
} from './textures';
import { applyWorldSurface, createNaturalSurface } from './surfaces';
import { batchStatic, buildBoulderGeometry, buildCityBlocks, buildDebris, buildGrass, buildHeapGeometry, buildTrees, RubbleHeap, TreePlacement } from './scenery';
import { buildBackdrop, BackdropHandle } from './backdrop';
import { SolidField } from './solids';
import { ScenarioSpec, UsarTeamLevel, VictimSpec } from './types';
import { buildSurvivor, buildUsarTeamNpc, UsarNpcHandle } from './usarTeam';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface ObstacleCollider {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  humanOnly?: boolean;
}

export interface VictimWorldNode {
  spec: VictimSpec;
  markingCanvas: HTMLCanvasElement;
  markingTexture: THREE.CanvasTexture;
  markingMesh: THREE.Mesh;
  beaconLight: THREE.Mesh;
  beaconMat: THREE.MeshStandardMaterial;
  /** The person in the void, and the slabs over them when they cannot be seen. */
  trapped: THREE.Object3D | null;
  cover: THREE.Object3D | null;
  confirmed: boolean;
  marked: boolean;
  dismissed: boolean;
}

export interface BuiltWorld {
  group: THREE.Group;
  colliders: ObstacleCollider[];
  victimNodes: VictimWorldNode[];
  usarNpcs: UsarNpcHandle[];
  groundHeightAt: (x: number, z: number) => number;
  backdrop: BackdropHandle;
  /** Everything rigid that is drawn, for the dog and the handler alike. */
  solids: SolidField;
  dispose: () => void;
}

export interface WorldQuality {
  /** Relative amount of loose debris, grass and foliage. */
  density: number;
  terrainSegments: number;
}

function hashScenarioSeed(id: string): number {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) {
    h ^= id.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h % 2147483640) + 17;
}

/**
 * Deterministic heightfield for natural terrain undulations and outer perimeters.
 */
/** The surroundings rise only a little: enough to hide the map edge, low enough to leave sky and horizon in view. */
const rim = (edge: number, k: number, cap = 2.6): number => cap * (1 - Math.exp((-edge * edge * k) / cap));

export function makeGroundHeightFn(archetype: ScenarioSpec['visualArchetype']): (x: number, z: number) => number {
  return (x: number, z: number) => {
    const r = Math.hypot(x, z);
    if (archetype === 'training') {
      // Flat compacted gravel ACECC training compound transitioning softly to grassy earth berms outside
      const edge = Math.max(0, r - 27);
      return Math.sin(x * 0.08) * Math.cos(z * 0.08) * 0.06 + rim(edge, 0.015, 1.9);
    }
    if (archetype === 'urban') {
      // Nearly flat urban avenue transitioning to raised debris perimeter
      const rumble = Math.sin(x * 0.14) * Math.cos(z * 0.12) * 0.22;
      const edge = Math.max(0, r - 30);
      return rumble * Math.min(1, r / 12) + rim(edge, 0.012);
    }
    if (archetype === 'rural') {
      // Gentle dry hillside climbing toward -Z with enclosing ridge
      const slope = Math.max(-0.5, (-Math.max(z, -46) + 18) * 0.065);
      const wave = Math.sin(x * 0.11 + 0.4) * Math.cos(z * 0.13) * 0.45;
      const edge = Math.max(0, r - 28);
      return slope + wave + rim(edge, 0.018, 3);
    }
    // Alpine scree slope with natural mountain valley flanks
    const slope = Math.max(-0.4, (-Math.max(z, -42) + 16) * 0.1);
    const rocks = Math.sin(x * 0.18) * Math.cos(z * 0.16) * 0.65 + Math.sin(x * 0.07 - z * 0.09) * 0.8;
    const edge = Math.max(0, r - 25);
    return slope + rocks * 0.6 + rim(edge, 0.025, 3.4);
  };
}

export function buildDisasterWorld(
  scenario: ScenarioSpec,
  anisotropy: number,
  teamLevel: UsarTeamLevel = scenario.recommendedTeamLevel,
  quality: WorldQuality = { density: 1, terrainSegments: 128 }
): BuiltWorld {
  const group = new THREE.Group();
  const colliders: ObstacleCollider[] = [];
  const victimNodes: VictimWorldNode[] = [];
  const usarNpcs: UsarNpcHandle[] = [];
  const disposables: Array<{ dispose: () => void }> = [];
  const teamSpec = USAR_TEAMS[teamLevel];
  const arch = scenario.visualArchetype;
  const rand = seededRand(hashScenarioSeed(scenario.id));
  const groundHeightAt = makeGroundHeightFn(arch);

  // Shared high-resolution 512px procedural PBR texture sets tailored to archetype & climate
  const groundTexType =
    arch === 'training'
      ? 'gravel'
      : arch === 'urban'
      ? 'asphalt'
      : arch === 'rural'
      ? 'dirt'
      : scenario.id === 'valdivia'
      ? 'dirt'
      : 'snow_rock';
  const rubbleTexType =
    arch === 'rural' ? 'adobe' : arch === 'alpine' ? 'granite' : 'concrete';

  const groundSet = createNaturalSurface(groundTexType, anisotropy);
  const rubbleSet = createNaturalSurface(rubbleTexType, anisotropy);
  const woodSet = createSurfaceTextureSet('wood', anisotropy, 2, 1);
  const rustSet = createSurfaceTextureSet('rust', anisotropy, 1, 1);
  const tarpSet = createSurfaceTextureSet('tarp', anisotropy, 2, 2);
  const hazardSet = createSurfaceTextureSet('hazard', anisotropy, 2, 1);
  const dustPlumeTex = createDustPlumeTexture();
  disposables.push(
    groundSet.map,
    groundSet.bumpMap,
    groundSet.roughnessMap,
    rubbleSet.map,
    rubbleSet.bumpMap,
    rubbleSet.roughnessMap,
    woodSet.map,
    woodSet.bumpMap,
    woodSet.roughnessMap,
    rustSet.map,
    rustSet.bumpMap,
    rustSet.roughnessMap,
    tarpSet.map,
    tarpSet.bumpMap,
    tarpSet.roughnessMap,
    hazardSet.map,
    hazardSet.bumpMap,
    hazardSet.roughnessMap,
    dustPlumeTex
  );

  const snowy = arch === 'alpine' && scenario.id !== 'valdivia';
  const dustColor = arch === 'rural' ? 0xa98a66 : arch === 'alpine' ? 0x8c8a84 : 0xb0a593;
  const groundMat = applyWorldSurface(
    new THREE.MeshStandardMaterial({
      map: groundSet.map, bumpMap: groundSet.bumpMap, roughnessMap: groundSet.roughnessMap, roughness: 1, metalness: 0,
    }),
    { mode: 'ground', scale: groundTexType === 'snow_rock' ? 0.2 : 0.34, bump: 5.5 }
  );
  const blockOpts = {
    mode: 'block' as const,
    scale: arch === 'rural' ? 0.62 : 0.42,
    bump: 5,
    dust: arch === 'alpine' ? 0.2 : 0.6,
    dustColor,
    snow: snowy ? 0.85 : 0,
  };
  const rubbleMat = applyWorldSurface(
    new THREE.MeshStandardMaterial({
      map: rubbleSet.map, bumpMap: rubbleSet.bumpMap, roughnessMap: rubbleSet.roughnessMap, roughness: 1, metalness: 0,
    }),
    blockOpts
  );
  // Older, sootier concrete or darker earth per region
  const slabTint =
    arch === 'rural' ? (scenario.id === 'guatemala' ? 0xc79a80 : 0xbda08a)
      : arch === 'alpine' ? (scenario.id === 'valdivia' ? 0x8f9a92 : 0xa9adb3)
        : scenario.id === 'mexico' ? 0xb9ac9c
          : scenario.id === 'haiti' ? 0xd2c6b4
            : scenario.id === 'venezuela' ? 0xa9b0b5
              : scenario.id === 'loma_prieta' ? 0xb79a8e : 0xaca79d;
  const darkSlabMat = applyWorldSurface(
    new THREE.MeshStandardMaterial({
      map: rubbleSet.map, color: slabTint, bumpMap: rubbleSet.bumpMap, roughnessMap: rubbleSet.roughnessMap, roughness: 1, metalness: 0,
    }),
    blockOpts
  );
  const heaps: RubbleHeap[] = [];
  const woodMat = new THREE.MeshStandardMaterial({
    map: woodSet.map,
    bumpMap: woodSet.bumpMap,
    bumpScale: 0.15,
    roughness: 0.86,
    metalness: 0.02,
  });
  const rustMat = new THREE.MeshStandardMaterial({
    map: rustSet.map,
    roughness: 0.52,
    metalness: 0.82,
  });
  const tarpMat = new THREE.MeshStandardMaterial({
    map: tarpSet.map,
    bumpMap: tarpSet.bumpMap,
    bumpScale: 0.08,
    roughness: 0.84,
    metalness: 0.04,
    side: THREE.DoubleSide,
  });
  const hazardMat = new THREE.MeshStandardMaterial({
    map: hazardSet.map,
    roughness: 0.55,
    metalness: 0.1,
  });
  const coneOrangeMat = new THREE.MeshStandardMaterial({
    color: 0xe85d04,
    roughness: 0.42,
    metalness: 0.05,
  });
  const reflectMat = new THREE.MeshStandardMaterial({
    color: 0xe5e7eb,
    roughness: 0.28,
    metalness: 0.35,
  });
  const tapeMat = new THREE.MeshStandardMaterial({
    color: 0xfacc15,
    roughness: 0.48,
    side: THREE.DoubleSide,
  });
  disposables.push(
    groundMat,
    rubbleMat,
    darkSlabMat,
    woodMat,
    rustMat,
    tarpMat,
    hazardMat,
    coneOrangeMat,
    reflectMat,
    tapeMat
  );

  // 1. Extended terrain mesh (never a floating box!)
  const terrainGeo = new THREE.PlaneGeometry(2, 2, quality.terrainSegments, quality.terrainSegments);
  terrainGeo.rotateX(-Math.PI / 2);
  // Fine cells where people walk, coarse ones toward the horizon
  const spread = (u: number) => u * (34 + 86 * Math.pow(Math.abs(u), 2.2));
  const posAttr = terrainGeo.attributes.position;
  for (let i = 0; i < posAttr.count; i++) {
    const x = spread(posAttr.getX(i));
    const z = spread(posAttr.getZ(i));
    posAttr.setXYZ(i, x, groundHeightAt(x, z), z);
  }
  terrainGeo.computeVertexNormals();
  const terrainMesh = new THREE.Mesh(terrainGeo, groundMat);
  terrainMesh.userData.soft = true;
  terrainMesh.receiveShadow = true;
  group.add(terrainMesh);
  disposables.push(terrainGeo);

  // Shared helper: deterministically fractured concrete slab geometry (replaces sterile flat boxes)
  const createFracturedSlabGeo = (
    w: number,
    h: number,
    d: number,
    seedVal: number,
    intensity = 0.22
  ): THREE.BufferGeometry => {
    const sx = w > 5 ? 6 : 4;
    const sy = h > 1.2 ? 3 : 2;
    const sz = d > 5 ? 6 : 4;
    const geo = new THREE.BoxGeometry(w, h, d, sx, sy, sz);
    const pos = geo.attributes.position;
    const rng = seededRand(Math.abs(Math.floor(seedVal * 997)) + 13);
    const hw = w * 0.5;
    const hh = h * 0.5;
    const hd = d * 0.5;
    // Faces share their corners: one draw per corner keeps the block closed after chipping it
    const drawn = new Map<string, number>();
    for (let i = 0; i < pos.count; i++) {
      let px = pos.getX(i);
      let py = pos.getY(i);
      let pz = pos.getZ(i);
      // Stronger chipping near edges/corners to imitate sheared reinforced concrete
      const edgeX = Math.abs(px) / Math.max(0.01, hw);
      const edgeY = Math.abs(py) / Math.max(0.01, hh);
      const edgeZ = Math.abs(pz) / Math.max(0.01, hd);
      const edgeFactor = Math.min(1, (edgeX * edgeZ + edgeY * 0.35) * 0.85);
      const n1 = Math.sin(px * 1.9 + seedVal) * Math.cos(pz * 2.1 - seedVal * 0.7);
      const corner = `${px.toFixed(3)},${py.toFixed(3)},${pz.toFixed(3)}`;
      if (!drawn.has(corner)) drawn.set(corner, (rng() - 0.5) * 1.35);
      const n2 = drawn.get(corner)!;
      const chip = (n1 * 0.5 + n2 * 0.5) * intensity * edgeFactor;
      if (Math.abs(px) > hw * 0.88) px += Math.sign(px) * chip * 0.68;
      if (Math.abs(pz) > hd * 0.88) pz += Math.sign(pz) * chip * 0.68;
      if (Math.abs(py) > hh * 0.82) py += chip * 0.34;
      pos.setXYZ(i, px, py, pz);
    }
    geo.computeVertexNormals();
    return geo;
  };

  /** A slab that covers a trapped person is held up by broken piers, leaving the void people survive in. */
  const restOverVoids = (m: THREE.Mesh, w: number, h: number, d: number): void => {
    if (Math.min(w, d) < 2.5 || h > 1.5) return;
    m.updateMatrix();
    const inv = m.matrix.clone().invert();
    const p = new THREE.Vector3();
    let lift = 0;
    const under: THREE.Vector3[] = [];
    for (const v of scenario.victims) {
      if (!v.isLive) continue;
      const floor = groundHeightAt(v.position[0], v.position[2]);
      let covers = false;
      for (const [ox, oz] of [[0, 0], [1.3, 0], [-1.3, 0], [0, 1.2], [0, -1.6], [1.3, 1.2], [-1.3, 1.2]]) {
        p.set(v.position[0] + ox, floor + 1.45, v.position[2] + oz).applyMatrix4(inv);
        if (Math.abs(p.x) > w / 2 || Math.abs(p.z) > d / 2) continue;
        covers = true;
        lift = Math.max(lift, p.y + h / 2);
      }
      if (covers) under.push(new THREE.Vector3(v.position[0], 0, v.position[2]));
    }
    if (!under.length || lift <= 0) return;
    m.position.y += lift;
    m.updateMatrix();
    for (const sx of [-0.36, 0.36]) for (const sz of [-0.34, 0.34]) {
      p.set(sx * w, -h / 2, sz * d).applyMatrix4(m.matrix);
      if (under.some((u) => Math.hypot(u.x - p.x, u.z - p.z) < 1.9)) continue;
      const g0 = groundHeightAt(p.x, p.z), tall = p.y - g0 + 0.35;
      if (tall < 0.3) continue;
      const pg = createFracturedSlabGeo(0.75 + rand() * 0.5, tall, 0.6 + rand() * 0.4, (slabSeedCounter += 2.9), 0.2);
      const pier = new THREE.Mesh(pg, rand() < 0.5 ? rubbleMat : darkSlabMat);
      pier.position.set(p.x, g0 + tall / 2 - 0.15, p.z);
      pier.rotation.set((rand() - 0.5) * 0.16, rand() * 3, (rand() - 0.5) * 0.16);
      pier.castShadow = true;
      pier.receiveShadow = true;
      group.add(pier);
      disposables.push(pg);
    }
  };

  // Helper to place grounded slab / rubble block with optional fracture & collision
  let slabSeedCounter = hashScenarioSeed(scenario.id) % 500;
  const addSlab = (
    x: number,
    z: number,
    w: number,
    h: number,
    d: number,
    ry: number,
    rx = 0,
    rz = 0,
    mat: THREE.Material = rubbleMat,
    collide = true,
    yBoost = 0,
    fracture = true
  ) => {
    slabSeedCounter += 7.3;
    const g = fracture
      ? createFracturedSlabGeo(w, h, d, slabSeedCounter, Math.min(0.42, Math.max(0.14, Math.min(w, d) * 0.08)))
      : new THREE.BoxGeometry(w, h, d);
    const m = new THREE.Mesh(g, mat);
    const gy = groundHeightAt(x, z);
    m.position.set(x, gy + h * 0.44 + yBoost, z);
    m.rotation.set(rx, ry, rz);
    restOverVoids(m, w, h, d);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
    disposables.push(g);
    if (collide && Math.hypot(x, z) < 30) heaps.push({ x, z, r: Math.max(w, d) * 0.62 });
    if (collide) {
      const half = Math.max(w, d) * 0.34;
      colliders.push({ minX: x - half, maxX: x + half, minZ: z - half, maxZ: z + half });
    }
    return m;
  };

  // Helper for rebar bundles sticking out of concrete collapses
  const rebarGeo = new THREE.CylinderGeometry(0.022, 0.022, 2.2, 6);
  const stirrupGeo = new THREE.TorusGeometry(0.24, 0.014, 5, 4);
  const pvcPipeGeo = new THREE.CylinderGeometry(0.075, 0.075, 1.9, 10, 1, true);
  const pvcMat = new THREE.MeshStandardMaterial({ color: 0xc2c8cc, roughness: 0.45, metalness: 0.1, side: THREE.DoubleSide });
  disposables.push(rebarGeo, stirrupGeo, pvcPipeGeo, pvcMat);

  const addRebarCluster = (x: number, y: number, z: number, count = 5) => {
    const cluster = new THREE.Group();
    cluster.position.set(x, y, z);
    for (let i = 0; i < count; i++) {
      const bar = new THREE.Mesh(rebarGeo, rustMat);
      bar.position.set((rand() - 0.5) * 0.72, 0.4 + rand() * 0.5, (rand() - 0.5) * 0.72);
      bar.rotation.set((rand() - 0.5) * 1.15, rand() * Math.PI, (rand() - 0.5) * 1.15);
      cluster.add(bar);
    }
    // Exposed PVC conduit sticking out of structural break
    if (count >= 6) {
      const pipe = new THREE.Mesh(pvcPipeGeo, pvcMat);
      pipe.position.set((rand() - 0.5) * 0.45, 0.25, (rand() - 0.5) * 0.45);
      pipe.rotation.set((rand() - 0.5) * 1.4, rand() * Math.PI, 0.9);
      cluster.add(pipe);
    }
    group.add(cluster);
  };

  // Exposed broken reinforced-concrete column showing steel stirrup rings & bent longitudinal bars
  const addExposedColumn = (
    x: number,
    z: number,
    length: number,
    rx: number,
    ry: number,
    rz: number
  ) => {
    const cg = new THREE.Group();
    cg.position.set(x, groundHeightAt(x, z) + 0.35, z);
    cg.rotation.set(rx, ry, rz);
    const colGeo = createFracturedSlabGeo(0.56, length, 0.56, slabSeedCounter += 11.1, 0.08);
    const colMesh = new THREE.Mesh(colGeo, darkSlabMat);
    colMesh.castShadow = true;
    colMesh.receiveShadow = true;
    cg.add(colMesh);
    for (const sx of [-0.16, 0.16]) {
      for (const sz of [-0.16, 0.16]) {
        const bar = new THREE.Mesh(rebarGeo, rustMat);
        bar.scale.set(1, 0.65, 1);
        bar.position.set(sx, length * 0.5 + 0.35, sz);
        bar.rotation.set((rand() - 0.5) * 0.35, 0, (rand() - 0.5) * 0.35);
        cg.add(bar);
      }
    }
    for (let s = 0; s < 3; s++) {
      const st = new THREE.Mesh(stirrupGeo, rustMat);
      st.rotation.set(Math.PI / 2, 0, Math.PI / 4);
      st.position.set(0, length * 0.5 + 0.1 + s * 0.24, 0);
      cg.add(st);
    }
    group.add(cg);
    disposables.push(colGeo);
  };

  // Realistic urban concrete facade wall with genuine hollow window bays & broken top silhouette
  const addWindowedFacade = (
    x: number,
    z: number,
    rotY: number,
    floors = 2,
    bays = 3,
    tiltX = 0
  ) => {
    const fg = new THREE.Group();
    const gy = groundHeightAt(x, z);
    fg.position.set(x, gy - 0.15, z);
    fg.rotation.set(tiltX, rotY, (rand() - 0.5) * 0.05);

    const bayW = 2.65;
    const floorH = 2.95;
    const totalW = bays * bayW + 0.65;
    const wallDepth = 0.42;

    const glassDarkMat = new THREE.MeshStandardMaterial({
      color: 0x16202a,
      roughness: 0.18,
      metalness: 0.78,
    });
    disposables.push(glassDarkMat);

    // Vertical structural piers
    const pierGeo = new THREE.BoxGeometry(0.66, floors * floorH, wallDepth);
    disposables.push(pierGeo);
    for (let b = 0; b <= bays; b++) {
      const p = new THREE.Mesh(pierGeo, b % 2 === 0 ? rubbleMat : darkSlabMat);
      p.position.set(-totalW * 0.5 + 0.33 + b * bayW, floors * floorH * 0.5, 0);
      p.castShadow = true;
      p.receiveShadow = true;
      fg.add(p);
    }

    // Horizontal spandrel slabs & recessed dark window interiors
    const spandrelGeo = new THREE.BoxGeometry(bayW - 0.04, 0.92, wallDepth + 0.06);
    const sillGeo = new THREE.BoxGeometry(bayW + 0.08, 0.12, wallDepth + 0.24);
    const recessGeo = new THREE.BoxGeometry(bayW - 0.62, floorH - 1.0, 0.08);
    disposables.push(spandrelGeo, sillGeo, recessGeo);

    for (let f = 0; f < floors; f++) {
      for (let b = 0; b < bays; b++) {
        const cx = -totalW * 0.5 + 0.33 + (b + 0.5) * bayW;
        const baseY = f * floorH;
        const sp = new THREE.Mesh(spandrelGeo, darkSlabMat);
        sp.position.set(cx, baseY + 0.46, 0);
        sp.castShadow = true;
        sp.receiveShadow = true;
        fg.add(sp);

        const sill = new THREE.Mesh(sillGeo, rubbleMat);
        sill.position.set(cx, baseY + 0.94, 0.06);
        fg.add(sill);

        // Dark recessed interior backing on most bays so windows read with real depth
        if (!(f === floors - 1 && b === bays - 1)) {
          const rec = new THREE.Mesh(recessGeo, glassDarkMat);
          rec.position.set(cx, baseY + 1.9, -0.14);
          fg.add(rec);
        }
      }
    }

    // Shattered top beam + protruding rebar
    const topGeo = createFracturedSlabGeo(totalW * 0.82, 0.52, wallDepth + 0.1, slabSeedCounter += 9.7, 0.18);
    const topBeam = new THREE.Mesh(topGeo, rubbleMat);
    topBeam.position.set(-totalW * 0.08, floors * floorH + 0.2, 0);
    topBeam.castShadow = true;
    fg.add(topBeam);
    disposables.push(topGeo);

    for (let r = 0; r < 5; r++) {
      const bar = new THREE.Mesh(rebarGeo, rustMat);
      bar.scale.set(1, 0.58, 1);
      bar.position.set((r - 2) * (totalW * 0.18), floors * floorH + 0.72, 0);
      bar.rotation.set((rand() - 0.5) * 0.45, 0, (rand() - 0.5) * 0.5);
      fg.add(bar);
    }

    group.add(fg);
    const halfW = totalW * 0.45;
    colliders.push({ minX: x - halfW, maxX: x + halfW, minZ: z - 0.9, maxZ: z + 0.9 });
  };

  // Collapsed diagonal concrete staircase section
  const addCollapsedStair = (x: number, z: number, rotY: number) => {
    const sg = new THREE.Group();
    sg.position.set(x, groundHeightAt(x, z) + 0.45, z);
    sg.rotation.set(0.32, rotY, -0.18);
    const spineGeo = createFracturedSlabGeo(1.85, 0.28, 4.4, slabSeedCounter += 5.4, 0.09);
    const spine = new THREE.Mesh(spineGeo, darkSlabMat);
    spine.castShadow = true;
    spine.receiveShadow = true;
    sg.add(spine);
    const stepGeo = new THREE.BoxGeometry(1.78, 0.16, 0.34);
    for (let i = 0; i < 8; i++) {
      const step = new THREE.Mesh(stepGeo, rubbleMat);
      step.position.set(0, 0.18 + i * 0.06, -1.75 + i * 0.5);
      step.castShadow = true;
      step.receiveShadow = true;
      sg.add(step);
    }
    group.add(sg);
    disposables.push(spineGeo, stepGeo);
  };

  // Concrete Jersey barrier with hazard reflector
  const addJerseyBarrier = (jx: number, jz: number, rotY = 0) => {
    const jg = new THREE.Group();
    jg.position.set(jx, groundHeightAt(jx, jz), jz);
    jg.rotation.y = rotY;
    const baseG = new THREE.BoxGeometry(2.4, 0.34, 0.64);
    const topG = new THREE.BoxGeometry(2.38, 0.54, 0.32);
    const stripeG = new THREE.BoxGeometry(2.2, 0.12, 0.35);
    const baseM = new THREE.Mesh(baseG, rubbleMat);
    baseM.position.y = 0.17;
    baseM.castShadow = true;
    baseM.receiveShadow = true;
    const topM = new THREE.Mesh(topG, darkSlabMat);
    topM.position.y = 0.58;
    topM.castShadow = true;
    const strM = new THREE.Mesh(stripeG, hazardMat);
    strM.position.set(0, 0.72, 0);
    jg.add(baseM, topM, strM);
    group.add(jg);
    disposables.push(baseG, topG, stripeG);
  };

  // Fallen bent urban streetlamp
  const addFallenStreetlamp = (lx: number, lz: number, rotY: number) => {
    const lg = new THREE.Group();
    lg.position.set(lx, groundHeightAt(lx, lz) + 0.16, lz);
    lg.rotation.set(0.06, rotY, Math.PI * 0.48);
    const poleG = new THREE.CylinderGeometry(0.06, 0.11, 6.8, 8);
    const armG = new THREE.BoxGeometry(1.15, 0.08, 0.08);
    const headG = new THREE.BoxGeometry(0.56, 0.12, 0.28);
    const metalM = new THREE.MeshStandardMaterial({ color: 0x3b4248, roughness: 0.45, metalness: 0.78 });
    const pole = new THREE.Mesh(poleG, metalM);
    pole.position.y = 3.2;
    pole.castShadow = true;
    const arm = new THREE.Mesh(armG, metalM);
    arm.position.set(0.55, 6.55, 0);
    const head = new THREE.Mesh(headG, metalM);
    head.position.set(1.05, 6.48, 0);
    lg.add(pole, arm, head);
    group.add(lg);
    disposables.push(poleG, armG, headG, metalM);
  };

  // Shared Base of Operations: USAR Incident Command Post (SCI/ICS Tent), whiteboard, cases, light tower & truck
  const addCommandTent = (tx: number, tz: number, rotY = 0) => {
    const tg = new THREE.Group();
    const gy = groundHeightAt(tx, tz);
    tg.position.set(tx, gy, tz);
    tg.rotation.y = rotY;
    const poleGeo = new THREE.CylinderGeometry(0.045, 0.045, 2.75, 8);
    const roofGeo = new THREE.ConeGeometry(4.1, 1.35, 4);
    roofGeo.rotateY(Math.PI / 4);
    const canopyGeo = new THREE.BoxGeometry(5.5, 0.24, 3.6);
    const backWallGeo = new THREE.PlaneGeometry(5.5, 2.55);
    const poleOffsets: Array<[number, number]> = [
      [-2.6, -1.65],
      [2.6, -1.65],
      [-2.6, 1.65],
      [2.6, 1.65],
    ];
    poleOffsets.forEach(([px, pz]) => {
      const p = new THREE.Mesh(poleGeo, rustMat);
      p.position.set(px, 1.37, pz);
      p.castShadow = true;
      tg.add(p);
    });
    const canopy = new THREE.Mesh(canopyGeo, tarpMat);
    canopy.position.y = 2.72;
    canopy.castShadow = true;
    const roof = new THREE.Mesh(roofGeo, tarpMat);
    roof.scale.set(0.95, 0.85, 0.65);
    roof.position.y = 3.25;
    roof.castShadow = true;
    const back = new THREE.Mesh(backWallGeo, tarpMat);
    back.position.set(0, 1.4, -1.66);

    // Orange rescue stripe banner
    const bannerGeo = new THREE.BoxGeometry(5.52, 0.22, 0.06);
    const banner = new THREE.Mesh(bannerGeo, coneOrangeMat);
    banner.position.set(0, 2.66, 1.82);

    // Field command table + rugged laptop + radio antenna
    const tableGeo = new THREE.BoxGeometry(2.5, 0.78, 0.92);
    const table = new THREE.Mesh(tableGeo, woodMat);
    table.position.set(-0.6, 0.39, -0.7);
    table.castShadow = true;

    const lapBaseGeo = new THREE.BoxGeometry(0.42, 0.03, 0.3);
    const lapScreenGeo = new THREE.BoxGeometry(0.42, 0.28, 0.02);
    const lapMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.4, metalness: 0.6 });
    const screenMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      emissiveIntensity: 0.75,
    });
    const lapBase = new THREE.Mesh(lapBaseGeo, lapMat);
    lapBase.position.set(-0.8, 0.8, -0.68);
    const lapScreen = new THREE.Mesh(lapScreenGeo, screenMat);
    lapScreen.position.set(-0.8, 0.93, -0.82);
    lapScreen.rotation.x = -0.2;

    const whipGeo = new THREE.CylinderGeometry(0.012, 0.018, 2.6, 6);
    const whip = new THREE.Mesh(whipGeo, rustMat);
    whip.position.set(2.55, 2.1, -1.6);

    // Live ICS / SCI Tactical Whiteboard on right side inside tent
    const icsTex = createIcsBoardTexture(
      scenario.teamCode,
      scenario.sectorCode,
      teamSpec.code,
      teamSpec.personnelCount,
      anisotropy
    );
    const icsGeo = new THREE.PlaneGeometry(2.25, 1.4);
    const icsMat = new THREE.MeshStandardMaterial({ map: icsTex, roughness: 0.45, metalness: 0.05 });
    const icsBoard = new THREE.Mesh(icsGeo, icsMat);
    icsBoard.position.set(1.35, 1.55, -1.56);

    // Pelican equipment cases stacked beside table
    const caseGeo = new THREE.BoxGeometry(0.76, 0.36, 0.52);
    const caseMatDark = new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.58, metalness: 0.2 });
    const case1 = new THREE.Mesh(caseGeo, coneOrangeMat);
    case1.position.set(-2.0, 0.18, 0.65);
    case1.rotation.y = 0.22;
    case1.castShadow = true;
    const case2 = new THREE.Mesh(caseGeo, caseMatDark);
    case2.position.set(-1.95, 0.54, 0.62);
    case2.rotation.y = -0.15;
    case2.castShadow = true;

    tg.add(canopy, roof, back, banner, table, lapBase, lapScreen, whip, icsBoard, case1, case2);
    group.add(tg);
    colliders.push({ minX: tx - 2.6, maxX: tx + 2.6, minZ: tz - 1.7, maxZ: tz + 1.7 });
    disposables.push(
      poleGeo,
      roofGeo,
      canopyGeo,
      backWallGeo,
      bannerGeo,
      tableGeo,
      lapBaseGeo,
      lapScreenGeo,
      lapMat,
      screenMat,
      whipGeo,
      icsTex,
      icsGeo,
      icsMat,
      caseGeo,
      caseMatDark
    );

    // Portable floodlight generator tower beside command post (extra mast on heavy teams!)
    const addLightTower = (lx: number, lz: number) => {
      const ltg = new THREE.Group();
      ltg.position.set(lx, groundHeightAt(lx, lz), lz);
      const genGeo = new THREE.BoxGeometry(1.15, 0.72, 0.76);
      const gen = new THREE.Mesh(genGeo, coneOrangeMat);
      gen.position.y = 0.42;
      gen.castShadow = true;
      const mastGeo = new THREE.CylinderGeometry(0.04, 0.06, 4.6, 8);
      const mast = new THREE.Mesh(mastGeo, reflectMat);
      mast.position.y = 2.65;
      const lampBoxGeo = new THREE.BoxGeometry(0.85, 0.26, 0.22);
      const lampGlowMat = new THREE.MeshStandardMaterial({
        color: 0xfefce8,
        emissive: 0xfde68a,
        emissiveIntensity: 1.9,
      });
      const lamps = new THREE.Mesh(lampBoxGeo, lampGlowMat);
      lamps.position.set(0, 4.92, 0.14);
      lamps.rotation.x = 0.35;
      const pLight = new THREE.PointLight(0xfff1d6, 14, 22, 1.5);
      pLight.position.set(0, 4.85, 0.45);
      ltg.add(gen, mast, lamps, pLight);
      group.add(ltg);
      disposables.push(genGeo, mastGeo, lampBoxGeo, lampGlowMat);
    };
    addLightTower(tx + 3.4, tz - 0.8);
    if (teamLevel === 'heavy') {
      addLightTower(tx + 17.5, tz - 1.5);
    }

    // BoO rescue props: Jersey barrier, sandbags, oxygen tank rack, coiled rope & Stokes rescue stretcher
    const addBoOProps = () => {
      addJerseyBarrier(tx + 3.6, tz + 2.4, rotY - 0.15);
      // Coiled orange rescue rope beside command tent
      const ropeGeo = new THREE.TorusGeometry(0.28, 0.055, 7, 16);
      const ropeM1 = new THREE.Mesh(ropeGeo, coneOrangeMat);
      ropeM1.rotation.x = Math.PI / 2;
      ropeM1.position.set(tx - 1.9, groundHeightAt(tx - 1.9, tz + 1.45) + 0.055, tz + 1.45);
      const ropeM2 = new THREE.Mesh(ropeGeo, coneOrangeMat);
      ropeM2.rotation.x = Math.PI / 2;
      ropeM2.position.set(tx - 1.9, groundHeightAt(tx - 1.9, tz + 1.45) + 0.145, tz + 1.45);
      ropeM2.scale.setScalar(0.82);

      // Stokes rescue basket stretcher resting on Pelican cases side
      const litterGeo = new THREE.BoxGeometry(0.68, 0.18, 2.05);
      const litterRailGeo = new THREE.BoxGeometry(0.74, 0.06, 2.1);
      const litter = new THREE.Mesh(litterGeo, coneOrangeMat);
      litter.position.set(tx + 2.95, groundHeightAt(tx + 2.95, tz + 0.9) + 0.12, tz + 0.9);
      litter.rotation.y = rotY + 0.18;
      litter.castShadow = true;
      const litterRail = new THREE.Mesh(litterRailGeo, reflectMat);
      litterRail.position.set(tx + 2.95, groundHeightAt(tx + 2.95, tz + 0.9) + 0.23, tz + 0.9);
      litterRail.rotation.y = rotY + 0.18;

      // Medical oxygen cylinder pair
      const cylGeo = new THREE.CylinderGeometry(0.11, 0.11, 0.92, 12);
      const oxyMat = new THREE.MeshStandardMaterial({ color: 0x059669, roughness: 0.35, metalness: 0.65 });
      const valveGeo = new THREE.CylinderGeometry(0.035, 0.045, 0.12, 8);
      const brassMat = new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.3, metalness: 0.85 });
      for (let i = 0; i < 2; i++) {
        const cx = tx + 2.15 + i * 0.27;
        const cz = tz - 0.55;
        const cy = groundHeightAt(cx, cz);
        const cyl = new THREE.Mesh(cylGeo, oxyMat);
        cyl.position.set(cx, cy + 0.46, cz);
        cyl.castShadow = true;
        const val = new THREE.Mesh(valveGeo, brassMat);
        val.position.set(cx, cy + 0.98, cz);
        group.add(cyl, val);
      }

      // Low sandbag stack near tent corner
      const bagGeo = new THREE.CapsuleGeometry(0.13, 0.36, 4, 8);
      bagGeo.rotateZ(Math.PI / 2);
      const bagMat = new THREE.MeshStandardMaterial({ color: 0x8b7e66, roughness: 0.94 });
      for (let row = 0; row < 2; row++) {
        for (let b = 0; b < 3; b++) {
          const bag = new THREE.Mesh(bagGeo, bagMat);
          const bx = tx + 2.5 + b * 0.48 - row * 0.22;
          const bz = tz + 2.25;
          bag.position.set(bx, groundHeightAt(bx, bz) + 0.11 + row * 0.18, bz);
          bag.rotation.y = rotY + (rand() - 0.5) * 0.14;
          bag.castShadow = true;
          group.add(bag);
        }
      }

      group.add(ropeM1, ropeM2, litter, litterRail);
      disposables.push(ropeGeo, litterGeo, litterRailGeo, cylGeo, oxyMat, valveGeo, brassMat, bagGeo, bagMat);
    };
    addBoOProps();

    // Detailed Parked USAR Rescue Response Vehicle (Command Pickup with bullbar, ladder, Stokes & LED lightbar)
    const addUsarTruck = (vx: number, vz: number, vRot: number) => {
      const vg = new THREE.Group();
      vg.position.set(vx, groundHeightAt(vx, vz), vz);
      vg.rotation.y = vRot;
      const whiteMat = new THREE.MeshPhysicalMaterial({
        color: 0xe4e9ef,
        roughness: 0.36,
        metalness: 0.22,
        clearcoat: 0.55,
        clearcoatRoughness: 0.28,
      });
      const winMat = new THREE.MeshPhysicalMaterial({
        color: 0x101822,
        roughness: 0.12,
        metalness: 0.85,
        clearcoat: 0.9,
      });
      const tireMat = new THREE.MeshStandardMaterial({ color: 0x151618, roughness: 0.92 });
      const rimMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.3, metalness: 0.85 });
      const trimMat = new THREE.MeshStandardMaterial({ color: 0x1c1f24, roughness: 0.65, metalness: 0.35 });
      const headLightMat = new THREE.MeshStandardMaterial({
        color: 0xfefce8,
        emissive: 0xfff4c2,
        emissiveIntensity: 1.9,
      });
      const tailLightMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 1.4,
      });
      const barAmberMat = new THREE.MeshStandardMaterial({
        color: 0xf59e0b,
        emissive: 0xea580c,
        emissiveIntensity: 1.8,
      });
      const barRedMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        emissive: 0xdc2626,
        emissiveIntensity: 1.8,
      });

      const chassisGeo = new THREE.BoxGeometry(2.08, 0.72, 5.0);
      const hoodGeo = new THREE.BoxGeometry(1.94, 0.42, 1.38);
      const cabGeo = new THREE.BoxGeometry(1.92, 0.72, 1.95);
      const stripeGeo = new THREE.BoxGeometry(2.12, 0.19, 5.02);
      const boxBedGeo = new THREE.BoxGeometry(1.94, 0.78, 2.02);
      const windshieldGeo = new THREE.BoxGeometry(1.8, 0.56, 0.08);
      const sideGlassGeo = new THREE.BoxGeometry(1.96, 0.44, 1.52);
      const bullbarGeo = new THREE.BoxGeometry(1.75, 0.46, 0.12);
      const headlightGeo = new THREE.BoxGeometry(0.42, 0.16, 0.08);
      const fenderGeo = new THREE.BoxGeometry(0.16, 0.24, 0.96);
      const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.34, 16);
      wheelGeo.rotateZ(Math.PI / 2);
      const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.36, 12);
      rimGeo.rotateZ(Math.PI / 2);
      const mirrorGeo = new THREE.BoxGeometry(0.22, 0.16, 0.12);
      const rackRailGeo = new THREE.BoxGeometry(0.06, 0.08, 2.4);
      const ladderGeo = new THREE.BoxGeometry(0.46, 0.1, 2.9);
      const barBaseGeo = new THREE.BoxGeometry(1.38, 0.12, 0.28);
      const barLensGeo = new THREE.BoxGeometry(0.56, 0.12, 0.26);

      const chassis = new THREE.Mesh(chassisGeo, whiteMat);
      chassis.position.y = 0.76;
      chassis.castShadow = true;
      const hood = new THREE.Mesh(hoodGeo, whiteMat);
      hood.position.set(0, 1.15, 1.72);
      hood.rotation.x = 0.08;
      hood.castShadow = true;
      const stripe = new THREE.Mesh(stripeGeo, coneOrangeMat);
      stripe.position.y = 0.78;
      const cab = new THREE.Mesh(cabGeo, whiteMat);
      cab.position.set(0, 1.48, 0.28);
      cab.castShadow = true;
      const windshield = new THREE.Mesh(windshieldGeo, winMat);
      windshield.position.set(0, 1.52, 1.24);
      windshield.rotation.x = -0.36;
      const sideGlass = new THREE.Mesh(sideGlassGeo, winMat);
      sideGlass.position.set(0, 1.52, 0.24);
      const bed = new THREE.Mesh(boxBedGeo, coneOrangeMat);
      bed.position.set(0, 1.44, -1.52);
      bed.castShadow = true;

      // Bullbar bumper, headlights, taillights, mirrors
      const bullbar = new THREE.Mesh(bullbarGeo, trimMat);
      bullbar.position.set(0, 0.88, 2.58);
      bullbar.castShadow = true;
      const hlL = new THREE.Mesh(headlightGeo, headLightMat);
      hlL.position.set(-0.68, 0.96, 2.52);
      const hlR = new THREE.Mesh(headlightGeo, headLightMat);
      hlR.position.set(0.68, 0.96, 2.52);
      const tlL = new THREE.Mesh(headlightGeo, tailLightMat);
      tlL.position.set(-0.74, 0.98, -2.52);
      const tlR = new THREE.Mesh(headlightGeo, tailLightMat);
      tlR.position.set(0.74, 0.98, -2.52);
      const mirrorL = new THREE.Mesh(mirrorGeo, trimMat);
      mirrorL.position.set(-1.08, 1.38, 0.92);
      const mirrorR = new THREE.Mesh(mirrorGeo, trimMat);
      mirrorR.position.set(1.08, 1.38, 0.92);

      // Dual-tone emergency LED lightbar
      const barBase = new THREE.Mesh(barBaseGeo, trimMat);
      barBase.position.set(0, 1.88, 0.42);
      const barL = new THREE.Mesh(barLensGeo, barAmberMat);
      barL.position.set(-0.36, 1.93, 0.42);
      const barR = new THREE.Mesh(barLensGeo, barRedMat);
      barR.position.set(0.36, 1.93, 0.42);

      // Roof utility rack with extension ladder & whip antenna
      const rackL = new THREE.Mesh(rackRailGeo, trimMat);
      rackL.position.set(-0.78, 1.92, -1.2);
      const rackR = new THREE.Mesh(rackRailGeo, trimMat);
      rackR.position.set(0.78, 1.92, -1.2);
      const ladder = new THREE.Mesh(ladderGeo, rimMat);
      ladder.position.set(-0.36, 1.98, -1.28);
      const truckWhip = new THREE.Mesh(whipGeo, trimMat);
      truckWhip.position.set(0.86, 2.55, -2.28);

      vg.add(
        chassis, hood, stripe, cab, windshield, sideGlass, bed,
        bullbar, hlL, hlR, tlL, tlR, mirrorL, mirrorR,
        barBase, barL, barR, rackL, rackR, ladder, truckWhip
      );

      // Rugged off-road wheels with metallic rims & fender flares
      [
        [-1.02, 0.42, 1.56],
        [1.02, 0.42, 1.56],
        [-1.02, 0.42, -1.56],
        [1.02, 0.42, -1.56],
      ].forEach(([wx, wy, wz]) => {
        const w = new THREE.Mesh(wheelGeo, tireMat);
        w.position.set(wx, wy, wz);
        w.castShadow = true;
        const rim = new THREE.Mesh(rimGeo, rimMat);
        rim.position.set(wx, wy, wz);
        const fend = new THREE.Mesh(fenderGeo, trimMat);
        fend.position.set(wx > 0 ? 1.02 : -1.02, 0.9, wz);
        vg.add(w, rim, fend);
      });
      group.add(vg);
      colliders.push({ minX: vx - 1.65, maxX: vx + 1.65, minZ: vz - 2.4, maxZ: vz + 2.4 });
      disposables.push(
        whiteMat, winMat, tireMat, rimMat, trimMat, headLightMat, tailLightMat, barAmberMat, barRedMat,
        chassisGeo, hoodGeo, cabGeo, stripeGeo, boxBedGeo, windshieldGeo, sideGlassGeo,
        bullbarGeo, headlightGeo, fenderGeo, wheelGeo, rimGeo, mirrorGeo, rackRailGeo,
        ladderGeo, barBaseGeo, barLensGeo
      );
    };
    if (arch !== 'training' || teamLevel !== 'light') {
      addUsarTruck(tx - 5.2, tz + 1.2, rotY - 0.18);
    }

    // Spawn 3D Articulated USAR Team Members (NPCs) scaled by selected INSARAG Team Classification!
    const levelOrder: Record<UsarTeamLevel, number> = { light: 0, medium: 1, heavy: 2 };
    const activeRoles = USAR_MEMBER_ROLES.filter((r) => levelOrder[r.minLevel] <= levelOrder[teamLevel]);
    const npcOffsets: Array<[number, number, number]> = [
      [0.4, 2.35, -0.15],    // IC standing by Command Post facing rubble
      [4.2, 0.4, -0.45],     // Rescue specialist watching sector edge
      [-1.7, 2.1, 0.45],     // Medic near Pelican cases
      [12.5, -2.5, -0.55],   // Structural engineer inspecting shoring
      [8.6, -1.2, 0.3],      // Acoustic Delsar operator
      [14.8, 0.5, 0.1],      // Logistics officer
      [10.2, 1.4, -0.75],    // Shoring tech
    ];
    activeRoles.forEach((roleSpec, idx) => {
      const [ox, oz, oyaw] = npcOffsets[idx % npcOffsets.length];
      let nx = tx + ox;
      let nz = tz + oz;
      // Nobody stands where the handler deploys
      for (const zone of getDeploymentZones(scenario)) {
        const dx = nx - zone.position[0], dz = nz - zone.position[2];
        const gap = Math.hypot(dx, dz);
        if (gap < 4.2) {
          const k = 4.2 / Math.max(gap, 0.01);
          nx = zone.position[0] + (gap < 0.01 ? 4.2 : dx * k);
          nz = zone.position[2] + dz * k;
        }
      }
      const ny = groundHeightAt(nx, nz);
      const npc = buildUsarTeamNpc(roleSpec, [nx, ny, nz], rotY + oyaw + Math.PI, idx * 1.4, quality.density < 0.8 ? 0.68 : 1);
      group.add(npc.group);
      usarNpcs.push(npc);
    });
  };

  const addShoringStack = (sx: number, sz: number, rotY = 0) => {
    const sg = new THREE.Group();
    sg.position.set(sx, groundHeightAt(sx, sz), sz);
    sg.rotation.y = rotY;
    const beamGeo = new THREE.BoxGeometry(1.5, 0.16, 0.16);
    for (let layer = 0; layer < 4; layer++) {
      const rot = layer % 2 === 0 ? 0 : Math.PI / 2;
      for (const off of [-0.5, 0.5]) {
        const m = new THREE.Mesh(beamGeo, woodMat);
        m.position.set(rot === 0 ? 0 : off, 0.08 + layer * 0.16, rot === 0 ? off : 0);
        m.rotation.y = rot;
        m.castShadow = true;
        sg.add(m);
      }
    }
    group.add(sg);
    disposables.push(beamGeo);
  };

  const addHazardBarricade = (bx: number, bz: number, rotY = 0) => {
    const bg = new THREE.Group();
    bg.position.set(bx, groundHeightAt(bx, bz), bz);
    bg.rotation.y = rotY;
    const boardGeo = new THREE.BoxGeometry(2.2, 0.28, 0.08);
    const legGeo = new THREE.BoxGeometry(0.08, 1.05, 0.08);
    const boardTop = new THREE.Mesh(boardGeo, hazardMat);
    boardTop.position.set(0, 0.92, 0);
    boardTop.castShadow = true;
    const boardMid = new THREE.Mesh(boardGeo, hazardMat);
    boardMid.position.set(0, 0.52, 0);
    const legL = new THREE.Mesh(legGeo, rustMat);
    legL.position.set(-0.92, 0.52, 0);
    const legR = new THREE.Mesh(legGeo, rustMat);
    legR.position.set(0.92, 0.52, 0);
    bg.add(boardTop, boardMid, legL, legR);
    group.add(bg);
    disposables.push(boardGeo, legGeo);
  };

  // Subtle floating dust/mist billboards for atmospheric depth
  const dustMat = new THREE.SpriteMaterial({
    map: dustPlumeTex,
    transparent: true,
    opacity: arch === 'training' ? 0.22 : 0.42,
    depthWrite: false,
  });
  disposables.push(dustMat);
  for (let i = 0; i < 14; i++) {
    const ang = (i / 14) * Math.PI * 2;
    const dist = 8 + rand() * 18;
    const sp = new THREE.Sprite(dustMat);
    const px = Math.cos(ang) * dist;
    const pz = Math.sin(ang) * dist;
    sp.position.set(px, groundHeightAt(px, pz) + 1.8 + rand() * 2.2, pz);
    const sc = 4.5 + rand() * 5.0;
    sp.scale.set(sc, sc * 0.65, 1);
    group.add(sp);
  }

  // Roofless adobe house: four eroded walls of uneven height, door gap, fallen roof timbers
  const buildAdobeRuin = (x: number, z: number, ry: number) => {
    const w = 5 + rand() * 3, d = 4 + rand() * 2;
    const c = Math.cos(ry), sn = Math.sin(ry);
    const wall = (ox: number, oz: number, len: number, rot: number) => {
      const h = 1.3 + rand() * 2.1;
      const wx = x + ox * c + oz * sn, wz = z - ox * sn + oz * c;
      const g = createFracturedSlabGeo(len, h + 1.4, 0.55, (slabSeedCounter += 3.1), 0.34);
      const m = new THREE.Mesh(g, rand() < 0.5 ? rubbleMat : darkSlabMat);
      m.position.set(wx, groundHeightAt(wx, wz) + h / 2 - 0.7, wz);
      m.rotation.set((rand() - 0.5) * 0.1, ry + rot, (rand() - 0.5) * 0.12);
      group.add(m);
      disposables.push(g);
    };
    wall(0, -d / 2, w, 0);
    wall(-w * 0.3, d / 2, w * 0.38, 0);
    wall(-w / 2, 0, d, Math.PI / 2);
    wall(w / 2, 0, d, Math.PI / 2);
  };

  const culverts: Array<[number, number, number]> = [[-7.5, 1.8, 0.12], [-11.5, -4.5, 0.65], [1.2, -9.8, 0.0]];

  // 2. Archetype-specific hero structures & natural enclosing perimeters
  if (arch === 'training') {
    // === CAMPO DE ENTRENAMIENTO ACECC ARGENTINA / IRO ===
    addCommandTent(-10.5, 15.5, 0.45);
    addHazardBarricade(6.5, 16.5, -0.22);
    addHazardBarricade(-5.0, 14.5, 0.15);
    addShoringStack(11.5, 11.2, 0.4);

    // Flagpole with Argentine sky-blue/white/blue band pennant
    const fPoleGeo = new THREE.CylinderGeometry(0.05, 0.065, 6.2, 8);
    const fPole = new THREE.Mesh(fPoleGeo, reflectMat);
    fPole.position.set(-14.2, groundHeightAt(-14.2, 13.8) + 3.1, 13.8);
    const flagSkyMat = new THREE.MeshStandardMaterial({ color: 0x60a5fa, roughness: 0.75, side: THREE.DoubleSide });
    const flagWhtMat = new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.75, side: THREE.DoubleSide });
    const stripeGeo = new THREE.PlaneGeometry(1.7, 0.34);
    const s1 = new THREE.Mesh(stripeGeo, flagSkyMat);
    s1.position.set(-13.35, 5.75, 13.8);
    const s2 = new THREE.Mesh(stripeGeo, flagWhtMat);
    s2.position.set(-13.35, 5.41, 13.8);
    const s3 = new THREE.Mesh(stripeGeo, flagSkyMat);
    s3.position.set(-13.35, 5.07, 13.8);
    group.add(fPole, s1, s2, s3);
    disposables.push(fPoleGeo, flagSkyMat, flagWhtMat, stripeGeo);

    // Concrete practice rubble pile (center-right)
    addSlab(7.5, -4.5, 6.4, 0.85, 5.2, -0.35, 0.12, -0.08, darkSlabMat, true, 0.25);
    addSlab(8.2, -5.0, 5.6, 0.55, 4.4, -0.22, -0.1, 0.11, rubbleMat, false, 1.3);
    addRebarCluster(5.4, groundHeightAt(5.4, -3.2) + 0.9, -3.2, 5);

    // Classic IRO concrete culvert pipe array for scent & bark-alert drills
    const pipeGeo = new THREE.CylinderGeometry(0.92, 0.92, 2.8, 20, 1, true);
    pipeGeo.rotateX(Math.PI / 2);
    const pipeMat = applyWorldSurface(
      new THREE.MeshStandardMaterial({
        map: rubbleSet.map, bumpMap: rubbleSet.bumpMap, roughnessMap: rubbleSet.roughnessMap, roughness: 1, metalness: 0, side: THREE.DoubleSide,
      }),
      { ...blockOpts, dust: 0.3 }
    );
    culverts.forEach(([px, pz, ry]) => {
      const m = new THREE.Mesh(pipeGeo, pipeMat);
      m.position.set(px, groundHeightAt(px, pz) + 0.86, pz);
      m.rotation.y = ry;
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
    });
    disposables.push(pipeGeo, pipeMat);

    // Wooden orange-striped A-Frame agility ramp (classic IRO/ACECC obstacle!)
    const aFrame = new THREE.Group();
    aFrame.position.set(-13.8, groundHeightAt(-13.8, 4.5), 4.5);
    aFrame.rotation.y = 0.72;
    const rampGeo = new THREE.BoxGeometry(1.15, 0.08, 3.2);
    const rampL = new THREE.Mesh(rampGeo, coneOrangeMat);
    rampL.position.set(0, 0.95, 1.05);
    rampL.rotation.x = 0.62;
    rampL.castShadow = true;
    const rampR = new THREE.Mesh(rampGeo, coneOrangeMat);
    rampR.position.set(0, 0.95, -1.05);
    rampR.rotation.x = -0.62;
    rampR.castShadow = true;
    // Anti-slip wood cleats along the ramp
    const cleatGeo = new THREE.BoxGeometry(1.1, 0.05, 0.08);
    for (let c = -3; c <= 3; c++) {
      const cl = new THREE.Mesh(cleatGeo, woodMat);
      cl.position.set(0, 0.95 + c * 0.24, 1.05 - c * 0.31);
      cl.rotation.x = 0.62;
      aFrame.add(cl);
    }
    aFrame.add(rampL, rampR);
    group.add(aFrame);
    colliders.push({ minX: -15.4, maxX: -12.2, minZ: 2.9, maxZ: 6.1 });
    disposables.push(rampGeo, cleatGeo);

    // Agility balance seesaw & low hurdle
    const plankGeo = new THREE.BoxGeometry(3.8, 0.1, 0.42);
    const fulcrumGeo = new THREE.CylinderGeometry(0.32, 0.42, 0.56, 8);
    const fulc = new THREE.Mesh(fulcrumGeo, hazardMat);
    fulc.position.set(12.2, groundHeightAt(12.2, 3.5) + 0.28, 3.5);
    const plank = new THREE.Mesh(plankGeo, woodMat);
    plank.position.set(12.2, groundHeightAt(12.2, 3.5) + 0.6, 3.5);
    plank.rotation.z = 0.14;
    plank.rotation.y = 0.4;
    plank.castShadow = true;
    group.add(fulc, plank);
    disposables.push(plankGeo, fulcrumGeo);

    // Compound perimeter fence posts & galvanized top rail
    const postGeo = new THREE.CylinderGeometry(0.06, 0.06, 2.5, 6);
    const fenceTex = createChainLinkTexture();
    fenceTex.repeat.set(Math.round((2 * Math.PI * 26) / 0.5), 4);
    disposables.push(fenceTex);
    const wireMat = new THREE.MeshStandardMaterial({
      map: fenceTex,
      roughness: 0.5,
      metalness: 0.5,
      transparent: true,
      alphaTest: 0.02,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const postCount = 24;
    const fenceR = 26;
    const posts = new THREE.InstancedMesh(postGeo, rustMat, postCount);
    const fDummy = new THREE.Object3D();
    for (let i = 0; i < postCount; i++) {
      const ang = (i / postCount) * Math.PI * 2;
      const fx = Math.cos(ang) * fenceR;
      const fz = Math.sin(ang) * fenceR;
      fDummy.position.set(fx, groundHeightAt(fx, fz) + 1.25, fz);
      fDummy.rotation.set(0, 0, 0);
      fDummy.scale.set(1, 1, 1);
      fDummy.updateMatrix();
      posts.setMatrixAt(i, fDummy.matrix);
    }
    posts.instanceMatrix.needsUpdate = true;
    posts.computeBoundingSphere();
    const fenceRingGeo = new THREE.CylinderGeometry(fenceR, fenceR, 2.2, 24, 1, true);
    const fenceMesh = new THREE.Mesh(fenceRingGeo, wireMat);
    fenceMesh.position.y = 1.1;
    fenceMesh.userData.solid = true;
    group.add(posts, fenceMesh);
    disposables.push(postGeo, wireMat, fenceRingGeo);

    // Eucalyptus and pine windbreak behind the fence
    const broad: TreePlacement[] = [];
    const pines: TreePlacement[] = [];
    const treeN = 46;
    for (let i = 0; i < treeN; i++) {
      const ang = (i / treeN) * Math.PI * 2 + 0.08;
      const d = 31 + rand() * 24;
      const tx = Math.cos(ang) * d, tz = Math.sin(ang) * d;
      (rand() < 0.62 ? broad : pines).push({ x: tx, y: groundHeightAt(tx, tz), z: tz, s: 0.95 + rand() * 0.75 });
    }
    group.add(buildTrees('broadleaf', broad, rand, false, disposables), buildTrees('pine', pines, rand, false, disposables));
  } else if (arch === 'urban') {
    addCommandTent(-10.5, 19.5, 0.35);
    addHazardBarricade(7.2, 16.2, -0.3);
    addShoringStack(-5.5, 13.8, 0.2);

    // Authentic fractured pancake-collapsed residential slabs + exposed concrete columns & stairwell
    addSlab(-11, 2.5, 9.2, 1.0, 6.2, 0.14, 0.12, -0.09, darkSlabMat, true, 0.2);
    addSlab(-11.4, 2.0, 8.6, 0.65, 5.4, 0.22, -0.1, 0.08, rubbleMat, false, 1.35);
    addSlab(-10.8, 1.6, 7.2, 0.55, 4.6, -0.05, 0.16, 0.04, darkSlabMat, false, 2.25);
    addWindowedFacade(-13.8, 3.6, 1.28, 2, 2, 0.08);
    addExposedColumn(-7.8, 5.1, 3.8, 1.24, 0.42, -0.2);
    addRebarCluster(-7.2, groundHeightAt(-7.2, 4.0) + 1.1, 4.0, 7);

    // East collapsed tower corner with genuine windowed facade wall + diagonal stairwell
    addSlab(12.2, -5.8, 9.8, 1.2, 6.8, -0.35, -0.14, 0.12, rubbleMat, true, 0.3);
    addSlab(12.5, -6.2, 8.2, 0.7, 5.8, -0.28, 0.12, -0.06, darkSlabMat, false, 1.6);
    addSlab(11.4, -5.4, 6.2, 0.55, 4.8, -0.45, -0.18, 0.1, rubbleMat, false, 2.55);
    addWindowedFacade(15.6, -5.5, -1.35, 3, 2, -0.06);
    addCollapsedStair(8.9, -2.5, -0.62);
    addExposedColumn(9.6, -7.8, 4.2, -1.18, 0.3, 0.25);
    addRebarCluster(8.4, groundHeightAt(8.4, -4.0) + 1.3, -4.0, 8);

    // North shattered balcony wall + standing damaged windowed apartment shell
    addWindowedFacade(-3.2, -17.2, 0.06, 2, 4, 0.1);
    addSlab(-2.2, -14.8, 6.8, 0.65, 4.2, -0.18, 0.12, -0.08, darkSlabMat, false, 1.2);
    addExposedColumn(-6.8, -13.6, 3.4, 1.32, -0.5, 0.15);
    addRebarCluster(-1.0, groundHeightAt(-1, -13.5) + 1.4, -13.5, 6);

    // Fallen bent urban streetlamp across foreground avenue
    addFallenStreetlamp(-1.8, 9.4, 0.78);
    addJerseyBarrier(2.2, 13.8, -0.28);

    // Crushed dust-coated sedan on the street edge
    const carGroup = new THREE.Group();
    const gyCar = groundHeightAt(6.2, 11.2);
    carGroup.position.set(6.2, gyCar, 11.2);
    carGroup.rotation.y = -0.58;
    const carBodyMat = new THREE.MeshPhysicalMaterial({
      color: 0x525b64,
      roughness: 0.56,
      metalness: 0.58,
      clearcoat: 0.35,
      clearcoatRoughness: 0.45,
    });
    const glassMat = new THREE.MeshStandardMaterial({ color: 0x1a222c, roughness: 0.16, metalness: 0.8 });
    const tireMat = new THREE.MeshStandardMaterial({ color: 0x16171a, roughness: 0.92, metalness: 0.05 });
    const rimMat = new THREE.MeshStandardMaterial({ color: 0x9ca3af, roughness: 0.35, metalness: 0.8 });
    const cBodyGeo = new THREE.BoxGeometry(1.88, 0.66, 4.28);
    const cTopGeo = new THREE.BoxGeometry(1.58, 0.52, 2.08);
    const wGeo = new THREE.CylinderGeometry(0.32, 0.32, 0.25, 14);
    wGeo.rotateZ(Math.PI / 2);
    const cRimGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.27, 10);
    cRimGeo.rotateZ(Math.PI / 2);
    const bodyM = new THREE.Mesh(cBodyGeo, carBodyMat);
    bodyM.position.y = 0.58;
    bodyM.castShadow = true;
    const topM = new THREE.Mesh(cTopGeo, glassMat);
    topM.position.set(0, 1.04, -0.22);
    topM.rotation.z = -0.14; // Crushed roof
    const crushSlabGeo = createFracturedSlabGeo(2.4, 0.34, 1.8, 303, 0.14);
    const crushSlab = new THREE.Mesh(crushSlabGeo, rubbleMat);
    crushSlab.position.set(0.25, 1.44, -0.2);
    crushSlab.rotation.set(0.1, 0.24, -0.16);
    crushSlab.castShadow = true;
    carGroup.add(bodyM, topM, crushSlab);
    [
      [-0.92, 0.32, 1.28],
      [0.92, 0.32, 1.28],
      [-0.92, 0.32, -1.28],
      [0.92, 0.32, -1.28],
    ].forEach(([wx, wy, wz]) => {
      const w = new THREE.Mesh(wGeo, tireMat);
      w.position.set(wx, wy, wz);
      const r = new THREE.Mesh(cRimGeo, rimMat);
      r.position.set(wx, wy, wz);
      carGroup.add(w, r);
    });
    group.add(carGroup);
    disposables.push(carBodyMat, glassMat, tireMat, rimMat, cBodyGeo, cTopGeo, wGeo, cRimGeo, crushSlabGeo);

    group.add(buildCityBlocks(17, groundHeightAt, rand, darkSlabMat, disposables));
  } else if (arch === 'rural') {
    addCommandTent(-10.5, 19.5, 0.35);
    addHazardBarricade(7.2, 16.2, -0.3);
    addShoringStack(-5.5, 14.2, 0.25);
    // Collapsed adobe courtyard walls & exposed cedar roof beams
    addSlab(10, 5.2, 7.6, 2.2, 0.85, -0.45, 0.08, 0.05, rubbleMat, true);
    addSlab(12.2, 6.8, 0.85, 2.4, 5.5, -0.45, -0.05, 0.1, darkSlabMat, true);
    addSlab(-12.5, -3.2, 8.8, 2.6, 1.0, 0.55, 0.05, -0.08, rubbleMat, true);
    addSlab(-14.2, -1.2, 6.5, 1.9, 0.9, 1.15, 0.08, 0, darkSlabMat, true);
    addSlab(2.0, -15.5, 10.2, 2.8, 1.2, 0.1, 0.15, 0.04, rubbleMat, true);

    // Fallen cedar beams
    const beamGeo = new THREE.CylinderGeometry(0.11, 0.13, 5.2, 8);
    disposables.push(beamGeo);
    const beamCoords: Array<[number, number, number, number]> = [
      [8.6, 6.4, 0.8, 0.6],
      [9.4, 5.8, -0.5, 0.9],
      [-11.2, -1.6, 0.95, 0.5],
      [1.2, -13.2, 1.1, 0.4],
      [-4.8, 9.2, 0.6, 1.15],
    ];
    beamCoords.forEach(([bx, bz, rx, ry]) => {
      if (scenario.victims.some((v) => Math.hypot(v.position[0] - bx, v.position[2] - bz) < 3.1)) return;
      const m = new THREE.Mesh(beamGeo, woodMat);
      m.position.set(bx, groundHeightAt(bx, bz) + 0.95, bz);
      m.rotation.set(rx, ry, 0.35);
      m.castShadow = true;
      group.add(m);
    });

    // Outer village ruins along the hillsides, seated in the slope, plus scattered trees
    for (let i = 0; i < 13; i++) {
      const ang = (i / 13) * Math.PI * 2 + 0.2;
      const dist = 38 + rand() * 18;
      buildAdobeRuin(Math.cos(ang) * dist, Math.sin(ang) * dist, rand() * Math.PI);
    }
    const trees: TreePlacement[] = [];
    for (let i = 0; i < 30; i++) {
      const ang = rand() * Math.PI * 2, d = 34 + rand() * 34;
      const tx = Math.cos(ang) * d, tz = Math.sin(ang) * d;
      trees.push({ x: tx, y: groundHeightAt(tx, tz), z: tz, s: 0.5 + rand() * 0.45 });
    }
    group.add(buildTrees('broadleaf', trees, rand, false, disposables));
  } else {
    // ALPINE / RAINFOREST LANDSLIDE: Crushed timber mountain refuge + granite landslide boulders
    addCommandTent(-10.5, 19.5, 0.38);
    addHazardBarricade(7.2, 16.4, -0.26);
    addShoringStack(-5.8, 14.0, 0.22);
    addSlab(10.8, -3.5, 6.8, 2.4, 4.8, -0.62, 0.18, -0.15, woodMat, true);
    addSlab(11.5, -3.2, 7.6, 0.32, 5.8, -0.6, -0.35, 0.25, darkSlabMat, false, 1.9);

    // Hero fractured granite boulders
    const boulderGeos = [1, 2, 3].map((k) => buildBoulderGeometry(k));
    disposables.push(...boulderGeos);
    const heroBoulders: Array<[number, number, number]> = [
      [-9.6, 4.4, 1.35],
      [-1.5, -15.4, 1.65],
      [6.8, 9.6, 0.85],
      [-13.5, -9.2, 2.1],
      [14.2, 7.8, 1.8],
      [-6.5, -9.0, 1.05],
    ];
    // Boulders come to rest beside the voids, never through them
    for (const b of heroBoulders) for (const v of scenario.victims) {
      const dx = b[0] - v.position[0], dz = b[1] - v.position[2], gap = Math.hypot(dx, dz), need = b[2] * 1.75 + 1.7;
      if (gap < need) {
        const ang = gap < 0.05 ? 2.2 : Math.atan2(dz, dx);
        b[0] = v.position[0] + Math.cos(ang) * need;
        b[1] = v.position[2] + Math.sin(ang) * need;
      }
    }
    heroBoulders.forEach(([bx, bz, sc], bi) => {
      const m = new THREE.Mesh(boulderGeos[bi % 3], bi % 2 ? darkSlabMat : rubbleMat);
      m.position.set(bx, groundHeightAt(bx, bz) + sc * 0.72, bz);
      m.scale.set(sc * (0.9 + rand() * 0.35), sc * (0.7 + rand() * 0.3), sc * (0.9 + rand() * 0.35));
      m.rotation.set(rand() * 2, rand() * 3, rand() * 2);
      m.castShadow = true;
      m.receiveShadow = true;
      group.add(m);
      const half = sc * 1.1;
      colliders.push({ minX: bx - half, maxX: bx + half, minZ: bz - half, maxZ: bz + half });
    });

    // Pine forest around the slide path, thinner to the north where the mountain came down
    const pines: TreePlacement[] = [];
    for (let i = 0; i < 96; i++) {
      const ang = rand() * Math.PI * 2;
      const dist = 27 + rand() * 38;
      const tx = Math.cos(ang) * dist, tz = Math.sin(ang) * dist;
      if (tz < -10 && Math.abs(tx) < 16) continue;
      pines.push({ x: tx, y: groundHeightAt(tx, tz), z: tz, s: 0.85 + rand() * 0.8 });
    }
    group.add(buildTrees('pine', pines, rand, snowy, disposables));
    heroBoulders.forEach(([bx, bz, sc]) => heaps.push({ x: bx, z: bz, r: sc * 2.1 }));
  }

  // 3. Rubble: mounds that seat every collapse plus loose debris from fists to furniture
  for (const v of scenario.victims) if (arch !== 'training') heaps.push({ x: v.position[0], z: v.position[2] - 0.6, r: 3.1 });
  const heapGeo = buildHeapGeometry(heaps, groundHeightAt, rand, scenario.victims.map((v) => [v.position[0], v.position[2]]));
  if (heapGeo) {
    const heapMesh = new THREE.Mesh(heapGeo, arch === 'urban' || arch === 'training' ? rubbleMat : groundMat);
    heapMesh.receiveShadow = true;
    group.add(heapMesh);
    disposables.push(heapGeo);
  }
  const clearings: Array<[number, number, number]> = [[scenario.spawnPos[0], scenario.spawnPos[2], 3.4]];
  for (const v of scenario.victims) clearings.push([v.position[0], v.position[2] + 0.6, 0.9]);
  group.add(
    buildDebris(
      quality.density * (arch === 'training' ? 0.5 : 1), heaps, 31, clearings, groundHeightAt, rubbleMat,
      arch === 'alpine' ? null : arch === 'rural' ? 0xb0683f : 0xa8573c, rand, disposables
    )
  );

  // 4. Orange SAR safety cones & perimeter posts marking the Base of Operations
  const coneGeo = new THREE.ConeGeometry(0.22, 0.62, 10);
  const bandGeo = new THREE.CylinderGeometry(0.11, 0.14, 0.12, 10);
  const baseGeo = new THREE.BoxGeometry(0.46, 0.05, 0.46);
  disposables.push(coneGeo, bandGeo, baseGeo);

  const coneCoords: Array<[number, number]> = [
    [-4.2, 18.2],
    [4.2, 18.2],
    [-9.5, 11.5],
    [9.5, 11.5],
    [-16.0, 2.0],
    [16.0, 2.0],
  ];
  coneCoords.forEach(([cx, cz]) => {
    const cg = new THREE.Group();
    cg.position.set(cx, groundHeightAt(cx, cz), cz);
    const base = new THREE.Mesh(baseGeo, rustMat);
    base.position.y = 0.025;
    const cone = new THREE.Mesh(coneGeo, coneOrangeMat);
    cone.position.y = 0.33;
    cone.castShadow = true;
    const band = new THREE.Mesh(bandGeo, reflectMat);
    band.position.y = 0.38;
    cg.add(base, cone, band);
    group.add(cg);
  });

  // Barrier tape strung between stakes on both sides of the entry, sagging and twisting a little
  const tapeTex = createBarrierTapeTexture();
  tapeMat.map = tapeTex;
  tapeMat.color.setHex(0xffffff);
  const stakeGeo = new THREE.CylinderGeometry(0.018, 0.022, 1.15, 6);
  disposables.push(tapeTex, stakeGeo);
  for (const side of [-1, 1]) {
    const stakes: Array<[number, number]> = [[side * 2.6, 17.9], [side * 5.4, 18.3], [side * 8.3, 17.6]];
    stakes.forEach(([sx, sz], si) => {
      const st = new THREE.Mesh(stakeGeo, rustMat);
      st.position.set(sx, groundHeightAt(sx, sz) + 0.52, sz);
      st.rotation.z = (rand() - 0.5) * 0.14;
      st.castShadow = true;
      group.add(st);
      if (!si) return;
      const [px, pz] = stakes[si - 1];
      const N = 18, pos: number[] = [], uv: number[] = [], idx: number[] = [];
      const len = Math.hypot(sx - px, sz - pz);
      for (let k = 0; k <= N; k++) {
        const t = k / N, x = px + (sx - px) * t, z = pz + (sz - pz) * t;
        const y = groundHeightAt(px, pz) * (1 - t) + groundHeightAt(sx, sz) * t + 0.98 - Math.sin(t * Math.PI) * 0.16;
        const tw = Math.sin(t * Math.PI * 2.0) * 0.5;
        for (const e of [-1, 1]) {
          pos.push(x, y + e * 0.036 * Math.cos(tw), z + e * 0.036 * Math.sin(tw));
          uv.push((t * len) / 0.6, (e + 1) / 2);
        }
        if (k < N) { const b = k * 2; idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3); }
      }
      const tg = new THREE.BufferGeometry();
      tg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
      tg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      tg.setIndex(idx);
      tg.computeVertexNormals();
      const strip = new THREE.Mesh(tg, tapeMat);
      strip.userData.soft = true;
      group.add(strip);
      disposables.push(tg);
    });
  }

  // 5. Victim Void Sites + Live Diegetic INSARAG Marking Boards
  const paintGeo = new THREE.PlaneGeometry(1.02, 1.02);
  const flagGeo = new THREE.CapsuleGeometry(0.022, 0.15, 4, 10);
  flagGeo.rotateZ(1.35);
  disposables.push(paintGeo, flagGeo);

  for (const v of scenario.victims) {
    const gy = groundHeightAt(v.position[0], v.position[2]);
    // Concrete/rock marking panel perched on rubble face
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 512;
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
    disposables.push(tex);

    // A broken wall panel leaning in the rubble; paint sits on it only once the team marks the spot
    const paintMat = new THREE.MeshStandardMaterial({ map: tex, transparent: true, roughness: 0.62, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2 });
    disposables.push(paintMat);
    const my = groundHeightAt(v.markingOffset[0], v.markingOffset[2]);
    const panelH = Math.min(1.75, v.markingOffset[1] + 0.3);
    const holder = new THREE.Group();
    holder.position.set(v.markingOffset[0], my + panelH / 2 - 0.3, v.markingOffset[2]);
    holder.rotation.set(-0.1, v.markingRotationY, (rand() - 0.5) * 0.12, 'YXZ');
    const panelGeo = createFracturedSlabGeo(1.7, panelH, 0.2, 811 + v.position[0] * 3, 0.17);
    const panel = new THREE.Mesh(panelGeo, rand() < 0.5 ? rubbleMat : darkSlabMat);
    panel.castShadow = true;
    panel.receiveShadow = true;
    const board = new THREE.Mesh(paintGeo, paintMat);
    board.position.set(0, panelH / 2 - 0.62, 0.125);
    board.visible = false;
    holder.add(panel, board);
    group.add(holder);
    disposables.push(panelGeo);

    // Subtle void beacon indicator (emissive amber until confirmed/cleared)
    const beaconMat = new THREE.MeshStandardMaterial({
      color: v.isLive ? 0xf59e0b : 0x9ca3af,
      emissive: 0x000000,
      emissiveIntensity: 0,
      roughness: 0.3,
    });
    disposables.push(beaconMat);
    const beacon = new THREE.Mesh(flagGeo, beaconMat);
    // A light stick on the lip of the void, where a rescuer would leave it
    beacon.position.set(
      v.position[0] + Math.sin(v.markingRotationY) * 1.02, gy + (v.isLive ? 1.34 : 0.6), v.position[2] + Math.cos(v.markingRotationY) * 1.02
    );
    beacon.visible = false; // Only revealed when K9 alerts or player confirms!
    group.add(beacon);

    let trapped: THREE.Object3D | null = null, cover: THREE.Object3D | null = null;
    // Subtle survivor clutter prop at false scent pocket (backpack/crate)
    if (!v.isLive) {
      const propGeo = new THREE.BoxGeometry(0.65, 0.42, 0.55);
      const propMat = new THREE.MeshStandardMaterial({ color: 0x3b4d5e, roughness: 0.9 });
      const prop = new THREE.Mesh(propGeo, propMat);
      prop.position.set(v.position[0], gy + 0.24, v.position[2]);
      prop.rotation.y = 0.5;
      prop.castShadow = true;
      group.add(prop);
      disposables.push(propGeo, propMat);
    } else {
      const hidden = Boolean(OPS[scenario.id].areas.find((a) => a.spec === v.id)?.hidden);
      // Build an inaccessible low-clearance fractured void chamber with a realistic trapped survivor
      // Handler is blocked by roof slab height/collider while K9 can enter and broadcast K9-CAM!
      const voidGroup = new THREE.Group();
      voidGroup.position.set(v.position[0], gy, v.position[2]);
      voidGroup.rotation.y = v.markingRotationY;

      const roofGeo = createFracturedSlabGeo(2.8, 0.38, 2.6, 511 + v.position[0] * 13, 0.14);
      const sideGeo = createFracturedSlabGeo(0.36, 1.08, 2.55, 617 + v.position[2] * 9, 0.1);
      const backGeo = createFracturedSlabGeo(2.8, 1.12, 0.34, 719 + v.position[0] * 7, 0.1);
      const roof = new THREE.Mesh(roofGeo, darkSlabMat);
      roof.position.set(0, 1.1, -0.3);
      roof.rotation.x = 0.09;
      roof.castShadow = true;
      roof.receiveShadow = true;
      const wallL = new THREE.Mesh(sideGeo, rubbleMat);
      wallL.position.set(-1.24, 0.52, -0.3);
      wallL.castShadow = true;
      const wallR = new THREE.Mesh(sideGeo, rubbleMat);
      wallR.position.set(1.24, 0.52, -0.3);
      wallR.castShadow = true;
      const wallB = new THREE.Mesh(backGeo, darkSlabMat);
      wallB.position.set(0, 0.52, -1.48);
      // Inside a practice culvert the pipe itself is the shelter
      const inPipe = arch === 'training' && culverts.some(([px, pz]) => Math.hypot(px - v.position[0], pz - v.position[2]) < 1.2);
      if (!inPipe) voidGroup.add(roof, wallL, wallR, wallB);

      // Bent rebar hanging slightly inside the broken ceiling edge
      for (let rb = 0; rb < (inPipe ? 0 : 3); rb++) {
        const bar = new THREE.Mesh(rebarGeo, rustMat);
        bar.scale.set(0.8, 0.45, 0.8);
        bar.position.set(-0.7 + rb * 0.72, 0.92, 0.65);
        bar.rotation.set(0.65, 0, (rb - 1) * 0.25);
        voidGroup.add(bar);
      }

      const survivor = buildSurvivor(v.position[0] + v.position[2] * 3, disposables);
      survivor.position.set(-0.08, 0.02, -0.72);
      survivor.rotation.y = 0.16;
      voidGroup.add(survivor);
      trapped = survivor;
      survivor.visible = !hidden;
      if (hidden) {
        // Buried behind fallen slabs: nothing to see, only scent gets out
        const pile = new THREE.Group();
        const chunks: Array<[number, number, number, number, number, number, number, number]> = [
          [-0.45, 0.34, -0.42, 1.2, 0.2, 0.95, 0.55, 0.2], [0.5, 0.3, -0.35, 1.0, 0.22, 0.9, -0.5, -0.25], [0.02, 0.18, 0.02, 0.8, 0.26, 0.6, 0.2, 0.5], [0.05, 0.62, -0.75, 1.5, 0.18, 0.8, 0.1, -0.1],
        ];
        for (const [cx, cy, cz, sw, sh, sd, rz, ry] of chunks) {
          const g = createFracturedSlabGeo(sw, sh, sd, 901 + v.position[0] * 5 + cx * 40, 0.2);
          const m = new THREE.Mesh(g, cy > 0.3 ? rubbleMat : darkSlabMat);
          m.position.set(cx, cy, cz);
          m.rotation.set(0.12, ry, rz);
          m.castShadow = true;
          m.receiveShadow = true;
          pile.add(m);
          disposables.push(g);
        }
        voidGroup.add(pile);
        cover = pile;
      }
      group.add(voidGroup);

      // Low-clearance collider prevents human handler from stepping inside the void,
      // while K9 navigation crawls right in and broadcasts live K9-CAM!
      colliders.push({
        minX: v.position[0] - 0.95,
        maxX: v.position[0] + 0.95,
        minZ: v.position[2] - 0.95,
        maxZ: v.position[2] + 0.95,
        humanOnly: true,
      });

      disposables.push(
        roofGeo, sideGeo, backGeo,
      );
    }

    victimNodes.push({
      spec: v,
      markingCanvas: canvas,
      markingTexture: tex,
      markingMesh: board,
      beaconLight: beacon,
      beaconMat,
      confirmed: false,
      marked: false,
      dismissed: false,
      trapped,
      cover,
    });
  }

  // 6. Photographic horizon that takes on the haze and light of the current weather
  const backdrop = buildBackdrop(PANORAMA_BY_ARCHETYPE[arch], arch, anisotropy);
  group.add(backdrop.mesh);

  // 7. Grounded extra realism details: corrugated roofing sheets, sandbags, & dry scrub tufts
  // Corrugated zinc roofing, buckled where it fell
  const sheetGeo = new THREE.BoxGeometry(2.4, 0.012, 1.3, 72, 1, 4);
  const shp = sheetGeo.attributes.position;
  for (let i = 0; i < shp.count; i++) {
    const x = shp.getX(i), z = shp.getZ(i);
    shp.setY(i, shp.getY(i) + Math.sin(x * 62) * 0.014 + 0.07 * Math.sin(z * 2.3 + x * 0.9) + 0.05 * Math.max(0, x - 0.6) * Math.cos(z * 3));
  }
  sheetGeo.computeVertexNormals();
  const sheetMat = new THREE.MeshStandardMaterial({ color: 0x626b73, roughness: 0.55, metalness: 0.68 });
  for (let i = 0; i < 6; i++) {
    const sm = new THREE.Mesh(sheetGeo, sheetMat);
    const sx = (rand() - 0.5) * 28;
    const sz = (rand() - 0.5) * 22;
    sm.position.set(sx, groundHeightAt(sx, sz) + 0.06, sz);
    sm.rotation.set((rand() - 0.5) * 0.12, rand() * Math.PI, (rand() - 0.5) * 0.1);
    sm.castShadow = true;
    sm.receiveShadow = true;
    group.add(sm);
  }
  disposables.push(sheetGeo, sheetMat);

  if (!snowy) {
    const spots = (): [number, number] | null => {
      const ang = rand() * Math.PI * 2, d = (arch === 'urban' ? 14 : 5) + Math.sqrt(rand()) * 40;
      const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
      // Patches, thicker away from the trampled centre
      const patch = Math.sin(x * 0.37 + 1.3) * Math.cos(z * 0.31) + Math.sin(x * 0.13 - z * 0.17);
      if (patch + d * 0.045 < 0.75 + rand() * 0.9) return null;
      return [x, z];
    };
    const n = Math.round(quality.density * (arch === 'urban' ? 260 : arch === 'rural' ? 1700 : 2200));
    group.add(buildGrass(n, spots, groundHeightAt, arch === 'rural' ? 0.9 : arch === 'urban' ? 0.7 : 0.35, rand, disposables));
  }

  for (const npc of usarNpcs) npc.group.userData.person = true;
  const solids = new SolidField(group, scenario.playRadius + 1.5, groundHeightAt, getDeploymentZones(scenario).map((z) => [z.position[0], z.position[2]]));

  const keep = new Set<THREE.Object3D>([backdrop.mesh, terrainMesh]);
  for (const npc of usarNpcs) keep.add(npc.group);
  for (const v of victimNodes) { keep.add(v.markingMesh); keep.add(v.beaconLight); if (v.trapped) keep.add(v.trapped); if (v.cover) keep.add(v.cover); }
  batchStatic(group, keep, disposables);

  return {
    group,
    colliders,
    victimNodes,
    usarNpcs,
    groundHeightAt,
    backdrop,
    solids,
    dispose: () => {
      backdrop.dispose();
      for (const d of disposables) {
        d.dispose();
      }
      for (const npc of usarNpcs) {
        npc.dispose();
      }
    },
  };
}
