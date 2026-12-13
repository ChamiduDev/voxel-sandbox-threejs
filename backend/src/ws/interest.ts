import { BlockChange, LiveEntityState, LivePlayerState } from '../types.js';

export function isWithinRadius(
  ax: number,
  ay: number,
  az: number,
  bx: number,
  by: number,
  bz: number,
  radius: number
): boolean {
  const dx = ax - bx;
  const dy = ay - by;
  const dz = az - bz;
  return dx * dx + dy * dy + dz * dz <= radius * radius;
}

export interface FilteredTickPayload {
  players: LivePlayerState[];
  entities: LiveEntityState[];
  blockChanges: BlockChange[];
}

export function filterTickForPlayer(
  viewer: LivePlayerState,
  allPlayers: Iterable<LivePlayerState>,
  allEntities: Iterable<LiveEntityState>,
  pendingBlockChanges: readonly BlockChange[],
  radius: number
): FilteredTickPayload {
  const players: LivePlayerState[] = [];
  for (const p of allPlayers) {
    if (p.id === viewer.id) continue;
    if (isWithinRadius(viewer.x, viewer.y, viewer.z, p.x, p.y, p.z, radius)) {
      players.push(p);
    }
  }

  const entities: LiveEntityState[] = [];
  for (const e of allEntities) {
    if (isWithinRadius(viewer.x, viewer.y, viewer.z, e.x, e.y, e.z, radius)) {
      entities.push(e);
    }
  }

  const blockChanges: BlockChange[] = [];
  for (const b of pendingBlockChanges) {
    // Center of voxel block (b.x + 0.5, b.y + 0.5, b.z + 0.5)
    if (isWithinRadius(viewer.x, viewer.y, viewer.z, b.x + 0.5, b.y + 0.5, b.z + 0.5, radius)) {
      blockChanges.push(b);
    }
  }

  return { players, entities, blockChanges };
}
