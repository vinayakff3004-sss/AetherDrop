import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import type {
  HostFileEntry,
  PeerConnectionState,
  SharedFileMetadata,
  TransferProgress,
  ValidationNotice,
} from '../types/aether';
import {
  type DiskStreamSink,
  type DiskWriterMode,
  createBatchFileSinkFactory,
  prepareDirectoryHandle,
  prepareSingleFileSinkFactory,
  stopServiceWorkerKeepalive,
} from '../utils/diskWriter';
import { extractShareTarget, formatBytes, generateId } from '../utils/format';
import { inspectAndValidateFiles } from '../utils/partitionFiles';
import { useWakeLock } from './useWakeLock';

const DEFAULT_SIGNALING_URL =
  import.meta.env.VITE_SIGNALING_URL ||
  (typeof window !== 'undefined' && window.location.protocol.startsWith('http')
    ? window.location.origin
    : 'http://localhost:45678');

const BUFFER_LOW_THRESHOLD = 1024 * 1024; // 1 MB
const BUFFER_HIGH_WATER_MARK = 4 * 1024 * 1024; // 4 MB

interface HostPeerSession {
  peerId: string;
  pc: RTCPeerConnection;
  controlChannel: RTCDataChannel;
  dataChannel: RTCDataChannel;
  pendingIce: RTCIceCandidateInit[];
  sendQueue: Array<{ transferId: string; fileId: string }>;
  isSending: boolean;
  cancelledTransferIds: Set<string>;
}

interface PendingReceiveItem {
  transferId: string;
  file: SharedFileMetadata;
  mode: DiskWriterMode;
  createSink: () => Promise<DiskStreamSink>;
}

interface ActiveReceiveContext {
  transferId: string;
  file: SharedFileMetadata;
  sink: DiskStreamSink;
  writeChain: Promise<void>;
  bytesReceived: number;
  startedAt: number;
  lastTelemetryAt: number;
  lastTelemetryBytes: number;
  smoothedSpeed: number;
  aborted: boolean;
}

type ControlMessage =
  | { type: 'manifest'; files: SharedFileMetadata[] }
  | { type: 'request-file'; transferId: string; fileId: string }
  | { type: 'cancel-transfer'; transferId: string }
  | { type: 'file-error'; transferId: string; message: string };

type DataControlFrame =
  | { type: 'file-start'; transferId: string; fileId: string; name: string; size: number; mimeType: string }
  | { type: 'file-end'; transferId: string; fileId: string; totalBytes: number }
  | { type: 'file-error'; transferId: string; message: string };

function buildClientIceServers(serverIce?: RTCIceServer[]): RTCIceServer[] {
  const base: RTCIceServer[] =
    serverIce && serverIce.length > 0
      ? [...serverIce]
      : [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun1.l.google.com:19302' }];

  const clientTurn = import.meta.env.VITE_TURN_URLS as string | undefined;
  if (clientTurn && clientTurn.trim()) {
    const urls = clientTurn
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);
    if (urls.length > 0) {
      base.push({
        urls,
        username: (import.meta.env.VITE_TURN_USERNAME as string | undefined) || undefined,
        credential: (import.meta.env.VITE_TURN_CREDENTIAL as string | undefined) || undefined,
      });
    }
  }
  return base;
}

function waitForBufferDrain(
  channel: RTCDataChannel,
  shouldAbort: () => boolean
): Promise<void> {
  if (channel.bufferedAmount <= BUFFER_LOW_THRESHOLD) {
    return Promise.resolve();
  }

  return new Promise((resolve, reject) => {
    let settled = false;

    const cleanup = () => {
      channel.removeEventListener('bufferedamountlow', onLow);
      channel.removeEventListener('close', onClose);
      window.clearInterval(pollTimer);
    };

    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    const onLow = () => {
      if (shouldAbort()) {
        fail(new Error('Transfer cancelled'));
      } else {
        finish();
      }
    };

    const onClose = () => {
      fail(new Error('Peer connection closed during transfer.'));
    };

    const pollTimer = window.setInterval(() => {
      if (shouldAbort()) {
        fail(new Error('Transfer cancelled'));
        return;
      }
      if (channel.readyState !== 'open') {
        fail(new Error('Data channel closed.'));
        return;
      }
      if (channel.bufferedAmount <= BUFFER_LOW_THRESHOLD) {
        finish();
      }
    }, 150);

    channel.addEventListener('bufferedamountlow', onLow);
    channel.addEventListener('close', onClose);
  });
}

export function useWebRTCTransfer() {
  const [signalingUrl, setSignalingUrl] = useState<string>(DEFAULT_SIGNALING_URL);
  const [socketConnected, setSocketConnected] = useState(false);
  const [role, setRole] = useState<'idle' | 'host' | 'receiver'>('idle');
  const [roomCode, setRoomCode] = useState<string>('');
  const [peerCount, setPeerCount] = useState<number>(0);
  const [connectionState, setConnectionState] = useState<PeerConnectionState>('disconnected');
  const [hostFiles, setHostFiles] = useState<HostFileEntry[]>([]);
  const [remoteFiles, setRemoteFiles] = useState<SharedFileMetadata[]>([]);
  const [transfers, setTransfers] = useState<Record<string, TransferProgress>>({});
  const [notices, setNotices] = useState<ValidationNotice[]>([]);
  const [isBusyJoining, setIsBusyJoining] = useState(false);

  const socketRef = useRef<Socket | null>(null);
  const connectedOriginRef = useRef<string>('');
  const iceServersRef = useRef<RTCIceServer[]>(buildClientIceServers());
  const hostFilesRef = useRef<HostFileEntry[]>([]);
  const hostPeersRef = useRef<Map<string, HostPeerSession>>(new Map());

  const receiverPcRef = useRef<RTCPeerConnection | null>(null);
  const receiverHostIdRef = useRef<string>('');
  const receiverControlRef = useRef<RTCDataChannel | null>(null);
  const receiverDataRef = useRef<RTCDataChannel | null>(null);
  const receiverPendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const receiveQueueRef = useRef<PendingReceiveItem[]>([]);
  const activeReceiveRef = useRef<ActiveReceiveContext | null>(null);

  const pushNotice = useCallback(
    (type: ValidationNotice['type'], title: string, message: string) => {
      const id = generateId();
      setNotices((prev) => [{ id, type, title, message }, ...prev].slice(0, 5));
    },
    []
  );

  const dismissNotice = useCallback((id: string) => {
    setNotices((prev) => prev.filter((n) => n.id !== id));
  }, []);

  const upsertTransfer = useCallback((progress: TransferProgress) => {
    setTransfers((prev) => ({ ...prev, [progress.transferId]: progress }));
  }, []);

  const activeTransferList = useMemo(() => Object.values(transfers), [transfers]);

  const hasActiveTransfers = useMemo(
    () =>
      activeTransferList.some(
        (t) => t.status === 'transferring' || t.status === 'connecting' || t.status === 'queued'
      ),
    [activeTransferList]
  );

  const totalActiveSpeedBytesPerSec = useMemo(
    () =>
      activeTransferList
        .filter((t) => t.status === 'transferring')
        .reduce((acc, t) => acc + t.speedBytesPerSec, 0),
    [activeTransferList]
  );

  const isWakeLocked = useWakeLock(hasActiveTransfers);

  useEffect(() => {
    if (!hasActiveTransfers) {
      stopServiceWorkerKeepalive();
    }
  }, [hasActiveTransfers]);

  const sendControlToPeer = useCallback((channel: RTCDataChannel | null, msg: ControlMessage) => {
    if (channel && channel.readyState === 'open') {
      channel.send(JSON.stringify(msg));
    }
  }, []);

  const broadcastManifestToPeers = useCallback(
    (files: SharedFileMetadata[]) => {
      for (const peer of hostPeersRef.current.values()) {
        sendControlToPeer(peer.controlChannel, { type: 'manifest', files });
      }
    },
    [sendControlToPeer]
  );

  // Clean up all host peer connections
  const cleanupHostPeers = useCallback(() => {
    for (const peer of hostPeersRef.current.values()) {
      for (const item of peer.sendQueue) {
        peer.cancelledTransferIds.add(item.transferId);
      }
      peer.sendQueue = [];
      try {
        peer.controlChannel.close();
      } catch {
        // ignore
      }
      try {
        peer.dataChannel.close();
      } catch {
        // ignore
      }
      try {
        peer.pc.close();
      } catch {
        // ignore
      }
    }
    hostPeersRef.current.clear();
  }, []);

  // Clean up receiver peer connection and abort any open sink
  const cleanupReceiverPeer = useCallback(async () => {
    receiveQueueRef.current = [];
    if (activeReceiveRef.current) {
      const ctx = activeReceiveRef.current;
      ctx.aborted = true;
      activeReceiveRef.current = null;
      await ctx.sink.abort('Connection closed').catch(() => {});
    }
    try {
      receiverControlRef.current?.close();
    } catch {
      // ignore
    }
    try {
      receiverDataRef.current?.close();
    } catch {
      // ignore
    }
    try {
      receiverPcRef.current?.close();
    } catch {
      // ignore
    }
    receiverControlRef.current = null;
    receiverDataRef.current = null;
    receiverPcRef.current = null;
    receiverHostIdRef.current = '';
    receiverPendingIceRef.current = [];
  }, []);

  // Process the host's sequential send queue for a given peer
  const processHostSendQueue = useCallback(
    async (peerId: string) => {
      const peer = hostPeersRef.current.get(peerId);
      if (!peer || peer.isSending) return;
      peer.isSending = true;

      try {
        while (peer.sendQueue.length > 0) {
          const next = peer.sendQueue.shift();
          if (!next) continue;
          const { transferId, fileId } = next;

          if (peer.cancelledTransferIds.has(transferId)) {
            peer.cancelledTransferIds.delete(transferId);
            continue;
          }

          const entry = hostFilesRef.current.find((f) => f.meta.id === fileId);
          if (!entry) {
            sendControlToPeer(peer.controlChannel, {
              type: 'file-error',
              transferId,
              message: 'This file is no longer shared by the host.',
            });
            continue;
          }

          const { file, meta } = entry;
          const startedAt = Date.now();
          let bytesSent = 0;
          let lastTelemetryAt = startedAt;
          let lastTelemetryBytes = 0;
          let smoothedSpeed = 0;

          upsertTransfer({
            transferId,
            fileId: meta.id,
            fileName: meta.name,
            peerId,
            direction: 'send',
            status: 'transferring',
            bytesTransferred: 0,
            totalBytes: file.size,
            percentage: 0,
            speedBytesPerSec: 0,
            etaSeconds: null,
            startedAt,
            updatedAt: startedAt,
          });

          try {
            if (peer.dataChannel.readyState !== 'open') {
              throw new Error('Data channel disconnected.');
            }

            // Compute safe chunk size inside [64 KB, 128 KB] respecting SCTP maxMessageSize
            const sctpMax = peer.pc.sctp?.maxMessageSize || 65536;
            const chunkSize = Math.min(
              128 * 1024,
              Math.max(64 * 1024, Math.floor(sctpMax / 2)),
              sctpMax
            );

            const startFrame: DataControlFrame = {
              type: 'file-start',
              transferId,
              fileId: meta.id,
              name: meta.name,
              size: file.size,
              mimeType: meta.mimeType,
            };
            peer.dataChannel.send(JSON.stringify(startFrame));

            // Stream file chunks using File.slice() + ReadableStream (zero full-file RAM buffering)
            let offset = 0;
            const chunkStream = new ReadableStream<ArrayBuffer>({
              async pull(controller) {
                if (offset >= file.size) {
                  controller.close();
                  return;
                }
                const end = Math.min(offset + chunkSize, file.size);
                const sliceBlob = file.slice(offset, end);
                offset = end;
                const buffer = await sliceBlob.arrayBuffer();
                controller.enqueue(buffer);
              },
            });

            const reader = chunkStream.getReader();
            const isAborted = () =>
              peer.cancelledTransferIds.has(transferId) || peer.dataChannel.readyState !== 'open';

            try {
              while (true) {
                if (isAborted()) {
                  await reader.cancel().catch(() => {});
                  throw new Error(
                    peer.cancelledTransferIds.has(transferId)
                      ? 'Transfer cancelled by peer.'
                      : 'Peer connection closed.'
                  );
                }

                const { done, value } = await reader.read();
                if (done) break;
                if (!value) continue;

                if (peer.dataChannel.bufferedAmount >= BUFFER_HIGH_WATER_MARK) {
                  await waitForBufferDrain(peer.dataChannel, isAborted);
                }

                if (isAborted()) {
                  await reader.cancel().catch(() => {});
                  throw new Error('Transfer cancelled.');
                }

                peer.dataChannel.send(value);
                bytesSent += value.byteLength;

                const now = Date.now();
                const elapsedMs = now - lastTelemetryAt;
                if (elapsedMs >= 160 || bytesSent === file.size) {
                  const deltaBytes = bytesSent - lastTelemetryBytes;
                  const instantSpeed = elapsedMs > 0 ? (deltaBytes / elapsedMs) * 1000 : 0;
                  smoothedSpeed =
                    smoothedSpeed === 0 ? instantSpeed : smoothedSpeed * 0.7 + instantSpeed * 0.3;
                  const remaining = Math.max(0, file.size - bytesSent);
                  const etaSeconds = smoothedSpeed > 0 ? remaining / smoothedSpeed : null;

                  upsertTransfer({
                    transferId,
                    fileId: meta.id,
                    fileName: meta.name,
                    peerId,
                    direction: 'send',
                    status: 'transferring',
                    bytesTransferred: bytesSent,
                    totalBytes: file.size,
                    percentage: Math.min(100, (bytesSent / file.size) * 100),
                    speedBytesPerSec: smoothedSpeed,
                    etaSeconds,
                    startedAt,
                    updatedAt: now,
                  });

                  lastTelemetryAt = now;
                  lastTelemetryBytes = bytesSent;
                }
              }
            } finally {
              reader.releaseLock();
            }

            if (peer.dataChannel.readyState === 'open') {
              const endFrame: DataControlFrame = {
                type: 'file-end',
                transferId,
                fileId: meta.id,
                totalBytes: file.size,
              };
              peer.dataChannel.send(JSON.stringify(endFrame));
            }

            upsertTransfer({
              transferId,
              fileId: meta.id,
              fileName: meta.name,
              peerId,
              direction: 'send',
              status: 'completed',
              bytesTransferred: file.size,
              totalBytes: file.size,
              percentage: 100,
              speedBytesPerSec: smoothedSpeed,
              etaSeconds: 0,
              startedAt,
              updatedAt: Date.now(),
            });
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Transfer failed.';
            const cancelled = peer.cancelledTransferIds.has(transferId);
            peer.cancelledTransferIds.delete(transferId);

            upsertTransfer({
              transferId,
              fileId: meta.id,
              fileName: meta.name,
              peerId,
              direction: 'send',
              status: cancelled ? 'cancelled' : 'error',
              bytesTransferred: bytesSent,
              totalBytes: file.size,
              percentage: Math.min(100, (bytesSent / file.size) * 100),
              speedBytesPerSec: 0,
              etaSeconds: null,
              errorMessage: cancelled ? undefined : message,
              startedAt,
              updatedAt: Date.now(),
            });
          }
        }
      } finally {
        peer.isSending = false;
      }
    },
    [sendControlToPeer, upsertTransfer]
  );

  // Trigger next queued file download on receiver
  const processNextReceiveItem = useCallback(async () => {
    if (activeReceiveRef.current) return;
    const next = receiveQueueRef.current.shift();
    if (!next) return;

    const control = receiverControlRef.current;
    if (!control || control.readyState !== 'open') {
      upsertTransfer({
        transferId: next.transferId,
        fileId: next.file.id,
        fileName: next.file.name,
        peerId: receiverHostIdRef.current,
        direction: 'receive',
        status: 'error',
        bytesTransferred: 0,
        totalBytes: next.file.size,
        percentage: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        errorMessage: 'Peer connection is not open.',
        startedAt: Date.now(),
        updatedAt: Date.now(),
      });
      void processNextReceiveItem();
      return;
    }

    try {
      const sink = await next.createSink();
      const now = Date.now();
      activeReceiveRef.current = {
        transferId: next.transferId,
        file: next.file,
        sink,
        writeChain: Promise.resolve(),
        bytesReceived: 0,
        startedAt: now,
        lastTelemetryAt: now,
        lastTelemetryBytes: 0,
        smoothedSpeed: 0,
        aborted: false,
      };

      upsertTransfer({
        transferId: next.transferId,
        fileId: next.file.id,
        fileName: next.file.name,
        peerId: receiverHostIdRef.current,
        direction: 'receive',
        status: 'transferring',
        bytesTransferred: 0,
        totalBytes: next.file.size,
        percentage: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        writerMode: sink.mode,
        startedAt: now,
        updatedAt: now,
      });

      sendControlToPeer(control, {
        type: 'request-file',
        transferId: next.transferId,
        fileId: next.file.id,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Could not open destination file.';
      upsertTransfer({
        transferId: next.transferId,
        fileId: next.file.id,
        fileName: next.file.name,
        peerId: receiverHostIdRef.current,
        direction: 'receive',
        status: 'error',
        bytesTransferred: 0,
        totalBytes: next.file.size,
        percentage: 0,
        speedBytesPerSec: 0,
        etaSeconds: null,
        errorMessage: message,
        startedAt: Date.now(),
        updatedAt: Date.now(),
      });
      pushNotice('error', 'Storage error', message);
      void processNextReceiveItem();
    }
  }, [pushNotice, sendControlToPeer, upsertTransfer]);

  // Attach receiver data & control channel listeners
  const attachReceiverChannel = useCallback(
    (channel: RTCDataChannel) => {
      if (channel.label === 'control') {
        receiverControlRef.current = channel;
        channel.onopen = () => {
          setConnectionState('connected');
        };
        channel.onmessage = (event) => {
          if (typeof event.data !== 'string') return;
          try {
            const msg = JSON.parse(event.data) as ControlMessage;
            if (msg.type === 'manifest') {
              setRemoteFiles(msg.files);
            } else if (msg.type === 'file-error') {
              const ctx = activeReceiveRef.current;
              if (ctx && ctx.transferId === msg.transferId) {
                ctx.aborted = true;
                activeReceiveRef.current = null;
                void ctx.sink.abort(msg.message);
                upsertTransfer({
                  transferId: ctx.transferId,
                  fileId: ctx.file.id,
                  fileName: ctx.file.name,
                  peerId: receiverHostIdRef.current,
                  direction: 'receive',
                  status: 'error',
                  bytesTransferred: ctx.bytesReceived,
                  totalBytes: ctx.file.size,
                  percentage: Math.min(100, (ctx.bytesReceived / ctx.file.size) * 100),
                  speedBytesPerSec: 0,
                  etaSeconds: null,
                  writerMode: ctx.sink.mode,
                  errorMessage: msg.message,
                  startedAt: ctx.startedAt,
                  updatedAt: Date.now(),
                });
                void processNextReceiveItem();
              }
            }
          } catch {
            // ignore malformed control frame
          }
        };
        return;
      }

      if (channel.label === 'data') {
        channel.binaryType = 'arraybuffer';
        channel.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;
        receiverDataRef.current = channel;

        channel.onmessage = (event) => {
          const ctx = activeReceiveRef.current;
          if (!ctx || ctx.aborted) return;

          if (typeof event.data === 'string') {
            try {
              const frame = JSON.parse(event.data) as DataControlFrame;
              if (frame.type === 'file-start') {
                return;
              }
              if (frame.type === 'file-end' && frame.transferId === ctx.transferId) {
                const capturedCtx = ctx;
                capturedCtx.writeChain = capturedCtx.writeChain
                  .then(async () => {
                    if (capturedCtx.aborted) return;
                    await capturedCtx.sink.close();
                    if (activeReceiveRef.current?.transferId === capturedCtx.transferId) {
                      activeReceiveRef.current = null;
                    }
                    upsertTransfer({
                      transferId: capturedCtx.transferId,
                      fileId: capturedCtx.file.id,
                      fileName: capturedCtx.file.name,
                      peerId: receiverHostIdRef.current,
                      direction: 'receive',
                      status: 'completed',
                      bytesTransferred: capturedCtx.file.size,
                      totalBytes: capturedCtx.file.size,
                      percentage: 100,
                      speedBytesPerSec: capturedCtx.smoothedSpeed,
                      etaSeconds: 0,
                      writerMode: capturedCtx.sink.mode,
                      startedAt: capturedCtx.startedAt,
                      updatedAt: Date.now(),
                    });
                    void processNextReceiveItem();
                  })
                  .catch((err) => {
                    const msg = err instanceof Error ? err.message : 'Failed to finalize file on disk.';
                    capturedCtx.aborted = true;
                    if (activeReceiveRef.current?.transferId === capturedCtx.transferId) {
                      activeReceiveRef.current = null;
                    }
                    upsertTransfer({
                      transferId: capturedCtx.transferId,
                      fileId: capturedCtx.file.id,
                      fileName: capturedCtx.file.name,
                      peerId: receiverHostIdRef.current,
                      direction: 'receive',
                      status: 'error',
                      bytesTransferred: capturedCtx.bytesReceived,
                      totalBytes: capturedCtx.file.size,
                      percentage: Math.min(100, (capturedCtx.bytesReceived / capturedCtx.file.size) * 100),
                      speedBytesPerSec: 0,
                      etaSeconds: null,
                      writerMode: capturedCtx.sink.mode,
                      errorMessage: msg,
                      startedAt: capturedCtx.startedAt,
                      updatedAt: Date.now(),
                    });
                    void processNextReceiveItem();
                  });
                return;
              }
            } catch {
              return;
            }
          }

          if (event.data instanceof ArrayBuffer) {
            const chunkBuffer = event.data;
            const capturedCtx = ctx;

            capturedCtx.writeChain = capturedCtx.writeChain
              .then(async () => {
                if (capturedCtx.aborted) return;
                await capturedCtx.sink.write(chunkBuffer);
                capturedCtx.bytesReceived += chunkBuffer.byteLength;

                const now = Date.now();
                const elapsedMs = now - capturedCtx.lastTelemetryAt;
                if (elapsedMs >= 160 || capturedCtx.bytesReceived >= capturedCtx.file.size) {
                  const deltaBytes = capturedCtx.bytesReceived - capturedCtx.lastTelemetryBytes;
                  const instantSpeed = elapsedMs > 0 ? (deltaBytes / elapsedMs) * 1000 : 0;
                  capturedCtx.smoothedSpeed =
                    capturedCtx.smoothedSpeed === 0
                      ? instantSpeed
                      : capturedCtx.smoothedSpeed * 0.7 + instantSpeed * 0.3;

                  const remaining = Math.max(0, capturedCtx.file.size - capturedCtx.bytesReceived);
                  const etaSeconds =
                    capturedCtx.smoothedSpeed > 0 ? remaining / capturedCtx.smoothedSpeed : null;

                  upsertTransfer({
                    transferId: capturedCtx.transferId,
                    fileId: capturedCtx.file.id,
                    fileName: capturedCtx.file.name,
                    peerId: receiverHostIdRef.current,
                    direction: 'receive',
                    status: 'transferring',
                    bytesTransferred: capturedCtx.bytesReceived,
                    totalBytes: capturedCtx.file.size,
                    percentage: Math.min(
                      100,
                      (capturedCtx.bytesReceived / capturedCtx.file.size) * 100
                    ),
                    speedBytesPerSec: capturedCtx.smoothedSpeed,
                    etaSeconds,
                    writerMode: capturedCtx.sink.mode,
                    startedAt: capturedCtx.startedAt,
                    updatedAt: now,
                  });

                  capturedCtx.lastTelemetryAt = now;
                  capturedCtx.lastTelemetryBytes = capturedCtx.bytesReceived;
                }
              })
              .catch(async (err) => {
                if (capturedCtx.aborted) return;
                capturedCtx.aborted = true;
                if (activeReceiveRef.current?.transferId === capturedCtx.transferId) {
                  activeReceiveRef.current = null;
                }
                await capturedCtx.sink.abort('Disk write failed').catch(() => {});
                sendControlToPeer(receiverControlRef.current, {
                  type: 'cancel-transfer',
                  transferId: capturedCtx.transferId,
                });
                const message = err instanceof Error ? err.message : 'Disk write error.';
                upsertTransfer({
                  transferId: capturedCtx.transferId,
                  fileId: capturedCtx.file.id,
                  fileName: capturedCtx.file.name,
                  peerId: receiverHostIdRef.current,
                  direction: 'receive',
                  status: 'error',
                  bytesTransferred: capturedCtx.bytesReceived,
                  totalBytes: capturedCtx.file.size,
                  percentage: Math.min(
                    100,
                    (capturedCtx.bytesReceived / capturedCtx.file.size) * 100
                  ),
                  speedBytesPerSec: 0,
                  etaSeconds: null,
                  writerMode: capturedCtx.sink.mode,
                  errorMessage: message,
                  startedAt: capturedCtx.startedAt,
                  updatedAt: Date.now(),
                });
                pushNotice('error', 'Disk stream interrupted', message);
                void processNextReceiveItem();
              });
          }
        };
      }
    },
    [processNextReceiveItem, pushNotice, sendControlToPeer, upsertTransfer]
  );

  // Initialize Socket.io signaling connection
  useEffect(() => {
    const socket = io(signalingUrl, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
      reconnectionAttempts: 8,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      connectedOriginRef.current = signalingUrl;
      setSocketConnected(true);
    });

    socket.on('disconnect', () => {
      connectedOriginRef.current = '';
      setSocketConnected(false);
    });

    socket.on('connect_error', () => {
      setSocketConnected(false);
    });

    socket.on('peer-count', ({ peerCount: count }: { peerCount: number }) => {
      setPeerCount(count);
    });

    // Host receives notification that a receiver joined
    socket.on('peer-joined', async ({ peerId, peerCount: count }: { peerId: string; peerCount: number }) => {
      setPeerCount(count);
      const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });

      const controlChannel = pc.createDataChannel('control', { ordered: true });
      const dataChannel = pc.createDataChannel('data', { ordered: true });
      dataChannel.binaryType = 'arraybuffer';
      dataChannel.bufferedAmountLowThreshold = BUFFER_LOW_THRESHOLD;

      const session: HostPeerSession = {
        peerId,
        pc,
        controlChannel,
        dataChannel,
        pendingIce: [],
        sendQueue: [],
        isSending: false,
        cancelledTransferIds: new Set(),
      };
      hostPeersRef.current.set(peerId, session);

      controlChannel.onopen = () => {
        setConnectionState('connected');
        sendControlToPeer(controlChannel, {
          type: 'manifest',
          files: hostFilesRef.current.map((f) => f.meta),
        });
      };

      controlChannel.onmessage = (event) => {
        if (typeof event.data !== 'string') return;
        try {
          const msg = JSON.parse(event.data) as ControlMessage;
          if (msg.type === 'request-file') {
            session.sendQueue.push({ transferId: msg.transferId, fileId: msg.fileId });
            void processHostSendQueue(peerId);
          } else if (msg.type === 'cancel-transfer') {
            session.cancelledTransferIds.add(msg.transferId);
          }
        } catch {
          // ignore
        }
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          socket.emit('webrtc-ice-candidate', {
            targetPeerId: peerId,
            candidate: event.candidate.toJSON(),
          });
        }
      };

      pc.onconnectionstatechange = () => {
        if (pc.connectionState === 'connected') {
          setConnectionState('connected');
        } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
          const anyConnected = Array.from(hostPeersRef.current.values()).some(
            (p) => p.pc.connectionState === 'connected'
          );
          if (!anyConnected) {
            setConnectionState('waiting-peer');
          }
        }
      };

      try {
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        socket.emit('webrtc-offer', {
          targetPeerId: peerId,
          sdp: pc.localDescription,
        });
      } catch {
        pushNotice('error', 'WebRTC error', 'Failed to negotiate peer connection.');
      }
    });

    socket.on('peer-left', ({ peerId, peerCount: count }: { peerId: string; peerCount: number }) => {
      setPeerCount(count);
      const session = hostPeersRef.current.get(peerId);
      if (session) {
        for (const q of session.sendQueue) {
          session.cancelledTransferIds.add(q.transferId);
        }
        session.sendQueue = [];
        try {
          session.pc.close();
        } catch {
          // ignore
        }
        hostPeersRef.current.delete(peerId);
      }
      if (count === 0) {
        setConnectionState('waiting-peer');
      }
    });

    socket.on('room-closed', async ({ reason }: { reason?: string }) => {
      await cleanupReceiverPeer();
      setConnectionState('closed');
      setRemoteFiles([]);
      pushNotice('warning', 'Server closed', reason || 'The host closed this room.');
    });

    // Receiver receives SDP Offer from Host
    socket.on(
      'webrtc-offer',
      async ({ fromPeerId, sdp }: { fromPeerId: string; sdp: RTCSessionDescriptionInit }) => {
        await cleanupReceiverPeer();
        receiverHostIdRef.current = fromPeerId;
        setConnectionState('connecting-p2p');

        const pc = new RTCPeerConnection({ iceServers: iceServersRef.current });
        receiverPcRef.current = pc;

        pc.ondatachannel = (event) => {
          attachReceiverChannel(event.channel);
        };

        pc.onicecandidate = (event) => {
          if (event.candidate) {
            socket.emit('webrtc-ice-candidate', {
              targetPeerId: fromPeerId,
              candidate: event.candidate.toJSON(),
            });
          }
        };

        pc.onconnectionstatechange = () => {
          if (pc.connectionState === 'connected') {
            setConnectionState('connected');
          } else if (pc.connectionState === 'failed' || pc.connectionState === 'disconnected') {
            setConnectionState('error');
            pushNotice(
              'error',
              'Peer disconnected',
              'Direct P2P connection dropped. Wait for reconnect or rejoin the room.'
            );
          }
        };

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const ice of receiverPendingIceRef.current) {
            await pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          receiverPendingIceRef.current = [];

          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          socket.emit('webrtc-answer', {
            targetPeerId: fromPeerId,
            sdp: pc.localDescription,
          });
        } catch {
          setConnectionState('error');
          pushNotice('error', 'WebRTC handshake failed', 'Could not establish P2P link with host.');
        }
      }
    );

    // Host receives SDP Answer from Receiver
    socket.on(
      'webrtc-answer',
      async ({ fromPeerId, sdp }: { fromPeerId: string; sdp: RTCSessionDescriptionInit }) => {
        const session = hostPeersRef.current.get(fromPeerId);
        if (!session) return;
        try {
          await session.pc.setRemoteDescription(new RTCSessionDescription(sdp));
          for (const ice of session.pendingIce) {
            await session.pc.addIceCandidate(new RTCIceCandidate(ice)).catch(() => {});
          }
          session.pendingIce = [];
        } catch {
          // ignore stale answer
        }
      }
    );

    // Both sides exchange ICE candidates
    socket.on(
      'webrtc-ice-candidate',
      async ({ fromPeerId, candidate }: { fromPeerId: string; candidate: RTCIceCandidateInit }) => {
        const hostSession = hostPeersRef.current.get(fromPeerId);
        if (hostSession) {
          if (hostSession.pc.remoteDescription) {
            await hostSession.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            hostSession.pendingIce.push(candidate);
          }
          return;
        }

        const rxPc = receiverPcRef.current;
        if (rxPc && fromPeerId === receiverHostIdRef.current) {
          if (rxPc.remoteDescription) {
            await rxPc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
          } else {
            receiverPendingIceRef.current.push(candidate);
          }
        }
      }
    );

    return () => {
      cleanupHostPeers();
      void cleanupReceiverPeer();
      socket.disconnect();
    };
  }, [
    attachReceiverChannel,
    cleanupHostPeers,
    cleanupReceiverPeer,
    processHostSendQueue,
    pushNotice,
    sendControlToPeer,
    signalingUrl,
  ]);

  const createServer = useCallback(async () => {
    const socket = socketRef.current;
    if (!socket || !socket.connected) {
      pushNotice(
        'error',
        'Signaling server offline',
        `Cannot reach signaling server at ${signalingUrl}. Make sure AetherDrop server is running.`
      );
      return false;
    }

    cleanupHostPeers();
    await cleanupReceiverPeer();
    hostFilesRef.current = [];
    setHostFiles([]);
    setRemoteFiles([]);
    setTransfers({});
    setConnectionState('signaling');

    return new Promise<boolean>((resolve) => {
      socket.emit(
        'create-room',
        (res: { ok: boolean; roomCode?: string; iceServers?: RTCIceServer[] }) => {
          if (res?.ok && res.roomCode) {
            iceServersRef.current = buildClientIceServers(res.iceServers);
            setRole('host');
            setRoomCode(res.roomCode);
            setPeerCount(0);
            setConnectionState('waiting-peer');
            resolve(true);
          } else {
            setConnectionState('error');
            pushNotice('error', 'Could not create server', 'Unexpected response from signaling server.');
            resolve(false);
          }
        }
      );
    });
  }, [cleanupHostPeers, cleanupReceiverPeer, pushNotice, signalingUrl]);

  const joinServer = useCallback(
    async (rawInput: string) => {
      const { roomCode: normalized, signalingOrigin } = extractShareTarget(rawInput);
      if (!normalized || normalized.length < 4) {
        pushNotice('error', 'Invalid room code', 'Enter a room code such as AETH-4928 or a share URL.');
        return false;
      }

      if (signalingOrigin && signalingOrigin !== signalingUrl) {
        setSignalingUrl(signalingOrigin);
        // Wait for React effect to reconnect socketRef.current to the scanned/pasted origin
        await new Promise<void>((resolve) => {
          const started = Date.now();
          const timer = window.setInterval(() => {
            const s = socketRef.current;
            if (s && s.connected && connectedOriginRef.current === signalingOrigin) {
              window.clearInterval(timer);
              resolve();
            } else if (Date.now() - started > 5000) {
              window.clearInterval(timer);
              resolve();
            }
          }, 80);
        });
      }

      const socket = socketRef.current;
      if (!socket || !socket.connected) {
        pushNotice(
          'error',
          'Signaling server offline',
          `Cannot reach signaling server at ${signalingOrigin || signalingUrl}.`
        );
        return false;
      }

      setIsBusyJoining(true);
      cleanupHostPeers();
      await cleanupReceiverPeer();
      setRemoteFiles([]);
      setTransfers({});
      setConnectionState('signaling');

      return new Promise<boolean>((resolve) => {
        socket.emit(
          'join-room',
          { roomCode: normalized },
          (res: {
            ok: boolean;
            roomCode?: string;
            hostId?: string;
            peerCount?: number;
            iceServers?: RTCIceServer[];
            error?: string;
          }) => {
            setIsBusyJoining(false);
            if (res?.ok && res.roomCode && res.hostId) {
              iceServersRef.current = buildClientIceServers(res.iceServers);
              receiverHostIdRef.current = res.hostId;
              setRole('receiver');
              setRoomCode(res.roomCode);
              setPeerCount(res.peerCount ?? 1);
              setConnectionState('connecting-p2p');
              resolve(true);
            } else {
              setConnectionState('error');
              pushNotice('error', 'Unable to join room', res?.error || 'Room code was not found.');
              resolve(false);
            }
          }
        );
      });
    },
    [cleanupHostPeers, cleanupReceiverPeer, pushNotice, signalingUrl]
  );

  const closeOrLeaveRoom = useCallback(async () => {
    const socket = socketRef.current;
    if (role === 'host') {
      socket?.emit('close-room');
      cleanupHostPeers();
    } else if (role === 'receiver') {
      socket?.emit('leave-room');
      await cleanupReceiverPeer();
    }

    hostFilesRef.current = [];
    setHostFiles([]);
    setRemoteFiles([]);
    setTransfers({});
    setRoomCode('');
    setPeerCount(0);
    setRole('idle');
    setConnectionState('disconnected');
  }, [cleanupHostPeers, cleanupReceiverPeer, role]);

  const addHostFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const files = Array.from(fileList);
      if (files.length === 0) return;

      const { accepted, rejected } = await inspectAndValidateFiles(files, hostFilesRef.current);

      for (const item of rejected) {
        pushNotice('error', `Skipped ${item.name}`, item.reason);
      }

      if (accepted.length > 0) {
        const updated = [...hostFilesRef.current, ...accepted];
        hostFilesRef.current = updated;
        setHostFiles(updated);
        broadcastManifestToPeers(updated.map((f) => f.meta));

        const addedBytes = accepted.reduce((sum, f) => sum + f.meta.size, 0);
        pushNotice(
          'success',
          `Added ${accepted.length} ${accepted.length === 1 ? 'file' : 'files'}`,
          `${formatBytes(addedBytes)} ready for P2P transfer.`
        );
      }
    },
    [broadcastManifestToPeers, pushNotice]
  );

  const removeHostFile = useCallback(
    (fileId: string) => {
      const updated = hostFilesRef.current.filter((entry) => entry.meta.id !== fileId);
      hostFilesRef.current = updated;
      setHostFiles(updated);
      broadcastManifestToPeers(updated.map((f) => f.meta));
    },
    [broadcastManifestToPeers]
  );

  const downloadSingleFile = useCallback(
    async (file: SharedFileMetadata) => {
      if (connectionState !== 'connected') {
        pushNotice('warning', 'Not connected', 'Wait until the P2P connection is active.');
        return;
      }

      try {
        const prepared = await prepareSingleFileSinkFactory(file);
        if (prepared.cancelled) {
          pushNotice('info', 'Download cancelled', `Skipped saving ${file.name}.`);
          return;
        }

        const transferId = generateId();
        receiveQueueRef.current.push({
          transferId,
          file,
          mode: prepared.mode,
          createSink: prepared.createSink,
        });

        upsertTransfer({
          transferId,
          fileId: file.id,
          fileName: file.name,
          peerId: receiverHostIdRef.current,
          direction: 'receive',
          status: 'queued',
          bytesTransferred: 0,
          totalBytes: file.size,
          percentage: 0,
          speedBytesPerSec: 0,
          etaSeconds: null,
          writerMode: prepared.mode,
          startedAt: Date.now(),
          updatedAt: Date.now(),
        });

        void processNextReceiveItem();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to save file.';
        pushNotice('error', 'Save failed', message);
      }
    },
    [connectionState, processNextReceiveItem, pushNotice, upsertTransfer]
  );

  const downloadBatchFiles = useCallback(
    async (files: SharedFileMetadata[], label = 'selected files') => {
      if (files.length === 0) return;
      if (files.length === 1) {
        await downloadSingleFile(files[0]);
        return;
      }
      if (connectionState !== 'connected') {
        pushNotice('warning', 'Not connected', 'Wait until the P2P connection is active.');
        return;
      }

      try {
        const dirResult = await prepareDirectoryHandle();
        if (dirResult.cancelled) {
          pushNotice('info', 'Folder selection cancelled', `Cancelled downloading ${label}.`);
          return;
        }

        for (const file of files) {
          const factory = await createBatchFileSinkFactory(file, dirResult.dirHandle);
          const transferId = generateId();
          receiveQueueRef.current.push({
            transferId,
            file,
            mode: factory.mode,
            createSink: factory.createSink,
          });

          upsertTransfer({
            transferId,
            fileId: file.id,
            fileName: file.name,
            peerId: receiverHostIdRef.current,
            direction: 'receive',
            status: 'queued',
            bytesTransferred: 0,
            totalBytes: file.size,
            percentage: 0,
            speedBytesPerSec: 0,
            etaSeconds: null,
            writerMode: factory.mode,
            startedAt: Date.now(),
            updatedAt: Date.now(),
          });
        }

        void processNextReceiveItem();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unable to start batch download.';
        pushNotice('error', 'Batch download failed', message);
      }
    },
    [connectionState, downloadSingleFile, processNextReceiveItem, pushNotice, upsertTransfer]
  );

  const cancelTransfer = useCallback(
    async (transferId: string) => {
      // Check if queued on receiver
      const queuedIdx = receiveQueueRef.current.findIndex((item) => item.transferId === transferId);
      if (queuedIdx !== -1) {
        const [removed] = receiveQueueRef.current.splice(queuedIdx, 1);
        upsertTransfer({
          transferId,
          fileId: removed.file.id,
          fileName: removed.file.name,
          peerId: receiverHostIdRef.current,
          direction: 'receive',
          status: 'cancelled',
          bytesTransferred: 0,
          totalBytes: removed.file.size,
          percentage: 0,
          speedBytesPerSec: 0,
          etaSeconds: null,
          startedAt: Date.now(),
          updatedAt: Date.now(),
        });
        return;
      }

      // Check if active receive
      const active = activeReceiveRef.current;
      if (active && active.transferId === transferId) {
        active.aborted = true;
        activeReceiveRef.current = null;
        await active.sink.abort('Cancelled by user').catch(() => {});
        sendControlToPeer(receiverControlRef.current, {
          type: 'cancel-transfer',
          transferId,
        });
        upsertTransfer({
          transferId,
          fileId: active.file.id,
          fileName: active.file.name,
          peerId: receiverHostIdRef.current,
          direction: 'receive',
          status: 'cancelled',
          bytesTransferred: active.bytesReceived,
          totalBytes: active.file.size,
          percentage: Math.min(100, (active.bytesReceived / active.file.size) * 100),
          speedBytesPerSec: 0,
          etaSeconds: null,
          writerMode: active.sink.mode,
          startedAt: active.startedAt,
          updatedAt: Date.now(),
        });
        void processNextReceiveItem();
      }
    },
    [processNextReceiveItem, sendControlToPeer, upsertTransfer]
  );

  return {
    socketConnected,
    role,
    roomCode,
    peerCount,
    connectionState,
    hostFiles,
    remoteFiles,
    transfers: activeTransferList,
    totalActiveSpeedBytesPerSec,
    hasActiveTransfers,
    isWakeLocked,
    isBusyJoining,
    notices,
    dismissNotice,
    createServer,
    joinServer,
    closeOrLeaveRoom,
    addHostFiles,
    removeHostFile,
    downloadSingleFile,
    downloadBatchFiles,
    cancelTransfer,
  };
}
