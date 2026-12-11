import { describe, it, expect } from 'vitest';
import { filterTickForPlayer, isWithinRadius } from './interest.js';
import { BlockChange, LiveEntityState, LivePlayerState } from '../types.js';

function makePlayer(id: string, x: number, y: number, z: number): LivePlayerState {
  return {
    id,
    displayName: id,
    characterConfig: null,
    x,
    y,
    z,
    yaw: 0,
    pitch: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    hp: 20,
    maxHp: 20,
    heldItem: 0,
    godMode: false,
    seq: 1,
    updatedAt: 0,
  };
}

describe('interest radius filtering', () => {
  it('computes Euclidean radius accurately', () => {
    expect(isWithinRadius(0, 0, 0, 3, 4, 0, 5)).toBe(true);
    expect(isWithinRadius(0, 0, 0, 3, 4, 1, 5)).toBe(false);
  });

  it('filters players, entities, and blockChanges by viewer radius and excludes self', () => {
    const viewer = makePlayer('p1', 10, 10, 10);
    const nearPlayer = makePlayer('p2', 20, 10, 10); // dist = 10
    const farPlayer = makePlayer('p3', 50, 10, 10); // dist = 40

    const entities: LiveEntityState[] = [
      { id: 'e1', kind: 'pig', x: 15, y: 10, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0, hp: 10, maxHp: 10 },
      { id: 'e2', kind: 'zombie', x: 45, y: 10, z: 10, yaw: 0, vx: 0, vy: 0, vz: 0, hp: 20, maxHp: 20 },
    ];

    const blockChanges: BlockChange[] = [
      { x: 12, y: 10, z: 10, type: 1, playerId: 'p2', timestamp: 1 },
      { x: 42, y: 10, z: 10, type: 2, playerId: 'p3', timestamp: 1 },
    ];

    const filtered = filterTickForPlayer(
      viewer,
      [viewer, nearPlayer, farPlayer],
      entities,
      blockChanges,
      20
    );

    expect(filtered.players.map((p) => p.id)).toEqual(['p2']);
    expect(filtered.entities.map((e) => e.id)).toEqual(['e1']);
    expect(filtered.blockChanges).toHaveLength(1);
    expect(filtered.blockChanges[0].x).toBe(12);
  });
});
