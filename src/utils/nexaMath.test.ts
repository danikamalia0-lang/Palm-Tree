import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyIesToLight,
  buildSyntheticPngHeader,
  computeOverallProgress,
  computeQueueSummary,
  formatCleanNumber,
  kelvinToHex,
  makeUniqueProfileName,
  removeIesFromLight,
  reorderQueue,
  sanitizeProfileImport,
  validateOutputDimensions,
  validatePngBytes,
} from './nexaMath';
import type { LightItem, QueueItem, RenderProfile } from '../types/nexa';

test('kelvinToHex warms low Kelvin and cools high Kelvin', () => {
  const warm = kelvinToHex(2700);
  const cool = kelvinToHex(8500);
  assert.match(warm, /^#[0-9a-f]{6}$/);
  assert.match(cool, /^#[0-9a-f]{6}$/);
  const warmR = Number.parseInt(warm.slice(1, 3), 16);
  const warmB = Number.parseInt(warm.slice(5, 7), 16);
  const coolR = Number.parseInt(cool.slice(1, 3), 16);
  const coolB = Number.parseInt(cool.slice(5, 7), 16);
  assert.ok(warmR > warmB, '2700K should have more red than blue');
  assert.ok(coolB >= coolR, '8500K should have more blue than red');
});

test('formatCleanNumber eliminates trailing float noise', () => {
  assert.equal(formatCleanNumber(45.836623610465864, 1), '45.8');
  assert.equal(formatCleanNumber(20.0, 2), '20');
});

test('validateOutputDimensions enforces 90..4096 cap (supports 2K/4K)', () => {
  assert.equal(validateOutputDimensions(1920, 1080).ok, true);
  assert.equal(validateOutputDimensions(2560, 1440).ok, true);
  assert.equal(validateOutputDimensions(3840, 2160).ok, true);
  assert.equal(validateOutputDimensions(4097, 2160).ok, false);
  assert.equal(validateOutputDimensions(64, 64).ok, false);
});

test('IES profile preserves and restores original Spot cone angle', () => {
  const spot: LightItem = {
    id: 'spot1',
    name: 'Gallery Spot',
    type: 'Spot',
    enabled: true,
    gizmo: true,
    power: 240,
    radius: 0.1,
    width: 0.2,
    height: 0.2,
    cone: 38,
    edgeBlend: 0.2,
    kelvin: 3500,
    color: '#ffc68a',
    position: [0, 3, 0],
    target: [0, 0, 0],
  };
  const withIes = applyIesToLight(spot, {
    name: 'Wall Wash Asymmetric',
    source: 'preset',
    beamSpreadDeg: 58,
    penumbra: 0.55,
    intensityScale: 1.25,
  });
  assert.equal(withIes.savedCone, 38);
  assert.equal(withIes.iesProfile?.name, 'Wall Wash Asymmetric');

  const restored = removeIesFromLight(withIes);
  assert.equal(restored.cone, 38);
  assert.equal(restored.iesProfile, null);
  assert.equal(restored.savedCone, undefined);
});

test('queue summary, progress, and reorder math', () => {
  const queue: QueueItem[] = [
    { id: 1, name: 'A', sceneId: 's1', status: 'Done', progress: 100, selected: true, profileName: 'P', width: 1280, height: 720 },
    { id: 2, name: 'B', sceneId: 's2', status: 'Rendering', progress: 50, selected: false, profileName: 'P', width: 1280, height: 720 },
    { id: 3, name: 'C', sceneId: 's3', status: 'Failed', progress: 0, selected: true, profileName: 'P', width: 1280, height: 720 },
  ];
  const summary = computeQueueSummary(queue);
  assert.deepEqual(summary, {
    total: 3,
    done: 1,
    queued: 0,
    rendering: 1,
    failed: 1,
    paused: 0,
    selected: 2,
  });
  assert.equal(computeOverallProgress(queue, [1, 2, 3], 1), 50);
  const reordered = reorderQueue(queue, 0, 2);
  assert.deepEqual(reordered.map((x) => x.id), [2, 3, 1]);
});

test('sanitizeProfileImport disables alpha for JPG and clamps dimensions', () => {
  const base: RenderProfile = {
    mode: 'None',
    outlines: 0,
    autoContrast: false,
    highlights: 0,
    shadows: 0,
    saturation: 100,
    colorTemp: 6500,
    motionBlur: 0,
    lensFlare: 0,
    bloom: 10,
    vignette: 15,
    chromaticAberration: 0,
    aspectRatio: '16:9',
    finalPreset: 'Full HD',
    previewW: 640,
    previewH: 360,
    finalW: 1920,
    finalH: 1080,
    showSafeFrame: false,
    exportChannels: true,
    depthRange: 20,
    fileFormat: 'png',
    applyAlpha: true,
    hdriName: '',
    hdriRotation: 0,
    qualityProfile: 'adaptive',
    denoising: true,
  };
  const imported = sanitizeProfileImport({ fileFormat: 'jpg', applyAlpha: true, finalW: 5000 }, base);
  assert.equal(imported.applyAlpha, false);
  assert.equal(imported.finalW, 4096);
  assert.equal(makeUniqueProfileName(['Daylight', 'Daylight 2'], 'Daylight'), 'Daylight 3');
});

test('validatePngBytes accepts all 7 FIX1 modes and rejects animated, wide, bad CRC, non-PNG', () => {
  const cases: Array<[string, number, number]> = [
    ['RGB', 8, 2],
    ['RGBA', 8, 6],
    ['LA', 8, 4],
    ['P', 8, 3],
    ['L', 8, 0],
    ['1', 1, 0],
    ['I;16', 16, 0],
  ];
  for (const [mode, depth, colorType] of cases) {
    const res = validatePngBytes(buildSyntheticPngHeader(256, 256, depth, colorType));
    assert.equal(res.valid, true, `Expected ${mode} to pass`);
    assert.equal(res.mode, mode);
  }
  assert.equal(validatePngBytes(buildSyntheticPngHeader(128, 128, 8, 2, { animated: true })).valid, false);
  assert.equal(validatePngBytes(buildSyntheticPngHeader(4097, 128, 8, 2)).valid, false);
  assert.equal(validatePngBytes(buildSyntheticPngHeader(128, 128, 8, 2, { corruptCrc: true })).valid, false);
  assert.equal(validatePngBytes(new Uint8Array([1, 2, 3, 4])).valid, false);
});
