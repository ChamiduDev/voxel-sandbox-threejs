import * as THREE from 'three';
import { TILES, ATLAS_GRID, createBlockAtlas, mulberry32 } from './Textures.js';
import { GrassBlades } from './GrassBlades.js';
import { StylizedWater } from './WaterMaterial.js';
import { generateCubicChunk } from '../../../engine/src/world/TerrainGenerator.js';
import {
  CARDINAL_STEPS,
  WIRE_PORTS,
  isTurnWireMode,
  isValidWireMode,
  nextWireMode
} from '../../../engine/src/world/WireModes.js';

/* ------------------------------------------------------------------ */
/*  Constants                                                         */
/* ------------------------------------------------------------------ */
export const CHUNK_SIZE = 16;
export const WORLD_SIZE = 48;      // 3 x 3 chunks (local singleplayer)
export const WORLD_HEIGHT = 48;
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

export const LAMP_PALETTE = [
  { name: 'Warm White', hex: 0xffe49e },
  { name: 'Red',        hex: 0xff4d4d },
  { name: 'Orange',     hex: 0xff9436 },
  { name: 'Yellow',     hex: 0xffe838 },
  { name: 'Green',      hex: 0x4ade80 },
  { name: 'Cyan',       hex: 0x38bdf8 },
  { name: 'Blue',       hex: 0x6366f1 },
  { name: 'Purple',     hex: 0xe879f9 }
];

export function isDoorBlock(type) {
  return type === DOOR_BOTTOM || type === DOOR_TOP || type === DOOR_BOTTOM_OPEN || type === DOOR_TOP_OPEN;
}

export function isBedBlock(type) {
  return type === BED_PILLOW || type === BED_BODY;
}

export function isCraftingTableBlock(type) {
  return type === CRAFTING_TABLE;
}

export function isRedstonePowerSource(type) {
  return type === LEVER_ON || type === REDSTONE_WIRE_ON;
}

export function isRedstoneConductive(type) {
  return (
    type === REDSTONE_WIRE ||
    type === REDSTONE_WIRE_ON ||
    type === LEVER_OFF ||
    type === LEVER_ON ||
    type === REDSTONE_LAMP_OFF ||
    type === REDSTONE_LAMP_ON ||
    type === PROGRAMMABLE_BLOCK ||
    type === TNT
  );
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
  [CRAFTING_TABLE]:   { name: 'Crafting Table',   top: 'crafting_table_top', side: 'crafting_table_side', bottom: 'planks',      hardness: 1.00, solid: true,  opaque: true,  color: 0x9e7144 },
  [BED_PILLOW]:       { name: 'Bed Telepad',      top: 'bed_top_pillow',   side: 'bed_side',         bottom: 'planks',           hardness: 1.20, solid: true,  opaque: true,  color: 0xe8eef7 },
  [BED_BODY]:         { name: 'Bed Telepad',      top: 'bed_top_blanket',  side: 'bed_side',         bottom: 'planks',           hardness: 1.20, solid: true,  opaque: true,  color: 0xb83440 },
  [BRICKS]:           { name: 'Bricks',           top: 'bricks',           side: 'bricks',           bottom: 'bricks',           hardness: 1.80, solid: true,  opaque: true,  color: 0x9e4c3a },
  [STONE_BRICKS]:     { name: 'Stone Bricks',     top: 'stone_bricks',     side: 'stone_bricks',     bottom: 'stone_bricks',     hardness: 1.70, solid: true,  opaque: true,  color: 0x808286 },
  [MOSSY_COBBLESTONE]:{ name: 'Mossy Cobble',     top: 'mossy_cobble',     side: 'mossy_cobble',     bottom: 'mossy_cobble',     hardness: 1.60, solid: true,  opaque: true,  color: 0x5c7a56 },
  [GRAVEL]:           { name: 'Gravel',           top: 'gravel',           side: 'gravel',           bottom: 'gravel',           hardness: 0.55, solid: true,  opaque: true,  color: 0x827e7a },
  [CLAY]:             { name: 'Clay',             top: 'clay',             side: 'clay',             bottom: 'clay',             hardness: 0.55, solid: true,  opaque: true,  color: 0x9ea6b4 },
  [SANDSTONE]:        { name: 'Sandstone',        top: 'sandstone',        side: 'sandstone',        bottom: 'sandstone',        hardness: 1.10, solid: true,  opaque: true,  color: 0xdac692 },
  [OBSIDIAN]:         { name: 'Obsidian',         top: 'obsidian',         side: 'obsidian',         bottom: 'obsidian',         hardness: 5.50, solid: true,  opaque: true,  color: 0x1b142a },
  [GLOWSTONE]:        { name: 'Glowstone',        top: 'glowstone',        side: 'glowstone',        bottom: 'glowstone',        hardness: 0.65, solid: true,  opaque: true,  color: 0xe6be5a },
  [BOOKSHELF]:        { name: 'Bookshelf',        top: 'planks',           side: 'bookshelf',        bottom: 'planks',           hardness: 1.00, solid: true,  opaque: true,  color: 0xa28052 },
  [FURNACE]:          { name: 'Furnace',          top: 'furnace_side',     side: 'furnace_front',    bottom: 'furnace_side',     hardness: 1.80, solid: true,  opaque: true,  color: 0x7c7e82 },
  [CHEST]:            { name: 'Chest',            top: 'chest_side',       side: 'chest_front',      bottom: 'chest_side',       hardness: 1.20, solid: true,  opaque: true,  color: 0x9c6c36 },
  [TNT]:              { name: 'TNT',              top: 'tnt_top',          side: 'tnt_side',         bottom: 'tnt_top',          hardness: 0.35, solid: true,  opaque: true,  color: 0xc42a22 },
  [REDSTONE_WIRE]:    { name: 'Redstone Wire',    top: 'redstone_wire_off',side: 'redstone_wire_off_v',front: 'wire_stone_empty', back: 'wire_stone_empty', bottom: 'redstone_wire_off',hardness: 0.25, solid: true,  opaque: true,  color: 0x701212 },
  [REDSTONE_WIRE_ON]: { name: 'Redstone Wire (On)',top:'redstone_wire_off', side: 'redstone_wire_off_v', front: 'wire_stone_empty', back: 'wire_stone_empty', bottom: 'redstone_wire_off', hardness: 0.25, solid: true,  opaque: true,  color: 0x701212 },
  [LEVER_OFF]:        { name: 'Lever Switch',     top: 'lever_off',        side: 'lever_off',        bottom: 'cobblestone',      hardness: 0.45, solid: true,  opaque: true,  color: 0x727478 },
  [LEVER_ON]:         { name: 'Lever Switch (On)',top: 'lever_on',         side: 'lever_on',         bottom: 'cobblestone',      hardness: 0.45, solid: true,  opaque: true,  color: 0xee3e2a },
  [REDSTONE_LAMP_OFF]:{ name: 'Redstone Lamp',    top: 'redstone_lamp_off',side: 'redstone_lamp_off',bottom: 'redstone_lamp_off',hardness: 0.65, solid: true,  opaque: true,  color: 0x16181e },
  [REDSTONE_LAMP_ON]: { name: 'Redstone Lamp (On)',top:'redstone_lamp_on', side: 'redstone_lamp_on', bottom: 'redstone_lamp_on', hardness: 0.65, solid: true,  opaque: true,  color: 0xffe080 },
  [PROGRAMMABLE_BLOCK]:{name: 'Programmable Gate',top: 'programmable_block',side:'programmable_block',bottom:'programmable_block',hardness:1.20,solid:true, opaque: true,  color: 0x38daf5 },
  [GLOWING_LAMP]:     { name: 'Glowing Lamp',     top: 'glowing_lamp',     side: 'glowing_lamp',     bottom: 'glowing_lamp',     hardness: 0.65, solid: true,  opaque: true,  color: 0xffe49e }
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
    this.doorLocks = new Map();
    this.beds = new Map();
    this.bedCellToId = new Map();
    this.craftingTableLinks = new Map();
    this.waterFlowQueue = [];
    this.waterFlowSeen = new Set();
    this.waterTickAccum = 0;
    this.primedTnt = new Map();
    this.recentExplosions = new Map();
    this.programmableConfigs = new Map();
    this.wireAxes = new Map();
    this.lastWireAxis = 'x';
    this.blockColors = new Map();
    this.lampGlowMeshes = new Map();
    this._lampGlowGeo = new THREE.BoxGeometry(1.012, 1.012, 1.012);
    this.lampLights = Array.from({ length: 12 }, () => {
      const l = new THREE.PointLight(0xffe49e, 0, 14, 1.6);
      l.visible = false;
      this.scene.add(l);
      return l;
    });
    this._updatingRedstone = false;
    this.onExplosion = null;
    this.onTntIgnite = null;
    this.onTntFuseTick = null;
    this.onWireAxisChange = null;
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
    this.doorLocks.clear();
    this.beds.clear();
    this.bedCellToId.clear();
    this.craftingTableLinks.clear();
    this.wireAxes.clear();
    this.blockColors.clear();
    this.programmableConfigs.clear();
    for (const mesh of this.lampGlowMeshes.values()) {
      this.group.remove(mesh);
      mesh.material.dispose();
    }
    this.lampGlowMeshes.clear();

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
    if (type === 'wire_turn') {
      if (this.geometryCache.has('wire_turn')) return this.geometryCache.get('wire_turn');
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const uv = geo.attributes.uv;
      const faceTiles = [
        'redstone_wire_off_v', // +X (East)
        'wire_stone_empty',    // -X (West)
        'redstone_wire_turn',  // +Y (Top)
        'redstone_wire_turn',  // -Y (Bottom)
        'wire_stone_empty',    // +Z (South)
        'redstone_wire_off_v'  // -Z (North)
      ];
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
      this.geometryCache.set('wire_turn', geo);
      return geo;
    }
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
      this.syncLampVisual(x, y, z, type);
      if (recordMod && !this._updatingRedstone) {
        if (type === REDSTONE_WIRE) {
          this.wireAxes.set(`${x},${y},${z}`, this.lastWireAxis);
          if (this.onWireAxisChange) this.onWireAxisChange(x, y, z, this.lastWireAxis);
        } else if (type === AIR) {
          this.wireAxes.delete(`${x},${y},${z}`);
          this.blockColors.delete(`${x},${y},${z}`);
          this.programmableConfigs.delete(`${x},${y},${z}`);
        }
      }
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

    // Trigger downhill water flow & redstone simulation in singleplayer
    this.syncLampVisual(x, y, z, type);
    if (recordMod && !this._updatingRedstone) {
      if (type === REDSTONE_WIRE) {
        this.wireAxes.set(`${x},${y},${z}`, this.lastWireAxis);
      } else if (type === AIR) {
        this.wireAxes.delete(`${x},${y},${z}`);
        this.blockColors.delete(`${x},${y},${z}`);
        this.programmableConfigs.delete(`${x},${y},${z}`);
      }
      this.triggerRedstoneAround(x, y, z, type);
    }
    if (recordMod && !this.streamingMode) {
      if (type === WATER) {
        this.enqueueWaterFlow(x, y, z, 0);
      } else if (type === AIR) {
        const check = [
          [x + 1, y, z],
          [x - 1, y, z],
          [x, y, z + 1],
          [x, y, z - 1],
          [x, y + 1, z]
        ];
        for (const [nx, ny, nz] of check) {
          if (this.getBlock(nx, ny, nz) === WATER) {
            this.enqueueWaterFlow(nx, ny, nz, 0);
          }
        }
      }
    }
    return true;
  }

  enqueueWaterFlow(x, y, z, depth = 0) {
    if (y < 0 || y >= WORLD_HEIGHT) return;
    const key = `${x},${y},${z}`;
    if (this.waterFlowSeen.has(key)) return;
    this.waterFlowSeen.add(key);
    this.waterFlowQueue.push({ x, y, z, depth });
  }

  stepWaterFlow(maxOps = 32) {
    let ops = 0;
    while (this.waterFlowQueue.length > 0 && ops < maxOps) {
      const cell = this.waterFlowQueue.shift();
      this.waterFlowSeen.delete(`${cell.x},${cell.y},${cell.z}`);
      if (this.getBlock(cell.x, cell.y, cell.z) !== WATER) continue;
      ops++;

      // 1. Flow straight downhill first (resets horizontal spread budget)
      if (cell.y > 0 && this.getBlock(cell.x, cell.y - 1, cell.z) === AIR) {
        this.setBlock(cell.x, cell.y - 1, cell.z, WATER, true);
        this.enqueueWaterFlow(cell.x, cell.y - 1, cell.z, 0);
        continue;
      }

      // 2. Spread horizontally up to 7 blocks from source or waterfall drop
      if (cell.depth < 7) {
        const dirs = [
          [cell.x + 1, cell.y, cell.z],
          [cell.x - 1, cell.y, cell.z],
          [cell.x, cell.y, cell.z + 1],
          [cell.x, cell.y, cell.z - 1]
        ];
        for (const [nx, ny, nz] of dirs) {
          if (this.getBlock(nx, ny, nz) === AIR) {
            this.setBlock(nx, ny, nz, WATER, true);
            this.enqueueWaterFlow(nx, ny, nz, cell.depth + 1);
          }
        }
      }
    }
  }

  fillWaterFrom(startX, startY, startZ) {
    this.enqueueWaterFlow(startX, startY, startZ, 0);
  }

  triggerRedstoneAround(x, y, z, type) {
    if (isRedstoneConductive(type)) {
      this.updateRedstoneNetwork(x, y, z);
      return;
    }
    if (type === AIR) {
      const nbs = [
        [x + 1, y, z], [x - 1, y, z],
        [x, y + 1, z], [x, y - 1, z],
        [x, y, z + 1], [x, y, z - 1]
      ];
      for (const [nx, ny, nz] of nbs) {
        if (isRedstoneConductive(this.getBlock(nx, ny, nz))) {
          this.updateRedstoneNetwork(nx, ny, nz);
          return;
        }
      }
    }
  }

  cycleWireAxis(x, y, z) {
    const key = `${x},${y},${z}`;
    const cur = this.wireAxes.get(key) || 'x';
    const next = nextWireMode(cur);
    this.wireAxes.set(key, next);
    this.lastWireAxis = next;
    if (this.streamingMode) {
      this.dirtyChunks.add(`${Math.floor(x / CHUNK_SIZE)},${Math.floor(y / CHUNK_SIZE)},${Math.floor(z / CHUNK_SIZE)}`);
    } else {
      this.markDirty(x >> 4, z >> 4);
    }
    this.updateRedstoneNetwork(x, y, z);
    return next;
  }

  getWireSteps(x, y, z, type) {
    if (type === REDSTONE_WIRE || type === REDSTONE_WIRE_ON) {
      const mode = this.wireAxes.get(`${x},${y},${z}`) || 'x';
      const ports = WIRE_PORTS[mode] || WIRE_PORTS.x;
      return CARDINAL_STEPS.filter(([dir]) => ports.has(dir));
    }
    return CARDINAL_STEPS;
  }

  canWireConnectDir(oppDir, toX, toY, toZ, toType) {
    if (toType === REDSTONE_WIRE || toType === REDSTONE_WIRE_ON) {
      const mode = this.wireAxes.get(`${toX},${toY},${toZ}`) || 'x';
      const ports = WIRE_PORTS[mode] || WIRE_PORTS.x;
      return ports.has(oppDir);
    }
    return true;
  }

  getLampColor(x, y, z) {
    const idx = this.blockColors.get(`${x},${y},${z}`) || 0;
    return LAMP_PALETTE[idx % LAMP_PALETTE.length];
  }

  cycleLampColor(x, y, z) {
    const key = `${x},${y},${z}`;
    const next = ((this.blockColors.get(key) || 0) + 1) % LAMP_PALETTE.length;
    this.blockColors.set(key, next);
    const type = this.getBlock(x, y, z);
    this.syncLampVisual(x, y, z, type);
    return LAMP_PALETTE[next];
  }

  syncLampVisual(x, y, z, type) {
    const key = `${x},${y},${z}`;
    const existing = this.lampGlowMeshes.get(key);
    const isLit = type === REDSTONE_LAMP_ON || type === GLOWING_LAMP;
    if (!isLit) {
      if (existing) {
        this.group.remove(existing);
        existing.material.dispose();
        this.lampGlowMeshes.delete(key);
      }
      return;
    }
    const colorEntry = this.getLampColor(x, y, z);
    if (existing) {
      existing.material.color.setHex(colorEntry.hex);
    } else {
      const mat = new THREE.MeshBasicMaterial({
        color: colorEntry.hex,
        transparent: true,
        opacity: 0.42,
        depthWrite: false
      });
      const mesh = new THREE.Mesh(this._lampGlowGeo, mat);
      mesh.position.set(x + 0.5, y + 0.5, z + 0.5);
      mesh.raycast = () => {};
      this.group.add(mesh);
      this.lampGlowMeshes.set(key, mesh);
    }
  }

  igniteTNT(x, y, z, fuse = 2.0) {
    const key = `${x},${y},${z}`;
    if (this.primedTnt.has(key)) return false;
    if (this.getBlock(x, y, z) !== TNT) return false;
    this.primedTnt.set(key, { x, y, z, fuse, sparkAccum: 0 });
    if (this.onTntIgnite) this.onTntIgnite(x, y, z);
    return true;
  }

  triggerExplosionEffects(cx, cy, cz, radius = 3.5) {
    const key = `${cx},${cy},${cz}`;
    const now = performance.now();
    const last = this.recentExplosions.get(key) || 0;
    if (now - last < 1500) return;
    this.recentExplosions.set(key, now);
    if (this.onExplosion) this.onExplosion(cx, cy, cz, radius);
  }

  explodeAt(cx, cy, cz, radius = 3.5) {
    const rCeil = Math.ceil(radius);
    const rSq = radius * radius;
    const minY = this.streamingMode ? MIN_Y + 1 : 1;
    const maxY = this.streamingMode ? MAX_Y - 1 : WORLD_HEIGHT - 1;
    const prevUpdating = this._updatingRedstone;
    this._updatingRedstone = true;
    try {
      for (let dx = -rCeil; dx <= rCeil; dx++) {
        for (let dy = -rCeil; dy <= rCeil; dy++) {
          for (let dz = -rCeil; dz <= rCeil; dz++) {
            if (dx * dx + dy * dy + dz * dz > rSq) continue;
            const bx = cx + dx;
            const by = cy + dy;
            const bz = cz + dz;
            if (by < minY || by > maxY) continue;
            const b = this.getBlock(bx, by, bz);
            if (b === AIR) continue;
            if (b === TNT && !(dx === 0 && dy === 0 && dz === 0)) {
              this.igniteTNT(bx, by, bz, 0.35);
              continue;
            }
            this.setBlock(bx, by, bz, AIR, true);
          }
        }
      }
    } finally {
      this._updatingRedstone = prevUpdating;
    }
    this.updateRedstoneNetwork(cx, cy, cz);
    this.triggerExplosionEffects(cx, cy, cz, radius);
  }

  updateRedstoneNetwork(startX, startY, startZ, depth = 0) {
    if (this.streamingMode) return;
    if (this._updatingRedstone || depth > 8) return;
    this._updatingRedstone = true;
    const changedGates = [];
    try {
      const minY = 0;
      const maxY = WORLD_HEIGHT - 1;
      const sources = [];
      const scanned = new Set();
      const scanQ = [[startX, startY, startZ]];
      scanned.add(`${startX},${startY},${startZ}`);
      while (scanQ.length > 0 && scanned.size < 2048) {
        const [cx, cy, cz] = scanQ.shift();
        const b = this.getBlock(cx, cy, cz);
        const key = `${cx},${cy},${cz}`;
        const prog = this.programmableConfigs.get(key);
        if (b === LEVER_ON || (b === PROGRAMMABLE_BLOCK && prog?.outputOn)) {
          sources.push([cx, cy, cz, 1000]);
        }
        const steps = this.getWireSteps(cx, cy, cz, b);
        for (const [, dx, dy, dz, oppDir] of steps) {
          const nx = cx + dx, ny = cy + dy, nz = cz + dz;
          if (ny < minY || ny > maxY) continue;
          const nk = `${nx},${ny},${nz}`;
          if (scanned.has(nk)) continue;
          const nb = this.getBlock(nx, ny, nz);
          if (isRedstoneConductive(nb) && this.canWireConnectDir(oppDir, nx, ny, nz, nb)) {
            scanned.add(nk);
            scanQ.push([nx, ny, nz]);
          }
        }
      }

      const powerMap = new Map();
      const gateInputPowered = new Set();
      const bfsQ = [];
      for (const [sx, sy, sz, p] of sources) {
        powerMap.set(`${sx},${sy},${sz}`, p);
        bfsQ.push([sx, sy, sz, p]);
      }
      while (bfsQ.length > 0) {
        const [cx, cy, cz, p] = bfsQ.shift();
        if (p <= 1) continue;
        const cb = this.getBlock(cx, cy, cz);
        const steps = this.getWireSteps(cx, cy, cz, cb);
        for (const [, dx, dy, dz, oppDir] of steps) {
          const nx = cx + dx, ny = cy + dy, nz = cz + dz;
          if (ny < minY || ny > maxY) continue;
          const nk = `${nx},${ny},${nz}`;
          const nb = this.getBlock(nx, ny, nz);
          if (!isRedstoneConductive(nb)) continue;
          if (!this.canWireConnectDir(oppDir, nx, ny, nz, nb)) continue;
          if (nb === PROGRAMMABLE_BLOCK) {
            gateInputPowered.add(nk);
          }
          const nextP = p - 1;
          if ((powerMap.get(nk) || 0) < nextP) {
            powerMap.set(nk, nextP);
            if (
              nb === REDSTONE_WIRE ||
              nb === REDSTONE_WIRE_ON ||
              nb === LEVER_ON ||
              nb === LEVER_OFF
            ) {
              bfsQ.push([nx, ny, nz, nextP]);
            }
          }
        }
      }

      for (const key of scanned) {
        const [bx, by, bz] = key.split(',').map(Number);
        const b = this.getBlock(bx, by, bz);
        const powered = (powerMap.get(key) || 0) > 0;
        if (b === REDSTONE_WIRE && powered) this.setBlock(bx, by, bz, REDSTONE_WIRE_ON, true);
        else if (b === REDSTONE_WIRE_ON && !powered) this.setBlock(bx, by, bz, REDSTONE_WIRE, true);
        else if (b === REDSTONE_LAMP_OFF && powered) this.setBlock(bx, by, bz, REDSTONE_LAMP_ON, true);
        else if (b === REDSTONE_LAMP_ON && !powered) this.setBlock(bx, by, bz, REDSTONE_LAMP_OFF, true);
        else if (b === TNT && powered) this.igniteTNT(bx, by, bz, 2.0);
        else if (b === PROGRAMMABLE_BLOCK) {
          const cfg = this.programmableConfigs.get(key);
          if (cfg && cfg.mode === 'gate') {
            const hasExtInput = gateInputPowered.has(key);
            const nextOut = cfg.gateType === 'NOT' ? !hasExtInput : hasExtInput;
            if (cfg.outputOn !== nextOut) {
              cfg.outputOn = nextOut;
              changedGates.push([bx, by, bz]);
            }
          }
        }
      }
    } finally {
      this._updatingRedstone = false;
    }
    for (const [gx, gy, gz] of changedGates) {
      this.updateRedstoneNetwork(gx, gy, gz, depth + 1);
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
    const doorLocks = Array.from(this.doorLocks.entries());
    const beds = Array.from(this.beds.values());
    const craftingTableLinks = Array.from(this.craftingTableLinks.entries());
    const wireAxes = Array.from(this.wireAxes.entries());
    const blockColors = Array.from(this.blockColors.entries());
    const programmableConfigs = Array.from(this.programmableConfigs.entries());
    return {
      seed: this.seed,
      blocks,
      berryTimers,
      doorOwners,
      doorLocks,
      beds,
      craftingTableLinks,
      wireAxes,
      blockColors,
      programmableConfigs
    };
  }

  reset(newSeed = 0) {
    this.seed = newSeed | 0;
    this.modifiedBlocks.clear();
    this.berryTimers.clear();
    this.doorOwners.clear();
    this.doorLocks.clear();
    this.beds.clear();
    this.bedCellToId.clear();
    this.craftingTableLinks.clear();
    this.wireAxes.clear();
    this.blockColors.clear();
    this.programmableConfigs.clear();
    for (const mesh of this.lampGlowMeshes.values()) {
      this.group.remove(mesh);
      mesh.material.dispose();
    }
    this.lampGlowMeshes.clear();
    this.wireAxes.clear();
    this.blockColors.clear();
    this.programmableConfigs.clear();
    for (const mesh of this.lampGlowMeshes.values()) {
      this.group.remove(mesh);
      mesh.material.dispose();
    }
    this.lampGlowMeshes.clear();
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
    this.wireAxes.clear();
    if (Array.isArray(data.wireAxes)) {
      for (const [key, axis] of data.wireAxes) {
        if (typeof key === 'string' && isValidWireMode(axis)) {
          this.wireAxes.set(key, axis);
        }
      }
    }
    this.blockColors.clear();
    if (Array.isArray(data.blockColors)) {
      for (const [key, colorIdx] of data.blockColors) {
        if (typeof key === 'string' && typeof colorIdx === 'number') {
          this.blockColors.set(key, colorIdx);
        }
      }
    }
    this.programmableConfigs.clear();
    if (Array.isArray(data.programmableConfigs)) {
      for (const [key, cfg] of data.programmableConfigs) {
        if (typeof key === 'string' && cfg && typeof cfg === 'object') {
          this.programmableConfigs.set(key, cfg);
        }
      }
    }
    this._updatingRedstone = true;
    try {
      if (Array.isArray(data.blocks)) {
        for (const entry of data.blocks) {
          if (!Array.isArray(entry) || entry.length < 4) continue;
          const [x, y, z, type] = entry;
          this.setBlock(x, y, z, type, true);
        }
      }
    } finally {
      this._updatingRedstone = false;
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
    this.doorLocks.clear();
    if (Array.isArray(data.doorLocks)) {
      for (const [key, locked] of data.doorLocks) {
        if (typeof key === 'string' && typeof locked === 'boolean') {
          this.doorLocks.set(key, locked);
        }
      }
    }
    this.beds.clear();
    this.bedCellToId.clear();
    if (Array.isArray(data.beds)) {
      for (const bed of data.beds) {
        this.setBedRecord(bed);
      }
    }
    this.craftingTableLinks.clear();
    if (Array.isArray(data.craftingTableLinks)) {
      for (const [key, partner] of data.craftingTableLinks) {
        if (typeof key === 'string' && typeof partner === 'string') {
          this.craftingTableLinks.set(key, partner);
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

  setBedRecord(bed) {
    if (!bed || typeof bed.id !== 'string' || !Array.isArray(bed.cells)) return;
    const prev = this.beds.get(bed.id);
    if (prev && Array.isArray(prev.cells)) {
      for (const [cx, cy, cz] of prev.cells) {
        this.bedCellToId.delete(`${cx},${cy},${cz}`);
      }
    }
    const owners = Array.isArray(bed.owners) ? Array.from(new Set(bed.owners.filter((o) => typeof o === 'string' && o))) : [];
    if (bed.originalOwnerId && !owners.includes(bed.originalOwnerId)) {
      owners.unshift(bed.originalOwnerId);
    }
    const normalized = {
      id: bed.id,
      x: Number(bed.x) || 0,
      y: Number(bed.y) || 0,
      z: Number(bed.z) || 0,
      spawnX: Number(bed.spawnX) || (Number(bed.x) + 0.5),
      spawnY: Number(bed.spawnY) || (Number(bed.y) + 1),
      spawnZ: Number(bed.spawnZ) || (Number(bed.z) + 0.5),
      name: typeof bed.name === 'string' && bed.name.trim() ? bed.name.trim() : `Bed (${bed.x}, ${bed.z})`,
      originalOwnerId: String(bed.originalOwnerId || ''),
      originalOwnerName: String(bed.originalOwnerName || 'Player'),
      owners,
      cells: bed.cells.map((c) => [Number(c[0]) | 0, Number(c[1]) | 0, Number(c[2]) | 0])
    };
    this.beds.set(normalized.id, normalized);
    for (const [cx, cy, cz] of normalized.cells) {
      this.bedCellToId.set(`${cx},${cy},${cz}`, normalized.id);
    }
  }

  deleteBedRecord(bedId) {
    const bed = this.beds.get(bedId);
    if (!bed) return null;
    for (const [cx, cy, cz] of bed.cells) {
      this.bedCellToId.delete(`${cx},${cy},${cz}`);
    }
    this.beds.delete(bedId);
    return bed;
  }

  getBedAt(x, y, z) {
    const id = this.bedCellToId.get(`${x},${y},${z}`);
    return id ? (this.beds.get(id) || null) : null;
  }

  getOwnedBeds(playerId) {
    const out = [];
    for (const bed of this.beds.values()) {
      if (!playerId || bed.originalOwnerId === playerId || bed.owners.includes(playerId)) {
        out.push(bed);
      }
    }
    return out;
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

    /* ---------- Deterministic Highland Ponds & Waterfalls ---------- */
    const WF_CELL = 16;
    for (let cz = 0; cz < WORLD_SIZE; cz += WF_CELL) {
      for (let cx = 0; cx < WORLD_SIZE; cx += WF_CELL) {
        if (hash2(cx, cz, 8102 + s) >= 0.65) continue;
        const px = cx + 4 + Math.floor(hash2(cx, cz, 8101 + s) * 8);
        const pz = cz + 4 + Math.floor(hash2(cx, cz, 8104 + s) * 8);
        if (px < 3 || pz < 3 || px >= WORLD_SIZE - 3 || pz >= WORLD_SIZE - 3) continue;
        const hCenter = heights[pz * WORLD_SIZE + px];
        if (hCenter < WATER_LEVEL + 2) continue;

        const pondY = hCenter - 1;
        const pondR = 2.1 + hash2(cx, cz, 8103 + s) * 1.4;
        const rCeil = Math.ceil(pondR);
        for (let dz = -rCeil; dz <= rCeil; dz++) {
          for (let dx = -rCeil; dx <= rCeil; dx++) {
            if (dx * dx + dz * dz > pondR * pondR) continue;
            const wx = px + dx;
            const wz = pz + dz;
            if (wx < 1 || wz < 1 || wx >= WORLD_SIZE - 1 || wz >= WORLD_SIZE - 1) continue;
            const floorY = dx * dx + dz * dz <= (pondR * 0.5) * (pondR * 0.5) ? pondY - 2 : pondY - 1;
            for (let y = floorY + 1; y <= WORLD_HEIGHT - 1; y++) {
              this.setRaw(wx, y, wz, y <= pondY ? WATER : AIR);
            }
          }
        }

        let fallX = 0, fallZ = 0, fallDropH = pondY, hasFall = false, dirX = 0, dirZ = 0;
        for (const [ox, oz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          for (let step = 2; step <= 5; step++) {
            const tx = px + ox * step;
            const tz = pz + oz * step;
            if (tx < 2 || tz < 2 || tx >= WORLD_SIZE - 2 || tz >= WORLD_SIZE - 2) continue;
            const th = heights[tz * WORLD_SIZE + tx];
            if (th <= pondY - 3 && th < fallDropH) {
              hasFall = true;
              fallDropH = th;
              fallX = tx;
              fallZ = tz;
              dirX = ox;
              dirZ = oz;
            }
          }
        }

        if (hasFall) {
          let sx = px, sz = pz;
          while (sx !== fallX || sz !== fallZ) {
            this.setRaw(sx, pondY, sz, WATER);
            for (let y = pondY + 1; y < WORLD_HEIGHT; y++) this.setRaw(sx, y, sz, AIR);
            sx += dirX;
            sz += dirZ;
          }
          for (let y = fallDropH; y <= pondY; y++) {
            this.setRaw(fallX, y, fallZ, WATER);
          }
          const poolY = Math.max(WATER_LEVEL, fallDropH);
          for (let dz = -2; dz <= 2; dz++) {
            for (let dx = -2; dx <= 2; dx++) {
              if (dx * dx + dz * dz > 4.5) continue;
              const wx = fallX + dx;
              const wz = fallZ + dz;
              if (wx < 1 || wz < 1 || wx >= WORLD_SIZE - 1 || wz >= WORLD_SIZE - 1) continue;
              this.setRaw(wx, poolY, wz, WATER);
              for (let y = poolY + 1; y < WORLD_HEIGHT; y++) {
                if (this.getRaw(wx, y, wz) !== WATER) this.setRaw(wx, y, wz, AIR);
              }
            }
          }
        }
      }
    }

    /* ---------- Trees ---------- */
    this.treePositions = [];
    for (let z = 2; z < WORLD_SIZE - 2; z++) {
      for (let x = 2; x < WORLD_SIZE - 2; x++) {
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
        // Keep immediate spawn tile clear
        if (Math.abs(x - 24) <= 1 && Math.abs(z - 24) <= 1) continue;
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

    /* ---------- Ruins ---------- */
    this.buildRuin(9, 34);
    this.buildRuin(37, 12);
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
    if (type === 'wire_turn') {
      if (this.geometryCache.has('wire_turn')) return this.geometryCache.get('wire_turn');
      const geo = new THREE.BoxGeometry(1, 1, 1);
      const uv = geo.attributes.uv;
      const faceTiles = [
        'redstone_wire_off_v', // +X (East)
        'wire_stone_empty',    // -X (West)
        'redstone_wire_turn',  // +Y (Top)
        'redstone_wire_turn',  // -Y (Bottom)
        'wire_stone_empty',    // +Z (South)
        'redstone_wire_off_v'  // -Z (North)
      ];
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
      this.geometryCache.set('wire_turn', geo);
      return geo;
    }
    const def = BLOCK_DEFS[type];
    const isBush = type === BERRY_BUSH_RIPE || type === BERRY_BUSH_EMPTY;
    const geo = isBush
      ? new THREE.BoxGeometry(0.86, 0.86, 0.86)
      : new THREE.BoxGeometry(1, 1, 1);
    if (isBush) geo.translate(0, -0.07, 0);
    const uv = geo.attributes.uv;
    const faceTiles = [
      def.right || def.side,
      def.left || def.side,
      def.top,
      def.bottom,
      def.front || def.side,
      def.back || def.side
    ];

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
    } else if (type === GLASS || type === BERRY_BUSH_RIPE || type === BERRY_BUSH_EMPTY) {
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

          let bucketKey = type;
          if (type === REDSTONE_WIRE || type === REDSTONE_WIRE_ON) {
            const mode = this.wireAxes.get(`${wx},${wy},${wz}`) || 'x';
            if (isTurnWireMode(mode)) bucketKey = 'wire_turn';
          }
          let arr = buckets.get(bucketKey);
          if (!arr) { arr = []; buckets.set(bucketKey, arr); }
          arr.push(wx + 0.5, wy + 0.5, wz + 0.5);

          if (type === REDSTONE_LAMP_ON || type === GLOWING_LAMP) {
            this.syncLampVisual(wx, wy, wz, type);
          }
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

    for (const [bucketKey, arr] of buckets) {
      const count = arr.length / 3;
      if (count === 0) continue;
      const geo = this.getGeometry(bucketKey);
      const mat = this.getMaterial(bucketKey === 'wire_turn' ? REDSTONE_WIRE : bucketKey);
      const mesh = new THREE.InstancedMesh(geo, mat, count);
      mesh.frustumCulled = true;
      mesh.matrixAutoUpdate = false;

      const isWire = bucketKey === REDSTONE_WIRE || bucketKey === REDSTONE_WIRE_ON || bucketKey === 'wire_turn';
      for (let i = 0; i < count; i++) {
        const px = arr[i * 3];
        const py = arr[i * 3 + 1];
        const pz = arr[i * 3 + 2];
        dummy.position.set(px, py, pz);
        if (isWire) {
          const mode = this.wireAxes.get(`${Math.floor(px)},${Math.floor(py)},${Math.floor(pz)}`) || 'x';
          if (mode === 'z') dummy.rotation.set(0, Math.PI / 2, 0);
          else if (mode === 'y') dummy.rotation.set(Math.PI / 2, 0, 0);
          else if (mode === 'es') dummy.rotation.set(0, -Math.PI / 2, 0);
          else if (mode === 'sw') dummy.rotation.set(0, Math.PI, 0);
          else if (mode === 'wn') dummy.rotation.set(0, Math.PI / 2, 0);
          else dummy.rotation.set(0, 0, 0);
        } else {
          dummy.rotation.set(0, 0, 0);
        }
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();

      this.group.add(mesh);
      chunk.meshes.set(bucketKey, mesh);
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

  updateLOD(playerX, playerZ, playerY = 16) {
    this.grassBlades.uniforms.uPlayerPos.value.set(playerX, 0, playerZ);
    const maxDistSq = 44 * 44;
    const iter = this.streamingMode ? this.streamingChunks.values() : this.chunks;
    for (const chunk of iter) {
      const grassMesh = chunk.meshes.get('grass_blades');
      if (!grassMesh) continue;
      const cx = chunk.cx * CHUNK_SIZE + CHUNK_SIZE * 0.5;
      const cz = chunk.cz * CHUNK_SIZE + CHUNK_SIZE * 0.5;
      const dx = cx - playerX;
      const dz = cz - playerZ;
      grassMesh.visible = dx * dx + dz * dz <= maxDistSq;
    }

    // Position pooled PointLights on the nearest lit lamps
    if (this.lampGlowMeshes.size === 0) {
      for (const l of this.lampLights) l.visible = false;
    } else {
      const nearest = [];
      for (const [key, mesh] of this.lampGlowMeshes) {
        const dx = mesh.position.x - playerX;
        const dy = mesh.position.y - playerY;
        const dz = mesh.position.z - playerZ;
        const dSq = dx * dx + dy * dy + dz * dz;
        if (dSq <= 42 * 42) {
          nearest.push({ key, pos: mesh.position, color: mesh.material.color, dSq });
        }
      }
      nearest.sort((a, b) => a.dSq - b.dSq);
      for (let i = 0; i < this.lampLights.length; i++) {
        const l = this.lampLights[i];
        const entry = nearest[i];
        if (entry) {
          l.visible = true;
          l.position.copy(entry.pos);
          l.color.copy(entry.color);
          l.intensity = 2.6;
        } else {
          l.visible = false;
        }
      }
    }
  }

  update(dt = 0) {
    this.grassBlades.update(dt);
    this.stylizedWater.update(dt);
    if (dt > 0 && !this.streamingMode && this.waterFlowQueue.length > 0) {
      this.waterTickAccum += dt;
      if (this.waterTickAccum >= 0.14) {
        this.waterTickAccum = 0;
        this.stepWaterFlow(32);
      }
    }
    if (dt > 0 && this.primedTnt.size > 0) {
      for (const [key, tnt] of this.primedTnt) {
        tnt.fuse -= dt;
        tnt.sparkAccum = (tnt.sparkAccum || 0) + dt;
        if (tnt.sparkAccum >= 0.12) {
          tnt.sparkAccum = 0;
          if (this.onTntFuseTick) this.onTntFuseTick(tnt.x, tnt.y, tnt.z);
        }
        if (tnt.fuse <= 0) {
          this.primedTnt.delete(key);
          if (!this.streamingMode) {
            this.explodeAt(tnt.x, tnt.y, tnt.z, 3.5);
          } else {
            this.triggerExplosionEffects(tnt.x, tnt.y, tnt.z, 3.5);
          }
        }
      }
    }
    if (dt > 0 && !this.streamingMode && this.programmableConfigs.size > 0) {
      for (const [key, cfg] of this.programmableConfigs) {
        if (cfg.mode !== 'clock') continue;
        cfg.timerAccum = (cfg.timerAccum || 0) + dt * 1000;
        if (cfg.timerAccum >= (cfg.intervalMs || 1000)) {
          cfg.timerAccum = 0;
          cfg.outputOn = !cfg.outputOn;
          const [bx, by, bz] = key.split(',').map(Number);
          if (this.getBlock(bx, by, bz) === PROGRAMMABLE_BLOCK) {
            this.updateRedstoneNetwork(bx, by, bz);
          } else {
            this.programmableConfigs.delete(key);
          }
        }
      }
    }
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