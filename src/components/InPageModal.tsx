import React, { useEffect, useState } from 'react';
import { X } from 'lucide-react';

export interface ModalConfig {
  title: string;
  message?: string;
  inputLabel?: string;
  inputPlaceholder?: string;
  initialValue?: string;
  okText?: string;
  danger?: boolean;
  onConfirm: (inputValue?: string) => boolean | void;
}

interface InPageModalProps {
  config: ModalConfig | null;
  onClose: () => void;
}

export const InPageModal: React.FC<InPageModalProps> = ({ config, onClose }) => {
  const [val, setVal] = useState('');

  useEffect(() => {
    if (config) setVal(config.initialValue ?? '');
  }, [config]);

  if (!config) return null;

  const submit = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const res = config.onConfirm(config.inputLabel ? val : undefined);
    if (res !== false) onClose();
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={config.title}
      className="fixed inset-0 bg-[#18181b]/45 flex items-center justify-center p-4 z-50"
    >
      <form
        onSubmit={submit}
        className="w-full max-w-[400px] bg-white border border-[#e2e6ec] rounded-[10px] shadow-[0_20px_50px_rgba(0,0,0,0.22)] overflow-hidden"
      >
        <div className="px-3.5 py-2.5 border-b border-[#e2e6ec] flex items-center justify-between font-bold text-[13px] text-[#18181b]">
          <span>{config.title}</span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="h-6 w-6 rounded-[5px] border border-[#cbd2dc] bg-white text-[#64748b] hover:text-[#18181b] hover:bg-[#f1f5f9] inline-flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="p-3.5 flex flex-col gap-2.5 text-[12.5px] text-[#526273]">
          {config.message && <p className="m-0">{config.message}</p>}
          {config.inputLabel && (
            <label className="flex flex-col gap-1.5 text-[12px] font-semibold text-[#18181b]">
              {config.inputLabel}
              <input
                autoFocus
                type="text"
                value={val}
                placeholder={config.inputPlaceholder}
                onChange={(e) => setVal(e.target.value)}
                className="h-[30px] px-2.5 rounded-[6px] border border-[#cbd2dc] bg-white text-[#18181b] font-normal text-[12px] outline-none focus:border-[#ec6a18] focus:ring-2 focus:ring-[#ec6a18]/15"
              />
            </label>
          )}
        </div>

        <div className="px-3.5 py-2.5 border-t border-[#e2e6ec] bg-[#fafbfc] flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="h-[30px] px-3 rounded-[6px] border border-[#cbd2dc] bg-white text-[#18181b] text-[12px] font-medium hover:bg-[#f1f5f9] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            className={`h-[30px] px-3.5 rounded-[6px] text-[12px] font-semibold cursor-pointer ${
              config.danger
                ? 'border border-[#fca5a5] bg-white text-[#b91c1c] hover:bg-[#fee2e2]'
                : 'border border-[#ec6a18] bg-[#ec6a18] text-white hover:bg-[#d45c10]'
            }`}
          >
            {config.okText || 'OK'}
          </button>
        </div>
      </form>
    </div>
  );
};
