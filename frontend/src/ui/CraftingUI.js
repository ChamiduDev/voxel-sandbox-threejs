import { TILES, TILE_SIZE, drawFoodIcon, drawToolIcon } from '../world/Textures.js';
import {
  BLOCK_DEFS,
  BRICKS,
  GLOWSTONE,
  REDSTONE_WIRE,
  TNT
} from '../world/World.js';
import {
  CRAFTING_RECIPES,
  TOOL_STONE_PICKAXE,
  FOOD_COOKED_MEAT,
  ITEM_TORCH,
  isFood,
  isTool,
  isMaterialItem,
  getItemName
} from '../items/Items.js';

const CRAFT_CATEGORIES = [
  { id: 'all', title: 'All Recipes', icon: BRICKS },
  { id: 'building', title: 'Building', icon: BRICKS },
  { id: 'tools', title: 'Tools', icon: TOOL_STONE_PICKAXE },
  { id: 'lighting', title: 'Lighting & Doors', icon: ITEM_TORCH || GLOWSTONE },
  { id: 'logic', title: 'TNT & Redstone', icon: TNT || REDSTONE_WIRE },
  { id: 'food', title: 'Food', icon: FOOD_COOKED_MEAT }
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
    this.selectedRecipe = CRAFTING_RECIPES[0] || null;

    this.overlayEl = document.getElementById('crafting-overlay');
    this.titleEl = document.querySelector('#crafting-header h2');
    this.tabsEl = document.getElementById('crafting-tabs');
    this.gridEl = document.getElementById('crafting-grid');
    this.detailEl = document.getElementById('crafting-detail');
    this.closeBtn = document.getElementById('crafting-close');

    this.slotItems = [];
    this.buildTabs();
    this.buildRecipes();

    if (this.closeBtn) {
      this.closeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.close();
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

  buildTabs() {
    if (!this.tabsEl) return;
    this.tabsEl.innerHTML = '';
    for (const cat of CRAFT_CATEGORIES) {
      const btn = document.createElement('button');
      btn.className = 'cat-tab' + (cat.id === this.activeCategory ? ' active' : '');
      btn.title = cat.title;
      btn.dataset.cat = cat.id;
      if (cat.id === 'all') {
        btn.textContent = '★';
      } else {
        btn.appendChild(this.createItemIcon(cat.icon, 20));
      }
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.activeCategory = cat.id;
        this.refresh();
      });
      this.tabsEl.appendChild(btn);
    }
  }

  buildRecipes() {
    if (!this.gridEl) return;
    this.gridEl.innerHTML = '';
    this.slotItems = [];

    for (const recipe of CRAFTING_RECIPES) {
      const slot = document.createElement('div');
      slot.className = 'craft-slot';
      slot.title = getItemName(recipe.output.item, BLOCK_DEFS);
      slot.appendChild(this.createItemIcon(recipe.output.item, 34));

      if (recipe.output.count > 1) {
        const qty = document.createElement('span');
        qty.className = 'craft-slot-qty';
        qty.textContent = String(recipe.output.count);
        slot.appendChild(qty);
      }

      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        if (e.shiftKey) {
          this.selectedRecipe = recipe;
          this.craft(recipe, 5);
          return;
        }
        if (this.selectedRecipe === recipe && this.canCraft(recipe)) {
          this.craft(recipe, 1);
        } else {
          this.selectedRecipe = recipe;
          this.refresh();
        }
      });

      this.gridEl.appendChild(slot);
      this.slotItems.push({ recipe, slot });
    }
  }

  canCraft(recipe) {
    if (!recipe) return false;
    if (!this.tableMode && recipe.requiresTable) return false;
    for (const ing of recipe.ingredients) {
      if (!this.hud.hasItem(ing.item, ing.count)) return false;
    }
    return true;
  }

  maxCraftCount(recipe) {
    if (!recipe) return 0;
    let maxCount = Infinity;
    for (const ing of recipe.ingredients) {
      if (this.hud.isInfiniteItem(ing.item)) continue;
      const have = this.hud.getItemCount(ing.item);
      maxCount = Math.min(maxCount, Math.floor(have / ing.count));
    }
    return Number.isFinite(maxCount) ? maxCount : 99;
  }

  craft(recipe, times = 1) {
    if (!this.tableMode && recipe.requiresTable) return false;
    const possible = Math.min(times, this.maxCraftCount(recipe));
    if (possible <= 0) return false;
    for (const ing of recipe.ingredients) {
      this.hud.addItem(ing.item, -(ing.count * possible));
    }
    const totalOut = recipe.output.count * possible;
    this.hud.addItem(recipe.output.item, totalOut);
    this.refresh();

    this.hud.showToast(`Crafted ${getItemName(recipe.output.item, BLOCK_DEFS)} ×${totalOut}`, 1.6);
    if (this.onCraft) this.onCraft(recipe);
    return true;
  }

  renderDetail() {
    if (!this.detailEl) return;
    const recipe = this.selectedRecipe;
    if (!recipe) {
      this.detailEl.innerHTML = '<div class="detail-note">Select an icon to inspect recipe.</div>';
      return;
    }

    this.detailEl.innerHTML = '';
    const head = document.createElement('div');
    head.className = 'detail-head';
    head.appendChild(this.createItemIcon(recipe.output.item, 32));
    const title = document.createElement('div');
    title.className = 'detail-title';
    title.textContent = `${getItemName(recipe.output.item, BLOCK_DEFS)} ×${recipe.output.count}`;
    head.appendChild(title);
    this.detailEl.appendChild(head);

    const ingsWrap = document.createElement('div');
    ingsWrap.className = 'detail-ings';
    for (const ing of recipe.ingredients) {
      const isInf = this.hud.isInfiniteItem(ing.item);
      const have = this.hud.getItemCount(ing.item);
      const enough = isInf || have >= ing.count;
      const box = document.createElement('div');
      box.className = 'detail-ing-slot' + (enough ? '' : ' missing');
      box.title = `${getItemName(ing.item, BLOCK_DEFS)} (${isInf ? '∞' : have}/${ing.count})`;
      box.appendChild(this.createItemIcon(ing.item, 26));
      const cnt = document.createElement('span');
      cnt.className = 'detail-ing-count';
      cnt.textContent = `${isInf ? '∞' : have}/${ing.count}`;
      box.appendChild(cnt);
      ingsWrap.appendChild(box);
    }
    this.detailEl.appendChild(ingsWrap);

    const note = document.createElement('div');
    note.className = 'detail-note';
    note.textContent = (!this.tableMode && recipe.requiresTable)
      ? 'Requires Crafting Table [E]'
      : (recipe.note || '');
    this.detailEl.appendChild(note);

    const actions = document.createElement('div');
    actions.className = 'craft-actions';
    const ok = this.canCraft(recipe);
    const maxC = this.maxCraftCount(recipe);

    const btn1 = document.createElement('button');
    btn1.className = 'craft-btn';
    btn1.textContent = 'CRAFT';
    btn1.disabled = !ok;
    btn1.addEventListener('click', (e) => {
      e.stopPropagation();
      this.craft(recipe, 1);
    });

    const btn5 = document.createElement('button');
    btn5.className = 'craft-btn';
    btn5.textContent = maxC >= 2 && maxC < 5 ? `×${maxC}` : '×5';
    btn5.disabled = !ok || maxC < 2;
    btn5.addEventListener('click', (e) => {
      e.stopPropagation();
      this.craft(recipe, 5);
    });

    actions.append(btn1, btn5);
    this.detailEl.appendChild(actions);
  }

  refresh() {
    if (this.tabsEl) {
      for (const btn of this.tabsEl.querySelectorAll('.cat-tab')) {
        btn.classList.toggle('active', btn.dataset.cat === this.activeCategory);
      }
    }

    for (const item of this.slotItems) {
      const modeAllowed = this.tableMode || !item.recipe.requiresTable;
      const matches = this.activeCategory === 'all' || item.recipe.category === this.activeCategory;
      item.slot.style.display = matches ? '' : 'none';
      item.slot.classList.toggle('locked', !modeAllowed);
      item.slot.classList.toggle('craftable', this.canCraft(item.recipe));
      item.slot.classList.toggle('selected', this.selectedRecipe === item.recipe);
    }

    this.renderDetail();
  }

  open(tableMode = false) {
    if (this.isOpen && this.tableMode === Boolean(tableMode)) return;
    this.isOpen = true;
    this.tableMode = Boolean(tableMode);
    if (this.titleEl) {
      this.titleEl.textContent = this.tableMode ? 'CRAFTING TABLE' : 'CRAFTING';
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
