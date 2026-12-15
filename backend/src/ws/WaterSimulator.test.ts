import { describe, it, expect } from 'vitest';
import { AIR, BERRY_BUSH_EMPTY, BERRY_BUSH_RIPE, STONE, WATER, WATER_SOURCE } from '../../../engine/src/world/TerrainGenerator.js';
import { WATER_FLOOR_Y, WaterAdapter, WaterSimulator } from '../../../engine/src/world/WaterSimulator.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';
import { migrateWaterComponents } from '../scripts/migrateWaterSources.js';
import { removeCustomWaterFromStore } from '../scripts/removeCustomWater.js';

function createWaterHarness(naturalWater = new Set<string>(), minY = -2048) {
  const blocks = new Map<string, number>();
  const sim = new WaterSimulator();
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;

  const getBlock = (x: number, y: number, z: number) => {
    const k = key(x, y, z);
    if (blocks.has(k)) return blocks.get(k)!;
    if (naturalWater.has(k)) return WATER;
    return AIR;
  };

  const setBlock = (x: number, y: number, z: number, type: number) => {
    blocks.set(key(x, y, z), type);
  };

  const adapter: WaterAdapter = {
    minY,
    maxY: 256,
    getBlock,
    setBlock,
    isNaturalWater: (x, y, z) => naturalWater.has(key(x, y, z)) && !blocks.has(key(x, y, z)),
  };

  const place = (x: number, y: number, z: number, type: number) => {
    setBlock(x, y, z, type);
    sim.onBlockChanged(adapter, x, y, z, type);
  };

  return { sim, adapter, getBlock, place };
}

describe('Shared WaterSimulator (Unlimited Downhill, Pond Basins, -2000 Floor)', () => {
  it('fills a closed 30x30 basin (900 cells, > old 512 cap) to one flat Y level', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // 30x30 interior x=1..30, z=1..30 at y=20, floor at y=19, walls at 0 and 31
    for (let x = 0; x <= 31; x++) {
      for (let z = 0; z <= 31; z++) {
        place(x, 19, z, STONE);
        if (x === 0 || x === 31 || z === 0 || z === 31) {
          place(x, 20, z, STONE);
        }
      }
    }

    place(1, 20, 1, WATER_SOURCE);
    for (let i = 0; i < 10; i++) {
      sim.step(adapter, 24, 16);
    }

    expect(getBlock(30, 20, 30)).toBe(WATER);
    expect(getBlock(1, 20, 30)).toBe(WATER);
    expect(getBlock(30, 20, 1)).toBe(WATER);
    expect(getBlock(15, 21, 15)).toBe(AIR);
  });

  it('flows downhill for 40+ blocks with no 10-block distance limit', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // Staircase descending 40 steps from (0,50,0) to (40,10,0) with side walls
    for (let i = 0; i <= 40; i++) {
      const y = 50 - i;
      place(i, y - 1, 0, STONE);
      place(i, y, -1, STONE);
      place(i, y, 1, STONE);
      if (i > 0) {
        place(i, y + 1, -1, STONE);
        place(i, y + 1, 1, STONE);
      }
    }
    place(-1, 50, 0, STONE);
    // Catch basin at bottom (40,10,0)
    place(41, 10, 0, STONE);

    place(0, 50, 0, WATER_SOURCE);
    for (let t = 0; t < 120; t++) {
      sim.step(adapter, 24, 16);
    }

    expect(getBlock(40, 10, 0)).toBe(WATER);
  });

  it('stops flowing at WATER_FLOOR_Y (-2000)', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    place(0, WATER_FLOOR_Y + 5, 0, WATER_SOURCE);
    for (let t = 0; t < 20; t++) {
      sim.step(adapter, 24, 16);
    }

    expect(getBlock(0, WATER_FLOOR_Y + 1, 0)).toBe(WATER);
    expect(getBlock(0, WATER_FLOOR_Y, 0)).toBe(AIR);
    expect(getBlock(0, WATER_FLOOR_Y - 1, 0)).toBe(AIR);
  });

  it('drains all dependent water when WATER_SOURCE is removed while preserving natural water', () => {
    const natural = new Set<string>(['50,15,50', '51,15,50']);
    const { sim, adapter, getBlock, place } = createWaterHarness(natural);

    for (let x = 0; x <= 5; x++) {
      place(x, 19, 0, STONE);
      place(x, 20, -1, STONE);
      place(x, 20, 1, STONE);
    }
    place(-1, 20, 0, STONE);
    place(6, 20, 0, STONE);

    place(0, 20, 0, WATER_SOURCE);
    for (let i = 0; i < 8; i++) sim.step(adapter, 24, 16);
    expect(getBlock(3, 20, 0)).toBe(WATER);

    // Remove WATER_SOURCE
    place(0, 20, 0, AIR);
    for (let i = 0; i < 10; i++) sim.step(adapter, 24, 16);

    expect(getBlock(1, 20, 0)).toBe(AIR);
    expect(getBlock(2, 20, 0)).toBe(AIR);
    expect(getBlock(3, 20, 0)).toBe(AIR);

    // Natural terrain water remains untouched
    expect(getBlock(50, 15, 50)).toBe(WATER);
    expect(getBlock(51, 15, 50)).toBe(WATER);
  });

  it('migrateWaterComponents converts one random block per connected WATER component to WATER_SOURCE', () => {
    const store = new SparseBlockStore();

    store.set(10, 20, 10, WATER);
    store.set(11, 20, 10, WATER);
    store.set(12, 20, 10, WATER);

    store.set(50, 25, 50, WATER);
    store.set(50, 24, 50, WATER);

    store.set(80, 20, 80, WATER_SOURCE);
    store.set(81, 20, 80, WATER);

    const res = migrateWaterComponents(store);
    expect(res.components).toBe(3);
    expect(res.converted).toBe(2);
  });

  it('removeCustomWaterFromStore removes all custom WATER and WATER_SOURCE blocks while preserving other blocks', () => {
    const store = new SparseBlockStore();
    store.set(10, 20, 10, WATER);
    store.set(11, 20, 10, WATER_SOURCE);
    store.set(12, 20, 10, STONE);

    const removed = removeCustomWaterFromStore(store);
    expect(removed).toBe(2);
    expect(store.get(10, 20, 10)).toBeUndefined();
    expect(store.get(11, 20, 10)).toBeUndefined();
    expect(store.get(12, 20, 10)).toBe(STONE);
  });

  it('flows through wild berry bushes without being blocked', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    for (let x = -1; x <= 6; x++) {
      place(x, 19, 0, STONE);
      place(x, 20, -1, STONE);
      place(x, 20, 1, STONE);
    }
    place(-1, 20, 0, STONE);
    place(6, 20, 0, STONE);
    place(2, 20, 0, BERRY_BUSH_RIPE);
    place(3, 20, 0, BERRY_BUSH_EMPTY);

    place(0, 20, 0, WATER_SOURCE);
    for (let i = 0; i < 10; i++) sim.step(adapter, 24, 16);

    expect(getBlock(2, 20, 0)).toBe(WATER);
    expect(getBlock(3, 20, 0)).toBe(WATER);
    expect(getBlock(5, 20, 0)).toBe(WATER);
  });

  it('fills a multi-level enclosed basin up to the WATER_SOURCE y level', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // 4x4 interior (x=1..4, z=1..4) with walls at y=20 and y=21, floor at y=19
    for (let x = 0; x <= 5; x++) {
      for (let z = 0; z <= 5; z++) {
        place(x, 19, z, STONE);
        if (x === 0 || x === 5 || z === 0 || z === 5) {
          place(x, 20, z, STONE);
          place(x, 21, z, STONE);
        }
      }
    }

    // Place WATER_SOURCE at y=21 -> must fill y=20 AND rise to fill y=21
    place(1, 21, 1, WATER_SOURCE);
    for (let i = 0; i < 20; i++) sim.step(adapter, 24, 16);

    expect(getBlock(4, 20, 4)).toBe(WATER);
    expect(getBlock(4, 21, 4)).toBe(WATER);
    expect(getBlock(4, 22, 4)).toBe(AIR);
  });

  it('fills a stepped depression with a deeper pit all the way up to the WATER_SOURCE y level', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // Enclosed 6x6 area (interior x=1..6, z=1..6) with walls up to y=22
    // Floor at y=20 for x=1..3, and deeper pit floor at y=19 for x=4..6
    for (let x = 0; x <= 7; x++) {
      for (let z = 0; z <= 7; z++) {
        if (x === 0 || x === 7 || z === 0 || z === 7) {
          place(x, 19, z, STONE);
          place(x, 20, z, STONE);
          place(x, 21, z, STONE);
          place(x, 22, z, STONE);
        } else if (x <= 3) {
          place(x, 20, z, STONE);
        } else {
          place(x, 19, z, STONE);
        }
      }
    }

    // Source on ledge at y=22 -> pours to y=21 -> drops into pit y=20 -> must fill y=20, y=21, AND y=22!
    place(1, 22, 1, WATER_SOURCE);
    for (let i = 0; i < 60; i++) sim.step(adapter, 24, 16);

    expect(getBlock(6, 20, 6)).toBe(WATER);
    expect(getBlock(6, 21, 6)).toBe(WATER);
    expect(getBlock(6, 22, 6)).toBe(WATER);
    expect(getBlock(1, 22, 6)).toBe(WATER);
    expect(getBlock(6, 23, 6)).toBe(AIR);
  });
});
