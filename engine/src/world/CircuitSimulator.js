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
export const MAX_SCAN_BLOCKS = 4096;
export const MAX_GATE_DEPTH = 8;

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

/**
 * Returns connected conductive neighbors for a block at (x, y, z).
 * Wires connect only through matching 2-port shapes, same-orientation vertical
 * steps, or diagonal step-up/down bridges along their horizontal ports.
 */
export function getWireConnections(x, y, z, cType, getBlock, getWireMode) {
  const out = [];
  const cIsWire = isWireBlock(cType);
  const cMode = cIsWire ? (getWireMode(x, y, z) || 'x') : null;
  const cPorts = cMode ? (WIRE_PORTS[cMode] || WIRE_PORTS.x) : null;

  for (const [dir, dx, dy, dz, oppDir] of CARDINAL_STEPS) {
    const nx = x + dx;
    const ny = y + dy;
    const nz = z + dz;
    const nb = getBlock(nx, ny, nz);
    if (!isRedstoneConductive(nb)) continue;

    const nIsWire = isWireBlock(nb);
    const nMode = nIsWire ? (getWireMode(nx, ny, nz) || 'x') : null;
    const nPorts = nMode ? (WIRE_PORTS[nMode] || WIRE_PORTS.x) : null;

    if (dy !== 0 && cIsWire && nIsWire && cMode === nMode) {
      out.push([nx, ny, nz, nb]);
      continue;
    }
    if (cPorts && !cPorts.has(dir)) continue;
    if (nPorts && !nPorts.has(oppDir)) continue;
    out.push([nx, ny, nz, nb]);
  }

  // Diagonal step-up / step-down bridges along horizontal ports
  if (cIsWire && cPorts) {
    for (const [dir, dx, , dz, oppDir] of CARDINAL_STEPS) {
      if (dx === 0 && dz === 0) continue;
      if (!cPorts.has(dir)) continue;
      for (const sdy of [1, -1]) {
        const nx = x + dx;
        const ny = y + sdy;
        const nz = z + dz;
        const nb = getBlock(nx, ny, nz);
        if (!isWireBlock(nb)) continue;
        const nMode = getWireMode(nx, ny, nz) || 'x';
        const nPorts = WIRE_PORTS[nMode] || WIRE_PORTS.x;
        if (nPorts.has(oppDir)) {
          out.push([nx, ny, nz, nb]);
        }
      }
    }
  }

  return out;
}

export class CircuitSimulator {
  constructor() {
    this._updating = false;
  }

  get isUpdating() {
    return this._updating;
  }

  updateNetwork(adapter, startX, startY, startZ, depth = 0) {
    if (this._updating || depth > MAX_GATE_DEPTH) return;
    this._updating = true;
    const changedGates = [];

    try {
      const { minY, maxY, getBlock, setBlock, getWireMode, programmableBlocks, onIgniteTnt, onGateChanged } = adapter;
      const sources = [];
      const scanned = new Set();
      const scanQ = [[startX, startY, startZ]];
      scanned.add(`${startX},${startY},${startZ}`);
      let scanHead = 0;

      while (scanHead < scanQ.length && scanned.size < MAX_SCAN_BLOCKS) {
        const [cx, cy, cz] = scanQ[scanHead++];
        const b = getBlock(cx, cy, cz);
        const key = `${cx},${cy},${cz}`;
        const prog = programmableBlocks.get(key);
        if (b === LEVER_ON || (b === PROGRAMMABLE_BLOCK && prog?.outputOn)) {
          sources.push([cx, cy, cz, MAX_WIRE_LENGTH + 1]);
        }
        for (const [nx, ny, nz] of getWireConnections(cx, cy, cz, b, getBlock, getWireMode)) {
          if (ny < minY || ny > maxY) continue;
          const nk = `${nx},${ny},${nz}`;
          if (scanned.has(nk)) continue;
          scanned.add(nk);
          scanQ.push([nx, ny, nz]);
        }
      }

      const powerMap = new Map();
      const source1 = new Map();
      const source2 = new Map();
      const gateInputPowered = new Set();
      const bfsQ = [];
      let bfsHead = 0;

      for (const [sx, sy, sz, p] of sources) {
        const sk = `${sx},${sy},${sz}`;
        powerMap.set(sk, p);
        source1.set(sk, sk);
        source2.set(sk, null);
        bfsQ.push([sx, sy, sz, p, sk]);
      }

      while (bfsHead < bfsQ.length) {
        const [cx, cy, cz, p, waveSource] = bfsQ[bfsHead++];
        if (p <= 1) continue;
        const cb = getBlock(cx, cy, cz);
        for (const [nx, ny, nz, nb] of getWireConnections(cx, cy, cz, cb, getBlock, getWireMode)) {
          if (ny < minY || ny > maxY) continue;
          const nk = `${nx},${ny},${nz}`;
          if (nb === PROGRAMMABLE_BLOCK) {
            if (waveSource !== nk) {
              gateInputPowered.add(nk);
            }
            continue;
          }
          const nextP = p - 1;
          const curP = powerMap.get(nk) || 0;
          const curS1 = source1.get(nk) || null;
          const curS2 = source2.get(nk) || null;
          let shouldPush = false;

          if (curP < nextP) {
            powerMap.set(nk, nextP);
            if (curS1 && curS1 !== waveSource && !curS2) {
              source2.set(nk, curS1);
            }
            source1.set(nk, waveSource);
            shouldPush = true;
          } else if (curS1 !== waveSource && !curS2) {
            source2.set(nk, waveSource);
            shouldPush = true;
          }

          if (
            shouldPush &&
            (nb === REDSTONE_WIRE ||
              nb === REDSTONE_WIRE_ON ||
              nb === LEVER_ON ||
              nb === LEVER_OFF)
          ) {
            bfsQ.push([nx, ny, nz, Math.max(curP, nextP), waveSource]);
          }
        }
      }

      for (const key of scanned) {
        const [bx, by, bz] = key.split(',').map(Number);
        const b = getBlock(bx, by, bz);
        const powered = (powerMap.get(key) || 0) > 0;

        if (b === REDSTONE_WIRE && powered) {
          setBlock(bx, by, bz, REDSTONE_WIRE_ON);
        } else if (b === REDSTONE_WIRE_ON && !powered) {
          setBlock(bx, by, bz, REDSTONE_WIRE);
        } else if (b === REDSTONE_LAMP_OFF && powered) {
          setBlock(bx, by, bz, REDSTONE_LAMP_ON);
        } else if (b === REDSTONE_LAMP_ON && !powered) {
          setBlock(bx, by, bz, REDSTONE_LAMP_OFF);
        } else if (b === TNT && powered) {
          onIgniteTnt?.(bx, by, bz);
        } else if (b === PROGRAMMABLE_BLOCK) {
          const cfg = programmableBlocks.get(key);
          if (cfg && cfg.mode === 'gate') {
            const hasExtInput = gateInputPowered.has(key);
            const nextOut = cfg.gateType === 'NOT' ? !hasExtInput : hasExtInput;
            if (cfg.outputOn !== nextOut) {
              cfg.outputOn = nextOut;
              onGateChanged?.(key, cfg);
              changedGates.push([bx, by, bz]);
            }
          }
        }
      }
    } finally {
      this._updating = false;
    }

    for (const [gx, gy, gz] of changedGates) {
      this.updateNetwork(adapter, gx, gy, gz, depth + 1);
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
      this.updateNetwork(adapter, gx, gy, gz);
    }
  }
}
