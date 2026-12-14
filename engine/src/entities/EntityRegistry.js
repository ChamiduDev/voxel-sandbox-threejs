const registry = new Map();

/**
 * Registers or overrides an UE5-style Entity Blueprint shared by backend simulation and frontend rendering.
 * @param {object} blueprint
 */
export function registerEntityType(blueprint) {
  if (!blueprint || !blueprint.kind) {
    throw new Error('Entity blueprint must specify a kind');
  }
  registry.set(blueprint.kind, blueprint);
  return blueprint;
}

export function getEntityBlueprint(kind) {
  return registry.get(kind) || registry.get('sheep');
}

export function getAllEntityBlueprints() {
  return Array.from(registry.values());
}

// Built-in ecosystem & NPC blueprints (extendable from either backend or frontend)
registerEntityType({
  kind: 'sheep',
  physics: { width: 0.8, height: 1.1, maxHp: 10, walkSpeed: 1.15, runSpeed: 2.8, locomotion: 'land', avoidWater: true },
  ai: { behavior: 'graze_herd', fleeRadius: 10, spawnCap: 4, dayOnly: false, nightOnly: false, requireGrass: true },
  replication: { modelKey: 'sheep', drops: [{ itemType: 103, count: 1 }] },
});

registerEntityType({
  kind: 'wolf',
  physics: { width: 0.75, height: 0.95, maxHp: 14, walkSpeed: 1.45, runSpeed: 3.35, locomotion: 'land', avoidWater: true },
  ai: { behavior: 'predator', aggroRadius: 16, attackDamage: 2, preyKinds: ['sheep', 'rabbit'], spawnCap: 1, dayOnly: true, nightOnly: false },
  replication: { modelKey: 'wolf', drops: [{ itemType: 103, count: 1 }] },
});

registerEntityType({
  kind: 'monster',
  physics: { width: 0.75, height: 1.85, maxHp: 20, walkSpeed: 1.3, runSpeed: 2.85, locomotion: 'land', avoidWater: true },
  ai: { behavior: 'hostile', aggroRadius: 18, attackDamage: 3, spawnCap: 4, dayOnly: false, nightOnly: true },
  replication: { modelKey: 'monster', drops: [{ itemType: 103, count: 1 }] },
});

registerEntityType({
  kind: 'rabbit',
  physics: { width: 0.45, height: 0.55, maxHp: 6, walkSpeed: 1.6, runSpeed: 3.6, locomotion: 'land', avoidWater: true, hops: true },
  ai: { behavior: 'skittish', fleeRadius: 12, playerFleeRadius: 7, spawnCap: 3, dayOnly: false, nightOnly: false },
  replication: { modelKey: 'rabbit', drops: [{ itemType: 103, count: 1 }] },
});

registerEntityType({
  kind: 'deer',
  physics: { width: 0.85, height: 1.55, maxHp: 14, walkSpeed: 1.35, runSpeed: 3.7, locomotion: 'land', avoidWater: true },
  ai: { behavior: 'graze_herd', fleeRadius: 12, playerFleeRadius: 7, spawnCap: 2, dayOnly: false, nightOnly: false, requireGrass: true },
  replication: { modelKey: 'deer', drops: [{ itemType: 103, count: 2 }] },
});

registerEntityType({
  kind: 'bird',
  physics: { width: 0.4, height: 0.4, maxHp: 5, walkSpeed: 3.6, runSpeed: 4.8, locomotion: 'fly', avoidWater: false },
  ai: { behavior: 'fly_perch', spawnCap: 4, variants: ['songbird', 'jay'], dayOnly: false, nightOnly: false },
  replication: { modelKey: 'bird', drops: [] },
});

registerEntityType({
  kind: 'fish',
  physics: { width: 0.45, height: 0.35, maxHp: 4, walkSpeed: 1.7, runSpeed: 2.5, locomotion: 'swim', avoidWater: false },
  ai: {
    behavior: 'swim_school',
    spawnCap: 48,
    variants: ['clownfish', 'tang', 'koi', 'angelfish', 'neon', 'coral'],
    dayOnly: false,
    nightOnly: false,
  },
  replication: { modelKey: 'fish', drops: [{ itemType: 103, count: 1 }] },
});

registerEntityType({
  kind: 'npc',
  physics: { width: 0.65, height: 1.8, maxHp: 20, walkSpeed: 1.45, runSpeed: 2.5, locomotion: 'land', avoidWater: true },
  ai: { behavior: 'friendly_npc', fleeRadius: 11, greetRadius: 4.5, spawnCap: 1, variants: ['trader', 'scout'], dayOnly: false, nightOnly: false },
  replication: { modelKey: 'npc', drops: [] },
});
