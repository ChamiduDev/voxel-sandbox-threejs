import {
  WOOD,
  COAL_ORE,
  IRON_ORE,
  GOLD_ORE,
  PLANKS,
  COBBLESTONE,
  STONE,
  SAND,
  CLAY,
  WOOL,
  SNOW,
  BRICKS,
  STONE_BRICKS,
  SANDSTONE,
  GLASS,
  GLOWSTONE,
  BOOKSHELF,
  FURNACE,
  CHEST,
  TNT,
  REDSTONE_WIRE,
  LEVER_OFF,
  REDSTONE_LAMP_OFF,
  PROGRAMMABLE_BLOCK,
  GLOWING_LAMP,
  WATER_SOURCE
} from '../world/World.js';

export const TOOL_PICKAXE = 'tool_pickaxe';
export const TOOL_HOE = 'tool_hoe';
export const TOOL_STONE_PICKAXE = 'stone_pickaxe';
export const TOOL_STONE_HOE = 'stone_hoe';

export const ITEM_STICK = 'stick';
export const ITEM_TORCH = 'torch';
export const ITEM_DOOR = 'door';
export const ITEM_CRAFTING_TABLE = 'crafting_table';
export const ITEM_BED = 'bed';
export const ITEM_BUCKET_EMPTY = 'bucket_empty';
export const ITEM_BUCKET_WATER = 'bucket_water';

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
  [ITEM_BED]: { name: 'Bed Telepad' },
  [ITEM_BUCKET_EMPTY]: { name: 'Empty Bucket' },
  [ITEM_BUCKET_WATER]: { name: 'Water Bucket' }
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
    id: 'craft_bucket_empty',
    title: 'Empty Bucket',
    category: 'tools',
    ingredients: [
      { item: IRON_ORE, count: 3 }
    ],
    output: { item: ITEM_BUCKET_EMPTY, count: 1 },
    note: 'Right-click water to fill, or craft with Snow'
  },
  {
    id: 'craft_bucket_water_snow',
    title: 'Water Bucket (Snow)',
    category: 'tools',
    ingredients: [
      { item: ITEM_BUCKET_EMPTY, count: 1 },
      { item: SNOW, count: 1 }
    ],
    output: { item: ITEM_BUCKET_WATER, count: 1 },
    note: 'Right-click anywhere to place a Water Source block'
  },
  {
    id: 'craft_bricks',
    title: 'Bricks',
    category: 'building',
    ingredients: [
      { item: CLAY, count: 2 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: BRICKS, count: 4 },
    note: 'Classic fired clay bricks'
  },
  {
    id: 'craft_stone_bricks',
    title: 'Stone Bricks',
    category: 'building',
    requiresTable: true,
    ingredients: [
      { item: STONE, count: 4 }
    ],
    output: { item: STONE_BRICKS, count: 4 },
    note: 'Carved decorative stone blocks'
  },
  {
    id: 'craft_sandstone',
    title: 'Sandstone',
    category: 'building',
    ingredients: [
      { item: SAND, count: 4 }
    ],
    output: { item: SANDSTONE, count: 2 },
    note: 'Compacted desert sandstone'
  },
  {
    id: 'craft_glass',
    title: 'Glass',
    category: 'building',
    ingredients: [
      { item: SAND, count: 2 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: GLASS, count: 4 },
    note: 'Clear architectural glass'
  },
  {
    id: 'craft_bookshelf',
    title: 'Bookshelf',
    category: 'building',
    requiresTable: true,
    ingredients: [
      { item: PLANKS, count: 6 }
    ],
    output: { item: BOOKSHELF, count: 1 },
    note: 'Decorative library shelf'
  },
  {
    id: 'craft_furnace',
    title: 'Furnace',
    category: 'building',
    ingredients: [
      { item: COBBLESTONE, count: 8 }
    ],
    output: { item: FURNACE, count: 1 },
    note: 'Classic stone furnace block'
  },
  {
    id: 'craft_chest',
    title: 'Chest',
    category: 'building',
    ingredients: [
      { item: PLANKS, count: 8 }
    ],
    output: { item: CHEST, count: 1 },
    note: 'Classic wooden storage chest'
  },
  {
    id: 'craft_glowstone',
    title: 'Glowstone',
    category: 'lighting',
    requiresTable: true,
    ingredients: [
      { item: GOLD_ORE, count: 1 },
      { item: GLASS, count: 1 }
    ],
    output: { item: GLOWSTONE, count: 2 },
    note: 'Bright luminous block'
  },
  {
    id: 'craft_tnt',
    title: 'TNT',
    category: 'logic',
    requiresTable: true,
    ingredients: [
      { item: SAND, count: 4 },
      { item: COAL_ORE, count: 2 }
    ],
    output: { item: TNT, count: 1 },
    note: 'Explodes after 2.5s when triggered or powered'
  },
  {
    id: 'craft_redstone_wire',
    title: 'Redstone Wire',
    category: 'logic',
    ingredients: [
      { item: IRON_ORE, count: 1 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: REDSTONE_WIRE, count: 6 },
    note: 'Conducts redstone power up to 15 blocks'
  },
  {
    id: 'craft_lever',
    title: 'Lever Switch',
    category: 'logic',
    ingredients: [
      { item: COBBLESTONE, count: 1 },
      { item: ITEM_STICK, count: 1 }
    ],
    output: { item: LEVER_OFF, count: 2 },
    note: 'Toggle ON/OFF to power redstone circuits'
  },
  {
    id: 'craft_redstone_lamp',
    title: 'Redstone Lamp',
    category: 'logic',
    requiresTable: true,
    ingredients: [
      { item: GLASS, count: 1 },
      { item: REDSTONE_WIRE, count: 2 }
    ],
    output: { item: REDSTONE_LAMP_OFF, count: 1 },
    note: 'Lights up when receiving redstone power'
  },
  {
    id: 'craft_programmable_block',
    title: 'Programmable Gate',
    category: 'logic',
    requiresTable: true,
    ingredients: [
      { item: IRON_ORE, count: 2 },
      { item: REDSTONE_WIRE, count: 4 }
    ],
    output: { item: PROGRAMMABLE_BLOCK, count: 1 },
    note: 'Press [E] to program Clock, Logic Gate, Delay, or Trigger'
  },
  {
    id: 'craft_glowing_lamp',
    title: 'Glowing Lamp',
    category: 'logic',
    ingredients: [
      { item: GLASS, count: 1 },
      { item: GOLD_ORE, count: 1 },
      { item: COAL_ORE, count: 1 }
    ],
    output: { item: GLOWING_LAMP, count: 2 },
    note: 'Always-lit area lamp — press [E] to cycle color'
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
  if (item === ITEM_TORCH || item === ITEM_DOOR || item === ITEM_BED || item === GLOWSTONE) return 'lighting';
  if (
    item === TNT ||
    item === REDSTONE_WIRE ||
    item === LEVER_OFF ||
    item === REDSTONE_LAMP_OFF ||
    item === PROGRAMMABLE_BLOCK ||
    item === GLOWING_LAMP
  ) {
    return 'logic';
  }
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
