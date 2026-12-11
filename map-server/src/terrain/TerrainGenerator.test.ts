import { describe, it, expect } from 'vitest';
import {
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  SPAWN_X,
  SPAWN_Z,
  WORLD_HEIGHT,
  WORLD_SIZE,
  generateChunk,
  getSurfaceHeight,
} from './TerrainGenerator.js';

describe('8KM x 8KM TerrainGenerator', () => {
  it('configures 8192x8192 world (512x512 chunks)', () => {
    expect(WORLD_SIZE).toBe(8192);
    expect(CHUNKS_PER_AXIS).toBe(512);
    expect(SPAWN_X).toBe(4096);
    expect(SPAWN_Z).toBe(4096);
  });

  it('deterministically generates 16x16x48 chunks across 8KM bounds', () => {
    const a = generateChunk(42, 256, 256);
    const b = generateChunk(42, 256, 256);
    const edge = generateChunk(42, 511, 511);

    expect(a.length).toBe(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(edge.length).toBe(CHUNK_SIZE * CHUNK_SIZE * WORLD_HEIGHT);
    expect(getSurfaceHeight(42, SPAWN_X, SPAWN_Z)).toBeGreaterThanOrEqual(15);
  });
});
