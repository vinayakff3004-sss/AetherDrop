import { motion } from 'framer-motion';
import {
  ArrowRight,
  HardDriveDownload,
  Layers,
  Lock,
  MonitorSmartphone,
  Server,
  UploadCloud,
} from 'lucide-react';

interface HomeDashboardProps {
  onCreateServer: () => void;
  onSelectJoin: () => void;
  socketConnected: boolean;
  isInstalled: boolean;
  onInstallApp: () => void;
}

export function HomeDashboard({
  onCreateServer,
  onSelectJoin,
  socketConnected,
  isInstalled,
  onInstallApp,
}: HomeDashboardProps) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="mx-auto flex w-full max-w-5xl flex-col items-center px-4 pt-8 pb-16 sm:px-6 sm:pt-16"
    >
      <div className="mb-4 inline-flex items-center gap-2 rounded-full border border-slate-400/20 bg-white/[0.04] px-3.5 py-1 text-xs font-medium text-slate-300 shadow-[inset_0_1px_0_rgba(255,255,255,0.1)]">
        <span className="h-1.5 w-1.5 rounded-full bg-slate-200" />
        PC &amp; Mobile Cross-Device WebRTC Streaming
      </div>

      <h1 className="max-w-2xl text-center text-3xl font-semibold tracking-tight text-[#F8FAFC] sm:text-5xl sm:leading-[1.12]">
        Transfer up to <span className="font-mono text-slate-200">10 GB</span> without touching the cloud.
      </h1>

      <p className="mt-4 max-w-xl text-center text-sm leading-relaxed text-[#94A3B8] sm:text-base">
        Share files seamlessly between phone and laptop. Spin up an instant encrypted room, scan QR on mobile, and stream directly to disk.
      </p>

      <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-4 sm:mt-10 sm:grid-cols-2 sm:gap-5">
        {/* Create Server Card */}
        <motion.button
          type="button"
          whileHover={{ y: -3 }}
          whileTap={{ scale: 0.99 }}
          onClick={onCreateServer}
          className="liquid-glass liquid-glass-hover group relative flex flex-col items-start justify-between rounded-3xl p-6 text-left sm:p-7"
        >
          <div className="flex w-full items-center justify-between">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-400/25 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
              <UploadCloud className="h-5 w-5 text-slate-100" />
            </div>
            <span className="rounded-full border border-slate-400/20 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-300">
              HOST
            </span>
          </div>

          <div className="mt-6 sm:mt-7">
            <h2 className="text-xl font-semibold text-[#F8FAFC]">Create Server</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
              Pick photos, videos, or archives up to 10 GB on mobile or PC and share via QR or link.
            </p>
          </div>

          <div className="mt-6 flex w-full items-center justify-between border-t border-slate-400/15 pt-4 text-sm font-medium text-slate-200 sm:mt-7">
            <span>{socketConnected ? 'Launch P2P Room' : 'Waiting for signaling...'}</span>
            <ArrowRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-white" />
          </div>
        </motion.button>

        {/* Join Server Card */}
        <motion.button
          type="button"
          whileHover={{ y: -3 }}
          whileTap={{ scale: 0.99 }}
          onClick={onSelectJoin}
          className="liquid-glass liquid-glass-hover group relative flex flex-col items-start justify-between rounded-3xl p-6 text-left sm:p-7"
        >
          <div className="flex w-full items-center justify-between">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-400/25 bg-white/[0.06] shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]">
              <Server className="h-5 w-5 text-slate-100" />
            </div>
            <span className="rounded-full border border-slate-400/20 bg-white/[0.04] px-2.5 py-1 font-mono text-[11px] text-slate-300">
              RECEIVER
            </span>
          </div>

          <div className="mt-6 sm:mt-7">
            <h2 className="text-xl font-semibold text-[#F8FAFC]">Join Server</h2>
            <p className="mt-2 text-sm leading-relaxed text-[#94A3B8]">
              Scan a QR code, paste a link, or enter a room code to stream files directly to your device.
            </p>
          </div>

          <div className="mt-6 flex w-full items-center justify-between border-t border-slate-400/15 pt-4 text-sm font-medium text-slate-200 sm:mt-7">
            <span>Code, Link, or QR Scan</span>
            <ArrowRight className="h-4 w-4 text-slate-400 transition-transform duration-200 group-hover:translate-x-1 group-hover:text-white" />
          </div>
        </motion.button>
      </div>

      {/* App Install Banner when running in browser */}
      {!isInstalled && (
        <button
          type="button"
          onClick={onInstallApp}
          className="liquid-glass-subtle mt-5 flex w-full max-w-3xl items-center justify-between gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:border-slate-300/35 hover:bg-white/[0.06]"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-400/20 bg-white/[0.05]">
              <MonitorSmartphone className="h-4 w-4 text-slate-200" />
            </div>
            <div>
              <p className="text-xs font-semibold text-slate-100">
                Install AetherDrop on PC &amp; Mobile
              </p>
              <p className="text-[11px] text-[#94A3B8]">
                Add to Desktop or Home Screen for standalone app mode &amp; mobile Share menu support
              </p>
            </div>
          </div>
          <span className="shrink-0 rounded-xl border border-slate-300/25 bg-white/[0.08] px-3 py-1.5 text-xs font-medium text-white">
            Install
          </span>
        </button>
      )}

      {/* Architecture Highlights */}
      <div className="mt-8 grid w-full max-w-3xl grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="liquid-glass-subtle flex items-center gap-3 rounded-2xl px-4 py-3">
          <Lock className="h-4 w-4 shrink-0 text-slate-300" />
          <div className="text-xs">
            <p className="font-medium text-slate-200">End-to-End DTLS</p>
            <p className="text-[#94A3B8]">Zero bytes touch our server</p>
          </div>
        </div>
        <div className="liquid-glass-subtle flex items-center gap-3 rounded-2xl px-4 py-3">
          <HardDriveDownload className="h-4 w-4 shrink-0 text-slate-300" />
          <div className="text-xs">
            <p className="font-medium text-slate-200">Disk-Direct Streaming</p>
            <p className="text-[#94A3B8]">64–128 KB chunked flow control</p>
          </div>
        </div>
        <div className="liquid-glass-subtle flex items-center gap-3 rounded-2xl px-4 py-3">
          <Layers className="h-4 w-4 shrink-0 text-slate-300" />
          <div className="text-xs">
            <p className="font-medium text-slate-200">Auto-Partitioning</p>
            <p className="text-[#94A3B8]">Surfaces &gt;500 MB &amp; media</p>
          </div>
        </div>
      </div>
    </motion.section>
  );
}
