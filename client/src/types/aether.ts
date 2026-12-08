export type FileCategory = 'images' | 'videos' | 'other';

export type PartitionKey = 'all' | 'images' | 'videos' | 'large' | 'other';

export interface SharedFileMetadata {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  extension: string;
  category: FileCategory;
  isLarge: boolean;
  thumbnailUrl?: string;
  videoWidth?: number;
  videoHeight?: number;
  videoDurationSec?: number;
  addedAt: number;
}

export interface HostFileEntry {
  file: File;
  meta: SharedFileMetadata;
}

export interface PartitionBucket {
  key: PartitionKey;
  label: string;
  files: SharedFileMetadata[];
  count: number;
  totalBytes: number;
}

export type TransferStatus =
  | 'idle'
  | 'queued'
  | 'connecting'
  | 'transferring'
  | 'completed'
  | 'cancelled'
  | 'error';

export interface TransferProgress {
  transferId: string;
  fileId: string;
  fileName: string;
  peerId: string;
  direction: 'send' | 'receive';
  status: TransferStatus;
  bytesTransferred: number;
  totalBytes: number;
  percentage: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  writerMode?: 'fs-access' | 'service-worker' | 'blob-fallback';
  errorMessage?: string;
  startedAt: number;
  updatedAt: number;
}

export type RoomMode = 'home' | 'host' | 'join';

export type PeerConnectionState =
  | 'disconnected'
  | 'signaling'
  | 'waiting-peer'
  | 'connecting-p2p'
  | 'connected'
  | 'closed'
  | 'error';

export interface ValidationNotice {
  id: string;
  type: 'error' | 'warning' | 'info' | 'success';
  title: string;
  message: string;
}
