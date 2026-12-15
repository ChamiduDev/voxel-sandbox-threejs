export const CHUNK_SIZE = 16;
export const WORLD_SIZE = 8192;
export const MIN_Y = -2048;
export const MAX_Y = 2048;
export const WORLD_HEIGHT = 48;
export const WATER_LEVEL = 15;
export const CHUNKS_PER_AXIS = WORLD_SIZE / CHUNK_SIZE;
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
export const CRAFTING_TABLE = 29;
export const BED_PILLOW = 30;
export const BED_BODY = 31;
export const BRICKS = 32;
export const STONE_BRICKS = 33;
export const MOSSY_COBBLESTONE = 34;
export const GRAVEL = 35;
export const CLAY = 36;
export const SANDSTONE = 37;
export const OBSIDIAN = 38;
export const GLOWSTONE = 39;
export const BOOKSHELF = 40;
export const FURNACE = 41;
export const CHEST = 42;
export const TNT = 43;
export const REDSTONE_WIRE = 44;
export const REDSTONE_WIRE_ON = 45;
export const LEVER_OFF = 46;
export const LEVER_ON = 47;
export const REDSTONE_LAMP_OFF = 48;
export const REDSTONE_LAMP_ON = 49;
export const PROGRAMMABLE_BLOCK = 50;
export const GLOWING_LAMP = 51;
export const WATER_SOURCE = 52;

function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3(x, y, z, seed) {
  let h =
    Math.imul(x | 0, 374761393) ^
    Math.imul(y | 0, 668265263) ^
    Math.imul(z | 0, 2147483647) ^
    Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

function valueNoise2(x, y, seed) {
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

function fbm2(x, y, seed, octaves) {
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

function valueNoise3(x, y, z, seed) {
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

function fbm3(x, y, z, seed, octaves) {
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

export function getBiomeAt(seed, x, z) {
  const distSpawn = Math.hypot(x - SPAWN_X, z - SPAWN_Z);
  if (distSpawn < 48) return 'plains';

  const s = seed | 0;
  const temp = fbm2(x * 0.0032 + 17.3, z * 0.0032 - 9.1, 301 + s, 3);
  const moisture = fbm2(x * 0.0038 - 41.7, z * 0.0038 + 22.4, 509 + s, 3);
  const ridge = fbm2(x * 0.0045 + 88.2, z * 0.0045 + 11.6, 701 + s, 3);

  if (ridge > 0.67) return 'mountains';
  if (ridge < 0.31 && temp > 0.45) return 'canyon';
  if (moisture < 0.34 && temp > 0.55) return 'desert';
  if (moisture > 0.72 && ridge < 0.40) return 'lake';
  if (moisture > 0.50) return 'forest';
  return 'plains';
}

export function getTerrainHeight(seed, x, z) {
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

export function getSurfaceHeight(seed, x, z) {
  return Math.max(WATER_LEVEL, getTerrainHeight(seed, x, z));
}

export function cubicChunkIndex(lx, ly, lz) {
  return lx + lz * CHUNK_SIZE + ly * CHUNK_SIZE * CHUNK_SIZE;
}

function isTreeRootAt(seed, x, z) {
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

export function getSeededWaterSourcesInChunk(_seed, _cx, _cy, _cz) {
  return [];
}

export function getLegacySeededWaterSourcesInChunk(seed, cx, cy, cz) {
  const s = seed | 0;
  const baseX = cx * CHUNK_SIZE;
  const baseY = cy * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;
  const maxX = baseX + CHUNK_SIZE - 1;
  const maxY = baseY + CHUNK_SIZE - 1;
  const maxZ = baseZ + CHUNK_SIZE - 1;

  const CELL = 24;
  const minCellX = Math.floor(baseX / CELL);
  const maxCellX = Math.floor(maxX / CELL);
  const minCellZ = Math.floor(baseZ / CELL);
  const maxCellZ = Math.floor(maxZ / CELL);

  const out = [];
  for (let cellZ = minCellZ; cellZ <= maxCellZ; cellZ++) {
    for (let cellX = minCellX; cellX <= maxCellX; cellX++) {
      if (hash2(cellX, cellZ, 8102 + s) >= 0.14) continue;
      const px = cellX * CELL + 6 + Math.floor(hash2(cellX, cellZ, 8101 + s) * 12);
      const pz = cellZ * CELL + 6 + Math.floor(hash2(cellX, cellZ, 8104 + s) * 12);
      if (px < baseX || px > maxX || pz < baseZ || pz > maxZ) continue;
      if (Math.abs(px - SPAWN_X) <= 8 && Math.abs(pz - SPAWN_Z) <= 8) continue;
      if (getBiomeAt(s, px, pz) === 'desert') continue;

      const hCenter = getTerrainHeight(s, px, pz);
      if (hCenter < WATER_LEVEL + 2) continue;
      const pondY = hCenter - 1;
      if (pondY >= baseY && pondY <= maxY) {
        out.push([px, pondY, pz]);
      }
    }
  }
  return out;
}

const POND_CELL = 24;
const POND_CACHE_MAX = 4096;
const pondCache = new Map();

function getPondSeed(seed, cellX, cellZ) {
  if (hash2(cellX, cellZ, 8102 + seed) >= 0.14) return null;
  const px = cellX * POND_CELL + 6 + Math.floor(hash2(cellX, cellZ, 8101 + seed) * 12);
  const pz = cellZ * POND_CELL + 6 + Math.floor(hash2(cellX, cellZ, 8104 + seed) * 12);
  if (Math.abs(px - SPAWN_X) <= 8 && Math.abs(pz - SPAWN_Z) <= 8) return null;

  const biome = getBiomeAt(seed, px, pz);
  if (biome === 'desert') return null;

  const hCenter = getTerrainHeight(seed, px, pz);
  if (hCenter < WATER_LEVEL + 2) return null;

  const pondY = hCenter - 1;
  const pondR = 2.1 + hash2(cellX, cellZ, 8103 + seed) * 1.6;
  return { px, pz, pondY, pondR };
}

function getPondCarveHeightForSeed(seed, pond, wx, wz) {
  const rawH = getTerrainHeight(seed, wx, wz);
  if (!pond) return rawH;
  const dx = wx - pond.px;
  const dz = wz - pond.pz;
  const distSq = dx * dx + dz * dz;
  if (distSq <= pond.pondR * pond.pondR) {
    const floorY = distSq <= (pond.pondR * 0.5) * (pond.pondR * 0.5) ? pond.pondY - 2 : pond.pondY - 1;
    return Math.min(rawH, floorY);
  }
  return rawH;
}

/**
 * Priority-flood lake solver on a 2D column heightmap.
 * Returns { waterTop, cells: Map<"x,z", h> } or null if no contained basin exists.
 */
export function solvePondBasin(px, pz, heightFn, maxCells = 1024) {
  // Binary min-heap of [h, x, z]
  const heap = [];
  const push = (h, x, z) => {
    heap.push([h, x, z]);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (heap[p][0] <= heap[i][0]) break;
      const tmp = heap[p];
      heap[p] = heap[i];
      heap[i] = tmp;
      i = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      const n = heap.length;
      while (true) {
        let s = i;
        const l = i * 2 + 1;
        const r = l + 1;
        if (l < n && heap[l][0] < heap[s][0]) s = l;
        if (r < n && heap[r][0] < heap[s][0]) s = r;
        if (s === i) break;
        const tmp = heap[i];
        heap[i] = heap[s];
        heap[s] = tmp;
        i = s;
      }
    }
    return top;
  };

  const seen = new Set([`${px},${pz}`]);
  const centerH = heightFn(px, pz);
  push(centerH, px, pz);

  let level = -Infinity;
  const popped = [];
  let hitCap = false;

  while (heap.length > 0) {
    if (popped.length >= maxCells) {
      hitCap = true;
      break;
    }
    const [h, x, z] = pop();
    if (h < level) {
      // Lower ground on the far side of the rim = spill point
      break;
    }
    if (h > level) level = h;
    popped.push([x, z, h]);

    for (const [nx, nz] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1]
    ]) {
      const nk = `${nx},${nz}`;
      if (seen.has(nk)) continue;
      seen.add(nk);
      push(heightFn(nx, nz), nx, nz);
    }
  }

  if (hitCap || popped.length === 0) return null;
  const waterTop = level;
  if (waterTop - centerH < 1) return null;

  const cells = new Map();
  for (const [cx, cz, ch] of popped) {
    if (ch < waterTop) {
      cells.set(`${cx},${cz}`, ch);
    }
  }
  if (cells.size === 0) return null;
  return { waterTop, cells };
}

export function getSolvedPondForCell(seed, cellX, cellZ) {
  const s = seed | 0;
  const key = `${s}:${cellX},${cellZ}`;
  if (pondCache.has(key)) {
    const val = pondCache.get(key);
    pondCache.delete(key);
    pondCache.set(key, val);
    return val;
  }

  const pond = getPondSeed(s, cellX, cellZ);
  let solved = null;
  if (pond) {
    solved = solvePondBasin(pond.px, pond.pz, (wx, wz) => getPondCarveHeightForSeed(s, pond, wx, wz), 1024);
  }

  if (pondCache.size >= POND_CACHE_MAX) {
    const oldest = pondCache.keys().next().value;
    if (oldest !== undefined) pondCache.delete(oldest);
  }
  pondCache.set(key, solved);
  return solved;
}

function getPondWaterColumn(seed, wx, wz) {
  const baseCellX = Math.floor(wx / POND_CELL);
  const baseCellZ = Math.floor(wz / POND_CELL);
  const colKey = `${wx},${wz}`;

  let carveTo = Infinity;
  let waterTop = -Infinity;

  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      const cx = baseCellX + dx;
      const cz = baseCellZ + dz;
      const pond = getPondSeed(seed, cx, cz);
      if (pond) {
        const pdx = wx - pond.px;
        const pdz = wz - pond.pz;
        const distSq = pdx * pdx + pdz * pdz;
        if (distSq <= pond.pondR * pond.pondR) {
          const floorY = distSq <= (pond.pondR * 0.5) * (pond.pondR * 0.5) ? pond.pondY - 2 : pond.pondY - 1;
          if (floorY < carveTo) carveTo = floorY;
        }
      }
      const solved = getSolvedPondForCell(seed, cx, cz);
      if (solved && solved.cells.has(colKey)) {
        if (solved.waterTop > waterTop) waterTop = solved.waterTop;
      }
    }
  }

  if (carveTo === Infinity && waterTop === -Infinity) return null;
  return { carveTo, waterTop };
}

export function generateCubicChunk(seed, cx, cy, cz) {
  const s = seed | 0;
  const data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
  const baseX = cx * CHUNK_SIZE;
  const baseY = cy * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;

  if (baseY >= MAX_Y || baseY + CHUNK_SIZE <= MIN_Y) return data;

  const setLocal = (wx, wy, wz, type, onlyIfAir = false) => {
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
      const rawH = getTerrainHeight(s, wx, wz);
      const wf = getPondWaterColumn(s, wx, wz);
      const h = wf && wf.carveTo < rawH ? wf.carveTo : rawH;
      const beach = h >= WATER_LEVEL - 2 && h <= WATER_LEVEL + 1 && biome !== 'canyon' && biome !== 'mountains';

      for (let ly = 0; ly < CHUNK_SIZE; ly++) {
        const wy = baseY + ly;
        if (wy < MIN_Y || wy >= MAX_Y) continue;

        let type = AIR;
        if (wf && wy > h && wy <= wf.waterTop) {
          type = WATER;
        } else if (wy <= h) {
          if (biome === 'mountains') {
            if (wy >= 95 && wy === h) type = SNOW;
            else if (wy >= 85 && wy >= h - 2) type = SNOW;
            else type = STONE;
          } else if (biome === 'canyon') {
            type = wy >= h - 4 ? TERRACOTTA : STONE;
          } else if (biome === 'desert') {
            type = wy === h ? SAND : wy >= h - 4 ? SANDSTONE : STONE;
          } else if (wy === h) {
            type = beach ? (hash2(wx, wz, 404 + s) < 0.16 ? CLAY : SAND) : GRASS;
          } else if (wy >= h - 3) {
            type = beach ? (hash2(wx, wz, 405 + s) < 0.24 ? GRAVEL : SAND) : DIRT;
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

  for (let lz = 0; lz < CHUNK_SIZE; lz++) {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      const wx = baseX + lx;
      const wz = baseZ + lz;
      if (Math.abs(wx - SPAWN_X) <= 2 && Math.abs(wz - SPAWN_Z) <= 2) continue;
      if (isTreeRootAt(s, wx, wz)) continue;
      const h = getTerrainHeight(s, wx, wz);
      const wy = h + 1;
      if (wy < baseY || wy >= baseY + CHUNK_SIZE) continue;
      if (h <= WATER_LEVEL + 1 || h > 80) continue;
      const biome = getBiomeAt(s, wx, wz);
      if (biome === 'desert' || biome === 'canyon' || biome === 'mountains') continue;
      if (hash2(wx, wz, 7719 + s) < 0.025) {
        setLocal(wx, wy, wz, BERRY_BUSH_RIPE, true);
      }
    }
  }

  return data;
}
