export const MAX_TRANSFER_BYTES = 10 * 1024 * 1024 * 1024; // 10 GB
export const LARGE_FILE_THRESHOLD_BYTES = 500 * 1024 * 1024; // 500 MB

export function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

export function formatBytes(bytes: number, decimals = 2): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const k = 1024;
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
  const value = bytes / Math.pow(k, i);
  const precision = i === 0 ? 0 : value >= 100 ? 1 : decimals;
  return `${value.toFixed(precision)} ${units[i]}`;
}

export function formatSpeed(bytesPerSec: number): string {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '0.0 MB/s';
  const mb = bytesPerSec / (1024 * 1024);
  if (mb >= 1) {
    return `${mb.toFixed(mb >= 100 ? 0 : 1)} MB/s`;
  }
  const kb = bytesPerSec / 1024;
  return `${kb.toFixed(0)} KB/s`;
}

export function formatEta(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return '--';
  if (seconds < 1) return '< 1s';
  const total = Math.ceil(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}h ${String(mins).padStart(2, '0')}m`;
  }
  if (mins > 0) {
    return `${mins}m ${String(secs).padStart(2, '0')}s`;
  }
  return `${secs}s`;
}

export function formatDuration(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const hrs = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function extractRoomCodeFromInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';

  // Try matching AETH-XXXX anywhere in URL or text
  const match = trimmed.match(/AETH-[A-Z0-9]{4,8}/i);
  if (match) {
    return match[0].toUpperCase();
  }

  // Allow typing just the 4-digit suffix
  if (/^\d{4}$/.test(trimmed)) {
    return `AETH-${trimmed}`;
  }

  return trimmed.toUpperCase();
}

export function extractShareTarget(raw: string): {
  roomCode: string;
  signalingOrigin: string | null;
} {
  const roomCode = extractRoomCodeFromInput(raw);
  let signalingOrigin: string | null = null;
  const trimmed = raw.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      signalingOrigin = parsed.origin;
    } catch {
      signalingOrigin = null;
    }
  }
  return { roomCode, signalingOrigin };
}
