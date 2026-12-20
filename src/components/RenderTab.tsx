import React from 'react';
import { ArrowDown, ArrowUp, Download, Eye, Play, X } from 'lucide-react';
import type { QueueItem, RenderProfile } from '../types/nexa';
import { computeOverallProgress, computeQueueSummary } from '../utils/nexaMath';

interface RenderTabProps {
  profiles: Record<string, RenderProfile>;
  queue: QueueItem[];
  renderJob: { ids: number[]; idx: number; paused: boolean } | null;
  onChangeQueueProfile: (id: number, profileName: string) => void;
  onAddCurrentView: () => void;
  onToggleSelect: (id: number) => void;
  onToggleSelectAll: () => void;
  onMove: (fromIndex: number, toIndex: number) => void;
  onRemove: (id: number) => void;
  onStartJob: (ids: number[]) => void;
  onPauseResume: () => void;
  onStopJob: () => void;
  onPreviewItem: (item: QueueItem) => void;
  onExportCompleted: () => void;
}

export const RenderTab: React.FC<RenderTabProps> = ({
  profiles,
  queue,
  renderJob,
  onChangeQueueProfile,
  onAddCurrentView,
  onToggleSelect,
  onToggleSelectAll,
  onMove,
  onRemove,
  onStartJob,
  onPauseResume,
  onStopJob,
  onPreviewItem,
  onExportCompleted,
}) => {
  const profileNames = Object.keys(profiles);
  const fallbackProfile = Object.values(profiles)[0];
  const summary = computeQueueSummary(queue);
  const busy = Boolean(renderJob);
  const allSelected = queue.length > 0 && summary.selected === queue.length;
  const overallPct = renderJob ? computeOverallProgress(queue, renderJob.ids, renderJob.idx) : 0;

  const canBatch = queue.some((q) => q.status === 'Queued' || q.status === 'Failed');
  const canExport = queue.some((q) => q.status === 'Done' && q.renderedUrl);

  return (
    <div className="flex flex-col gap-3">
      {/* Full-Width Render Queue Card — per-scene profile dropdown synced with Profil tab */}
      <div className="bg-white border border-[#e2e6ec] rounded-[8px] overflow-hidden">
        <div className="px-3.5 py-2.5 border-b border-[#e2e6ec] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[13px] font-bold text-[#18181b]">Render Queue</span>
            <span className="text-[11px] text-[#64748b] font-mono-num">
              {summary.total} scenes · {summary.done} done · {summary.queued} queued · {summary.failed} failed
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            {canExport && (
              <button
                type="button"
                onClick={onExportCompleted}
                className="h-[26px] px-2.5 rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-3 h-3" />
                Export PNGs
              </button>
            )}
            <button
              type="button"
              onClick={onAddCurrentView}
              className="h-[26px] px-2.5 rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#18181b] text-[11px] font-semibold cursor-pointer whitespace-nowrap"
            >
              + Add Current View
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12px]">
            <thead>
              <tr className="bg-[#f8fafc] border-b border-[#e2e6ec] text-[#64748b] text-[11px] font-semibold">
                <th className="w-9 py-2 px-2 text-center">
                  <input
                    type="checkbox"
                    aria-label="Select all scenes"
                    checked={allSelected}
                    onChange={onToggleSelectAll}
                    className="nexa-chk"
                  />
                </th>
                <th className="py-2 px-3 text-left">Scene</th>
                <th className="py-2 px-2 text-left w-[158px]">Profile</th>
                <th className="py-2 px-3 text-left w-[125px]">Status</th>
                <th className="py-2 px-3 text-right w-[205px]">Actions</th>
              </tr>
            </thead>
            <tbody>
              {queue.length > 0 ? (
                queue.map((item, i) => {
                  const rowProf = profiles[item.profileName] || fallbackProfile;
                  const rowProfName = profiles[item.profileName] ? item.profileName : profileNames[0];
                  return (
                  <tr
                    key={item.id}
                    className={`border-b last:border-b-0 border-[#eef2f6] transition-colors ${
                      item.selected ? 'bg-[#fff3ea]' : 'hover:bg-[#f8fafc]'
                    }`}
                  >
                    <td className="py-2.5 px-2 text-center align-middle">
                      <input
                        type="checkbox"
                        aria-label={`Select ${item.name}`}
                        checked={item.selected}
                        onChange={() => onToggleSelect(item.id)}
                        className="nexa-chk"
                      />
                    </td>
                    <td className="py-2 px-3 align-middle">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => onPreviewItem(item)}
                          title={`Preview ${item.name}`}
                          className="w-[62px] h-[36px] rounded-[4px] border border-[#cbd2dc] bg-[#161b22] overflow-hidden shrink-0 cursor-pointer flex items-center justify-center group"
                        >
                          {item.renderedUrl || item.thumbnailUrl ? (
                            <img
                              src={item.renderedUrl || item.thumbnailUrl}
                              alt={item.name}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <span className="text-[9px] text-[#94a3b8] group-hover:text-white">Preview</span>
                          )}
                        </button>
                        <div className="min-w-0">
                          <div className="font-semibold text-[#18181b] truncate">{item.name}</div>
                          <div className="text-[10.5px] text-[#64748b] truncate font-mono-num">
                            {rowProf.finalW}×{rowProf.finalH} · {rowProf.fileFormat.toUpperCase()}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td className="py-2 px-2 align-middle">
                      <select
                        aria-label={`Profile for ${item.name}`}
                        value={rowProfName}
                        disabled={busy}
                        onChange={(e) => onChangeQueueProfile(item.id, e.target.value)}
                        className="w-full h-[27px] px-1.5 rounded-[5px] border border-[#cbd2dc] bg-white text-[11.5px] font-medium text-[#18181b] outline-none focus:border-[#ec6a18] disabled:opacity-55"
                      >
                        {profileNames.map((name) => (
                          <option key={name} value={name}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="py-2.5 px-3 align-middle">
                      {item.status === 'Done' && (
                        <span className="text-[11.5px] font-semibold text-[#15803d]">Done</span>
                      )}
                      {item.status === 'Queued' && (
                        <span className="text-[11.5px] font-medium text-[#1d4ed8]">Queued</span>
                      )}
                      {item.status === 'Failed' && (
                        <span className="text-[11.5px] font-semibold text-[#b91c1c]" title={item.errorMessage}>
                          Failed
                        </span>
                      )}
                      {item.status === 'Paused' && (
                        <span className="text-[11.5px] font-semibold text-[#b45309] font-mono-num">
                          Paused ({item.progress}%)
                        </span>
                      )}
                      {item.status === 'Rendering' && (
                        <div className="flex items-center gap-2 min-w-[130px]">
                          <div className="flex-1 h-[5px] rounded-full bg-[#f3e0d3] overflow-hidden">
                            <div
                              className="h-full bg-[#ec6a18] transition-[width] duration-150"
                              style={{ width: `${item.progress}%` }}
                            />
                          </div>
                          <span className="font-mono-num text-[11px] font-semibold text-[#d45c10] w-8 text-right">
                            {item.progress}%
                          </span>
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 px-3 align-middle text-right">
                      <div className="inline-flex items-center justify-end gap-1">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onStartJob([item.id])}
                          className="h-[25px] px-2 rounded-[5px] border border-[#f7c7a5] bg-white hover:bg-[#fff3ea] text-[#d45c10] disabled:opacity-45 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
                        >
                          <Play className="w-2.5 h-2.5 fill-current" />
                          {item.status === 'Failed' ? 'Retry' : 'Render'}
                        </button>
                        {(item.renderedUrl || item.thumbnailUrl) && (
                          <button
                            type="button"
                            onClick={() => onPreviewItem(item)}
                            title={`Inspect ${item.name}`}
                            aria-label={`Inspect ${item.name}`}
                            className="h-[25px] w-[25px] rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[#526273] inline-flex items-center justify-center cursor-pointer"
                          >
                            <Eye className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={i === 0 || busy}
                          onClick={() => onMove(i, i - 1)}
                          title="Move up"
                          aria-label={`Move ${item.name} up`}
                          className="h-[25px] w-[25px] rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] disabled:opacity-40 inline-flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUp className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={i === queue.length - 1 || busy}
                          onClick={() => onMove(i, i + 1)}
                          title="Move down"
                          aria-label={`Move ${item.name} down`}
                          className="h-[25px] w-[25px] rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] disabled:opacity-40 inline-flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDown className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onRemove(item.id)}
                          title={`Remove ${item.name}`}
                          aria-label={`Remove ${item.name}`}
                          className="h-[25px] w-[25px] rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#fee2e2] hover:border-[#fca5a5] hover:text-[#b91c1c] disabled:opacity-40 inline-flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              ) : (
                <tr>
                  <td colSpan={5} className="text-center py-8 text-[#64748b]">
                    Render queue is empty. Click <strong className="text-[#18181b]">+ Add Current View</strong> to capture
                    the active Preview angle.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        {/* Bottom Action Bar INSIDE the Render Queue Card */}
        <div className="px-3.5 py-2.5 border-t border-[#e2e6ec] bg-[#fafbfc] flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[200px]">
            <span className="text-[12px] text-[#64748b] font-medium">
              {summary.selected > 0 ? `${summary.selected} selected` : 'No selection'}
            </span>
            <button
              type="button"
              onClick={onToggleSelectAll}
              className="text-[11.5px] font-semibold text-[#ec6a18] hover:underline cursor-pointer"
            >
              {allSelected ? 'Clear Selection' : 'Select All'}
            </button>

            {renderJob && (
              <div className="flex items-center gap-2 flex-1 min-w-[210px]">
                <div className="flex-1 max-w-[160px] h-[6px] rounded-full bg-[#e2e6ec] overflow-hidden">
                  <div
                    className="h-full bg-[#ec6a18] transition-[width] duration-150"
                    style={{ width: `${overallPct}%` }}
                  />
                </div>
                <span className="font-mono-num text-[11px] font-semibold text-[#18181b]">
                  {renderJob.paused ? 'Paused' : 'Rendering'} {renderJob.idx + 1}/{renderJob.ids.length} ({overallPct}%)
                </span>
                <button
                  type="button"
                  onClick={onPauseResume}
                  className="h-[25px] px-2 rounded-[5px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] text-[11px] font-medium cursor-pointer"
                >
                  {renderJob.paused ? 'Resume' : 'Pause'}
                </button>
                <button
                  type="button"
                  onClick={onStopJob}
                  className="h-[25px] px-2 rounded-[5px] border border-[#fca5a5] bg-white hover:bg-[#fee2e2] text-[#b91c1c] text-[11px] font-medium cursor-pointer"
                >
                  Stop
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={summary.selected === 0 || busy}
              onClick={() => onStartJob(queue.filter((q) => q.selected).map((q) => q.id))}
              className="h-[30px] px-3 rounded-[6px] border border-[#cbd2dc] bg-white hover:bg-[#f1f5f9] disabled:opacity-45 disabled:cursor-not-allowed text-[#18181b] text-[12px] font-medium cursor-pointer whitespace-nowrap"
            >
              Render Selected ({summary.selected})
            </button>
            <button
              type="button"
              disabled={busy || !canBatch}
              onClick={() =>
                onStartJob(queue.filter((q) => q.status === 'Queued' || q.status === 'Failed').map((q) => q.id))
              }
              className="h-[30px] px-3.5 rounded-[6px] border border-[#ec6a18] bg-[#ec6a18] hover:bg-[#d45c10] disabled:opacity-45 disabled:cursor-not-allowed text-white text-[12px] font-semibold cursor-pointer whitespace-nowrap"
            >
              Render Batch
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
