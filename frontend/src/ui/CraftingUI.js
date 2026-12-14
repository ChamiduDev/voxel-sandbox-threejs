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

const SUMMARY_ITEMS = [WOOD, PLANKS, ITEM_STICK, COAL_ORE, COBBLESTONE, ITEM_TORCH, FOOD_RAW_MEAT];

const CRAFT_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'lighting', label: 'Light & Doors' },
  { id: 'tools', label: 'Tools' },
  { id: 'building', label: 'Building' },
  { id: 'food', label: 'Food' }
];

export class CraftingUI {
  constructor({ hud, atlasCanvas, onOpenChange, onCraft }) {
    this.hud = hud;
    this.atlasCanvas = atlasCanvas;
    this.onOpenChange = onOpenChange || null;
    this.onCraft = onCraft || null;

    this.isOpen = false;
    this.tableMode = false;
    this.activeCategory = 'all';

    this.overlayEl = document.getElementById('crafting-overlay');
    this.titleEl = document.querySelector('#crafting-header h2');
    this.summaryEl = document.getElementById('crafting-summary');
    this.tabsEl = document.getElementById('crafting-tabs');
    this.quickTorchBtn = document.getElementById('quick-torch-btn');
    this.quickTorchHint = document.getElementById('quick-torch-hint');
    this.listEl = document.getElementById('crafting-list');
    this.closeBtn = document.getElementById('crafting-close');

    this.rows = [];
    this.summaryChips = [];
    this.buildSummary();
    this.buildTabs();
    this.buildRecipes();

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
      });
    }

    if (this.quickTorchBtn) {
      this.quickTorchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.quickCraftTorch();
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

  buildTabs() {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = '';
    for (const cat of CRAFT_CATEGORIES) {
      const btn = document.createElement('button');
      btn.className = 'cat-tab' + (cat.id === this.activeCategory ? ' active' : '');
      btn.textContent = cat.label;
      btn.dataset.cat = cat.id;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeCategory = cat.id;
        this.refresh();
      });
      this.tabsEl.appendChild(btn);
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
      title.textContent = recipe.requiresTable ? `${recipe.title} [Table]` : recipe.title;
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

      const actions = document.createElement('div');
      actions.className = 'craft-actions';

      const btn = document.createElement('button');
      btn.className = 'craft-btn';
      btn.textContent = 'CRAFT';
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.craft(recipe, 1);
      });
      actions.appendChild(btn);

      const btnMax = document.createElement('button');
      btnMax.className = 'craft-btn secondary';
      btnMax.textContent = '×5';
      btnMax.title = 'Craft up to 5 times';
      btnMax.addEventListener('click', (e) => {
        e.stopPropagation();
        this.craft(recipe, 5);
      });
      actions.appendChild(btnMax);

      row.appendChild(actions);

      this.listEl.appendChild(row);
      this.rows.push({ recipe, row, ingSpans, btn, btnMax });
    }
  }

  canCraft(recipe) {
    for (const ing of recipe.ingredients) {
      if (!this.hud.hasItem(ing.item, ing.count)) return false;
    }
    return true;
  }

  maxCraftCount(recipe) {
    let maxCount = Infinity;
    for (const ing of recipe.ingredients) {
      if (this.hud.isInfiniteItem(ing.item)) continue;
      const have = this.hud.getItemCount(ing.item);
      maxCount = Math.min(maxCount, Math.floor(have / ing.count));
    }
    return Number.isFinite(maxCount) ? maxCount : 99;
  }

  craft(recipe, times = 1) {
    const possible = Math.min(times, this.maxCraftCount(recipe));
    if (possible <= 0) return false;
    for (const ing of recipe.ingredients) {
      this.hud.addItem(ing.item, -(ing.count * possible));
    }
    const totalOut = recipe.output.count * possible;
    this.hud.addItem(recipe.output.item, totalOut);
    this.refresh();

    this.hud.showToast(`Crafted ${getItemName(recipe.output.item, BLOCK_DEFS)} ×${totalOut}`, 1.8);
    if (this.onCraft) this.onCraft(recipe);
    return true;
  }

  quickCraftTorch() {
    const coalRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_torches');
    const woodRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_torches_wood');
    if (coalRecipe && this.canCraft(coalRecipe)) {
      return this.craft(coalRecipe, 1);
    }
    if (woodRecipe && this.canCraft(woodRecipe)) {
      return this.craft(woodRecipe, 1);
    }
    const stickRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_sticks');
    if (
      stickRecipe &&
      this.canCraft(stickRecipe) &&
      (this.hud.hasItem(COAL_ORE, 1) || this.hud.hasItem(WOOD, 1))
    ) {
      this.craft(stickRecipe, 1);
      if (coalRecipe && this.canCraft(coalRecipe)) return this.craft(coalRecipe, 1);
      if (woodRecipe && this.canCraft(woodRecipe)) return this.craft(woodRecipe, 1);
    }
    return false;
  }

  refresh() {
    for (const s of this.summaryChips) {
      s.num.textContent = this.hud.isInfiniteItem(s.item) ? '∞' : String(this.hud.getItemCount(s.item));
    }

    if (this.tabsEl) {
      for (const btn of this.tabsEl.querySelectorAll('.cat-tab')) {
        btn.classList.toggle('active', btn.dataset.cat === this.activeCategory);
      }
    }

    if (this.quickTorchBtn) {
      const coalRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_torches');
      const woodRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_torches_wood');
      const stickRecipe = CRAFTING_RECIPES.find((r) => r.id === 'craft_sticks');
      const canCoal = coalRecipe && this.canCraft(coalRecipe);
      const canWood = woodRecipe && this.canCraft(woodRecipe);
      const canAutoStick =
        stickRecipe &&
        this.canCraft(stickRecipe) &&
        (this.hud.hasItem(COAL_ORE, 1) || this.hud.hasItem(WOOD, 1));
      const canQuick = Boolean(canCoal || canWood || canAutoStick);
      this.quickTorchBtn.disabled = !canQuick;
      if (this.quickTorchHint) {
        if (canCoal) this.quickTorchHint.textContent = 'Uses 1 Stick + 1 Coal → 4 Torches';
        else if (canWood) this.quickTorchHint.textContent = 'Uses 1 Stick + 1 Wood → 2 Torches';
        else if (canAutoStick) this.quickTorchHint.textContent = 'Auto-crafts Sticks + Wood/Coal → Torches';
        else this.quickTorchHint.textContent = 'Needs Stick (or 2 Planks) + Wood or Coal';
      }
    }

    for (const r of this.rows) {
      const modeAllowed = this.tableMode || !r.recipe.requiresTable;
      const matches = modeAllowed && (this.activeCategory === 'all' || r.recipe.category === this.activeCategory);
      r.row.style.display = matches ? '' : 'none';
      const ok = this.canCraft(r.recipe);
      const maxC = this.maxCraftCount(r.recipe);
      r.btn.disabled = !ok;
      if (r.btnMax) {
        r.btnMax.disabled = maxC < 2;
        r.btnMax.textContent = maxC >= 2 && maxC < 5 ? `×${maxC}` : '×5';
      }
      r.row.classList.toggle('craftable', ok);
      for (const { ing, chip, txt } of r.ingSpans) {
        const isInf = this.hud.isInfiniteItem(ing.item);
        const have = this.hud.getItemCount(ing.item);
        const enough = isInf || have >= ing.count;
        chip.classList.toggle('missing', !enough);
        txt.textContent = `${getItemName(ing.item, BLOCK_DEFS)} (${isInf ? '∞' : have}/${ing.count})`;
      }
    }
  }

  open(tableMode = false) {
    if (this.isOpen && this.tableMode === Boolean(tableMode)) return;
    this.isOpen = true;
    this.tableMode = Boolean(tableMode);
    if (this.titleEl) {
      this.titleEl.textContent = this.tableMode ? 'CRAFTING TABLE' : 'HAND CRAFTING';
    }
    if (this.closeBtn) {
      this.closeBtn.textContent = this.tableMode ? 'CLOSE (ESC)' : 'CLOSE (C)';
    }
    this.refresh();
    if (this.overlayEl) this.overlayEl.classList.remove('hidden');
    if (this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    if (!this.isOpen) return;
    this.isOpen = false;
    if (this.overlayEl) this.overlayEl.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }
}
