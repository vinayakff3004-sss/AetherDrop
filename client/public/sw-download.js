/* Service Worker for AetherDrop:
   1. Streams large P2P downloads to disk on browsers without File System Access API
   2. Handles Android PWA Web Share Target incoming files
   3. Satisfies PWA installability with lightweight shell support */

const CACHE_NAME = 'aetherdrop-shell-v1';
const activeDownloads = new Map();
let pendingSharedFiles = [];

self.addEventListener('install', (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(['/', '/manifest.webmanifest', '/icon-192.png', '/icon-512.png']))
      .catch(() => {})
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    Promise.all([
      self.clients.claim(),
      caches.keys().then((keys) =>
        Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
      ),
    ])
  );
});

self.addEventListener('message', (event) => {
  const data = event.data;
  if (!data || typeof data !== 'object') return;

  if (data.type === 'KEEPALIVE') {
    return;
  }

  if (data.type === 'CONSUME_SHARED_FILES') {
    const port = event.ports && event.ports[0];
    const files = pendingSharedFiles;
    pendingSharedFiles = [];
    if (port) {
      port.postMessage({ type: 'SHARED_FILES', files });
    }
    return;
  }

  if (data.type === 'REGISTER_DOWNLOAD') {
    const port = event.ports && event.ports[0];
    if (!port || !data.downloadId) return;

    let streamController = null;
    let closed = false;

    const stream = new ReadableStream(
      {
        start(controller) {
          streamController = controller;
          port.postMessage({ type: 'READY' });
        },
        pull() {
          port.postMessage({ type: 'PULL' });
        },
        cancel() {
          closed = true;
          port.postMessage({ type: 'CANCELLED' });
          activeDownloads.delete(data.downloadId);
        },
      },
      new ByteLengthQueuingStrategy({ highWaterMark: 4 * 1024 * 1024 })
    );

    port.onmessage = (msgEvent) => {
      const msg = msgEvent.data;
      if (!msg || closed) return;

      if (msg.type === 'CHUNK' && streamController) {
        try {
          streamController.enqueue(new Uint8Array(msg.chunk));
        } catch {
          closed = true;
        }
      } else if (msg.type === 'END' && streamController) {
        closed = true;
        try {
          streamController.close();
        } catch {
          // ignore already closed
        }
        activeDownloads.delete(data.downloadId);
      } else if (msg.type === 'ABORT' && streamController) {
        closed = true;
        try {
          streamController.error(new Error(msg.reason || 'Transfer aborted'));
        } catch {
          // ignore
        }
        activeDownloads.delete(data.downloadId);
      }
    };

    activeDownloads.set(data.downloadId, {
      stream,
      filename: data.filename || 'download.bin',
      size: data.size || 0,
      mimeType: data.mimeType || 'application/octet-stream',
    });
  }
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // Never intercept cross-origin or Socket.io signaling traffic
  if (url.origin !== self.location.origin || url.pathname.startsWith('/socket.io')) {
    return;
  }

  // 1. Android Web Share Target POST handler
  if (url.pathname === '/_aether_share_target' && event.request.method === 'POST') {
    event.respondWith(
      (async () => {
        try {
          const formData = await event.request.formData();
          const entries = formData.getAll('shared_files');
          const files = entries.filter((item) => item instanceof File && item.size > 0);
          pendingSharedFiles = files;
        } catch {
          pendingSharedFiles = [];
        }
        return Response.redirect('/?shared=1', 303);
      })()
    );
    return;
  }

  // 2. Streaming download interceptor
  if (url.pathname.startsWith('/_aether_stream/')) {
    const parts = url.pathname.slice('/_aether_stream/'.length).split('/');
    const downloadId = parts[0];
    const entry = activeDownloads.get(downloadId);

    if (!entry) {
      event.respondWith(new Response('Download stream not found or expired.', { status: 404 }));
      return;
    }

    activeDownloads.delete(downloadId);

    const safeAscii = entry.filename.replace(/[^\x20-\x7E]/g, '_').replace(/["\\]/g, '_');
    const encodedName = encodeURIComponent(entry.filename);

    const headers = new Headers({
      'Content-Type': entry.mimeType || 'application/octet-stream',
      'Content-Disposition': `attachment; filename="${safeAscii}"; filename*=UTF-8''${encodedName}`,
      'Cache-Control': 'no-store, no-cache, must-revalidate',
      'X-Content-Type-Options': 'nosniff',
    });

    if (entry.size > 0) {
      headers.set('Content-Length', String(entry.size));
    }

    event.respondWith(new Response(entry.stream, { status: 200, headers }));
    return;
  }

  // 3. Network-first navigation / shell fallback for PWA installability
  if (event.request.mode === 'navigate') {
    event.respondWith(
      fetch(event.request).catch(async () => {
        const cached = await caches.match('/');
        return cached || Response.error();
      })
    );
  }
});
