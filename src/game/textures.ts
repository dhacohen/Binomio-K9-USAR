import * as THREE from 'three';
import { BreedSpec } from './types';

function seededRand(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

export interface MaterialTextureSet {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

function configureTexture(
  canvas: HTMLCanvasElement,
  isColor: boolean,
  anisotropy: number,
  repeatX = 1,
  repeatY = 1
): THREE.CanvasTexture {
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(repeatX, repeatY);
  tex.colorSpace = isColor ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  tex.anisotropy = Math.max(1, Math.min(8, anisotropy));
  tex.needsUpdate = true;
  return tex;
}

export type SurfaceType =
  | 'concrete'
  | 'adobe'
  | 'granite'
  | 'asphalt'
  | 'dirt'
  | 'gravel'
  | 'snow_rock'
  | 'wood'
  | 'rust'
  | 'tarp'
  | 'hazard';

/**
 * High-resolution 512x512 procedural PBR texture generator (albedo, bump, roughness).
 */
export function createSurfaceTextureSet(
  type: SurfaceType,
  anisotropy: number,
  repeatX = 2,
  repeatY = 2
): MaterialTextureSet {
  const size = 512;
  const colorCanvas = document.createElement('canvas');
  const bumpCanvas = document.createElement('canvas');
  const roughCanvas = document.createElement('canvas');
  colorCanvas.width = bumpCanvas.width = roughCanvas.width = size;
  colorCanvas.height = bumpCanvas.height = roughCanvas.height = size;

  const cCtx = colorCanvas.getContext('2d')!;
  const bCtx = bumpCanvas.getContext('2d')!;
  const rCtx = roughCanvas.getContext('2d')!;
  const rand = seededRand(
    type.split('').reduce((acc, ch) => acc + ch.charCodeAt(0) * 19, 31)
  );

  const palettes: Record<SurfaceType, { base: string; alt: string[]; roughBase: number }> = {
    concrete: { base: '#8d8a82', alt: ['#6e6b64', '#a7a399', '#5a5853', '#bbb6ab', '#78746c'], roughBase: 228 },
    adobe: { base: '#a66942', alt: ['#875131', '#bf8154', '#693d24', '#cfa074', '#945d3b'], roughBase: 242 },
    granite: { base: '#6e7378', alt: ['#4f545a', '#8c9298', '#3c4045', '#a2a8ae', '#61666b'], roughBase: 210 },
    asphalt: { base: '#2f3235', alt: ['#222427', '#404347', '#53514b', '#3a3d40'], roughBase: 202 },
    dirt: { base: '#6c5944', alt: ['#564533', '#856e56', '#463829', '#75614a'], roughBase: 246 },
    gravel: { base: '#76726b', alt: ['#595650', '#948f86', '#46433e', '#a8a298', '#69655d'], roughBase: 235 },
    snow_rock: { base: '#b9c4cd', alt: ['#8e9ca8', '#dce6ee', '#59636b', '#a5b2bd'], roughBase: 192 },
    wood: { base: '#704f35', alt: ['#543a25', '#8f694a', '#3d2817', '#7f5b3d'], roughBase: 218 },
    rust: { base: '#5f3220', alt: ['#402115', '#85452a', '#2b2826', '#723a24'], roughBase: 170 },
    tarp: { base: '#4a533c', alt: ['#3b422f', '#5a6449', '#323828'], roughBase: 218 },
    hazard: { base: '#e85d04', alt: ['#1b1d20'], roughBase: 165 },
  };

  const p = palettes[type];
  cCtx.fillStyle = p.base;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = `rgb(${p.roughBase},${p.roughBase},${p.roughBase})`;
  rCtx.fillRect(0, 0, size, size);

  if (type === 'hazard') {
    // Diagonal USAR/ACECC orange & matte charcoal safety stripes
    cCtx.fillStyle = '#1b1d20';
    for (let x = -size; x < size * 2; x += 64) {
      cCtx.beginPath();
      cCtx.moveTo(x, 0);
      cCtx.lineTo(x + 32, 0);
      cCtx.lineTo(x + 32 - size, size);
      cCtx.lineTo(x - size, size);
      cCtx.closePath();
      cCtx.fill();
    }
    // Subtle scuffing/wear
    for (let i = 0; i < 600; i++) {
      cCtx.fillStyle = rand() > 0.5 ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.16)';
      cCtx.fillRect(rand() * size, rand() * size, 2 + rand() * 8, 1 + rand() * 3);
    }
  } else if (type === 'tarp') {
    // Woven ripstop canvas fabric
    cCtx.strokeStyle = 'rgba(0,0,0,0.14)';
    bCtx.strokeStyle = 'rgba(60,60,60,0.5)';
    cCtx.lineWidth = 1;
    bCtx.lineWidth = 1;
    for (let i = 0; i < size; i += 8) {
      cCtx.beginPath();
      cCtx.moveTo(i, 0);
      cCtx.lineTo(i, size);
      cCtx.stroke();
      cCtx.beginPath();
      cCtx.moveTo(0, i);
      cCtx.lineTo(size, i);
      cCtx.stroke();
    }
    for (let i = 0; i < 900; i++) {
      cCtx.fillStyle = p.alt[Math.floor(rand() * p.alt.length)];
      cCtx.globalAlpha = 0.08;
      cCtx.fillRect(rand() * size, rand() * size, 12 + rand() * 24, 12 + rand() * 24);
    }
    cCtx.globalAlpha = 1;
  } else if (type === 'wood') {
    for (let i = 0; i < 240; i++) {
      const y = rand() * size;
      const h = 1 + rand() * 4;
      cCtx.fillStyle = p.alt[Math.floor(rand() * p.alt.length)];
      cCtx.globalAlpha = 0.25 + rand() * 0.35;
      cCtx.fillRect(0, y, size, h);
      const bVal = Math.floor(85 + rand() * 80);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.fillRect(0, y, size, h);
    }
    // Wood knots
    for (let k = 0; k < 5; k++) {
      const kx = rand() * size;
      const ky = rand() * size;
      const grad = cCtx.createRadialGradient(kx, ky, 2, kx, ky, 14);
      grad.addColorStop(0, 'rgba(35,20,10,0.75)');
      grad.addColorStop(1, 'rgba(35,20,10,0)');
      cCtx.fillStyle = grad;
      cCtx.fillRect(kx - 16, ky - 16, 32, 32);
    }
    cCtx.globalAlpha = 1;
  } else if (type === 'gravel') {
    // Crisp compacted gravel pebbles for ACECC training compound
    for (let i = 0; i < 3800; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 1.8 + rand() * 4.6;
      cCtx.fillStyle = p.alt[Math.floor(rand() * p.alt.length)];
      cCtx.beginPath();
      cCtx.ellipse(x, y, r, r * (0.65 + rand() * 0.45), rand() * Math.PI, 0, Math.PI * 2);
      cCtx.fill();

      const bVal = Math.floor(90 + rand() * 140);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.beginPath();
      bCtx.arc(x, y, r * 0.9, 0, Math.PI * 2);
      bCtx.fill();
    }
  } else {
    // High-density multi-scale mottling + aggregate micro-grain
    for (let i = 0; i < 32; i++) {
      const gx = rand() * size;
      const gy = rand() * size;
      const rad = 45 + rand() * 90;
      const grad = cCtx.createRadialGradient(gx, gy, 5, gx, gy, rad);
      grad.addColorStop(0, rand() > 0.5 ? 'rgba(0,0,0,0.12)' : 'rgba(255,248,236,0.09)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      cCtx.fillStyle = grad;
      cCtx.fillRect(gx - rad, gy - rad, rad * 2, rad * 2);
    }

    for (let i = 0; i < 3600; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const w = 1 + rand() * (type === 'granite' || type === 'concrete' ? 8 : 13);
      const h = 1 + rand() * (type === 'adobe' ? 7 : 8);
      cCtx.fillStyle = p.alt[Math.floor(rand() * p.alt.length)];
      cCtx.globalAlpha = 0.14 + rand() * 0.24;
      cCtx.fillRect(x, y, w, h);

      const bVal = Math.floor(55 + rand() * 145);
      bCtx.fillStyle = `rgb(${bVal},${bVal},${bVal})`;
      bCtx.globalAlpha = 0.34;
      bCtx.fillRect(x, y, w, h);

      const rVal = Math.max(105, Math.min(255, Math.floor(p.roughBase - 42 + rand() * 64)));
      rCtx.fillStyle = `rgb(${rVal},${rVal},${rVal})`;
      rCtx.globalAlpha = 0.32;
      rCtx.fillRect(x, y, w, h);
    }
    cCtx.globalAlpha = 1;
    bCtx.globalAlpha = 1;
    rCtx.globalAlpha = 1;
  }

  // Adobe brick courses & recessed mortar
  if (type === 'adobe') {
    cCtx.strokeStyle = 'rgba(48,28,16,0.55)';
    bCtx.strokeStyle = 'rgba(15,15,15,0.88)';
    cCtx.lineWidth = 3;
    bCtx.lineWidth = 4;
    for (let row = 0; row < 12; row++) {
      const y = (row * size) / 12;
      cCtx.beginPath();
      cCtx.moveTo(0, y);
      cCtx.lineTo(size, y);
      cCtx.stroke();
      bCtx.beginPath();
      bCtx.moveTo(0, y);
      bCtx.lineTo(size, y);
      bCtx.stroke();
      const offset = (row % 2) * (size / 8);
      for (let col = 0; col < 4; col++) {
        const x = col * (size / 4) + offset;
        cCtx.beginPath();
        cCtx.moveTo(x, y);
        cCtx.lineTo(x, y + size / 12);
        cCtx.stroke();
        bCtx.beginPath();
        bCtx.moveTo(x, y);
        bCtx.lineTo(x, y + size / 12);
        bCtx.stroke();
      }
    }
  }

  // Multi-branching realistic structural fractures for concrete/asphalt/granite
  if (type === 'concrete' || type === 'asphalt' || type === 'granite') {
    const cracks = type === 'concrete' ? 14 : 9;
    for (let i = 0; i < cracks; i++) {
      let x = rand() * size;
      let y = rand() * size;
      cCtx.strokeStyle = 'rgba(22,22,22,0.56)';
      bCtx.strokeStyle = 'rgba(8,8,8,0.92)';
      cCtx.lineWidth = 1.2 + rand() * 1.8;
      bCtx.lineWidth = 2.2;
      cCtx.beginPath();
      bCtx.beginPath();
      cCtx.moveTo(x, y);
      bCtx.moveTo(x, y);
      for (let s = 0; s < 8; s++) {
        x += (rand() - 0.5) * 62;
        y += (rand() - 0.5) * 62;
        cCtx.lineTo(x, y);
        bCtx.lineTo(x, y);
      }
      cCtx.stroke();
      bCtx.stroke();
    }
    // Vertical damp/rebar rust streaks on concrete
    if (type === 'concrete') {
      for (let i = 0; i < 8; i++) {
        const sx = rand() * size;
        const grad = cCtx.createLinearGradient(sx, 0, sx, 160 + rand() * 240);
        grad.addColorStop(0, i % 3 === 0 ? 'rgba(98,54,32,0.22)' : 'rgba(35,35,32,0.24)');
        grad.addColorStop(1, 'rgba(35,35,32,0)');
        cCtx.fillStyle = grad;
        cCtx.fillRect(sx - 6, 0, 12 + rand() * 18, size);
      }
    }
  }

  // Asphalt lane dust & fine oil patches
  if (type === 'asphalt') {
    for (let i = 0; i < 24; i++) {
      const grad = cCtx.createRadialGradient(
        rand() * size,
        rand() * size,
        6,
        rand() * size,
        rand() * size,
        58
      );
      grad.addColorStop(0, i % 4 === 0 ? 'rgba(18,20,22,0.45)' : 'rgba(165,148,128,0.22)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      cCtx.fillStyle = grad;
      cCtx.fillRect(0, 0, size, size);
    }
  }

  return {
    map: configureTexture(colorCanvas, true, anisotropy, repeatX, repeatY),
    bumpMap: configureTexture(bumpCanvas, false, anisotropy, repeatX, repeatY),
    roughnessMap: configureTexture(roughCanvas, false, anisotropy, repeatX, repeatY),
  };
}

/**
 * Soft radial alpha contact shadow decal placed beneath K9 and key props.
 */
export function createContactShadowTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 4, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.56)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.24)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Soft volumetric dust/mist sprite texture for subtle drifting atmospheric plumes.
 */
export function createDustPlumeTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 8, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(218, 208, 192, 0.28)');
  grad.addColorStop(0.5, 'rgba(198, 188, 172, 0.12)');
  grad.addColorStop(1, 'rgba(180, 170, 158, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createBreedFurTexture(breed: BreedSpec, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(breed.id.length * 91 + breed.coatBase.charCodeAt(2) * 31);

  ctx.fillStyle = breed.coatBase;
  ctx.fillRect(0, 0, size, size);

  if (breed.coatPattern === 'saddle' || breed.coatPattern === 'malinois') {
    const grad = ctx.createLinearGradient(0, 0, 0, size);
    grad.addColorStop(0, breed.coatPattern === 'saddle' ? '#1a1614' : breed.coatSecondary);
    grad.addColorStop(0.45, breed.coatBase);
    grad.addColorStop(1, breed.coatSecondary);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  } else if (breed.coatPattern === 'tuxedo') {
    ctx.fillStyle = '#eceff1';
    ctx.fillRect(0, size * 0.62, size, size * 0.38);
    ctx.fillRect(size * 0.38, 0, size * 0.24, size * 0.35);
  } else if (breed.coatPattern === 'brittany') {
    // Authentic Bretón Español white coat with warm chestnut/orange patches & roan ticking
    ctx.fillStyle = '#f2efe9';
    ctx.fillRect(0, 0, size, size);
    const patchCenters = [
      [110, 120, 92, 68],
      [390, 140, 108, 76],
      [250, 340, 98, 62],
      [60, 410, 82, 58],
      [445, 395, 76, 60],
    ];
    patchCenters.forEach(([px, py, rx, ry]) => {
      const grad = ctx.createRadialGradient(px, py, rx * 0.2, px, py, Math.max(rx, ry));
      grad.addColorStop(0, breed.coatSecondary);
      grad.addColorStop(0.75, breed.coatSecondary);
      grad.addColorStop(1, 'rgba(168,75,30,0)');
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.ellipse(px, py, rx, ry, (rand() - 0.5) * 0.7, 0, Math.PI * 2);
      ctx.fill();
    });
    // Fine orange/liver roan ticking flecks across white coat
    for (let t = 0; t < 420; t++) {
      ctx.fillStyle = rand() > 0.35 ? 'rgba(168,75,30,0.42)' : 'rgba(122,51,18,0.3)';
      const tx = rand() * size;
      const ty = rand() * size;
      const tr = 1.2 + rand() * 3.1;
      ctx.beginPath();
      ctx.arc(tx, ty, tr, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  // Dense layered undercoat + guard hair strokes
  for (let i = 0; i < 7200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 5 + rand() * 14;
    const choice = rand();
    if (breed.coatPattern === 'tuxedo') {
      ctx.strokeStyle = y > size * 0.62 ? 'rgba(225,230,235,0.42)' : 'rgba(18,20,24,0.42)';
    } else if (breed.coatPattern === 'brittany') {
      ctx.strokeStyle = choice < 0.26 ? 'rgba(168,75,30,0.28)' : 'rgba(246,243,238,0.32)';
    } else if (choice < 0.35) {
      ctx.strokeStyle = breed.coatSecondary;
      ctx.globalAlpha = 0.28;
    } else if (choice < 0.56) {
      ctx.strokeStyle = breed.coatMask;
      ctx.globalAlpha = 0.16;
    } else {
      ctx.strokeStyle = breed.coatBase;
      ctx.globalAlpha = 0.34;
    }
    ctx.lineWidth = 1 + rand() * 0.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 3.5, y + len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  return configureTexture(canvas, true, anisotropy, 1, 1);
}

/**
 * Generates an authentic ICS / SCI tactical command whiteboard for the BoO tent.
 */
export function createIcsBoardTexture(
  teamCode: string,
  sectorCode: string,
  levelLabel: string,
  personnelCount: number,
  anisotropy: number
): THREE.CanvasTexture {
  const w = 512;
  const h = 320;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  // Matte whiteboard surface
  ctx.fillStyle = '#e8ecef';
  ctx.fillRect(0, 0, w, h);

  // Header strip
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, 52);
  ctx.fillStyle = '#e85d04';
  ctx.fillRect(0, 52, w, 6);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 26px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`SCI / ICS · ${teamCode}`, 18, 26);

  ctx.fillStyle = '#fdba74';
  ctx.font = 'bold 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'right';
  ctx.fillText(`${levelLabel} · ${personnelCount}P`, w - 18, 26);

  // Left side: sector tactical grid sketch
  ctx.strokeStyle = '#94a3b8';
  ctx.lineWidth = 1;
  for (let gx = 20; gx <= 240; gx += 44) {
    ctx.beginPath();
    ctx.moveTo(gx, 78);
    ctx.lineTo(gx, 290);
    ctx.stroke();
  }
  for (let gy = 78; gy <= 290; gy += 42) {
    ctx.beginPath();
    ctx.moveTo(20, gy);
    ctx.lineTo(240, gy);
    ctx.stroke();
  }
  // Rubble zones & wind arrow
  ctx.strokeStyle = '#ea580c';
  ctx.lineWidth = 3;
  ctx.strokeRect(52, 112, 64, 52);
  ctx.strokeRect(148, 152, 68, 66);
  ctx.fillStyle = 'rgba(234,88,12,0.18)';
  ctx.fillRect(52, 112, 64, 52);
  ctx.fillRect(148, 152, 68, 66);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.textAlign = 'left';
  ctx.fillText(`SECTOR ${sectorCode}`, 24, 96);
  ctx.fillStyle = '#0284c7';
  ctx.fillText('VIENTO ↗', 24, 272);

  // Right side: ICS org chart boxes
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(272, 82, 212, 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 15px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('COMANDANTE (IC)', 378, 99);

  const subBoxes: Array<[string, string, string]> = [
    ['K9 / BÚSQUEDA', '#ea580c', '#fff7ed'],
    ['ESTRUCTURAS / ING', '#2563eb', '#eff6ff'],
    ['MÉDICO / TRIAGE', '#dc2626', '#fef2f2'],
    ['LOGÍSTICA / BASE', '#16a34a', '#f0fdf4'],
  ];
  subBoxes.forEach(([label, border, bg], idx) => {
    const by = 132 + idx * 42;
    ctx.fillStyle = bg;
    ctx.fillRect(272, by, 212, 32);
    ctx.strokeStyle = border;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(272, by, 212, 32);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 13px "JetBrains Mono", monospace';
    ctx.fillText(label, 378, by + 16);
  });

  // Outer frame border
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 10;
  ctx.strokeRect(0, 0, w, h);

  return configureTexture(canvas, true, anisotropy, 1, 1);
}

export function createSarVestTexture(teamLabel: string, accent: string, anisotropy: number): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = accent;
  ctx.fillRect(0, 0, w, h);

  // Ripstop grid weave
  ctx.strokeStyle = 'rgba(0,0,0,0.14)';
  ctx.lineWidth = 1;
  for (let i = 0; i < w; i += 10) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, h);
    ctx.stroke();
  }
  for (let j = 0; j < h; j += 10) {
    ctx.beginPath();
    ctx.moveTo(0, j);
    ctx.lineTo(w, j);
    ctx.stroke();
  }

  // Dark matte webbing trim top & bottom
  ctx.fillStyle = '#181a1d';
  ctx.fillRect(0, 0, w, 30);
  ctx.fillRect(0, h - 30, w, 30);

  // Silver reflective safety strips
  ctx.fillStyle = '#dce3ea';
  ctx.fillRect(0, 44, w, 16);
  ctx.fillRect(0, h - 60, w, 16);

  // Side Velcro patch
  ctx.fillStyle = '#14171a';
  ctx.fillRect(142, 82, 228, 92);
  ctx.strokeStyle = '#383f47';
  ctx.lineWidth = 3;
  ctx.strokeRect(142, 82, 228, 92);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 44px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('K9 · USAR', 256, 114);

  ctx.fillStyle = '#fb923c';
  ctx.font = 'bold 20px "JetBrains Mono", monospace';
  ctx.fillText(teamLabel, 256, 154);

  return configureTexture(canvas, true, anisotropy, 1, 1);
}

/**
 * Draws an authentic INSARAG structural search marking onto a canvas.
 */
interface SprayKit {
  line: (x0: number, y0: number, x1: number, y1: number, width: number) => void;
  drip: (x: number, y: number, len: number) => void;
  text: (t: string, x: number, y: number, size: number, align?: CanvasTextAlign) => void;
}

/** Spray paint: soft overspray, a dense core, uneven edges and a few runs. */
function sprayKit(ctx: CanvasRenderingContext2D, seed: string): SprayKit {
  const rand = seededRand(seed.charCodeAt(0) * 19 + seed.charCodeAt(seed.length - 1) * 5 + 7);
  const paint = '255,92,10';
  return {
    line: (x0, y0, x1, y1, width) => {
      const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0) / 3);
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        const x = x0 + (x1 - x0) * t + (rand() - 0.5) * 2, y = y0 + (y1 - y0) * t + (rand() - 0.5) * 2;
        const r = width * (0.92 + rand() * 0.2);
        const g = ctx.createRadialGradient(x, y, 0, x, y, r);
        g.addColorStop(0, `rgba(${paint},0.62)`);
        g.addColorStop(0.55, `rgba(${paint},0.4)`);
        g.addColorStop(1, `rgba(${paint},0)`);
        ctx.fillStyle = g;
        ctx.fillRect(x - r, y - r, r * 2, r * 2);
        if (rand() < 0.35) {
          const a = rand() * Math.PI * 2, d = width * (0.9 + rand() * 0.9);
          ctx.fillStyle = `rgba(${paint},0.45)`;
          ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 1.6, 1.6);
        }
      }
    },
    drip: (x, y, len) => {
      ctx.strokeStyle = `rgba(${paint},0.8)`;
      ctx.lineWidth = 3;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (rand() - 0.5) * 3, y + len);
      ctx.stroke();
    },
    text: (t, x, y, size, align = 'center') => {
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(-0.03);
      ctx.font = `700 ${size}px "Barlow Condensed", "Arial Narrow", sans-serif`;
      ctx.textAlign = align;
      ctx.textBaseline = 'middle';
      ctx.lineJoin = 'round';
      ctx.strokeStyle = `rgba(${paint},0.3)`;
      ctx.lineWidth = size * 0.16;
      ctx.strokeText(t, 0, 0);
      ctx.fillStyle = `rgba(${paint},0.95)`;
      ctx.fillText(t, 0, 0);
      ctx.restore();
    },
  };
}

/** INSARAG victim marking: large V, live count below, depth and an arrow to the void. Struck out once removed. */
export function drawVictimMark(canvas: HTMLCanvasElement, code: string, depthMeters: number, extracted: boolean): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const k = sprayKit(ctx, code);
  k.line(150, 60, 256, 300, 17);
  k.line(362, 60, 256, 300, 17);
  k.drip(256, 306, 30);
  k.drip(158, 82, 26);
  k.text('L-1', 256, 372, 104);
  k.text(`${depthMeters.toFixed(1)} m`, 214, 456, 54);
  k.line(318, 456, 402, 456, 8);
  k.line(402, 456, 378, 436, 7);
  k.line(402, 456, 378, 476, 7);
  if (extracted) k.line(158, 392, 356, 350, 11);
}

export interface WorksiteBox {
  code: string;
  team: string;
  /** Search levels completed, oldest first, as in ASR 2. */
  levels: string[];
  date: string;
  /** One horizontal line through the box: no work left here. */
  closed: boolean;
  note?: string;
}

/** INSARAG worksite box: worksite, team, search level completed and date. */
export function drawWorksiteBox(canvas: HTMLCanvasElement, b: WorksiteBox): void {
  const ctx = canvas.getContext('2d')!;
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  const k = sprayKit(ctx, b.code);
  k.line(66, 62, 446, 56, 9);
  k.line(446, 56, 450, 420, 9);
  k.line(450, 420, 62, 426, 9);
  k.line(62, 426, 66, 62, 9);
  k.text(b.code, 256, 146, 138);
  k.text(b.team, 256, 250, 54);
  k.text(`${b.levels.join('  ')}  ${b.date}`, 256, 316, 50);
  if (b.note) k.text(b.note, 256, 380, 48);
  if (b.closed) k.line(40, 206, 474, 200, 10);
  k.drip(96, 430, 26);
}

/**
 * High-frequency directional hair-strand bump map so dog fur scatters light organically
 * instead of rendering as smooth plastic geometry.
 */
export function createBreedFurBumpTexture(seed: number, anisotropy: number): THREE.CanvasTexture {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(seed * 73 + 11);

  ctx.fillStyle = '#7a7a7a';
  ctx.fillRect(0, 0, size, size);

  for (let i = 0; i < 8500; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const len = 6 + rand() * 18;
    const bright = rand() > 0.45 ? 165 + Math.floor(rand() * 80) : 35 + Math.floor(rand() * 65);
    ctx.strokeStyle = `rgb(${bright},${bright},${bright})`;
    ctx.globalAlpha = 0.42;
    ctx.lineWidth = 0.8 + rand() * 1.1;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (rand() - 0.5) * 4, y + len * 0.5, x + (rand() - 0.5) * 5, y + len);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return configureTexture(canvas, false, anisotropy, 1, 1);
}

/**
 * Ripstop tactical fabric weave with dirt/dust wear, stitch lines, bump, and roughness maps.
 */
export function createTacticalFabricTextureSet(
  baseHex: number,
  anisotropy: number,
  dustAmount = 0.16
): MaterialTextureSet {
  const size = 512;
  const cCanvas = document.createElement('canvas');
  const bCanvas = document.createElement('canvas');
  const rCanvas = document.createElement('canvas');
  cCanvas.width = bCanvas.width = rCanvas.width = size;
  cCanvas.height = bCanvas.height = rCanvas.height = size;
  const cCtx = cCanvas.getContext('2d')!;
  const bCtx = bCanvas.getContext('2d')!;
  const rCtx = rCanvas.getContext('2d')!;
  const rand = seededRand(baseHex % 99991 + 42);

  const col = new THREE.Color(baseHex);
  const r0 = Math.round(col.r * 255);
  const g0 = Math.round(col.g * 255);
  const b0 = Math.round(col.b * 255);

  cCtx.fillStyle = `rgb(${r0},${g0},${b0})`;
  cCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);
  rCtx.fillStyle = '#d4d4d4';
  rCtx.fillRect(0, 0, size, size);

  // Ripstop crosshatch weave
  for (let i = 0; i < size; i += 8) {
    cCtx.strokeStyle = i % 32 === 0 ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.05)';
    cCtx.lineWidth = i % 32 === 0 ? 1.5 : 1;
    cCtx.beginPath();
    cCtx.moveTo(i, 0);
    cCtx.lineTo(i, size);
    cCtx.moveTo(0, i);
    cCtx.lineTo(size, i);
    cCtx.stroke();

    bCtx.strokeStyle = i % 32 === 0 ? '#a8a8a8' : '#646464';
    bCtx.lineWidth = i % 32 === 0 ? 1.6 : 0.8;
    bCtx.beginPath();
    bCtx.moveTo(i, 0);
    bCtx.lineTo(i, size);
    bCtx.moveTo(0, i);
    bCtx.lineTo(size, i);
    bCtx.stroke();
  }

  // Subtle fabric creases & ambient folds
  for (let f = 0; f < 16; f++) {
    const fy = rand() * size;
    const grad = cCtx.createLinearGradient(0, fy - 18, 0, fy + 18);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, f % 2 === 0 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.06)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    cCtx.fillStyle = grad;
    cCtx.fillRect(0, fy - 18, size, 36);
  }

  // Concrete dust patina on elbows/knees/seams
  for (let d = 0; d < 26; d++) {
    const dx = rand() * size;
    const dy = rand() * size;
    const dr = 18 + rand() * 55;
    const g = cCtx.createRadialGradient(dx, dy, 4, dx, dy, dr);
    g.addColorStop(0, `rgba(195,185,170,${dustAmount * (0.4 + rand() * 0.8)})`);
    g.addColorStop(1, 'rgba(195,185,170,0)');
    cCtx.fillStyle = g;
    cCtx.fillRect(dx - dr, dy - dr, dr * 2, dr * 2);
  }

  return {
    map: configureTexture(cCanvas, true, anisotropy, 1, 1),
    bumpMap: configureTexture(bCanvas, false, anisotropy, 1, 1),
    roughnessMap: configureTexture(rCanvas, false, anisotropy, 1, 1),
  };
}

/**
 * Gritty weathered skin face texture with eyes, brows, stubble & dust smudges.
 */
export function createTacticalFaceTexture(skinHex: string, anisotropy: number): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const rand = seededRand(skinHex.charCodeAt(2) * 131);

  ctx.fillStyle = skinHex;
  ctx.fillRect(0, 0, size, size);

  // Subtle skin pores & dirt smudges
  for (let i = 0; i < 650; i++) {
    ctx.fillStyle = rand() > 0.5 ? 'rgba(60,35,20,0.08)' : 'rgba(255,228,200,0.07)';
    ctx.fillRect(rand() * size, rand() * size, 2 + rand() * 4, 2 + rand() * 3);
  }
  // Jawline stubble shading
  const beard = ctx.createLinearGradient(0, size * 0.58, 0, size * 0.96);
  beard.addColorStop(0, 'rgba(38,28,22,0)');
  beard.addColorStop(0.55, 'rgba(38,28,22,0.34)');
  beard.addColorStop(1, 'rgba(38,28,22,0.18)');
  ctx.fillStyle = beard;
  ctx.fillRect(size * 0.16, size * 0.58, size * 0.68, size * 0.38);

  // Eye sockets & eyebrows (aligned toward sphere front U ~0.5)
  ctx.fillStyle = 'rgba(42,24,18,0.28)';
  ctx.beginPath();
  ctx.ellipse(98, 112, 18, 10, 0, 0, Math.PI * 2);
  ctx.ellipse(158, 112, 18, 10, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#241a15';
  ctx.fillRect(82, 95, 32, 6);
  ctx.fillRect(142, 95, 32, 6);

  ctx.fillStyle = '#e5e7eb';
  ctx.beginPath();
  ctx.ellipse(98, 112, 9, 5, 0, 0, Math.PI * 2);
  ctx.ellipse(158, 112, 9, 5, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#18181b';
  ctx.beginPath();
  ctx.arc(98, 112, 4, 0, Math.PI * 2);
  ctx.arc(158, 112, 4, 0, Math.PI * 2);
  ctx.fill();

  // Mouth line
  ctx.strokeStyle = 'rgba(85,40,34,0.65)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(106, 158);
  ctx.quadraticCurveTo(128, 162, 150, 158);
  ctx.stroke();

  return configureTexture(canvas, true, anisotropy, 1, 1);
}

/**
 * Detailed industrial orange INSARAG marking paint spray can label.
 */
export function createSprayCanTexture(anisotropy: number): THREE.CanvasTexture {
  const w = 256;
  const h = 256;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;

  ctx.fillStyle = '#ff5a00';
  ctx.fillRect(0, 0, w, h);

  // Scuffed top & bottom metallic bands
  ctx.fillStyle = '#1e2228';
  ctx.fillRect(0, 0, w, 46);
  ctx.fillRect(0, h - 32, w, 32);

  // Hazard stripe band
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 62, w, 12);
  ctx.fillStyle = '#111827';
  ctx.fillRect(0, 74, w, 86);

  ctx.fillStyle = '#fb923c';
  ctx.font = 'bold 34px "Barlow Condensed", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('INSARAG', w / 2, 112);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 16px "JetBrains Mono", monospace';
  ctx.fillText('MARKING PAINT · HI-VIS', w / 2, 142);

  return configureTexture(canvas, true, anisotropy, 1, 1);
}


/** Yellow and black barrier tape, one repeat every 60 cm. */
export function createBarrierTapeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8b90c';
  g.fillRect(0, 0, 256, 32);
  g.fillStyle = '#16140f';
  for (let i = 0; i < 4; i++) {
    g.beginPath();
    g.moveTo(i * 64, 32);
    g.lineTo(i * 64 + 32, 32);
    g.lineTo(i * 64 + 58, 0);
    g.lineTo(i * 64 + 26, 0);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Galvanised chain-link mesh, half a metre per repeat. */
export function createChainLinkTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.clearRect(0, 0, 256, 256);
  g.strokeStyle = 'rgba(150,156,160,0.95)';
  g.lineWidth = 3.4;
  const n = 6, s = 256 / n;
  for (let i = -n; i <= n * 2; i++) {
    g.beginPath();
    g.moveTo(i * s, 0);
    g.lineTo(i * s + 256, 256);
    g.moveTo(i * s, 0);
    g.lineTo(i * s - 256, 256);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
