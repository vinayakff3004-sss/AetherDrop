import { Activity, HardDrive, ShieldCheck } from 'lucide-react';
import type { TransferProgress } from '../types/aether';
import { formatBytes, formatEta, formatSpeed } from '../utils/format';

interface TransferHudProps {
  transfers: TransferProgress[];
  totalSpeedBytesPerSec: number;
  isWakeLocked: boolean;
}

export function TransferHud({
  transfers,
  totalSpeedBytesPerSec,
  isWakeLocked,
}: TransferHudProps) {
  if (transfers.length === 0) return null;

  const active = transfers.filter(
    (t) => t.status === 'transferring' || t.status === 'connecting' || t.status === 'queued'
  );
  const completedCount = transfers.filter((t) => t.status === 'completed').length;

  const totalBytes = transfers.reduce((acc, t) => acc + t.totalBytes, 0);
  const transferredBytes = transfers.reduce((acc, t) => acc + t.bytesTransferred, 0);
  const overallPercent = totalBytes > 0 ? Math.min(100, (transferredBytes / totalBytes) * 100) : 0;

  const remainingBytes = Math.max(0, totalBytes - transferredBytes);
  const overallEta =
    totalSpeedBytesPerSec > 0 && active.length > 0
      ? remainingBytes / totalSpeedBytesPerSec
      : null;

  const latestWriterMode = transfers.find((t) => t.writerMode)?.writerMode;
  const writerBadge =
    latestWriterMode === 'fs-access'
      ? 'Disk-Direct Stream'
      : latestWriterMode === 'service-worker'
        ? 'SW Stream'
        : latestWriterMode === 'blob-fallback'
          ? 'RAM Fallback'
          : null;

  return (
    <div className="liquid-glass rounded-2xl p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-slate-400/25 bg-white/[0.06]">
            <Activity className="h-4 w-4 text-slate-200" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h3 className="text-sm font-semibold text-[#F8FAFC]">
                {active.length > 0
                  ? `Streaming ${active.length} active ${active.length === 1 ? 'transfer' : 'transfers'}`
                  : `Completed ${completedCount} of ${transfers.length} transfers`}
              </h3>
              {writerBadge && (
                <span className="inline-flex items-center gap-1 rounded-md border border-slate-400/20 bg-white/[0.05] px-2 py-0.5 font-mono text-[10px] text-slate-300">
                  <HardDrive className="h-3 w-3" />
                  {writerBadge}
                </span>
              )}
              {isWakeLocked && (
                <span className="inline-flex items-center gap-1 rounded-md border border-emerald-400/25 bg-emerald-400/10 px-2 py-0.5 font-mono text-[10px] text-emerald-200">
                  <ShieldCheck className="h-3 w-3" />
                  Wake Lock
                </span>
              )}
            </div>
            <p className="mt-0.5 font-mono text-xs text-[#94A3B8]">
              {formatBytes(transferredBytes)} / {formatBytes(totalBytes)} ({overallPercent.toFixed(1)}%)
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4 font-mono text-xs">
          <div className="rounded-xl border border-slate-400/20 bg-white/[0.04] px-3 py-1.5">
            <span className="text-[#94A3B8]">Speed </span>
            <span className="font-semibold text-slate-100">{formatSpeed(totalSpeedBytesPerSec)}</span>
          </div>
          <div className="rounded-xl border border-slate-400/20 bg-white/[0.04] px-3 py-1.5">
            <span className="text-[#94A3B8]">ETA </span>
            <span className="font-semibold text-slate-100">{formatEta(overallEta)}</span>
          </div>
        </div>
      </div>

      <div className="relative mt-3.5 h-2 w-full overflow-hidden rounded-full bg-white/[0.07]">
        <div
          className={`relative h-full rounded-full transition-[width] duration-200 ${
            active.length > 0 ? 'metallic-progress-fill metallic-shimmer' : 'bg-emerald-400/85'
          }`}
          style={{ width: `${overallPercent}%` }}
        />
      </div>
    </div>
  );
}
