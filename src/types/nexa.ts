export type StudioTab = 'profil' | 'materials' | 'lights' | 'render' | 'system';

export type WorkspaceLayout = 'split' | 'settings' | 'preview';

export type VisualMode = 'None' | 'White' | 'Polystyrol' | 'Light View';

export type AspectRatioOption = '16:9' | '16:10' | '4:3' | '3:2' | '1:1' | '9:16' | 'Custom';

export type FinalPresetOption = 'HD' | 'Full HD' | '2K' | '4K' | 'Custom';

export type FileFormatOption = 'png' | 'jpg' | 'exr' | 'tif';

export interface RenderProfile {
  // Visual
  mode: VisualMode;
  outlines: number;
  autoContrast: boolean;
  highlights: number;
  shadows: number;
  saturation: number;
  colorTemp: number;
  motionBlur: number;
  lensFlare: number;
  bloom: number;
  vignette: number;
  chromaticAberration: number;
  // Output & HDRI
  aspectRatio: AspectRatioOption;
  finalPreset: FinalPresetOption;
  previewW: number;
  previewH: number;
  finalW: number;
  finalH: number;
  showSafeFrame: boolean;
  exportChannels: boolean;
  depthRange: number;
  fileFormat: FileFormatOption;
  applyAlpha: boolean;
  hdriName: string;
  hdriRotation: number;
  // Sampling (RC6 defaults)
  qualityProfile: 'adaptive' | 'legacy';
  denoising: boolean;
}

export type MaterialType = 'Generic' | 'Glass' | 'Grass' | 'Water' | 'Emissive';

export type HeightMode = 'Bump' | 'Normal' | 'Displacement';

export type SandblastMode = 'None' | 'Uniform' | 'Patterned';

export type SandblastPattern =
  | 'Horizontal Stripes'
  | 'Vertical Stripes'
  | 'Grid'
  | 'Dots'
  | 'Border'
  | 'Leaf';

export type TextureSlot =
  | 'baseColor'
  | 'normal'
  | 'roughness'
  | 'metalness'
  | 'ao'
  | 'height'
  | 'emission'
  | 'sandMask';

export interface TextureMapData {
  name: string;
  url: string;
  data: Uint8ClampedArray;
  width: number;
  height: number;
}

export interface MaterialItem {
  id: string;
  name: string;
  type: MaterialType;
  modified: boolean;
  baseColor: string;
  imageFade: number;
  heightMode: HeightMode;
  flipY: boolean;
  heightStrength: number;
  roughness: number;
  metalness: number;
  aoStrength: number;
  uvW: number;
  uvH: number;
  uvRot: number;
  // Glass
  glassTint?: string;
  transparency?: number;
  ior?: number;
  sandMode?: SandblastMode;
  sandPattern?: SandblastPattern;
  sandInvert?: boolean;
  sandIntensity?: number;
  // Grass
  bladeHeight?: number;
  density?: number;
  variation?: number;
  disp3d?: boolean;
  // Water
  waveHeight?: number;
  waveScale?: number;
  clarity?: number;
  waterTint?: string;
  // Emissive (027 V2 checkbox + RGB color + luminance)
  emissiveEnabled?: boolean;
  emitColor?: string;
  luminance?: number;
  // PBR Maps
  maps: Partial<Record<TextureSlot, TextureMapData | null>>;
}

export type LightType = 'Point' | 'Spot' | 'Rect';

export interface IesProfile {
  name: string;
  source: 'preset' | 'file';
  beamSpreadDeg: number;
  penumbra: number;
  intensityScale: number;
}

export interface LightItem {
  id: string;
  name: string;
  type: LightType;
  enabled: boolean;
  gizmo: boolean;
  power: number;
  radius: number;
  width: number;
  height: number;
  cone: number;
  savedCone?: number;
  edgeBlend: number;
  kelvin: number;
  color: string;
  position: [number, number, number];
  target: [number, number, number];
  iesProfile?: IesProfile | null;
}

export type QueueStatus = 'Done' | 'Queued' | 'Rendering' | 'Failed' | 'Paused';

export interface CameraPreset {
  id: string;
  name: string;
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
}

export interface QueueItem {
  id: number;
  name: string;
  sceneId: string;
  status: QueueStatus;
  progress: number;
  selected: boolean;
  profileName: string;
  width: number;
  height: number;
  thumbnailUrl?: string;
  renderedUrl?: string;
  draftUrl?: string;
  channelUrls?: Record<string, string>;
  cameraPosition?: [number, number, number];
  cameraTarget?: [number, number, number];
  errorMessage?: string;
  renderedAt?: string;
}

export interface PngValidationResult {
  valid: boolean;
  mode?: string;
  width?: number;
  height?: number;
  byteSize: number;
  animated?: boolean;
  crcValid?: boolean;
  error?: string;
  details: string;
}

export interface UatChecklistItem {
  id: string;
  area: string;
  label: string;
  checked: boolean;
  note?: string;
}

export interface RenderResultView {
  title: string;
  profileName: string;
  width: number;
  height: number;
  format: FileFormatOption;
  samples: number;
  denoised: boolean;
  finalUrl: string;
  draftUrl: string;
  renderedAt: string;
  channels: string[];
  channelUrls?: Record<string, string>;
}
