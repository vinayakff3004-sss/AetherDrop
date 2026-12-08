import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowLeft, Download, Loader2, LogOut, QrCode, Radio, Server } from 'lucide-react';
import type {
  PartitionBucket,
  PartitionKey,
  PeerConnectionState,
  SharedFileMetadata,
  TransferProgress,
} from '../types/aether';
import { partitionFiles } from '../utils/partitionFiles';
import { FileCard } from './FileCard';
import { PartitionBar } from './PartitionBar';
import { QrScannerModal } from './QrScannerModal';
import { TransferHud } from './TransferHud';

interface JoinRoomViewProps {
  roomCode: string;
  connectionState: PeerConnectionState;
  isBusyJoining: boolean;
  remoteFiles: SharedFileMetadata[];
  transfers: TransferProgress[];
  totalActiveSpeedBytesPerSec: number;
  isWakeLocked: boolean;
  onJoinSubmit: (codeOrUrl: string) => void;
  onBackHome: () => void;
  onLeaveRoom: () => void;
  onDownloadSingle: (file: SharedFileMetadata) => void;
  onDownloadBatch: (files: SharedFileMetadata[], label?: string) => void;
  onCancelTransfer: (transferId: string) => void;
}

export function JoinRoomView({
  roomCode,
  connectionState,
  isBusyJoining,
  remoteFiles,
  transfers,
  totalActiveSpeedBytesPerSec,
  isWakeLocked,
  onJoinSubmit,
  onBackHome,
  onLeaveRoom,
  onDownloadSingle,
  onDownloadBatch,
  onCancelTransfer,
}: JoinRoomViewProps) {
  const [inputCode, setInputCode] = useState(roomCode || '');
  const [activePartition, setActivePartition] = useState<PartitionKey>('all');
  const [scannerOpen, setScannerOpen] = useState(false);

  const partitions = useMemo(() => partitionFiles(remoteFiles), [remoteFiles]);
  const visibleFiles = partitions[activePartition].files;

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

  const inActiveSession =
    Boolean(roomCode) &&
    (connectionState === 'signaling' ||
      connectionState === 'connecting-p2p' ||
      connectionState === 'connected' ||
      connectionState === 'closed' ||
      connectionState === 'error');

  if (!inActiveSession) {
    return (
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28 }}
        className="mx-auto flex w-full max-w-lg flex-col px-4 pt-10 pb-20 sm:px-6 sm:pt-24"
      >
        <button
          type="button"
          onClick={onBackHome}
          className="mb-5 inline-flex min-h-[36px] w-fit items-center gap-2 text-xs font-medium text-[#94A3B8] transition-colors hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to mode selection</span>
        </button>

        <div className="liquid-glass rounded-3xl p-5 sm:p-8">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-400/25 bg-white/[0.06]">
            <Server className="h-5 w-5 text-slate-100" />
          </div>

          <h1 className="mt-5 text-2xl font-semibold tracking-tight text-[#F8FAFC]">
            Join P2P Server
          </h1>
          <p className="mt-1.5 text-sm text-[#94A3B8]">
            Scan the host&apos;s QR code, paste the share URL, or type a Room Code (e.g.{' '}
            <span className="font-mono text-slate-200">AETH-4928</span>).
          </p>

          <form
            className="mt-6 space-y-3.5"
            onSubmit={(e) => {
              e.preventDefault();
              onJoinSubmit(inputCode);
            }}
          >
            <div>
              <label htmlFor="room-code-input" className="sr-only">
                Room Code or URL
              </label>
              <input
                id="room-code-input"
                type="text"
                autoFocus
                value={inputCode}
                onChange={(e) => setInputCode(e.target.value)}
                placeholder="AETH-4928 or https://.../room/AETH-4928"
                className="min-h-[48px] w-full rounded-2xl border border-slate-400/25 bg-black/45 px-4 py-3 font-mono text-sm text-white placeholder:text-slate-500 focus:border-slate-200/55 focus:outline-none"
              />
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <button
                type="submit"
                disabled={isBusyJoining || !inputCode.trim()}
                className="flex min-h-[48px] items-center justify-center gap-2 rounded-2xl border border-slate-200/35 bg-white/[0.12] px-5 py-3 text-sm font-semibold text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.2)] transition-all hover:border-slate-200/55 hover:bg-white/[0.18] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {isBusyJoining ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Connecting...</span>
                  </>
                ) : (
                  <span>Connect</span>
                )}
              </button>

              <button
                type="button"
                onClick={() => setScannerOpen(true)}
                className="liquid-glass-subtle flex min-h-[48px] items-center justify-center gap-2 rounded-2xl px-5 py-3 text-sm font-medium text-slate-100 transition-colors hover:border-slate-300/45 hover:bg-white/[0.08]"
              >
                <QrCode className="h-4 w-4" />
                <span>Scan QR Code</span>
              </button>
            </div>
          </form>
        </div>

        <QrScannerModal
          open={scannerOpen}
          onClose={() => setScannerOpen(false)}
          onDetected={(code) => {
            setScannerOpen(false);
            setInputCode(code);
            onJoinSubmit(code);
          }}
        />
      </motion.section>
    );
  }

  const canDownload = connectionState === 'connected';

  const handleDownloadCategory = (bucket: PartitionBucket) => {
    onDownloadBatch(bucket.files, bucket.label);
  };

  const handleDownloadAll = () => {
    onDownloadBatch(partitions.all.files, 'all files');
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28 }}
      className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-3.5 pt-6 pb-28 sm:gap-6 sm:px-6 sm:pt-8 sm:pb-20"
    >
      {/* Receiver Room Header */}
      <div className="liquid-glass flex flex-col justify-between gap-4 rounded-3xl p-4 sm:flex-row sm:items-center sm:p-6">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`rounded-full border px-3 py-1 font-mono text-xs font-medium ${
                canDownload
                  ? 'border-emerald-400/30 bg-emerald-400/10 text-emerald-200'
                  : connectionState === 'closed' || connectionState === 'error'
                    ? 'border-rose-400/30 bg-rose-400/10 text-rose-200'
                    : 'border-slate-400/25 bg-white/[0.06] text-slate-200'
              }`}
            >
              {canDownload
                ? 'P2P CONNECTED'
                : connectionState === 'closed'
                  ? 'SERVER CLOSED'
                  : connectionState === 'error'
                    ? 'DISCONNECTED'
                    : 'CONNECTING...'}
            </span>
            <span className="font-mono text-lg font-semibold text-white">{roomCode}</span>
          </div>
          <p className="mt-1.5 text-xs text-[#94A3B8]">
            {canDownload
              ? 'Direct WebRTC DataChannel active. Files stream straight to your device storage.'
              : connectionState === 'closed'
                ? 'The host closed this server. Leave room to connect to another code.'
                : 'Establishing direct ICE/DTLS peer connection with host...'}
          </p>
        </div>

        <button
          type="button"
          onClick={onLeaveRoom}
          className="liquid-glass-subtle inline-flex min-h-[40px] w-fit items-center gap-2 rounded-xl px-4 py-2 text-xs font-medium text-slate-200 transition-colors hover:border-slate-300/45 hover:text-white"
        >
          <LogOut className="h-3.5 w-3.5" />
          <span>Leave Room</span>
        </button>
      </div>

      {/* Live Transfer HUD */}
      <TransferHud
        transfers={transfers}
        totalSpeedBytesPerSec={totalActiveSpeedBytesPerSec}
        isWakeLocked={isWakeLocked}
      />

      {/* Partition Tabs & Shared Files */}
      {remoteFiles.length === 0 ? (
        <div className="liquid-glass rounded-3xl p-8 text-center sm:p-10">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl border border-slate-400/20 bg-white/[0.05]">
            <Radio className="h-5 w-5 text-slate-300" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-[#F8FAFC]">
            {canDownload ? 'Waiting for host to add files' : 'Connecting to host...'}
          </h2>
          <p className="mt-1.5 text-xs text-[#94A3B8]">
            {canDownload
              ? 'Files added by the host will appear here automatically organized by type and size.'
              : 'Exchanging WebRTC session description and ICE candidates...'}
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          <PartitionBar
            partitions={partitions}
            activePartition={activePartition}
            onSelectPartition={setActivePartition}
            mode="receiver"
            canDownload={canDownload}
            onDownloadCategory={handleDownloadCategory}
            onDownloadAll={handleDownloadAll}
          />

          {visibleFiles.length === 0 ? (
            <div className="liquid-glass-subtle rounded-2xl p-8 text-center text-sm text-[#94A3B8]">
              No files in the {partitions[activePartition].label} partition.
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 md:grid-cols-2">
              {visibleFiles.map((file) => (
                <FileCard
                  key={file.id}
                  file={file}
                  mode="receiver"
                  canDownload={canDownload}
                  transfer={transferByFileId.get(file.id)}
                  onDownload={onDownloadSingle}
                  onCancelTransfer={onCancelTransfer}
                />
              ))}
            </div>
          )}
        </div>
      )}

      {/* Mobile Floating Thumb Dock */}
      <div className="pb-safe fixed inset-x-3 bottom-3 z-30 sm:hidden">
        <div className="liquid-glass flex items-center gap-2 rounded-2xl p-2">
          {remoteFiles.length > 0 ? (
            <button
              type="button"
              disabled={!canDownload}
              onClick={handleDownloadAll}
              className="flex min-h-[44px] flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200/35 bg-white/[0.14] px-4 text-xs font-semibold text-white disabled:opacity-45"
            >
              <Download className="h-4 w-4" />
              <span>Download All ({partitions.all.count})</span>
            </button>
          ) : (
            <div className="flex flex-1 items-center px-3 text-xs text-[#94A3B8]">
              {canDownload ? 'Connected • Waiting for files' : 'Connecting...'}
            </div>
          )}
          <button
            type="button"
            onClick={onLeaveRoom}
            className="liquid-glass-subtle flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl px-4 text-xs font-medium text-slate-200"
          >
            <LogOut className="h-4 w-4" />
            <span>Leave</span>
          </button>
        </div>
      </div>
    </motion.section>
  );
}
