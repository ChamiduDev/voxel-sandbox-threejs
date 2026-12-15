import {
  GLOWING_LAMP,
  LEVER_OFF,
  LEVER_ON,
  PROGRAMMABLE_BLOCK,
  REDSTONE_LAMP_OFF,
  REDSTONE_LAMP_ON,
  REDSTONE_WIRE,
  REDSTONE_WIRE_ON,
  TNT
} from './TerrainGenerator.js';
import { CARDINAL_STEPS, WIRE_PORTS } from './WireModes.js';

export const MAX_WIRE_LENGTH = 1000;
export const MAX_SCAN_BLOCKS = 8192;
export const MAX_GATE_DEPTH = 8;
export const MAX_GATES_PER_TICK = 256;

const STEP_BY_DIR = Object.fromEntries(CARDINAL_STEPS.map((s) => [s[0], s]));

export function isWireBlock(type) {
  return type === REDSTONE_WIRE || type === REDSTONE_WIRE_ON;
}

export function isRedstonePowerSource(type) {
  return type === LEVER_ON || type === REDSTONE_WIRE_ON;
}

export function isRedstoneConductive(type) {
  return (
    type === REDSTONE_WIRE ||
    type === REDSTONE_WIRE_ON ||
    type === LEVER_OFF ||
    type === LEVER_ON ||
    type === REDSTONE_LAMP_OFF ||
    type === REDSTONE_LAMP_ON ||
    type === PROGRAMMABLE_BLOCK ||
    type === TNT
  );
}

export function isLampBlock(type) {
  return type === REDSTONE_LAMP_OFF || type === REDSTONE_LAMP_ON || type === GLOWING_LAMP;
}

function getWirePorts(x, y, z, getWireMode) {
  const mode = getWireMode(x, y, z) || 'x';
  return WIRE_PORTS[mode] || WIRE_PORTS.x;
}

function isBlockOutputtingInDir(x, y, z, b, dir, programmableBlocks) {
  if (b === LEVER_ON) return true;
  if (b === PROGRAMMABLE_BLOCK) {
    const cfg = programmableBlocks?.get(`${x},${y},${z}`);
    if (!cfg || !cfg.outputOn) return false;
    if (cfg.mode === 'gate') {
      return (cfg.outDir || '+x') === dir;
    }
    return true;
  }
  return false;
}

/**
 * Strict port-matching connection check between adjacent blocks A (at ax,ay,az)
 * and B (at bx,by,bz) separated by cardinal direction `dir` (with opposite `oppDir`).
 * - Wire <-> Wire: both must have matching facing ports.
 * - Wire <-> Component: wire must have a port facing the component.
 * - Component <-> Component: direct adjacency only for sources into sinks/gates.
 */
export function connects(
  ax, ay, az, aType,
  bx, by, bz, bType,
  dir, oppDir,
  getWireMode,
  programmableBlocks
) {
  const aIsWire = isWireBlock(aType);
  const bIsWire = isWireBlock(bType);

  if (aIsWire && bIsWire) {
    return getWirePorts(ax, ay, az, getWireMode).has(dir) &&
      getWirePorts(bx, by, bz, getWireMode).has(oppDir);
  }
  if (aIsWire && isRedstoneConductive(bType)) {
    return getWirePorts(ax, ay, az, getWireMode).has(dir);
  }
  if (isRedstoneConductive(aType) && bIsWire) {
    return getWirePorts(bx, by, bz, getWireMode).has(oppDir);
  }
  if (isRedstoneConductive(aType) && isRedstoneConductive(bType)) {
    // Lamps and TNT are endpoints only; they do not pass signal to other components.
    if (aType === REDSTONE_LAMP_OFF || aType === REDSTONE_LAMP_ON || aType === TNT) return false;
    if (aType === LEVER_ON || aType === LEVER_OFF) {
      return bType !== LEVER_ON && bType !== LEVER_OFF;
    }
    if (aType === PROGRAMMABLE_BLOCK) {
      const cfg = programmableBlocks?.get(`${ax},${ay},${az}`);
      if (cfg && cfg.mode === 'gate' && (cfg.outDir || '+x') !== dir) return false;
      return bType !== LEVER_ON && bType !== LEVER_OFF;
    }
  }
  return false;
}

/**
 * Returns connected conductive neighbors for a block at (x, y, z) using strict port matching.
 */
export function getWireConnections(x, y, z, cType, getBlock, getWireMode, programmableBlocks = null) {
  const out = [];
  if (!isRedstoneConductive(cType)) return out;
  for (const [dir, dx, dy, dz, oppDir] of CARDINAL_STEPS) {
    const nx = x + dx;
    const ny = y + dy;
    const nz = z + dz;
    const nb = getBlock(nx, ny, nz);
    if (!isRedstoneConductive(nb)) continue;
    if (connects(x, y, z, cType, nx, ny, nz, nb, dir, oppDir, getWireMode, programmableBlocks)) {
      out.push([nx, ny, nz, nb, dir, oppDir]);
    }
  }
  return out;
}

export class CircuitSimulator {
  constructor() {
    this._updating = false;
    this.pendingGates = new Set();
  }

  get isUpdating() {
    return this._updating;
  }

  clear() {
    this.pendingGates.clear();
  }

  updateAt(adapter, startX, startY, startZ) {
    if (this._updating) return;
    this._updating = true;

    try {
      const { minY, maxY, getBlock, setBlock, getWireMode, programmableBlocks, onIgniteTnt } = adapter;

      const seeds = [[startX, startY, startZ]];
      for (const [, dx, dy, dz] of CARDINAL_STEPS) {
        seeds.push([startX + dx, startY + dy, startZ + dz]);
      }

      const visitedWires = new Set();
      const dirtySinks = new Set();

      for (const [sx, sy, sz] of seeds) {
        if (sy < minY || sy > maxY) continue;
        const sk = `${sx},${sy},${sz}`;
        const sb = getBlock(sx, sy, sz);

        if (isWireBlock(sb)) {
          if (visitedWires.has(sk)) continue;

          // BFS this wire net using strict wire-to-wire port matching
          const netCells = [];
          const netTerminals = []; // [tx, ty, tz, tb, oppDirFromTerminalToWire]
          const queue = [[sx, sy, sz]];
          visitedWires.add(sk);
          let head = 0;
          let powered = false;
          let capped = false;

          while (head < queue.length) {
            if (netCells.length >= MAX_SCAN_BLOCKS) {
              capped = true;
              break;
            }
            const [cx, cy, cz] = queue[head++];
            netCells.push([cx, cy, cz]);
            const cPorts = getWirePorts(cx, cy, cz, getWireMode);

            for (const [dir, dx, dy, dz, oppDir] of CARDINAL_STEPS) {
              if (!cPorts.has(dir)) continue;
              const nx = cx + dx;
              const ny = cy + dy;
              const nz = cz + dz;
              if (ny < minY || ny > maxY) continue;
              const nb = getBlock(nx, ny, nz);
              if (!isRedstoneConductive(nb)) continue;

              if (isWireBlock(nb)) {
                if (!getWirePorts(nx, ny, nz, getWireMode).has(oppDir)) continue;
                const nk = `${nx},${ny},${nz}`;
                if (!visitedWires.has(nk)) {
                  visitedWires.add(nk);
                  queue.push([nx, ny, nz]);
                }
              } else {
                // Non-wire conductive terminal touching an open port of this wire
                netTerminals.push([nx, ny, nz, nb]);
                if (!powered && isBlockOutputtingInDir(nx, ny, nz, nb, oppDir, programmableBlocks)) {
                  powered = true;
                }
              }
            }
          }

          if (capped) {
            console.warn(`[CircuitSimulator] Wire net scan capped at ${MAX_SCAN_BLOCKS} blocks near (${sx},${sy},${sz})`);
          }

          const targetWireType = powered ? REDSTONE_WIRE_ON : REDSTONE_WIRE;
          for (const [wx, wy, wz] of netCells) {
            if (getBlock(wx, wy, wz) !== targetWireType) {
              setBlock(wx, wy, wz, targetWireType);
            }
          }

          for (const [tx, ty, tz, tb] of netTerminals) {
            if (tb !== LEVER_ON && tb !== LEVER_OFF) {
              dirtySinks.add(`${tx},${ty},${tz}`);
            }
          }
        } else if (
          sb === REDSTONE_LAMP_OFF ||
          sb === REDSTONE_LAMP_ON ||
          sb === TNT ||
          sb === PROGRAMMABLE_BLOCK
        ) {
          dirtySinks.add(sk);
        }
      }

      for (const tKey of dirtySinks) {
        const [tx, ty, tz] = tKey.split(',').map(Number);
        if (ty < minY || ty > maxY) continue;
        const tb = getBlock(tx, ty, tz);

        if (tb === PROGRAMMABLE_BLOCK) {
          const cfg = programmableBlocks.get(tKey);
          if (cfg && cfg.mode === 'gate') {
            this.pendingGates.add(tKey);
          }
          continue;
        }

        if (tb !== REDSTONE_LAMP_OFF && tb !== REDSTONE_LAMP_ON && tb !== TNT) continue;

        let on = false;
        for (const [, dx, dy, dz, oppDir] of CARDINAL_STEPS) {
          const nx = tx + dx;
          const ny = ty + dy;
          const nz = tz + dz;
          if (ny < minY || ny > maxY) continue;
          const nb = getBlock(nx, ny, nz);
          if (nb === REDSTONE_WIRE_ON) {
            if (getWirePorts(nx, ny, nz, getWireMode).has(oppDir)) {
              on = true;
              break;
            }
          } else if (isBlockOutputtingInDir(nx, ny, nz, nb, oppDir, programmableBlocks)) {
            on = true;
            break;
          }
        }

        if (tb === REDSTONE_LAMP_OFF && on) {
          setBlock(tx, ty, tz, REDSTONE_LAMP_ON);
        } else if (tb === REDSTONE_LAMP_ON && !on) {
          setBlock(tx, ty, tz, REDSTONE_LAMP_OFF);
        } else if (tb === TNT && on) {
          onIgniteTnt?.(tx, ty, tz);
        }
      }
    } finally {
      this._updating = false;
    }
  }

  // Alias kept for existing callers
  updateNetwork(adapter, startX, startY, startZ) {
    this.updateAt(adapter, startX, startY, startZ);
  }

  tickGates(adapter) {
    if (this._updating || this.pendingGates.size === 0) return;

    const batch = [];
    for (const key of this.pendingGates) {
      this.pendingGates.delete(key);
      batch.push(key);
      if (batch.length >= MAX_GATES_PER_TICK) break;
    }

    const toUpdate = [];
    for (const key of batch) {
      const [gx, gy, gz] = key.split(',').map(Number);
      if (adapter.getBlock(gx, gy, gz) !== PROGRAMMABLE_BLOCK) continue;
      const cfg = adapter.programmableBlocks.get(key);
      if (!cfg || cfg.mode !== 'gate') continue;

      const outDir = cfg.outDir || '+x';
      const inputs = [];

      for (const [dir, dx, dy, dz, oppDir] of CARDINAL_STEPS) {
        if (dir === outDir) continue;
        const nx = gx + dx;
        const ny = gy + dy;
        const nz = gz + dz;
        if (ny < adapter.minY || ny > adapter.maxY) continue;
        const nb = adapter.getBlock(nx, ny, nz);
        if (isWireBlock(nb)) {
          if (getWirePorts(nx, ny, nz, adapter.getWireMode).has(oppDir)) {
            inputs.push(nb === REDSTONE_WIRE_ON);
          }
        } else if (nb === LEVER_ON || nb === LEVER_OFF) {
          inputs.push(nb === LEVER_ON);
        } else if (nb === PROGRAMMABLE_BLOCK) {
          const nCfg = adapter.programmableBlocks.get(`${nx},${ny},${nz}`);
          if (nCfg && (nCfg.mode !== 'gate' || (nCfg.outDir || '+x') === oppDir)) {
            inputs.push(Boolean(nCfg.outputOn));
          }
        }
      }

      let nextOut = false;
      const gt = (cfg.gateType || 'OR').toUpperCase();
      if (gt === 'AND') {
        nextOut = inputs.length > 0 && inputs.every(Boolean);
      } else if (gt === 'NOT') {
        nextOut = !inputs.some(Boolean);
      } else if (gt === 'XOR') {
        let count = 0;
        for (const v of inputs) if (v) count++;
        nextOut = count % 2 === 1;
      } else {
        nextOut = inputs.some(Boolean);
      }

      if (Boolean(cfg.outputOn) !== nextOut) {
        cfg.outputOn = nextOut;
        adapter.onGateChanged?.(key, cfg);
        const step = STEP_BY_DIR[outDir];
        if (step) {
          toUpdate.push([gx + step[1], gy + step[2], gz + step[3]]);
        } else {
          toUpdate.push([gx, gy, gz]);
        }
      }
    }

    for (const [ux, uy, uz] of toUpdate) {
      this.updateAt(adapter, ux, uy, uz);
    }
  }

  tickClocks(adapter, dt) {
    if (dt <= 0 || adapter.programmableBlocks.size === 0) return;
    const toUpdate = [];

    for (const [key, cfg] of adapter.programmableBlocks.entries()) {
      if (cfg.mode !== 'clock') continue;
      cfg.timerAccum = (cfg.timerAccum || 0) + dt * 1000;
      const interval = Math.max(250, Math.min(30000, Number(cfg.intervalMs) || 1000));
      if (cfg.timerAccum >= interval) {
        cfg.timerAccum = 0;
        cfg.outputOn = !cfg.outputOn;
        if (adapter.getBlock(cfg.x, cfg.y, cfg.z) === PROGRAMMABLE_BLOCK) {
          adapter.onGateChanged?.(key, cfg);
          toUpdate.push([cfg.x, cfg.y, cfg.z]);
        } else {
          adapter.programmableBlocks.delete(key);
          adapter.onGateRemoved?.(key, cfg);
        }
      }
    }

    for (const [gx, gy, gz] of toUpdate) {
      this.updateAt(adapter, gx, gy, gz);
    }
  }
}
