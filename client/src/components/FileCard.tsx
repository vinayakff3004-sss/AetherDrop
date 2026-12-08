import { motion } from 'framer-motion';
import {
  CheckCircle2,
  Download,
  File as FileIcon,
  FileArchive,
  FileText,
  Film,
  Image as ImageIcon,
  Music,
  Trash2,
  X,
} from 'lucide-react';
import type { SharedFileMetadata, TransferProgress } from '../types/aether';
import { formatBytes, formatDuration, formatEta, formatSpeed } from '../utils/format';

interface FileCardProps {
  file: SharedFileMetadata;
  mode: 'host' | 'receiver';
  canDownload?: boolean;
  transfer?: TransferProgress;
  onDownload?: (file: SharedFileMetadata) => void;
  onCancelTransfer?: (transferId: string) => void;
  onRemove?: (fileId: string) => void;
}

function getFileIcon(file: SharedFileMetadata) {
  if (file.category === 'images') return ImageIcon;
  if (file.category === 'videos') return Film;
  if (file.mimeType.startsWith('audio/')) return Music;
  if (['zip', 'rar', '7z', 'tar', 'gz'].includes(file.extension)) return FileArchive;
  if (['pdf', 'doc', 'docx', 'txt', 'md'].includes(file.extension)) return FileText;
  return FileIcon;
}

export function FileCard({
  file,
  mode,
  canDownload = true,
  transfer,
  onDownload,
  onCancelTransfer,
  onRemove,
}: FileCardProps) {
  const Icon = getFileIcon(file);
  const extUpper = file.extension.toUpperCase();
  const isTransferring = transfer?.status === 'transferring' || transfer?.status === 'connecting';
  const isQueued = transfer?.status === 'queued';
  const isCompleted = transfer?.status === 'completed';

  const resolutionLabel =
    file.videoWidth && file.videoHeight ? `${file.videoWidth}×${file.videoHeight}` : null;
  const durationLabel = formatDuration(file.videoDurationSec);

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.98 }}
      transition={{ duration: 0.18 }}
      className="liquid-glass liquid-glass-hover group flex flex-col justify-between gap-3 rounded-2xl p-4"
    >
      <div className="flex items-start gap-3.5">
        {/* Thumbnail / Icon preview */}
        <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-slate-400/20 bg-white/[0.05]">
          {file.thumbnailUrl ? (
            <img
              src={file.thumbnailUrl}
              alt={file.name}
              className="h-full w-full object-cover"
              loading="lazy"
            />
          ) : (
            <Icon className="h-5 w-5 text-slate-300" />
          )}
        </div>

        {/* Name & metadata */}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-[#F8FAFC]" title={file.name}>
            {file.name}
          </p>

          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            {file.isLarge ? (
              <span className="rounded-md border border-slate-300/35 bg-white/[0.1] px-2 py-0.5 font-mono text-[11px] font-medium text-slate-100">
                {extUpper} • {formatBytes(file.size)}
              </span>
            ) : (
              <>
                <span className="rounded-md border border-slate-400/20 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                  {extUpper}
                </span>
                <span className="font-mono text-xs text-[#94A3B8]">{formatBytes(file.size)}</span>
              </>
            )}

            {(resolutionLabel || durationLabel) && (
              <span className="rounded-md border border-slate-400/20 bg-white/[0.04] px-1.5 py-0.5 font-mono text-[11px] text-[#94A3B8]">
                {[resolutionLabel, durationLabel].filter(Boolean).join(' • ')}
              </span>
            )}
          </div>
        </div>

        {/* Action button */}
        <div className="shrink-0">
          {mode === 'host' && onRemove && (
            <button
              type="button"
              onClick={() => onRemove(file.id)}
              title="Remove file from room"
              className="rounded-xl border border-transparent p-2 text-slate-400 transition-colors hover:border-slate-400/25 hover:bg-white/[0.06] hover:text-rose-300"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}

          {mode === 'receiver' && (
            <>
              {(isTransferring || isQueued) && onCancelTransfer && transfer ? (
                <button
                  type="button"
                  onClick={() => onCancelTransfer(transfer.transferId)}
                  title="Cancel transfer"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-400/25 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-rose-400/40 hover:text-rose-300"
                >
                  <X className="h-3.5 w-3.5" />
                  <span>{isQueued ? 'Queued' : 'Cancel'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  disabled={!canDownload}
                  onClick={() => onDownload?.(file)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                    isCompleted
                      ? 'border-emerald-400/35 bg-emerald-400/10 text-emerald-200 hover:bg-emerald-400/15'
                      : 'border-slate-300/25 bg-white/[0.08] text-slate-100 hover:border-slate-200/45 hover:bg-white/[0.14]'
                  }`}
                >
                  {isCompleted ? (
                    <>
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      <span>Saved</span>
                    </>
                  ) : (
                    <>
                      <Download className="h-3.5 w-3.5" />
                      <span>Download</span>
                    </>
                  )}
                </button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Transfer Progress Telemetry inside card */}
      {transfer && transfer.status !== 'idle' && (
        <div className="border-t border-slate-400/15 pt-2.5">
          <div className="mb-1.5 flex items-center justify-between font-mono text-[11px]">
            <span className="text-slate-300">
              {transfer.status === 'completed'
                ? 'Transfer complete'
                : transfer.status === 'cancelled'
                  ? 'Cancelled'
                  : transfer.status === 'error'
                    ? transfer.errorMessage || 'Error'
                    : transfer.status === 'queued'
                      ? 'Waiting in queue...'
                      : `${formatBytes(transfer.bytesTransferred)} / ${formatBytes(transfer.totalBytes)}`}
            </span>

            <span className="text-[#94A3B8]">
              {isTransferring
                ? `${formatSpeed(transfer.speedBytesPerSec)} • ETA ${formatEta(transfer.etaSeconds)} • ${transfer.percentage.toFixed(1)}%`
                : `${transfer.percentage.toFixed(0)}%`}
            </span>
          </div>

          <div className="relative h-1.5 w-full overflow-hidden rounded-full bg-white/[0.07]">
            <div
              className={`relative h-full rounded-full transition-[width] duration-150 ${
                transfer.status === 'error'
                  ? 'bg-rose-400/80'
                  : transfer.status === 'completed'
                    ? 'bg-emerald-400/85'
                    : 'metallic-progress-fill metallic-shimmer'
              }`}
              style={{ width: `${Math.min(100, Math.max(0, transfer.percentage))}%` }}
            />
          </div>
        </div>
      )}
    </motion.div>
  );
}
