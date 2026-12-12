export interface TerrainLike {
  getBlock(x: number, y: number, z: number): number;
  isSolid(x: number, y: number, z: number): boolean;
  isWater(x: number, y: number, z: number): boolean;
  isLeaves(type: number): boolean;
}

export function findNextStepAStar(
  terrain: TerrainLike,
  startX: number,
  startY: number,
  startZ: number,
  goalX: number,
  goalZ: number,
  maxNodes?: number
): { x: number; z: number } | null;
