import { describe, it, expect } from 'vitest';
import { AIR, STONE, WATER, WATER_SOURCE } from '../../../engine/src/world/TerrainGenerator.js';
import { WaterAdapter, WaterSimulator } from '../../../engine/src/world/WaterSimulator.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';
import { migrateWaterComponents } from '../scripts/migrateWaterSources.js';
import { removeCustomWaterFromStore } from '../scripts/removeCustomWater.js';

function createWaterHarness(naturalWater = new Set<string>()) {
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
    minY: -64,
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

describe('Shared WaterSimulator & Migrations', () => {
  it('flows up to 10 blocks in open channels and drains the covered downstream side over time', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // Solid channel floor at y=19, walls at z=-1 and z=1 so flow goes +X from (0,20,0)
    for (let x = -1; x <= 13; x++) {
      place(x, 19, 0, STONE);
      place(x, 20, -1, STONE);
      place(x, 20, 1, STONE);
    }
    place(-1, 20, 0, STONE);

    // Place WATER_SOURCE at (0,20,0) and let it flow 10 blocks
    place(0, 20, 0, WATER_SOURCE);
    for (let i = 0; i < 14; i++) {
      sim.step(adapter, 24, 16);
    }

    expect(getBlock(0, 20, 0)).toBe(WATER_SOURCE);
    for (let x = 1; x <= 10; x++) {
      expect(getBlock(x, 20, 0)).toBe(WATER);
    }
    expect(getBlock(11, 20, 0)).toBe(AIR);

    // Cover/block the water path at (3,20,0)
    place(3, 20, 0, STONE);

    // Step drain gradually (1 op per tick) -> drains downstream x=4..10 over time
    sim.step(adapter, 24, 1);
    expect(getBlock(4, 20, 0)).toBe(AIR);
    expect(getBlock(5, 20, 0)).toBe(WATER); // still draining over time

    for (let i = 0; i < 14; i++) {
      sim.step(adapter, 24, 1);
    }

    // Source side (x=1,2) remains WATER; other side of cover (x=4..10) is fully drained!
    expect(getBlock(0, 20, 0)).toBe(WATER_SOURCE);
    expect(getBlock(1, 20, 0)).toBe(WATER);
    expect(getBlock(2, 20, 0)).toBe(WATER);
    for (let x = 4; x <= 10; x++) {
      expect(getBlock(x, 20, 0)).toBe(AIR);
    }
  });

  it('flows directly down at most 10 blocks when not contained', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // Place WATER_SOURCE high in the air at (0, 30, 0)
    place(0, 30, 0, WATER_SOURCE);
    for (let i = 0; i < 15; i++) {
      sim.step(adapter, 24, 16);
    }

    expect(getBlock(0, 30, 0)).toBe(WATER_SOURCE);
    for (let dy = 1; dy <= 10; dy++) {
      expect(getBlock(0, 30 - dy, 0)).toBe(WATER);
    }
    expect(getBlock(0, 19, 0)).toBe(AIR);
  });

  it('fills an entire contained area at the same level as WATER_SOURCE even beyond 10 blocks', () => {
    const { sim, adapter, getBlock, place } = createWaterHarness();

    // Build a 14x14 enclosed basin at y=20 (interior x=1..14, z=1..14, floor y=19)
    for (let x = 0; x <= 15; x++) {
      for (let z = 0; z <= 15; z++) {
        place(x, 19, z, STONE);
        if (x === 0 || x === 15 || z === 0 || z === 15) {
          place(x, 20, z, STONE);
        }
      }
    }

    place(1, 20, 1, WATER_SOURCE);
    for (let i = 0; i < 15; i++) {
      sim.step(adapter, 32, 16);
    }

    // Far corner (14, 20, 14) is 26 Manhattan blocks away and must be filled!
    expect(getBlock(14, 20, 14)).toBe(WATER);
    expect(getBlock(1, 20, 14)).toBe(WATER);
    expect(getBlock(14, 20, 1)).toBe(WATER);
    // Above the basin stays AIR
    expect(getBlock(14, 21, 14)).toBe(AIR);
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
});
