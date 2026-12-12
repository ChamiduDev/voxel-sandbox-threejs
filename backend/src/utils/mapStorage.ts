import fs from 'fs/promises';
import path from 'path';
import { config } from '../config.js';
import { MapJsonState } from '../types.js';

export function getMapsDir(): string {
  return path.join(config.dataDir, 'maps');
}

export function getMapFilePath(mapId: string): string {
  const safeId = mapId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(getMapsDir(), `${safeId}.json`);
}

export function createDefaultMapState(seed = Math.floor(Math.random() * 2147483647)): MapJsonState {
  return {
    version: 1,
    savedAt: Date.now(),
    world: {
      seed,
      blocks: [],
      berryTimers: [],
    },
    torches: [],
    environment: {
      time: 0.25,
      weather: 'clear',
      timeFrozen: false,
      weatherFrozen: false,
    },
  };
}

export async function ensureMapsDir(): Promise<void> {
  await fs.mkdir(getMapsDir(), { recursive: true });
}

export async function writeMapFile(mapId: string, state: MapJsonState): Promise<void> {
  await ensureMapsDir();
  const filePath = getMapFilePath(mapId);
  const tmpPath = `${filePath}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, JSON.stringify(state), 'utf-8');
  await fs.rename(tmpPath, filePath);
}

export async function readMapFile(mapId: string): Promise<MapJsonState> {
  const filePath = getMapFilePath(mapId);
  const raw = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(raw) as MapJsonState;
}
