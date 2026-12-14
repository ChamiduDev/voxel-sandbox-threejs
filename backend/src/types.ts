export interface CharacterConfig {
  skinColor: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  bodyScale: number;
}

export interface PlayerSettings {
  masterVolume: number;
  sfxVolume: number;
  musicVolume: number;
}

export interface PlayerRecord {
  id: string;
  google_sub: string | null;
  email: string;
  display_name: string | null;
  character_config: CharacterConfig | null;
  profile_completed: boolean;
}

export interface MapRecord {
  id: string;
  name: string;
  passcode: string;
  owner_id: string;
  file_path: string;
  created_at: string;
  updated_at: string;
}

export interface BedTelepadRecord {
  id: string;
  x: number;
  y: number;
  z: number;
  spawnX: number;
  spawnY: number;
  spawnZ: number;
  name: string;
  originalOwnerId: string;
  originalOwnerName: string;
  owners: string[];
  cells: Array<[number, number, number]>;
}

export interface MapJsonState {
  version: number;
  savedAt: number;
  paused?: boolean;
  world: {
    seed: number;
    blocks: Array<[number, number, number, number]>;
    berryTimers: Array<[string, number]>;
    bounds?: { minCx: number; maxCx: number; minCz: number; maxCz: number };
    expandedChunks?: number;
  };
  torches: Array<{ x: number; y: number; z: number; nx?: number; ny?: number; nz?: number }>;
  doorOwners?: Array<[string, string]>;
  doorLocks?: Array<[string, boolean]>;
  beds?: BedTelepadRecord[];
  entities?: LiveEntityState[];
  environment: {
    time: number;
    weather: string;
    timeFrozen: boolean;
    weatherFrozen: boolean;
  };
}

export interface Vec3State {
  x: number;
  y: number;
  z: number;
}

export interface LivePlayerState {
  id: string;
  displayName: string;
  characterConfig: CharacterConfig | null;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  heldItem: number | string | null;
  leftHandTorch?: boolean;
  swinging: boolean;
  eating: boolean;
  godMode: boolean;
  dead?: boolean;
  seq: number;
  updatedAt: number;
}

export interface DeadPlayerCorpse {
  id: string;
  playerId: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  characterConfig: CharacterConfig | null;
  createdAt: number;
  expiresAt: number;
}

export type EntityAnimState =
  | 'idle'
  | 'walk'
  | 'run'
  | 'graze'
  | 'flee'
  | 'attack'
  | 'swim'
  | 'fly'
  | 'perch'
  | 'sleep';

export interface LiveEntityState {
  id: string;
  kind: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vy: number;
  vz: number;
  hp: number;
  maxHp: number;
  state?: EntityAnimState;
  variant?: string;
  targetId?: string | null;
}

export interface BlockChange {
  x: number;
  y: number;
  z: number;
  type: number;
  playerId: string;
  timestamp: number;
}

export interface LiveDropState {
  id: string;
  type: number | string;
  count: number;
  x: number;
  y: number;
  z: number;
  playerId: string;
  updatedAt: number;
}

export interface TorchChange {
  x: number;
  y: number;
  z: number;
  nx?: number;
  ny?: number;
  nz?: number;
  action: 'add' | 'remove';
  playerId: string;
}

export interface EnvironmentState {
  time: number;
  weather: string;
  timeFrozen: boolean;
  weatherFrozen: boolean;
}
