import { motion } from 'framer-motion';
import { Download, Film, FileArchive, HardDrive, Image as ImageIcon, Layers } from 'lucide-react';
import type { PartitionBucket, PartitionKey } from '../types/aether';
import { formatBytes } from '../utils/format';

interface PartitionBarProps {
  partitions: Record<PartitionKey, PartitionBucket>;
  activePartition: PartitionKey;
  onSelectPartition: (key: PartitionKey) => void;
  mode: 'host' | 'receiver';
  canDownload: boolean;
  onDownloadCategory?: (bucket: PartitionBucket) => void;
  onDownloadAll?: () => void;
}

const TAB_ORDER: Array<{ key: PartitionKey; icon: typeof Layers }> = [
  { key: 'all', icon: Layers },
  { key: 'images', icon: ImageIcon },
  { key: 'videos', icon: Film },
  { key: 'large', icon: HardDrive },
  { key: 'other', icon: FileArchive },
];

export function PartitionBar({
  partitions,
  activePartition,
  onSelectPartition,
  mode,
  canDownload,
  onDownloadCategory,
  onDownloadAll,
}: PartitionBarProps) {
  const currentBucket = partitions[activePartition];
  const allBucket = partitions.all;

  return (
    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
      <div className="liquid-glass-subtle no-scrollbar flex snap-x items-center gap-1.5 overflow-x-auto rounded-2xl p-1.5">
        {TAB_ORDER.map(({ key, icon: Icon }) => {
          const bucket = partitions[key];
          const isActive = activePartition === key;

          return (
            <button
              key={key}
              type="button"
              onClick={() => onSelectPartition(key)}
              className={`relative flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium transition-colors ${
                isActive ? 'text-[#F8FAFC]' : 'text-[#94A3B8] hover:text-slate-200'
              }`}
            >
              {isActive && (
                <motion.span
                  layoutId="partition-active-pill"
                  transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                  className="absolute inset-0 rounded-xl border border-slate-300/35 bg-white/[0.09] shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]"
                />
              )}
              <Icon className="relative z-10 h-3.5 w-3.5" />
              <span className="relative z-10">{bucket.label}</span>
              <span className="relative z-10 rounded-md bg-black/35 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                {bucket.count} • {formatBytes(bucket.totalBytes)}
              </span>
            </button>
          );
        })}
      </div>

      {mode === 'receiver' && allBucket.count > 0 && (
        <div className="flex flex-wrap items-center gap-2">
          {activePartition !== 'all' && currentBucket.count > 0 && onDownloadCategory && (
            <button
              type="button"
              disabled={!canDownload}
              onClick={() => onDownloadCategory(currentBucket)}
              className="liquid-glass liquid-glass-hover inline-flex items-center gap-2 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-100 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download {currentBucket.label}</span>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                ({currentBucket.count})
              </span>
            </button>
          )}

          {onDownloadAll && (
            <button
              type="button"
              disabled={!canDownload}
              onClick={onDownloadAll}
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200/35 bg-white/[0.12] px-4 py-2 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.22)] transition-all hover:border-slate-200/55 hover:bg-white/[0.18] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Download className="h-3.5 w-3.5" />
              <span>
                {activePartition === 'all' ? 'Download All' : `Download All (${allBucket.count})`}
              </span>
            </button>
          )}
        </div>
      )}
    </div>
  );
}
