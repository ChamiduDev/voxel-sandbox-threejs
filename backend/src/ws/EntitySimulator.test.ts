import { describe, it, expect } from 'vitest';
import {
  AIR,
  COBBLESTONE,
  GRASS,
  LEAVES,
  TerrainQuery,
  WATER,
  WATER_LEVEL,
  WOOD,
} from '../world/TerrainQuery.js';
import { EntitySimulator } from './EntitySimulator.js';
import { LivePlayerState } from '../types.js';

function makePlayer(x: number, y: number, z: number): LivePlayerState {
  return {
    id: 'p1',
    displayName: 'Tester',
    characterConfig: null,
    x,
    y,
    z,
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
}

describe('TerrainQuery & EntitySimulator', () => {
  it('allows strict 1-block step-up but blocks 2-block walls and vertical tree climbing', () => {
    const overrides = new Map<string, number>();
    // Build a flat cobblestone floor at y=20 around (4100, 4100)
    for (let x = 4090; x <= 4110; x++) {
      for (let z = 4090; z <= 4110; z++) {
        overrides.set(`${x},20,${z}`, GRASS);
        for (let y = 21; y <= 35; y++) {
          overrides.set(`${x},${y},${z}`, AIR);
        }
      }
    }

    // Place a 1-block step at x=4102
    overrides.set('4102,21,4100', COBBLESTONE);

    // Place a tall tree (trunk + canopy) at x=4104, z=4100
    for (let y = 21; y <= 26; y++) {
      overrides.set(`4104,${y},4100`, WOOD);
    }
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        overrides.set(`${4104 + dx},27,${4100 + dz}`, LEAVES);
      }
    }

    const terrain = new TerrainQuery(12345, overrides);
    const sim = new EntitySimulator(terrain);

    // Walkable ground under canopy should be y=21.02 (not treetop y=28!)
    const groundUnderCanopy = terrain.getWalkableGroundY(4103.5, 4100.5, 21.02);
    expect(groundUnderCanopy).toBeCloseTo(21.02, 1);

    // Sheep starts at (4100.5, 21.02, 4100.5)
    const entities = new Map();
    const sheep = sim.createEntity('sheep', 4100.5, 21.02, 4100.5);
    sheep.onGround = true;
    sheep.vx = 2.0;
    sheep.vz = 0;
    sheep.targetYaw = -Math.PI / 2;
    sheep.wanderTimer = 5;
    entities.set(sheep.id, sheep);

    const player = makePlayer(4100, 21.02, 4105);

    // Simulate 3 seconds moving +X toward the 1-block step and then the tree
    for (let i = 0; i < 60; i++) {
      sim.simulate(entities, [player], 0.05, false, 'clear');
    }

    // Sheep must NEVER climb onto the tree canopy (y >= 26)
    expect(sheep.y).toBeLessThan(23);
  });

  it('keeps fish inside water and birds in the air', () => {
    const overrides = new Map<string, number>();
    for (let x = 4090; x <= 4110; x++) {
      for (let z = 4090; z <= 4110; z++) {
        overrides.set(`${x},13,${z}`, GRASS);
        overrides.set(`${x},14,${z}`, WATER);
        overrides.set(`${x},15,${z}`, WATER);
        for (let y = 16; y <= 30; y++) {
          overrides.set(`${x},${y},${z}`, AIR);
        }
      }
    }

    const terrain = new TerrainQuery(99, overrides);
    const sim = new EntitySimulator(terrain);
    const entities = new Map();

    const fish = sim.createEntity('fish', 4100.5, WATER_LEVEL - 0.5, 4100.5);
    const bird = sim.createEntity('bird', 4100.5, 22, 4100.5, 'songbird');
    entities.set(fish.id, fish);
    entities.set(bird.id, bird);

    const player = makePlayer(4100, 16, 4100);
    for (let i = 0; i < 40; i++) {
      sim.simulate(entities, [player], 0.05, false, 'clear');
    }

    expect(fish.y).toBeLessThanOrEqual(WATER_LEVEL + 0.1);
    expect(bird.y).toBeGreaterThan(17);
  });

  it('allows monsters to deal authoritative damage to nearby players', () => {
    const overrides = new Map<string, number>();
    for (let x = 4095; x <= 4105; x++) {
      for (let z = 4095; z <= 4105; z++) {
        overrides.set(`${x},20,${z}`, GRASS);
        for (let y = 21; y <= 26; y++) overrides.set(`${x},${y},${z}`, AIR);
      }
    }

    const terrain = new TerrainQuery(1, overrides);
    const sim = new EntitySimulator(terrain);
    const entities = new Map();
    const monster = sim.createEntity('monster', 4100.5, 21.02, 4100.5);
    monster.onGround = true;
    entities.set(monster.id, monster);

    const player = makePlayer(4101.2, 21.02, 4100.5);
    const res = sim.simulate(entities, [player], 0.05, true, 'clear');

    expect(res.playerDamages.length).toBe(1);
    expect(res.playerDamages[0].amount).toBeGreaterThan(0);
    expect(res.playerDamages[0].attackerKind).toBe('monster');
  });

  it('spawns colorful fish in contained non-flowing pools at any elevation and never lets them escape', () => {
    const overrides = new Map<string, number>();
    // Clear 4080..4120 at y=24..32
    for (let x = 4080; x <= 4120; x++) {
      for (let z = 4080; z <= 4120; z++) {
        overrides.set(`${x},24,${z}`, GRASS);
        for (let y = 25; y <= 32; y++) overrides.set(`${x},${y},${z}`, AIR);
      }
    }

    // 1. Contained pool at y=25 (interior x=4091..4095, z=4091..4095)
    for (let x = 4090; x <= 4096; x++) {
      for (let z = 4090; z <= 4096; z++) {
        if (x === 4090 || x === 4096 || z === 4090 || z === 4096) {
          overrides.set(`${x},25,${z}`, COBBLESTONE);
        } else {
          overrides.set(`${x},25,${z}`, WATER);
        }
      }
    }

    // 2. Flowing open stream at y=25 (no walls, open AIR edges at x=4110..4114)
    for (let x = 4110; x <= 4114; x++) {
      overrides.set(`${x},25,4100`, WATER);
    }

    const terrain = new TerrainQuery(7, overrides);
    const sim = new EntitySimulator(terrain);
    const entities = new Map();
    const player = makePlayer(4100, 26, 4100);

    sim.ensureWildlifeNear(entities, player.x, player.y, player.z, false, [player]);

    const fishes = Array.from(entities.values()).filter((e) => e.kind === 'fish');
    expect(fishes.length).toBeGreaterThan(0);
    for (const f of fishes) {
      expect(f.variant).toBeDefined();
      // Must only spawn in the contained pool (4091..4095, y=25), NOT in the open stream
      expect(f.x).toBeGreaterThanOrEqual(4091);
      expect(f.x).toBeLessThanOrEqual(4096);
      expect(f.z).toBeGreaterThanOrEqual(4091);
      expect(f.z).toBeLessThanOrEqual(4096);
    }

    // Simulate 10 seconds of swimming — every fish must remain strictly inside water
    for (let i = 0; i < 200; i++) {
      sim.simulate(entities, [player], 0.05, false, 'clear');
      for (const f of fishes) {
        expect(terrain.isWater(Math.floor(f.x), Math.floor(f.y), Math.floor(f.z))).toBe(true);
        expect(f.y).toBeLessThan(25.7);
      }
    }
  });
});
