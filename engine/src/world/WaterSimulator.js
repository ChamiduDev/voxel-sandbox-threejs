import { AIR, BERRY_BUSH_EMPTY, BERRY_BUSH_RIPE, WATER, WATER_SOURCE } from './TerrainGenerator.js';

export const WATER_FLOOR_Y = -2000;
export const DROP_SEARCH_RADIUS = 8;
export const BASIN_CAP = 200_000;
export const DRAIN_SCAN_CAP = 50_000;

export function isWaterBlock(type) {
  return type === WATER || type === WATER_SOURCE;
}

export function isWaterPassable(type) {
  return type === AIR || type === BERRY_BUSH_RIPE || type === BERRY_BUSH_EMPTY;
}

export class WaterSimulator {
  constructor() {
    this.flowQueue = [];
    this.flowSeen = new Set();
    this.drainQueue = [];
    this.drainSeen = new Set();
    this.basinJobs = [];
    this.drainJobs = [];
  }

  clear() {
    this.flowQueue.length = 0;
    this.flowSeen.clear();
    this.drainQueue.length = 0;
    this.drainSeen.clear();
    this.basinJobs.length = 0;
    this.drainJobs.length = 0;
  }

  enqueueFlow(x, y, z, _dist = 0, sourceY = y) {
    this.enqueueFlowCell(x, y, z, sourceY);
  }

  enqueueFlowCell(x, y, z, sourceY = y) {
    if (y <= WATER_FLOOR_Y) return;
    const key = `${x},${y},${z}`;
    if (this.flowSeen.has(key)) return;
    this.flowSeen.add(key);
    this.flowQueue.push({ x, y, z, sourceY });
  }

  enqueueDrain(x, y, z) {
    const key = `${x},${y},${z}`;
    if (this.drainSeen.has(key)) return;
    this.drainSeen.add(key);
    this.drainQueue.push({ x, y, z });
  }

  onBlockChanged(adapter, x, y, z, newType) {
    if (newType === WATER_SOURCE) {
      this.enqueueFlowCell(x, y, z, y);
      return;
    }

    if (isWaterPassable(newType)) {
      const neighbors = [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y, z + 1],
        [x, y, z - 1],
        [x, y + 1, z],
        [x, y - 1, z]
      ];
      for (const [nx, ny, nz] of neighbors) {
        if (ny <= WATER_FLOOR_Y) continue;
        const nb = adapter.getBlock(nx, ny, nz);
        if (nb === WATER_SOURCE) {
          this.enqueueFlowCell(nx, ny, nz, ny);
        } else if (nb === WATER) {
          if (adapter.isNaturalWater?.(nx, ny, nz)) {
            this.enqueueFlowCell(nx, ny, nz, ny);
          } else {
            this.enqueueFlowCell(nx, ny, nz, ny);
            this.enqueueDrain(nx, ny, nz);
          }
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
        if (adapter.getBlock(nx, ny, nz) === WATER && !adapter.isNaturalWater?.(nx, ny, nz)) {
          this.enqueueDrain(nx, ny, nz);
        }
      }
    }
  }

  _canFlowDown(adapter, x, y, z) {
    const by = y - 1;
    return by > WATER_FLOOR_Y && by >= adapter.minY && isWaterPassable(adapter.getBlock(x, by, z));
  }

  /**
   * BFS on the same Y over AIR cells (with solid/water floor) up to DROP_SEARCH_RADIUS
   * looking for a cell whose block below is AIR. Returns shortest path [[x,y,z], ...] or null.
   */
  _findDropPath(adapter, startX, y, startZ) {
    if (y - 1 <= WATER_FLOOR_Y || y - 1 < adapter.minY) return null;

    const visited = new Set([`${startX},${startZ}`]);
    const parent = new Map();
    const queue = [[startX, startZ, 0]];
    let head = 0;

    while (head < queue.length) {
      const [cx, cz, dist] = queue[head++];
      if (dist >= DROP_SEARCH_RADIUS) continue;

      for (const [nx, nz] of [
        [cx + 1, cz],
        [cx - 1, cz],
        [cx, cz + 1],
        [cx, cz - 1]
      ]) {
        const nk = `${nx},${nz}`;
        if (visited.has(nk)) continue;
        const nt = adapter.getBlock(nx, y, nz);
        if (!isWaterPassable(nt) && nt !== WATER) continue;
        visited.add(nk);
        parent.set(nk, `${cx},${cz}`);

        if (isWaterPassable(nt) && this._canFlowDown(adapter, nx, y, nz)) {
          // Reconstruct shortest path from start to [nx, nz]
          const path = [];
          let cur = nk;
          const startKey = `${startX},${startZ}`;
          while (cur && cur !== startKey) {
            const [px, pz] = cur.split(',').map(Number);
            path.push([px, y, pz]);
            cur = parent.get(cur);
          }
          path.reverse();
          return path;
        }
        queue.push([nx, nz, dist + 1]);
      }
    }
    return null;
  }

  _startBasinJob(startX, y, startZ, sourceY) {
    if (y <= WATER_FLOOR_Y || y > sourceY) return;
    // Avoid duplicate active job at same Y & start cell
    const startKey = `${startX},${startZ}`;
    for (const job of this.basinJobs) {
      if (job.y === y && job.visited.has(startKey)) {
        if (sourceY > job.sourceY) job.sourceY = sourceY;
        return;
      }
    }
    this.basinJobs.push({
      startX,
      startZ,
      y,
      sourceY,
      visited: new Set([startKey]),
      queue: [[startX, startZ]],
      head: 0,
      airCells: [],
      aborted: false,
      flushIdx: 0,
      filling: false
    });
  }

  _stepBasinJobs(adapter, budget) {
    let ops = 0;
    while (this.basinJobs.length > 0 && ops < budget) {
      const job = this.basinJobs[0];
      if (job.aborted) {
        this.basinJobs.shift();
        continue;
      }

      if (!job.filling) {
        while (job.head < job.queue.length && ops < budget) {
          if (job.visited.size > BASIN_CAP) {
            job.aborted = true;
            break;
          }
          const [cx, cz] = job.queue[job.head++];
          ops++;

          const ct = adapter.getBlock(cx, job.y, cz);
          if (isWaterPassable(ct)) {
            job.airCells.push([cx, job.y, cz]);
          }

          if (this._canFlowDown(adapter, cx, job.y, cz)) {
            job.aborted = true;
            this.enqueueFlowCell(cx, job.y, cz, job.sourceY);
            break;
          }

          for (const [nx, nz] of [
            [cx + 1, cz],
            [cx - 1, cz],
            [cx, cz + 1],
            [cx, cz - 1]
          ]) {
            const nk = `${nx},${nz}`;
            if (job.visited.has(nk)) continue;
            const nt = adapter.getBlock(nx, job.y, nz);
            if (isWaterPassable(nt) || nt === WATER || nt === WATER_SOURCE) {
              job.visited.add(nk);
              job.queue.push([nx, nz]);
            }
          }
        }

        if (job.aborted) {
          this.basinJobs.shift();
          continue;
        }
        if (job.head >= job.queue.length) {
          job.filling = true;
        }
      }

      if (job.filling) {
        while (job.flushIdx < job.airCells.length && ops < budget) {
          const [ax, ay, az] = job.airCells[job.flushIdx++];
          if (isWaterPassable(adapter.getBlock(ax, ay, az))) {
            adapter.setBlock(ax, ay, az, WATER);
          }
          ops++;
        }
        if (job.flushIdx >= job.airCells.length) {
          const nextY = job.y + 1;
          const nextSourceY = job.sourceY;
          const sx = job.startX;
          const sz = job.startZ;
          this.basinJobs.shift();
          if (nextY <= nextSourceY && nextY <= adapter.maxY) {
            const aboveType = adapter.getBlock(sx, nextY, sz);
            if (aboveType === WATER || aboveType === WATER_SOURCE) {
              this._startBasinJob(sx, nextY, sz, nextSourceY);
            }
          }
        }
      }
    }
  }

  _stepDrainJobs(adapter, maxDrainOps) {
    let drainOps = 0;

    while (drainOps < maxDrainOps) {
      if (this.drainJobs.length === 0) {
        if (this.drainQueue.length === 0) break;
        const start = this.drainQueue.shift();
        this.drainSeen.delete(`${start.x},${start.y},${start.z}`);
        const st = adapter.getBlock(start.x, start.y, start.z);
        if (st !== WATER || adapter.isNaturalWater?.(start.x, start.y, start.z)) continue;

        this.drainJobs.push({
          visited: new Set([`${start.x},${start.y},${start.z}`]),
          queue: [[start.x, start.y, start.z]],
          head: 0,
          cells: [],
          hasSupport: false,
          draining: false,
          drainIdx: 0
        });
      }

      const job = this.drainJobs[0];
      if (!job.draining) {
        let scanBudget = maxDrainOps * 64;
        while (job.head < job.queue.length && scanBudget > 0) {
          if (job.visited.size > DRAIN_SCAN_CAP) {
            job.hasSupport = true;
            break;
          }
          const [cx, cy, cz] = job.queue[job.head++];
          scanBudget--;
          job.cells.push([cx, cy, cz]);

          for (const [nx, ny, nz] of [
            [cx + 1, cy, cz],
            [cx - 1, cy, cz],
            [cx, cy + 1, cz],
            [cx, cy - 1, cz],
            [cx, cy, cz + 1],
            [cx, cy, cz - 1]
          ]) {
            if (ny < adapter.minY || ny > adapter.maxY) continue;
            const nb = adapter.getBlock(nx, ny, nz);
            if (nb === WATER_SOURCE || (nb === WATER && adapter.isNaturalWater?.(nx, ny, nz))) {
              job.hasSupport = true;
              break;
            }
            if (nb === WATER) {
              const nk = `${nx},${ny},${nz}`;
              if (!job.visited.has(nk)) {
                job.visited.add(nk);
                job.queue.push([nx, ny, nz]);
              }
            }
          }
          if (job.hasSupport) break;
        }

        if (job.hasSupport) {
          this.drainJobs.shift();
          continue;
        }

        if (job.head >= job.queue.length) {
          // Top-down drain order
          job.cells.sort((a, b) => b[1] - a[1]);
          job.draining = true;
        } else {
          break; // Wait for next tick to finish scanning
        }
      }

      if (job.draining) {
        while (job.drainIdx < job.cells.length && drainOps < maxDrainOps) {
          const [dx, dy, dz] = job.cells[job.drainIdx++];
          if (adapter.getBlock(dx, dy, dz) === WATER && !adapter.isNaturalWater?.(dx, dy, dz)) {
            adapter.setBlock(dx, dy, dz, AIR);
            drainOps++;
          }
        }
        if (job.drainIdx >= job.cells.length) {
          this.drainJobs.shift();
        } else {
          break;
        }
      }
    }
  }

  step(adapter, maxFlowOps = 24, maxDrainOps = 16) {
    if (this.basinJobs.length > 0) {
      this._stepBasinJobs(adapter, maxFlowOps * 64);
    }

    let flowOps = 0;
    while (this.flowQueue.length > 0 && flowOps < maxFlowOps) {
      const cell = this.flowQueue.shift();
      this.flowSeen.delete(`${cell.x},${cell.y},${cell.z}`);
      if (cell.y <= WATER_FLOOR_Y || cell.y < adapter.minY) continue;

      const b = adapter.getBlock(cell.x, cell.y, cell.z);
      if (b !== WATER && b !== WATER_SOURCE) continue;

      if (this._canFlowDown(adapter, cell.x, cell.y, cell.z)) {
        adapter.setBlock(cell.x, cell.y - 1, cell.z, WATER);
        this.enqueueFlowCell(cell.x, cell.y - 1, cell.z, cell.sourceY);
        flowOps++;
        continue;
      }

      const belowType = adapter.getBlock(cell.x, cell.y - 1, cell.z);
      const belowIsWater = belowType === WATER || belowType === WATER_SOURCE;

      // If this water block is a falling column landing on water below (not a source itself),
      // let the water layer below handle horizontal spreading/basin filling rather than
      // building floating water bridges across the air above it.
      if (belowIsWater && b !== WATER_SOURCE) {
        flowOps++;
        continue;
      }

      const dropPath = this._findDropPath(adapter, cell.x, cell.y, cell.z);
      if (dropPath && dropPath.length > 0) {
        for (const [px, py, pz] of dropPath) {
          if (isWaterPassable(adapter.getBlock(px, py, pz))) {
            adapter.setBlock(px, py, pz, WATER);
          }
        }
        const [endX, endY, endZ] = dropPath[dropPath.length - 1];
        this.enqueueFlowCell(endX, endY, endZ, cell.sourceY);
        flowOps++;
        continue;
      }

      // No drop within 8 blocks -> basin fill
      this._startBasinJob(cell.x, cell.y, cell.z, cell.sourceY);
      flowOps++;
    }

    if (this.basinJobs.length > 0) {
      this._stepBasinJobs(adapter, maxFlowOps * 64);
    }

    if (this.drainQueue.length > 0 || this.drainJobs.length > 0) {
      this._stepDrainJobs(adapter, maxDrainOps);
    }
  }

  get hasPendingWork() {
    return (
      this.flowQueue.length > 0 ||
      this.drainQueue.length > 0 ||
      this.basinJobs.length > 0 ||
      this.drainJobs.length > 0
    );
  }
}
