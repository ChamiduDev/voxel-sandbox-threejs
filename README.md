# voxel-sandbox

A browser-based 3D Minecraft-style voxel survival sandbox built with **Three.js**, **Vite**, and **Node.js**, featuring procedural 16×16 pixel-art textures, `InstancedMesh` rendering, survival and crafting mechanics, dynamic day/night and weather systems, and browser persistence with zero external 3D model files.

## Key Features

- **Procedural Voxel World**
  - Multi-biome terrain with hills, water ponds/rivers, sand beaches, stone outcrops, ores, and cobblestone structures.
  - Multiple tree varieties with natural lighting underneath (tree leaves do not trigger underground cave darkness).
  - High-performance rendering using `THREE.InstancedMesh` grouped by block type and updated dynamically when blocks are mined, placed, or tilled.
  - Procedural 16×16 pixel-art textures generated via HTML5 `<canvas>` with `THREE.NearestFilter`.

- **Player Character, Tools, Mining & Building**
  - Articulated blocky player character with head, torso, and swinging limbs, supporting first-person and third-person views.
  - Progressive block mining with break feedback/particles and face-normal block placement.
  - Held tools in the character's hand, including ground tilling (`hoe` converting grass/dirt into `farmland`) and mining tools.

- **Survival, Foraging, Hunting & Crafting**
  - **Health System (No Passive Regen):** Health does not regenerate automatically over time.
  - **Foraging & Hunting:** Gather apples and berries from the surface, or hunt animals for raw meat and craft cooked meat for stronger healing.
  - **10-Slot Hotbar & Crafting Menu:** Use a 10-slot hotbar for quick selection, craft items, tools, and torches in the Crafting Menu, and manage extra/crafted items between the Crafting Menu and hotbar slots.

- **Torches, Underground Isolation, Day/Night & Weather**
  - Craftable and placeable torches backed by a pooled `THREE.PointLight` system for cave and night illumination.
  - Underground and sheltered checks that isolate indoor/underground areas from outdoor rain and weather lighting.
  - Continuous day-night cycle and dynamic weather states (such as clear, rain, and thunderstorm) with independent **Time Freeze** and **Weather Freeze** controls.
  - **Night-Only Hostile Monsters:** Hostile monsters spawn and stay active at night, while daytime remains monster-free alongside wandering sheep.

- **Save, Continue & New Game (`localStorage`)**
  - Saves world modifications, player state, inventory/crafting items, health, and time/weather state in `localStorage` to **Continue** where you left off.
  - **New Game** clears saved data and starts a fresh world cleanly.

## Tech Stack

- **Runtime & Bundler:** Node.js, Vite
- **3D Engine:** Three.js
- **Storage:** Browser `localStorage`

## Getting Started

### 1. Install Dependencies

```bash
npm install
