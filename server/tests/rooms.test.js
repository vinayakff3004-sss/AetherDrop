import test from 'node:test';
import assert from 'node:assert/strict';
import { RoomManager } from '../src/rooms.js';

test('RoomManager creates human-readable AETH-XXXX codes and normalizes input', () => {
  const manager = new RoomManager();
  const room = manager.createRoom('host-1');

  assert.match(room.code, /^AETH-\d{4}$/);
  assert.equal(manager.normalizeCode(`https://aetherdrop.app/room/${room.code.toLowerCase()}`), room.code);
  assert.equal(manager.normalizeCode(room.code.slice(5)), room.code);
});

test('RoomManager validates joining, signaling permissions, and host close cleanup', () => {
  const manager = new RoomManager();
  const room = manager.createRoom('host-1');

  const invalid = manager.joinRoom('AETH-0000', 'peer-1');
  assert.equal(invalid.ok, false);

  const joined = manager.joinRoom(room.code, 'peer-1');
  assert.equal(joined.ok, true);
  assert.equal(joined.peerCount, 1);

  assert.equal(manager.canSignal('host-1', 'peer-1'), true);
  assert.equal(manager.canSignal('peer-1', 'host-1'), true);
  assert.equal(manager.canSignal('peer-1', 'intruder'), false);

  const closed = manager.closeRoomByHost('host-1');
  assert.deepEqual(closed, { code: room.code, peerIds: ['peer-1'] });
  assert.equal(manager.rooms.has(room.code), false);
  assert.equal(manager.canSignal('host-1', 'peer-1'), false);
});
