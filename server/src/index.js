import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import { Server } from 'socket.io';
import { RoomManager } from './rooms.js';

const DEFAULT_PORT = 45678;

function parseCorsOrigin(raw) {
  if (!raw || raw.trim() === '*') return '*';
  const list = raw
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  return list.length === 1 ? list[0] : list;
}

export function getLanIpv4Address() {
  const interfaces = os.networkInterfaces();
  const candidates = [];

  for (const [name, list] of Object.entries(interfaces)) {
    if (!list) continue;
    for (const iface of list) {
      if (iface.family === 'IPv4' && !iface.internal) {
        const lower = name.toLowerCase();
        const score =
          lower.includes('wi-fi') || lower.includes('wifi') || lower.includes('wlan')
            ? 3
            : lower.includes('ethernet')
              ? 2
              : lower.includes('vethernet') || lower.includes('wsl') || lower.includes('docker')
                ? 0
                : 1;
        candidates.push({ address: iface.address, score });
      }
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || null;
}

function buildIceServers() {
  /** @type {Array<{ urls: string | string[], username?: string, credential?: string }>} */
  const iceServers = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  const turnUrlsRaw = process.env.TURN_URLS;
  if (turnUrlsRaw && turnUrlsRaw.trim()) {
    const urls = turnUrlsRaw
      .split(',')
      .map((u) => u.trim())
      .filter(Boolean);

    if (urls.length > 0) {
      const turnEntry = { urls };
      if (process.env.TURN_USERNAME) {
        turnEntry.username = process.env.TURN_USERNAME;
      }
      if (process.env.TURN_CREDENTIAL) {
        turnEntry.credential = process.env.TURN_CREDENTIAL;
      }
      iceServers.push(turnEntry);
    }
  }

  return iceServers;
}

/**
 * Starts the AetherDrop signaling server (and optionally serves the built client UI).
 * @param {{ port?: number, host?: string, staticDir?: string }} [options]
 */
export function startSignalingServer(options = {}) {
  const port = Number(options.port ?? process.env.PORT ?? DEFAULT_PORT);
  const host = options.host || '0.0.0.0';
  const corsOrigin = parseCorsOrigin(process.env.CORS_ORIGIN || '*');

  const currentDir =
    typeof __dirname !== 'undefined'
      ? __dirname
      : path.dirname(fileURLToPath(import.meta.url));
  const defaultStaticDir = path.resolve(currentDir, '../../client/dist');
  const staticDir =
    options.staticDir !== undefined
      ? options.staticDir
      : fs.existsSync(defaultStaticDir)
        ? defaultStaticDir
        : '';

  const app = express();
  app.use(cors({ origin: corsOrigin, credentials: true }));
  app.use(express.json({ limit: '64kb' }));

  const roomManager = new RoomManager();

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'aetherdrop-signaling',
      port,
      activeRooms: roomManager.rooms.size,
      uptimeSeconds: Math.floor(process.uptime()),
    });
  });

  app.get('/api/ice-servers', (_req, res) => {
    res.json({ iceServers: buildIceServers() });
  });

  app.get('/api/server-info', (_req, res) => {
    const lanIp = getLanIpv4Address();
    res.json({
      port,
      lanIp,
      lanOrigin: lanIp ? `http://${lanIp}:${port}` : null,
    });
  });

  if (staticDir && fs.existsSync(staticDir)) {
    app.use(express.static(staticDir));
    app.get('*', (req, res, next) => {
      if (
        req.path.startsWith('/socket.io') ||
        req.path.startsWith('/api/') ||
        req.path === '/health'
      ) {
        return next();
      }
      return res.sendFile(path.join(staticDir, 'index.html'));
    });
  }

  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
      credentials: true,
    },
    transports: ['websocket', 'polling'],
    pingInterval: 20000,
    pingTimeout: 25000,
  });

  io.on('connection', (socket) => {
    socket.on('create-room', (ack) => {
      const room = roomManager.createRoom(socket.id);
      socket.join(room.code);
      const payload = {
        ok: true,
        roomCode: room.code,
        peerCount: 0,
        iceServers: buildIceServers(),
      };
      if (typeof ack === 'function') ack(payload);
    });

    socket.on('join-room', (data, ack) => {
      const rawCode = data?.roomCode ?? '';
      const result = roomManager.joinRoom(rawCode, socket.id);

      if (!result.ok) {
        if (typeof ack === 'function') ack({ ok: false, error: result.error });
        return;
      }

      const { room, peerCount } = result;
      socket.join(room.code);

      io.to(room.hostId).emit('peer-joined', {
        peerId: socket.id,
        peerCount,
      });

      io.to(room.code).emit('peer-count', { peerCount });

      if (typeof ack === 'function') {
        ack({
          ok: true,
          roomCode: room.code,
          hostId: room.hostId,
          peerCount,
          iceServers: buildIceServers(),
        });
      }
    });

    socket.on('close-room', (ack) => {
      const closed = roomManager.closeRoomByHost(socket.id);
      if (closed) {
        io.to(closed.code).emit('room-closed', {
          roomCode: closed.code,
          reason: 'Host closed the server.',
        });
        io.in(closed.code).socketsLeave(closed.code);
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('leave-room', (ack) => {
      const left = roomManager.leaveRoom(socket.id);
      if (left) {
        socket.leave(left.code);
        io.to(left.hostId).emit('peer-left', {
          peerId: socket.id,
          peerCount: left.peerCount,
        });
        io.to(left.code).emit('peer-count', { peerCount: left.peerCount });
      }
      if (typeof ack === 'function') ack({ ok: true });
    });

    socket.on('webrtc-offer', ({ targetPeerId, sdp }) => {
      if (!targetPeerId || !sdp) return;
      if (!roomManager.canSignal(socket.id, targetPeerId)) return;
      io.to(targetPeerId).emit('webrtc-offer', {
        fromPeerId: socket.id,
        sdp,
      });
    });

    socket.on('webrtc-answer', ({ targetPeerId, sdp }) => {
      if (!targetPeerId || !sdp) return;
      if (!roomManager.canSignal(socket.id, targetPeerId)) return;
      io.to(targetPeerId).emit('webrtc-answer', {
        fromPeerId: socket.id,
        sdp,
      });
    });

    socket.on('webrtc-ice-candidate', ({ targetPeerId, candidate }) => {
      if (!targetPeerId || !candidate) return;
      if (!roomManager.canSignal(socket.id, targetPeerId)) return;
      io.to(targetPeerId).emit('webrtc-ice-candidate', {
        fromPeerId: socket.id,
        candidate,
      });
    });

    socket.on('disconnect', () => {
      const closed = roomManager.closeRoomByHost(socket.id);
      if (closed) {
        io.to(closed.code).emit('room-closed', {
          roomCode: closed.code,
          reason: 'Host disconnected.',
        });
        io.in(closed.code).socketsLeave(closed.code);
        return;
      }

      const left = roomManager.leaveRoom(socket.id);
      if (left) {
        io.to(left.hostId).emit('peer-left', {
          peerId: socket.id,
          peerCount: left.peerCount,
        });
        io.to(left.code).emit('peer-count', { peerCount: left.peerCount });
      }
    });
  });

  const pruneTimer = setInterval(() => {
    const expired = roomManager.pruneStaleRooms();
    for (const room of expired) {
      io.to(room.code).emit('room-closed', {
        roomCode: room.code,
        reason: 'Room expired due to inactivity.',
      });
      io.in(room.code).socketsLeave(room.code);
    }
  }, 5 * 60 * 1000);
  pruneTimer.unref();

  return new Promise((resolve, reject) => {
    httpServer.once('error', reject);
    httpServer.listen(port, host, () => {
      const lanIp = getLanIpv4Address();
      console.log(`AetherDrop server listening on http://localhost:${port}`);
      if (lanIp) {
        console.log(`LAN access for mobile: http://${lanIp}:${port}`);
      }
      resolve({
        port,
        lanIp,
        httpServer,
        io,
        close: () =>
          new Promise((done) => {
            clearInterval(pruneTimer);
            io.close(() => httpServer.close(() => done()));
          }),
      });
    });
  });
}

// Auto-start when invoked directly (e.g. `node src/index.js`)
const currentEntryFile =
  typeof __filename !== 'undefined' ? __filename : fileURLToPath(import.meta.url);
const isDirectRun =
  process.argv[1] && path.resolve(process.argv[1]) === currentEntryFile;

if (isDirectRun) {
  startSignalingServer().catch((err) => {
    console.error('Failed to start AetherDrop server:', err);
    process.exit(1);
  });
}
