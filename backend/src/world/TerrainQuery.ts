import {
  AIR,
  AUTUMN_LEAVES,
  BERRY_BUSH_EMPTY,
  BERRY_BUSH_RIPE,
  BIRCH_LEAVES,
  CHUNK_SIZE,
  LEAVES,
  MAX_Y,
  MIN_Y,
  PINE_LEAVES,
  STONE,
  WATER,
  WATER_SOURCE,
  WATER_LEVEL,
  cubicChunkIndex,
  generateCubicChunk,
  getTerrainHeight,
} from '../../../engine/src/world/TerrainGenerator.js';
import { SparseBlockStore } from './SparseBlockStore.js';

export {
  AIR,
  BERRY_BUSH_EMPTY,
  BERRY_BUSH_RIPE,
  CHUNK_SIZE,
  MAX_Y,
  MIN_Y,
  STONE,
  WATER,
  WATER_SOURCE,
  WATER_LEVEL,
  getTerrainHeight,
};

/**
 * Ultra-low-memory 3D cubic-chunk voxel query for backend physics & AI.
 * Caches at most 64 chunks (~256 KB RAM) and reads sparse overrides from SparseBlockStore.
 */
export class TerrainQuery {
  private readonly seed: number;
  private readonly store: SparseBlockStore;
  private readonly maxCachedChunks: number;
  private chunkCache = new Map<string, Uint8Array>();

  constructor(seed: number, storeOrMap: SparseBlockStore | Map<string, number>, maxCachedChunks = 64) {
    this.seed = seed | 0;
    if (storeOrMap instanceof SparseBlockStore) {
      this.store = storeOrMap;
    } else {
      this.store = new SparseBlockStore();
      for (const [k, t] of storeOrMap.entries()) {
        const [x, y, z] = k.split(',').map(Number);
        this.store.set(x, y, z, t);
      }
    }
    this.maxCachedChunks = maxCachedChunks;
  }

  private getChunk(cx: number, cy: number, cz: number): Uint8Array {
    const key = `${cx},${cy},${cz}`;
    const existing = this.chunkCache.get(key);
    if (existing) {
      this.chunkCache.delete(key);
      this.chunkCache.set(key, existing);
      return existing;
    }

    const generated = generateCubicChunk(this.seed, cx, cy, cz);
    if (this.chunkCache.size >= this.maxCachedChunks) {
      const oldestKey = this.chunkCache.keys().next().value;
      if (oldestKey !== undefined) this.chunkCache.delete(oldestKey);
    }
    this.chunkCache.set(key, generated);
    return generated;
  }

  getGeneratedBlock(x: number, y: number, z: number): number {
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);
    if (by < MIN_Y) return STONE;
    if (by >= MAX_Y) return AIR;

    const cx = Math.floor(bx / CHUNK_SIZE);
    const cy = Math.floor(by / CHUNK_SIZE);
    const cz = Math.floor(bz / CHUNK_SIZE);
    const lx = bx - cx * CHUNK_SIZE;
    const ly = by - cy * CHUNK_SIZE;
    const lz = bz - cz * CHUNK_SIZE;
    const chunk = this.getChunk(cx, cy, cz);
    return chunk[cubicChunkIndex(lx, ly, lz)];
  }

  getBlock(x: number, y: number, z: number): number {
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);
    if (by < MIN_Y) return STONE;
    if (by >= MAX_Y) return AIR;

    const override = this.store.get(bx, by, bz);
    if (override !== undefined) return override;

    const cx = Math.floor(bx / CHUNK_SIZE);
    const cy = Math.floor(by / CHUNK_SIZE);
    const cz = Math.floor(bz / CHUNK_SIZE);
    const lx = bx - cx * CHUNK_SIZE;
    const ly = by - cy * CHUNK_SIZE;
    const lz = bz - cz * CHUNK_SIZE;
    const chunk = this.getChunk(cx, cy, cz);
    return chunk[cubicChunkIndex(lx, ly, lz)];
  }

  isLeaves(type: number): boolean {
    return type === LEAVES || type === PINE_LEAVES || type === BIRCH_LEAVES || type === AUTUMN_LEAVES;
  }

  isSolid(x: number, y: number, z: number): boolean {
    const t = this.getBlock(x, y, z);
    return t !== AIR && t !== WATER && t !== WATER_SOURCE && t !== BERRY_BUSH_RIPE && t !== BERRY_BUSH_EMPTY;
  }

  isWater(x: number, y: number, z: number): boolean {
    const t = this.getBlock(x, y, z);
    return t === WATER || t === WATER_SOURCE;
  }

  getWalkableGroundY(x: number, z: number, nearY?: number, headroom = 2): number | null {
    const bx = Math.floor(x);
    const bz = Math.floor(z);

    const isStandableAt = (y: number): boolean => {
      const floor = this.getBlock(bx, y, bz);
      if (floor === AIR || floor === WATER || floor === WATER_SOURCE || floor === BERRY_BUSH_RIPE || floor === BERRY_BUSH_EMPTY) {
        return false;
      }
      if (this.isLeaves(floor)) return false;
      for (let h = 1; h <= headroom; h++) {
        if (this.isSolid(bx, y + h, bz) || this.isWater(bx, y + h, bz)) return false;
      }
      return true;
    };

    if (nearY !== undefined) {
      const start = Math.min(MAX_Y - headroom - 1, Math.max(MIN_Y + 1, Math.floor(nearY)));
      for (let offset = 0; offset <= 16; offset++) {
        if (start - offset > MIN_Y && isStandableAt(start - offset)) return start - offset + 1.02;
        if (offset > 0 && start + offset < MAX_Y - headroom && isStandableAt(start + offset)) {
          return start + offset + 1.02;
        }
      }
    }

    const approxH = getTerrainHeight(this.seed, bx, bz);
    for (let y = Math.min(MAX_Y - headroom - 1, approxH + 12); y >= Math.max(MIN_Y + 1, approxH - 24); y--) {
      if (isStandableAt(y)) return y + 1.02;
    }
    return null;
  }

  isSheltered(x: number, y: number, z: number): boolean {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const startY = Math.max(MIN_Y, Math.floor(y + 1.8));
    const endY = Math.min(MAX_Y, startY + 32);
    for (let by = startY; by < endY; by++) {
      if (this.isSolid(bx, by, bz)) return true;
    }
    return false;
  }
}
