import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  Check,
  Copy,
  FolderPlus,
  ImagePlus,
  MessageCircle,
  Plus,
  Power,
  QrCode,
  Share2,
  Upload,
  Users,
} from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import type { HostFileEntry, PartitionKey, TransferProgress } from '../types/aether';
import { MAX_TRANSFER_BYTES, formatBytes, formatSpeed } from '../utils/format';
import { partitionFiles } from '../utils/partitionFiles';
import { FileCard } from './FileCard';
import { PartitionBar } from './PartitionBar';
import { TransferHud } from './TransferHud';

interface HostRoomViewProps {
  roomCode: string;
  peerCount: number;
  hostFiles: HostFileEntry[];
  transfers: TransferProgress[];
  totalActiveSpeedBytesPerSec: number;
  isWakeLocked: boolean;
  onAddFiles: (files: FileList | File[]) => void;
  onRemoveFile: (fileId: string) => void;
  onCloseServer: () => void;
}

export function HostRoomView({
  roomCode,
  peerCount,
  hostFiles,
  transfers,
  totalActiveSpeedBytesPerSec,
  isWakeLocked,
  onAddFiles,
  onRemoveFile,
  onCloseServer,
}: HostRoomViewProps) {
  const [activePartition, setActivePartition] = useState<PartitionKey>('all');
  const [isDragging, setIsDragging] = useState(false);
  const [copiedType, setCopiedType] = useState<'code' | 'link' | null>(null);
  const [showQr, setShowQr] = useState(true);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaInputRef = useRef<HTMLInputElement | null>(null);
  const shareSectionRef = useRef<HTMLDivElement | null>(null);
  const [lanOrigin, setLanOrigin] = useState<string>('');

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const isLocalHost =
      window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1';
    if (!isLocalHost) return;

    fetch('/api/server-info')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { lanOrigin?: string | null } | null) => {
        if (data?.lanOrigin) {
          setLanOrigin(data.lanOrigin);
        }
      })
      .catch(() => {});
  }, []);

  const shareUrl = useMemo(() => {
    const origin =
      lanOrigin || (typeof window !== 'undefined' ? window.location.origin : '');
    return `${origin}/room/${roomCode}`;
  }, [lanOrigin, roomCode]);

  const fileMetadataList = useMemo(() => hostFiles.map((item) => item.meta), [hostFiles]);
  const partitions = useMemo(() => partitionFiles(fileMetadataList), [fileMetadataList]);
  const visibleFiles = partitions[activePartition].files;

  const totalSessionBytes = partitions.all.totalBytes;
  const capacityPct = Math.min(100, (totalSessionBytes / MAX_TRANSFER_BYTES) * 100);

  const transferByFileId = useMemo(() => {
    const map = new Map<string, TransferProgress>();
    for (const t of transfers) {
      const existing = map.get(t.fileId);
      if (!existing || t.updatedAt >= existing.updatedAt) {
        map.set(t.fileId, t);
      }
    }
    return map;
  }, [transfers]);

  const copyText = async (text: string, type: 'code' | 'link') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      window.setTimeout(() => setCopiedType(null), 1800);
    } catch {
      // ignore clipboard restrictions
    }
  };

  const handleNativeShare = async () => {
    const shareText = `Join my AetherDrop P2P room (${roomCode}) to download files directly: ${shareUrl}`;
    if (typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `AetherDrop Room ${roomCode}`,
          text: `Join my AetherDrop room ${roomCode}`,
          url: shareUrl,
        });
        return;
      } catch {
        // user dismissed or unsupported; fall through to WhatsApp link
      }
    }
    window.open(
      `https://wa.me/?text=${encodeURIComponent(shareText)}`,
      '_blank',
      'noopener,noreferrer'
    );
  };

  const handleWhatsAppShare = () => {
    const text = `Join my AetherDrop P2P room (${roomCode}) to download files directly: ${shareUrl}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-3.5 pt-6 pb-28 sm:gap-6 sm:px-6 sm:pt-8 sm:pb-20"
    >
      {/* Room Header & Share Controls */}
      <div ref={shareSectionRef} className="liquid-glass rounded-3xl p-4 sm:p-7">
        <div className="flex flex-col justify-between gap-5 lg:flex-row lg:items-center lg:gap-6">
          <div className="min-w-0 flex-1 space-y-4">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="rounded-full border border-emerald-400/30 bg-emerald-400/10 px-3 py-1 font-mono text-xs font-medium text-emerald-200">
                HOSTING LIVE
              </span>
              <div className="inline-flex items-center gap-1.5 rounded-full border border-slate-400/20 bg-white/[0.04] px-3 py-1 text-xs text-slate-200">
                <Users className="h-3.5 w-3.5 text-slate-400" />
                <span className="font-mono">{peerCount}</span>
                <span className="text-[#94A3B8]">
                  {peerCount === 1 ? 'peer connected' : 'peers connected'}
                </span>
              </div>
              {totalActiveSpeedBytesPerSec > 0 && (
                <div className="rounded-full border border-slate-300/25 bg-white/[0.06] px-3 py-1 font-mono text-xs text-slate-100">
                  ↑ {formatSpeed(totalActiveSpeedBytesPerSec)}
                </div>
              )}
            </div>

            <div>
              <p className="text-xs uppercase tracking-widest text-[#94A3B8]">Room Code</p>
              <div className="mt-1 flex flex-wrap items-center gap-2.5 sm:gap-3">
                <span className="font-mono text-2xl font-semibold tracking-wider text-white sm:text-4xl">
                  {roomCode}
                </span>
                <button
                  type="button"
                  onClick={() => void copyText(roomCode, 'code')}
                  className="liquid-glass-subtle inline-flex min-h-[38px] items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300/40 hover:text-white"
                >
                  {copiedType === 'code' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Code</span>
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Shareable URL & Actions */}
            <div className="flex flex-col gap-2.5">
              <div className="flex min-w-0 items-center gap-2 rounded-xl border border-slate-400/20 bg-black/35 px-3.5 py-2.5">
                <span className="truncate font-mono text-xs text-slate-300">{shareUrl}</span>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-center">
                <button
                  type="button"
                  onClick={() => void copyText(shareUrl, 'link')}
                  className="inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-slate-300/30 bg-white/[0.1] px-3.5 py-2 text-xs font-semibold text-white transition-all hover:border-slate-200/50 hover:bg-white/[0.16]"
                >
                  {copiedType === 'link' ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-400" />
                      <span>Link Copied</span>
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      <span>Copy Link</span>
                    </>
                  )}
                </button>

                <button
                  type="button"
                  onClick={() => void handleNativeShare()}
                  className="liquid-glass-subtle inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300/40 hover:text-white"
                >
                  <Share2 className="h-3.5 w-3.5" />
                  <span>Share</span>
                </button>

                <button
                  type="button"
                  onClick={handleWhatsAppShare}
                  className="liquid-glass-subtle inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300/40 hover:text-white"
                >
                  <MessageCircle className="h-3.5 w-3.5 text-emerald-400" />
                  <span>WhatsApp</span>
                </button>

                <button
                  type="button"
                  onClick={() => setShowQr((prev) => !prev)}
                  className="liquid-glass-subtle inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300/40 hover:text-white"
                >
                  <QrCode className="h-3.5 w-3.5" />
                  <span>{showQr ? 'Hide QR' : 'Show QR'}</span>
                </button>

                <button
                  type="button"
                  onClick={onCloseServer}
                  className="col-span-2 inline-flex min-h-[42px] items-center justify-center gap-1.5 rounded-xl border border-rose-400/30 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-200 transition-colors hover:border-rose-400/55 hover:bg-rose-500/20 sm:col-span-1"
                >
                  <Power className="h-3.5 w-3.5" />
                  <span>Close Server</span>
                </button>
              </div>
            </div>
          </div>

          {/* QR Code Panel */}
          {showQr && (
            <div className="liquid-glass-subtle flex shrink-0 flex-col items-center gap-2 self-center rounded-2xl p-4">
              <div className="rounded-xl bg-white p-2.5">
                <QRCodeSVG value={shareUrl} size={124} level="M" bgColor="#FFFFFF" fgColor="#050507" />
              </div>
              <span className="font-mono text-[11px] text-[#94A3B8]">
                Scan on mobile or laptop
              </span>
            </div>
          )}
        </div>

        {/* 10 GB Room Capacity Bar */}
        <div className="mt-5 border-t border-slate-400/15 pt-4">
          <div className="mb-1.5 flex items-center justify-between font-mono text-xs">
            <span className="text-[#94A3B8]">Session Capacity</span>
            <span className="text-slate-200">
              {formatBytes(totalSessionBytes)} / 10.00 GB ({capacityPct.toFixed(1)}%)
            </span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.06]">
            <div
              className="metallic-progress-fill h-full rounded-full transition-[width] duration-200"
              style={{ width: `${capacityPct}%` }}
            />
          </div>
        </div>
      </div>

      {/* Glassmorphic Drag & Drop / Mobile File & Gallery Picker */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setIsDragging(true);
        }}
        onDragLeave={() => setIsDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setIsDragging(false);
          if (e.dataTransfer.files?.length) {
            onAddFiles(e.dataTransfer.files);
          }
        }}
        className={`liquid-glass rounded-3xl border-dashed p-6 text-center transition-all sm:p-9 ${
          isDragging
            ? 'border-slate-200/70 bg-white/[0.08] shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_0_40px_rgba(200,205,215,0.12)]'
            : 'border-slate-400/30 hover:border-slate-300/50'
        }`}
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              onAddFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />
        <input
          ref={mediaInputRef}
          type="file"
          accept="image/*,video/*"
          multiple
          className="hidden"
          onChange={(e) => {
            if (e.target.files?.length) {
              onAddFiles(e.target.files);
              e.target.value = '';
            }
          }}
        />

        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-400/25 bg-white/[0.06]">
          {isDragging ? (
            <FolderPlus className="h-5 w-5 text-white" />
          ) : (
            <Upload className="h-5 w-5 text-slate-200" />
          )}
        </div>

        <h2 className="mt-3.5 text-base font-semibold text-[#F8FAFC]">
          {isDragging ? 'Release to add files to room' : 'Add files from your device'}
        </h2>
        <p className="mt-1.5 text-xs text-[#94A3B8]">
          Drag &amp; drop on PC or tap below on mobile. Up to{' '}
          <span className="font-mono text-slate-200">10 GB</span> per session.
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-2xl border border-slate-200/35 bg-white/[0.12] px-5 py-2.5 text-xs font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:border-slate-200/55 hover:bg-white/[0.18]"
          >
            <Plus className="h-4 w-4" />
            <span>Browse Files</span>
          </button>

          <button
            type="button"
            onClick={() => mediaInputRef.current?.click()}
            className="liquid-glass-subtle inline-flex min-h-[44px] items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-medium text-slate-100 transition-colors hover:border-slate-300/45 hover:bg-white/[0.08]"
          >
            <ImagePlus className="h-4 w-4" />
            <span>Photos &amp; Videos</span>
          </button>
        </div>
      </div>

      {/* Live Transfer Telemetry HUD */}
      <TransferHud
        transfers={transfers}
        totalSpeedBytesPerSec={totalActiveSpeedBytesPerSec}
        isWakeLocked={isWakeLocked}
      />

      {/* Partition Tabs & File Grid */}
      {hostFiles.length > 0 && (
        <div className="space-y-4">
          <PartitionBar
            partitions={partitions}
            activePartition={activePartition}
            onSelectPartition={setActivePartition}
            mode="host"
            canDownload={false}
          />

          {visibleFiles.length === 0 ? (
            <div className="liquid-glass-subtle rounded-2xl p-8 text-center text-sm text-[#94A3B8]">
              No files in the {partitions[activePartition].label} partition yet.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {visibleFiles.map((file) => (
                <FileCard
                  key={file.id}
                  file={file}
                  mode="host"
                  transfer={transferByFileId.get(file.id)}
                  onRemove={onRemoveFile}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mobile Floating Thumb Dock */}
      <div className="pb-safe fixed inset-x-3 bottom-3 z-30 sm:hidden">
        <div className="liquid-glass flex items-center gap-2 rounded-2xl p-2">
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200/35 bg-white/[0.14] px-4 text-xs font-semibold text-white"
          >
            <Plus className="h-4 w-4" />
            <span>Add Files</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowQr(true);
              shareSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className="liquid-glass-subtle flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-3.5 text-xs font-medium text-slate-200"
          >
            <QrCode className="h-4 w-4" />
            <span>QR</span>
          </button>
          <button
            type="button"
            onClick={onCloseServer}
            className="flex min-h-[44px] items-center justify-center rounded-xl border border-rose-400/30 bg-rose-500/15 px-3.5 text-xs font-medium text-rose-200"
            aria-label="Close Server"
          >
            <Power className="h-4 w-4" />
          </button>
        </div>
      </div>
    </motion.section>
  );
}
