import { MonitorSmartphone, Share, Smartphone, X } from 'lucide-react';

interface InstallGuideModalProps {
  open: boolean;
  isIos: boolean;
  onClose: () => void;
}

export function InstallGuideModal({ open, isIos, onClose }: InstallGuideModalProps) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/75 p-4 backdrop-blur-md sm:items-center">
      <div className="liquid-glass w-full max-w-md rounded-3xl p-6">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <MonitorSmartphone className="h-5 w-5 text-slate-100" />
            <h2 className="text-base font-semibold text-[#F8FAFC]">Install AetherDrop App</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
            aria-label="Close install guide"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-2 text-xs leading-relaxed text-[#94A3B8]">
          Run AetherDrop as a standalone app on your desktop or mobile home screen with full-screen UI and quick share integration.
        </p>

        {isIos ? (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-slate-400/20 bg-white/[0.04] p-4 text-xs text-slate-200">
            <p className="font-semibold text-white">On iPhone / iPad (Safari):</p>
            <p className="flex items-center gap-2 text-[#94A3B8]">
              1. Tap the <Share className="inline h-3.5 w-3.5 text-slate-200" /> <strong className="text-slate-200">Share</strong> button in Safari&apos;s bar.
            </p>
            <p className="text-[#94A3B8]">
              2. Scroll down and tap <strong className="text-slate-200">Add to Home Screen</strong>.
            </p>
            <p className="text-[#94A3B8]">
              3. Launch <strong className="text-slate-200">AetherDrop</strong> directly from your Home Screen.
            </p>
          </div>
        ) : (
          <div className="mt-4 space-y-2.5 rounded-2xl border border-slate-400/20 bg-white/[0.04] p-4 text-xs text-slate-200">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Smartphone className="h-4 w-4" />
              <span>Desktop &amp; Android Installation</span>
            </div>
            <p className="text-[#94A3B8]">
              In <strong className="text-slate-200">Chrome</strong> or <strong className="text-slate-200">Edge</strong>, open over <span className="font-mono text-slate-200">https://</span> or <span className="font-mono text-slate-200">localhost</span> and click the <strong className="text-slate-200">Install</strong> icon in the address bar (or browser menu → <strong className="text-slate-200">Install AetherDrop</strong>).
            </p>
          </div>
        )}

        <button
          type="button"
          onClick={onClose}
          className="mt-5 w-full rounded-2xl border border-slate-200/30 bg-white/[0.1] py-3 text-xs font-semibold text-white transition-colors hover:bg-white/[0.16]"
        >
          Got it
        </button>
      </div>
    </div>
  );
}
