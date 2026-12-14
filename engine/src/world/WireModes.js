export const WIRE_MODES = [
  'x', 'z', 'y',
  'ne', 'es', 'sw', 'wn',
  'eu', 'wu', 'nu', 'su',
  'ed', 'wd', 'nd', 'sd',
  'xz', 'xy', 'zy',
  'xyz'
];

export const WIRE_MODE_LABELS = {
  x: 'East-West (X)',
  z: 'North-South (Z)',
  y: 'Vertical (Y)',
  ne: 'L-Turn North-East',
  es: 'L-Turn East-South',
  sw: 'L-Turn South-West',
  wn: 'L-Turn West-North',
  eu: 'L-Turn East-Up',
  wu: 'L-Turn West-Up',
  nu: 'L-Turn North-Up',
  su: 'L-Turn South-Up',
  ed: 'L-Turn East-Down',
  wd: 'L-Turn West-Down',
  nd: 'L-Turn North-Down',
  sd: 'L-Turn South-Down',
  xz: '2-Ring Cross (X + Z)',
  xy: '2-Ring Cross (X + Y)',
  zy: '2-Ring Cross (Z + Y)',
  xyz: '3-Ring Super Cross (X + Y + Z)'
};

export const WIRE_MODE_GROUPS = [
  {
    title: 'Straight (2-Port)',
    modes: ['x', 'z', 'y']
  },
  {
    title: 'Horizontal L-Turn (X-Z)',
    modes: ['ne', 'es', 'sw', 'wn']
  },
  {
    title: 'Vertical L-Turn (X-Y / Z-Y)',
    modes: ['eu', 'wu', 'nu', 'su', 'ed', 'wd', 'nd', 'sd']
  },
  {
    title: '2-Ring Cross (4-Port)',
    modes: ['xz', 'xy', 'zy']
  },
  {
    title: '3-Ring Super Cross (6-Port)',
    modes: ['xyz']
  }
];

export const WIRE_PORTS = {
  x: new Set(['-x', '+x']),
  z: new Set(['-z', '+z']),
  y: new Set(['-y', '+y']),
  ne: new Set(['-z', '+x']),
  es: new Set(['+x', '+z']),
  sw: new Set(['+z', '-x']),
  wn: new Set(['-x', '-z']),
  eu: new Set(['+x', '+y']),
  wu: new Set(['-x', '+y']),
  nu: new Set(['-z', '+y']),
  su: new Set(['+z', '+y']),
  ed: new Set(['+x', '-y']),
  wd: new Set(['-x', '-y']),
  nd: new Set(['-z', '-y']),
  sd: new Set(['+z', '-y']),
  xz: new Set(['-x', '+x', '-z', '+z']),
  xy: new Set(['-x', '+x', '-y', '+y']),
  zy: new Set(['-z', '+z', '-y', '+y']),
  xyz: new Set(['-x', '+x', '-y', '+y', '-z', '+z'])
};

export const CARDINAL_STEPS = [
  ['+x', 1, 0, 0, '-x'],
  ['-x', -1, 0, 0, '+x'],
  ['+y', 0, 1, 0, '-y'],
  ['-y', 0, -1, 0, '+y'],
  ['+z', 0, 0, 1, '-z'],
  ['-z', 0, 0, -1, '+z']
];

export function isValidWireMode(mode) {
  return typeof mode === 'string' && Object.prototype.hasOwnProperty.call(WIRE_PORTS, mode);
}

export function nextWireMode(current) {
  const idx = WIRE_MODES.indexOf(current);
  return WIRE_MODES[(idx + 1) % WIRE_MODES.length];
}

export function isTurnWireMode(mode) {
  return (
    mode === 'ne' || mode === 'es' || mode === 'sw' || mode === 'wn' ||
    mode === 'eu' || mode === 'wu' || mode === 'nu' || mode === 'su' ||
    mode === 'ed' || mode === 'wd' || mode === 'nd' || mode === 'sd'
  );
}

export function isCross2WireMode(mode) {
  return mode === 'xz' || mode === 'xy' || mode === 'zy';
}

export function isSuperCrossWireMode(mode) {
  return mode === 'xyz';
}
