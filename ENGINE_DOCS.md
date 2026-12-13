# Voxel Sandbox Engine Guide (`engine/`)

This guide explains how the shared UE5-style game engine works and how to add **new Creatures / NPCs**, **new Blocks**, and **new Craftable Items** so they automatically sync between the **backend** and **Three.js frontend**.

---

## 1. Architecture Overview

| Folder | Role |
| :--- | :--- |
| `engine/` | Shared ES-module game engine imported by **both** `backend` and `frontend` (`EntityRegistry`, `TerrainGenerator`, `Quadtree`, `Pathfinder`). |
| `backend/` | Authoritative simulation, MongoDB-only world/player persistence, Quadtree interest filtering, and delta-only WebSocket sync. |
| `frontend/` | Three.js renderer, client-side cubic chunk generation from `seed`, `ModelRegistry`, audio (`ResourceManager`), and UI. |
| `map-server/` | Lightweight static sound asset server (`/resources/*`). |

> **Zero disk map files:** Terrain is generated deterministically on the client from `seed`. Only player-modified voxels, torches, door owners, and player data are stored in MongoDB.

---

## 2. How to Add a New Creature or NPC (UE5-Style Shared Blueprint)

Adding a new entity takes **2 steps**: define its shared Blueprint once, then register its Three.js model on the frontend. Backend spawning, 3D physics, fog-hidden spawning (`75–105` blocks), Quadtree interest filtering, and delta replication happen automatically.

### Step 1: Register the Shared Blueprint in `engine/src/entities/EntityRegistry.js`

```js
registerEntityType({
  kind: 'fox',
  physics: {
    width: 0.65,
    height: 0.75,
    maxHp: 10,
    walkSpeed: 1.8,
    runSpeed: 3.9,
    locomotion: 'land', // 'land' | 'fly' | 'swim'
    avoidWater: true,
    hops: false,
  },
  ai: {
    behavior: 'skittish', // 'graze_herd' | 'predator' | 'hostile' | 'skittish' | 'fly_perch' | 'swim_school' | 'friendly_npc'
    fleeRadius: 11,
    playerFleeRadius: 7,
    spawnCap: 2,          // Max per local player area
    dayOnly: false,
    nightOnly: false,
    requireGrass: true,
    // Optional for predators/hostiles:
    // aggroRadius: 16,
    // attackDamage: 2,
    // preyKinds: ['rabbit'],
    // Optional variants: ['red', 'arctic'],
  },
  replication: {
    modelKey: 'fox',
    drops: [{ itemType: 103, count: 1 }],
  },
});
```

### Step 2: Register the Three.js Model in `frontend/src/entities/ModelRegistry.js`

Create your Three.js mesh builder (for example in `frontend/src/entities/NpcModels.js`) and register it in `ModelRegistry.js`:

```js
import * as THREE from 'three';
import { registerEntityModel } from './ModelRegistry.js';
import { animateMobVisuals } from './NpcModels.js';

function buildFoxModel(mob, variant) {
  const fur = new THREE.MeshLambertMaterial({ color: variant === 'arctic' ? 0xf1f5f9 : 0xd97706 });
  mob.flashMaterials.push(fur); // Enables red hit-flash automatically

  const body = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.38, 0.75), fur);
  body.position.set(0, 0.42, 0);
  mob.root.add(body);

  // Optional: populate mob.legs = [...], mob.headPivot, mob.wings, or mob.tailPivot
  // so animateMobVisuals() animates them automatically.
}

registerEntityModel('fox', buildFoxModel, animateMobVisuals);
```

That's it! Rebuild (`npm run build`) and both backend and frontend will spawn, simulate, and render `'fox'`.

---

## 3. How to Add a New Block

1. **Add the Block ID** in **both** `engine/src/world/TerrainGenerator.js` (and `TerrainGenerator.d.ts`) and `frontend/src/world/World.js`:
   ```js
   export const MY_BLOCK = 29;
   ```
2. **Add the 16×16 Texture Tile** in `frontend/src/world/Textures.js`:
   - Add an entry to `TILES` (within the `6×6` atlas grid, e.g. `[3, 5]`).
   - Add a `case 'my_block':` inside `paintTile(...)`.
3. **Register Block Properties** in `BLOCK_DEFS` in `frontend/src/world/World.js`:
   ```js
   [MY_BLOCK]: {
     name: 'My Block',
     top: 'my_block',
     side: 'my_block',
     bottom: 'my_block',
     hardness: 1.0,
     solid: true,
     opaque: true,
     color: 0x8899aa,
   }
   ```
4. *(Optional)* If it should generate naturally in terrain, place it inside `generateCubicChunk()` in `engine/src/world/TerrainGenerator.js`.

---

## 4. How to Add a New Craftable Item or Tool

1. **Define the Item ID & Metadata** in `frontend/src/items/Items.js`:
   ```js
   export const ITEM_LANTERN = 'lantern';
   // Add to MATERIAL_DEFS:
   [ITEM_LANTERN]: { name: 'Lantern' }
   ```
2. **Add an Icon** in `drawToolIcon()` in `frontend/src/world/Textures.js` (for `16×16` pixel art icon rendering in Hotbar & Crafting UI).
3. **Add a Crafting Recipe** to `CRAFTING_RECIPES` in `frontend/src/items/Items.js`:
   ```js
   {
     id: 'craft_lantern',
     title: 'Lantern',
     ingredients: [
       { item: ITEM_TORCH, count: 1 },
       { item: IRON_ORE, count: 1 },
     ],
     output: { item: ITEM_LANTERN, count: 1 },
     note: 'Bright portable light',
   }
   ```

---

## 5. Useful Commands (Root Directory)

- `npm run build` — Builds `backend`, `map-server`, and `frontend`.
- `npm start` — Builds all three and starts them together (`12045`, `12046`, `12047`).
- `npm test` — Runs `backend` and `map-server` Vitest test suites.
