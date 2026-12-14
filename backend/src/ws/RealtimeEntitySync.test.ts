import { describe, it, expect, vi } from 'vitest';
import { WebSocket } from 'ws';
import { MapRoom } from './MapRoom.js';

function createMockWs() {
  const sent: Array<Record<string, unknown>> = [];
  const ws = {
    readyState: WebSocket.OPEN,
    send: vi.fn((data: string) => {
      sent.push(JSON.parse(data) as Record<string, unknown>);
    }),
    close: vi.fn(),
  } as unknown as WebSocket;
  return { ws, sent };
}

function createTestRoom(interestRadius = 128) {
  const room = new MapRoom('test-map', 20, interestRadius);
  (room as unknown as {
    terrain: { isSolidBlock: () => boolean };
    simulator: {
      ensureWildlifeNear: () => boolean;
      simulate: () => { playerDamages: []; drops: []; dirty: boolean };
    };
  }).terrain = { isSolidBlock: () => false };
  (room as unknown as {
    simulator: {
      ensureWildlifeNear: () => boolean;
      simulate: () => { playerDamages: []; drops: []; dirty: boolean };
    };
  }).simulator = {
    ensureWildlifeNear: () => false,
    simulate: () => ({ playerDamages: [], drops: [], dirty: false }),
  };
  return room;
}

describe('MapRoom real-time torch and drop sync', () => {
  it('syncs placed and removed torches immediately and when a player walks into interest radius', () => {
    const room = createTestRoom(50);
    const p1 = createMockWs();
    const p2 = createMockWs();

    room.addClient(p1.ws, 'p1', 'Alice', null, 'owner');
    room.addClient(p2.ws, 'p2', 'Bob', null, 'general');

    expect(p1.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'owner', infiniteResources: true });
    expect(p2.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'general', infiniteResources: false });

    const broadcast = () => (room as unknown as { broadcastTick: () => void }).broadcastTick();

    // Alice is at (10, 40, 10), Bob is far away at (200, 40, 10)
    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 10, y: 40, z: 10, hp: 20, maxHp: 20 }));
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 200, y: 40, z: 10, hp: 20, maxHp: 20 }));
    broadcast();

    // Alice places a torch while Bob is out of range
    room.handleMessage(
      'p1',
      JSON.stringify({ type: 'torch_change', x: 12, y: 40, z: 10, nx: 0, ny: 1, nz: 0, action: 'add' })
    );
    broadcast();

    let tickForBob = p2.sent.at(-1) as { torchChanges: Array<Record<string, unknown>> };
    expect(tickForBob.torchChanges).toHaveLength(0);

    // Bob walks into range of Alice's torch on a later tick
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 20, y: 40, z: 10, hp: 20, maxHp: 20 }));
    broadcast();

    tickForBob = p2.sent.at(-1) as { torchChanges: Array<Record<string, unknown>> };
    expect(tickForBob.torchChanges).toHaveLength(1);
    expect(tickForBob.torchChanges[0]).toMatchObject({
      x: 12,
      y: 40,
      z: 10,
      nx: 0,
      ny: 1,
      nz: 0,
      action: 'add',
    });

    // Next tick: no redundant torchChanges
    broadcast();
    tickForBob = p2.sent.at(-1) as { torchChanges: Array<Record<string, unknown>> };
    expect(tickForBob.torchChanges).toHaveLength(0);

    // Alice removes the torch while Bob is nearby
    room.handleMessage('p1', JSON.stringify({ type: 'torch_change', x: 12, y: 40, z: 10, action: 'remove' }));
    broadcast();

    tickForBob = p2.sent.at(-1) as { torchChanges: Array<Record<string, unknown>> };
    expect(tickForBob.torchChanges).toHaveLength(1);
    expect(tickForBob.torchChanges[0]).toMatchObject({ x: 12, y: 40, z: 10, action: 'remove' });
  });

  it('syncs drop spawn and drop pickup via per-client knownDrops', () => {
    const room = createTestRoom(50);
    const p1 = createMockWs();
    const p2 = createMockWs();

    room.addClient(p1.ws, 'p1', 'Alice', null, 'owner');
    room.addClient(p2.ws, 'p2', 'Bob', null, 'general');

    expect(p1.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'owner', infiniteResources: true });
    expect(p2.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'general', infiniteResources: false });

    const broadcast = () => (room as unknown as { broadcastTick: () => void }).broadcastTick();

    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 10, y: 40, z: 10, hp: 20, maxHp: 20 }));
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 15, y: 40, z: 10, hp: 20, maxHp: 20 }));
    broadcast();

    room.handleMessage(
      'p1',
      JSON.stringify({ type: 'drop_spawn', id: 'drop-1', itemType: 3, count: 1, x: 11, y: 40, z: 10 })
    );
    broadcast();

    let tickForBob = p2.sent.at(-1) as {
      drops: Array<{ id: string }>;
      removedDropIds: string[];
    };
    expect(tickForBob.drops).toHaveLength(1);
    expect(tickForBob.drops[0].id).toBe('drop-1');
    expect(tickForBob.removedDropIds).toHaveLength(0);

    // Second tick should not re-send the same drop
    broadcast();
    tickForBob = p2.sent.at(-1) as { drops: Array<{ id: string }>; removedDropIds: string[] };
    expect(tickForBob.drops).toHaveLength(0);

    // Alice picks up the drop
    room.handleMessage('p1', JSON.stringify({ type: 'drop_pickup', id: 'drop-1' }));
    broadcast();

    tickForBob = p2.sent.at(-1) as { drops: Array<{ id: string }>; removedDropIds: string[] };
    expect(tickForBob.removedDropIds).toEqual(['drop-1']);
  });

  it('preserves string itemType on drops and syncs door lock/unlock permissions', () => {
    const room = createTestRoom(50);
    const p1 = createMockWs();
    const p2 = createMockWs();

    room.addClient(p1.ws, 'p1', 'Alice', null, 'owner');
    room.addClient(p2.ws, 'p2', 'Bob', null, 'general');

    expect(p1.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'owner', infiniteResources: true });
    expect(p2.sent[0]).toMatchObject({ type: 'welcome', playerRole: 'general', infiniteResources: false });

    const broadcast = () => (room as unknown as { broadcastTick: () => void }).broadcastTick();

    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 10, y: 40, z: 10, hp: 20, maxHp: 20 }));
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 12, y: 40, z: 10, hp: 20, maxHp: 20 }));
    broadcast();

    // String itemType (e.g. 'torch') is preserved on drop_spawn
    room.handleMessage(
      'p1',
      JSON.stringify({ type: 'drop_spawn', id: 'drop-torch', itemType: 'torch', count: 3, x: 11, y: 40, z: 10 })
    );
    broadcast();
    const dropTick = p2.sent.at(-1) as { drops: Array<{ id: string; type: unknown; count: number }> };
    expect(dropTick.drops[0]).toMatchObject({ id: 'drop-torch', type: 'torch', count: 3 });

    // Alice places a door (23 = DOOR_BOTTOM, 24 = DOOR_TOP) -> locked by default
    room.handleMessage('p1', JSON.stringify({ type: 'block_change', x: 11, y: 40, z: 11, blockType: 23 }));
    room.handleMessage('p1', JSON.stringify({ type: 'block_change', x: 11, y: 41, z: 11, blockType: 24 }));
    broadcast();

    // Bob tries to open locked door -> reverted
    room.handleMessage('p2', JSON.stringify({ type: 'block_change', x: 11, y: 40, z: 11, blockType: 25 }));
    expect(p2.sent.at(-1)).toMatchObject({ type: 'block_revert', x: 11, y: 40, z: 11, blockType: 23 });

    // Alice unlocks the door -> Bob receives doorLockChanges and can open it
    room.handleMessage('p1', JSON.stringify({ type: 'door_lock', x: 11, y: 40, z: 11, locked: false }));
    broadcast();
    const lockTick = p2.sent.at(-1) as { doorLockChanges: Array<{ x: number; y: number; z: number; locked: boolean }> };
    expect(lockTick.doorLockChanges).toHaveLength(1);
    expect(lockTick.doorLockChanges[0]).toMatchObject({ x: 11, y: 40, z: 11, locked: false });

    // Bob opens the unlocked door -> allowed (no block_revert), Alice receives blockChange
    room.handleMessage('p2', JSON.stringify({ type: 'block_change', x: 11, y: 40, z: 11, blockType: 25 }));
    broadcast();
    const openTick = p1.sent.at(-1) as { blockChanges: Array<{ x: number; y: number; z: number; type: number }> };
    expect(openTick.blockChanges).toEqual(
      expect.arrayContaining([expect.objectContaining({ x: 11, y: 40, z: 11, type: 25 })])
    );

    // Alice places a 4x3x1 Bed Telepad and shares it with Bob
    room.handleMessage('p1', JSON.stringify({ type: 'block_change', x: 20, y: 40, z: 20, blockType: 31 }));
    room.handleMessage(
      'p1',
      JSON.stringify({
        type: 'bed_upsert',
        bed: {
          id: '20,40,20',
          x: 20,
          y: 40,
          z: 20,
          spawnX: 21,
          spawnY: 41,
          spawnZ: 21,
          name: 'Home Base',
          originalOwnerId: 'p1',
          originalOwnerName: 'Alice',
          owners: ['p1', 'p2'],
          cells: [[20, 40, 20]],
        },
      })
    );
    expect(p2.sent.at(-1)).toMatchObject({
      type: 'bed_upsert',
      bed: { id: '20,40,20', name: 'Home Base', originalOwnerId: 'p1', owners: ['p1', 'p2'] },
    });

    // Even though Bob is an allowed owner, only Alice (original owner) can destroy the bed block
    room.handleMessage('p2', JSON.stringify({ type: 'block_change', x: 20, y: 40, z: 20, blockType: 0 }));
    expect(p2.sent.at(-1)).toMatchObject({ type: 'block_revert', x: 20, y: 40, z: 20, blockType: 31 });

    // Alice destroys the bed
    room.handleMessage('p1', JSON.stringify({ type: 'block_change', x: 20, y: 40, z: 20, blockType: 0 }));
    room.handleMessage('p1', JSON.stringify({ type: 'bed_delete', bedId: '20,40,20' }));
    expect(p2.sent.at(-1)).toMatchObject({ type: 'bed_delete', bedId: '20,40,20' });
  });
});
