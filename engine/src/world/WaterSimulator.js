import { AIR, BERRY_BUSH_EMPTY, BERRY_BUSH_RIPE, WATER, WATER_SOURCE } from './TerrainGenerator.js';

export const WATER_FLOOR_Y = -2000;
export const MAX_VERTICAL_DROP = 1000;
export const DROP_SEARCH_RADIUS = 8;
export const FLAT_FLOW_DIST = 7;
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

  enqueueFlow(x, y, z, spread = 0, sourceY = y, rising = false) {
    this.enqueueFlowCell(x, y, z, spread, sourceY, rising);
  }

  enqueueFlowCell(x, y, z, spread = 0, sourceY = y, rising = false) {
    if (y <= WATER_FLOOR_Y) return;
    if (sourceY - y >= MAX_VERTICAL_DROP) return;
    const key = `${x},${y},${z}`;
    if (this.flowSeen.has(key)) return;
    this.flowSeen.add(key);
    this.flowQueue.push({ x, y, z, spread, sourceY, rising });
  }

  enqueueDrain(x, y, z) {
    const key = `${x},${y},${z}`;
    if (this.drainSeen.has(key)) return;
    this.drainSeen.add(key);
    this.drainQueue.push({ x, y, z });
  }

  onBlockChanged(adapter, x, y, z, newType) {
    if (newType === WATER_SOURCE) {
      this.enqueueFlowCell(x, y, z, 0);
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
          this.enqueueFlowCell(nx, ny, nz, 0);
        } else if (nb === WATER) {
          this.enqueueFlowCell(nx, ny, nz, 0);
          if (!adapter.isNaturalWater?.(nx, ny, nz)) {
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

  _canFlowDown(adapter, x, y, z, sourceY = y) {
    const by = y - 1;
    if (by <= WATER_FLOOR_Y || by < adapter.minY) return false;
    if (sourceY - by >= MAX_VERTICAL_DROP) return false;
    return isWaterPassable(adapter.getBlock(x, by, z));
  }

  /**
   * Finds the shortest distance (<= DROP_SEARCH_RADIUS) from (startX, y, startZ)
   * to any cell that can flow down (AIR/passable below).
   */
  _distanceToDrop(adapter, startX, y, startZ) {
    if (y - 1 <= WATER_FLOOR_Y || y - 1 < adapter.minY) return Infinity;
    if (this._canFlowDown(adapter, startX, y, startZ)) return 0;

    const visited = new Set([`${startX},${startZ}`]);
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
        if (this._canFlowDown(adapter, nx, y, nz)) {
          return dist + 1;
        }
        queue.push([nx, nz, dist + 1]);
      }
    }
    return Infinity;
  }

  _spreadFlat(adapter, x, y, z, spread, sourceY) {
    if (spread >= FLAT_FLOW_DIST) return;
    for (const [nx, nz] of [
      [x + 1, z],
      [x - 1, z],
      [x, z + 1],
      [x, z - 1]
    ]) {
      const nt = adapter.getBlock(nx, y, nz);
      if (isWaterPassable(nt)) {
        adapter.setBlock(nx, y, nz, WATER);
        this.enqueueFlowCell(nx, y, nz, spread + 1, sourceY);
      }
    }
  }

  _startBasinJob(startX, y, startZ, spread, sourceY) {
    if (y <= WATER_FLOOR_Y || y > sourceY) return;
    if (sourceY - y >= MAX_VERTICAL_DROP) return;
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
      spread,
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

          if (this._canFlowDown(adapter, cx, job.y, cz, job.sourceY)) {
            job.aborted = true;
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
          // Not a closed basin -> fall back to natural bounded flat spread from the origin cell
          this._spreadFlat(adapter, job.startX, job.y, job.startZ, job.spread, job.sourceY);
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
          let seedX = job.startX;
          let seedZ = job.startZ;
          if (nextY <= nextSourceY && nextY <= adapter.maxY && nextSourceY - nextY < MAX_VERTICAL_DROP) {
            for (const key of job.visited) {
              const [vx, vz] = key.split(',').map(Number);
              const t = adapter.getBlock(vx, nextY, vz);
              if (t === WATER || t === WATER_SOURCE) {
                seedX = vx;
                seedZ = vz;
                break;
              }
            }
          }
          this.basinJobs.shift();
          if (nextY <= nextSourceY && nextY <= adapter.maxY && nextSourceY - nextY < MAX_VERTICAL_DROP) {
            const aboveType = adapter.getBlock(seedX, nextY, seedZ);
            if (isWaterPassable(aboveType)) {
              adapter.setBlock(seedX, nextY, seedZ, WATER);
            }
            this.enqueueFlowCell(seedX, nextY, seedZ, 0, nextSourceY, true);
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
          job.cells.sort((a, b) => b[1] - a[1]);
          job.draining = true;
        } else {
          break;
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
      if (cell.sourceY - cell.y >= MAX_VERTICAL_DROP) continue;

      const b = adapter.getBlock(cell.x, cell.y, cell.z);
      if (b !== WATER && b !== WATER_SOURCE) continue;

      // 1. Always fall straight down if passable below (resets horizontal spread distance)
      if (this._canFlowDown(adapter, cell.x, cell.y, cell.z, cell.sourceY)) {
        adapter.setBlock(cell.x, cell.y - 1, cell.z, WATER);
        this.enqueueFlowCell(cell.x, cell.y - 1, cell.z, 0, cell.sourceY);
        flowOps++;
        continue;
      }

      const belowType = adapter.getBlock(cell.x, cell.y - 1, cell.z);
      const belowIsWater = belowType === WATER || belowType === WATER_SOURCE;

      // Falling water column landing on water below lets the lower layer spread/fill
      // (unless this cell was explicitly woken up by the lower basin finishing and rising)
      if (belowIsWater && b !== WATER_SOURCE && !cell.rising) {
        flowOps++;
        continue;
      }

      // 2. On solid floor (or WATER_SOURCE): check for downhill drop within DROP_SEARCH_RADIUS
      const dirs = [
        [cell.x + 1, cell.z],
        [cell.x - 1, cell.z],
        [cell.x, cell.z + 1],
        [cell.x, cell.z - 1]
      ];
      let minDropDist = Infinity;
      const dropDists = [];

      for (const [nx, nz] of dirs) {
        const nt = adapter.getBlock(nx, cell.y, nz);
        if (!isWaterPassable(nt) && nt !== WATER) {
          dropDists.push(Infinity);
          continue;
        }
        const d = this._distanceToDrop(adapter, nx, cell.y, nz);
        dropDists.push(d);
        if (d < minDropDist) minDropDist = d;
      }

      if (minDropDist < Infinity) {
        for (let i = 0; i < dirs.length; i++) {
          if (dropDists[i] !== minDropDist) continue;
          const [nx, nz] = dirs[i];
          if (isWaterPassable(adapter.getBlock(nx, cell.y, nz))) {
            adapter.setBlock(nx, cell.y, nz, WATER);
            this.enqueueFlowCell(nx, cell.y, nz, cell.spread + 1, cell.sourceY);
          }
        }
        flowOps++;
        continue;
      }

      // 3. No drop nearby: check if enclosed basin; if not, _stepBasinJobs falls back to _spreadFlat
      this._startBasinJob(cell.x, cell.y, cell.z, cell.spread, cell.sourceY);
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
