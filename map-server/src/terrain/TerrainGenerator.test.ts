import { describe, it, expect } from 'vitest';
import {
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  MAX_Y,
  MIN_Y,
  SPAWN_X,
  SPAWN_Z,
  WORLD_SIZE,
  generateCubicChunk,
  getBiomeAt,
  getSurfaceHeight,
} from './TerrainGenerator.js';

describe('Endless 3D Cubic TerrainGenerator (-2km to +2km)', () => {
  it('configures initial 8192x8192 region and -2048..+2048 vertical range', () => {
    expect(WORLD_SIZE).toBe(8192);
    expect(CHUNKS_PER_AXIS).toBe(512);
    expect(MIN_Y).toBe(-2048);
    expect(MAX_Y).toBe(2048);
    expect(SPAWN_X).toBe(4096);
    expect(SPAWN_Z).toBe(4096);
  });

  it('deterministically generates 16x16x16 cubic chunks including endless edge coordinates', () => {
    const a = generateCubicChunk(42, 256, 1, 256);
    const b = generateCubicChunk(42, 256, 1, 256);
    const beyondPositive = generateCubicChunk(42, 600, 0, 600);
    const beyondNegative = generateCubicChunk(42, -50, -10, -50);

    expect(a.length).toBe(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(true);
    expect(beyondPositive.length).toBe(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
    expect(beyondNegative.length).toBe(CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE);
    expect(getSurfaceHeight(42, SPAWN_X, SPAWN_Z)).toBeGreaterThanOrEqual(15);
    expect(getBiomeAt(42, SPAWN_X, SPAWN_Z)).toBe('plains');
  });
});
