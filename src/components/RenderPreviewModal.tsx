import React, { useState } from 'react';
import { Download, X } from 'lucide-react';
import type { RenderResultView } from '../types/nexa';

interface RenderPreviewModalProps {
  result: RenderResultView | null;
  onClose: () => void;
}

export const RenderPreviewModal: React.FC<RenderPreviewModalProps> = ({ result, onClose }) => {
  const [split, setSplit] = useState(52);
  const [compareMode, setCompareMode] = useState(true);
  const [activePass, setActivePass] = useState<string>('RGB');

  if (!result) return null;

  const extraPasses = result.channelUrls
    ? Object.keys(result.channelUrls).filter((k) => result.channelUrls?.[k])
    : [];
  const hasChannels = extraPasses.length > 0;
  const shownPass = activePass === 'RGB' || !result.channelUrls?.[activePass] ? 'RGB' : activePass;
  const shownUrl = shownPass === 'RGB' ? result.finalUrl : result.channelUrls![shownPass];
  const slug = result.title.toLowerCase().replace(/[^a-z0-9]+/g, '-');

  const handleDownloadCurrent = () => {
    const a = document.createElement('a');
    a.href = shownUrl;
    const suffix = shownPass === 'RGB' ? '' : `-${shownPass.toLowerCase().replace(/[^a-z0-9]+/g, '')}`;
    a.download = `nexa-${slug}${suffix}-${result.width}x${result.height}.png`;
    a.click();
  };

  const handleDownloadAll = () => {
    handleDownloadCurrent();
    if (!result.channelUrls) return;
    extraPasses.forEach((name, idx) => {
      if (name === shownPass) return;
      window.setTimeout(() => {
        const a = document.createElement('a');
        a.href = result.channelUrls![name];
        const suffix = name.toLowerCase().replace(/[^a-z0-9]+/g, '');
        a.download = `nexa-${slug}-${suffix}-${result.width}x${result.height}.png`;
        a.click();
      }, (idx + 1) * 160);
    });
    if (shownPass !== 'RGB') {
      window.setTimeout(() => {
        const a = document.createElement('a');
        a.href = result.finalUrl;
        a.download = `nexa-${slug}-${result.width}x${result.height}.png`;
        a.click();
      }, (extraPasses.length + 1) * 160);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Render output ${result.title}`}
      className="fixed inset-0 bg-[#18181b]/70 flex items-center justify-center p-4 z-50"
    >
      <div className="w-full max-w-[920px] bg-white border border-[#cbd2dc] rounded-[10px] shadow-[0_24px_60px_rgba(0,0,0,0.35)] overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-4 py-2.5 border-b border-[#e2e6ec] flex flex-wrap items-center justify-between gap-2.5">
          <div className="min-w-[160px] flex-1">
            <h2 className="text-[13.5px] font-bold text-[#18181b] m-0 truncate">{result.title}</h2>
            <div className="text-[11px] text-[#64748b] font-mono-num">
              {result.profileName} · {result.width}×{result.height} px · {result.format.toUpperCase()} ·{' '}
              {result.samples} spp {result.denoised ? '· OIDN Denoised' : '· Raw'}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            {shownPass === 'RGB' && (
              <label className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[#18181b] cursor-pointer whitespace-nowrap">
                <input
                  type="checkbox"
                  checked={compareMode}
                  onChange={(e) => setCompareMode(e.target.checked)}
                  className="nexa-chk"
                />
                Compare Draft 8 spp
              </label>
            )}
            <button
              type="button"
              onClick={handleDownloadCurrent}
              className="h-[28px] px-3 rounded-[6px] border border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] text-white text-[11.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
            >
              <Download className="w-3.5 h-3.5" />
              {hasChannels ? `Download ${shownPass}` : 'Download PNG'}
            </button>
            {hasChannels && (
              <button
                type="button"
                onClick={handleDownloadAll}
                className="h-[28px] px-2.5 rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[11.5px] font-semibold cursor-pointer whitespace-nowrap"
              >
                Download All ({extraPasses.length + 1})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close render preview"
              className="h-[28px] w-[28px] rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#526273] inline-flex items-center justify-center cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Channel Pass Switcher (shown ONLY when exportChannels is checked) */}
        {hasChannels && (
          <div className="px-4 py-1.5 bg-[#f8fafc] border-b border-[#e2e6ec] flex flex-wrap items-center gap-1.5">
            <span className="text-[10.5px] font-semibold text-[#64748b] mr-1">Channels:</span>
            {['RGB', ...extraPasses].map((pass) => (
              <button
                key={pass}
                type="button"
                onClick={() => setActivePass(pass)}
                className={`h-[24px] px-2.5 rounded-[5px] border text-[11px] font-semibold cursor-pointer transition-colors ${
                  shownPass === pass
                    ? 'bg-[#fff3ea] border-[#ec6a18] text-[#d45c10]'
                    : 'bg-white border-[#cbd2dc] text-[#526273] hover:text-[#18181b]'
                }`}
              >
                {pass === 'RGB' ? 'Final RGB' : pass}
              </button>
            ))}
          </div>
        )}

        {/* Image Stage with Interactive Draft vs Adaptive Denoise Slider */}
        <div className="relative bg-[#161b22] flex items-center justify-center overflow-hidden min-h-[280px] max-h-[64vh] p-3">
          <div className="relative max-w-full max-h-[60vh] rounded-[4px] overflow-hidden select-none">
            <img
              src={shownUrl}
              alt={`${result.title} ${shownPass} render`}
              className="block max-w-full max-h-[60vh] w-auto h-auto"
            />

            {shownPass === 'RGB' && compareMode && (
              <>
                <div
                  className="absolute inset-0 overflow-hidden"
                  style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
                >
                  <img
                    src={result.draftUrl}
                    alt={`${result.title} noisy draft 8 spp`}
                    className="block max-w-full max-h-[60vh] w-full h-full object-cover"
                  />
                </div>
                <div
                  className="absolute top-0 bottom-0 w-[2px] bg-[#ec6a18] pointer-events-none"
                  style={{ left: `${split}%` }}
                />
                <span className="absolute top-2.5 left-2.5 text-[10.5px] font-mono-num font-semibold text-white bg-[#18181b]/80 px-2 py-0.5 rounded-[4px]">
                  Draft · 8 spp (noisy)
                </span>
                <span className="absolute top-2.5 right-2.5 text-[10.5px] font-mono-num font-semibold text-white bg-[#ec6a18]/90 px-2 py-0.5 rounded-[4px]">
                  {result.samples} spp {result.denoised ? '+ OIDN' : ''}
                </span>
              </>
            )}
          </div>
        </div>

        {/* Bottom Scrubber & Channel Info */}
        <div className="px-4 py-2.5 border-t border-[#e2e6ec] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-3">
          <div className="text-[11px] text-[#64748b]">
            {hasChannels ? (
              <span>Channels included: RGB · {extraPasses.join(' · ')}</span>
            ) : (
              <span>Beauty pass only (channels unchecked in profile)</span>
            )}
          </div>

          {shownPass === 'RGB' && compareMode && (
            <div className="flex items-center gap-2.5 min-w-[240px]">
              <span className="text-[11px] text-[#64748b] whitespace-nowrap">Draft</span>
              <input
                type="range"
                aria-label="Compare draft vs denoised render"
                min={5}
                max={95}
                value={split}
                onChange={(e) => setSplit(Number(e.target.value))}
                style={{ '--pct': `${split}%` } as React.CSSProperties}
                className="nexa-slider flex-1"
              />
              <span className="text-[11px] font-semibold text-[#18181b] whitespace-nowrap">Final</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
