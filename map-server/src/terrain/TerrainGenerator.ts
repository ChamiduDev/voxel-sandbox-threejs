export const CHUNK_SIZE = 16;
export const WORLD_SIZE = 8192; // 8KM x 8KM (512 x 512 chunks)
export const WORLD_HEIGHT = 48;
export const WATER_LEVEL = 15;
export const CHUNKS_PER_AXIS = WORLD_SIZE / CHUNK_SIZE; // 512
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
export const PINE_WOOD = 18;
export const PINE_LEAVES = 19;
export const BIRCH_WOOD = 20;
export const BIRCH_LEAVES = 21;
export const AUTUMN_LEAVES = 22;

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
  const xi = Math.floor(x),
    yi = Math.floor(y);
  const xf = x - xi,
    yf = y - yi;
  const u = smooth(xf),
    v = smooth(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2(x: number, y: number, seed: number, octaves: number): number {
  let amp = 1,
    freq = 1,
    sum = 0,
    norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, y * freq, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function valueNoise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x),
    yi = Math.floor(y),
    zi = Math.floor(z);
  const xf = x - xi,
    yf = y - yi,
    zf = z - zi;
  const u = smooth(xf),
    v = smooth(yf),
    w = smooth(zf);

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
  let amp = 1,
    freq = 1,
    sum = 0,
    norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

export function getTerrainHeight(seed: number, x: number, z: number): number {
  const s = seed | 0;
  const base = fbm2(x * 0.045, z * 0.045, 11 + s, 4);
  const hills = fbm2(x * 0.013 + 30.5, z * 0.013 + 30.5, 23 + s, 3);
  let h = Math.round(8 + base * 14 + hills * 11);
  if (h < 4) h = 4;
  if (h > WORLD_HEIGHT - 14) h = WORLD_HEIGHT - 14;
  return h;
}

export function getSurfaceHeight(seed: number, x: number, z: number): number {
  return Math.max(WATER_LEVEL, getTerrainHeight(seed, x, z));
}

function chunkIndex(lx: number, y: number, lz: number): number {
  return lx + lz * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
}

function isTreeRootAt(seed: number, x: number, z: number): boolean {
  if (x < 2 || z < 2 || x >= WORLD_SIZE - 2 || z >= WORLD_SIZE - 2) return false;
  if (Math.abs(x - SPAWN_X) <= 3 && Math.abs(z - SPAWN_Z) <= 3) return false;

  // Use a 3x3 cell winner check so trees never overlap without needing global state
  const cellX = Math.floor(x / 3);
  const cellZ = Math.floor(z / 3);
  const pickX = cellX * 3 + Math.floor(hash2(cellX, cellZ, 4101 + seed) * 3);
  const pickZ = cellZ * 3 + Math.floor(hash2(cellX, cellZ, 4102 + seed) * 3);
  if (pickX !== x || pickZ !== z) return false;

  const h = getTerrainHeight(seed, x, z);
  if (h <= WATER_LEVEL + 1) return false;

  const forest = fbm2(x * 0.02 + 50.5, z * 0.02 + 50.5, 3 + seed, 2) > 0.52;
  const chance = forest ? 0.24 : 0.06;
  return hash2(x, z, 1234 + seed) < chance;
}

export function generateChunk(seed: number, cx: number, cz: number): Uint8Array {
  const s = seed | 0;
  const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
  const baseX = cx * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;

  const setLocal = (wx: number, wy: number, wz: number, type: number, onlyIfAir = false) => {
    const lx = wx - baseX;
    const lz = wz - baseZ;
    if (lx < 0 || lx >= CHUNK_SIZE || lz < 0 || lz >= CHUNK_SIZE || wy < 0 || wy >= WORLD_HEIGHT) {
      return;
    }
    const idx = chunkIndex(lx, wy, lz);
    if (onlyIfAir && data[idx] !== AIR) return;
    data[idx] = type;
  };

  // 1. Base terrain, ores, caves, water
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      const h = getTerrainHeight(s, wx, wz);
      const beach = h <= WATER_LEVEL + 1;

      for (let y = 0; y <= h; y++) {
        let type: number;
        if (y === h) type = beach ? SAND : GRASS;
        else if (y >= h - 3) type = beach ? SAND : DIRT;
        else type = STONE;

        if (type === STONE && y < 30) {
          const r = hash3(wx, y, wz, 77 + s);
          if (r < 0.01) type = COAL_ORE;
          else if (r < 0.02 && y < 22) type = IRON_ORE;
          else if (r < 0.023 && y < 14) type = GOLD_ORE;
        }

        if (y > 1 && y < h - 2 && type !== AIR) {
          const c = fbm3(wx * 0.09, y * 0.13, wz * 0.09, 31 + s, 2);
          if (c > 0.645) type = AIR;
        }

        data[chunkIndex(lx, y, lz)] = type;
      }

      for (let y = h + 1; y <= WATER_LEVEL; y++) {
        data[chunkIndex(lx, y, lz)] = WATER;
      }
    }
  }

  // 2. Trees (including canopy overlap from neighboring chunks within 3 blocks)
  for (let wz = baseZ - 3; wz <= baseZ + CHUNK_SIZE + 2; wz++) {
    for (let wx = baseX - 3; wx <= baseX + CHUNK_SIZE + 2; wx++) {
      if (!isTreeRootAt(s, wx, wz)) continue;
      const h = getTerrainHeight(s, wx, wz);
      const forest = fbm2(wx * 0.02 + 50.5, wz * 0.02 + 50.5, 3 + s, 2) > 0.52;
      const rTreeType = hash2(wx, wz, 9999 + s);
      const r = hash2(wx, wz, 55);

      let treeType = 'oak';
      if (rTreeType > 0.85) treeType = 'autumn';
      else if (rTreeType > 0.65) treeType = 'birch';
      else if (rTreeType > 0.4) treeType = 'pine';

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
      let trunkH = (forest ? 5 : 4) + Math.floor(r * 2);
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

  // 3. Wild Berry Bushes
  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      if (Math.abs(wx - SPAWN_X) <= 2 && Math.abs(wz - SPAWN_Z) <= 2) continue;
      if (isTreeRootAt(s, wx, wz)) continue;
      const h = getTerrainHeight(s, wx, wz);
      if (h <= WATER_LEVEL + 1 || h + 1 >= WORLD_HEIGHT) continue;
      if (data[chunkIndex(lx, h, lz)] !== GRASS) continue;
      if (data[chunkIndex(lx, h + 1, lz)] !== AIR) continue;
      if (hash2(wx, wz, 7719 + s) < 0.025) {
        data[chunkIndex(lx, h + 1, lz)] = BERRY_BUSH_RIPE;
      }
    }
  }

  // 4. Ruins (rare deterministic ruins per 64x64 region)
  const regionX = Math.floor(baseX / 64);
  const regionZ = Math.floor(baseZ / 64);
  if (hash2(regionX, regionZ, 5501 + s) < 0.35) {
    const ox = regionX * 64 + 16 + Math.floor(hash2(regionX, regionZ, 5502 + s) * 32);
    const oz = regionZ * 64 + 16 + Math.floor(hash2(regionX, regionZ, 5503 + s) * 32);
    const groundY = getTerrainHeight(s, ox, oz);
    if (groundY > WATER_LEVEL) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const rx = ox + dx,
            rz = oz + dz;
          const ry = getTerrainHeight(s, rx, rz);
          if (ry > WATER_LEVEL) setLocal(rx, ry, rz, COBBLESTONE);
        }
      }
      const wallH = 2 + Math.floor(hash2(ox, oz, 88) * 2);
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (Math.abs(dx) !== 2 && Math.abs(dz) !== 2) continue;
          if (hash2(ox + dx, oz + dz, 21) < 0.28) continue;
          const rx = ox + dx,
            rz = oz + dz;
          const ry = getTerrainHeight(s, rx, rz);
          const hh = 1 + Math.floor(hash2(rx, rz, 33) * wallH);
          for (let i = 1; i <= hh; i++) {
            if (ry + i < WORLD_HEIGHT) setLocal(rx, ry + i, rz, COBBLESTONE);
          }
        }
      }
    }
  }

  return data;
}
