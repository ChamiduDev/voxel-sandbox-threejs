export const WIRE_MODES: string[];
export const WIRE_MODE_LABELS: Record<string, string>;
export const WIRE_PORTS: Record<string, Set<string>>;
export const CARDINAL_STEPS: Array<[string, number, number, number, string]>;
export function isValidWireMode(mode: unknown): mode is string;
export function nextWireMode(current: string): string;
export function isTurnWireMode(mode: string): boolean;
