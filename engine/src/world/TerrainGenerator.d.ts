export const CHUNK_SIZE: number;
export const WORLD_SIZE: number;
export const MIN_Y: number;
export const MAX_Y: number;
export const WORLD_HEIGHT: number;
export const WATER_LEVEL: number;
export const CHUNKS_PER_AXIS: number;
export const SPAWN_X: number;
export const SPAWN_Z: number;

export const AIR: number;
export const GRASS: number;
export const DIRT: number;
export const STONE: number;
export const COBBLESTONE: number;
export const SAND: number;
export const WOOD: number;
export const LEAVES: number;
export const COAL_ORE: number;
export const IRON_ORE: number;
export const GOLD_ORE: number;
export const WATER: number;
export const WATER_SOURCE: number;
export const BERRY_BUSH_RIPE: number;
export const BERRY_BUSH_EMPTY: number;
export const PINE_WOOD: number;
export const PINE_LEAVES: number;
export const BIRCH_WOOD: number;
export const BIRCH_LEAVES: number;
export const AUTUMN_LEAVES: number;
export const SNOW: number;
export const TERRACOTTA: number;
export const CRAFTING_TABLE: number;
export const BED_PILLOW: number;
export const BED_BODY: number;
export const BRICKS: number;
export const STONE_BRICKS: number;
export const MOSSY_COBBLESTONE: number;
export const GRAVEL: number;
export const CLAY: number;
export const SANDSTONE: number;
export const OBSIDIAN: number;
export const GLOWSTONE: number;
export const BOOKSHELF: number;
export const FURNACE: number;
export const CHEST: number;
export const TNT: number;
export const REDSTONE_WIRE: number;
export const REDSTONE_WIRE_ON: number;
export const LEVER_OFF: number;
export const LEVER_ON: number;
export const REDSTONE_LAMP_OFF: number;
export const REDSTONE_LAMP_ON: number;
export const PROGRAMMABLE_BLOCK: number;
export const GLOWING_LAMP: number;

export type BiomeType = 'plains' | 'forest' | 'mountains' | 'canyon' | 'desert' | 'lake';

export function getBiomeAt(seed: number, x: number, z: number): BiomeType;
export function getTerrainHeight(seed: number, x: number, z: number): number;
export function getSurfaceHeight(seed: number, x: number, z: number): number;
export function getSeededWaterSourcesInChunk(
  seed: number,
  cx: number,
  cy: number,
  cz: number
): Array<[number, number, number]>;
export function getLegacySeededWaterSourcesInChunk(
  seed: number,
  cx: number,
  cy: number,
  cz: number
): Array<[number, number, number]>;
export function solvePondBasin(
  px: number,
  pz: number,
  heightFn: (x: number, z: number) => number,
  maxCells?: number
): { waterTop: number; cells: Map<string, number> } | null;
export function getSolvedPondForCell(
  seed: number,
  cellX: number,
  cellZ: number
): { waterTop: number; cells: Map<string, number> } | null;
export function cubicChunkIndex(lx: number, ly: number, lz: number): number;
export function generateCubicChunk(seed: number, cx: number, cy: number, cz: number): Uint8Array;
