export const MAX_WIRE_LENGTH: number;
export const MAX_SCAN_BLOCKS: number;
export const MAX_GATE_DEPTH: number;

export interface ProgrammableGateConfig {
  x: number;
  y: number;
  z: number;
  mode: string;
  intervalMs: number;
  gateType: string;
  actionType: string;
  timerAccum: number;
  outputOn: boolean;
}

export interface CircuitAdapter {
  minY: number;
  maxY: number;
  getBlock: (x: number, y: number, z: number) => number;
  setBlock: (x: number, y: number, z: number, type: number) => void;
  getWireMode: (x: number, y: number, z: number) => string;
  programmableBlocks: Map<string, ProgrammableGateConfig>;
  onIgniteTnt?: (x: number, y: number, z: number) => void;
  onGateChanged?: (key: string, cfg: ProgrammableGateConfig) => void;
  onGateRemoved?: (key: string, cfg: ProgrammableGateConfig) => void;
}

export function isWireBlock(type: number): boolean;
export function isRedstonePowerSource(type: number): boolean;
export function isRedstoneConductive(type: number): boolean;
export function isLampBlock(type: number): boolean;

export function getWireConnections(
  x: number,
  y: number,
  z: number,
  cType: number,
  getBlock: (x: number, y: number, z: number) => number,
  getWireMode: (x: number, y: number, z: number) => string
): Array<[number, number, number, number]>;

export class CircuitSimulator {
  readonly isUpdating: boolean;
  updateNetwork(adapter: CircuitAdapter, startX: number, startY: number, startZ: number, depth?: number): void;
  tickClocks(adapter: CircuitAdapter, dt: number): void;
}
