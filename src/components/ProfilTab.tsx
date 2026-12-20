import React, { useRef, useState } from 'react';
import type { AspectRatioOption, FileFormatOption, FinalPresetOption, RenderProfile, VisualMode } from '../types/nexa';
import { ASPECT_DIMENSION_MAP, clamp, validateOutputDimensions } from '../utils/nexaMath';
import { RangeSlider } from './RangeSlider';

interface ProfilTabProps {
  profiles: Record<string, RenderProfile>;
  activeProfileName: string;
  dirty: boolean;
  onSelectProfile: (name: string) => void;
  onUpdateProfile: (patch: Partial<RenderProfile>) => void;
  onSave: () => void;
  onSaveAs: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onDelete: () => void;
  onExportJson: () => void;
  onImportJson: (file: File) => void;
  onToast: (msg: string) => void;
}

const SliderRow: React.FC<{
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  display: string;
  disabled?: boolean;
  onChange: (v: number) => void;
}> = ({ id, label, value, min, max, step = 1, display, disabled, onChange }) => (
  <div className="grid grid-cols-[118px_minmax(0,1fr)_54px] gap-2.5 items-center mb-2 last:mb-0">
    <label htmlFor={id} className={`text-[12px] ${disabled ? 'text-[#94a3b8]' : 'text-[#18181b]'}`}>
      {label}
    </label>
    <RangeSlider id={id} value={value} min={min} max={max} step={step} disabled={disabled} onChange={onChange} />
    <span className={`font-mono-num text-[11px] font-semibold text-right ${disabled ? 'text-[#94a3b8]' : 'text-[#18181b]'}`}>
      {display}
    </span>
  </div>
);

export const ProfilTab: React.FC<ProfilTabProps> = ({
  profiles,
  activeProfileName,
  dirty,
  onSelectProfile,
  onUpdateProfile,
  onSave,
  onSaveAs,
  onDuplicate,
  onRename,
  onDelete,
  onExportJson,
  onImportJson,
  onToast,
}) => {
  const jsonInputRef = useRef<HTMLInputElement | null>(null);
  const hdrInputRef = useRef<HTMLInputElement | null>(null);
  const [dimError, setDimError] = useState<string | null>(null);

  const p = profiles[activeProfileName] || Object.values(profiles)[0];
  const profileNames = Object.keys(profiles);
  const isJpg = p.fileFormat === 'jpg';
  const hasHdr = Boolean(p.hdriName);

  const handleDimChange = (key: 'previewW' | 'previewH' | 'finalW' | 'finalH', raw: string) => {
    const parsed = Number.parseInt(raw, 10);
    const nextW = key === 'finalW' ? parsed : key === 'previewW' ? parsed : p.finalW;
    const nextH = key === 'finalH' ? parsed : key === 'previewH' ? parsed : p.finalH;
    const check = validateOutputDimensions(nextW, nextH);
    if (!check.ok) {
      setDimError(check.error || 'Invalid dimensions');
      return;
    }
    setDimError(null);
    onUpdateProfile({ [key]: parsed, finalPreset: 'Custom' });
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Unified Profile Management Bar */}
      <div className="bg-white border border-[#e2e6ec] rounded-[8px] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="profSelTop" className="text-[12px] font-bold text-[#18181b] whitespace-nowrap">
            Active Profile
          </label>
          <select
            id="profSelTop"
            value={activeProfileName}
            onChange={(e) => onSelectProfile(e.target.value)}
            className="h-[29px] px-2 min-w-[160px] rounded-[6px] border border-[#cbd2dc] bg-white text-[12px] font-semibold text-[#18181b] outline-none focus:border-[#ec6a18]"
          >
            {profileNames.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
          {dirty && (
            <span className="text-[11px] font-semibold text-[#d45c10] whitespace-nowrap">
              Unsaved changes
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onSave}
            className={`h-[25px] px-2.5 rounded-[5px] border text-[11px] font-semibold cursor-pointer whitespace-nowrap ${
              dirty
                ? 'border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] text-white'
                : 'border-[#cbd2dc] bg-white text-[#18181b] hover:bg-[#f1f5f9]'
            }`}
          >
            Save
          </button>
          <button
            type="button"
            onClick={onSaveAs}
            className="h-[25px] px-2 rounded-[5px] border border-[#f7c7a5] bg-white text-[#d45c10] hover:bg-[#fff3ea] hover:border-[#ec6a18] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Save As
          </button>
          <button
            type="button"
            onClick={onDuplicate}
            className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[#18181b] hover:bg-[#f1f5f9] text-[11px] font-medium cursor-pointer whitespace-nowrap"
          >
            Duplicate
          </button>
          <button
            type="button"
            onClick={onRename}
            className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[#18181b] hover:bg-[#f1f5f9] text-[11px] font-medium cursor-pointer whitespace-nowrap"
          >
            Rename
          </button>
          <button
            type="button"
            disabled={profileNames.length <= 1}
            onClick={onDelete}
            className="h-[25px] px-2 rounded-[5px] border border-[#fca5a5] bg-white text-[#b91c1c] hover:bg-[#fee2e2] disabled:opacity-45 disabled:cursor-not-allowed text-[11px] font-medium cursor-pointer whitespace-nowrap"
          >
            Delete
          </button>
          <button
            type="button"
            onClick={onExportJson}
            className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[#18181b] hover:bg-[#f1f5f9] text-[11px] font-medium cursor-pointer whitespace-nowrap"
          >
            Export JSON
          </button>
          <button
            type="button"
            onClick={() => jsonInputRef.current?.click()}
            className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[#18181b] hover:bg-[#f1f5f9] text-[11px] font-medium cursor-pointer whitespace-nowrap"
          >
            Import JSON
          </button>
        </div>
      </div>

      {/* Unified 2-Column Visual + Output & HDRI Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 items-start">
        {/* LEFT: VISUAL */}
        <div className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold tracking-wide text-[#64748b] px-0.5">Visual</div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">Style</h3>
            <div className="grid grid-cols-[118px_1fr] gap-2.5 items-center mb-2.5">
              <label htmlFor="visMode" className="text-[12px] text-[#18181b]">
                Mode
              </label>
              <select
                id="visMode"
                value={p.mode}
                onChange={(e) => onUpdateProfile({ mode: e.target.value as VisualMode })}
                className="h-[29px] px-2 rounded-[6px] border border-[#cbd2dc] bg-white text-[12px] text-[#18181b] outline-none focus:border-[#ec6a18]"
              >
                <option value="None">None</option>
                <option value="White">White</option>
                <option value="Polystyrol">Polystyrol</option>
                <option value="Light View">Light View</option>
              </select>
            </div>
            <SliderRow
              id="visOutlines"
              label="Outlines"
              value={p.outlines}
              min={0}
              max={100}
              display={`${p.outlines} %`}
              onChange={(v) => onUpdateProfile({ outlines: v })}
            />
          </div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">Corrections</h3>
            <label className="flex items-center gap-2 mb-2.5 text-[12px] font-medium text-[#18181b] cursor-pointer">
              <input
                type="checkbox"
                checked={p.autoContrast}
                onChange={(e) => onUpdateProfile({ autoContrast: e.target.checked })}
                className="nexa-chk"
              />
              Auto Contrast
            </label>
            <SliderRow
              id="visHighlights"
              label="Highlights"
              value={p.highlights}
              min={-100}
              max={100}
              disabled={p.autoContrast}
              display={`${p.highlights} %`}
              onChange={(v) => onUpdateProfile({ highlights: v })}
            />
            <SliderRow
              id="visShadows"
              label="Shadows"
              value={p.shadows}
              min={-100}
              max={100}
              disabled={p.autoContrast}
              display={`${p.shadows} %`}
              onChange={(v) => onUpdateProfile({ shadows: v })}
            />
            <SliderRow
              id="visSaturation"
              label="Saturation"
              value={p.saturation}
              min={0}
              max={200}
              display={`${p.saturation} %`}
              onChange={(v) => onUpdateProfile({ saturation: v })}
            />
            <SliderRow
              id="visColorTemp"
              label="Color Temperature"
              value={p.colorTemp}
              min={2000}
              max={12000}
              step={100}
              display={`${p.colorTemp} K`}
              onChange={(v) => onUpdateProfile({ colorTemp: v })}
            />
          </div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">Effects</h3>
            <SliderRow
              id="visMotionBlur"
              label="Motion Blur"
              value={p.motionBlur}
              min={0}
              max={100}
              display={`${p.motionBlur} %`}
              onChange={(v) => onUpdateProfile({ motionBlur: v })}
            />
            <SliderRow
              id="visLensFlare"
              label="Lens Flare"
              value={p.lensFlare}
              min={0}
              max={100}
              display={`${p.lensFlare} %`}
              onChange={(v) => onUpdateProfile({ lensFlare: v })}
            />
            <SliderRow
              id="visBloom"
              label="Bloom"
              value={p.bloom}
              min={0}
              max={100}
              display={`${p.bloom} %`}
              onChange={(v) => onUpdateProfile({ bloom: v })}
            />
            <SliderRow
              id="visVignette"
              label="Vignette"
              value={p.vignette}
              min={0}
              max={100}
              display={`${p.vignette} %`}
              onChange={(v) => onUpdateProfile({ vignette: v })}
            />
            <SliderRow
              id="visCA"
              label="Chromatic Aberration"
              value={p.chromaticAberration}
              min={0}
              max={100}
              display={`${p.chromaticAberration} %`}
              onChange={(v) => onUpdateProfile({ chromaticAberration: v })}
            />
          </div>
        </div>

        {/* RIGHT: OUTPUT & HDRI */}
        <div className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold tracking-wide text-[#64748b] px-0.5">Output &amp; HDRI</div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">Output Dimensions</h3>
            <div className="grid grid-cols-[120px_1fr] gap-2.5 items-center mb-2">
              <label htmlFor="outAspect" className="text-[12px] text-[#18181b]">
                Aspect Ratio
              </label>
              <select
                id="outAspect"
                value={p.aspectRatio}
                onChange={(e) => {
                  const ratio = e.target.value as AspectRatioOption;
                  if (ratio !== 'Custom') {
                    const spec = ASPECT_DIMENSION_MAP[ratio];
                    setDimError(null);
                    onUpdateProfile({
                      aspectRatio: ratio,
                      finalPreset: spec.preset,
                      finalW: spec.finalW,
                      finalH: spec.finalH,
                      previewW: spec.previewW,
                      previewH: spec.previewH,
                    });
                  } else {
                    onUpdateProfile({ aspectRatio: ratio });
                  }
                }}
                className="h-[29px] px-2 rounded-[6px] border border-[#cbd2dc] bg-white text-[12px] text-[#18181b] outline-none focus:border-[#ec6a18]"
              >
                <option value="16:9">16:9</option>
                <option value="16:10">16:10</option>
                <option value="4:3">4:3</option>
                <option value="3:2">3:2</option>
                <option value="1:1">1:1</option>
                <option value="9:16">9:16</option>
                <option value="Custom">Custom</option>
              </select>
            </div>

            <div className="grid grid-cols-[120px_1fr] gap-2.5 items-center mb-2">
              <label htmlFor="outPreset" className="text-[12px] text-[#18181b]">
                Final Render Preset
              </label>
              <select
                id="outPreset"
                value={p.finalPreset}
                onChange={(e) => {
                  const preset = e.target.value as FinalPresetOption;
                  setDimError(null);
                  if (preset === 'HD') {
                    onUpdateProfile({ finalPreset: preset, finalW: 1280, finalH: 720, aspectRatio: '16:9' });
                  } else if (preset === 'Full HD') {
                    onUpdateProfile({ finalPreset: preset, finalW: 1920, finalH: 1080, aspectRatio: '16:9' });
                  } else if (preset === '2K') {
                    onUpdateProfile({ finalPreset: preset, finalW: 2560, finalH: 1440, aspectRatio: '16:9' });
                  } else if (preset === '4K') {
                    onUpdateProfile({ finalPreset: preset, finalW: 3840, finalH: 2160, aspectRatio: '16:9' });
                  } else {
                    onUpdateProfile({ finalPreset: preset });
                  }
                }}
                className="h-[29px] px-2 rounded-[6px] border border-[#cbd2dc] bg-white text-[12px] text-[#18181b] outline-none focus:border-[#ec6a18]"
              >
                <option value="HD">HD (1280×720)</option>
                <option value="Full HD">Full HD (1920×1080)</option>
                <option value="2K">2K QHD (2560×1440)</option>
                <option value="4K">4K UHD (3840×2160)</option>
                <option value="Custom">Custom</option>
              </select>
            </div>

            <div className="grid grid-cols-[120px_1fr] gap-2.5 items-center mb-2">
              <span className="text-[12px] text-[#18181b]">Preview (px)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  aria-label="Preview width"
                  min={90}
                  max={4096}
                  value={p.previewW}
                  onChange={(e) => handleDimChange('previewW', e.target.value)}
                  className="h-[29px] w-[76px] px-2 rounded-[6px] border border-[#cbd2dc] font-mono-num text-[12px] outline-none focus:border-[#ec6a18]"
                />
                <span className="text-[#64748b]">×</span>
                <input
                  type="number"
                  aria-label="Preview height"
                  min={90}
                  max={4096}
                  value={p.previewH}
                  onChange={(e) => handleDimChange('previewH', e.target.value)}
                  className="h-[29px] w-[76px] px-2 rounded-[6px] border border-[#cbd2dc] font-mono-num text-[12px] outline-none focus:border-[#ec6a18]"
                />
              </div>
            </div>

            <div className="grid grid-cols-[120px_1fr] gap-2.5 items-center mb-2">
              <span className="text-[12px] text-[#18181b]">Final Render (px)</span>
              <div className="flex items-center gap-1.5">
                <input
                  type="number"
                  aria-label="Final render width"
                  min={320}
                  max={4096}
                  value={p.finalW}
                  onChange={(e) => handleDimChange('finalW', e.target.value)}
                  className="h-[29px] w-[76px] px-2 rounded-[6px] border border-[#cbd2dc] font-mono-num text-[12px] outline-none focus:border-[#ec6a18]"
                />
                <span className="text-[#64748b]">×</span>
                <input
                  type="number"
                  aria-label="Final render height"
                  min={180}
                  max={4096}
                  value={p.finalH}
                  onChange={(e) => handleDimChange('finalH', e.target.value)}
                  className="h-[29px] w-[76px] px-2 rounded-[6px] border border-[#cbd2dc] font-mono-num text-[12px] outline-none focus:border-[#ec6a18]"
                />
              </div>
            </div>

            {dimError && <p className="text-[11px] text-[#b91c1c] mb-2">{dimError}</p>}

            <div className="flex flex-wrap items-center justify-between gap-2 mt-2">
              <label className="flex items-center gap-2 text-[12px] text-[#18181b] cursor-pointer">
                <input
                  type="checkbox"
                  checked={p.showSafeFrame}
                  onChange={(e) => onUpdateProfile({ showSafeFrame: e.target.checked })}
                  className="nexa-chk"
                />
                Show Safe Frame in Preview
              </label>
              <label className="flex items-center gap-2 text-[12px] text-[#18181b] cursor-pointer">
                <input
                  type="checkbox"
                  checked={p.denoising}
                  onChange={(e) => onUpdateProfile({ denoising: e.target.checked })}
                  className="nexa-chk"
                />
                Auto Denoise (OIDN)
              </label>
            </div>

            <div className="mt-2.5 pt-2 border-t border-[#eef2f6] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748b]">
              <span>Max 4096 px per axis (4K) · Adaptive 24 / 64 spp</span>
              <button
                type="button"
                onClick={() =>
                  onUpdateProfile({
                    qualityProfile: p.qualityProfile === 'adaptive' ? 'legacy' : 'adaptive',
                  })
                }
                className="text-[#d45c10] font-semibold hover:underline cursor-pointer"
              >
                {p.qualityProfile === 'adaptive' ? 'Switch to Legacy 8/32' : 'Switch to Adaptive 24/64'}
              </button>
            </div>
          </div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">Image &amp; Render Channels</h3>
            <label className="flex items-start gap-2 mb-2.5 text-[12px] font-medium text-[#18181b] cursor-pointer">
              <input
                type="checkbox"
                checked={p.exportChannels}
                onChange={(e) => onUpdateProfile({ exportChannels: e.target.checked })}
                className="nexa-chk mt-0.5"
              />
              <span>Export Object-ID, Material-ID, Depth Channel and Alpha Channel</span>
            </label>
            <SliderRow
              id="outDepthRange"
              label="Depth Range"
              value={p.depthRange}
              min={1}
              max={100}
              step={0.5}
              disabled={!p.exportChannels}
              display={`${p.depthRange.toFixed(1)} m`}
              onChange={(v) => onUpdateProfile({ depthRange: v })}
            />
            <div className={`mt-2 text-[11px] ${p.exportChannels ? 'text-[#d45c10] font-medium' : 'text-[#94a3b8]'}`}>
              Object-ID · Material-ID · Depth · Alpha
            </div>
          </div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">File Format</h3>
            <div className="grid grid-cols-[90px_1fr] gap-2.5 items-center">
              <label htmlFor="outFormat" className="text-[12px] text-[#18181b]">
                Format
              </label>
              <select
                id="outFormat"
                value={p.fileFormat}
                onChange={(e) => {
                  const fmt = e.target.value as FileFormatOption;
                  onUpdateProfile({ fileFormat: fmt, ...(fmt === 'jpg' ? { applyAlpha: false } : {}) });
                }}
                className="h-[29px] px-2 rounded-[6px] border border-[#cbd2dc] bg-white text-[12px] text-[#18181b] outline-none focus:border-[#ec6a18]"
              >
                <option value="png">Portable Network Graphics (*.png)</option>
                <option value="jpg">JPEG (*.jpg)</option>
                <option value="exr">OpenEXR (*.exr)</option>
                <option value="tif">TIFF (*.tif)</option>
              </select>
            </div>
            <label className="flex items-center gap-2 mt-2 text-[12px] cursor-pointer">
              <input
                type="checkbox"
                disabled={isJpg}
                checked={!isJpg && p.applyAlpha}
                onChange={(e) => onUpdateProfile({ applyAlpha: e.target.checked })}
                className="nexa-chk"
              />
              <span className={isJpg ? 'text-[#94a3b8]' : 'text-[#18181b]'}>Apply Alpha Channel</span>
            </label>
            {isJpg && (
              <p className="mt-1.5 text-[11px] text-[#b45309]">
                JPEG does not support alpha transparency; Apply Alpha is disabled.
              </p>
            )}
          </div>

          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3">
            <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2.5">HDRI Environment</h3>
            <div className="flex flex-wrap items-center gap-1.5 mb-2.5">
              <span className="text-[11px] font-mono-num text-[#64748b] mr-1">
                {hasHdr ? p.hdriName : 'No HDR loaded'}
              </span>
              <button
                type="button"
                onClick={() => hdrInputRef.current?.click()}
                className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
              >
                Import HDR...
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdateProfile({ hdriName: 'studio_soft_4k.hdr' });
                  onToast('Sample HDR loaded.');
                }}
                className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
              >
                Use Sample HDR
              </button>
              <button
                type="button"
                disabled={!hasHdr}
                onClick={() => {
                  onUpdateProfile({ hdriName: '', hdriRotation: 0 });
                  onToast('HDR cleared.');
                }}
                className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                Clear HDR
              </button>
            </div>
            <div className="grid grid-cols-[112px_minmax(0,1fr)_56px] gap-2.5 items-center">
              <label htmlFor="outHdrRot" className={`text-[12px] ${hasHdr ? 'text-[#18181b]' : 'text-[#94a3b8]'}`}>
                HDRI Rotation (°)
              </label>
              <RangeSlider
                id="outHdrRot"
                value={p.hdriRotation}
                min={0}
                max={360}
                disabled={!hasHdr}
                onChange={(v) => onUpdateProfile({ hdriRotation: v })}
              />
              <input
                type="number"
                aria-label="HDRI rotation degrees"
                disabled={!hasHdr}
                min={0}
                max={360}
                value={p.hdriRotation}
                onChange={(e) => onUpdateProfile({ hdriRotation: clamp(Number(e.target.value) || 0, 0, 360) })}
                className="h-[25px] w-[54px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px] disabled:bg-[#f1f5f9] disabled:text-[#94a3b8]"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={jsonInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportJson(f);
          e.target.value = '';
        }}
      />
      <input
        ref={hdrInputRef}
        type="file"
        accept=".hdr,.exr,.png,.jpg,.jpeg"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) {
            onUpdateProfile({ hdriName: f.name });
            onToast(`Loaded HDR: ${f.name}`);
          }
          e.target.value = '';
        }}
      />
    </div>
  );
};
