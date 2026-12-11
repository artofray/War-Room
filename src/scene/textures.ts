import * as THREE from 'three';

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  return [canvas, ctx];
}

export interface ProceduralTextureSet {
  stoneAurelia: THREE.CanvasTexture;
  stoneCinder: THREE.CanvasTexture;
  oakWood: THREE.CanvasTexture;
  tableFelt: THREE.CanvasTexture;
  brassMetal: THREE.CanvasTexture;
  contactShadow: THREE.CanvasTexture;
  dispose: () => void;
}

export function createProceduralTextures(maxAnisotropy: number): ProceduralTextureSet {
  // 1. Warm Limestone (Aurelia)
  const stoneAurelia = createStoneTexture('#c9bfa8', '#8d836f', maxAnisotropy);
  // 2. Dark Basalt Masonry (Cinderhold)
  const stoneCinder = createStoneTexture('#51545c', '#2b2d33', maxAnisotropy);
  // 3. Aged Oak Timber
  const oakWood = createWoodTexture('#7c5534', '#4e331c', maxAnisotropy);
  // 4. Tabletop Meadow & Cobble Arena
  const tableFelt = createTabletopArenaTexture(maxAnisotropy);
  // 5. Brushed Brass (Archimedes Mirror)
  const brassMetal = createBrushedMetalTexture('#d8a846', '#9e7122', maxAnisotropy);
  // 6. Soft Radial Contact Shadow
  const contactShadow = createContactShadowTexture();

  return {
    stoneAurelia,
    stoneCinder,
    oakWood,
    tableFelt,
    brassMetal,
    contactShadow,
    dispose: () => {
      stoneAurelia.dispose();
      stoneCinder.dispose();
      oakWood.dispose();
      tableFelt.dispose();
      brassMetal.dispose();
      contactShadow.dispose();
    },
  };
}

function createStoneTexture(
  baseHex: string,
  mortarHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = mortarHex;
  ctx.fillRect(0, 0, 256, 256);

  const rows = 8;
  const cols = 4;
  const rowH = 256 / rows;
  const colW = 256 / cols;

  for (let r = 0; r < rows; r++) {
    const offset = (r % 2) * (colW * 0.5);
    for (let c = -1; c <= cols; c++) {
      const x = c * colW + offset + 2;
      const y = r * rowH + 2;
      const w = colW - 4;
      const h = rowH - 4;

      const shade = (Math.sin(r * 13 + c * 7) * 0.5 + 0.5) * 20 - 10;
      ctx.fillStyle = shiftHex(baseHex, shade);
      ctx.fillRect(x, y, w, h);

      // Subtle highlight bevel
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.fillRect(x, y, w, 2);
      ctx.fillStyle = 'rgba(0,0,0,0.14)';
      ctx.fillRect(x, y + h - 2, w, 2);
    }
  }

  // Grain speckles
  for (let i = 0; i < 600; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.05)';
    ctx.fillRect(Math.random() * 256, Math.random() * 256, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function createWoodTexture(
  baseHex: string,
  grainHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  // Planks
  for (let y = 0; y < 256; y += 64) {
    ctx.fillStyle = 'rgba(0,0,0,0.22)';
    ctx.fillRect(0, y, 256, 2);
  }

  // Wood grain streaks
  ctx.strokeStyle = grainHex;
  for (let i = 0; i < 95; i++) {
    ctx.globalAlpha = 0.14 + Math.random() * 0.18;
    ctx.lineWidth = 1 + Math.random() * 2;
    const y = Math.random() * 256;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.bezierCurveTo(85, y + (Math.random() - 0.5) * 12, 170, y + (Math.random() - 0.5) * 12, 256, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = anisotropy;
  return tex;
}

function createTabletopArenaTexture(anisotropy: number): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(512, 256);
  const grad = ctx.createLinearGradient(0, 0, 512, 0);
  grad.addColorStop(0, '#5a6e43'); // Aurelia meadow
  grad.addColorStop(0.38, '#53623e');
  grad.addColorStop(0.5, '#6a5b46'); // Contested mud/cobble no-man's land
  grad.addColorStop(0.62, '#495044');
  grad.addColorStop(1, '#3e4246'); // Cinderhold ashen turf
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 512, 256);

  // Subtle tabletop grid lines for spatial awareness
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)';
  ctx.lineWidth = 1;
  for (let x = 0; x <= 512; x += 32) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, 256);
    ctx.stroke();
  }
  for (let y = 0; y <= 256; y += 32) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(512, y);
    ctx.stroke();
  }

  // Cobble path connecting the two castles
  ctx.fillStyle = 'rgba(180, 170, 150, 0.22)';
  ctx.fillRect(40, 114, 432, 28);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createBrushedMetalTexture(
  baseHex: string,
  streakHex: string,
  anisotropy: number,
): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(256, 256);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 256, 256);

  ctx.strokeStyle = streakHex;
  for (let i = 0; i < 180; i++) {
    ctx.globalAlpha = 0.08 + Math.random() * 0.14;
    ctx.beginPath();
    const y = Math.random() * 256;
    ctx.moveTo(0, y);
    ctx.lineTo(256, y);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = anisotropy;
  return tex;
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const [canvas, ctx] = makeCanvas(128, 128);
  const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
  grad.addColorStop(0, 'rgba(0, 0, 0, 0.52)');
  grad.addColorStop(0.55, 'rgba(0, 0, 0, 0.22)');
  grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function shiftHex(hex: string, delta: number): string {
  const n = parseInt(hex.replace('#', ''), 16);
  const r = Math.min(255, Math.max(0, ((n >> 16) & 255) + delta));
  const g = Math.min(255, Math.max(0, ((n >> 8) & 255) + delta));
  const b = Math.min(255, Math.max(0, (n & 255) + delta));
  return `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;
}
