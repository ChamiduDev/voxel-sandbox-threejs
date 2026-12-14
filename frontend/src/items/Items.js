import { WOOD, COAL_ORE, PLANKS, COBBLESTONE, WOOL } from '../world/World.js';

export const TOOL_PICKAXE = 'tool_pickaxe';
export const TOOL_HOE = 'tool_hoe';
export const TOOL_STONE_PICKAXE = 'stone_pickaxe';
export const TOOL_STONE_HOE = 'stone_hoe';

export const ITEM_STICK = 'stick';
export const ITEM_TORCH = 'torch';
export const ITEM_DOOR = 'door';
export const ITEM_CRAFTING_TABLE = 'crafting_table';
export const ITEM_BED = 'bed';

export const FOOD_APPLE = 'apple';
export const FOOD_BERRIES = 'berries';
export const FOOD_RAW_MEAT = 'raw_meat';
export const FOOD_COOKED_MEAT = 'cooked_meat';

export const TOOL_DEFS = {
  [TOOL_PICKAXE]:       { name: 'Wooden Pickaxe', tier: 'wood',  pickaxe: true,  hoe: false },
  [TOOL_STONE_PICKAXE]: { name: 'Stone Pickaxe',  tier: 'stone', pickaxe: true,  hoe: false },
  [TOOL_HOE]:           { name: 'Wooden Hoe',     tier: 'wood',  pickaxe: false, hoe: true  },
  [TOOL_STONE_HOE]:     { name: 'Stone Hoe',      tier: 'stone', pickaxe: false, hoe: true  }
};

export const MATERIAL_DEFS = {
  [ITEM_STICK]: { name: 'Stick' },
  [ITEM_TORCH]: { name: 'Torch' },
  [ITEM_DOOR]: { name: 'Wooden Door' },
  [ITEM_CRAFTING_TABLE]: { name: 'Crafting Table' },
  [ITEM_BED]: { name: 'Bed Telepad' }
};

export const FOOD_DEFS = {
  [FOOD_APPLE]:       { name: 'Apple',        heal: 3, crumbColor: 0xd93838 },
  [FOOD_BERRIES]:     { name: 'Wild Berries', heal: 2, crumbColor: 0xb81d4a },
  [FOOD_RAW_MEAT]:    { name: 'Raw Mutton',   heal: 3, crumbColor: 0xd96b6b },
  [FOOD_COOKED_MEAT]: { name: 'Cooked Meat',  heal: 7, crumbColor: 0x8f4e27 }
};

export const CRAFTING_RECIPES = [
  {
    id: 'craft_planks',
    title: 'Oak Planks',
    category: 'building',
    ingredients: [
      { item: WOOD, count: 1 }
    ],
    output: { item: PLANKS, count: 4 },
    note: 'Building & crafting material'
  },
  {
    id: 'craft_sticks',
    title: 'Sticks',
    category: 'building',
    ingredients: [
      { item: PLANKS, count: 2 }
    ],
    output: { item: ITEM_STICK, count: 4 },
    note: 'Used for torches and stone tools'
  },
  {
    id: 'craft_crafting_table',
    title: 'Crafting Table (2×1×1)',
    category: 'building',
    ingredients: [
      { item: PLANKS, count: 4 }
    ],
    output: { item: ITEM_CRAFTING_TABLE, count: 1 },
    note: 'Place & press [E] to unlock advanced recipes'
  },
  {
    id: 'craft_torches_wood',
    title: 'Torches (Wood)',
    category: 'lighting',
    ingredients: [
      { item: ITEM_STICK, count: 1 },
      { item: WOOD, count: 1 }
    ],
    output: { item: ITEM_TORCH, count: 2 },
    note: 'Easy survival torch — no coal needed'
  },
  {
    id: 'craft_torches',
    title: 'Torches (Coal)',
    category: 'lighting',
    ingredients: [
      { item: ITEM_STICK, count: 1 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: ITEM_TORCH, count: 4 },
    note: 'High-yield cave & shelter torches'
  },
  {
    id: 'craft_door',
    title: 'Wooden Door',
    category: 'lighting',
    requiresTable: true,
    ingredients: [
      { item: PLANKS, count: 6 }
    ],
    output: { item: ITEM_DOOR, count: 1 },
    note: '2-block door — toggle Locked / Open [R] (Crafting Table)'
  },
  {
    id: 'craft_bed',
    title: 'Bed Telepad (4×3×1)',
    category: 'lighting',
    requiresTable: true,
    ingredients: [
      { item: WOOL, count: 3 },
      { item: PLANKS, count: 3 }
    ],
    output: { item: ITEM_BED, count: 1 },
    note: '4×3×1 Telepad — press [E] over bed to teleport or manage owners'
  },
  {
    id: 'craft_stone_pickaxe',
    title: 'Stone Pickaxe',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { item: COBBLESTONE, count: 3 },
      { item: ITEM_STICK, count: 2 }
    ],
    output: { item: TOOL_STONE_PICKAXE, count: 1 },
    note: 'Upgrades Pickaxe — mines stone & ores much faster (Crafting Table)'
  },
  {
    id: 'craft_stone_hoe',
    title: 'Stone Hoe',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { item: COBBLESTONE, count: 2 },
      { item: ITEM_STICK, count: 2 }
    ],
    output: { item: TOOL_STONE_HOE, count: 1 },
    note: 'Upgrades Hoe — faster soil digging & tilling (Crafting Table)'
  },
  {
    id: 'cook_meat_wood',
    title: 'Cook Meat (Wood Fire)',
    category: 'food',
    ingredients: [
      { item: FOOD_RAW_MEAT, count: 1 },
      { item: WOOD, count: 1 }
    ],
    output: { item: FOOD_COOKED_MEAT, count: 1 },
    note: '+7 HP when eaten'
  },
  {
    id: 'cook_meat_coal',
    title: 'Cook Meat (Coal Fire)',
    category: 'food',
    ingredients: [
      { item: FOOD_RAW_MEAT, count: 1 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: FOOD_COOKED_MEAT, count: 1 },
    note: '+7 HP when eaten'
  }
];

export function isTool(item) {
  return typeof item === 'string' && Object.prototype.hasOwnProperty.call(TOOL_DEFS, item);
}

export function isPickaxe(item) {
  return item === TOOL_PICKAXE || item === TOOL_STONE_PICKAXE;
}

export function isHoe(item) {
  return item === TOOL_HOE || item === TOOL_STONE_HOE;
}

export function isFood(item) {
  return typeof item === 'string' && Object.prototype.hasOwnProperty.call(FOOD_DEFS, item);
}

export function isMaterialItem(item) {
  return typeof item === 'string' && Object.prototype.hasOwnProperty.call(MATERIAL_DEFS, item);
}

export function getItemCategory(item) {
  if (isTool(item)) return 'tools';
  if (isFood(item)) return 'food';
  if (item === ITEM_TORCH || item === ITEM_DOOR || item === ITEM_BED) return 'lighting';
  if (item === ITEM_CRAFTING_TABLE) return 'building';
  if (isMaterialItem(item)) return 'materials';
  if (typeof item === 'number') return 'blocks';
  return 'materials';
}

export function getItemName(item, blockDefs) {
  if (isTool(item)) return TOOL_DEFS[item].name;
  if (isFood(item)) return FOOD_DEFS[item].name;
  if (isMaterialItem(item)) return MATERIAL_DEFS[item].name;
  if (typeof item === 'number' && blockDefs && blockDefs[item]) {
    return blockDefs[item].name;
  }
  return String(item || '');
}

export function getItemLabel(item, blockDefs) {
  if (isTool(item)) return TOOL_DEFS[item].name;
  if (isFood(item)) {
    const def = FOOD_DEFS[item];
    return `${def.name} (+${def.heal} HP)`;
  }
  if (isMaterialItem(item)) return MATERIAL_DEFS[item].name;
  if (typeof item === 'number' && blockDefs && blockDefs[item]) {
    return blockDefs[item].name;
  }
  return '';
}
