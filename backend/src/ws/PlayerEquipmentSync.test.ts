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

function createTestRoom() {
  const room = new MapRoom('test-map', 20, 128);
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

describe('MapRoom player equipment and torch sync', () => {
  it('syncs string heldItem IDs, numeric block IDs, null, and leftHandTorch to nearby players', () => {
    const room = createTestRoom();
    const p1 = createMockWs();
    const p2 = createMockWs();

    room.addClient(p1.ws, 'p1', 'Alice', null);
    room.addClient(p2.ws, 'p2', 'Bob', null);

    const broadcast = () => (room as unknown as { broadcastTick: () => void }).broadcastTick();

    room.handleMessage(
      'p1',
      JSON.stringify({
        type: 'player_state',
        x: 10,
        y: 40,
        z: 10,
        hp: 20,
        maxHp: 20,
        heldItem: 'torch',
        leftHandTorch: true,
      })
    );
    room.handleMessage(
      'p2',
      JSON.stringify({ type: 'player_state', x: 12, y: 40, z: 10, hp: 20, maxHp: 20 })
    );

    broadcast();
    let tickForBob = p2.sent.at(-1) as {
      players: Array<{ id: string; heldItem: unknown; leftHandTorch: boolean }>;
    };
    expect(tickForBob.players).toHaveLength(1);
    expect(tickForBob.players[0]).toMatchObject({
      id: 'p1',
      heldItem: 'torch',
      leftHandTorch: true,
    });

    // Switch to a tool and turn off left-hand torch
    room.handleMessage(
      'p1',
      JSON.stringify({
        type: 'player_state',
        heldItem: 'stone_pickaxe',
        leftHandTorch: false,
      })
    );
    broadcast();
    tickForBob = p2.sent.at(-1) as {
      players: Array<{ id: string; heldItem: unknown; leftHandTorch: boolean }>;
    };
    expect(tickForBob.players[0]).toMatchObject({
      id: 'p1',
      heldItem: 'stone_pickaxe',
      leftHandTorch: false,
    });

    // Switch to numeric block ID, then null, and ignore invalid values
    room.handleMessage('p1', JSON.stringify({ type: 'player_state', heldItem: 4 }));
    broadcast();
    tickForBob = p2.sent.at(-1) as {
      players: Array<{ id: string; heldItem: unknown; leftHandTorch: boolean }>;
    };
    expect(tickForBob.players[0].heldItem).toBe(4);

    room.handleMessage('p1', JSON.stringify({ type: 'player_state', heldItem: '' }));
    broadcast();
    tickForBob = p2.sent.at(-1) as {
      players: Array<{ id: string; heldItem: unknown; leftHandTorch: boolean }>;
    };
    expect(tickForBob.players[0].heldItem).toBe(4);

    room.handleMessage('p1', JSON.stringify({ type: 'player_state', heldItem: null }));
    broadcast();
    tickForBob = p2.sent.at(-1) as {
      players: Array<{ id: string; heldItem: unknown; leftHandTorch: boolean }>;
    };
    expect(tickForBob.players[0].heldItem).toBeNull();
  });
});
