import React, { useRef, useState } from 'react';
import { ChevronRight, Crosshair, Search } from 'lucide-react';
import type {
  HeightMode,
  MaterialItem,
  MaterialType,
  SandblastMode,
  SandblastPattern,
  TextureSlot,
} from '../types/nexa';
import { hexToRgb01, kelvinToHex, rgb01ToHex, validatePngBytes } from '../utils/nexaMath';
import { getBrickMaps, getGrassMaps, TEX_SIZE } from '../utils/proceduralTextures';
import { MaterialSphere } from './MaterialSphere';
import { RangeSlider } from './RangeSlider';

interface MaterialsTabProps {
  materials: MaterialItem[];
  selectedId: string;
  pickMode: boolean;
  onSelect: (id: string) => void;
  onUpdate: (id: string, patch: Partial<MaterialItem>) => void;
  onTogglePickMode: () => void;
  onToast: (msg: string) => void;
}

const FILTERS = ['All', 'Generic', 'Glass', 'Grass', 'Water', 'Emit'] as const;

export const MaterialsTab: React.FC<MaterialsTabProps> = ({
  materials,
  selectedId,
  pickMode,
  onSelect,
  onUpdate,
  onTogglePickMode,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('All');
  const [openAcc, setOpenAcc] = useState<Record<string, boolean>>({
    albedo: true,
    height: true,
    reflections: true,
    glass: true,
    grass: true,
    water: true,
    emit: true,
    uv: true,
  });
  const [uploadError, setUploadError] = useState<string | null>(null);
  const uploadSlotRef = useRef<TextureSlot | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const mat = materials.find((m) => m.id === selectedId) || materials[0];

  const filtered = materials.filter((m) => {
    const typeOk = filter === 'All' || (filter === 'Emit' ? m.type === 'Emissive' : m.type === filter);
    const qOk = !search.trim() || m.name.toLowerCase().includes(search.trim().toLowerCase());
    return typeOk && qOk;
  });

  const toggleAcc = (key: string) => {
    setOpenAcc((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const triggerUpload = (slot: TextureSlot) => {
    uploadSlotRef.current = slot;
    fileRef.current?.click();
  };

  const handleFile = async (file: File) => {
    const slot = uploadSlotRef.current;
    if (!slot) return;
    setUploadError(null);

    // Run real FIX1 PNG header verification whenever a PNG file is uploaded!
    if (file.type === 'image/png' || file.name.toLowerCase().endsWith('.png')) {
      const buf = new Uint8Array(await file.arrayBuffer());
      const check = validatePngBytes(buf);
      if (!check.valid) {
        setUploadError(`NEXA PNG check rejected "${file.name}": ${check.error} (${check.details})`);
        onToast(`Rejected PNG: ${check.error}`);
        return;
      }
      onToast(`Validated PNG (${check.mode}) · ${check.width}×${check.height} px`);
    }

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = TEX_SIZE;
        c.height = TEX_SIZE;
        const ctx = c.getContext('2d')!;
        ctx.drawImage(img, 0, 0, TEX_SIZE, TEX_SIZE);
        const data = ctx.getImageData(0, 0, TEX_SIZE, TEX_SIZE).data;
        onUpdate(mat.id, {
          modified: true,
          maps: {
            ...mat.maps,
            [slot]: { name: file.name, url: c.toDataURL('image/png'), data, width: TEX_SIZE, height: TEX_SIZE },
          },
        });
        onToast(`Loaded map: ${file.name}`);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const clearSlot = (slot: TextureSlot) => {
    onUpdate(mat.id, {
      modified: true,
      maps: { ...mat.maps, [slot]: null },
    });
    onToast('Map cleared.');
  };

  const renderAcc = (key: string, title: string, content: React.ReactNode) => {
    const isOpen = !!openAcc[key];
    return (
      <div className="bg-white border border-[#e2e6ec] rounded-[8px] overflow-hidden shrink-0">
        <button
          type="button"
          onClick={() => toggleAcc(key)}
          aria-expanded={isOpen}
          className={`w-full px-3 py-2 flex items-center gap-1.5 text-[12px] font-bold text-[#18181b] text-left cursor-pointer border-b ${
            isOpen ? 'bg-white border-[#eef2f6]' : 'bg-[#fafbfc] border-transparent'
          }`}
        >
          <ChevronRight
            className={`w-3.5 h-3.5 transition-transform ${isOpen ? 'rotate-90 text-[#ec6a18]' : 'text-[#64748b]'}`}
          />
          <span>{title}</span>
        </button>
        {isOpen && <div className="p-2.5">{content}</div>}
      </div>
    );
  };

  const maxH = mat.type === 'Grass' ? 300 : 100;
  const emitRgb = hexToRgb01(mat.emitColor || '#ffd28a');

  return (
    <div className="grid grid-cols-1 md:grid-cols-[235px_minmax(0,1fr)] gap-3 min-h-[470px]">
      {/* Left Material Browser */}
      <aside className="bg-white border border-[#e2e6ec] rounded-[8px] p-2.5 flex flex-col gap-2 max-h-[540px]">
        <button
          type="button"
          onClick={onTogglePickMode}
          aria-pressed={pickMode}
          className={`h-[29px] px-2.5 rounded-[6px] border text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer transition-colors ${
            pickMode
              ? 'bg-[#fff3ea] border-[#ec6a18] text-[#d45c10]'
              : 'bg-[#f8fafc] border-[#cbd2dc] text-[#18181b] hover:border-[#f7c7a5]'
          }`}
        >
          <Crosshair className="w-3.5 h-3.5" />
          <span>{pickMode ? 'Click Surface in Preview' : 'Pick in Preview'}</span>
        </button>

        <div className="relative">
          <Search className="w-3.5 h-3.5 text-[#94a3b8] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search materials..."
            aria-label="Search materials"
            className="w-full h-[29px] pl-7 pr-2 rounded-[6px] border border-[#cbd2dc] text-[12px] outline-none focus:border-[#ec6a18]"
          />
        </div>

        <div className="flex flex-wrap gap-1">
          {FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              onClick={() => setFilter(f)}
              className={`px-2 py-0.5 rounded-[5px] border text-[10.5px] font-semibold cursor-pointer ${
                filter === f
                  ? 'bg-[#ec6a18] border-[#ec6a18] text-white'
                  : 'bg-[#f8fafc] border-[#e2e6ec] text-[#64748b] hover:text-[#18181b]'
              }`}
            >
              {f}
            </button>
          ))}
        </div>

        <div className="flex-1 overflow-y-auto nexa-scroll flex flex-col gap-1 pr-0.5">
          {filtered.map((item) => {
            const active = item.id === mat.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelect(item.id)}
                className={`w-full flex items-center gap-2.5 px-2 py-1.5 rounded-[6px] border text-left cursor-pointer ${
                  active
                    ? 'bg-[#fff3ea] border-[#f7c7a5]'
                    : 'bg-transparent border-transparent hover:bg-[#f8fafc]'
                }`}
              >
                <div
                  className="w-8 h-8 rounded-[5px] border border-black/15 overflow-hidden shrink-0"
                  style={{ backgroundColor: item.baseColor }}
                >
                  {item.maps.baseColor && (
                    <img src={item.maps.baseColor.url} alt="" className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="text-[12px] font-semibold text-[#18181b] truncate">{item.name}</div>
                  <div className="text-[10.5px] text-[#64748b]">
                    {item.type}
                    {item.modified ? ' · Edited' : ''}
                  </div>
                </div>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <div className="text-[11.5px] text-[#64748b] text-center py-6">No matching materials.</div>
          )}
        </div>
      </aside>

      {/* Right Material Inspector */}
      <div className="flex flex-col gap-2 min-w-0">
        <div className="bg-white border border-[#e2e6ec] rounded-[8px] px-3.5 py-2.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[14.5px] font-bold text-[#18181b] m-0 mb-1.5 truncate">{mat.name}</h2>
            <div className="flex flex-wrap items-center gap-1.5">
              <select
                aria-label="Material type"
                value={mat.type}
                onChange={(e) => onUpdate(mat.id, { type: e.target.value as MaterialType, modified: true })}
                className="h-[27px] px-2 min-w-[110px] rounded-[5px] border border-[#cbd2dc] bg-white text-[12px] font-semibold text-[#18181b] outline-none focus:border-[#ec6a18]"
              >
                <option value="Generic">Generic</option>
                <option value="Glass">Glass</option>
                <option value="Grass">Grass</option>
                <option value="Water">Water</option>
                <option value="Emissive">Emissive</option>
              </select>
              <button
                type="button"
                onClick={() => {
                  if (mat.type === 'Emissive') return;
                  const sample = mat.type === 'Grass' ? getGrassMaps() : getBrickMaps();
                  onUpdate(mat.id, { modified: true, maps: { ...mat.maps, ...sample } });
                  onToast('Sample PBR maps loaded.');
                }}
                className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] hover:border-[#ec6a18] hover:bg-[#fff3ea] hover:text-[#d45c10] text-[11px] font-semibold cursor-pointer"
              >
                Load Sample PBR
              </button>
              <button
                type="button"
                onClick={() => {
                  onUpdate(mat.id, {
                    modified: true,
                    maps: {
                      baseColor: null,
                      normal: null,
                      roughness: null,
                      metalness: null,
                      ao: null,
                      height: null,
                      emission: null,
                      sandMask: null,
                    },
                  });
                  onToast('All maps cleared.');
                }}
                className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] hover:border-[#ec6a18] hover:bg-[#fff3ea] hover:text-[#d45c10] text-[11px] font-semibold cursor-pointer"
              >
                Clear Maps
              </button>
            </div>
          </div>

          <MaterialSphere material={mat} />
        </div>

        {uploadError && (
          <div className="bg-[#fee2e2] border border-[#fca5a5] text-[#991b1b] rounded-[6px] px-3 py-1.5 text-[11.5px]">
            {uploadError}
          </div>
        )}

        <div className="flex-1 overflow-y-auto nexa-scroll flex flex-col gap-2 pr-0.5">
          {mat.type === 'Emissive' ? (
            renderAcc(
              'emit',
              'Self-Illumination',
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[12px] text-[#18181b] w-[108px]">Emission Color</span>
                  <input
                    type="color"
                    aria-label="Emission color"
                    value={mat.emitColor || '#ffd28a'}
                    onChange={(e) => onUpdate(mat.id, { emitColor: e.target.value, modified: true })}
                    className="nexa-swatch"
                  />
                  {[2700, 4000, 6500].map((k) => (
                    <button
                      key={k}
                      type="button"
                      onClick={() => onUpdate(mat.id, { emitColor: kelvinToHex(k), modified: true })}
                      className="h-[24px] px-2 rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] text-[11px] font-semibold hover:border-[#ec6a18] hover:bg-[#fff3ea] cursor-pointer"
                    >
                      {k}K
                    </button>
                  ))}
                </div>
                <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                  <label htmlFor="emLum" className="text-[12px] text-[#18181b]">
                    Luminance (cd/m²)
                  </label>
                  <RangeSlider
                    id="emLum"
                    value={mat.luminance ?? 2400}
                    min={0}
                    max={5000}
                    step={50}
                    onChange={(v) => onUpdate(mat.id, { luminance: v, modified: true })}
                  />
                  <span className="font-mono-num text-[11px] font-semibold text-right">
                    {mat.luminance ?? 2400}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div
                    className={`w-11 h-11 rounded-[5px] border flex items-center justify-center text-[9.5px] text-[#94a3b8] overflow-hidden shrink-0 ${
                      mat.maps.emission ? 'border-[#cbd2dc]' : 'border-dashed border-[#cbd2dc] bg-[#f8fafc]'
                    }`}
                  >
                    {mat.maps.emission ? (
                      <img src={mat.maps.emission.url} alt="" className="w-full h-full object-cover" />
                    ) : (
                      'None'
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => triggerUpload('emission')}
                    className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
                  >
                    Upload Emission Map
                  </button>
                  <button
                    type="button"
                    disabled={!mat.maps.emission}
                    onClick={() => clearSlot('emission')}
                    className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    Clear
                  </button>
                </div>
              </div>,
            )
          ) : (
            <>
              {renderAcc(
                'albedo',
                'Albedo',
                <div className="flex flex-wrap items-center gap-3.5">
                  <div className="flex items-center gap-2">
                    <div
                      className={`w-11 h-11 rounded-[5px] border flex items-center justify-center text-[9.5px] text-[#94a3b8] overflow-hidden shrink-0 ${
                        mat.maps.baseColor ? 'border-[#cbd2dc]' : 'border-dashed border-[#cbd2dc] bg-[#f8fafc]'
                      }`}
                    >
                      {mat.maps.baseColor ? (
                        <img src={mat.maps.baseColor.url} alt="" className="w-full h-full object-cover" />
                      ) : (
                        'None'
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => triggerUpload('baseColor')}
                        className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
                      >
                        Upload
                      </button>
                      <button
                        type="button"
                        disabled={!mat.maps.baseColor}
                        onClick={() => clearSlot('baseColor')}
                        className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white text-[11px] font-medium hover:bg-[#f1f5f9] disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                      >
                        Clear
                      </button>
                      <input
                        type="color"
                        aria-label="Base albedo color"
                        value={mat.baseColor}
                        onChange={(e) => onUpdate(mat.id, { baseColor: e.target.value, modified: true })}
                        className="nexa-swatch !w-[26px] !h-[25px]"
                      />
                    </div>
                  </div>
                  <div className="flex-1 min-w-[130px]">
                    <div className="flex justify-between text-[11px] mb-1">
                      <span>Image Fade</span>
                      <span className="font-mono-num">{mat.imageFade}%</span>
                    </div>
                    <RangeSlider
                      value={mat.imageFade}
                      min={0}
                      max={100}
                      ariaLabel="Image fade"
                      onChange={(v) => onUpdate(mat.id, { imageFade: v, modified: true })}
                    />
                  </div>
                </div>,
              )}

              {renderAcc(
                'height',
                'Height Map',
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="inline-flex border border-[#cbd2dc] rounded-[6px] overflow-hidden bg-[#f8fafc]">
                      {(['Bump', 'Normal', 'Displacement'] as HeightMode[]).map((hm) => (
                        <button
                          key={hm}
                          type="button"
                          onClick={() => onUpdate(mat.id, { heightMode: hm, modified: true })}
                          className={`px-2.5 py-1 text-[11px] font-semibold border-r last:border-r-0 border-[#e2e6ec] cursor-pointer ${
                            mat.heightMode === hm ? 'bg-[#ec6a18] text-white' : 'text-[#64748b] hover:text-[#18181b]'
                          }`}
                        >
                          {hm}
                        </button>
                      ))}
                    </div>
                    <label className="inline-flex items-center gap-1.5 text-[11px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={mat.flipY}
                        onChange={(e) => onUpdate(mat.id, { flipY: e.target.checked, modified: true })}
                        className="nexa-chk"
                      />
                      Flip Y (DX → GL)
                    </label>
                  </div>
                  <div className="flex flex-wrap items-center gap-2.5">
                    {(['normal', 'height'] as const).map((slot) => (
                      <div key={slot} className="flex items-center gap-1.5">
                        <div
                          className={`w-10 h-10 rounded-[5px] border flex items-center justify-center text-[9px] text-[#94a3b8] overflow-hidden shrink-0 ${
                            mat.maps[slot] ? 'border-[#cbd2dc]' : 'border-dashed border-[#cbd2dc] bg-[#f8fafc]'
                          }`}
                        >
                          {mat.maps[slot] ? (
                            <img src={mat.maps[slot]!.url} alt="" className="w-full h-full object-cover" />
                          ) : slot === 'normal' ? (
                            'Normal'
                          ) : (
                            'Height'
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => triggerUpload(slot)}
                          className="h-[24px] px-1.5 rounded-[4px] border border-[#cbd2dc] bg-white text-[10.5px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          disabled={!mat.maps[slot]}
                          onClick={() => clearSlot(slot)}
                          className="h-[24px] px-1.5 rounded-[4px] border border-[#cbd2dc] bg-white text-[10.5px] font-medium hover:bg-[#f1f5f9] disabled:opacity-45 cursor-pointer"
                        >
                          Clr
                        </button>
                      </div>
                    ))}
                    <div className="flex-1 min-w-[110px]">
                      <div className="flex justify-between text-[11px] mb-1">
                        <span>Strength</span>
                        <span className="font-mono-num">{mat.heightStrength}%</span>
                      </div>
                      <RangeSlider
                        value={Math.min(mat.heightStrength, maxH)}
                        min={0}
                        max={maxH}
                        ariaLabel="Height strength"
                        onChange={(v) => onUpdate(mat.id, { heightStrength: v, modified: true })}
                      />
                    </div>
                  </div>
                </div>,
              )}

              {renderAcc(
                'reflections',
                'Reflections',
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                  <div className="bg-[#f8fafc] border border-[#e2e6ec] rounded-[6px] p-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>Roughness</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => triggerUpload('roughness')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] cursor-pointer"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          disabled={!mat.maps.roughness}
                          onClick={() => clearSlot('roughness')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] disabled:opacity-40 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    {mat.maps.roughness ? (
                      <span className="text-[10.5px] font-medium text-[#64748b]">Locked by map</span>
                    ) : (
                      <>
                        <RangeSlider
                          value={mat.roughness}
                          min={0}
                          max={1}
                          step={0.01}
                          ariaLabel="Roughness"
                          onChange={(v) => onUpdate(mat.id, { roughness: v, modified: true })}
                        />
                        <span className="font-mono-num text-[10.5px] text-right">{mat.roughness.toFixed(2)}</span>
                      </>
                    )}
                  </div>

                  <div className="bg-[#f8fafc] border border-[#e2e6ec] rounded-[6px] p-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>Metalness</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => triggerUpload('metalness')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] cursor-pointer"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          disabled={!mat.maps.metalness}
                          onClick={() => clearSlot('metalness')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] disabled:opacity-40 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    {mat.maps.metalness ? (
                      <span className="text-[10.5px] font-medium text-[#64748b]">Locked by map</span>
                    ) : (
                      <>
                        <RangeSlider
                          value={mat.metalness}
                          min={0}
                          max={1}
                          step={0.01}
                          ariaLabel="Metalness"
                          onChange={(v) => onUpdate(mat.id, { metalness: v, modified: true })}
                        />
                        <span className="font-mono-num text-[10.5px] text-right">{mat.metalness.toFixed(2)}</span>
                      </>
                    )}
                  </div>

                  <div className="bg-[#f8fafc] border border-[#e2e6ec] rounded-[6px] p-2 flex flex-col gap-1.5">
                    <div className="flex items-center justify-between text-[11px] font-bold">
                      <span>AO</span>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => triggerUpload('ao')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] cursor-pointer"
                        >
                          Up
                        </button>
                        <button
                          type="button"
                          disabled={!mat.maps.ao}
                          onClick={() => clearSlot('ao')}
                          className="px-1.5 py-0.5 rounded border border-[#cbd2dc] bg-white text-[10px] disabled:opacity-40 cursor-pointer"
                        >
                          ×
                        </button>
                      </div>
                    </div>
                    <RangeSlider
                      value={mat.aoStrength}
                      min={0}
                      max={100}
                      ariaLabel="AO strength"
                      onChange={(v) => onUpdate(mat.id, { aoStrength: v, modified: true })}
                    />
                    <span className="font-mono-num text-[10.5px] text-right">{mat.aoStrength}%</span>
                  </div>
                </div>,
              )}

              {mat.type === 'Glass' &&
                renderAcc(
                  'glass',
                  'Transparency & Sandblast',
                  <div className="flex flex-col gap-2">
                    <div className="flex items-center gap-3">
                      <span className="text-[12px] w-[108px]">Tint Color</span>
                      <input
                        type="color"
                        aria-label="Glass tint"
                        value={mat.glassTint || '#cce8f4'}
                        onChange={(e) => onUpdate(mat.id, { glassTint: e.target.value, modified: true })}
                        className="nexa-swatch"
                      />
                      <span className="text-[11.5px] text-[#64748b] ml-auto">IOR</span>
                      <input
                        type="number"
                        aria-label="Glass IOR"
                        min={1}
                        max={2.4}
                        step={0.05}
                        value={mat.ior ?? 1.5}
                        onChange={(e) => onUpdate(mat.id, { ior: Number(e.target.value) || 1.5, modified: true })}
                        className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px]"
                      />
                    </div>
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_48px] gap-2.5 items-center">
                      <span className="text-[12px]">Transparency</span>
                      <RangeSlider
                        value={mat.transparency ?? 72}
                        min={0}
                        max={100}
                        ariaLabel="Glass transparency"
                        onChange={(v) => onUpdate(mat.id, { transparency: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] font-semibold text-right">
                        {mat.transparency ?? 72}%
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[11.5px] font-semibold">Sandblast</span>
                      <div className="inline-flex border border-[#cbd2dc] rounded-[6px] overflow-hidden bg-[#f8fafc]">
                        {(['None', 'Uniform', 'Patterned'] as SandblastMode[]).map((sm) => (
                          <button
                            key={sm}
                            type="button"
                            onClick={() => onUpdate(mat.id, { sandMode: sm, modified: true })}
                            className={`px-2 py-0.5 text-[11px] font-semibold border-r last:border-r-0 border-[#e2e6ec] cursor-pointer ${
                              mat.sandMode === sm ? 'bg-[#ec6a18] text-white' : 'text-[#64748b]'
                            }`}
                          >
                            {sm}
                          </button>
                        ))}
                      </div>
                      <select
                        aria-label="Sandblast pattern"
                        value={mat.sandPattern || 'Horizontal Stripes'}
                        onChange={(e) =>
                          onUpdate(mat.id, { sandPattern: e.target.value as SandblastPattern, modified: true })
                        }
                        className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] text-[11px]"
                      >
                        {(['Horizontal Stripes', 'Vertical Stripes', 'Grid', 'Dots', 'Border', 'Leaf'] as const).map(
                          (pat) => (
                            <option key={pat}>{pat}</option>
                          ),
                        )}
                      </select>
                      <label className="inline-flex items-center gap-1 text-[11px] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={!!mat.sandInvert}
                          onChange={(e) => onUpdate(mat.id, { sandInvert: e.target.checked, modified: true })}
                          className="nexa-chk"
                        />
                        Invert
                      </label>
                    </div>
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_48px] gap-2.5 items-center">
                      <span className="text-[12px]">Intensity</span>
                      <RangeSlider
                        value={mat.sandIntensity ?? 68}
                        min={0}
                        max={100}
                        ariaLabel="Sandblast intensity"
                        onChange={(v) => onUpdate(mat.id, { sandIntensity: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] font-semibold text-right">
                        {mat.sandIntensity ?? 68}%
                      </span>
                    </div>
                  </div>,
                )}

              {mat.type === 'Grass' &&
                renderAcc(
                  'grass',
                  'Grass Settings',
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                      <span className="text-[12px]">Blade Height</span>
                      <RangeSlider
                        value={mat.bladeHeight ?? 45}
                        min={10}
                        max={120}
                        ariaLabel="Blade height"
                        onChange={(v) => onUpdate(mat.id, { bladeHeight: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] text-right">{mat.bladeHeight ?? 45} mm</span>
                    </div>
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                      <span className="text-[12px]">Density</span>
                      <RangeSlider
                        value={mat.density ?? 85}
                        min={10}
                        max={100}
                        ariaLabel="Grass density"
                        onChange={(v) => onUpdate(mat.id, { density: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] text-right">{mat.density ?? 85}%</span>
                    </div>
                    <label className="flex items-center gap-2 text-[12px] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!mat.disp3d}
                        onChange={(e) => onUpdate(mat.id, { disp3d: e.target.checked, modified: true })}
                        className="nexa-chk"
                      />
                      3D Displacement
                    </label>
                  </div>,
                )}

              {mat.type === 'Water' &&
                renderAcc(
                  'water',
                  'Water Settings',
                  <div className="flex flex-col gap-2">
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                      <span className="text-[12px]">Wave Height</span>
                      <RangeSlider
                        value={mat.waveHeight ?? 42}
                        min={0}
                        max={100}
                        ariaLabel="Wave height"
                        onChange={(v) => onUpdate(mat.id, { waveHeight: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] text-right">{mat.waveHeight ?? 42}%</span>
                    </div>
                    <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                      <span className="text-[12px]">Clarity</span>
                      <RangeSlider
                        value={mat.clarity ?? 78}
                        min={0}
                        max={100}
                        ariaLabel="Water clarity"
                        onChange={(v) => onUpdate(mat.id, { clarity: v, modified: true })}
                      />
                      <span className="font-mono-num text-[11px] text-right">{mat.clarity ?? 78}%</span>
                    </div>
                  </div>,
                )}

              {/* Build 027 V2: Emissive checkbox with editable RGB color */}
              {renderAcc(
                'emit',
                'Emissive Override',
                <div className="flex flex-col gap-2">
                  <div className="flex flex-wrap items-center gap-3">
                    <label className="inline-flex items-center gap-2 text-[12px] font-medium cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!!mat.emissiveEnabled}
                        onChange={(e) =>
                          onUpdate(mat.id, {
                            emissiveEnabled: e.target.checked,
                            luminance: e.target.checked ? Math.max(800, mat.luminance ?? 0) : 0,
                            modified: true,
                          })
                        }
                        className="nexa-chk"
                      />
                      Enable Emissive
                    </label>
                    <input
                      type="color"
                      aria-label="Emissive override color"
                      value={mat.emitColor || '#ffd28a'}
                      onChange={(e) => onUpdate(mat.id, { emitColor: e.target.value, modified: true })}
                      className="nexa-swatch"
                    />
                    <span className="font-mono-num text-[11px] text-[#64748b]">
                      RGB ({emitRgb.join(', ')})
                    </span>
                    <button
                      type="button"
                      onClick={() => onUpdate(mat.id, { emitColor: rgb01ToHex(1, 0.82, 0.56), modified: true })}
                      className="text-[11px] font-semibold text-[#d45c10] hover:underline cursor-pointer"
                    >
                      Warm
                    </button>
                  </div>
                  <div className="grid grid-cols-[108px_minmax(0,1fr)_52px] gap-2.5 items-center">
                    <span className={`text-[12px] ${mat.emissiveEnabled ? 'text-[#18181b]' : 'text-[#94a3b8]'}`}>
                      Strength
                    </span>
                    <RangeSlider
                      value={mat.luminance ?? 0}
                      min={0}
                      max={4000}
                      step={50}
                      disabled={!mat.emissiveEnabled}
                      ariaLabel="Emissive strength"
                      onChange={(v) => onUpdate(mat.id, { luminance: v, modified: true })}
                    />
                    <span className="font-mono-num text-[11px] font-semibold text-right">
                      {mat.luminance ?? 0}
                    </span>
                  </div>
                </div>,
              )}

              {renderAcc(
                'uv',
                'Texture Transformation',
                <div className="flex flex-wrap items-center gap-3">
                  <label className="text-[11.5px] flex items-center gap-1.5">
                    Width (m)
                    <input
                      type="number"
                      step={0.1}
                      value={Number(mat.uvW.toFixed(2))}
                      onChange={(e) => onUpdate(mat.id, { uvW: Math.max(0.1, Number(e.target.value) || 1) })}
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11.5px]"
                    />
                  </label>
                  <label className="text-[11.5px] flex items-center gap-1.5">
                    Height (m)
                    <input
                      type="number"
                      step={0.1}
                      value={Number(mat.uvH.toFixed(2))}
                      onChange={(e) => onUpdate(mat.id, { uvH: Math.max(0.1, Number(e.target.value) || 1) })}
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11.5px]"
                    />
                  </label>
                  <label className="text-[11.5px] flex items-center gap-1.5">
                    Rotation (°)
                    <input
                      type="number"
                      step={5}
                      value={mat.uvRot}
                      onChange={(e) => onUpdate(mat.id, { uvRot: Number(e.target.value) || 0 })}
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11.5px]"
                    />
                  </label>
                </div>,
              )}
            </>
          )}
        </div>
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
};
