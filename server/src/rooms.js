import crypto from 'node:crypto';

const ROOM_PREFIX = 'AETH';
const STALE_ROOM_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours

export class RoomManager {
  constructor() {
    /** @type {Map<string, { code: string, hostId: string, peers: Set<string>, createdAt: number, lastActivityAt: number }>} */
    this.rooms = new Map();
    /** @type {Map<string, string>} */
    this.socketToRoom = new Map();
  }

  /**
   * Generate a unique, human-readable room code (e.g. AETH-4928).
   */
  generateRoomCode() {
    for (let attempt = 0; attempt < 40; attempt += 1) {
      const num = crypto.randomInt(1000, 10000);
      const code = `${ROOM_PREFIX}-${num}`;
      if (!this.rooms.has(code)) {
        return code;
      }
    }
    const suffix = crypto.randomBytes(3).toString('hex').toUpperCase();
    return `${ROOM_PREFIX}-${suffix}`;
  }

  /**
   * Normalize room codes or pasted share URLs into uppercase AETH-XXXX format.
   * @param {string} raw
   */
  normalizeCode(raw) {
    if (typeof raw !== 'string') return '';
    const trimmed = raw.trim();
    const match = trimmed.match(/AETH-[A-Z0-9]{4,8}/i);
    if (match) {
      return match[0].toUpperCase();
    }
    if (/^\d{4}$/.test(trimmed)) {
      return `${ROOM_PREFIX}-${trimmed}`;
    }
    return trimmed.toUpperCase();
  }

  /**
   * Create a new room owned by hostId.
   * @param {string} hostId
   */
  createRoom(hostId) {
    const existingCode = this.socketToRoom.get(hostId);
    if (existingCode) {
      this.closeRoomByHost(hostId);
    }

    const code = this.generateRoomCode();
    const now = Date.now();
    const room = {
      code,
      hostId,
      peers: new Set(),
      createdAt: now,
      lastActivityAt: now,
    };

    this.rooms.set(code, room);
    this.socketToRoom.set(hostId, code);
    return room;
  }

  /**
   * Join an existing room as a receiver peer.
   * @param {string} rawCode
   * @param {string} peerId
   */
  joinRoom(rawCode, peerId) {
    const code = this.normalizeCode(rawCode);
    const room = this.rooms.get(code);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the code or ask the host if the server is still active.' };
    }
    if (room.hostId === peerId) {
      return { ok: false, error: 'You are already hosting this room.' };
    }

    const prevCode = this.socketToRoom.get(peerId);
    if (prevCode && prevCode !== code) {
      this.leaveRoom(peerId);
    }

    room.peers.add(peerId);
    room.lastActivityAt = Date.now();
    this.socketToRoom.set(peerId, code);

    return {
      ok: true,
      room,
      peerCount: room.peers.size,
    };
  }

  /**
   * Close a room if the given socket is its host.
   * @param {string} hostId
   */
  closeRoomByHost(hostId) {
    const code = this.socketToRoom.get(hostId);
    if (!code) return null;

    const room = this.rooms.get(code);
    if (!room || room.hostId !== hostId) return null;

    const peerIds = Array.from(room.peers);
    for (const peerId of peerIds) {
      this.socketToRoom.delete(peerId);
    }
    this.socketToRoom.delete(hostId);
    this.rooms.delete(code);

    return { code, peerIds };
  }

  /**
   * Remove a receiver peer from its room.
   * @param {string} peerId
   */
  leaveRoom(peerId) {
    const code = this.socketToRoom.get(peerId);
    if (!code) return null;

    const room = this.rooms.get(code);
    this.socketToRoom.delete(peerId);

    if (!room) return null;
    if (room.hostId === peerId) {
      return null;
    }

    room.peers.delete(peerId);
    room.lastActivityAt = Date.now();
    return {
      code,
      hostId: room.hostId,
      peerCount: room.peers.size,
    };
  }

  /**
   * Verify two sockets belong to the same active room so signaling cannot be spoofed across rooms.
   * @param {string} senderId
   * @param {string} targetId
   */
  canSignal(senderId, targetId) {
    const senderRoom = this.socketToRoom.get(senderId);
    const targetRoom = this.socketToRoom.get(targetId);
    if (!senderRoom || senderRoom !== targetRoom) return false;
    const room = this.rooms.get(senderRoom);
    if (!room) return false;
    room.lastActivityAt = Date.now();
    return room.hostId === senderId || room.hostId === targetId;
  }

  /**
   * Remove rooms that have been idle longer than TTL.
   */
  pruneStaleRooms() {
    const cutoff = Date.now() - STALE_ROOM_TTL_MS;
    const expired = [];
    for (const [code, room] of this.rooms.entries()) {
      if (room.lastActivityAt < cutoff) {
        expired.push({ code, hostId: room.hostId, peerIds: Array.from(room.peers) });
        this.socketToRoom.delete(room.hostId);
        for (const peerId of room.peers) {
          this.socketToRoom.delete(peerId);
        }
        this.rooms.delete(code);
      }
    }
    return expired;
  }
}
