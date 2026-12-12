export interface ValidatedMapState {
  version: number;
  savedAt: number;
  world: {
    seed: number;
    blocks: Array<[number, number, number, number]>;
    berryTimers: Array<[string, number]>;
  };
  torches: Array<{ x: number; y: number; z: number }>;
  environment: {
    time: number;
    weather: string;
    timeFrozen: boolean;
    weatherFrozen: boolean;
  };
}

export function validateMapJson(input: unknown): { valid: true; data: ValidatedMapState } | { valid: false; error: string } {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Map payload must be a JSON object' };
  }

  const raw = input as Record<string, unknown>;
  const world = raw.world as Record<string, unknown> | undefined;
  if (!world || typeof world !== 'object') {
    return { valid: false, error: 'Missing world object in map JSON' };
  }

  if (typeof world.seed !== 'number' || !Number.isFinite(world.seed)) {
    return { valid: false, error: 'world.seed must be a finite number' };
  }

  if (!Array.isArray(world.blocks)) {
    return { valid: false, error: 'world.blocks must be an array' };
  }

  for (let i = 0; i < world.blocks.length; i++) {
    const entry = world.blocks[i];
    if (
      !Array.isArray(entry) ||
      entry.length < 4 ||
      !Number.isInteger(entry[0]) ||
      !Number.isInteger(entry[1]) ||
      !Number.isInteger(entry[2]) ||
      !Number.isInteger(entry[3])
    ) {
      return { valid: false, error: `Invalid block entry at index ${i}` };
    }
  }

  const env = (raw.environment && typeof raw.environment === 'object' ? raw.environment : {}) as Record<string, unknown>;

  return {
    valid: true,
    data: {
      version: typeof raw.version === 'number' ? raw.version : 1,
      savedAt: Date.now(),
      world: {
        seed: world.seed | 0,
        blocks: world.blocks as Array<[number, number, number, number]>,
        berryTimers: Array.isArray(world.berryTimers) ? (world.berryTimers as Array<[string, number]>) : [],
      },
      torches: Array.isArray(raw.torches) ? (raw.torches as Array<{ x: number; y: number; z: number }>) : [],
      environment: {
        time: typeof env.time === 'number' ? env.time : 0.25,
        weather: typeof env.weather === 'string' ? env.weather : 'clear',
        timeFrozen: Boolean(env.timeFrozen),
        weatherFrozen: Boolean(env.weatherFrozen),
      },
    },
  };
}
