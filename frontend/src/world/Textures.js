import * as THREE from 'three';

export const TILE_SIZE = 16;
export const ATLAS_GRID = 10;
export const ATLAS_SIZE = TILE_SIZE * ATLAS_GRID;

/** [gridX, gridY] inside the 6x6 atlas */
export const TILES = {
  grass_top:        [0, 0],
  grass_side:       [1, 0],
  dirt:             [2, 0],
  stone:            [3, 0],
  cobblestone:      [4, 0],
  sand:             [5, 0],
  log_side:         [0, 1],
  log_top:          [1, 1],
  leaves:           [2, 1],
  planks:           [3, 1],
  coal_ore:         [4, 1],
  iron_ore:         [5, 1],
  gold_ore:         [0, 2],
  glass:            [1, 2],
  water:            [2, 2],
  bedrock:          [3, 2],
  farmland_top:     [4, 2],
  farmland_side:    [5, 2],
  wool:             [0, 3],
  berry_bush_ripe:  [1, 3],
  berry_bush_empty: [2, 3],
  log_pine_side:    [3, 3],
  log_pine_top:     [4, 3],
  leaves_pine:      [5, 3],
  log_birch_side:   [0, 4],
  log_birch_top:    [1, 4],
  leaves_birch:     [2, 4],
  leaves_autumn:    [3, 4],
  door_bottom:      [4, 4],
  door_top:         [5, 4],
  door_open:        [0, 5],
  snow:             [1, 5],
  terracotta:       [2, 5],
  crafting_table_top:  [3, 5],
  crafting_table_side: [4, 5],
  bed_top_pillow:      [5, 5],
  bed_top_blanket:     [0, 6],
  bed_side:            [1, 6],
  bricks:              [2, 6],
  stone_bricks:        [3, 6],
  mossy_cobble:        [4, 6],
  gravel:              [5, 6],
  clay:                [6, 6],
  sandstone:           [7, 6],
  obsidian:            [0, 7],
  glowstone:           [1, 7],
  bookshelf:           [2, 7],
  furnace_front:       [3, 7],
  furnace_side:        [4, 7],
  chest_front:         [5, 7],
  chest_side:          [6, 7],
  tnt_side:            [7, 7],
  tnt_top:             [6, 0],
  redstone_wire_off:   [6, 1],
  redstone_wire_on:    [6, 2],
  lever_off:           [6, 3],
  lever_on:            [6, 4],
  redstone_lamp_off:   [6, 5],
  redstone_lamp_on:    [7, 0],
  programmable_block:  [7, 1],
  glowing_lamp:        [7, 2],
  wire_stone_empty:    [7, 3],
  redstone_wire_off_v: [7, 4],
  redstone_wire_on_v:  [7, 5],
  redstone_wire_turn:  [8, 0],
  redstone_wire_cross: [8, 1],
  water_source:        [8, 2]
};

/* ------------------------------------------------------------------ */
/*  Deterministic PRNG                                                */
/* ------------------------------------------------------------------ */
export function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------ */
/*  Tile painters                                                     */
/* ------------------------------------------------------------------ */
function paintTile(ctx, name, gx, gy, rng) {
  const R = () => rng();
  const px = (x, y, r, g, b, a) => {
    ctx.fillStyle =
      a === undefined
        ? `rgb(${r | 0},${g | 0},${b | 0})`
        : `rgba(${r | 0},${g | 0},${b | 0},${a})`;
    ctx.fillRect(gx * TILE_SIZE + x, gy * TILE_SIZE + y, 1, 1);
  };
  const clear = () => ctx.clearRect(gx * TILE_SIZE, gy * TILE_SIZE, TILE_SIZE, TILE_SIZE);

  switch (name) {
    case 'grass_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 34;
          let r = 98 + v, g = 160 + v, b = 64 + v * 0.6;
          if (R() < 0.09) { r -= 24; g -= 28; b -= 12; }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'grass_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 30;
          px(x, y, 134 + v, 98 + v, 66 + v * 0.7);
        }
      }
      for (let x = 0; x < 16; x++) {
        const depth = 3 + Math.floor(R() * 3);
        for (let y = 0; y < depth; y++) {
          const v = (R() - 0.5) * 30;
          px(x, y, 98 + v, 160 + v, 64 + v * 0.6);
        }
      }
      break;
    }
    case 'dirt': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 34;
          px(x, y, 134 + v, 98 + v, 66 + v * 0.7);
        }
      }
      break;
    }
    case 'farmland_top': {
      for (let y = 0; y < 16; y++) {
        // Horizontal tilled soil furrows
        const furrow = (y % 4 === 1) ? -28 : (y % 4 === 2) ? -14 : (y % 4 === 0) ? 10 : 0;
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 20;
          const r = Math.max(30, 92 + furrow + v);
          const g = Math.max(20, 62 + furrow * 0.8 + v * 0.8);
          const b = Math.max(14, 38 + furrow * 0.6 + v * 0.6);
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'farmland_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 30;
          if (y < 3) {
            px(x, y, 88 + v * 0.7, 58 + v * 0.6, 36 + v * 0.5);
          } else {
            px(x, y, 134 + v, 98 + v, 66 + v * 0.7);
          }
        }
      }
      break;
    }
    case 'wool': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const weave = ((x + y) % 2 === 0) ? 5 : -5;
          const v = (R() - 0.5) * 22 + weave;
          const c = Math.min(252, Math.max(205, 236 + v));
          px(x, y, c, c - 2, c - 6);
        }
      }
      break;
    }
    case 'stone': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 26;
          px(x, y, 128 + v, 128 + v, 133 + v);
        }
      }
      for (let i = 0; i < 12; i++) px(Math.floor(R() * 16), Math.floor(R() * 16), 98, 98, 102);
      break;
    }
    case 'cobblestone': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) px(x, y, 76, 76, 80);
      }
      for (let i = 0; i < 9; i++) {
        const w = 3 + Math.floor(R() * 4);
        const h = 3 + Math.floor(R() * 4);
        const x0 = Math.floor(R() * (16 - w));
        const y0 = Math.floor(R() * (16 - h));
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const s = 118 + (R() * 44 - 22);
            px(x0 + x, y0 + y, s, s, s + 5);
          }
        }
      }
      break;
    }
    case 'sand': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 24;
          px(x, y, 222 + v, 208 + v, 158 + v);
        }
      }
      break;
    }
    case 'log_side': {
      for (let x = 0; x < 16; x++) {
        const shade = (R() - 0.5) * 26;
        for (let y = 0; y < 16; y++) {
          const v = shade + (R() - 0.5) * 12;
          px(x, y, 112 + v, 84 + v * 0.8, 50 + v * 0.6);
        }
      }
      for (let i = 0; i < 3; i++) {
        const x = Math.floor(R() * 16);
        for (let y = 0; y < 16; y++) px(x, y, 78, 56, 32);
      }
      break;
    }
    case 'log_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const dx = x - 7.5, dy = y - 7.5;
          const d = Math.sqrt(dx * dx + dy * dy);
          const ring = Math.sin(d * 1.8) * 0.5 + 0.5;
          const base = 96 + ring * 52;
          const v = (R() - 0.5) * 10;
          px(x, y, base + v, base * 0.78 + v, base * 0.52 + v);
        }
      }
      break;
    }
    case 'leaves': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 52;
          let r = 58 + v, g = 110 + v, b = 44 + v * 0.6;
          if (R() < 0.16) { r += 28; g += 36; b += 18; }
          if (R() < 0.05) { r -= 30; g -= 30; b -= 20; }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'planks': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 18;
          px(x, y, 174 + v, 138 + v, 88 + v * 0.7);
        }
      }
      for (const y of [0, 5, 10, 15]) for (let x = 0; x < 16; x++) px(x, y, 118, 90, 54);
      for (let y = 1; y < 5; y++) px(8, y, 118, 90, 54);
      for (let y = 6; y < 10; y++) px(3, y, 118, 90, 54);
      for (let y = 11; y < 15; y++) px(11, y, 118, 90, 54);
      break;
    }
    case 'coal_ore':
    case 'iron_ore':
    case 'gold_ore': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 26;
          px(x, y, 128 + v, 128 + v, 133 + v);
        }
      }
      const col =
        name === 'coal_ore' ? [30, 30, 34]
        : name === 'iron_ore' ? [204, 164, 122]
        : [242, 206, 72];
      for (let i = 0; i < 6; i++) {
        const cx = 2 + Math.floor(R() * 12);
        const cy = 2 + Math.floor(R() * 12);
        const s = 1 + Math.floor(R() * 2);
        for (let dy = -s; dy <= s; dy++) {
          for (let dx = -s; dx <= s; dx++) {
            if (dx * dx + dy * dy > s * s + 1) continue;
            const j = (R() - 0.5) * 26;
            px(cx + dx, cy + dy, col[0] + j, col[1] + j, col[2] + j);
          }
        }
      }
      break;
    }
    case 'glass': {
      clear();
      for (let i = 0; i < 16; i++) {
        px(i, 0, 214, 236, 255, 0.9);
        px(i, 15, 214, 236, 255, 0.9);
        px(0, i, 214, 236, 255, 0.9);
        px(15, i, 214, 236, 255, 0.9);
      }
      px(3, 4, 255, 255, 255, 0.95);
      px(4, 3, 255, 255, 255, 0.95);
      px(4, 4, 255, 255, 255, 0.95);
      px(5, 5, 255, 255, 255, 0.8);
      px(10, 11, 255, 255, 255, 0.9);
      px(11, 10, 255, 255, 255, 0.9);
      px(11, 11, 255, 255, 255, 0.9);
      break;
    }
    case 'water': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 22;
          const wave = Math.sin((x + y * 0.5) * 0.85) * 9;
          px(x, y, 56 + v + wave, 120 + v + wave, 208 + v, 0.86);
        }
      }
      break;
    }
    case 'bedrock': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 60;
          px(x, y, 56 + v, 56 + v, 60 + v);
        }
      }
      break;
    }
    case 'berry_bush_ripe':
    case 'berry_bush_empty': {
      clear();
      // Leafy shrub silhouette with small transparent gaps for depth
      for (let y = 1; y < 16; y++) {
        for (let x = 1; x < 15; x++) {
          const edge = (x === 1 || x === 14 || y === 1) && R() < 0.45;
          if (edge) continue;
          if (R() < 0.14) continue;
          const v = (R() - 0.5) * 38;
          let r = 34 + v * 0.6;
          let g = 92 + v;
          let b = 38 + v * 0.5;
          if (R() < 0.2) { r += 16; g += 26; b += 10; }
          px(x, y, r, g, b);
        }
      }
      // Small woody stem pixels at the bottom center
      for (let y = 13; y < 16; y++) {
        px(7, y, 78, 52, 30);
        px(8, y, 66, 44, 24);
      }
      // Bright ruby-red berries on ripe bushes
      if (name === 'berry_bush_ripe') {
        const berries = [
          [3, 4], [4, 5], [10, 3], [11, 4],
          [6, 7], [7, 8], [12, 8], [11, 9],
          [3, 10], [4, 11], [8, 11], [9, 12],
          [5, 3], [12, 5]
        ];
        for (const [bx, by] of berries) {
          px(bx, by, 212, 28, 62);
          if (bx + 1 < 15) px(bx + 1, by, 174, 18, 46);
          if (by - 1 >= 1 && R() < 0.65) px(bx, by - 1, 255, 118, 140);
        }
      }
      break;
    }
    case 'log_pine_side': {
      for (let x = 0; x < 16; x++) {
        const shade = (R() - 0.5) * 20;
        for (let y = 0; y < 16; y++) {
          const v = shade + (R() - 0.5) * 10;
          px(x, y, 71 + v, 52 + v * 0.8, 34 + v * 0.6);
        }
      }
      for (let i = 0; i < 4; i++) {
        const x = Math.floor(R() * 16);
        for (let y = 0; y < 16; y++) px(x, y, 50, 36, 22);
      }
      break;
    }
    case 'log_pine_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const dx = x - 7.5, dy = y - 7.5;
          const d = Math.sqrt(dx * dx + dy * dy);
          const ring = Math.sin(d * 2.0) * 0.5 + 0.5;
          const base = 82 + ring * 40;
          const v = (R() - 0.5) * 8;
          px(x, y, base + v, base * 0.75 + v, base * 0.5 + v);
        }
      }
      break;
    }
    case 'leaves_pine': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 45;
          let r = 34 + v, g = 66 + v, b = 26 + v * 0.6;
          if (R() < 0.16) { r += 15; g += 25; b += 10; }
          if (R() < 0.05) { r -= 15; g -= 20; b -= 10; }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'log_birch_side': {
      for (let x = 0; x < 16; x++) {
        for (let y = 0; y < 16; y++) {
          const v = (R() - 0.5) * 15;
          px(x, y, 220 + v, 220 + v, 210 + v);
        }
      }
      for (let i = 0; i < 6; i++) {
        const w = 2 + Math.floor(R() * 4);
        const x0 = Math.floor(R() * 16);
        const y0 = Math.floor(R() * 16);
        for (let dx = 0; dx < w; dx++) {
          px((x0 + dx) % 16, y0, 30, 30, 30);
          if (R() < 0.5 && y0 + 1 < 16) px((x0 + dx) % 16, y0 + 1, 30, 30, 30);
        }
      }
      break;
    }
    case 'log_birch_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const dx = x - 7.5, dy = y - 7.5;
          const d = Math.sqrt(dx * dx + dy * dy);
          const ring = Math.sin(d * 1.5) * 0.5 + 0.5;
          const base = 190 + ring * 30;
          const v = (R() - 0.5) * 10;
          px(x, y, base + v, base * 0.9 + v, base * 0.7 + v);
        }
      }
      break;
    }
    case 'leaves_birch': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 45;
          let r = 90 + v, g = 143 + v, b = 60 + v * 0.6;
          if (R() < 0.16) { r += 20; g += 30; b += 15; }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'leaves_autumn': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 50;
          let r = 191 + v, g = 106 + v, b = 36 + v * 0.5;
          if (R() < 0.16) { r += 30; g += 15; b += 5; }
          if (R() < 0.05) { r -= 20; g -= 10; b -= 5; }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'door_bottom':
    case 'door_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const border = x < 2 || x >= 14 || (name === 'door_top' && y < 2) || (name === 'door_bottom' && y >= 14);
          const plank = (x % 4 === 0) ? -14 : (R() - 0.5) * 14;
          let r = (border ? 108 : 148) + plank;
          let g = (border ? 72 : 102) + plank * 0.8;
          let b = (border ? 40 : 58) + plank * 0.6;
          if (name === 'door_top' && x >= 4 && x <= 11 && y >= 3 && y <= 8) {
            // Top door window opening
            if (x === 4 || x === 11 || y === 3 || y === 8) {
              r = 92; g = 60; b = 34;
            } else {
              r = 185; g = 222; b = 240;
            }
          }
          if (name === 'door_bottom' && x >= 11 && x <= 12 && y >= 2 && y <= 4) {
            // Iron handle near top of bottom half
            r = 210; g = 196; b = 120;
          }
          px(x, y, r, g, b);
        }
      }
      break;
    }
    case 'door_open': {
      clear();
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const frame = x < 2 || x >= 14;
          if (frame) {
            px(x, y, 108, 72, 40);
          } else {
            px(x, y, 130, 92, 52, 0.14);
          }
        }
      }
      break;
    }
    case 'snow': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 18;
          px(x, y, 240 + v, 246 + v, 255);
        }
      }
      break;
    }
    case 'terracotta': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const band = Math.sin(y * 0.7) * 14;
          const v = (R() - 0.5) * 20;
          px(x, y, 182 + band + v, 96 + band * 0.6 + v, 64 + v * 0.5);
        }
      }
      break;
    }
    case 'crafting_table_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const border = x === 0 || x === 15 || y === 0 || y === 15;
          const grid = !border && (x === 5 || x === 10 || y === 5 || y === 10);
          const v = (R() - 0.5) * 14;
          if (border) px(x, y, 110 + v, 74 + v, 42 + v * 0.6);
          else if (grid) px(x, y, 76 + v, 48 + v, 24 + v * 0.5);
          else px(x, y, 178 + v, 134 + v, 84 + v * 0.7);
        }
      }
      break;
    }
    case 'crafting_table_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 16;
          if (y <= 2) {
            px(x, y, 122 + v, 82 + v, 46 + v * 0.6);
          } else if (x === 0 || x === 15 || y === 15) {
            px(x, y, 96 + v, 64 + v, 34 + v * 0.5);
          } else if (y >= 5 && y <= 11 && (x === 4 || x === 5 || x === 10 || x === 11)) {
            px(x, y, 78 + v, 84 + v, 92 + v);
          } else {
            px(x, y, 158 + v, 118 + v, 72 + v * 0.7);
          }
        }
      }
      break;
    }
    case 'bed_top_pillow': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 12;
          const border = x <= 1 || x >= 14 || y <= 1 || y >= 14;
          const trim = y === 13 || y === 14;
          if (trim) px(x, y, 72 + v, 178 + v, 210 + v);
          else if (border) px(x, y, 218 + v, 224 + v, 232 + v);
          else px(x, y, 242 + v, 246 + v, 252 + v);
        }
      }
      break;
    }
    case 'bed_top_blanket': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          const edge = x === 0 || x === 15 || y === 15;
          const rune = (x >= 6 && x <= 9 && y >= 6 && y <= 9);
          if (rune) px(x, y, 90 + v, 224 + v, 245 + v);
          else if (edge) px(x, y, 130 + v, 38 + v, 46 + v);
          else px(x, y, 186 + v, 52 + v, 62 + v);
        }
      }
      break;
    }
    case 'bed_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          if (y <= 5) {
            px(x, y, 178 + v, 48 + v, 58 + v);
          } else if (y <= 11) {
            px(x, y, 138 + v, 96 + v, 54 + v * 0.7);
          } else if (x <= 2 || x >= 13) {
            px(x, y, 96 + v, 64 + v, 34 + v * 0.5);
          } else {
            px(x, y, 68 + v, 46 + v, 26 + v * 0.5);
          }
        }
      }
      break;
    }
    case 'bricks': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const row = y >> 2;
          const mortar = y % 4 === 0 || ((x + (row % 2) * 4) % 8 === 0);
          const v = (R() - 0.5) * 16;
          if (mortar) px(x, y, 192 + v, 186 + v, 176 + v);
          else px(x, y, 158 + v, 76 + v * 0.7, 58 + v * 0.6);
        }
      }
      break;
    }
    case 'stone_bricks': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const row = y >> 3;
          const seam = y % 8 === 0 || ((x + row * 8) % 16 === 0);
          const v = (R() - 0.5) * 16;
          if (seam) px(x, y, 86 + v, 88 + v, 92 + v);
          else px(x, y, 128 + v, 130 + v, 134 + v);
        }
      }
      break;
    }
    case 'mossy_cobble': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 24;
          const moss = R() < 0.34;
          if (moss) px(x, y, 68 + v, 122 + v, 56 + v);
          else px(x, y, 118 + v, 120 + v, 124 + v);
        }
      }
      break;
    }
    case 'gravel': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 42;
          px(x, y, 130 + v, 126 + v, 122 + v);
        }
      }
      break;
    }
    case 'clay': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 16;
          px(x, y, 158 + v, 166 + v, 180 + v);
        }
      }
      break;
    }
    case 'sandstone': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          const band = y === 3 || y === 11 ? -14 : 0;
          px(x, y, 218 + v + band, 198 + v + band, 146 + v + band);
        }
      }
      break;
    }
    case 'obsidian': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 18;
          const glint = R() < 0.14 ? 26 : 0;
          px(x, y, 24 + v + glint, 18 + v + glint * 0.5, 40 + v + glint * 1.4);
        }
      }
      break;
    }
    case 'glowstone': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 28;
          const bright = R() < 0.35 ? 30 : 0;
          px(x, y, 215 + v + bright, 178 + v + bright, 82 + v);
        }
      }
      break;
    }
    case 'bookshelf': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 12;
          if (y <= 1 || y >= 14 || y === 7 || y === 8) {
            px(x, y, 162 + v, 128 + v, 82 + v);
          } else {
            const book = (x * 3 + (y > 8 ? 5 : 0)) % 4;
            if (book === 0) px(x, y, 154 + v, 48 + v, 48 + v);
            else if (book === 1) px(x, y, 52 + v, 118 + v, 68 + v);
            else if (book === 2) px(x, y, 54 + v, 88 + v, 152 + v);
            else px(x, y, 184 + v, 156 + v, 74 + v);
          }
        }
      }
      break;
    }
    case 'furnace_front': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 16;
          if (x >= 3 && x <= 12 && y >= 9 && y <= 13) {
            px(x, y, 36 + v, 32 + v, 32 + v);
          } else if (x >= 4 && x <= 11 && y >= 3 && y <= 6) {
            px(x, y, 48 + v, 48 + v, 52 + v);
          } else {
            px(x, y, 126 + v, 128 + v, 132 + v);
          }
        }
      }
      break;
    }
    case 'furnace_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 18;
          px(x, y, 122 + v, 124 + v, 128 + v);
        }
      }
      break;
    }
    case 'chest_front': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 12;
          if (x === 0 || x === 15 || y === 0 || y === 15) px(x, y, 92 + v, 60 + v, 28 + v);
          else if (x >= 6 && x <= 9 && y >= 5 && y <= 8) px(x, y, 224 + v, 198 + v, 86 + v);
          else if (y === 5) px(x, y, 72 + v, 46 + v, 22 + v);
          else px(x, y, 156 + v, 108 + v, 54 + v);
        }
      }
      break;
    }
    case 'chest_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 12;
          if (x === 0 || x === 15 || y === 0 || y === 15) px(x, y, 92 + v, 60 + v, 28 + v);
          else if (y === 5) px(x, y, 72 + v, 46 + v, 22 + v);
          else px(x, y, 156 + v, 108 + v, 54 + v);
        }
      }
      break;
    }
    case 'tnt_side': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          if (y >= 5 && y <= 10) {
            const letter =
              (y >= 6 && y <= 9 && ((x === 3 || (y === 6 && x >= 2 && x <= 4)) ||
              (x === 6 || x === 9 || (x === 7 && y === 7) || (x === 8 && y === 8)) ||
              (x === 12 || (y === 6 && x >= 11 && x <= 13))));
            if (letter) px(x, y, 24, 24, 28);
            else px(x, y, 238 + v * 0.4, 238 + v * 0.4, 234 + v * 0.4);
          } else {
            const stripe = x % 2 === 0 ? 10 : -10;
            px(x, y, 196 + v + stripe, 42 + v * 0.5, 34 + v * 0.5);
          }
        }
      }
      break;
    }
    case 'tnt_top': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 16;
          if (x >= 6 && x <= 9 && y >= 6 && y <= 9) px(x, y, 42, 42, 46);
          else px(x, y, 178 + v, 56 + v, 44 + v);
        }
      }
      break;
    }
    case 'wire_stone_empty': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          px(x, y, 72 + v, 72 + v, 76 + v);
        }
      }
      break;
    }
    case 'redstone_wire_off': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          if (y === 7 || y === 8) px(x, y, 78 + v * 0.4, 24, 24);
          else px(x, y, 72 + v, 72 + v, 76 + v);
        }
      }
      break;
    }
    case 'redstone_wire_off_v': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          if (x === 7 || x === 8) px(x, y, 78 + v * 0.4, 24, 24);
          else px(x, y, 72 + v, 72 + v, 76 + v);
        }
      }
      break;
    }
    case 'redstone_wire_on': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          if (y === 7 || y === 8) px(x, y, 188, 42 + v * 0.4, 34);
          else px(x, y, 74 + v, 68 + v, 70 + v);
        }
      }
      break;
    }
    case 'redstone_wire_on_v': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          if (x === 7 || x === 8) px(x, y, 188, 42 + v * 0.4, 34);
          else px(x, y, 74 + v, 68 + v, 70 + v);
        }
      }
      break;
    }
    case 'redstone_wire_turn': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          const northLeg = (x === 7 || x === 8) && y <= 8;
          const eastLeg = (y === 7 || y === 8) && x >= 7;
          if (northLeg || eastLeg) px(x, y, 78 + v * 0.4, 24, 24);
          else px(x, y, 72 + v, 72 + v, 76 + v);
        }
      }
      break;
    }
    case 'redstone_wire_cross': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          if (x === 7 || x === 8 || y === 7 || y === 8) px(x, y, 78 + v * 0.4, 24, 24);
          else px(x, y, 72 + v, 72 + v, 76 + v);
        }
      }
      break;
    }
    case 'water_source': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          const wave = ((x + y) % 5 === 0) ? 18 : 0;
          const border = x === 0 || x === 15 || y === 0 || y === 15 ? -14 : 0;
          px(x, y, 28 + v * 0.4 + wave * 0.4 + border, 92 + v * 0.6 + wave + border, 215 + v + wave + border);
        }
      }
      break;
    }
    case 'lever_off': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          if (x >= 6 && x <= 9 && y >= 4 && y <= 11) px(x, y, 146 + v, 102 + v, 58 + v);
          else px(x, y, 114 + v, 116 + v, 120 + v);
        }
      }
      break;
    }
    case 'lever_on': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 14;
          if (x >= 6 && x <= 9 && y >= 3 && y <= 10) px(x, y, 238, 62, 42);
          else px(x, y, 114 + v, 116 + v, 120 + v);
        }
      }
      break;
    }
    case 'redstone_lamp_off': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 6;
          const border = x <= 1 || x >= 14 || y <= 1 || y >= 14 || x === y || x + y === 15;
          if (border) px(x, y, 12 + v, 13 + v, 16 + v);
          else px(x, y, 22 + v, 24 + v, 30 + v);
        }
      }
      break;
    }
    case 'redstone_lamp_on': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          const border = x === 0 || x === 15 || y === 0 || y === 15;
          if (border) px(x, y, 70 + v, 72 + v, 78 + v);
          else px(x, y, 246 + v * 0.3, 246 + v * 0.3, 240 + v * 0.3);
        }
      }
      break;
    }
    case 'glowing_lamp': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
          const cross = (x === 7 || x === 8 || y === 7 || y === 8) && x >= 3 && x <= 12 && y >= 3 && y <= 12;
          if (frame) px(x, y, 42 + v, 46 + v, 56 + v);
          else if (cross) px(x, y, 255, 255, 250);
          else px(x, y, 232 + v * 0.5, 236 + v * 0.5, 224 + v * 0.5);
        }
      }
      break;
    }
    case 'programmable_block': {
      for (let y = 0; y < 16; y++) {
        for (let x = 0; x < 16; x++) {
          const v = (R() - 0.5) * 10;
          const frame = x <= 1 || x >= 14 || y <= 1 || y >= 14;
          const circuit = (x === 4 || x === 11 || y === 4 || y === 11) && x >= 3 && x <= 12 && y >= 3 && y <= 12;
          const core = x >= 6 && x <= 9 && y >= 6 && y <= 9;
          if (frame) px(x, y, 52 + v, 58 + v, 68 + v);
          else if (core) px(x, y, 56, 218, 245);
          else if (circuit) px(x, y, 240, 168, 48);
          else px(x, y, 30 + v, 36 + v, 46 + v);
        }
      }
      break;
    }
    default:
      break;
  }
}

/* ------------------------------------------------------------------ */
/*  Public API                                                        */
/* ------------------------------------------------------------------ */
export function createBlockAtlas() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS_SIZE;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, ATLAS_SIZE, ATLAS_SIZE);

  const rng = mulberry32(20240117);
  for (const name of Object.keys(TILES)) {
    const [gx, gy] = TILES[name];
    paintTile(ctx, name, gx, gy, rng);
  }

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.ClampToEdgeWrapping;
  texture.wrapT = THREE.ClampToEdgeWrapping;

  return { canvas, texture };
}

export function createCrackTexture() {
  const size = 16;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, size, size);
  ctx.strokeStyle = 'rgba(0,0,0,0.85)';
  ctx.lineWidth = 1;
  const lines = [
    [2, 0, 4, 5], [4, 5, 3, 9], [3, 9, 6, 15],
    [8, 1, 9, 6], [9, 6, 13, 8], [13, 8, 12, 13],
    [6, 15, 10, 14], [11, 3, 15, 5], [1, 10, 5, 12],
    [7, 8, 11, 10]
  ];
  for (const [x1, y1, x2, y2] of lines) {
    ctx.beginPath();
    ctx.moveTo(x1 + 0.5, y1 + 0.5);
    ctx.lineTo(x2 + 0.5, y2 + 0.5);
    ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  return texture;
}

function makeTex(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export function createPlayerTextures() {
  const skin = 'rgb(198,148,110)';
  const skinDark = 'rgb(172,126,92)';
  const hair = 'rgb(58,40,26)';
  const shirt = 'rgb(42,122,172)';
  const shirtDark = 'rgb(30,92,132)';
  const pants = 'rgb(48,58,122)';
  const pantsDark = 'rgb(34,42,92)';

  const face = makeTex(8, (ctx) => {
    ctx.fillStyle = skin; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = hair;
    ctx.fillRect(0, 0, 8, 2);
    ctx.fillRect(0, 0, 1, 4);
    ctx.fillRect(7, 0, 1, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(1, 3, 2, 1);
    ctx.fillRect(5, 3, 2, 1);
    ctx.fillStyle = '#2b3a8f';
    ctx.fillRect(2, 3, 1, 1);
    ctx.fillRect(5, 3, 1, 1);
    ctx.fillStyle = skinDark;
    ctx.fillRect(3, 4, 2, 1);
    ctx.fillStyle = '#7a4a3a';
    ctx.fillRect(3, 6, 2, 1);
  });

  const headSide = makeTex(8, (ctx) => {
    ctx.fillStyle = skin; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = hair; ctx.fillRect(0, 0, 8, 3);
  });

  const headTop = makeTex(8, (ctx) => {
    ctx.fillStyle = hair; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = 'rgb(76,54,36)';
    for (let i = 0; i < 10; i++) {
      ctx.fillRect((i * 3) % 8, (i * 5) % 8, 1, 1);
    }
  });

  const body = makeTex(8, (ctx) => {
    ctx.fillStyle = shirt; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = shirtDark;
    ctx.fillRect(0, 0, 8, 1);
    ctx.fillRect(0, 7, 8, 1);
    ctx.fillRect(3, 1, 2, 6);
  });

  const arm = makeTex(8, (ctx) => {
    ctx.fillStyle = skin; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = shirt; ctx.fillRect(0, 0, 8, 2);
    ctx.fillStyle = shirtDark; ctx.fillRect(0, 2, 8, 1);
  });

  const leg = makeTex(8, (ctx) => {
    ctx.fillStyle = pants; ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = pantsDark;
    ctx.fillRect(0, 7, 8, 1);
    ctx.fillRect(3, 0, 2, 8);
  });

  return { face, headSide, headTop, body, arm, leg };
}

export function createSheepTextures() {
  const rng = mulberry32(99173);

  const wool = makeTex(8, (ctx) => {
    for (let y = 0; y < 8; y++) {
      for (let x = 0; x < 8; x++) {
        const v = (rng() - 0.5) * 20;
        const c = Math.min(252, Math.max(210, 240 + v)) | 0;
        ctx.fillStyle = `rgb(${c},${c - 2},${c - 6})`;
        ctx.fillRect(x, y, 1, 1);
      }
    }
  });

  const face = makeTex(8, (ctx) => {
    ctx.fillStyle = '#e8dfd5';
    ctx.fillRect(0, 0, 8, 8);
    // Fluffy wool bangs
    ctx.fillStyle = '#f2efe9';
    ctx.fillRect(0, 0, 8, 2);
    // Eyes
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(1, 3, 2, 1);
    ctx.fillRect(5, 3, 2, 1);
    ctx.fillStyle = '#222222';
    ctx.fillRect(2, 3, 1, 1);
    ctx.fillRect(5, 3, 1, 1);
    // Pink nose
    ctx.fillStyle = '#d99b9b';
    ctx.fillRect(3, 5, 2, 2);
  });

  const headSide = makeTex(8, (ctx) => {
    ctx.fillStyle = '#e5dcd2';
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = '#f2efe9';
    ctx.fillRect(0, 0, 8, 3);
  });

  const leg = makeTex(8, (ctx) => {
    ctx.fillStyle = '#d8cec2';
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = '#f2efe9';
    ctx.fillRect(0, 0, 8, 3);
    ctx.fillStyle = '#5a524c';
    ctx.fillRect(0, 7, 8, 1);
  });

  return { wool, face, headSide, leg };
}

export function createMonsterTextures() {
  const skin = '#4b7c46';
  const skinDark = '#386035';
  const shirt = '#2a6b73';
  const shirtDark = '#1d4c52';
  const pants = '#34366b';

  const face = makeTex(8, (ctx) => {
    ctx.fillStyle = skin;
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = skinDark;
    ctx.fillRect(0, 0, 8, 1);
    ctx.fillRect(0, 7, 8, 1);
    // Glowing menacing eyes
    ctx.fillStyle = '#181818';
    ctx.fillRect(1, 3, 2, 1);
    ctx.fillRect(5, 3, 2, 1);
    ctx.fillStyle = '#e83b3b';
    ctx.fillRect(2, 3, 1, 1);
    ctx.fillRect(5, 3, 1, 1);
    // Snarl mouth
    ctx.fillStyle = '#1f2e1d';
    ctx.fillRect(2, 5, 4, 1);
    ctx.fillRect(3, 6, 2, 1);
  });

  const headSide = makeTex(8, (ctx) => {
    ctx.fillStyle = skin;
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = skinDark;
    ctx.fillRect(0, 0, 8, 2);
    ctx.fillRect(2, 4, 2, 2);
  });

  const body = makeTex(8, (ctx) => {
    ctx.fillStyle = shirt;
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = shirtDark;
    ctx.fillRect(0, 0, 8, 1);
    ctx.fillRect(1, 3, 2, 3);
    ctx.fillRect(5, 5, 2, 2);
  });

  const arm = makeTex(8, (ctx) => {
    ctx.fillStyle = skin;
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = shirt;
    ctx.fillRect(0, 0, 8, 3);
  });

  const leg = makeTex(8, (ctx) => {
    ctx.fillStyle = pants;
    ctx.fillRect(0, 0, 8, 8);
    ctx.fillStyle = '#23244a';
    ctx.fillRect(0, 6, 8, 2);
  });

  return { face, headSide, body, arm, leg };
}

/**
 * Draw crisp pixel-art icons for tools and crafted items onto a HUD / UI canvas
 */
export function drawToolIcon(ctx, itemType, size = 32) {
  ctx.clearRect(0, 0, size, size);
  const s = size / 16;
  const p = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * s, y * s, s, s);
  };

  const wood = '#8b5a2b';
  const woodDark = '#5c3a1b';
  const woodLight = '#b8834d';

  const isStone = itemType === 'stone_pickaxe' || itemType === 'stone_hoe';
  const headMain = isStone ? '#9aa0a6' : '#b8844c';
  const headShade = isStone ? '#63686e' : '#7c5128';
  const headLight = isStone ? '#cfd4da' : '#d6a56e';

  if (itemType === 'tool_pickaxe' || itemType === 'stone_pickaxe') {
    for (let i = 0; i < 9; i++) {
      p(3 + i, 12 - i, i % 2 === 0 ? wood : woodDark);
    }
    const head = [
      [5, 2, headShade], [6, 2, headMain], [7, 2, headMain], [8, 2, headLight],
      [9, 2, headMain], [10, 2, headMain], [11, 3, headLight],
      [12, 4, headMain], [12, 5, headMain], [12, 6, headMain], [12, 7, headShade],
      [11, 4, headMain], [11, 5, headShade], [10, 3, headShade],
      [6, 3, headShade], [7, 3, headMain], [8, 3, headMain], [9, 3, headMain]
    ];
    for (const [x, y, c] of head) p(x, y, c);
  } else if (itemType === 'tool_hoe' || itemType === 'stone_hoe') {
    for (let i = 0; i < 9; i++) {
      p(3 + i, 12 - i, i % 2 === 0 ? wood : woodDark);
    }
    const blade = [
      [11, 3, headLight], [10, 3, headMain], [9, 3, headMain],
      [8, 3, headMain], [7, 3, headShade], [6, 4, headShade],
      [10, 2, headLight], [9, 2, headMain], [8, 2, headMain], [7, 2, headMain],
      [6, 3, headMain], [5, 4, headShade]
    ];
    for (const [x, y, c] of blade) p(x, y, c);
  } else if (itemType === 'stick') {
    for (let i = 0; i < 10; i++) {
      p(3 + i, 12 - i, i % 2 === 0 ? wood : woodDark);
      if (i > 0 && i < 9) p(3 + i, 13 - i, woodLight);
    }
  } else if (itemType === 'bucket_empty' || itemType === 'bucket_water') {
    const rim = '#cfd4da';
    const body = '#9aa0a6';
    const shade = '#63686e';
    for (let y = 5; y <= 13; y++) {
      const inset = y >= 11 ? 1 : 0;
      for (let x = 4 + inset; x <= 11 - inset; x++) {
        if (y === 5) p(x, y, rim);
        else if (x === 4 + inset || x === 11 - inset || y === 13) p(x, y, shade);
        else p(x, y, body);
      }
    }
    if (itemType === 'bucket_water') {
      for (let x = 5; x <= 10; x++) {
        p(x, 6, '#38bdf8');
        p(x, 7, '#0284c7');
      }
    }
  } else if (itemType === 'door') {
    for (let y = 1; y <= 14; y++) {
      for (let x = 4; x <= 11; x++) {
        const frame = x === 4 || x === 11 || y === 1 || y === 14;
        const win = y >= 3 && y <= 6 && x >= 6 && x <= 9;
        if (win) p(x, y, '#bfe3f5');
        else if (frame) p(x, y, woodDark);
        else p(x, y, x % 2 === 0 ? wood : woodLight);
      }
    }
    p(10, 8, '#e5c158');
  } else if (itemType === 'torch') {
    // Wooden handle
    for (let y = 7; y <= 14; y++) {
      p(7, y, y % 2 === 0 ? wood : woodDark);
      p(8, y, y % 2 === 0 ? woodLight : wood);
    }
    // Coal collar
    p(7, 6, '#2b2b2e'); p(8, 6, '#3e3e42');
    // Glowing flame tip
    p(7, 5, '#ff8c1a'); p(8, 5, '#ff6a00');
    p(6, 5, '#ff6a00'); p(9, 5, '#ff6a00');
    p(7, 4, '#ffd24d'); p(8, 4, '#ffae1a');
    p(7, 3, '#fff6b8'); p(8, 3, '#ffd24d');
    p(7, 2, '#fffbe0');
  } else if (itemType === 'crafting_table') {
    for (let y = 2; y <= 13; y++) {
      for (let x = 2; x <= 13; x++) {
        const border = x === 2 || x === 13 || y === 2 || y === 13;
        const grid = !border && (x === 6 || x === 9 || y === 6 || y === 9);
        if (border) p(x, y, woodDark);
        else if (grid) p(x, y, '#4e3116');
        else if (y <= 4) p(x, y, woodLight);
        else p(x, y, wood);
      }
    }
  } else if (itemType === 'bed') {
    // Wooden frame & legs
    for (let x = 1; x <= 14; x++) p(x, 10, woodDark);
    for (let y = 11; y <= 13; y++) {
      p(2, y, woodDark);
      p(13, y, woodDark);
    }
    // Headboard
    for (let y = 5; y <= 9; y++) p(2, y, wood);
    // Pillow
    for (let x = 3; x <= 6; x++) {
      p(x, 7, '#f2f6ff');
      p(x, 8, '#dce6f5');
    }
    // Blanket + telepad cyan glow rune
    for (let x = 7; x <= 14; x++) {
      p(x, 8, '#c93844');
      p(x, 9, '#9e2630');
    }
    p(10, 8, '#5ae2f5');
    p(11, 8, '#5ae2f5');
  }
}

/**
 * Draw crisp procedural 16x16 pixel-art icons for food items
 */
export function drawFoodIcon(ctx, foodId, size = 32) {
  ctx.clearRect(0, 0, size, size);
  const s = size / 16;
  const p = (x, y, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * s, y * s, s, s);
  };
  const rect = (x, y, w, h, color) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * s, y * s, w * s, h * s);
  };

  if (foodId === 'apple') {
    // Stem & leaf
    p(7, 2, '#6b4226'); p(8, 3, '#52301a');
    p(9, 2, '#4ea832'); p(10, 2, '#68c947'); p(10, 3, '#3c8525');
    // Outline / shadow
    rect(4, 4, 8, 1, '#7a1212');
    rect(3, 5, 10, 7, '#a81c1c');
    rect(4, 12, 8, 2, '#7a1212');
    rect(5, 14, 6, 1, '#5c0c0c');
    // Bright red body
    rect(4, 5, 8, 7, '#db2b2b');
    rect(5, 12, 6, 1, '#b81d1d');
    // Top indent
    p(7, 4, '#52301a'); p(8, 4, '#52301a');
    // Glossy highlight
    p(5, 6, '#ff8585'); p(6, 6, '#ffaaaa'); p(5, 7, '#ff8585');
    // Bottom shade
    p(10, 10, '#961515'); p(11, 9, '#961515'); p(9, 11, '#961515');
  } else if (foodId === 'berries') {
    // Leafy stem at top
    rect(6, 2, 4, 2, '#2d6e28');
    p(4, 3, '#3f8f37'); p(5, 3, '#2d6e28'); p(10, 3, '#3f8f37'); p(11, 4, '#2d6e28');
    p(7, 4, '#4c341f'); p(8, 4, '#4c341f');
    // Cluster of 4 ruby berries
    const drawBerry = (cx, cy) => {
      rect(cx - 1, cy - 1, 3, 3, '#7d0f32');
      rect(cx - 1, cy, 3, 1, '#b81d4a');
      rect(cx, cy - 1, 1, 3, '#b81d4a');
      p(cx, cy, '#e0285e');
      p(cx - 1, cy - 1, '#ff7aa2');
    };
    drawBerry(5, 7);
    drawBerry(10, 7);
    drawBerry(7, 10);
    drawBerry(10, 11);
    drawBerry(5, 11);
  } else if (foodId === 'raw_meat') {
    // Raw mutton/steak chop (pink-red with bone/fat marbling)
    rect(3, 5, 10, 6, '#8f2929');
    rect(4, 4, 8, 8, '#b53a3a');
    rect(5, 3, 6, 10, '#cf5151');
    rect(4, 5, 8, 6, '#e06c6c');
    // Fat & bone marbling
    rect(9, 5, 3, 2, '#f5e6e6');
    p(10, 7, '#e8d3d3');
    p(5, 6, '#f2b8b8'); p(6, 7, '#f2b8b8'); p(7, 9, '#f2b8b8');
    // Darker edge
    rect(3, 10, 3, 1, '#752020');
    rect(10, 11, 2, 1, '#752020');
  } else if (foodId === 'cooked_meat') {
    // Seared golden-brown steak with dark grill marks
    rect(3, 5, 10, 6, '#42200e');
    rect(4, 4, 8, 8, '#693418');
    rect(5, 3, 6, 10, '#874520');
    rect(4, 5, 8, 6, '#a35629');
    // Warm golden sear highlights
    p(5, 5, '#c9743c'); p(6, 5, '#c9743c'); p(9, 6, '#c9743c');
    // Diagonal grill marks
    p(5, 7, '#381909'); p(6, 8, '#381909'); p(7, 9, '#381909');
    p(8, 6, '#381909'); p(9, 7, '#381909'); p(10, 8, '#381909');
    // Crisp bone corner
    rect(9, 4, 2, 2, '#ebd8b7');
  }
}

const _foodTextureCache = new Map();

export function createFoodTexture(foodId) {
  if (_foodTextureCache.has(foodId)) return _foodTextureCache.get(foodId);
  const canvas = document.createElement('canvas');
  canvas.width = 16;
  canvas.height = 16;
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  drawFoodIcon(ctx, foodId, 16);

  const texture = new THREE.CanvasTexture(canvas);
  texture.magFilter = THREE.NearestFilter;
  texture.minFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;
  texture.colorSpace = THREE.SRGBColorSpace;
  _foodTextureCache.set(foodId, texture);
  return texture;
}
