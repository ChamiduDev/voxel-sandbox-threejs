import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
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

describe('MapRoom player death & disposable corpse', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00.000Z'));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('hides dead player from tick.players, spawns a 5s corpse, and restores player on respawn', () => {
    const room = new MapRoom('test-map', 20, 128);
    // Avoid disk/DB I/O by seeding minimal internal state for broadcastTick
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

    const p1 = createMockWs();
    const p2 = createMockWs();

    room.addClient(p1.ws, 'p1', 'Alice', {
      skinColor: '#f1c27d',
      shirtColor: '#3b82f6',
      pantsColor: '#1e293b',
      hairColor: '#111827',
      bodyScale: 1,
    });
    room.addClient(p2.ws, 'p2', 'Bob', null);

    // Move both players to the same area
    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 100, y: 40, z: 100, hp: 20, maxHp: 20, dead: false }));
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 102, y: 40, z: 100, hp: 20, maxHp: 20, dead: false }));

    const broadcast = () => (room as unknown as { broadcastTick: () => void }).broadcastTick();

    broadcast();
    const lastTickBeforeDeath = p2.sent.at(-1) as { players: Array<{ id: string }>; corpses: Array<unknown> };
    expect(lastTickBeforeDeath.players.map((p) => p.id)).toEqual(['p1']);
    expect(lastTickBeforeDeath.corpses).toEqual([]);

    // p1 dies
    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 100, y: 40, z: 100, yaw: 1.2, hp: 0, maxHp: 20, dead: true }));
    broadcast();

    const tickOnDeath = p2.sent.at(-1) as {
      players: Array<{ id: string }>;
      corpses: Array<{ id: string; x: number; y: number; z: number; yaw: number; remainingMs: number }>;
    };
    expect(tickOnDeath.players).toEqual([]);
    expect(tickOnDeath.corpses).toHaveLength(1);
    expect(tickOnDeath.corpses[0]).toMatchObject({
      x: 100,
      y: 40,
      z: 100,
      yaw: 1.2,
      remainingMs: 5000,
    });

    // Attacking dead player should do nothing
    const p1MsgCountBeforeAttack = p1.sent.length;
    room.handleMessage('p2', JSON.stringify({ type: 'attack_player', targetPlayerId: 'p1', damage: 5 }));
    expect(p1.sent.length).toBe(p1MsgCountBeforeAttack);

    // p1 clicks respawn 1s later -> p1 reappears as a live player, corpse remains until 5s TTL
    vi.advanceTimersByTime(1000);
    room.handleMessage('p1', JSON.stringify({ type: 'player_state', x: 150, y: 42, z: 150, hp: 20, maxHp: 20, dead: false }));
    room.handleMessage('p2', JSON.stringify({ type: 'player_state', x: 148, y: 42, z: 150, hp: 20, maxHp: 20, dead: false }));
    broadcast();

    const tickAfterRespawn = p2.sent.at(-1) as { players: Array<{ id: string }>; corpses: Array<unknown> };
    expect(tickAfterRespawn.players.map((p) => p.id)).toEqual(['p1']);
    expect(tickAfterRespawn.corpses).toHaveLength(1);

    // After 5s total, corpse expires and is disposed
    vi.advanceTimersByTime(4000);
    broadcast();
    const tickAfterExpiry = p2.sent.at(-1) as { corpses: Array<unknown> };
    expect(tickAfterExpiry.corpses).toEqual([]);
  });
});
