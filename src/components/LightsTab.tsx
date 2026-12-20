import React, { useRef } from 'react';
import type { IesProfile, LightItem, LightType } from '../types/nexa';
import { BUILT_IN_IES_PROFILES } from '../data/defaults';
import { applyIesToLight, formatCleanNumber, kelvinToHex, MAX_LIGHTS, removeIesFromLight } from '../utils/nexaMath';
import { RangeSlider } from './RangeSlider';

interface LightsTabProps {
  lights: LightItem[];
  selectedId: string;
  onSelect: (id: string) => void;
  onAdd: (type: LightType) => void;
  onUpdate: (id: string, next: LightItem) => void;
  onDelete: (id: string) => void;
  onToast: (msg: string) => void;
}

export const LightsTab: React.FC<LightsTabProps> = ({
  lights,
  selectedId,
  onSelect,
  onAdd,
  onUpdate,
  onDelete,
  onToast,
}) => {
  const iesInputRef = useRef<HTMLInputElement | null>(null);
  const selected = lights.find((l) => l.id === selectedId) || lights[0];

  const handleImportIes = (file: File) => {
    if (!selected || selected.type !== 'Spot') return;
    const custom: IesProfile = {
      name: file.name.replace(/\.ies$/i, ''),
      source: 'file',
      beamSpreadDeg: 42,
      penumbra: 0.45,
      intensityScale: 1.35,
    };
    onUpdate(selected.id, applyIesToLight(selected, custom));
    onToast(`Loaded IES profile "${file.name}".`);
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Strictly 3 creation buttons: + Point, + Spot, + Rect (NO standalone IES button!) */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => onAdd('Point')}
            className="h-[30px] px-3 rounded-[6px] border border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] text-white text-[12px] font-semibold cursor-pointer whitespace-nowrap"
          >
            + Point
          </button>
          <button
            type="button"
            onClick={() => onAdd('Spot')}
            className="h-[30px] px-3 rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[12px] font-medium cursor-pointer whitespace-nowrap"
          >
            + Spot
          </button>
          <button
            type="button"
            onClick={() => onAdd('Rect')}
            className="h-[30px] px-3 rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[12px] font-medium cursor-pointer whitespace-nowrap"
          >
            + Rect
          </button>
        </div>

        <span className="font-mono-num text-[11.5px] font-medium text-[#64748b]">
          {lights.length} / {MAX_LIGHTS} render lights
        </span>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[240px_minmax(0,1fr)] gap-3 items-start">
        {/* Light List */}
        <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-2 max-h-[450px] overflow-y-auto nexa-scroll flex flex-col gap-1">
          {lights.map((light, idx) => {
            const active = selected && light.id === selected.id;
            return (
              <button
                key={light.id}
                type="button"
                onClick={() => onSelect(light.id)}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[6px] border text-left cursor-pointer ${
                  active ? 'bg-[#fff3ea] border-[#f7c7a5]' : 'border-transparent hover:bg-[#f8fafc]'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[12px] font-semibold text-[#18181b] truncate">
                    {idx + 1}. {light.name}
                  </div>
                  <div className="text-[10.5px] text-[#64748b] font-mono-num">
                    {light.type}
                    {light.type === 'Spot' && light.iesProfile ? ' + IES' : ''} · {light.power}W
                  </div>
                </div>
                <span
                  aria-hidden="true"
                  className="w-3 h-3 rounded-full border border-black/20 shrink-0"
                  style={{ backgroundColor: light.enabled ? light.color : '#cbd5e1' }}
                />
              </button>
            );
          })}
        </div>

        {/* Selected Light Inspector */}
        {selected && (
          <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3.5 flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex items-center gap-2 flex-1 min-w-[180px] text-[12px] font-semibold text-[#18181b]">
                Name
                <input
                  type="text"
                  value={selected.name}
                  onChange={(e) => onUpdate(selected.id, { ...selected, name: e.target.value })}
                  className="flex-1 h-[29px] px-2 rounded-[6px] border border-[#cbd2dc] font-normal text-[12px] outline-none focus:border-[#ec6a18]"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={selected.enabled}
                  onChange={(e) => onUpdate(selected.id, { ...selected, enabled: e.target.checked })}
                  className="nexa-chk"
                />
                Enabled
              </label>
              <label className="inline-flex items-center gap-1.5 text-[12px] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={selected.gizmo}
                  onChange={(e) => onUpdate(selected.id, { ...selected, gizmo: e.target.checked })}
                  className="nexa-chk"
                />
                Show Light Gizmo
              </label>
            </div>

            {/* Numeric Light Params */}
            <div className="flex flex-col gap-2">
              <div className="grid grid-cols-[120px_minmax(0,1fr)_64px] gap-2.5 items-center">
                <label htmlFor="lightPower" className="text-[12px]">
                  Power (W)
                </label>
                <RangeSlider
                  id="lightPower"
                  value={selected.power}
                  min={0}
                  max={2000}
                  step={10}
                  onChange={(v) => onUpdate(selected.id, { ...selected, power: v })}
                />
                <input
                  type="number"
                  aria-label="Light power watts"
                  min={0}
                  max={2000}
                  value={selected.power}
                  onChange={(e) => onUpdate(selected.id, { ...selected, power: Number(e.target.value) || 0 })}
                  className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px]"
                />
              </div>

              {selected.type === 'Rect' && (
                <>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)_64px] gap-2.5 items-center">
                    <label htmlFor="lightWidth" className="text-[12px]">
                      Width (m)
                    </label>
                    <RangeSlider
                      id="lightWidth"
                      value={selected.width}
                      min={0.1}
                      max={10}
                      step={0.1}
                      onChange={(v) => onUpdate(selected.id, { ...selected, width: Number(v.toFixed(1)) })}
                    />
                    <input
                      type="number"
                      aria-label="Light width meters"
                      min={0.1}
                      max={10}
                      step={0.1}
                      value={formatCleanNumber(selected.width, 1)}
                      onChange={(e) =>
                        onUpdate(selected.id, { ...selected, width: Math.max(0.1, Number(e.target.value) || 0.1) })
                      }
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px]"
                    />
                  </div>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)_64px] gap-2.5 items-center">
                    <label htmlFor="lightHeight" className="text-[12px]">
                      Height (m)
                    </label>
                    <RangeSlider
                      id="lightHeight"
                      value={selected.height}
                      min={0.1}
                      max={10}
                      step={0.1}
                      onChange={(v) => onUpdate(selected.id, { ...selected, height: Number(v.toFixed(1)) })}
                    />
                    <input
                      type="number"
                      aria-label="Light height meters"
                      min={0.1}
                      max={10}
                      step={0.1}
                      value={formatCleanNumber(selected.height, 1)}
                      onChange={(e) =>
                        onUpdate(selected.id, { ...selected, height: Math.max(0.1, Number(e.target.value) || 0.1) })
                      }
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px]"
                    />
                  </div>
                </>
              )}

              {selected.type === 'Spot' && (
                <>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)_64px] gap-2.5 items-center">
                    <label
                      htmlFor="lightCone"
                      className={`text-[12px] ${selected.iesProfile ? 'text-[#94a3b8]' : 'text-[#18181b]'}`}
                    >
                      Cone Angle (°)
                    </label>
                    <RangeSlider
                      id="lightCone"
                      value={selected.iesProfile ? selected.iesProfile.beamSpreadDeg : selected.cone}
                      min={10}
                      max={120}
                      disabled={!!selected.iesProfile}
                      onChange={(v) => onUpdate(selected.id, { ...selected, cone: v })}
                    />
                    <input
                      type="number"
                      aria-label="Spot cone angle degrees"
                      min={10}
                      max={120}
                      disabled={!!selected.iesProfile}
                      value={formatCleanNumber(
                        selected.iesProfile ? selected.iesProfile.beamSpreadDeg : selected.cone,
                        1,
                      )}
                      onChange={(e) => onUpdate(selected.id, { ...selected, cone: Number(e.target.value) || 35 })}
                      className="h-[26px] w-[62px] px-1.5 rounded-[5px] border border-[#cbd2dc] font-mono-num text-[11px] disabled:bg-[#f1f5f9] disabled:text-[#94a3b8]"
                    />
                  </div>
                  <div className="grid grid-cols-[120px_minmax(0,1fr)_64px] gap-2.5 items-center">
                    <label
                      htmlFor="lightBlend"
                      className={`text-[12px] ${selected.iesProfile ? 'text-[#94a3b8]' : 'text-[#18181b]'}`}
                    >
                      Edge Blend
                    </label>
                    <RangeSlider
                      id="lightBlend"
                      value={selected.iesProfile ? selected.iesProfile.penumbra : selected.edgeBlend}
                      min={0}
                      max={1}
                      step={0.05}
                      disabled={!!selected.iesProfile}
                      onChange={(v) => onUpdate(selected.id, { ...selected, edgeBlend: v })}
                    />
                    <span className="font-mono-num text-[11px] text-right text-[#18181b]">
                      {formatCleanNumber(
                        selected.iesProfile ? selected.iesProfile.penumbra : selected.edgeBlend,
                        2,
                      )}
                    </span>
                  </div>
                </>
              )}
            </div>

            {/* IES Profile strictly inside Spot Light */}
            {selected.type === 'Spot' && (
              <div className="bg-[#f8fafc] border border-[#e2e6ec] rounded-[7px] p-2.5 flex flex-col gap-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-[11.5px] font-bold text-[#18181b]">IES Profile</div>
                    <div className="text-[11px] text-[#64748b]">
                      {selected.iesProfile
                        ? `Profile active · ${selected.iesProfile.name} · Beam controlled by IES`
                        : 'No IES profile attached. Cone angle controls beam spread.'}
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => iesInputRef.current?.click()}
                      className="h-[25px] px-2.5 rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                    >
                      {selected.iesProfile ? 'Replace...' : 'Import...'}
                    </button>
                    {selected.iesProfile && (
                      <button
                        type="button"
                        onClick={() => {
                          onUpdate(selected.id, removeIesFromLight(selected));
                          onToast('IES profile removed. Original cone angle restored.');
                        }}
                        className="h-[25px] px-2.5 rounded-[5px] border border-[#fca5a5] bg-white hover:bg-[#fee2e2] text-[#b91c1c] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="text-[10.5px] text-[#64748b]">Presets:</span>
                  {BUILT_IN_IES_PROFILES.map((preset) => (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() => {
                        onUpdate(selected.id, applyIesToLight(selected, preset));
                        onToast(`Applied IES: ${preset.name}`);
                      }}
                      className={`h-[22px] px-2 rounded-[4px] border text-[10.5px] font-medium cursor-pointer ${
                        selected.iesProfile?.name === preset.name
                          ? 'bg-[#fff3ea] border-[#ec6a18] text-[#d45c10]'
                          : 'bg-white border-[#cbd2dc] text-[#526273] hover:text-[#18181b]'
                      }`}
                    >
                      {preset.name}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Color & Kelvin */}
            <div className="pt-2.5 border-t border-[#e2e6ec]">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="color"
                  aria-label="Light color"
                  value={selected.color}
                  onChange={(e) => onUpdate(selected.id, { ...selected, color: e.target.value })}
                  className="nexa-swatch"
                />
                <span className="text-[11.5px] text-[#64748b]">Kelvin</span>
                <div className="flex-1 min-w-[110px]">
                  <RangeSlider
                    value={selected.kelvin}
                    min={2000}
                    max={12000}
                    step={100}
                    ariaLabel="Light color temperature Kelvin"
                    onChange={(k) => onUpdate(selected.id, { ...selected, kelvin: k, color: kelvinToHex(k) })}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-semibold text-[#18181b] w-[48px] text-right">
                  {selected.kelvin} K
                </span>
                {[2700, 4000, 6500].map((k) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => onUpdate(selected.id, { ...selected, kelvin: k, color: kelvinToHex(k) })}
                    className="h-[24px] px-2 rounded-[5px] border border-[#cbd2dc] bg-[#f8fafc] hover:border-[#ec6a18] hover:bg-[#fff3ea] text-[11px] font-semibold cursor-pointer"
                  >
                    {k}K
                  </button>
                ))}
              </div>
            </div>

            <div>
              <button
                type="button"
                onClick={() => onDelete(selected.id)}
                className="h-[30px] px-3 rounded-[6px] border border-[#fca5a5] bg-white hover:bg-[#fee2e2] text-[#b91c1c] text-[12px] font-medium cursor-pointer"
              >
                Delete Light
              </button>
            </div>
          </div>
        )}
      </div>

      <input
        ref={iesInputRef}
        type="file"
        accept=".ies,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) handleImportIes(f);
          e.target.value = '';
        }}
      />
    </div>
  );
};
