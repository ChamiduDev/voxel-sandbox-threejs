import * as THREE from 'three';
import { TILES, ATLAS_GRID, createBlockAtlas, mulberry32 } from './Textures.js';
import { GrassBlades } from './GrassBlades.js';
import { StylizedWater } from './WaterMaterial.js';
import { generateCubicChunk } from '../../engine/src/world/TerrainGenerator.js';

/* ------------------------------------------------------------------ */
/*  Constants                                                         */
/* ------------------------------------------------------------------ */
export const CHUNK_SIZE = 16;
export const WORLD_SIZE = 96;      // 6 x 6 chunks (local singleplayer)
export const WORLD_HEIGHT = 48;
export const MANSION_ORIGIN = { x: 56, z: 56 };
export const MANSION_SIZE = { w: 15, d: 13 };
export const MIN_Y = -2048;
export const MAX_Y = 2048;
export const WATER_LEVEL = 15;

/* Block IDs */
export const AIR = 0;
export const GRASS = 1;
export const DIRT = 2;
export const STONE = 3;
export const COBBLESTONE = 4;
export const SAND = 5;
export const WOOD = 6;
export const LEAVES = 7;
export const PLANKS = 8;
export const COAL_ORE = 9;
export const IRON_ORE = 10;
export const GOLD_ORE = 11;
export const GLASS = 12;
export const WATER = 13;
export const FARMLAND = 14;
export const WOOL = 15;
export const BERRY_BUSH_RIPE = 16;
export const BERRY_BUSH_EMPTY = 17;
export const PINE_WOOD = 18;
export const PINE_LEAVES = 19;
export const BIRCH_WOOD = 20;
export const BIRCH_LEAVES = 21;
export const AUTUMN_LEAVES = 22;
export const DOOR_BOTTOM = 23;
export const DOOR_TOP = 24;
export const DOOR_BOTTOM_OPEN = 25;
export const DOOR_TOP_OPEN = 26;
export const SNOW = 27;
export const TERRACOTTA = 28;
export const WOOD_WINDOW = 29;
export const GLASS_WINDOW = 30;

export function isDoorBlock(type) {
  return type === DOOR_BOTTOM || type === DOOR_TOP || type === DOOR_BOTTOM_OPEN || type === DOOR_TOP_OPEN;
}

export const BLOCK_DEFS = {
  [GRASS]:            { name: 'Grass Block',      top: 'grass_top',        side: 'grass_side',       bottom: 'dirt',             hardness: 0.55, solid: true,  opaque: true,  color: 0x6aa84f },
  [DIRT]:             { name: 'Dirt',             top: 'dirt',             side: 'dirt',             bottom: 'dirt',             hardness: 0.50, solid: true,  opaque: true,  color: 0x86624a },
  [STONE]:            { name: 'Stone',            top: 'stone',            side: 'stone',            bottom: 'stone',            hardness: 1.50, solid: true,  opaque: true,  color: 0x808084 },
  [COBBLESTONE]:      { name: 'Cobblestone',      top: 'cobblestone',      side: 'cobblestone',      bottom: 'cobblestone',      hardness: 1.60, solid: true,  opaque: true,  color: 0x7a7a80 },
  [SAND]:             { name: 'Sand',             top: 'sand',             side: 'sand',             bottom: 'sand',             hardness: 0.45, solid: true,  opaque: true,  color: 0xded09e },
  [WOOD]:             { name: 'Oak Log',          top: 'log_top',          side: 'log_side',         bottom: 'log_top',          hardness: 1.00, solid: true,  opaque: true,  color: 0x6e522f },
  [LEAVES]:           { name: 'Oak Leaves',       top: 'leaves',           side: 'leaves',           bottom: 'leaves',           hardness: 0.25, solid: true,  opaque: true,  color: 0x3a6e2c },
  [PLANKS]:           { name: 'Oak Planks',       top: 'planks',           side: 'planks',           bottom: 'planks',           hardness: 0.90, solid: true,  opaque: true,  color: 0xae8a58 },
  [COAL_ORE]:         { name: 'Coal Ore',         top: 'coal_ore',         side: 'coal_ore',         bottom: 'coal_ore',         hardness: 2.00, solid: true,  opaque: true,  color: 0x4a4a4e },
  [IRON_ORE]:         { name: 'Iron Ore',         top: 'iron_ore',         side: 'iron_ore',         bottom: 'iron_ore',         hardness: 2.40, solid: true,  opaque: true,  color: 0x9a8370 },
  [GOLD_ORE]:         { name: 'Gold Ore',         top: 'gold_ore',         side: 'gold_ore',         bottom: 'gold_ore',         hardness: 2.80, solid: true,  opaque: true,  color: 0xc9a63a },
  [GLASS]:            { name: 'Glass',            top: 'glass',            side: 'glass',            bottom: 'glass',            hardness: 0.40, solid: true,  opaque: false, color: 0xd6ecff },
  [WATER]:            { name: 'Water',            top: 'water',            side: 'water',            bottom: 'water',            hardness: 0.00, solid: false, opaque: false, color: 0x3c78d0 },
  [FARMLAND]:         { name: 'Farmland',         top: 'farmland_top',     side: 'farmland_side',    bottom: 'dirt',             hardness: 0.55, solid: true,  opaque: true,  color: 0x5e3e24 },
  [WOOL]:             { name: 'White Wool',       top: 'wool',             side: 'wool',             bottom: 'wool',             hardness: 0.45, solid: true,  opaque: true,  color: 0xebe8e1 },
  [BERRY_BUSH_RIPE]:  { name: 'Wild Berry Bush',  top: 'berry_bush_ripe',  side: 'berry_bush_ripe',  bottom: 'berry_bush_empty', hardness: 0.25, solid: false, opaque: false, color: 0xb81d4a },
  [BERRY_BUSH_EMPTY]: { name: 'Berry Bush',       top: 'berry_bush_empty', side: 'berry_bush_empty', bottom: 'berry_bush_empty', hardness: 0.25, solid: false, opaque: false, color: 0x2f6b32 },
  [PINE_WOOD]:        { name: 'Pine Log',         top: 'log_pine_top',     side: 'log_pine_side',    bottom: 'log_pine_top',     hardness: 1.00, solid: true,  opaque: true,  color: 0x473422 },
  [PINE_LEAVES]:      { name: 'Pine Leaves',      top: 'leaves_pine',      side: 'leaves_pine',      bottom: 'leaves_pine',      hardness: 0.25, solid: true,  opaque: true,  color: 0x22421a },
  [BIRCH_WOOD]:       { name: 'Birch Log',        top: 'log_birch_top',    side: 'log_birch_side',   bottom: 'log_birch_top',    hardness: 1.00, solid: true,  opaque: true,  color: 0xcccccc },
  [BIRCH_LEAVES]:     { name: 'Birch Leaves',     top: 'leaves_birch',     side: 'leaves_birch',     bottom: 'leaves_birch',     hardness: 0.25, solid: true,  opaque: true,  color: 0x5a8f3c },
  [AUTUMN_LEAVES]:    { name: 'Autumn Leaves',    top: 'leaves_autumn',    side: 'leaves_autumn',    bottom: 'leaves_autumn',    hardness: 0.25, solid: true,  opaque: true,  color: 0xbf6a24 },
  [DOOR_BOTTOM]:      { name: 'Wooden Door',      top: 'planks',           side: 'door_bottom',      bottom: 'planks',           hardness: 1.20, solid: true,  opaque: false, color: 0x8b5a2b },
  [DOOR_TOP]:         { name: 'Wooden Door',      top: 'planks',           side: 'door_top',         bottom: 'planks',           hardness: 1.20, solid: true,  opaque: false, color: 0x8b5a2b },
  [DOOR_BOTTOM_OPEN]: { name: 'Open Door',        top: 'door_open',        side: 'door_open',        bottom: 'door_open',        hardness: 1.20, solid: false, opaque: false, color: 0x8b5a2b },
  [DOOR_TOP_OPEN]:    { name: 'Open Door',        top: 'door_open',        side: 'door_open',        bottom: 'door_open',        hardness: 1.20, solid: false, opaque: false, color: 0x8b5a2b },
  [SNOW]:             { name: 'Snow',             top: 'snow',             side: 'snow',             bottom: 'snow',             hardness: 0.35, solid: true,  opaque: true,  color: 0xf0f6ff },
  [TERRACOTTA]:       { name: 'Canyon Rock',      top: 'terracotta',       side: 'terracotta',       bottom: 'terracotta',       hardness: 1.40, solid: true,  opaque: true,  color: 0xb66040 },
  [WOOD_WINDOW]:      { name: 'Wooden Window',    top: 'planks',           side: 'wood_window',      bottom: 'planks',           hardness: 0.65, solid: true,  opaque: false, color: 0xa88254 },
  [GLASS_WINDOW]:     { name: 'Glass Window',     top: 'glass_window',     side: 'glass_window',     bottom: 'glass_window',     hardness: 0.40, solid: true,  opaque: false, color: 0xc8ebff }
};

/* ------------------------------------------------------------------ */
/*  Noise helpers                                                     */
/* ------------------------------------------------------------------ */
function hash2(x, y, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^ Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function hash3(x, y, z, seed) {
  let h = Math.imul(x | 0, 374761393) ^ Math.imul(y | 0, 668265263) ^
          Math.imul(z | 0, 2147483647) ^ Math.imul(seed | 0, 1442695040);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

const smooth = (t) => t * t * (3 - 2 * t);

function valueNoise2(x, y, seed) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = smooth(xf), v = smooth(yf);
  const a = hash2(xi, yi, seed);
  const b = hash2(xi + 1, yi, seed);
  const c = hash2(xi, yi + 1, seed);
  const d = hash2(xi + 1, yi + 1, seed);
  return (a * (1 - u) + b * u) * (1 - v) + (c * (1 - u) + d * u) * v;
}

function fbm2(x, y, seed, octaves) {
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2(x * freq, y * freq, seed + i * 131) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

function valueNoise3(x, y, z, seed) {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = smooth(xf), v = smooth(yf), w = smooth(zf);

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
  let amp = 1, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise3(x * freq, y * freq, z * freq, seed + i * 97) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}

/* ------------------------------------------------------------------ */
/*  Chunk                                                             */
/* ------------------------------------------------------------------ */
class Chunk {
  constructor(cx, cz, cy = null) {
    this.cx = cx;
    this.cy = cy;
    this.cz = cz;
    this.isCubic = cy !== null;
    this.height = this.isCubic ? CHUNK_SIZE : WORLD_HEIGHT;
    this.data = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE * this.height);
    this.meshes = new Map();
  }
  index(x, y, z) {
    return x + z * CHUNK_SIZE + y * CHUNK_SIZE * CHUNK_SIZE;
  }
}

/* ------------------------------------------------------------------ */
/*  World                                                             */
/* ------------------------------------------------------------------ */
export class World {
  constructor(scene) {
    this.scene = scene;
    this.group = new THREE.Group();
    this.group.name = 'voxel-world';
    scene.add(this.group);

    this.worldSize = WORLD_SIZE;
    this.chunksX = this.worldSize / CHUNK_SIZE;
    this.chunksZ = this.worldSize / CHUNK_SIZE;
    this.streamingMode = false;
    this.streamingChunks = new Map();
    this.chunks = [];
    this.dirtyChunks = new Set();
    this.modifiedBlocks = new Map();
    this.berryTimers = new Map();
    this.doorOwners = new Map();
    this.treePositions = [];
    this.seed = 0;

    this.atlas = createBlockAtlas();
    this.geometryCache = new Map();
    this.materialCache = new Map();
    this.grassBlades = new GrassBlades();
    this.stylizedWater = new StylizedWater();

    for (let cz = 0; cz < this.chunksZ; cz++) {
      for (let cx = 0; cx < this.chunksX; cx++) {
        this.chunks.push(new Chunk(cx, cz));
      }
    }

    this.generate();

    for (let i = 0; i < this.chunks.length; i++) {
      this.buildChunkMesh(this.chunks[i]);
    }
  }

  getChunk(cx, cz, cy = 0) {
    if (this.streamingMode) {
      return this.streamingChunks.get(`${cx},${cy},${cz}`) || null;
    }
    if (cx < 0 || cz < 0 || cx >= this.chunksX || cz >= this.chunksZ) return null;
    return this.chunks[cz * this.chunksX + cx] || null;
  }

  enableStreamingMode(worldSize = 8192, seed = 0) {
    for (const chunk of this.chunks) {
      for (const mesh of chunk.meshes.values()) {
        this.group.remove(mesh);
        if (mesh.dispose) mesh.dispose();
      }
      chunk.meshes.clear();
    }
    for (const chunk of this.streamingChunks.values()) {
      for (const mesh of chunk.meshes.values()) {
        this.group.remove(mesh);
        if (mesh.dispose) mesh.dispose();
      }
      chunk.meshes.clear();
    }
    this.chunks = [];
    this.streamingChunks.clear();
    this.dirtyChunks.clear();
    this.modifiedBlocks.clear();
    this.berryTimers.clear();
    this.doorOwners.clear();

    this.streamingMode = true;
    this.worldSize = worldSize;
    this.chunksX = Math.floor(worldSize / CHUNK_SIZE);
    this.chunksZ = Math.floor(worldSize / CHUNK_SIZE);
    this.seed = seed | 0;
  }

  hasStreamingChunk(cx, cy, cz) {
    return this.streamingChunks.has(`${cx},${cy},${cz}`);
  }

  setCubicChunkData(cx, cy, cz, uint8Data, immediate = false) {
    if (!this.streamingMode) return;
    const key = `${cx},${cy},${cz}`;
    let chunk = this.streamingChunks.get(key);
    if (!chunk) {
      chunk = new Chunk(cx, cz, cy);
      this.streamingChunks.set(key, chunk);
    }
    chunk.data.set(uint8Data);
    if (immediate) {
      this.buildChunkMesh(chunk);
    } else {
      this.dirtyChunks.add(key);
    }
  }

  /**
   * Generates missing cubic chunks locally on the client from `this.seed`
   * and overlays sparse modified voxels streamed from the backend.
   */
  generateStreamingChunksAround(centerCx, centerCy, centerCz, radius = 6, yRadius = 5, deltas = []) {
    if (!this.streamingMode) return;
    const minCy = Math.floor(MIN_Y / CHUNK_SIZE);
    const maxCy = Math.floor((MAX_Y - 1) / CHUNK_SIZE);

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        for (let dy = -yRadius; dy <= yRadius; dy++) {
          const cy = centerCy + dy;
          if (cy < minCy || cy > maxCy) continue;
          const key = `${cx},${cy},${cz}`;
          if (this.streamingChunks.has(key)) continue;
          const data = generateCubicChunk(this.seed, cx, cy, cz);
          this.setCubicChunkData(cx, cy, cz, data, false);
        }
      }
    }

    if (Array.isArray(deltas) && deltas.length > 0) {
      for (const entry of deltas) {
        if (!Array.isArray(entry) || entry.length < 4) continue;
        const [bx, by, bz, type] = entry;
        this.setBlock(bx, by, bz, type, false);
      }
    }
  }

  unloadFarChunks(centerCx, centerCy, centerCz, keepRadius = 6, keepYRadius = 5) {
    if (!this.streamingMode) return;
    for (const [key, chunk] of this.streamingChunks.entries()) {
      if (
        Math.abs(chunk.cx - centerCx) > keepRadius ||
        Math.abs((chunk.cy ?? 0) - centerCy) > keepYRadius ||
        Math.abs(chunk.cz - centerCz) > keepRadius
      ) {
        for (const mesh of chunk.meshes.values()) {
          this.group.remove(mesh);
          if (mesh.dispose) mesh.dispose();
        }
        chunk.meshes.clear();
        this.streamingChunks.delete(key);
      }
    }
  }

  /* -------------------- raw storage (no dirty flag) -------------------- */
  getRaw(x, y, z) {
    if (x < 0 || z < 0 || x >= this.worldSize || z >= this.worldSize || y < 0 || y >= WORLD_HEIGHT) return AIR;
    const chunk = this.getChunk(x >> 4, z >> 4);
    if (!chunk) return AIR;
    return chunk.data[(x & 15) + (z & 15) * 16 + y * 256];
  }

  setRaw(x, y, z, type) {
    if (x < 0 || z < 0 || x >= this.worldSize || z >= this.worldSize || y < 0 || y >= WORLD_HEIGHT) return;
    const chunk = this.getChunk(x >> 4, z >> 4);
    if (!chunk) return;
    chunk.data[(x & 15) + (z & 15) * 16 + y * 256] = type;
  }

  /* -------------------- public accessors -------------------- */
  getBlock(x, y, z) {
    if (this.streamingMode) {
      if (y < MIN_Y) return STONE;
      if (y >= MAX_Y) return AIR;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cy = Math.floor(y / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      const chunk = this.streamingChunks.get(`${cx},${cy},${cz}`);
      if (!chunk) return AIR;
      const lx = x - cx * CHUNK_SIZE;
      const ly = y - cy * CHUNK_SIZE;
      const lz = z - cz * CHUNK_SIZE;
      return chunk.data[lx + lz * 16 + ly * 256];
    }
    if (y < 0) return STONE;
    if (y >= WORLD_HEIGHT) return AIR;
    if (x < 0 || z < 0 || x >= this.worldSize || z >= this.worldSize) return AIR;
    const chunk = this.getChunk(x >> 4, z >> 4);
    if (!chunk) return AIR;
    return chunk.data[(x & 15) + (z & 15) * 16 + y * 256];
  }

  isOpaque(type) {
    const def = BLOCK_DEFS[type];
    return !!(def && def.opaque);
  }

  isSolid(x, y, z) {
    const def = BLOCK_DEFS[this.getBlock(x, y, z)];
    return !!(def && def.solid);
  }

  setBlock(x, y, z, type, recordMod = true) {
    if (this.streamingMode) {
      if (y < MIN_Y || y >= MAX_Y) return false;
      const cx = Math.floor(x / CHUNK_SIZE);
      const cy = Math.floor(y / CHUNK_SIZE);
      const cz = Math.floor(z / CHUNK_SIZE);
      const chunk = this.streamingChunks.get(`${cx},${cy},${cz}`);
      if (!chunk) return false;
      const lx = x - cx * CHUNK_SIZE;
      const ly = y - cy * CHUNK_SIZE;
      const lz = z - cz * CHUNK_SIZE;
      const idx = lx + lz * 16 + ly * 256;
      if (chunk.data[idx] === type) return false;
      chunk.data[idx] = type;
      if (recordMod) {
        const key = `${x},${y},${z}`;
        this.modifiedBlocks.set(key, type);
        if (type !== BERRY_BUSH_EMPTY) this.berryTimers.delete(key);
        if (this.onBlockChange) this.onBlockChange(x, y, z, type);
      }
      this.dirtyChunks.add(`${cx},${cy},${cz}`);
      if (lx === 0) this.dirtyChunks.add(`${cx - 1},${cy},${cz}`);
      if (lx === 15) this.dirtyChunks.add(`${cx + 1},${cy},${cz}`);
      if (ly === 0) this.dirtyChunks.add(`${cx},${cy - 1},${cz}`);
      if (ly === 15) this.dirtyChunks.add(`${cx},${cy + 1},${cz}`);
      if (lz === 0) this.dirtyChunks.add(`${cx},${cy},${cz - 1}`);
      if (lz === 15) this.dirtyChunks.add(`${cx},${cy},${cz + 1}`);
      return true;
    }
    if (x < 0 || z < 0 || x >= this.worldSize || z >= this.worldSize || y < 0 || y >= WORLD_HEIGHT) return false;
    const cx = x >> 4;
    const cz = z >> 4;
    const lx = x & 15;
    const lz = z & 15;
    const chunk = this.getChunk(cx, cz);
    if (!chunk) return false;
    const idx = lx + lz * 16 + y * 256;
    if (chunk.data[idx] === type) return false;
    chunk.data[idx] = type;

    if (recordMod) {
      this.modifiedBlocks.set(`${x},${y},${z}`, type);
    }
    if (type !== BERRY_BUSH_EMPTY) {
      this.berryTimers.delete(`${x},${y},${z}`);
    }

    this.markDirty(cx, cz);
    if (lx === 0) this.markDirty(cx - 1, cz);
    if (lx === 15) this.markDirty(cx + 1, cz);
    if (lz === 0) this.markDirty(cx, cz - 1);
    if (lz === 15) this.markDirty(cx, cz + 1);

    // If a block was mined adjacent to or below water, flood water into the empty space at the same level
    if (type === AIR && recordMod && y <= WATER_LEVEL) {
      const hasWaterNeighbor =
        this.getBlock(x + 1, y, z) === WATER ||
        this.getBlock(x - 1, y, z) === WATER ||
        this.getBlock(x, y, z + 1) === WATER ||
        this.getBlock(x, y, z - 1) === WATER ||
        this.getBlock(x, y + 1, z) === WATER;
      if (hasWaterNeighbor) {
        this.fillWaterFrom(x, y, z);
      }
    }
    return true;
  }

  fillWaterFrom(startX, startY, startZ, maxBlocks = 128) {
    const queue = [[startX, startY, startZ]];
    const visited = new Set([`${startX},${startY},${startZ}`]);
    let filled = 0;

    while (queue.length > 0 && filled < maxBlocks) {
      const [wx, wy, wz] = queue.shift();
      if (wy < 0 || wy > WATER_LEVEL) continue;
      if (this.getBlock(wx, wy, wz) !== AIR) continue;

      this.setBlock(wx, wy, wz, WATER, true);
      filled++;

      const neighbors = [
        [wx + 1, wy, wz],
        [wx - 1, wy, wz],
        [wx, wy, wz + 1],
        [wx, wy, wz - 1],
        [wx, wy - 1, wz],
      ];
      for (const [nx, ny, nz] of neighbors) {
        if (ny < 0 || ny > WATER_LEVEL) continue;
        const k = `${nx},${ny},${nz}`;
        if (visited.has(k)) continue;
        visited.add(k);
        if (this.getBlock(nx, ny, nz) === AIR) {
          queue.push([nx, ny, nz]);
        }
      }
    }
  }

  harvestBerryBush(x, y, z) {
    if (this.getBlock(x, y, z) !== BERRY_BUSH_RIPE) return false;
    this.setBlock(x, y, z, BERRY_BUSH_EMPTY, true);
    // Regrow berries after 24–38 seconds
    this.berryTimers.set(`${x},${y},${z}`, 24 + Math.random() * 14);
    return true;
  }

  markDirty(cx, cz) {
    if (cx < 0 || cz < 0 || cx >= this.chunksX || cz >= this.chunksZ) return;
    if (this.streamingMode) {
      this.dirtyChunks.add(`${cx},${cz}`);
    } else {
      this.dirtyChunks.add(cz * this.chunksX + cx);
    }
  }

  getSurfaceHeight(x, z, nearY = null) {
    if (this.streamingMode) {
      const topY = nearY !== null ? Math.min(MAX_Y - 1, Math.floor(nearY) + 64) : 160;
      const botY = nearY !== null ? Math.max(MIN_Y, Math.floor(nearY) - 64) : -128;
      for (let y = topY; y >= botY; y--) {
        const t = this.getBlock(x, y, z);
        if (t !== AIR && t !== WATER && t !== BERRY_BUSH_RIPE && t !== BERRY_BUSH_EMPTY) return y;
      }
      return 0;
    }
    for (let y = WORLD_HEIGHT - 1; y >= 0; y--) {
      const t = this.getBlock(x, y, z);
      if (t !== AIR && t !== WATER && t !== BERRY_BUSH_RIPE && t !== BERRY_BUSH_EMPTY) return y;
    }
    return 0;
  }

  /**
   * Finds a guaranteed safe surface Y with 2 blocks of non-solid headroom at (x, z).
   */
  getSafeSpawnY(x, z) {
    const bx = Math.max(1, Math.min((this.worldSize || WORLD_SIZE) - 2, Math.floor(x)));
    const bz = Math.max(1, Math.min((this.worldSize || WORLD_SIZE) - 2, Math.floor(z)));
    const surfaceY = this.getSurfaceHeight(bx, bz);
    let y = Math.max(1, surfaceY + 1);
    while (y < WORLD_HEIGHT - 2) {
      if (!this.isSolid(bx, y, bz) && !this.isSolid(bx, y + 1, bz)) {
        return y + 0.1;
      }
      y++;
    }
    return Math.max(1, surfaceY + 1.4);
  }

  /**
   * Returns true if there is any solid block above the given position
   * up to the top of the world (underground cave or under a roof/shelter).
   */
  isLeaves(type) {
    return type === LEAVES || type === PINE_LEAVES || type === BIRCH_LEAVES || type === AUTUMN_LEAVES;
  }

  isShelteredOrUnderground(x, y, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const startY = Math.max(0, Math.floor(y + 1.85));
    for (let by = startY; by < WORLD_HEIGHT; by++) {
      if (this.isSolid(bx, by, bz) && !this.isLeaves(this.getBlock(bx, by, bz))) {
        return true;
      }
    }
    return false;
  }

  serializeState() {
    const blocks = [];
    for (const [key, type] of this.modifiedBlocks) {
      const [x, y, z] = key.split(',').map(Number);
      blocks.push([x, y, z, type]);
    }
    const berryTimers = [];
    for (const [key, timeLeft] of this.berryTimers) {
      berryTimers.push([key, Math.max(0.1, Number(timeLeft.toFixed(2)))]);
    }
    const doorOwners = Array.from(this.doorOwners.entries());
    return { seed: this.seed, blocks, berryTimers, doorOwners };
  }

  reset(newSeed = 0) {
    this.seed = newSeed | 0;
    this.modifiedBlocks.clear();
    this.berryTimers.clear();
    this.doorOwners.clear();
    this.dirtyChunks.clear();
    this.treePositions = [];

    for (let i = 0; i < this.chunks.length; i++) {
      const chunk = this.chunks[i];
      for (const mesh of chunk.meshes.values()) {
        this.group.remove(mesh);
        if (mesh.dispose) mesh.dispose();
      }
      chunk.meshes.clear();
      chunk.data.fill(AIR);
    }

    this.generate();

    for (let i = 0; i < this.chunks.length; i++) {
      this.buildChunkMesh(this.chunks[i]);
    }
  }

  applySavedState(data) {
    if (!data) return;
    if (typeof data.seed === 'number' && (data.seed | 0) !== this.seed) {
      this.reset(data.seed | 0);
    }
    if (Array.isArray(data.blocks)) {
      for (const entry of data.blocks) {
        if (!Array.isArray(entry) || entry.length < 4) continue;
        const [x, y, z, type] = entry;
        this.setBlock(x, y, z, type, true);
      }
    }
    this.berryTimers.clear();
    if (Array.isArray(data.berryTimers)) {
      for (const entry of data.berryTimers) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const [key, timeLeft] = entry;
        const [x, y, z] = key.split(',').map(Number);
        if (this.getBlock(x, y, z) === BERRY_BUSH_EMPTY && typeof timeLeft === 'number') {
          this.berryTimers.set(key, Math.max(0.1, timeLeft));
        }
      }
    }
    this.doorOwners.clear();
    if (Array.isArray(data.doorOwners)) {
      for (const [key, ownerId] of data.doorOwners) {
        if (typeof key === 'string' && typeof ownerId === 'string') {
          this.doorOwners.set(key, ownerId);
        }
      }
    }
    // Immediately rebuild any dirty chunks from loaded save
    for (const key of this.dirtyChunks) {
      const chunk = this.chunks[key];
      if (chunk) this.buildChunkMesh(chunk);
    }
    this.dirtyChunks.clear();
  }

  /* ------------------------------------------------------------------ */
  /*  Terrain generation                                                */
  /* ------------------------------------------------------------------ */
  generate() {
    const s = this.seed | 0;
    const heights = new Int32Array(WORLD_SIZE * WORLD_SIZE);

    for (let z = 0; z < WORLD_SIZE; z++) {
      for (let x = 0; x < WORLD_SIZE; x++) {
        const base = fbm2(x * 0.045, z * 0.045, 11 + s, 4);
        const hills = fbm2(x * 0.013 + 30.5, z * 0.013 + 30.5, 23 + s, 3);
        let h = Math.round(8 + base * 14 + hills * 11);
        if (h < 4) h = 4;
        if (h > WORLD_HEIGHT - 14) h = WORLD_HEIGHT - 14;
        heights[z * WORLD_SIZE + x] = h;
      }
    }

    for (let z = 0; z < WORLD_SIZE; z++) {
      for (let x = 0; x < WORLD_SIZE; x++) {
        const h = heights[z * WORLD_SIZE + x];
        const beach = h <= WATER_LEVEL + 1;

        for (let y = 0; y <= h; y++) {
          let type;
          if (y === h) type = beach ? SAND : GRASS;
          else if (y >= h - 3) type = beach ? SAND : DIRT;
          else type = STONE;

          if (type === STONE && y < 30) {
            const r = hash3(x, y, z, 77 + s);
            if (r < 0.010) type = COAL_ORE;
            else if (r < 0.020 && y < 22) type = IRON_ORE;
            else if (r < 0.023 && y < 14) type = GOLD_ORE;
          }

          if (y > 1 && y < h - 2 && type !== AIR) {
            const c = fbm3(x * 0.09, y * 0.13, z * 0.09, 31 + s, 2);
            if (c > 0.645) type = AIR;
          }

          this.setRaw(x, y, z, type);
        }

        for (let y = h + 1; y <= WATER_LEVEL; y++) {
          this.setRaw(x, y, z, WATER);
        }
      }
    }

    /* ---------- Trees ---------- */
    this.treePositions = [];
    for (let z = 2; z < WORLD_SIZE - 2; z++) {
      for (let x = 2; x < WORLD_SIZE - 2; x++) {
        if (x >= MANSION_ORIGIN.x - 3 && x <= MANSION_ORIGIN.x + MANSION_SIZE.w + 3 &&
            z >= MANSION_ORIGIN.z - 3 && z <= MANSION_ORIGIN.z + MANSION_SIZE.d + 3) continue;
        const h = heights[z * WORLD_SIZE + x];
        if (h <= WATER_LEVEL + 1) continue;
        if (this.getRaw(x, h, z) !== GRASS) continue;

        const forest = fbm2(x * 0.02 + 50.5, z * 0.02 + 50.5, 3 + s, 2) > 0.52;
        const chance = forest ? 0.055 : 0.012;
        if (hash2(x, z, 1234 + s) >= chance) continue;

        let tooClose = false;
        for (const p of this.treePositions) {
          if (Math.abs(p[0] - x) <= 2 && Math.abs(p[2] - z) <= 2) { tooClose = true; break; }
        }
        if (tooClose) continue;

        this.treePositions.push([x, h, z]);
        const rTreeType = hash2(x, z, 9999 + s);
        let treeType = 'oak';
        if (rTreeType > 0.85) treeType = 'autumn';
        else if (rTreeType > 0.65) treeType = 'birch';
        else if (rTreeType > 0.40) treeType = 'pine';

        this.buildTree(x, h + 1, z, forest, treeType);
      }
    }

    /* ---------- Wild Berry Bushes ---------- */
    const bushPositions = [];
    for (let z = 2; z < WORLD_SIZE - 2; z++) {
      for (let x = 2; x < WORLD_SIZE - 2; x++) {
        // Keep immediate spawn tile and mansion footprint clear
        if (Math.abs(x - 24) <= 1 && Math.abs(z - 24) <= 1) continue;
        if (x >= MANSION_ORIGIN.x - 2 && x <= MANSION_ORIGIN.x + MANSION_SIZE.w + 2 &&
            z >= MANSION_ORIGIN.z - 2 && z <= MANSION_ORIGIN.z + MANSION_SIZE.d + 2) continue;
        const h = heights[z * WORLD_SIZE + x];
        if (h <= WATER_LEVEL + 1 || h + 1 >= WORLD_HEIGHT) continue;
        if (this.getRaw(x, h, z) !== GRASS) continue;
        if (this.getRaw(x, h + 1, z) !== AIR) continue;

        // Deterministic scatter across grass biomes (~2.8% chance with spacing)
        if (hash2(x, z, 7719 + s) >= 0.028) continue;

        let tooClose = false;
        for (const bp of bushPositions) {
          if (Math.abs(bp[0] - x) <= 2 && Math.abs(bp[1] - z) <= 2) { tooClose = true; break; }
        }
        if (tooClose) continue;

        bushPositions.push([x, z]);
        this.setRaw(x, h + 1, z, BERRY_BUSH_RIPE);
      }
    }

    /* ---------- Ruins & Mansion ---------- */
    this.buildRuin(9, 34);
    this.buildRuin(37, 12);
    this.buildRuin(80, 22);
    this.buildMansion(MANSION_ORIGIN.x, MANSION_ORIGIN.z);
  }

  buildMansion(ox, oz) {
    const W = MANSION_SIZE.w;
    const D = MANSION_SIZE.d;
    const centerGround = this.getSurfaceHeight(ox + Math.floor(W / 2), oz + Math.floor(D / 2));
    const baseY = Math.max(WATER_LEVEL + 2, Math.min(WORLD_HEIGHT - 16, centerGround));

    // Clear air volume above terrace & build cobblestone foundation
    for (let dz = -2; dz <= D + 1; dz++) {
      for (let dx = -2; dx <= W + 1; dx++) {
        const wx = ox + dx;
        const wz = oz + dz;
        const isTerrace = dx >= -1 && dx <= W && dz >= -1 && dz <= D;
        if (isTerrace) {
          for (let y = Math.max(1, baseY - 6); y <= baseY; y++) {
            this.setRaw(wx, y, wz, y === baseY && dx >= 1 && dx <= W - 2 && dz >= 1 && dz <= D - 2 ? PLANKS : COBBLESTONE);
          }
        }
        for (let y = baseY + 1; y < WORLD_HEIGHT; y++) {
          this.setRaw(wx, y, wz, AIR);
        }
      }
    }

    // Ground floor walls (y = baseY + 1 .. baseY + 4)
    for (let dy = 1; dy <= 4; dy++) {
      const y = baseY + dy;
      for (let dz = 0; dz < D; dz++) {
        for (let dx = 0; dx < W; dx++) {
          const isEdge = dx === 0 || dx === W - 1 || dz === 0 || dz === D - 1;
          if (!isEdge) continue;
          const isCorner = (dx === 0 || dx === W - 1) && (dz === 0 || dz === D - 1);
          this.setRaw(ox + dx, y, oz + dz, isCorner ? WOOD : dy === 1 ? COBBLESTONE : PLANKS);
        }
      }
    }

    // Ground floor windows
    const frontBackWinX = [3, 4, 10, 11];
    for (const dx of frontBackWinX) {
      this.setRaw(ox + dx, baseY + 2, oz, WOOD_WINDOW);
      this.setRaw(ox + dx, baseY + 3, oz, GLASS_WINDOW);
      this.setRaw(ox + dx, baseY + 2, oz + D - 1, WOOD_WINDOW);
      this.setRaw(ox + dx, baseY + 3, oz + D - 1, GLASS_WINDOW);
    }
    const sideWinZ = [3, 4, 8, 9];
    for (const dz of sideWinZ) {
      this.setRaw(ox, baseY + 2, oz + dz, GLASS_WINDOW);
      this.setRaw(ox, baseY + 3, oz + dz, WOOD_WINDOW);
      this.setRaw(ox + W - 1, baseY + 2, oz + dz, GLASS_WINDOW);
      this.setRaw(ox + W - 1, baseY + 3, oz + dz, WOOD_WINDOW);
    }

    // Front entrance door + porch steps
    const doorX = ox + Math.floor(W / 2);
    this.setRaw(doorX, baseY + 1, oz, DOOR_BOTTOM);
    this.setRaw(doorX, baseY + 2, oz, DOOR_TOP);
    this.setRaw(doorX - 1, baseY, oz - 1, COBBLESTONE);
    this.setRaw(doorX, baseY, oz - 1, COBBLESTONE);
    this.setRaw(doorX + 1, baseY, oz - 1, COBBLESTONE);

    // Interior staircase to 2nd floor
    for (let s = 0; s < 4; s++) {
      this.setRaw(ox + 10 + s, baseY + 1 + s, oz + D - 3, PLANKS);
      this.setRaw(ox + 10 + s, baseY + 1 + s, oz + D - 2, PLANKS);
    }

    // Second floor deck & walls (y = baseY + 5 .. baseY + 8)
    for (let dz = 0; dz < D; dz++) {
      for (let dx = 0; dx < W; dx++) {
        const isStairGap = dz >= D - 3 && dz <= D - 2 && dx >= 10 && dx <= 13;
        if (!isStairGap) {
          this.setRaw(ox + dx, baseY + 5, oz + dz, PLANKS);
        }
      }
    }
    for (let dy = 6; dy <= 8; dy++) {
      const y = baseY + dy;
      for (let dz = 0; dz < D; dz++) {
        for (let dx = 0; dx < W; dx++) {
          const isEdge = dx === 0 || dx === W - 1 || dz === 0 || dz === D - 1;
          if (!isEdge) continue;
          const isCorner = (dx === 0 || dx === W - 1) && (dz === 0 || dz === D - 1);
          this.setRaw(ox + dx, y, oz + dz, isCorner ? WOOD : PLANKS);
        }
      }
    }

    // Second floor windows & front balcony
    for (const dx of frontBackWinX) {
      this.setRaw(ox + dx, baseY + 7, oz, GLASS_WINDOW);
      this.setRaw(ox + dx, baseY + 7, oz + D - 1, GLASS_WINDOW);
    }
    for (const dz of sideWinZ) {
      this.setRaw(ox, baseY + 7, oz + dz, GLASS_WINDOW);
      this.setRaw(ox + W - 1, baseY + 7, oz + dz, GLASS_WINDOW);
    }
    for (let dx = 5; dx <= 9; dx++) {
      this.setRaw(ox + dx, baseY + 5, oz - 1, PLANKS);
      if (dx === 5 || dx === 9) {
        this.setRaw(ox + dx, baseY + 6, oz - 1, WOOD);
      }
    }
    this.setRaw(doorX, baseY + 6, oz, DOOR_BOTTOM);
    this.setRaw(doorX, baseY + 7, oz, DOOR_TOP);

    // Pitched gable roof (y = baseY + 9 .. baseY + 12)
    for (let step = 0; step <= 4; step++) {
      const y = baseY + 9 + step;
      if (y >= WORLD_HEIGHT) break;
      const zMin = step;
      const zMax = D - 1 - step;
      if (zMin > zMax) break;
      for (let dx = 0; dx < W; dx++) {
        for (let dz = zMin; dz <= zMax; dz++) {
          if (dz === zMin || dz === zMax || step === 4) {
            this.setRaw(ox + dx, y, oz + dz, WOOD);
          }
        }
      }
    }
  }

  buildTree(x, y, z, forest, treeType) {
    const r = hash2(x, z, 55);

    let trunkH;
    let trunkType = WOOD;
    let leafType = LEAVES;

    if (treeType === 'pine') {
      trunkType = PINE_WOOD;
      leafType = PINE_LEAVES;
      trunkH = 6 + Math.floor(r * 3);
      for (let i = 0; i < trunkH; i++) {
        if (this.getRaw(x, y + i, z) !== trunkType) this.setRaw(x, y + i, z, trunkType);
      }
      for (let dy = 2; dy <= trunkH + 1; dy++) {
        const radius = Math.max(0, 2.5 - (dy / trunkH) * 2.5);
        const ir = Math.ceil(radius);
        for (let dx = -ir; dx <= ir; dx++) {
          for (let dz = -ir; dz <= ir; dz++) {
            if (dx * dx + dz * dz > radius * radius + 0.5) continue;
            const lx = x + dx, ly = y + dy, lz = z + dz;
            if (dx === 0 && dz === 0 && dy < trunkH) continue;
            if (this.getRaw(lx, ly, lz) === AIR) this.setRaw(lx, ly, lz, leafType);
          }
        }
      }
      return;
    } else if (treeType === 'birch') {
      trunkType = BIRCH_WOOD;
      leafType = BIRCH_LEAVES;
      trunkH = 5 + Math.floor(r * 2);
    } else if (treeType === 'autumn') {
      trunkType = WOOD;
      leafType = AUTUMN_LEAVES;
      trunkH = (forest ? 5 : 4) + Math.floor(r * 2);
    } else {
      trunkType = WOOD;
      leafType = LEAVES;
      trunkH = (forest ? 5 : 4) + Math.floor(r * 2);
    }

    for (let i = 0; i < trunkH; i++) {
      if (this.getRaw(x, y + i, z) !== trunkType) this.setRaw(x, y + i, z, trunkType);
    }

    const leafBase = y + trunkH - 2;
    for (let dy = -1; dy <= 2; dy++) {
      const radius = dy <= 0 ? 2 : dy === 1 ? 2 : 1;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          if (dx * dx + dz * dz > radius * radius + 1) continue;
          if (Math.abs(dx) === 2 && Math.abs(dz) === 2 && dy > 0) continue;
          const lx = x + dx, ly = leafBase + dy, lz = z + dz;
          if (this.getRaw(lx, ly, lz) === AIR) this.setRaw(lx, ly, lz, leafType);
        }
      }
    }
  }

  buildRuin(ox, oz) {
    const groundY = this.getSurfaceHeight(ox, oz);
    if (groundY <= WATER_LEVEL) return;

    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const x = ox + dx, z = oz + dz;
        const y = this.getSurfaceHeight(x, z);
        if (y <= WATER_LEVEL) continue;
        this.setRaw(x, y, z, COBBLESTONE);
      }
    }

    const wallH = 2 + Math.floor(hash2(ox, oz, 88) * 2);
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const isEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (!isEdge) continue;
        if (hash2(ox + dx, oz + dz, 21) < 0.28) continue;
        const x = ox + dx, z = oz + dz;
        const y = this.getSurfaceHeight(x, z);
        const hh = 1 + Math.floor(hash2(x, z, 33) * wallH);
        for (let i = 1; i <= hh; i++) {
          if (y + i < WORLD_HEIGHT) this.setRaw(x, y + i, z, COBBLESTONE);
        }
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Mesh building                                                     */
  /* ------------------------------------------------------------------ */
  getGeometry(type) {
    if (this.geometryCache.has(type)) return this.geometryCache.get(type);
    const def = BLOCK_DEFS[type];
    const isBush = type === BERRY_BUSH_RIPE || type === BERRY_BUSH_EMPTY;
    const geo = isBush
      ? new THREE.BoxGeometry(0.86, 0.86, 0.86)
      : new THREE.BoxGeometry(1, 1, 1);
    if (isBush) geo.translate(0, -0.07, 0);
    const uv = geo.attributes.uv;
    const faceTiles = [def.side, def.side, def.top, def.bottom, def.side, def.side];

    for (let f = 0; f < 6; f++) {
      const [gx, gy] = TILES[faceTiles[f]];
      const u0 = gx / ATLAS_GRID;
      const u1 = (gx + 1) / ATLAS_GRID;
      const v1 = 1 - gy / ATLAS_GRID;
      const v0 = 1 - (gy + 1) / ATLAS_GRID;
      for (let i = 0; i < 4; i++) {
        const idx = f * 4 + i;
        const ou = uv.getX(idx);
        const ov = uv.getY(idx);
        uv.setXY(idx, u0 + (u1 - u0) * ou, v0 + (v1 - v0) * ov);
      }
    }
    uv.needsUpdate = true;
    this.geometryCache.set(type, geo);
    return geo;
  }

  getMaterial(type) {
    if (this.materialCache.has(type)) return this.materialCache.get(type);
    let mat;
    if (type === WATER) {
      mat = this.stylizedWater.material;
    } else if (type === GLASS || type === WOOD_WINDOW || type === GLASS_WINDOW) {
      mat = new THREE.MeshLambertMaterial({
        map: this.atlas.texture,
        transparent: true,
        alphaTest: 0.05,
        depthWrite: false,
        side: THREE.DoubleSide
      });
    } else if (type === BERRY_BUSH_RIPE || type === BERRY_BUSH_EMPTY) {
      mat = new THREE.MeshLambertMaterial({
        map: this.atlas.texture,
        transparent: false,
        alphaTest: 0.5,
        side: THREE.DoubleSide
      });
    } else {
      mat = new THREE.MeshLambertMaterial({ map: this.atlas.texture });
    }
    this.materialCache.set(type, mat);
    return mat;
  }

  isVisible(x, y, z, type) {
    const nbs = [
      [1, 0, 0], [-1, 0, 0],
      [0, 1, 0], [0, -1, 0],
      [0, 0, 1], [0, 0, -1]
    ];
    for (let i = 0; i < 6; i++) {
      const n = this.getBlock(x + nbs[i][0], y + nbs[i][1], z + nbs[i][2]);
      if (n === AIR) return true;
      if (n === type) continue;
      if (!this.isOpaque(n)) return true;
    }
    return false;
  }

  buildChunkMesh(chunk) {
    for (const mesh of chunk.meshes.values()) {
      this.group.remove(mesh);
      if (mesh.dispose) mesh.dispose();
    }
    chunk.meshes.clear();

    const buckets = new Map();
    const grassTops = [];
    const waterBlocks = [];
    const baseX = chunk.cx * CHUNK_SIZE;
    const baseY = chunk.isCubic ? chunk.cy * CHUNK_SIZE : 0;
    const baseZ = chunk.cz * CHUNK_SIZE;
    const height = chunk.height || WORLD_HEIGHT;

    for (let ly = 0; ly < height; ly++) {
      const wy = baseY + ly;
      for (let z = 0; z < CHUNK_SIZE; z++) {
        for (let x = 0; x < CHUNK_SIZE; x++) {
          const type = chunk.data[x + z * 16 + ly * 256];
          if (type === AIR || type === DOOR_BOTTOM_OPEN || type === DOOR_TOP_OPEN) continue;
          const wx = baseX + x;
          const wz = baseZ + z;
          if (!this.isVisible(wx, wy, wz, type)) continue;

          if (type === WATER) {
            waterBlocks.push(wx, wy, wz);
            continue;
          }

          let arr = buckets.get(type);
          if (!arr) { arr = []; buckets.set(type, arr); }
          arr.push(wx + 0.5, wy + 0.5, wz + 0.5);

          if (type === GRASS) {
            const above = this.getBlock(wx, wy + 1, wz);
            if (!this.isOpaque(above) && above !== WATER) {
              grassTops.push(wx, wy + 1, wz);
            }
          }
        }
      }
    }

    const dummy = new THREE.Object3D();

    for (const [type, arr] of buckets) {
      const count = arr.length / 3;
      if (count === 0) continue;
      const geo = this.getGeometry(type);
      const mat = this.getMaterial(type);
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;

      for (let i = 0; i < count; i++) {
        dummy.position.set(arr[i * 3], arr[i * 3 + 1], arr[i * 3 + 2]);
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();

      this.group.add(mesh);
      chunk.meshes.set(type, mesh);
    }

    if (grassTops.length > 0) {
      const grassMesh = this.grassBlades.buildChunkMesh(grassTops);
      if (grassMesh) {
        this.group.add(grassMesh);
        chunk.meshes.set('grass_blades', grassMesh);
      }
    }

    if (waterBlocks.length > 0) {
      const waterMesh = this.buildWaterMesh(waterBlocks);
      if (waterMesh) {
        this.group.add(waterMesh);
        chunk.meshes.set(WATER, waterMesh);
      }
    }
  }

  /**
   * Builds a single face-culled BufferGeometry mesh for all visible WATER
   * blocks in a chunk so connected water blocks have no internal walls.
   */
  buildWaterMesh(waterBlocks) {
    const positions = [];
    const normals = [];
    const indices = [];

    const pushQuad = (
      x0, y0, z0,
      x1, y1, z1,
      x2, y2, z2,
      x3, y3, z3,
      nx, ny, nz
    ) => {
      const base = positions.length / 3;
      positions.push(
        x0, y0, z0,
        x1, y1, z1,
        x2, y2, z2,
        x3, y3, z3
      );
      normals.push(
        nx, ny, nz,
        nx, ny, nz,
        nx, ny, nz,
        nx, ny, nz
      );
      indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const shouldEmit = (nx, ny, nz) => {
      const nb = this.getBlock(nx, ny, nz);
      return nb !== WATER && !this.isOpaque(nb);
    };

    for (let i = 0; i < waterBlocks.length; i += 3) {
      const wx = waterBlocks[i];
      const wy = waterBlocks[i + 1];
      const wz = waterBlocks[i + 2];

      if (shouldEmit(wx, wy + 1, wz)) {
        const y = wy + 1;
        pushQuad(wx, y, wz, wx, y, wz + 1, wx + 1, y, wz + 1, wx + 1, y, wz, 0, 1, 0);
      }
      if (shouldEmit(wx, wy - 1, wz)) {
        const y = wy;
        pushQuad(wx, y, wz, wx + 1, y, wz, wx + 1, y, wz + 1, wx, y, wz + 1, 0, -1, 0);
      }
      if (shouldEmit(wx + 1, wy, wz)) {
        const x = wx + 1;
        pushQuad(x, wy, wz + 1, x, wy, wz, x, wy + 1, wz, x, wy + 1, wz + 1, 1, 0, 0);
      }
      if (shouldEmit(wx - 1, wy, wz)) {
        const x = wx;
        pushQuad(x, wy, wz, x, wy, wz + 1, x, wy + 1, wz + 1, x, wy + 1, wz, -1, 0, 0);
      }
      if (shouldEmit(wx, wy, wz + 1)) {
        const z = wz + 1;
        pushQuad(wx, wy, z, wx + 1, wy, z, wx + 1, wy + 1, z, wx, wy + 1, z, 0, 0, 1);
      }
      if (shouldEmit(wx, wy, wz - 1)) {
        const z = wz;
        pushQuad(wx + 1, wy, z, wx, wy, z, wx, wy + 1, z, wx + 1, wy + 1, z, 0, 0, -1);
      }
    }

    if (positions.length === 0) return null;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setIndex(indices);
    geo.computeBoundingSphere();

    const mesh = new THREE.Mesh(geo, this.getMaterial(WATER));
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    mesh.dispose = () => geo.dispose();
    return mesh;
  }

  syncGrassEnvironment(sunLight, rainAmount = 0) {
    this.grassBlades.syncEnvironment(sunLight, rainAmount);
  }

  triggerWaterRipple(x, z) {
    this.stylizedWater.triggerRipple(x, z);
  }

  update(dt = 0) {
    this.grassBlades.update(dt);
    this.stylizedWater.update(dt);
    // Regrow harvested berry bushes after their timer finishes
    if (dt > 0 && this.berryTimers.size > 0) {
      for (const [key, remaining] of this.berryTimers) {
        const next = remaining - dt;
        if (next <= 0) {
          this.berryTimers.delete(key);
          const [x, y, z] = key.split(',').map(Number);
          if (this.getBlock(x, y, z) === BERRY_BUSH_EMPTY) {
            this.setBlock(x, y, z, BERRY_BUSH_RIPE, true);
          }
        } else {
          this.berryTimers.set(key, next);
        }
      }
    }

    if (this.dirtyChunks.size === 0) return;
    let budget = this.streamingMode ? 8 : 3;
    for (const key of this.dirtyChunks) {
      this.dirtyChunks.delete(key);
      const chunk = this.streamingMode ? this.streamingChunks.get(key) : this.chunks[key];
      if (chunk) this.buildChunkMesh(chunk);
      if (--budget <= 0) break;
    }
  }
}