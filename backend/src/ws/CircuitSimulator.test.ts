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
  MAX_WIRE_LENGTH,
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

describe('Shared CircuitSimulator', () => {
  it('powers matching 2-port straight/L-turn wires without shorting parallel or crossing lines', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    // Main X-axis line at z=0: Lever(0,10,0) -> wire x(1,10,0) -> L-turn sw(2,10,0) -> wire z(2,10,1) -> Lamp(2,10,2)
    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 10, 0, 'sw'); // connects -x and +z
    setWire(2, 10, 1, 'z');
    setBlock(2, 10, 2, REDSTONE_LAMP_OFF);

    // Parallel X-axis wire at z=1 (adjacent to (1,10,0) and (2,10,1)) must NOT short
    setWire(1, 10, 1, 'x');
    setWire(3, 10, 1, 'x');
    setBlock(4, 10, 1, REDSTONE_LAMP_OFF);

    sim.updateNetwork(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 1)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 10, 2)).toBe(REDSTONE_LAMP_ON);

    // Parallel line stays unpowered
    expect(getBlock(1, 10, 1)).toBe(REDSTONE_WIRE);
    expect(getBlock(4, 10, 1)).toBe(REDSTONE_LAMP_OFF);
  });

  it('supports diagonal step-up/down bridges to jump over perpendicular wires without shorting', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    // Crossing Z-axis wire at x=2, y=10, z=-1..1 (powered off)
    setWire(2, 10, -1, 'z');
    setWire(2, 10, 0, 'z');
    setWire(2, 10, 1, 'z');

    // X-axis wire jumping over (2,10,0) via diagonal step-up to (2,11,0) and step-down to (3,10,0)
    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(2, 11, 0, 'x');
    setWire(3, 10, 0, 'x');
    setBlock(4, 10, 0, REDSTONE_LAMP_OFF);

    sim.updateNetwork(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(2, 11, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(4, 10, 0)).toBe(REDSTONE_LAMP_ON);

    // Underneath crossing wire at (2,10,0) is NOT shorted!
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(2, 10, 1)).toBe(REDSTONE_WIRE);
  });

  it('supports same-orientation vertical steps without shorting perpendicular wires', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    setBlock(0, 10, 0, LEVER_ON);
    setWire(1, 10, 0, 'x');
    setWire(1, 11, 0, 'x'); // same orientation directly above
    setWire(2, 11, 0, 'x');
    setBlock(3, 11, 0, REDSTONE_LAMP_OFF);

    // Perpendicular wire at (1, 9, 0) must NOT connect
    setWire(1, 9, 0, 'z');

    sim.updateNetwork(adapter, 0, 10, 0);

    expect(getBlock(1, 11, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 11, 0)).toBe(REDSTONE_LAMP_ON);
    expect(getBlock(1, 9, 0)).toBe(REDSTONE_WIRE);
  });

  it('enforces 1000-block max wire length', () => {
    const { sim, adapter, getBlock, setBlock, setWire } = createTestHarness();

    setBlock(0, 10, 0, LEVER_ON);
    for (let x = 1; x <= MAX_WIRE_LENGTH + 2; x++) {
      setWire(x, 10, 0, 'x');
    }

    sim.updateNetwork(adapter, 0, 10, 0);

    expect(getBlock(1, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(MAX_WIRE_LENGTH, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(MAX_WIRE_LENGTH + 1, 10, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(MAX_WIRE_LENGTH + 2, 10, 0)).toBe(REDSTONE_WIRE);
  });

  it('supports Programmable Gate Clock, Repeater/OR, NOT, and Manual modes', () => {
    const { sim, adapter, programmableBlocks, getBlock, setBlock, setWire } = createTestHarness();

    // 1. Clock mode -> NOT gate at (1,10,0) -> wire (2,10,0) -> Lamp (3,10,0)
    setBlock(0, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('0,10,0', {
      x: 0,
      y: 10,
      z: 0,
      mode: 'clock',
      intervalMs: 500,
      gateType: 'OR',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: false,
    });

    // 2. NOT gate at (1,10,0) -> wire (2,10,0) -> Lamp (3,10,0)
    setBlock(1, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('1,10,0', {
      x: 1,
      y: 10,
      z: 0,
      mode: 'gate',
      intervalMs: 1000,
      gateType: 'NOT',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: true,
    });
    setWire(2, 10, 0, 'x');
    setBlock(3, 10, 0, REDSTONE_LAMP_OFF);

    // Tick clock 0.5s -> clock turns ON -> NOT gate turns OFF -> Lamp turns OFF
    sim.tickClocks(adapter, 0.5);
    expect(programmableBlocks.get('0,10,0')?.outputOn).toBe(true);
    expect(programmableBlocks.get('1,10,0')?.outputOn).toBe(false);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_LAMP_OFF);

    // Tick clock another 0.5s -> clock turns OFF -> NOT gate turns ON -> Lamp turns ON
    sim.tickClocks(adapter, 0.5);
    expect(programmableBlocks.get('0,10,0')?.outputOn).toBe(false);
    expect(programmableBlocks.get('1,10,0')?.outputOn).toBe(true);
    expect(getBlock(2, 10, 0)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(3, 10, 0)).toBe(REDSTONE_LAMP_ON);

    // 3. Repeater/OR mode
    setBlock(10, 10, 0, LEVER_OFF);
    setWire(11, 10, 0, 'x');
    setBlock(12, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('12,10,0', {
      x: 12,
      y: 10,
      z: 0,
      mode: 'gate',
      intervalMs: 1000,
      gateType: 'OR',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: false,
    });
    setWire(13, 10, 0, 'x');
    setBlock(10, 10, 0, LEVER_ON);
    sim.updateNetwork(adapter, 10, 10, 0);
    expect(programmableBlocks.get('12,10,0')?.outputOn).toBe(true);
    expect(getBlock(13, 10, 0)).toBe(REDSTONE_WIRE_ON);

    // 4. Manual mode stays as configured
    setBlock(20, 10, 0, PROGRAMMABLE_BLOCK);
    programmableBlocks.set('20,10,0', {
      x: 20,
      y: 10,
      z: 0,
      mode: 'manual',
      intervalMs: 1000,
      gateType: 'OR',
      actionType: 'redstone',
      timerAccum: 0,
      outputOn: true,
    });
    setWire(21, 10, 0, 'x');
    sim.updateNetwork(adapter, 20, 10, 0);
    expect(getBlock(21, 10, 0)).toBe(REDSTONE_WIRE_ON);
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

    sim.updateNetwork(adapter, 0, 10, 0);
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
    setWire(10, 11, 10, 'y'); // +Y isolated for xz!

    sim.updateNetwork(adapter, 9, 10, 10);
    expect(getBlock(11, 10, 10)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 10, 11)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 10, 9)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(10, 11, 10)).toBe(REDSTONE_WIRE);

    // 2-ring Cross xy at (20,10,20): powers X and Y, isolates Z
    setBlock(19, 10, 20, LEVER_ON);
    setWire(20, 10, 20, 'xy');
    setWire(21, 10, 20, 'x');
    setWire(20, 11, 20, 'y');
    setWire(20, 10, 21, 'z'); // +Z isolated for xy!

    sim.updateNetwork(adapter, 19, 10, 20);
    expect(getBlock(21, 10, 20)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(20, 11, 20)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(20, 10, 21)).toBe(REDSTONE_WIRE);

    // 3-ring Super Cross xyz at (30,10,30): powers all 6 directions!
    setBlock(29, 10, 30, LEVER_ON);
    setWire(30, 10, 30, 'xyz');
    setWire(31, 10, 30, 'x');
    setWire(30, 11, 30, 'y');
    setWire(30, 9, 30, 'y');
    setWire(30, 10, 31, 'z');
    setWire(30, 10, 29, 'z');

    sim.updateNetwork(adapter, 29, 10, 30);
    expect(getBlock(31, 10, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 11, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 9, 30)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 10, 31)).toBe(REDSTONE_WIRE_ON);
    expect(getBlock(30, 10, 29)).toBe(REDSTONE_WIRE_ON);
  });
});
