import React, { useRef, useState } from 'react';
import { ChevronDown, ChevronRight, Upload } from 'lucide-react';
import type { PngValidationResult, UatChecklistItem } from '../types/nexa';
import { BUILD_027_INFO } from '../data/defaults';
import { buildSyntheticPngHeader, validatePngBytes } from '../utils/nexaMath';

interface SystemTabProps {
  rendererInfo: { gpuLabel: string; isSoftwareGl: boolean };
  checklist: UatChecklistItem[];
  onToggleChecklist: (id: string) => void;
  onResetChecklist: () => void;
}

const KvRow: React.FC<{ label: string; value: string; mono?: boolean }> = ({ label, value, mono }) => (
  <div className="flex items-center justify-between gap-3 py-1.5 border-b last:border-b-0 border-[#f1f5f9] text-[12px]">
    <span className="text-[#64748b] shrink-0">{label}</span>
    <span className={`font-semibold text-[#18181b] text-right truncate ${mono ? 'font-mono-num' : ''}`}>
      {value}
    </span>
  </div>
);

export const SystemTab: React.FC<SystemTabProps> = ({
  rendererInfo,
  checklist,
  onToggleChecklist,
  onResetChecklist,
}) => {
  const [showTools, setShowTools] = useState(false);
  const [pngResult, setPngResult] = useState<PngValidationResult | null>(null);
  const [pngName, setPngName] = useState<string>('');
  const [selfTestRows, setSelfTestRows] = useState<Array<{ label: string; result: PngValidationResult }>>([]);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const logicalCores = typeof navigator !== 'undefined' && navigator.hardwareConcurrency ? navigator.hardwareConcurrency : 8;
  const checkedCount = checklist.filter((c) => c.checked).length;

  const runSelfTestSuite = () => {
    const cases: Array<[string, Uint8Array]> = [
      ['RGB (8-bit)', buildSyntheticPngHeader(512, 512, 8, 2)],
      ['RGBA (8-bit)', buildSyntheticPngHeader(512, 512, 8, 6)],
      ['LA (8-bit)', buildSyntheticPngHeader(512, 512, 8, 4)],
      ['P (Indexed)', buildSyntheticPngHeader(512, 512, 8, 3)],
      ['L (Grayscale)', buildSyntheticPngHeader(512, 512, 8, 0)],
      ['1 (1-bit Mask)', buildSyntheticPngHeader(512, 512, 1, 0)],
      ['I;16 (16-bit)', buildSyntheticPngHeader(512, 512, 16, 0)],
      ['Animated APNG', buildSyntheticPngHeader(256, 256, 8, 2, { animated: true })],
      ['Oversized 4097px', buildSyntheticPngHeader(4097, 256, 8, 2)],
      ['Corrupt CRC32', buildSyntheticPngHeader(256, 256, 8, 2, { corruptCrc: true })],
    ];
    setSelfTestRows(cases.map(([label, bytes]) => ({ label, result: validatePngBytes(bytes) })));
  };

  const inspectFile = async (file: File) => {
    const buf = new Uint8Array(await file.arrayBuffer());
    setPngName(file.name);
    setPngResult(validatePngBytes(buf));
  };

  return (
    <div className="flex flex-col gap-3">
      {/* Exact clean 2×2 read-only System grid matching prototype (NO duplicate lights!) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3.5">
          <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2">Rendering Device</h3>
          <KvRow label="Session mode" value="WebGL Preview" mono />
          <KvRow label="Compute target" value="Auto (RTX / GPU / CPU)" />
          <KvRow label="Backend" value={rendererInfo.isSoftwareGl ? 'Software WebGL' : 'Hardware GPU'} />
          <KvRow label="Renderer" value={rendererInfo.gpuLabel.slice(0, 40)} />
          <p className="mt-2.5 text-[11px] text-[#64748b] m-0">
            All light controls are consolidated in the Lights tab.
          </p>
        </div>

        <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3.5">
          <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2">Hardware</h3>
          <KvRow label="Logical processors" value={String(logicalCores)} mono />
          <KvRow label="Output cap" value="4096 px / axis (4K)" mono />
          <KvRow label="PNG texture cap" value="4096 px · 16 MiB" mono />
        </div>

        <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3.5">
          <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2">Runtime</h3>
          <KvRow label="Environment" value="Browser Prototype" />
          <KvRow label="Live Sync" value="Instant local state" />
          <KvRow label="Payload manifest" value={`${BUILD_027_INFO.payloadFiles} files`} mono />
        </div>

        <div className="bg-white border border-[#e2e6ec] rounded-[8px] p-3.5">
          <h3 className="text-[12.5px] font-bold text-[#18181b] mb-2">About</h3>
          <KvRow label="NEXA Render" value={BUILD_027_INFO.version} mono />
          <KvRow label="Candidate" value={BUILD_027_INFO.build} mono />
          <KvRow label="Target Host" value="SketchUp 2026" mono />
        </div>
      </div>

      {/* Collapsible Diagnostics: PNG Validator (FIX1) & Native UAT Checklist */}
      <div className="bg-white border border-[#e2e6ec] rounded-[8px] overflow-hidden">
        <button
          type="button"
          onClick={() => setShowTools((v) => !v)}
          aria-expanded={showTools}
          className="w-full px-3.5 py-2.5 flex items-center justify-between text-[12px] font-bold text-[#18181b] hover:bg-[#fafbfc] cursor-pointer"
        >
          <span className="inline-flex items-center gap-1.5">
            {showTools ? (
              <ChevronDown className="w-3.5 h-3.5 text-[#ec6a18]" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[#64748b]" />
            )}
            <span>PNG Texture Check (FIX1) &amp; Build 027 Handover Checklist</span>
          </span>
          <span className="font-mono-num text-[11px] font-medium text-[#64748b]">
            {checkedCount}/{checklist.length} checked
          </span>
        </button>

        {showTools && (
          <div className="border-t border-[#e2e6ec] p-3.5 flex flex-col gap-4">
            {/* PNG FIX1 Validator */}
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-bold text-[#18181b]">PNG Compatibility Check (FIX1)</div>
                  <div className="text-[11px] text-[#64748b]">
                    Static PNG up to 4096 px &amp; 16 MiB · Supports RGB, RGBA, LA, P, L, 1, I;16
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    className="h-[27px] px-2.5 rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    Inspect PNG File
                  </button>
                  <button
                    type="button"
                    onClick={runSelfTestSuite}
                    className="h-[27px] px-2.5 rounded-[5px] border border-[#f7c7a5] bg-[#fff3ea] hover:border-[#ec6a18] text-[#d45c10] text-[11px] font-semibold cursor-pointer"
                  >
                    Run 7-Mode Self Test
                  </button>
                </div>
              </div>

              {pngResult && (
                <div
                  className={`rounded-[6px] border px-3 py-2 text-[11.5px] ${
                    pngResult.valid
                      ? 'bg-[#dcfce7] border-[#86efac] text-[#14532d]'
                      : 'bg-[#fee2e2] border-[#fca5a5] text-[#991b1b]'
                  }`}
                >
                  <strong>{pngName}:</strong> {pngResult.valid ? 'ACCEPTED' : `REJECTED — ${pngResult.error}`} ·{' '}
                  {pngResult.details}
                </div>
              )}

              {selfTestRows.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 mt-1">
                  {selfTestRows.map((row) => (
                    <div
                      key={row.label}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-[5px] bg-[#f8fafc] border border-[#e2e6ec] text-[11px]"
                    >
                      <span className="font-medium text-[#18181b]">{row.label}</span>
                      <span
                        className={`font-mono-num font-semibold ${
                          row.result.valid ? 'text-[#15803d]' : 'text-[#b91c1c]'
                        }`}
                      >
                        {row.result.valid ? 'PASS' : 'REJECTED'}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Build 027 Handover Summary & Native UAT Checklist */}
            <div className="pt-3 border-t border-[#e2e6ec] flex flex-col gap-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[12px] font-bold text-[#18181b]">Build 027 V2 Reference &amp; UAT Notes</div>
                  <div className="text-[11px] text-[#64748b] font-mono-num">
                    {BUILD_027_INFO.bridgeFiles} bridge · {BUILD_027_INFO.runtimeFiles} runtime · {BUILD_027_INFO.rubyTests}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={onResetChecklist}
                  className="text-[11px] font-semibold text-[#64748b] hover:text-[#18181b] cursor-pointer"
                >
                  Reset Checklist
                </button>
              </div>
              <div className="text-[10.5px] font-mono-num text-[#64748b] break-all bg-[#f8fafc] border border-[#e2e6ec] rounded-[5px] px-2.5 py-1.5">
                Reported EXE SHA-256: {BUILD_027_INFO.sha256}
              </div>
              <div className="flex flex-col gap-1">
                {checklist.map((item) => (
                  <label
                    key={item.id}
                    className="flex items-center gap-2 text-[11.5px] py-1 cursor-pointer hover:bg-[#f8fafc] rounded px-1"
                  >
                    <input
                      type="checkbox"
                      checked={item.checked}
                      onChange={() => onToggleChecklist(item.id)}
                      className="nexa-chk"
                    />
                    <span className="text-[11px] text-[#64748b] w-[70px] shrink-0">{item.area}</span>
                    <span className={item.checked ? 'line-through text-[#94a3b8]' : 'text-[#18181b]'}>
                      {item.label}
                    </span>
                  </label>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="image/png,.png"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void inspectFile(f);
          e.target.value = '';
        }}
      />
    </div>
  );
};
