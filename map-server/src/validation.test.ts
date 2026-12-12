import { describe, it, expect } from 'vitest';
import { validateMapJson } from './validation.js';

describe('validateMapJson', () => {
  it('accepts valid map JSON state', () => {
    const res = validateMapJson({
      version: 1,
      world: {
        seed: 12345,
        blocks: [
          [1, 2, 3, 4],
          [10, 20, 30, 0],
        ],
        berryTimers: [['1,2,3', 5.5]],
      },
      torches: [{ x: 2, y: 3, z: 4 }],
      environment: { time: 0.5, weather: 'rain', timeFrozen: true, weatherFrozen: false },
    });

    expect(res.valid).toBe(true);
    if (res.valid) {
      expect(res.data.world.seed).toBe(12345);
      expect(res.data.world.blocks).toHaveLength(2);
    }
  });

  it('rejects missing world or malformed block entries', () => {
    expect(validateMapJson({}).valid).toBe(false);
    expect(
      validateMapJson({
        world: { seed: 1, blocks: [[1, 2, 'bad', 4]] },
      }).valid
    ).toBe(false);
  });
});
