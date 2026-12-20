import type { TextureMapData } from '../types/nexa';
import { clamp } from './nexaMath';

export const TEX_SIZE = 64;

function hash2(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

export function makeProceduralMap(
  name: string,
  painter: (x: number, y: number) => [number, number, number],
  size = TEX_SIZE,
): TextureMapData {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const [r, g, b] = painter(x, y);
      d[i] = Math.round(clamp(r, 0, 1) * 255);
      d[i + 1] = Math.round(clamp(g, 0, 1) * 255);
      d[i + 2] = Math.round(clamp(b, 0, 1) * 255);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { name, data: d, url: canvas.toDataURL('image/png'), width: size, height: size };
}

let cachedBrickMaps: Record<'baseColor' | 'normal' | 'roughness' | 'metalness' | 'ao' | 'height', TextureMapData> | null = null;
let cachedGrassMaps: Record<'baseColor' | 'normal' | 'roughness' | 'metalness' | 'ao' | 'height', TextureMapData> | null = null;

export function getBrickMaps() {
  if (cachedBrickMaps) return cachedBrickMaps;
  cachedBrickMaps = {
    baseColor: makeProceduralMap('brick_albedo.png', (x, y) => {
      const r = Math.floor(y / 16);
      const bx = (x + (r % 2) * 16) % 32;
      const by = y % 16;
      if (bx < 2 || by < 2) return [0.56, 0.54, 0.52];
      const n = hash2(x, y) * 0.08 + hash2(Math.floor((x + (r % 2) * 16) / 32), r) * 0.1;
      return [0.71 + n, 0.61 + n * 0.9, 0.52 + n * 0.8];
    }),
    normal: makeProceduralMap('brick_normal.png', (x, y) => {
      const bx = (x + (Math.floor(y / 16) % 2) * 16) % 32;
      const by = y % 16;
      if (bx === 2) return [0.86, 0.5, 0.94];
      if (bx === 31) return [0.14, 0.5, 0.94];
      if (by === 2) return [0.5, 0.86, 0.94];
      if (by === 15) return [0.5, 0.14, 0.94];
      return [0.5, 0.5, 1.0];
    }),
    roughness: makeProceduralMap('brick_rough.png', (x, y) => {
      const v = 0.62 + hash2(x, y) * 0.14;
      return [v, v, v];
    }),
    metalness: makeProceduralMap('brick_metal.png', () => [0.02, 0.02, 0.02]),
    ao: makeProceduralMap('brick_ao.png', (x, y) => {
      const bx = (x + (Math.floor(y / 16) % 2) * 16) % 32;
      const by = y % 16;
      const v = bx < 2 || by < 2 ? 0.36 : 0.95;
      return [v, v, v];
    }),
    height: makeProceduralMap('brick_height.png', (x, y) => {
      const bx = (x + (Math.floor(y / 16) % 2) * 16) % 32;
      const by = y % 16;
      const v = bx < 2 || by < 2 ? 0.18 : 0.85;
      return [v, v, v];
    }),
  };
  return cachedBrickMaps;
}

export function getGrassMaps() {
  if (cachedGrassMaps) return cachedGrassMaps;
  cachedGrassMaps = {
    baseColor: makeProceduralMap('grass_albedo.png', (x, y) => {
      const n = hash2(x, y);
      return [0.22 + n * 0.14, 0.48 + n * 0.2, 0.12 + n * 0.08];
    }),
    normal: makeProceduralMap('grass_normal.png', (x, y) => [
      0.5 + (hash2(x, y) - 0.5) * 0.65,
      0.5 + (hash2(y, x) - 0.5) * 0.65,
      0.86,
    ]),
    roughness: makeProceduralMap('grass_rough.png', () => [0.84, 0.84, 0.84]),
    metalness: makeProceduralMap('grass_metal.png', () => [0.0, 0.0, 0.0]),
    ao: makeProceduralMap('grass_ao.png', (x, y) => {
      const v = 0.52 + hash2(x, y) * 0.44;
      return [v, v, v];
    }),
    height: makeProceduralMap('grass_height.png', (x, y) => {
      const v = 0.22 + hash2(x, y) * 0.78;
      return [v, v, v];
    }),
  };
  return cachedGrassMaps;
}

/**
 * Generates seamless tileable wood plank / herringbone texture for the Meeting Room floor & table.
 */
export function makeWoodCanvas(
  baseHex: string,
  grainHex: string,
  plankCount = 6,
  size = 256,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, size, size);

  const plankH = size / plankCount;
  for (let p = 0; p < plankCount; p++) {
    const y0 = p * plankH;
    const toneShift = (hash2(p, 3.1) - 0.5) * 0.09;
    ctx.fillStyle = toneShift > 0 ? `rgba(255,244,230,${toneShift})` : `rgba(30,20,12,${-toneShift})`;
    ctx.fillRect(0, y0, size, plankH);

    // Subtle wood grain waves
    ctx.strokeStyle = grainHex;
    ctx.globalAlpha = 0.14;
    ctx.lineWidth = 1;
    for (let g = 0; g < 10; g++) {
      const gy = y0 + (g + 0.5) * (plankH / 10);
      ctx.beginPath();
      for (let x = 0; x <= size; x += 8) {
        const dy = Math.sin((x / size) * Math.PI * 2 + p * 1.7 + g * 0.6) * 2.2;
        if (x === 0) ctx.moveTo(x, gy + dy);
        else ctx.lineTo(x, gy + dy);
      }
      ctx.stroke();
    }

    // Plank seam
    ctx.globalAlpha = 0.25;
    ctx.fillStyle = '#2a1f16';
    ctx.fillRect(0, y0, size, 1.2);
    const jointX = Math.floor(hash2(p, 9.4) * size * 0.8 + size * 0.1);
    ctx.fillRect(jointX, y0, 1.2, plankH);
    ctx.globalAlpha = 1;
  }
  return canvas;
}

/**
 * Generates subtle micro-plaster bump/albedo canvas for interior walls.
 */
export function makePlasterCanvas(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const d = img.data;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      const n1 = hash2(Math.floor(x / 4), Math.floor(y / 4));
      const n2 = hash2(x, y);
      const v = Math.round(212 + (n1 - 0.5) * 14 + (n2 - 0.5) * 8);
      d[i] = v;
      d[i + 1] = v - 2;
      d[i + 2] = v - 6;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return canvas;
}

/**
 * Generates a realistic architectural brick wall canvas texture for Three.js viewport.
 */
export function makeBrickCanvas(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#8e8983';
  ctx.fillRect(0, 0, size, size);

  const rows = 8;
  const cols = 4;
  const rh = size / rows;
  const cw = size / cols;
  const mortar = 3;

  for (let r = 0; r < rows; r++) {
    const offset = r % 2 === 1 ? cw / 2 : 0;
    for (let c = -1; c <= cols; c++) {
      const x = c * cw + offset;
      const y = r * rh;
      const n = hash2(c + 5, r + 2);
      const red = Math.round(166 + n * 28);
      const green = Math.round(138 + n * 22);
      const blue = Math.round(115 + n * 18);
      ctx.fillStyle = `rgb(${red},${green},${blue})`;
      ctx.fillRect(x + mortar / 2, y + mortar / 2, cw - mortar, rh - mortar);
      ctx.fillStyle = 'rgba(255,255,255,0.06)';
      ctx.fillRect(x + mortar / 2, y + mortar / 2, cw - mortar, 2);
    }
  }
  return canvas;
}

/**
 * Generates an architectural minimalist canvas painting for the Meeting Room wall.
 */
export function makeArtworkCanvas(size = 256): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = Math.round(size * 0.72);
  const w = canvas.width;
  const h = canvas.height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#ece7df';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#d3c8ba';
  ctx.fillRect(22, 22, w - 44, h - 44);

  ctx.fillStyle = '#2e4e5c';
  ctx.beginPath();
  ctx.arc(w * 0.36, h * 0.56, h * 0.28, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ec6a18';
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.arc(w * 0.58, h * 0.44, h * 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalAlpha = 1;

  ctx.strokeStyle = '#18181b';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(w * 0.2, h * 0.74);
  ctx.lineTo(w * 0.8, h * 0.74);
  ctx.stroke();

  return canvas;
}

/**
 * Generates a realistic synthetic Draft (8 spp noisy) image from a clean rendered dataURL
 * so the Draft vs Adaptive Denoise comparison slider in Render Preview reflects real visual improvement.
 */
export function synthesizeDraftNoisyImage(sourceDataUrl: string, strength = 22): Promise<string> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const maxDraftW = 1280;
      const scale = img.width > maxDraftW ? maxDraftW / img.width : 1;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(img.width * scale));
      canvas.height = Math.max(1, Math.round(img.height * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const d = imageData.data;
      let seed = 1337;
      const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return (seed - 1) / 2147483646;
      };
      for (let i = 0; i < d.length; i += 4) {
        const lum = (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114) / 255;
        const shadowWeight = 1.25 - lum * 0.55;
        const grain = (rand() - 0.5) * 2 * strength * shadowWeight;
        // Occasional Monte Carlo fireflies (like 02_noise_render.webp!)
        const firefly = rand() > 0.9992 ? 95 : 0;
        d[i] = clamp(d[i] + grain + firefly, 0, 255);
        d[i + 1] = clamp(d[i + 1] + grain + firefly, 0, 255);
        d[i + 2] = clamp(d[i + 2] + grain + firefly, 0, 255);
      }
      ctx.putImageData(imageData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(sourceDataUrl);
    img.src = sourceDataUrl;
  });
}
