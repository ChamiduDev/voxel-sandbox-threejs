import { AIR, WATER, WATER_SOURCE } from './TerrainGenerator.js';

export const MAX_WATER_SPREAD = 7;
export const MAX_SUPPORT_SCAN = 256;

export function isWaterBlock(type) {
  return type === WATER || type === WATER_SOURCE;
}

export class WaterSimulator {
  constructor() {
    this.flowQueue = [];
    this.flowSeen = new Set();
    this.drainQueue = [];
    this.drainSeen = new Set();
  }

  clear() {
    this.flowQueue.length = 0;
    this.flowSeen.clear();
    this.drainQueue.length = 0;
    this.drainSeen.clear();
  }

  enqueueFlow(x, y, z, depth = 0) {
    const key = `${x},${y},${z}`;
    if (this.flowSeen.has(key)) return;
    this.flowSeen.add(key);
    this.flowQueue.push({ x, y, z, depth });
  }

  enqueueDrain(x, y, z) {
    const key = `${x},${y},${z}`;
    if (this.drainSeen.has(key)) return;
    this.drainSeen.add(key);
    this.drainQueue.push({ x, y, z });
  }

  onBlockChanged(adapter, x, y, z, newType) {
    if (newType === WATER_SOURCE) {
      this.enqueueFlow(x, y, z, 0);
      return;
    }

    if (newType === AIR) {
      const neighbors = [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y, z + 1],
        [x, y, z - 1],
        [x, y + 1, z],
        [x, y - 1, z]
      ];
      for (const [nx, ny, nz] of neighbors) {
        const nb = adapter.getBlock(nx, ny, nz);
        if (nb === WATER_SOURCE) {
          this.enqueueFlow(nx, ny, nz, 0);
        } else if (nb === WATER) {
          this.enqueueFlow(nx, ny, nz, 0);
          this.enqueueDrain(nx, ny, nz);
        }
      }
      return;
    }

    if (newType !== WATER) {
      const neighbors = [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y, z + 1],
        [x, y, z - 1],
        [x, y - 1, z]
      ];
      for (const [nx, ny, nz] of neighbors) {
        if (adapter.getBlock(nx, ny, nz) === WATER) {
          this.enqueueDrain(nx, ny, nz);
        }
      }
    }
  }

  /**
   * Checks whether a flowing WATER block at (targetX, targetY, targetZ)
   * can trace a valid upstream flow path back to a WATER_SOURCE block.
   */
  hasSourceSupport(adapter, targetX, targetY, targetZ) {
    const visited = new Map();
    const queue = [[targetX, targetY, targetZ, 0]];
    visited.set(`${targetX},${targetY},${targetZ}`, 0);
    let head = 0;

    while (head < queue.length && visited.size < MAX_SUPPORT_SCAN) {
      const [cx, cy, cz, horizDist] = queue[head++];

      // Upstream vertical drop (water falling from above resets horizontal distance)
      if (cy + 1 <= adapter.maxY) {
        const above = adapter.getBlock(cx, cy + 1, cz);
        if (above === WATER_SOURCE) return true;
        if (above === WATER) {
          if (adapter.isNaturalWater?.(cx, cy + 1, cz)) return true;
          const ak = `${cx},${cy + 1},${cz}`;
          const prev = visited.get(ak);
          if (prev === undefined || prev > 0) {
            visited.set(ak, 0);
            queue.push([cx, cy + 1, cz, 0]);
          }
        }
      }

      if (horizDist >= MAX_WATER_SPREAD) continue;

      const nextDist = horizDist + 1;
      const horiz = [
        [cx + 1, cy, cz],
        [cx - 1, cy, cz],
        [cx, cy, cz + 1],
        [cx, cy, cz - 1]
      ];
      for (const [nx, ny, nz] of horiz) {
        const nb = adapter.getBlock(nx, ny, nz);
        if (nb === WATER_SOURCE) return true;
        if (nb === WATER) {
          if (adapter.isNaturalWater?.(nx, ny, nz)) return true;
          const nk = `${nx},${ny},${nz}`;
          const prev = visited.get(nk);
          if (prev === undefined || prev > nextDist) {
            visited.set(nk, nextDist);
            queue.push([nx, ny, nz, nextDist]);
          }
        }
      }
    }

    return false;
  }

  step(adapter, maxFlowOps = 24, maxDrainOps = 16) {
    let flowOps = 0;
    while (this.flowQueue.length > 0 && flowOps < maxFlowOps) {
      const cell = this.flowQueue.shift();
      this.flowSeen.delete(`${cell.x},${cell.y},${cell.z}`);
      const b = adapter.getBlock(cell.x, cell.y, cell.z);
      if (b !== WATER && b !== WATER_SOURCE) continue;

      if (b === WATER && !adapter.isNaturalWater?.(cell.x, cell.y, cell.z)) {
        if (!this.hasSourceSupport(adapter, cell.x, cell.y, cell.z)) {
          this.enqueueDrain(cell.x, cell.y, cell.z);
          continue;
        }
      }

      flowOps++;

      if (cell.y > adapter.minY + 1 && adapter.getBlock(cell.x, cell.y - 1, cell.z) === AIR) {
        adapter.setBlock(cell.x, cell.y - 1, cell.z, WATER);
        this.enqueueFlow(cell.x, cell.y - 1, cell.z, 0);
        continue;
      }

      if (cell.depth < MAX_WATER_SPREAD) {
        const dirs = [
          [cell.x + 1, cell.y, cell.z],
          [cell.x - 1, cell.y, cell.z],
          [cell.x, cell.y, cell.z + 1],
          [cell.x, cell.y, cell.z - 1]
        ];
        for (const [nx, ny, nz] of dirs) {
          if (adapter.getBlock(nx, ny, nz) === AIR) {
            adapter.setBlock(nx, ny, nz, WATER);
            this.enqueueFlow(nx, ny, nz, cell.depth + 1);
          }
        }
      }
    }

    let drainOps = 0;
    while (this.drainQueue.length > 0 && drainOps < maxDrainOps) {
      const cell = this.drainQueue.shift();
      this.drainSeen.delete(`${cell.x},${cell.y},${cell.z}`);
      if (adapter.getBlock(cell.x, cell.y, cell.z) !== WATER) continue;
      if (adapter.isNaturalWater?.(cell.x, cell.y, cell.z)) continue;
      drainOps++;

      if (!this.hasSourceSupport(adapter, cell.x, cell.y, cell.z)) {
        adapter.setBlock(cell.x, cell.y, cell.z, AIR);
        const downstream = [
          [cell.x, cell.y - 1, cell.z],
          [cell.x + 1, cell.y, cell.z],
          [cell.x - 1, cell.y, cell.z],
          [cell.x, cell.y, cell.z + 1],
          [cell.x, cell.y, cell.z - 1]
        ];
        for (const [nx, ny, nz] of downstream) {
          if (adapter.getBlock(nx, ny, nz) === WATER) {
            this.enqueueDrain(nx, ny, nz);
          }
        }
      }
    }
  }

  get hasPendingWork() {
    return this.flowQueue.length > 0 || this.drainQueue.length > 0;
  }
}
