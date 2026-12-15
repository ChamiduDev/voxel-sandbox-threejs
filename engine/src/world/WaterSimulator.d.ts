export const WATER_FLOOR_Y: number;
export const MAX_VERTICAL_DROP: number;
export const DROP_SEARCH_RADIUS: number;
export const FLAT_FLOW_DIST: number;
export const BASIN_CAP: number;
export const DRAIN_SCAN_CAP: number;

export interface WaterAdapter {
  minY: number;
  maxY: number;
  getBlock: (x: number, y: number, z: number) => number;
  setBlock: (x: number, y: number, z: number, type: number) => void;
  isNaturalWater?: (x: number, y: number, z: number) => boolean;
}

export function isWaterBlock(type: number): boolean;
export function isWaterPassable(type: number): boolean;

export class WaterSimulator {
  readonly hasPendingWork: boolean;
  clear(): void;
  enqueueFlow(x: number, y: number, z: number, dist?: number, sourceY?: number, rising?: boolean): void;
  enqueueFlowCell(x: number, y: number, z: number, spread?: number, sourceY?: number, rising?: boolean): void;
  enqueueDrain(x: number, y: number, z: number): void;
  onBlockChanged(adapter: WaterAdapter, x: number, y: number, z: number, newType: number): void;
  step(adapter: WaterAdapter, maxFlowOps?: number, maxDrainOps?: number): void;
}
