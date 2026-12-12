export const CHUNK_SIZE = 16;
export const WORLD_SIZE = 8192;
export const MIN_Y = -2048;
export const MAX_Y = 2048;
export const WORLD_HEIGHT = 48;
export const WATER_LEVEL = 15;
export const SPAWN_X = 4096;
export const SPAWN_Z = 4096;

export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const COBBLESTONE = 4;
export const SAND = 5;
export const WOOD = 6;
export const LEAVES = 7;
export const COAL_ORE = 9;
export const IRON_ORE = 10;
export const GOLD_ORE = 11;
export const WATER = 13;
export const BERRY_BUSH_RIPE = 16;
export const BERRY_BUSH_EMPTY = 17;
export const PINE_WOOD = 18;
export const PINE_LEAVES = 19;
export const BIRCH_WOOD = 20;
export const BIRCH_LEAVES = 21;
export const AUTUMN_LEAVES = 22;
export const SNOW = 27;
export const TERRACOTTA = 28;

export type BiomeType = 'plains' | 'forest' | 'mountains' | 'canyon' | 'desert' | 'lake';

function hash2(x: number, y: number, seed: number): number {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3(x: number, y: number, z: number, seed: number): number {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 2147483647) ^
    Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t: number) => t * t * (3 - 2 * t);

function valueNoise2(x: number, y: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = smooth(xf);
  const v = smooth(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2(x: number, y: number, seed: number, octaves: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, y * freq, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const xf = x - xi;
  const yf = y - yi;
  const zf = z - zi;
  const u = smooth(xf);
  const v = smooth(yf);
  const w = smooth(zf);

  const c000 = hash3(xi, yi, zi, seed);
  const c100 = hash3(xi + 1, yi, zi, seed);
  const c010 = hash3(xi, yi + 1, zi, seed);
  const c110 = hash3(xi + 1, yi + 1, zi, seed);
  const c001 = hash3(xi, yi, zi + 1, seed);
  const c101 = hash3(xi + 1, yi, zi + 1, seed);
  const c011 = hash3(xi, yi + 1, zi + 1, seed);
  const c111 = hash3(xi + 1, yi + 1, zi + 1, seed);

  const x00 = c000 * (1 - u) + c100 * u;
  const x10 = c010 * (1 - u) + c110 * u;
  const x01 = c001 * (1 - u) + c101 * u;
  const x11 = c011 * (1 - u) + c111 * u;

  const y0 = x00 * (1 - v) + x10 * v;
  const y1 = x01 * (1 - v) + x11 * v;

  return y0 * (1 - w) + y1 * w;
}

function fbm3(x: number, y: number, z: number, seed: number, octaves: number): number {
  let amp = 1;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function getBiomeAt(seed: number, x: number, z: number): BiomeType {
  const distSpawn = Math.hypot(x - SPAWN_X, z - SPAWN_Z);
  if (distSpawn < 48) return 'plains';

  const s = seed | 0;
  const temp = fbm2(x * 0.0032 + 17.3, z * 0.0032 - 9.1, 301 + s, 3);
  const moisture = fbm2(x * 0.0038 - 41.7, z * 0.0038 + 22.4, 509 + s, 3);
  const ridge = fbm2(x * 0.0045 + 88.2, z * 0.0045 + 11.6, 701 + s, 3);

  if (ridge > 0.67) return 'mountains';
  if (ridge < 0.31 && temp > 0.45) return 'canyon';
  if (moisture < 0.34 && temp > 0.55) return 'desert';
  if (moisture > 0.69 && ridge < 0.46) return 'lake';
  if (moisture > 0.50) return 'forest';
  return 'plains';
}

export function getTerrainHeight(seed: number, x: number, z: number): number {
  const s = seed | 0;
  const biome = getBiomeAt(s, x, z);
  const base = fbm2(x * 0.035, z * 0.035, 11 + s, 4);
  const detail = fbm2(x * 0.012 + 30.5, z * 0.012 + 30.5, 23 + s, 3);

  let h = Math.round(14 + base * 12 + detail * 10);

  if (biome === 'mountains') {
    const peakNoise = fbm2(x * 0.0035 + 5.1, z * 0.0035 - 3.7, 911 + s, 3);
    const spire = Math.pow(Math.max(0, peakNoise - 0.38) / 0.62, 1.45);
    h = Math.round(28 + spire * 125 + base * 16);
  } else if (biome === 'canyon') {
    const gorgeNoise = fbm2(x * 0.006 - 12.4, z * 0.006 + 8.8, 977 + s, 3);
    const depthFactor = Math.pow(Math.max(0, 0.62 - gorgeNoise) / 0.62, 1.4);
    const terraced = Math.round((depthFactor * 140) / 8) * 8;
    h = Math.round(22 - terraced + base * 6);
  } else if (biome === 'lake') {
    h = Math.round(6 + base * 8);
  } else if (biome === 'desert') {
    const dune = Math.sin(x * 0.06 + detail * 4) * 3 + base * 14;
    h = Math.round(16 + dune);
  } else if (biome === 'forest') {
    h = Math.round(16 + base * 15 + detail * 14);
  }

  return Math.max(MIN_Y + 32, Math.min(MAX_Y - 32, h));
}

function cubicChunkIndex(lx: number, ly: number, lz: number): number {
  return lx + lz * CHUNK_SIZE + ly * CHUNK_SIZE * CHUNK_SIZE;
}

function isTreeRootAt(seed: number, x: number, z: number): boolean {
  if (Math.abs(x - SPAWN_X) <= 3 && Math.abs(z - SPAWN_Z) <= 3) return false;

  const cellX = Math.floor(x / 3);
  const cellZ = Math.floor(z / 3);
  const pickX = cellX * 3 + Math.floor(hash2(cellX, cellZ, 4101 + seed) * 3);
  const pickZ = cellZ * 3 + Math.floor(hash2(cellX, cellZ, 4102 + seed) * 3);
  if (pickX !== x || pickZ !== z) return false;

  const biome = getBiomeAt(seed, x, z);
  if (biome === 'desert' || biome === 'canyon' || biome === 'lake') return false;

  const h = getTerrainHeight(seed, x, z);
  if (h <= WATER_LEVEL + 1 || h > 95) return false;

  const chance = biome === 'forest' ? 0.28 : biome === 'mountains' ? 0.08 : 0.07;
  return hash2(x, z, 1234 + seed) < chance;
}

function generateCubicChunkData(seed: number, cx: number, cy: number, cz: number): Uint8Array {
  const s = seed | 0;
  const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
  const baseX = cx * CHUNK_SIZE;
  const baseY = cy * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;

  if (baseY >= MAX_Y || baseY + CHUNK_SIZE <= MIN_Y) return data;

  const setLocal = (wx: number, wy: number, wz: number, type: number, onlyIfAir = false) => {
    const lx = wx - baseX;
    const ly = wy - baseY;
    const lz = wz - baseZ;
    if (lx < 0 || lx >= CHUNK_SIZE || ly < 0 || ly >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE) return;
    const idx = cubicChunkIndex(lx, ly, lz);
    if (onlyIfAir && data[idx] !== AIR) return;
    data[idx] = type;
  };

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      const biome = getBiomeAt(s, wx, wz);
      const h = getTerrainHeight(s, wx, wz);
      const beach = h >= WATER_LEVEL - 2 && h <= WATER_LEVEL + 1 && biome !== 'canyon' && biome !== 'mountains';

      for (let ly = 0; ly < CHUNK_SIZE; ly++) {
        const wy = baseY + ly;
        if (wy < MIN_Y || wy >= MAX_Y) continue;

        let type = AIR;
        if (wy <= h) {
          if (biome === 'mountains') {
            if (wy >= 95 && wy === h) type = SNOW;
            else if (wy >= 85 && wy >= h - 2) type = SNOW;
            else type = STONE;
          } else if (biome === 'canyon') {
            type = wy >= h - 4 ? TERRACOTTA : STONE;
          } else if (biome === 'desert') {
            type = wy >= h - 4 ? SAND : STONE;
          } else if (wy === h) {
            type = beach ? SAND : GRASS;
          } else if (wy >= h - 3) {
            type = beach ? SAND : DIRT;
          } else {
            type = STONE;
          }

          if (type === STONE && wy < h - 4) {
            const r = hash3(wx, wy, wz, 77 + s);
            if (r < 0.011) type = COAL_ORE;
            else if (r < 0.021 && wy < 40) type = IRON_ORE;
            else if (r < 0.025 && wy < 0) type = GOLD_ORE;
          }

          if (wy > MIN_Y + 12 && wy < h - 12 && !(h <= WATER_LEVEL + 4 && wy >= WATER_LEVEL - 8) && type !== AIR) {
            const cave = fbm3(wx * 0.055, wy * 0.075, wz * 0.055, 31 + s, 2);
            const tunnel = Math.abs(fbm3(wx * 0.024, wy * 0.030, wz * 0.024, 613 + s, 2) - 0.5);
            if (cave > 0.71 || tunnel < 0.016) type = AIR;
          }
        } else if (wy <= WATER_LEVEL && biome !== 'canyon' && biome !== 'desert' && biome !== 'mountains') {
          const nearCanyon =
            getBiomeAt(s, wx + 6, wz) === 'canyon' ||
            getBiomeAt(s, wx - 6, wz) === 'canyon' ||
            getBiomeAt(s, wx, wz + 6) === 'canyon' ||
            getBiomeAt(s, wx, wz - 6) === 'canyon';
          if (!nearCanyon) type = WATER;
        } else if (biome === 'canyon' && wy > h && wy <= h + 18) {
          const bridge = fbm3(wx * 0.035, wy * 0.08, wz * 0.035, 881 + s, 2);
          if (bridge > 0.72 && wy > h + 7 && wy < h + 13) type = TERRACOTTA;
        }

        if (type !== AIR) data[cubicChunkIndex(lx, ly, lz)] = type;
      }
    }
  }

  for (let wz = baseZ - 3; wz <= baseZ + CHUNK_SIZE + 2; wz++) {
    for (let wx = baseX - 3; wx <= baseX + CHUNK_SIZE + 2; wx++) {
      if (!isTreeRootAt(s, wx, wz)) continue;
      const h = getTerrainHeight(s, wx, wz);
      if (h + 10 < baseY || h >= baseY + CHUNK_SIZE) continue;

      const biome = getBiomeAt(s, wx, wz);
      const rTreeType = hash2(wx, wz, 9999 + s);
      const r = hash2(wx, wz, 55);

      let treeType = 'oak';
      if (biome === 'mountains' || (rTreeType > 0.4 && rTreeType <= 0.65)) treeType = 'pine';
      else if (rTreeType > 0.85) treeType = 'autumn';
      else if (rTreeType > 0.65) treeType = 'birch';

      const y = h + 1;
      if (treeType === 'pine') {
        const trunkH = 6 + Math.floor(r * 3);
        for (let i = 0; i < trunkH; i++) setLocal(wx, y + i, wz, PINE_WOOD);
        for (let dy = 2; dy <= trunkH + 1; dy++) {
          const radius = Math.max(0, 2.5 - (dy / trunkH) * 2.5);
          const ir = Math.ceil(radius);
          for (let dx = -ir; dx <= ir; dx++) {
            for (let dz = -ir; dz <= ir; dz++) {
              if (dx * dx + dz * dz > radius * radius + 0.5) continue;
              if (dx === 0 && dz === 0 && dy < trunkH) continue;
              setLocal(wx + dx, y + dy, wz + dz, PINE_LEAVES, true);
            }
          }
        }
        continue;
      }

      let trunkType = WOOD;
      let leafType = LEAVES;
      let trunkH = (biome === 'forest' ? 5 : 4) + Math.floor(r * 2);
      if (treeType === 'birch') {
        trunkType = BIRCH_WOOD;
        leafType = BIRCH_LEAVES;
        trunkH = 5 + Math.floor(r * 2);
      } else if (treeType === 'autumn') {
        leafType = AUTUMN_LEAVES;
      }

      for (let i = 0; i < trunkH; i++) setLocal(wx, y + i, wz, trunkType);
      const leafBase = y + trunkH - 2;
      for (let dy = -1; dy <= 2; dy++) {
        const radius = dy <= 0 ? 2 : dy === 1 ? 2 : 1;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            if (dx * dx + dz * dz > radius * radius + 1) continue;
            if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && dy > 0) continue;
            setLocal(wx + dx, leafBase + dy, wz + dz, leafType, true);
          }
        }
      }
    }
  }

  return data;
}

/**
 * Fast in-process 3D cubic-chunk voxel query for backend entity physics and endless worlds.
 */
export class TerrainQuery {
  private readonly seed: number;
  private readonly blockOverrides: Map<string, number>;
  private readonly maxCachedChunks: number;
  private chunkCache = new Map<string, Uint8Array>();

  constructor(seed: number, blockOverrides: Map<string, number>, maxCachedChunks = 512) {
    this.seed = seed | 0;
    this.blockOverrides = blockOverrides;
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

    const generated = generateCubicChunkData(this.seed, cx, cy, cz);
    if (this.chunkCache.size >= this.maxCachedChunks) {
      const oldestKey = this.chunkCache.keys().next().value;
      if (oldestKey !== undefined) this.chunkCache.delete(oldestKey);
    }
    this.chunkCache.set(key, generated);
    return generated;
  }

  getBlock(x: number, y: number, z: number): number {
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);
    if (by < MIN_Y) return STONE;
    if (by >= MAX_Y) return AIR;

    const override = this.blockOverrides.get(`${bx},${by},${bz}`);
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
    return t !== AIR && t !== WATER && t !== BERRY_BUSH_RIPE && t !== BERRY_BUSH_EMPTY;
  }

  isWater(x: number, y: number, z: number): boolean {
    return this.getBlock(x, y, z) === WATER;
  }

  getWalkableGroundY(x: number, z: number, nearY?: number, headroom = 2): number | null {
    const bx = Math.floor(x);
    const bz = Math.floor(z);

    const isStandableAt = (y: number): boolean => {
      const floor = this.getBlock(bx, y, bz);
      if (floor === AIR || floor === WATER || floor === BERRY_BUSH_RIPE || floor === BERRY_BUSH_EMPTY) {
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
