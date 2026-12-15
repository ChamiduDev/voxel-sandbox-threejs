import { describe, it, expect } from 'vitest';
import { solvePondBasin } from '../../../engine/src/world/TerrainGenerator.js';

describe('Priority-flood Pond Solver', () => {
  it('fills a closed bowl up to the lowest rim height with a flat waterTop', () => {
    // 5x5 grid centered at (0,0):
    // center (0,0) = 18
    // ring 1 (|x|<=1, |z|<=1) = 19
    // rim (|x|==2 or |z|==2) = 22, except notch at (2,0) = 20
    // outside (|x|>2 or |z|>2) = 16
    const heightFn = (x: number, z: number) => {
      const ax = Math.abs(x);
      const az = Math.abs(z);
      const d = Math.max(ax, az);
      if (d === 0) return 18;
      if (d === 1) return 19;
      if (d === 2) return x === 2 && z === 0 ? 20 : 22;
      return 16;
    };

    const res = solvePondBasin(0, 0, heightFn, 1024);
    expect(res).not.toBeNull();
    expect(res!.waterTop).toBe(20);
    // Center + 8 inner ring cells = 9 water columns; rim & notch stay dry
    expect(res!.cells.size).toBe(9);
    expect(res!.cells.has('0,0')).toBe(true);
    expect(res!.cells.has('1,1')).toBe(true);
    expect(res!.cells.has('2,0')).toBe(false);
    expect(res!.cells.has('2,1')).toBe(false);
  });

  it('returns null for a leaky bowl with no rim above center', () => {
    // Center = 18, channel at +x stays at 18 then drops to 16
    const heightFn = (x: number, z: number) => {
      if (z === 0 && x >= 0 && x <= 2) return 18;
      if (Math.abs(x) <= 2 && Math.abs(z) <= 2) return 22;
      return 16;
    };

    const res = solvePondBasin(0, 0, heightFn, 1024);
    expect(res).toBeNull();
  });
});
