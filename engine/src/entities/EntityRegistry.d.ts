export interface EntityPhysicsSpec {
  width: number;
  height: number;
  maxHp: number;
  walkSpeed: number;
  runSpeed: number;
  locomotion: 'land' | 'fly' | 'swim';
  avoidWater?: boolean;
  hops?: boolean;
}

export interface EntityAISpec {
  behavior: 'graze_herd' | 'predator' | 'hostile' | 'skittish' | 'fly_perch' | 'swim_school' | 'friendly_npc';
  aggroRadius?: number;
  fleeRadius?: number;
  playerFleeRadius?: number;
  greetRadius?: number;
  attackDamage?: number;
  preyKinds?: string[];
  spawnCap?: number;
  dayOnly?: boolean;
  nightOnly?: boolean;
  requireGrass?: boolean;
  variants?: string[];
}

export interface EntityBlueprint {
  kind: string;
  physics: EntityPhysicsSpec;
  ai: EntityAISpec;
  replication: {
    modelKey: string;
    drops: Array<{ itemType: number; count: number }>;
  };
}

export function registerEntityType(blueprint: EntityBlueprint): EntityBlueprint;
export function getEntityBlueprint(kind: string): EntityBlueprint;
export function getAllEntityBlueprints(): EntityBlueprint[];
