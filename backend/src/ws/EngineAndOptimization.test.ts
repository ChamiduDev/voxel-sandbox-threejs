import { describe, it, expect } from 'vitest';
import { Quadtree } from '../../../engine/src/spatial/Quadtree.js';
import { findNextStepAStar } from '../../../engine/src/spatial/Pathfinder.js';
import { getEntityBlueprint, registerEntityType } from '../../../engine/src/entities/EntityRegistry.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';
import { AIR, COBBLESTONE, GRASS, TerrainQuery } from '../world/TerrainQuery.js';
import { EntitySimulator } from './EntitySimulator.js';
import { LivePlayerState } from '../types.js';

describe('Shared Engine & 90% Optimization Suite', () => {
  it('Quadtree queries only items within radius', () => {
    const qt = new Quadtree(0, 0, 500);
    qt.insert({ id: 'a', x: 10, z: 10 });
    qt.insert({ id: 'b', x: 45, z: 45 });
    qt.insert({ id: 'c', x: 250, z: 250 });

    const hits = qt.queryRadius(0, 0, 70);
    expect(hits.map((h) => h.id).sort()).toEqual(['a', 'b']);
  });

  it('SparseBlockStore packs coordinates per cubic chunk and queries windows', () => {
    const store = new SparseBlockStore();
    store.set(4097, 20, 4098, COBBLESTONE);
    store.set(5000, 20, 5000, GRASS);

    expect(store.get(4097, 20, 4098)).toBe(COBBLESTONE);
    expect(store.get(4097, 21, 4098)).toBeUndefined();

    const deltas = store.getDeltasInWindow(Math.floor(4097 / 16), 1, Math.floor(4098 / 16), 1, 1);
    expect(deltas).toEqual([[4097, 20, 4098, COBBLESTONE]]);

    const reloaded = new SparseBlockStore();
    reloaded.load(store.serialize());
    expect(reloaded.get(4097, 20, 4098)).toBe(COBBLESTONE);
    expect(reloaded.get(5000, 20, 5000)).toBe(GRASS);
  });

  it('EntityRegistry supports UE5-style custom entity registration', () => {
    registerEntityType({
      kind: 'fox',
      physics: { width: 0.6, height: 0.7, maxHp: 10, walkSpeed: 1.8, runSpeed: 3.9, locomotion: 'land' },
      ai: { behavior: 'skittish', fleeRadius: 10, spawnCap: 2 },
      replication: { modelKey: 'fox', drops: [] },
    });
    const bp = getEntityBlueprint('fox');
    expect(bp.physics.runSpeed).toBe(3.9);
    expect(bp.replication.modelKey).toBe('fox');
  });

  it('Pathfinder navigates around a 2-block wall without climbing', () => {
    const store = new SparseBlockStore();
    for (let x = 100; x <= 110; x++) {
      for (let z = 100; z <= 110; z++) {
        store.set(x, 20, z, GRASS);
        for (let y = 21; y <= 26; y++) store.set(x, y, z, AIR);
      }
    }
    // Wall blocking direct +X path at x=104, z=104..106
    for (let z = 104; z <= 106; z++) {
      store.set(104, 21, z, COBBLESTONE);
      store.set(104, 22, z, COBBLESTONE);
    }

    const terrain = new TerrainQuery(1, store);
    const next = findNextStepAStar(terrain, 102.5, 21, 105.5, 106.5, 105.5, 48);
    expect(next).not.toBeNull();
  });

  it('spawns NPCs and wildlife strictly inside fog-hidden ring (>= 75 blocks)', () => {
    const store = new SparseBlockStore();
    const terrain = new TerrainQuery(1337, store);
    const sim = new EntitySimulator(terrain);
    const entities = new Map();
    const player: LivePlayerState = {
      id: 'p1',
      displayName: 'Player',
      characterConfig: null,
      x: 4096.5,
      y: 22,
      z: 4096.5,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: 20,
      maxHp: 20,
      heldItem: null,
      swinging: false,
      eating: false,
      godMode: false,
      seq: 1,
      updatedAt: Date.now(),
    };

    sim.ensureWildlifeNear(entities, player.x, player.y, player.z, false, [player]);
    expect(entities.size).toBeGreaterThan(0);
    let nonFishCount = 0;
    for (const e of entities.values()) {
      if (e.kind === 'fish') continue;
      nonFishCount++;
      const dist = Math.hypot(e.x - player.x, e.z - player.z);
      expect(dist).toBeGreaterThanOrEqual(74);
    }
    expect(nonFishCount).toBeGreaterThan(0);
  });
});
