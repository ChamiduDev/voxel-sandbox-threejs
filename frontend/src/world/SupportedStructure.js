import {
  AIR,
  BLOCK_DEFS,
  CRAFTING_TABLE,
  isBedBlock,
  isCraftingTableBlock
} from './World.js';
import { ITEM_BED, ITEM_CRAFTING_TABLE } from '../items/Items.js';

/**
 * Common handler for multi-block structures (e.g. Crafting Table, Bed Telepad,
 * and future structures) that require at least one solid block directly beneath
 * them to stay supported.
 */
export class SupportedStructureManager {
  constructor() {
    this.handlers = [
      {
        id: 'crafting_table',
        match: (type) => isCraftingTableBlock(type),
        dropItem: ITEM_CRAFTING_TABLE,
        getCells: (world, x, y, z) => {
          const key = `${x},${y},${z}`;
          const cells = [[x, y, z]];
          let partnerKey = world.craftingTableLinks?.get(key);
          if (!partnerKey) {
            for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (isCraftingTableBlock(world.getBlock(x + dx, y, z + dz))) {
                partnerKey = `${x + dx},${y},${z + dz}`;
                break;
              }
            }
          }
          if (partnerKey) {
            const [px, py, pz] = partnerKey.split(',').map(Number);
            if (isCraftingTableBlock(world.getBlock(px, py, pz))) {
              cells.push([px, py, pz]);
            }
          }
          return cells;
        },
        destroy: (world, cells, interaction) => {
          for (const [cx, cy, cz] of cells) {
            world.setBlock(cx, cy, cz, AIR);
            world.craftingTableLinks?.delete(`${cx},${cy},${cz}`);
          }
          interaction.hud.addItem(ITEM_CRAFTING_TABLE, 1);
          interaction.particles.spawn(cells[0][0], cells[0][1] + 0.5, cells[0][2], BLOCK_DEFS[CRAFTING_TABLE].color, 14);
        }
      },
      {
        id: 'bed_telepad',
        match: (type) => isBedBlock(type),
        dropItem: ITEM_BED,
        getCells: (world, x, y, z) => {
          const bed = world.getBedAt(x, y, z);
          if (bed && Array.isArray(bed.cells)) {
            return bed.cells.map(([cx, cy, cz]) => [cx, cy, cz]);
          }
          return [[x, y, z]];
        },
        destroy: (world, cells, interaction) => {
          const bed = world.getBedAt(cells[0][0], cells[0][1], cells[0][2]);
          if (bed) {
            if (!interaction.canBreakBed(cells[0][0], cells[0][1], cells[0][2])) return false;
            for (const [cx, cy, cz] of bed.cells) {
              world.setBlock(cx, cy, cz, AIR);
            }
            world.deleteBedRecord(bed.id);
            if (interaction.gameClient && typeof interaction.gameClient.sendBedDelete === 'function') {
              interaction.gameClient.sendBedDelete(bed.id);
            }
          } else {
            for (const [cx, cy, cz] of cells) {
              world.setBlock(cx, cy, cz, AIR);
            }
          }
          interaction.hud.addItem(ITEM_BED, 1);
          interaction.particles.spawn(cells[0][0], cells[0][1] + 0.5, cells[0][2], 0xb83440, 16);
          return true;
        }
      }
    ];
  }

  /**
   * Returns true if at least one cell in `cells` has a solid block directly below it.
   */
  hasAnySupportBelow(world, cells) {
    for (const [cx, cy, cz] of cells) {
      if (world.isSolid(cx, cy - 1, cz)) return true;
    }
    return false;
  }

  /**
   * Checks the block directly above `(x, y, z)` after `(x, y, z)` was broken.
   * If a supported structure sits there and now has zero solid supports below any
   * of its cells, it is automatically destroyed and dropped.
   */
  checkSupportAbove(world, x, y, z, interaction) {
    const aboveY = y + 1;
    const aboveType = world.getBlock(x, aboveY, z);
    const handler = this.handlers.find((h) => h.match(aboveType));
    if (!handler) return false;

    const cells = handler.getCells(world, x, aboveY, z);
    if (this.hasAnySupportBelow(world, cells)) return false;

    const res = handler.destroy(world, cells, interaction);
    return res !== false;
  }
}

export const supportedStructures = new SupportedStructureManager();
