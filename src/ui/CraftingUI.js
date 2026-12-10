import { TILES, TILE_SIZE, drawFoodIcon, drawToolIcon } from '../world/Textures.js';
import { BLOCK_DEFS, WOOD, PLANKS, COBBLESTONE, COAL_ORE } from '../world/World.js';
import {
  CRAFTING_RECIPES,
  ITEM_STICK,
  ITEM_TORCH,
  FOOD_RAW_MEAT,
  isFood,
  isTool,
  isMaterialItem,
  getItemName
} from '../items/Items.js';
import { HOTBAR_SIZE } from './HUD.js';

const SUMMARY_ITEMS = [WOOD, PLANKS, ITEM_STICK, COAL_ORE, COBBLESTONE, ITEM_TORCH, FOOD_RAW_MEAT];
const SLOT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

export class CraftingUI {
  constructor({ hud, atlasCanvas, onOpenChange, onCraft, onInventorySwap }) {
    this.hud = hud;
    this.atlasCanvas = atlasCanvas;
    this.onOpenChange = onOpenChange || null;
    this.onCraft = onCraft || null;
    this.onInventorySwap = onInventorySwap || null;

    this.isOpen = false;
    this.picked = null; // null | { source: 'storage', item } | { source: 'hotbar', index }

    this.overlayEl = document.getElementById('crafting-overlay');
    this.summaryEl = document.getElementById('crafting-summary');
    this.listEl = document.getElementById('crafting-list');
    this.hotbarGridEl = document.getElementById('crafting-hotbar-grid');
    this.storageGridEl = document.getElementById('crafting-storage-grid');
    this.swapHintEl = document.getElementById('crafting-swap-hint');
    this.unequipBtn = document.getElementById('crafting-unequip-btn');
    this.closeBtn = document.getElementById('crafting-close');

    this.rows = [];
    this.summaryChips = [];
    this.buildSummary();
    this.buildRecipes();

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
    }

    if (this.unequipBtn) {
      this.unequipBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (this.picked && this.picked.source === 'hotbar') {
          this.hud.unequipHotbarSlot(this.picked.index);
          this.picked = null;
          this.refresh();
          if (this.onInventorySwap) this.onInventorySwap();
        }
      });
    }

    if (this.overlayEl) {
      this.overlayEl.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        if (e.target === this.overlayEl) this.close();
      });
    }
  }

  createItemIcon(item, size = 32) {
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    canvas.className = 'craft-icon';
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;

    if (item === null || item === undefined) return canvas;

    if (isTool(item) || isMaterialItem(item)) {
      drawToolIcon(ctx, item, size);
    } else if (isFood(item)) {
      drawFoodIcon(ctx, item, size);
    } else if (typeof item === 'number' && BLOCK_DEFS[item]) {
      const tile = TILES[BLOCK_DEFS[item].side];
      if (tile) {
        ctx.drawImage(
          this.atlasCanvas,
          tile[0] * TILE_SIZE, tile[1] * TILE_SIZE, TILE_SIZE, TILE_SIZE,
          0, 0, size, size
        );
      }
    }
    return canvas;
  }

  buildSummary() {
    if (!this.summaryEl) return;
    this.summaryEl.innerHTML = '';
    this.summaryChips = [];

    for (const item of SUMMARY_ITEMS) {
      const chip = document.createElement('div');
      chip.className = 'summary-chip';
      chip.title = getItemName(item, BLOCK_DEFS);
      chip.appendChild(this.createItemIcon(item));

      const num = document.createElement('span');
      num.className = 'summary-count';
      num.textContent = '0';
      chip.appendChild(num);

      this.summaryEl.appendChild(chip);
      this.summaryChips.push({ item, num });
    }
  }

  buildRecipes() {
    if (!this.listEl) return;
    this.listEl.innerHTML = '';
    this.rows = [];

    for (const recipe of CRAFTING_RECIPES) {
      const row = document.createElement('div');
      row.className = 'craft-row';

      const info = document.createElement('div');
      info.className = 'craft-info';

      const title = document.createElement('div');
      title.className = 'craft-title';
      title.textContent = recipe.title;
      info.appendChild(title);

      const formula = document.createElement('div');
      formula.className = 'craft-formula';

      const ingSpans = [];
      recipe.ingredients.forEach((ing, idx) => {
        if (idx > 0) {
          const plus = document.createElement('span');
          plus.className = 'craft-op';
          plus.textContent = '+';
          formula.appendChild(plus);
        }
        const chip = document.createElement('div');
        chip.className = 'craft-chip';
        chip.appendChild(this.createItemIcon(ing.item));

        const txt = document.createElement('span');
        txt.className = 'craft-ing-text';
        chip.appendChild(txt);
        formula.appendChild(chip);
        ingSpans.push({ ing, chip, txt });
      });

      const arrow = document.createElement('span');
      arrow.className = 'craft-op';
      arrow.textContent = '→';
      formula.appendChild(arrow);

      const outChip = document.createElement('div');
      outChip.className = 'craft-chip output';
      outChip.appendChild(this.createItemIcon(recipe.output.item));
      const outTxt = document.createElement('span');
      outTxt.textContent = `${getItemName(recipe.output.item, BLOCK_DEFS)} ×${recipe.output.count}`;
      outChip.appendChild(outTxt);
      formula.appendChild(outChip);

      info.appendChild(formula);

      if (recipe.note) {
        const note = document.createElement('div');
        note.className = 'craft-note';
        note.textContent = recipe.note;
        info.appendChild(note);
      }

      row.appendChild(info);

      const btn = document.createElement('button');
      btn.className = 'craft-btn';
      btn.textContent = 'CRAFT';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.craft(recipe);
      });
      row.appendChild(btn);

      this.listEl.appendChild(row);
      this.rows.push({ recipe, row, ingSpans, btn });
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Hotbar & Crafted Storage interactive grids                        */
  /* ------------------------------------------------------------------ */
  renderInventoryGrids() {
    if (this.hotbarGridEl) {
      this.hotbarGridEl.innerHTML = '';
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const item = this.hud.hotbarSlots[i];
        const cell = document.createElement('div');
        const isPicked = this.picked && this.picked.source === 'hotbar' && this.picked.index === i;
        cell.className =
          'inv-cell' +
          (item === null ? ' empty' : '') +
          (isPicked ? ' picked' : '') +
          (this.picked && !isPicked ? ' targetable' : '');
        cell.title = item !== null ? `${getItemName(item, BLOCK_DEFS)} (Right-click to move to storage)` : `Empty Hotbar Slot ${SLOT_KEYS[i]}`;

        const keyBadge = document.createElement('span');
        keyBadge.className = 'inv-key';
        keyBadge.textContent = SLOT_KEYS[i];
        cell.appendChild(keyBadge);

        if (item !== null) {
          cell.appendChild(this.createItemIcon(item, 32));
          if (!isTool(item)) {
            const cnt = document.createElement('span');
            cnt.className = 'inv-count';
            cnt.textContent = String(this.hud.getItemCount(item));
            cell.appendChild(cnt);
          }
        }

        cell.addEventListener('click', (e) => {
          e.stopPropagation();
          this.handleHotbarCellClick(i);
        });

        cell.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (item !== null) {
            this.hud.unequipHotbarSlot(i);
            this.picked = null;
            this.refresh();
            if (this.onInventorySwap) this.onInventorySwap();
          }
        });

        this.hotbarGridEl.appendChild(cell);
      }
    }

    if (this.storageGridEl) {
      this.storageGridEl.innerHTML = '';
      const storageItems = this.hud.getStorageItems();

      if (storageItems.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'storage-empty';
        emptyMsg.textContent = 'No extra items in storage. Crafted items overflow here when all 10 hotbar slots are full.';
        this.storageGridEl.appendChild(emptyMsg);
      } else {
        for (const entry of storageItems) {
          const isPicked = this.picked && this.picked.source === 'storage' && this.picked.item === entry.item;
          const cell = document.createElement('div');
          cell.className = 'inv-cell storage-cell' + (isPicked ? ' picked' : '');
          cell.title = `${getItemName(entry.item, BLOCK_DEFS)} — Click to equip/swap onto Hotbar`;

          cell.appendChild(this.createItemIcon(entry.item, 32));

          const name = document.createElement('span');
          name.className = 'storage-name';
          name.textContent = getItemName(entry.item, BLOCK_DEFS);
          cell.appendChild(name);

          if (!entry.infinite && !isTool(entry.item)) {
            const cnt = document.createElement('span');
            cnt.className = 'inv-count';
            cnt.textContent = String(entry.count);
            cell.appendChild(cnt);
          }

          cell.addEventListener('click', (e) => {
            e.stopPropagation();
            this.handleStorageCellClick(entry.item);
          });

          this.storageGridEl.appendChild(cell);
        }
      }
    }

    // Update hint & unequip button
    if (this.swapHintEl) {
      if (!this.picked) {
        this.swapHintEl.textContent = 'Click a Storage item or Hotbar slot to move/swap. Right-click a Hotbar slot to store.';
      } else if (this.picked.source === 'storage') {
        this.swapHintEl.textContent = `Selected ${getItemName(this.picked.item, BLOCK_DEFS)} — click any Hotbar slot (1–0) to place or swap.`;
      } else {
        const cur = this.hud.hotbarSlots[this.picked.index];
        this.swapHintEl.textContent = `Selected Slot ${SLOT_KEYS[this.picked.index]} (${getItemName(cur, BLOCK_DEFS)}) — click another Hotbar slot to swap, or Move to Storage.`;
      }
    }

    if (this.unequipBtn) {
      const canUnequip =
        this.picked &&
        this.picked.source === 'hotbar' &&
        this.hud.hotbarSlots[this.picked.index] !== null;
      this.unequipBtn.disabled = !canUnequip;
    }
  }

  handleStorageCellClick(item) {
    if (this.picked && this.picked.source === 'storage' && this.picked.item === item) {
      this.picked = null;
    } else if (this.picked && this.picked.source === 'hotbar') {
      // Swap the picked hotbar slot with this storage item
      this.hud.assignToHotbarSlot(this.picked.index, item);
      this.picked = null;
      if (this.onInventorySwap) this.onInventorySwap();
    } else {
      this.picked = { source: 'storage', item };
    }
    this.refresh();
  }

  handleHotbarCellClick(index) {
    if (!this.picked) {
      if (this.hud.hotbarSlots[index] !== null) {
        this.picked = { source: 'hotbar', index };
      }
      this.refresh();
      return;
    }

    if (this.picked.source === 'storage') {
      this.hud.assignToHotbarSlot(index, this.picked.item);
      this.picked = null;
      if (this.onInventorySwap) this.onInventorySwap();
    } else if (this.picked.source === 'hotbar') {
      if (this.picked.index === index) {
        this.picked = null;
      } else {
        this.hud.swapHotbarSlots(this.picked.index, index);
        this.picked = null;
        if (this.onInventorySwap) this.onInventorySwap();
      }
    }
    this.refresh();
  }

  /* ------------------------------------------------------------------ */
  canCraft(recipe) {
    for (const ing of recipe.ingredients) {
      if (!this.hud.hasItem(ing.item, ing.count)) return false;
    }
    return true;
  }

  craft(recipe) {
    if (!this.canCraft(recipe)) return false;
    for (const ing of recipe.ingredients) {
      this.hud.addItem(ing.item, -ing.count);
    }
    this.hud.addItem(recipe.output.item, recipe.output.count);
    this.refresh();

    const onHotbar = this.hud.hotbarSlots.includes(recipe.output.item);
    const dest = onHotbar ? '' : ' (Stored in Crafting Menu)';
    this.hud.showToast(`Crafted ${getItemName(recipe.output.item, BLOCK_DEFS)} ×${recipe.output.count}${dest}`, 1.8);
    if (this.onCraft) this.onCraft(recipe);
    return true;
  }

  refresh() {
    for (const s of this.summaryChips) {
      s.num.textContent = String(this.hud.getItemCount(s.item));
    }

    for (const r of this.rows) {
      const ok = this.canCraft(r.recipe);
      r.btn.disabled = !ok;
      r.row.classList.toggle('craftable', ok);
      for (const { ing, chip, txt } of r.ingSpans) {
        const have = this.hud.getItemCount(ing.item);
        const enough = have >= ing.count;
        chip.classList.toggle('missing', !enough);
        txt.textContent = `${getItemName(ing.item, BLOCK_DEFS)} (${have}/${ing.count})`;
      }
    }

    this.renderInventoryGrids();
  }

  open() {
    if (this.isOpen) return;
    this.isOpen = true;
    this.picked = null;
    this.refresh();
    if (this.overlayEl) this.overlayEl.classList.remove('hidden');
    if (this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    this.picked = null;
    if (this.overlayEl) this.overlayEl.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }
}
