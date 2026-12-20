import type {
  AspectRatioOption,
  FinalPresetOption,
  IesProfile,
  LightItem,
  PngValidationResult,
  QueueItem,
  RenderProfile,
} from '../types/nexa';

export const MAX_RENDER_DIM = 4096;
export const MIN_RENDER_DIM = 90;
export const MAX_PNG_DIM = 4096;
export const MAX_PNG_BYTES = 16 * 1024 * 1024;
export const MAX_LIGHTS = 64;

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function formatCleanNumber(value: number, decimals = 2): string {
  if (!Number.isFinite(value)) return '0';
  const rounded = Number(value.toFixed(decimals));
  return String(rounded);
}

export function hexToRgb(hex: string): [number, number, number] {
  const clean = (hex || '#888888').replace('#', '').trim();
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean.padEnd(6, '8').slice(0, 6);
  const parsed = Number.parseInt(full, 16);
  if (Number.isNaN(parsed)) return [136, 136, 136];
  return [(parsed >> 16) & 255, (parsed >> 8) & 255, parsed & 255];
}

export function rgb01ToHex(r: number, g: number, b: number): string {
  const toByte = (v: number) =>
    Math.round(clamp(v, 0, 1) * 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toByte(r)}${toByte(g)}${toByte(b)}`;
}

export function hexToRgb01(hex: string): [number, number, number] {
  const [r, g, b] = hexToRgb(hex);
  return [
    Number((r / 255).toFixed(2)),
    Number((g / 255).toFixed(2)),
    Number((b / 255).toFixed(2)),
  ];
}

export function kelvinToHex(kelvin: number): string {
  const t = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;
  if (t <= 66) {
    r = 255;
    g = clamp(99.47 * Math.log(t) - 161.12, 0, 255);
    b = t <= 19 ? 0 : clamp(138.52 * Math.log(t - 10) - 305.04, 0, 255);
  } else {
    r = clamp(329.7 * Math.pow(t - 60, -0.1332), 0, 255);
    g = clamp(288.12 * Math.pow(t - 60, -0.0755), 0, 255);
    b = 255;
  }
  return `#${[r, g, b].map((x) => Math.round(x).toString(16).padStart(2, '0')).join('')}`;
}

export const ASPECT_DIMENSION_MAP: Record<
  Exclude<AspectRatioOption, 'Custom'>,
  { finalW: number; finalH: number; previewW: number; previewH: number; preset: FinalPresetOption; ratio: number }
> = {
  '16:9': { finalW: 1920, finalH: 1080, previewW: 640, previewH: 360, preset: 'Full HD', ratio: 16 / 9 },
  '16:10': { finalW: 1920, finalH: 1200, previewW: 640, previewH: 400, preset: 'Custom', ratio: 16 / 10 },
  '4:3': { finalW: 1600, finalH: 1200, previewW: 640, previewH: 480, preset: 'Custom', ratio: 4 / 3 },
  '3:2': { finalW: 1800, finalH: 1200, previewW: 720, previewH: 480, preset: 'Custom', ratio: 3 / 2 },
  '1:1': { finalW: 1080, finalH: 1080, previewW: 540, previewH: 540, preset: 'Custom', ratio: 1 },
  '9:16': { finalW: 1080, finalH: 1920, previewW: 360, previewH: 640, preset: 'Custom', ratio: 9 / 16 },
};

export function getAspectNumericRatio(profile: Pick<RenderProfile, 'aspectRatio' | 'finalW' | 'finalH'>): number {
  if (profile.aspectRatio !== 'Custom') {
    return ASPECT_DIMENSION_MAP[profile.aspectRatio].ratio;
  }
  return clamp(profile.finalW / Math.max(1, profile.finalH), 0.4, 3);
}

export function validateOutputDimensions(
  width: number,
  height: number,
): { ok: boolean; width: number; height: number; error?: string } {
  if (!Number.isFinite(width) || !Number.isFinite(height)) {
    return { ok: false, width: 1280, height: 720, error: 'Dimensions must be valid numbers.' };
  }
  const w = Math.round(width);
  const h = Math.round(height);
  if (w < MIN_RENDER_DIM || h < MIN_RENDER_DIM) {
    return { ok: false, width: w, height: h, error: `Minimum dimension is ${MIN_RENDER_DIM} px per axis.` };
  }
  if (w > MAX_RENDER_DIM || h > MAX_RENDER_DIM) {
    return { ok: false, width: w, height: h, error: `Maximum dimension is ${MAX_RENDER_DIM} px per axis.` };
  }
  return { ok: true, width: w, height: h };
}

export function applyIesToLight(light: LightItem, profile: IesProfile): LightItem {
  if (light.type !== 'Spot') return light;
  return {
    ...light,
    savedCone: light.iesProfile ? light.savedCone ?? light.cone : light.cone,
    iesProfile: profile,
  };
}

export function removeIesFromLight(light: LightItem): LightItem {
  if (light.type !== 'Spot') return light;
  return {
    ...light,
    cone: light.savedCone ?? light.cone,
    savedCone: undefined,
    iesProfile: null,
  };
}

export function computeQueueSummary(queue: QueueItem[]): {
  total: number;
  done: number;
  queued: number;
  rendering: number;
  failed: number;
  paused: number;
  selected: number;
} {
  return queue.reduce(
    (acc, item) => {
      acc.total += 1;
      if (item.selected) acc.selected += 1;
      if (item.status === 'Done') acc.done += 1;
      else if (item.status === 'Queued') acc.queued += 1;
      else if (item.status === 'Rendering') acc.rendering += 1;
      else if (item.status === 'Failed') acc.failed += 1;
      else if (item.status === 'Paused') acc.paused += 1;
      return acc;
    },
    { total: 0, done: 0, queued: 0, rendering: 0, failed: 0, paused: 0, selected: 0 },
  );
}

export function computeOverallProgress(queue: QueueItem[], jobIds: number[], jobIdx: number): number {
  if (jobIds.length === 0) return 0;
  const active = queue.find((item) => item.id === jobIds[jobIdx]);
  const currentFrac = active ? clamp(active.progress, 0, 100) / 100 : 0;
  return Math.round(clamp(((jobIdx + currentFrac) / jobIds.length) * 100, 0, 100));
}

export function reorderQueue<T>(items: T[], fromIndex: number, toIndex: number): T[] {
  if (fromIndex < 0 || toIndex < 0 || fromIndex >= items.length || toIndex >= items.length) {
    return items;
  }
  const copy = [...items];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);
  return copy;
}

export function sanitizeProfileImport(
  raw: Partial<RenderProfile>,
  fallback: RenderProfile,
): RenderProfile {
  const merged: RenderProfile = {
    ...fallback,
    ...raw,
    previewW: clamp(Math.round(Number(raw.previewW ?? fallback.previewW)), MIN_RENDER_DIM, MAX_RENDER_DIM),
    previewH: clamp(Math.round(Number(raw.previewH ?? fallback.previewH)), MIN_RENDER_DIM, MAX_RENDER_DIM),
    finalW: clamp(Math.round(Number(raw.finalW ?? fallback.finalW)), 320, MAX_RENDER_DIM),
    finalH: clamp(Math.round(Number(raw.finalH ?? fallback.finalH)), 180, MAX_RENDER_DIM),
    hdriRotation: clamp(Math.round(Number(raw.hdriRotation ?? fallback.hdriRotation)), 0, 360),
    saturation: clamp(Number(raw.saturation ?? fallback.saturation), 0, 200),
    colorTemp: clamp(Number(raw.colorTemp ?? fallback.colorTemp), 2000, 12000),
    depthRange: clamp(Number(raw.depthRange ?? fallback.depthRange), 1, 100),
  };
  if (merged.fileFormat === 'jpg') {
    merged.applyAlpha = false;
  }
  return merged;
}

export function makeUniqueProfileName(existingNames: string[], base: string): string {
  const trimmed = base.trim() || 'Profile';
  if (!existingNames.includes(trimmed)) return trimmed;
  let k = 2;
  while (existingNames.includes(`${trimmed} ${k}`)) k += 1;
  return `${trimmed} ${k}`;
}

/**
 * Real CRC32 implementation for FIX1 PNG chunk verification.
 */
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(bytes: Uint8Array, offset = 0, length = bytes.length - offset): number {
  let c = 0xffffffff;
  for (let i = offset; i < offset + length; i++) {
    c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function readUint32BE(bytes: Uint8Array, offset: number): number {
  return (
    ((bytes[offset] << 24) |
      (bytes[offset + 1] << 16) |
      (bytes[offset + 2] << 8) |
      bytes[offset + 3]) >>>
    0
  );
}

function resolvePngMode(bitDepth: number, colorType: number): string | null {
  if (colorType === 2 && (bitDepth === 8 || bitDepth === 16)) return 'RGB';
  if (colorType === 6 && (bitDepth === 8 || bitDepth === 16)) return 'RGBA';
  if (colorType === 4 && (bitDepth === 8 || bitDepth === 16)) return 'LA';
  if (colorType === 3 && [1, 2, 4, 8].includes(bitDepth)) return 'P';
  if (colorType === 0 && bitDepth === 1) return '1';
  if (colorType === 0 && bitDepth === 16) return 'I;16';
  if (colorType === 0 && (bitDepth === 2 || bitDepth === 4 || bitDepth === 8)) return 'L';
  return null;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/**
 * Validates PNG bytes against FIX1 rules:
 * - Static PNG only (rejects APNG with acTL chunk)
 * - Supports 7 modes: RGB, RGBA, LA, P, L, 1, I;16
 * - Max 4096 px per side, max 16 MiB file size
 * - Checks chunk CRC32 integrity
 */
export function validatePngBytes(bytes: Uint8Array): PngValidationResult {
  const byteSize = bytes.byteLength;
  if (byteSize > MAX_PNG_BYTES) {
    return {
      valid: false,
      byteSize,
      error: 'File exceeds 16 MiB limit',
      details: `${(byteSize / (1024 * 1024)).toFixed(2)} MiB > 16.00 MiB`,
    };
  }
  if (byteSize < 24 || !PNG_SIGNATURE.every((b, idx) => bytes[idx] === b)) {
    return {
      valid: false,
      byteSize,
      error: 'Not a valid PNG signature',
      details: 'Expected 8-byte PNG magic header.',
    };
  }

  let offset = 8;
  let width = 0;
  let height = 0;
  let bitDepth = 0;
  let colorType = 0;
  let sawIhdr = false;
  let animated = false;

  while (offset + 8 <= byteSize) {
    const length = readUint32BE(bytes, offset);
    const type = String.fromCharCode(
      bytes[offset + 4],
      bytes[offset + 5],
      bytes[offset + 6],
      bytes[offset + 7],
    );
    const dataStart = offset + 8;
    const crcStart = dataStart + length;
    if (crcStart + 4 > byteSize) {
      return {
        valid: false,
        byteSize,
        width: sawIhdr ? width : undefined,
        height: sawIhdr ? height : undefined,
        crcValid: false,
        error: 'Truncated PNG chunk',
        details: `Chunk ${type} extends past end of file.`,
      };
    }

    const expectedCrc = readUint32BE(bytes, crcStart);
    const actualCrc = crc32(bytes, offset + 4, 4 + length);
    if (expectedCrc !== actualCrc) {
      return {
        valid: false,
        byteSize,
        width: sawIhdr ? width : undefined,
        height: sawIhdr ? height : undefined,
        crcValid: false,
        error: 'Bad PNG CRC32 checksum',
        details: `Chunk ${type} failed CRC verification.`,
      };
    }

    if (type === 'IHDR' && length >= 13) {
      width = readUint32BE(bytes, dataStart);
      height = readUint32BE(bytes, dataStart + 4);
      bitDepth = bytes[dataStart + 8];
      colorType = bytes[dataStart + 9];
      sawIhdr = true;
    } else if (type === 'acTL') {
      animated = true;
    } else if (type === 'IEND') {
      break;
    }

    offset = crcStart + 4;
  }

  if (!sawIhdr) {
    return {
      valid: false,
      byteSize,
      crcValid: true,
      error: 'Missing IHDR header',
      details: 'No image dimensions found.',
    };
  }

  const mode = resolvePngMode(bitDepth, colorType);
  if (animated) {
    return {
      valid: false,
      mode: mode ?? undefined,
      width,
      height,
      byteSize,
      animated: true,
      crcValid: true,
      error: 'Animated PNG (APNG) is unsupported',
      details: `${width}×${height} px · contains acTL animation chunk`,
    };
  }

  if (width <= 0 || height <= 0 || width > MAX_PNG_DIM || height > MAX_PNG_DIM) {
    return {
      valid: false,
      mode: mode ?? undefined,
      width,
      height,
      byteSize,
      crcValid: true,
      error: `Dimensions exceed ${MAX_PNG_DIM} px limit`,
      details: `${width}×${height} px (max ${MAX_PNG_DIM}×${MAX_PNG_DIM})`,
    };
  }

  if (!mode) {
    return {
      valid: false,
      width,
      height,
      byteSize,
      crcValid: true,
      error: 'Unsupported PNG color mode',
      details: `bitDepth=${bitDepth}, colorType=${colorType}`,
    };
  }

  return {
    valid: true,
    mode,
    width,
    height,
    byteSize,
    animated: false,
    crcValid: true,
    details: `${mode} · ${width}×${height} px · ${(byteSize / 1024).toFixed(1)} KiB · static`,
  };
}

/**
 * Builds a minimal valid (or intentionally malformed) PNG buffer for FIX1 mode self-tests.
 */
export function buildSyntheticPngHeader(
  width: number,
  height: number,
  bitDepth: number,
  colorType: number,
  options?: { animated?: boolean; corruptCrc?: boolean },
): Uint8Array {
  const makeChunk = (type: string, data: Uint8Array, corrupt = false) => {
    const out = new Uint8Array(12 + data.length);
    const dv = new DataView(out.buffer);
    dv.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    let crc = crc32(out, 4, 4 + data.length);
    if (corrupt) crc = (crc ^ 0xffffffff) >>> 0;
    dv.setUint32(8 + data.length, crc, false);
    return out;
  };

  const ihdr = new Uint8Array(13);
  const ihdrView = new DataView(ihdr.buffer);
  ihdrView.setUint32(0, width, false);
  ihdrView.setUint32(4, height, false);
  ihdr[8] = bitDepth;
  ihdr[9] = colorType;

  const chunks: Uint8Array[] = [new Uint8Array(PNG_SIGNATURE), makeChunk('IHDR', ihdr, options?.corruptCrc)];
  if (options?.animated) {
    const actl = new Uint8Array(8);
    new DataView(actl.buffer).setUint32(0, 2, false);
    chunks.push(makeChunk('acTL', actl));
  }
  chunks.push(makeChunk('IEND', new Uint8Array(0)));

  const total = chunks.reduce((sum, ch) => sum + ch.length, 0);
  const result = new Uint8Array(total);
  let pos = 0;
  for (const ch of chunks) {
    result.set(ch, pos);
    pos += ch.length;
  }
  return result;
}
