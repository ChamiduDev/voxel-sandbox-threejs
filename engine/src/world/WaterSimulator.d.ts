export const MAX_WATER_SPREAD: number;
export const MAX_SUPPORT_SCAN: number;

export interface WaterAdapter {
  minY: number;
  maxY: number;
  getBlock: (x: number, y: number, z: number) => number;
  setBlock: (x: number, y: number, z: number, type: number) => void;
  isNaturalWater?: (x: number, y: number, z: number) => boolean;
}

export function isWaterBlock(type: number): boolean;

export class WaterSimulator {
  readonly hasPendingWork: boolean;
  clear(): void;
  enqueueFlow(x: number, y: number, z: number, depth?: number): void;
  enqueueDrain(x: number, y: number, z: number): void;
  onBlockChanged(adapter: WaterAdapter, x: number, y: number, z: number, newType: number): void;
  hasSourceSupport(adapter: WaterAdapter, targetX: number, targetY: number, targetZ: number): boolean;
  step(adapter: WaterAdapter, maxFlowOps?: number, maxDrainOps?: number): void;
}
