import { AIR, WATER, WATER_SOURCE } from './TerrainGenerator.js';

export const MAX_WATER_FLOW_DIST = 10;
export const MAX_CONTAINED_CELLS = 512;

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

  enqueueFlow(x, y, z, dist = 0) {
    const key = `${x},${y},${z}`;
    if (this.flowSeen.has(key)) return;
    this.flowSeen.add(key);
    this.flowQueue.push({ x, y, z, dist });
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
          this.enqueueFlow(nx, ny, nz, 1);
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
   * Checks if the horizontal plane at `y` starting from (startX, y, startZ) is a
   * fully enclosed container (bounded walls on all sides within MAX_CONTAINED_CELLS
   * and solid/non-AIR floor below every cell).
   */
  findContainedLevel(adapter, startX, y, startZ) {
    const startType = adapter.getBlock(startX, y, startZ);
    if (startType !== AIR && startType !== WATER && startType !== WATER_SOURCE) {
      return { contained: false, hasSource: false, airCells: [] };
    }

    const visited = new Set([`${startX},${startZ}`]);
    const queue = [[startX, startZ]];
    const airCells = [];
    let hasSource = false;
    let head = 0;

    while (head < queue.length) {
      if (visited.size > MAX_CONTAINED_CELLS) {
        return { contained: false, hasSource: false, airCells: [] };
      }
      const [cx, cz] = queue[head++];
      const ct = adapter.getBlock(cx, y, cz);
      if (ct === WATER_SOURCE || (ct === WATER && adapter.isNaturalWater?.(cx, y, cz))) {
        hasSource = true;
      } else if (ct === AIR) {
        airCells.push([cx, y, cz]);
      }

      if (y <= adapter.minY + 1 || adapter.getBlock(cx, y - 1, cz) === AIR) {
        return { contained: false, hasSource: false, airCells: [] };
      }

      for (const [nx, nz] of [
        [cx + 1, cz],
        [cx - 1, cz],
        [cx, cz + 1],
        [cx, cz - 1]
      ]) {
        const nk = `${nx},${nz}`;
        if (visited.has(nk)) continue;
        const nt = adapter.getBlock(nx, y, nz);
        if (nt === AIR || nt === WATER || nt === WATER_SOURCE) {
          visited.add(nk);
          queue.push([nx, nz]);
        }
      }
    }

    return { contained: true, hasSource, airCells };
  }

  /**
   * Checks whether a flowing WATER block at (targetX, targetY, targetZ)
   * is inside a contained level with a WATER_SOURCE or within MAX_WATER_FLOW_DIST
   * steps of a WATER_SOURCE.
   */
  hasSourceSupport(adapter, targetX, targetY, targetZ) {
    const container = this.findContainedLevel(adapter, targetX, targetY, targetZ);
    if (container.contained && container.hasSource) {
      return true;
    }

    const visited = new Map();
    const queue = [[targetX, targetY, targetZ, 0]];
    visited.set(`${targetX},${targetY},${targetZ}`, 0);
    let head = 0;

    while (head < queue.length) {
      const [cx, cy, cz, dist] = queue[head++];
      if (dist >= MAX_WATER_FLOW_DIST) continue;
      const nextDist = dist + 1;

      const candidates = [];
      if (cy + 1 <= adapter.maxY) {
        candidates.push([cx, cy + 1, cz]);
      }
      candidates.push(
        [cx + 1, cy, cz],
        [cx - 1, cy, cz],
        [cx, cy, cz + 1],
        [cx, cy, cz - 1]
      );

      for (const [nx, ny, nz] of candidates) {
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

      // Contained basin at source level: fill the entire enclosed area at this Y level
      const container = this.findContainedLevel(adapter, cell.x, cell.y, cell.z);
      if (container.contained && container.hasSource) {
        for (const [ax, ay, az] of container.airCells) {
          if (flowOps >= maxFlowOps) {
            this.enqueueFlow(cell.x, cell.y, cell.z, 0);
            break;
          }
          adapter.setBlock(ax, ay, az, WATER);
          flowOps++;
        }
        continue;
      }

      flowOps++;
      if (cell.dist >= MAX_WATER_FLOW_DIST) continue;
      const nextDist = cell.dist + 1;

      if (cell.y > adapter.minY + 1 && adapter.getBlock(cell.x, cell.y - 1, cell.z) === AIR) {
        adapter.setBlock(cell.x, cell.y - 1, cell.z, WATER);
        this.enqueueFlow(cell.x, cell.y - 1, cell.z, nextDist);
        continue;
      }

      const dirs = [
        [cell.x + 1, cell.y, cell.z],
        [cell.x - 1, cell.y, cell.z],
        [cell.x, cell.y, cell.z + 1],
        [cell.x, cell.y, cell.z - 1]
      ];
      for (const [nx, ny, nz] of dirs) {
        if (adapter.getBlock(nx, ny, nz) === AIR) {
          adapter.setBlock(nx, ny, nz, WATER);
          this.enqueueFlow(nx, ny, nz, nextDist);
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
