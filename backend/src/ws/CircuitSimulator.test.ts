import { describe, it, expect } from 'vitest';
import {
  AIR,
  LEVER_OFF,
  LEVER_ON,
  PROGRAMMABLE_BLOCK,
  REDSTONE_LAMP_OFF,
  REDSTONE_LAMP_ON,
  REDSTONE_WIRE,
  REDSTONE_WIRE_ON,
} from '../../../engine/src/world/TerrainGenerator.js';
import {
  CircuitAdapter,
  CircuitSimulator,
  ProgrammableGateConfig,
} from '../../../engine/src/world/CircuitSimulator.js';

function createTestHarness() {
  const blocks = new Map<string, number>();
  const wireModes = new Map<string, string>();
  const programmableBlocks = new Map<string, ProgrammableGateConfig>();
  const sim = new CircuitSimulator();

  const key = (x: number, y: number, z: number) => `${x},${y},${z}`;
  const getBlock = (x: number, y: number, z: number) => blocks.get(key(x, y, z)) ?? AIR;
  const setBlock = (x: number, y: number, z: number, t: number) => {
    blocks.set(key(x, y, z), t);
  };
  const setWire = (x: number, y: number, z: number, mode = 'x') => {
    setBlock(x, y, z, REDSTONE_WIRE);
    wireModes.set(key(x, y, z), mode);
  };

  const adapter: CircuitAdapter = {
    minY: -64,
    maxY: 256,
    getBlock,
    setBlock,
    getWireMode: (x, y, z) => wireModes.get(key(x, y, z)) || 'x',
    programmableBlocks,
  };

  return { sim, adapter, blocks, wireModes, programmableBlocks, getBlock, setBlock, setWire };
}

describe('Shared CircuitSimulator (Strict Port Matching & Tick-Delayed Gates)', () => {
  it('powers matching 2-port straight/L-turn wires without shorting parallel touching lines', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    // Main X-axis line at z=0: Lever(0,10,0) -> wire x(1,10,0) -> L-turn sw(2,10,0) -> wire z(2,10,1) -> Lamp(2,10,2)
    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 10, 0, 'sw'); // connects -x and +z
    setWire(2, 10, 1, 'z');
    setBlock(2, 10, 2, REDSTONE_LAMP_OFF);

    // Parallel X-axis wire at z=1 (touching (1,10,0) and (2,10,1)) must NOT short
    setWire(1, 10, 1, 'x');
    setWire(3, 10, 1, 'x');
    setBlock(4, 10, 1, REDSTONE_LAMP_OFF);

    sim.updateAt(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 1)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 2)).toBe(REDSTONE_LAMP_ON);

    // Parallel line stays unpowered
    expect(getBlock(1, 10, 1)).toBe(REDSTONE_WIRE);
    expect(getBlock(4, 10, 1)).toBe(REDSTONE_LAMP_OFF);
  });

  it('isolates stacked wires (x above z, and x above x) unless connected by y/vertical ports', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    // Lower x wire at y=10
    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 10, 0, 'x');

    // Stacked x wire directly above at y=11: must NOT short!
    setWire(1, 11, 0, 'x');
    setWire(2, 11, 0, 'x');

    // Stacked z wire directly below at y=9: must NOT short!
    setWire(1, 9, 0, 'z');

    sim.updateAt(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(1, 11, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(2, 11, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(1, 9, 0)).toBe(REDSTONE_WIRE);
  });

  it('does NOT connect diagonal step-up wires without explicit vertical ports', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 11, 0, 'x'); // diagonal step-up: must NOT connect
    setWire(3, 10, 0, 'x');

    sim.updateAt(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 11, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_WIRE);
  });

  it('supports vertical L-turns, 2-ring Cross (xz, xy, zy), and 3-ring Super Cross (xyz)', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    // Vertical L-turn: Lever(0,10,0) -> x(1,10,0) -> wu(2,10,0) [-x,+y] -> y(2,11,0) -> ed(2,12,0) [-y,+x] -> Lamp(3,12,0)
    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 10, 0, 'wu');
    setWire(2, 11, 0, 'y');
    setWire(2, 12, 0, 'ed');
    setBlock(3, 12, 0, REDSTONE_LAMP_OFF);
    // Non-connected side of wu(2,10,0) at +x (3,10,0) must NOT receive power
    setWire(3, 10, 0, 'x');

    sim.updateAt(adapter, 0, 10, 0);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 11, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 12, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 12, 0)).toBe(REDSTONE_LAMP_ON);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_WIRE);

    // 2-ring Cross xz at (10,10,10): powers X and Z, isolates +Y/-Y
    setBlock(9, 10, 10, LEVER_ON);
    setWire(10, 10, 10, 'xz');
    setWire(11, 10, 10, 'x');
    setWire(10, 10, 11, 'z');
    setWire(10, 10, 9, 'z');
    setWire(10, 11, 10, 'y');

    sim.updateAt(adapter, 9, 10, 10);
    expect(getBlock(11, 10, 10)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 10, 11)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 10, 9)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 11, 10)).toBe(REDSTONE_WIRE);

    // 3-ring Super Cross xyz at (30,10,30): powers all 6 directions!
    setBlock(29, 10, 30, LEVER_ON);
    setWire(30, 10, 30, 'xyz');
    setWire(31, 10, 30, 'x');
    setWire(30, 11, 30, 'y');
    setWire(30, 9, 30, 'y');
    setWire(30, 10, 31, 'z');
    setWire(30, 10, 29, 'z');

    sim.updateAt(adapter, 29, 10, 30);
    expect(getBlock(31, 10, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 11, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 9, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 10, 31)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 10, 29)).toBe(REDSTONE_WIRE_ON);
  });

  it('re-checks all neighbors when breaking a middle wire (no stale power)', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 10, 0, 'x');
    setWire(3, 10, 0, 'x');
    setBlock(4, 10, 0, REDSTONE_LAMP_OFF);

    sim.updateAt(adapter, 0, 10, 0);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(4, 10, 0)).toBe(REDSTONE_LAMP_ON);

    // Break middle wire at (2,10,0)
    setBlock(2, 10, 0, AIR);
    sim.updateAt(adapter, 2, 10, 0);

    // Left half stays ON, right half + lamp turn OFF
    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(4, 10, 0)).toBe(REDSTONE_LAMP_OFF);
  });

  it('evaluates directional NOT, AND, and Clock gates with 1-tick delay (no infinite loops)', () => {
    const { sim, adapter, programmableBlocks, getBlock, setBlock, setWire } = createTestHarness();

    // 1. NOT gate at (1,10,0) facing +x -> wire (2,10,0) -> Lamp (3,10,0)
    setBlock(0, 10, 0, LEVER_OFF);
    setBlock(1, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('1,10,0', {
      x: 1, y: 10, z: 0,
      mode: 'gate',
      intervalMs: 1000,
      gateType: 'NOT',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: false,
      outDir: '+x',
    });
    setWire(2, 10, 0, 'x');
    setBlock(3, 10, 0, REDSTONE_LAMP_OFF);

    sim.updateAt(adapter, 1, 10, 0);
    // Before tickGates, outputOn is still false
    expect(programmableBlocks.get('1,10,0')?.outputOn).toBe(false);

    sim.tickGates(adapter);
    expect(programmableBlocks.get('1,10,0')?.outputOn).toBe(true);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_LAMP_ON);

    // Turn lever ON -> next tickGates turns NOT output OFF
    setBlock(0, 10, 0, LEVER_ON);
    sim.updateAt(adapter, 0, 10, 0);
    sim.tickGates(adapter);
    expect(programmableBlocks.get('1,10,0')?.outputOn).toBe(false);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_LAMP_OFF);

    // 2. Self-feedback NOT gate oscillates cleanly one toggle per tickGates
    setBlock(10, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('10,10,0', {
      x: 10, y: 10, z: 0,
      mode: 'gate',
      intervalMs: 1000,
      gateType: 'NOT',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: false,
      outDir: '+x',
    });
    // Loop from +x (11,10,0) back around to +z (10,10,1)
    setWire(11, 10, 0, 'sw'); // -x, +z
    setWire(11, 10, 1, 'wn'); // -x, -z
    setWire(10, 10, 1, 'es'); // +x, +z -> actually we need -z to touch gate +z and +x to touch (11,10,1): ne (-z, +x)
    setWire(10, 10, 1, 'ne');

    sim.updateAt(adapter, 10, 10, 0);
    sim.tickGates(adapter);
    expect(programmableBlocks.get('10,10,0')?.outputOn).toBe(true);
    expect(getBlock(10, 10, 1)).toBe(REDSTONE_WIRE_ON);
    sim.tickGates(adapter);
    expect(programmableBlocks.get('10,10,0')?.outputOn).toBe(false);
    expect(getBlock(10, 10, 1)).toBe(REDSTONE_WIRE);

    // 3. AND gate at (20,10,0) facing +x with two inputs (-x and +z)
    setBlock(19, 10, 0, LEVER_ON);
    setBlock(20, 10, 1, LEVER_OFF);
    setBlock(20, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('20,10,0', {
      x: 20, y: 10, z: 0,
      mode: 'gate',
      intervalMs: 1000,
      gateType: 'AND',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: false,
      outDir: '+x',
    });
    setWire(21, 10, 0, 'x');

    sim.updateAt(adapter, 20, 10, 0);
    sim.tickGates(adapter);
    expect(programmableBlocks.get('20,10,0')?.outputOn).toBe(false);

    setBlock(20, 10, 1, LEVER_ON);
    sim.updateAt(adapter, 20, 10, 1);
    sim.tickGates(adapter);
    expect(programmableBlocks.get('20,10,0')?.outputOn).toBe(true);
    expect(getBlock(21, 10, 0)).toBe(REDSTONE_WIRE_ON);
  });
});
