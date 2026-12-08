import type { SharedFileMetadata } from '../types/aether';
import { formatBytes, generateId } from './format';

export type DiskWriterMode = 'fs-access' | 'service-worker' | 'blob-fallback';

export interface DiskStreamSink {
  mode: DiskWriterMode;
  write(chunk: ArrayBuffer): Promise<void>;
  close(): Promise<void>;
  abort(reason?: string): Promise<void>;
}

const MAX_BLOB_FALLBACK_BYTES = 512 * 1024 * 1024; // 512 MB safety cap when streaming APIs are unavailable

// Minimal ambient declarations for File System Access API
interface FileSystemWritableStream {
  write(data: BufferSource | Blob | string): Promise<void>;
  close(): Promise<void>;
  abort(reason?: unknown): Promise<void>;
}

interface FileSystemFileHandleLike {
  createWritable(): Promise<FileSystemWritableStream>;
}

export interface FileSystemDirectoryHandleLike {
  getFileHandle(name: string, options?: { create?: boolean }): Promise<FileSystemFileHandleLike>;
}

type WindowWithFS = Window & {
  showSaveFilePicker?: (options?: {
    suggestedName?: string;
    types?: Array<{ description?: string; accept: Record<string, string[]> }>;
  }) => Promise<FileSystemFileHandleLike>;
  showDirectoryPicker?: (options?: { mode?: 'read' | 'readwrite' }) => Promise<FileSystemDirectoryHandleLike>;
};

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;
let swKeepaliveInterval: number | null = null;

export function supportsFileSystemAccess(): boolean {
  const win = window as WindowWithFS;
  return typeof win.showSaveFilePicker === 'function' && window.isSecureContext;
}

export function supportsDirectoryPicker(): boolean {
  const win = window as WindowWithFS;
  return typeof win.showDirectoryPicker === 'function' && window.isSecureContext;
}

export function sanitizeFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() || 'download.bin';
  return base.replace(/[<>:"|?*\x00-\x1F]/g, '_') || 'download.bin';
}

export async function ensureDownloadServiceWorker(): Promise<boolean> {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) {
    return false;
  }

  try {
    if (!swRegistrationPromise) {
      swRegistrationPromise = navigator.serviceWorker
        .register('/sw-download.js', { scope: '/' })
        .catch(() => null);
    }

    const registration = await swRegistrationPromise;
    if (!registration) return false;

    await navigator.serviceWorker.ready;

    if (!navigator.serviceWorker.controller) {
      // Wait briefly for clients.claim() after fresh install
      await new Promise<void>((resolve) => {
        const timeout = window.setTimeout(resolve, 1200);
        navigator.serviceWorker.addEventListener(
          'controllerchange',
          () => {
            window.clearTimeout(timeout);
            resolve();
          },
          { once: true }
        );
      });
    }

    return Boolean(navigator.serviceWorker.controller);
  } catch {
    return false;
  }
}

export function startServiceWorkerKeepalive(): void {
  if (swKeepaliveInterval !== null) return;
  swKeepaliveInterval = window.setInterval(() => {
    navigator.serviceWorker?.controller?.postMessage({ type: 'KEEPALIVE' });
  }, 15000);
}

export function stopServiceWorkerKeepalive(): void {
  if (swKeepaliveInterval !== null) {
    window.clearInterval(swKeepaliveInterval);
    swKeepaliveInterval = null;
  }
}

/**
 * Prompts the user for a destination file handle (desktop File System Access API)
 * while inside a click gesture, or returns a lazy factory for SW / Blob streaming.
 */
export async function prepareSingleFileSinkFactory(
  file: SharedFileMetadata
): Promise<
  | { cancelled: true }
  | { cancelled: false; mode: DiskWriterMode; createSink: () => Promise<DiskStreamSink> }
> {
  const safeName = sanitizeFileName(file.name);
  const win = window as WindowWithFS;

  if (typeof win.showSaveFilePicker === 'function' && window.isSecureContext) {
    try {
      const fileHandle = await win.showSaveFilePicker({ suggestedName: safeName });
      return {
        cancelled: false,
        mode: 'fs-access',
        createSink: () => createFsAccessSink(fileHandle),
      };
    } catch (err) {
      const domErr = err as DOMException;
      if (domErr?.name === 'AbortError') {
        return { cancelled: true };
      }
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'SecurityError') {
        throw new Error(
          'Storage permission was denied by your browser. Allow file save permissions and try again.'
        );
      }
      // Fall through to Service Worker if picker is unsupported on this platform/webview
    }
  }

  const swReady = await ensureDownloadServiceWorker();
  if (swReady) {
    return {
      cancelled: false,
      mode: 'service-worker',
      createSink: () => createServiceWorkerSink(safeName, file.size, file.mimeType),
    };
  }

  if (file.size > MAX_BLOB_FALLBACK_BYTES) {
    throw new Error(
      `Cannot stream ${formatBytes(file.size)} on an insecure context without File System Access or Service Worker support. Open AetherDrop over HTTPS or localhost.`
    );
  }

  return {
    cancelled: false,
    mode: 'blob-fallback',
    createSink: async () => createBlobFallbackSink(safeName, file.mimeType),
  };
}

/**
 * Prompts the user for a single destination directory for batch downloads (Download Partition / All).
 */
export async function prepareDirectoryHandle(): Promise<
  | { cancelled: true }
  | { cancelled: false; dirHandle: FileSystemDirectoryHandleLike | null }
> {
  const win = window as WindowWithFS;
  if (typeof win.showDirectoryPicker === 'function' && window.isSecureContext) {
    try {
      const dirHandle = await win.showDirectoryPicker({ mode: 'readwrite' });
      return { cancelled: false, dirHandle };
    } catch (err) {
      const domErr = err as DOMException;
      if (domErr?.name === 'AbortError') {
        return { cancelled: true };
      }
      if (domErr?.name === 'NotAllowedError' || domErr?.name === 'SecurityError') {
        throw new Error(
          'Folder access permission was denied. Please allow folder write access or download files individually.'
        );
      }
    }
  }
  return { cancelled: false, dirHandle: null };
}

export async function createBatchFileSinkFactory(
  file: SharedFileMetadata,
  dirHandle: FileSystemDirectoryHandleLike | null
): Promise<{ mode: DiskWriterMode; createSink: () => Promise<DiskStreamSink> }> {
  const safeName = sanitizeFileName(file.name);

  if (dirHandle) {
    return {
      mode: 'fs-access',
      createSink: async () => {
        const handle = await dirHandle.getFileHandle(safeName, { create: true });
        return createFsAccessSink(handle);
      },
    };
  }

  const swReady = await ensureDownloadServiceWorker();
  if (swReady) {
    return {
      mode: 'service-worker',
      createSink: () => createServiceWorkerSink(safeName, file.size, file.mimeType),
    };
  }

  if (file.size > MAX_BLOB_FALLBACK_BYTES) {
    throw new Error(
      `File ${safeName} (${formatBytes(file.size)}) exceeds browser RAM fallback. Use HTTPS or a desktop browser with File System Access API.`
    );
  }

  return {
    mode: 'blob-fallback',
    createSink: async () => createBlobFallbackSink(safeName, file.mimeType),
  };
}

async function createFsAccessSink(fileHandle: FileSystemFileHandleLike): Promise<DiskStreamSink> {
  const writable = await fileHandle.createWritable();
  let closed = false;

  return {
    mode: 'fs-access',
    async write(chunk: ArrayBuffer) {
      if (closed) return;
      await writable.write(chunk);
    },
    async close() {
      if (closed) return;
      closed = true;
      await writable.close();
    },
    async abort(reason?: string) {
      if (closed) return;
      closed = true;
      try {
        await writable.abort(reason);
      } catch {
        // ignore abort errors
      }
    },
  };
}

async function createServiceWorkerSink(
  filename: string,
  size: number,
  mimeType: string
): Promise<DiskStreamSink> {
  const controller = navigator.serviceWorker.controller;
  if (!controller) {
    throw new Error('Download Service Worker is not active yet. Reload and try again.');
  }

  const downloadId = generateId();
  const channel = new MessageChannel();
  startServiceWorkerKeepalive();

  let cancelled = false;
  let closed = false;

  const readyPromise = new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(() => reject(new Error('Service Worker stream timed out.')), 4000);
    channel.port1.onmessage = (event) => {
      const msg = event.data;
      if (msg?.type === 'READY') {
        window.clearTimeout(timer);
        resolve();
      } else if (msg?.type === 'CANCELLED') {
        cancelled = true;
      }
    };
  });

  controller.postMessage(
    {
      type: 'REGISTER_DOWNLOAD',
      downloadId,
      filename,
      size,
      mimeType: mimeType || 'application/octet-stream',
    },
    [channel.port2]
  );

  await readyPromise;

  // Trigger browser download via hidden iframe pointing to SW intercepted stream
  const iframe = document.createElement('iframe');
  iframe.style.display = 'none';
  iframe.src = `/_aether_stream/${downloadId}/${encodeURIComponent(filename)}`;
  document.body.appendChild(iframe);

  const cleanupIframe = () => {
    window.setTimeout(() => {
      iframe.remove();
    }, 3000);
  };

  return {
    mode: 'service-worker',
    async write(chunk: ArrayBuffer) {
      if (closed) return;
      if (cancelled) {
        throw new Error('Download cancelled by browser.');
      }
      channel.port1.postMessage({ type: 'CHUNK', chunk }, [chunk]);
    },
    async close() {
      if (closed) return;
      closed = true;
      channel.port1.postMessage({ type: 'END' });
      channel.port1.close();
      cleanupIframe();
    },
    async abort(reason?: string) {
      if (closed) return;
      closed = true;
      channel.port1.postMessage({ type: 'ABORT', reason });
      channel.port1.close();
      cleanupIframe();
    },
  };
}

function createBlobFallbackSink(filename: string, mimeType: string): DiskStreamSink {
  const chunks: BlobPart[] = [];
  let closed = false;

  return {
    mode: 'blob-fallback',
    async write(chunk: ArrayBuffer) {
      if (closed) return;
      chunks.push(chunk);
    },
    async close() {
      if (closed) return;
      closed = true;
      const blob = new Blob(chunks, { type: mimeType || 'application/octet-stream' });
      chunks.length = 0;
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      anchor.style.display = 'none';
      document.body.appendChild(anchor);
      anchor.click();
      window.setTimeout(() => {
        anchor.remove();
        URL.revokeObjectURL(url);
      }, 2500);
    },
    async abort() {
      closed = true;
      chunks.length = 0;
    },
  };
}
