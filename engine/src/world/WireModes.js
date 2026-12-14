export const WIRE_MODES = ['x', 'z', 'y', 'ne', 'es', 'sw', 'wn'];

export const WIRE_MODE_LABELS = {
  x: 'East-West (—)',
  z: 'North-South (|)',
  y: 'Vertical (↕)',
  ne: 'L-Turn North-East',
  es: 'L-Turn East-South',
  sw: 'L-Turn South-West',
  wn: 'L-Turn West-North'
};

export const WIRE_PORTS = {
  x: new Set(['-x', '+x']),
  z: new Set(['-z', '+z']),
  y: new Set(['-y', '+y']),
  ne: new Set(['-z', '+x']),
  es: new Set(['+x', '+z']),
  sw: new Set(['+z', '-x']),
  wn: new Set(['-x', '-z'])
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
  return mode === 'ne' || mode === 'es' || mode === 'sw' || mode === 'wn';
}
