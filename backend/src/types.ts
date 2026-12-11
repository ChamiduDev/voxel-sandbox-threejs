export interface CharacterConfig {
  skinColor: string;
  shirtColor: string;
  pantsColor: string;
  hairColor: string;
  bodyScale: number;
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

export interface MapJsonState {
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
  heldItem: number;
  godMode: boolean;
  seq: number;
  updatedAt: number;
}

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
}

export interface BlockChange {
  x: number;
  y: number;
  z: number;
  type: number;
  playerId: string;
  timestamp: number;
}
