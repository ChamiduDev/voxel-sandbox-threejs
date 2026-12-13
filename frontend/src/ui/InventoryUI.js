import { TILES, TILE_SIZE, drawFoodIcon, drawToolIcon } from '../world/Textures.js';
import { BLOCK_DEFS } from '../world/World.js';
import {
  isFood,
  isTool,
  isMaterialItem,
  getItemName,
  getItemCategory
} from '../items/Items.js';
import { HOTBAR_SIZE } from './HUD.js';

const SLOT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];

const INVENTORY_CATEGORIES = [
  { id: 'all', label: 'All' },
  { id: 'tools', label: 'Tools' },
  { id: 'blocks', label: 'Blocks' },
  { id: 'lighting', label: 'Light & Doors' },
  { id: 'food', label: 'Food' },
  { id: 'materials', label: 'Materials' }
];

export class InventoryUI {
  constructor({ hud, atlasCanvas, onOpenChange, onInventorySwap, onDropItem }) {
    this.hud = hud;
    this.atlasCanvas = atlasCanvas;
    this.onOpenChange = onOpenChange || null;
    this.onInventorySwap = onInventorySwap || null;
    this.onDropItem = onDropItem || null;

    this.isOpen = false;
    this.activeCategory = 'all';
    this.picked = null; // null | { source: 'storage', item } | { source: 'hotbar', index }

    this.overlayEl = document.getElementById('inventory-overlay');
    this.tabsEl = document.getElementById('inventory-tabs');
    this.hotbarGridEl = document.getElementById('inventory-hotbar-grid');
    this.storageGridEl = document.getElementById('inventory-storage-grid');
    this.swapHintEl = document.getElementById('inventory-swap-hint');
    this.unequipBtn = document.getElementById('inventory-unequip-btn');
    this.dropOneBtn = document.getElementById('inventory-drop-one-btn');
    this.dropAllBtn = document.getElementById('inventory-drop-all-btn');
    this.closeBtn = document.getElementById('inventory-close');

    this.buildTabs();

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

    if (this.dropOneBtn) {
      this.dropOneBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.dropPicked(1);
      });
    }

    if (this.dropAllBtn) {
      this.dropAllBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.dropPicked('all');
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
    for (const cat of INVENTORY_CATEGORIES) {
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

  getPickedItemInfo() {
    if (!this.picked) return null;
    const item =
      this.picked.source === 'storage'
        ? this.picked.item
        : this.hud.hotbarSlots[this.picked.index];
    if (item === null || item === undefined) return null;
    const infinite = this.hud.isInfiniteItem(item);
    const count = this.hud.getItemCount(item);
    return { item, infinite, count };
  }

  dropPicked(amountMode) {
    const info = this.getPickedItemInfo();
    if (!info || info.infinite || info.count <= 0) return;
    const dropCount = amountMode === 'all' ? info.count : 1;
    if (this.onDropItem) {
      this.onDropItem(info.item, dropCount);
    }
    if (this.hud.getItemCount(info.item) <= 0) {
      this.picked = null;
    }
    this.refresh();
  }

  refresh() {
    if (this.tabsEl) {
      for (const btn of this.tabsEl.querySelectorAll('.cat-tab')) {
        btn.classList.toggle('active', btn.dataset.cat === this.activeCategory);
      }
    }

    if (this.hotbarGridEl) {
      this.hotbarGridEl.innerHTML = '';
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const item = this.hud.hotbarSlots[i];
        const cell = document.createElement('div');
        const isPicked = this.picked && this.picked.source === 'hotbar' && this.picked.index === i;
        const matchesCat =
          item === null ||
          this.activeCategory === 'all' ||
          getItemCategory(item) === this.activeCategory;
        cell.className =
          'inv-cell' +
          (item === null ? ' empty' : '') +
          (isPicked ? ' picked' : '') +
          (this.picked && !isPicked ? ' targetable' : '') +
          (!matchesCat ? ' dimmed' : '');
        cell.title = item !== null ? `${getItemName(item, BLOCK_DEFS)} (Right-click to move to Backpack)` : `Empty Hotbar Slot ${SLOT_KEYS[i]}`;

        const keyBadge = document.createElement('span');
        keyBadge.className = 'inv-key';
        keyBadge.textContent = SLOT_KEYS[i];
        cell.appendChild(keyBadge);

        if (item !== null) {
          cell.appendChild(this.createItemIcon(item, 32));
          if (!isTool(item)) {
            const cnt = document.createElement('span');
            cnt.className = 'inv-count';
            cnt.textContent = this.hud.isInfiniteItem(item) ? '∞' : String(this.hud.getItemCount(item));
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
      const allStorage = this.hud.getStorageItems();
      const filtered =
        this.activeCategory === 'all'
          ? allStorage
          : allStorage.filter((entry) => getItemCategory(entry.item) === this.activeCategory);

      if (filtered.length === 0) {
        const emptyMsg = document.createElement('div');
        emptyMsg.className = 'storage-empty';
        emptyMsg.textContent =
          this.activeCategory === 'all'
            ? 'Backpack is empty. Right-click a Hotbar slot to store items here.'
            : 'No items in this category.';
        this.storageGridEl.appendChild(emptyMsg);
      } else {
        for (const entry of filtered) {
          const isPicked = this.picked && this.picked.source === 'storage' && this.picked.item === entry.item;
          const cell = document.createElement('div');
          cell.className = 'inv-cell storage-cell' + (isPicked ? ' picked' : '');
          cell.title = `${getItemName(entry.item, BLOCK_DEFS)} — Click to select/equip onto Hotbar`;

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

    const pickedInfo = this.getPickedItemInfo();
    if (this.swapHintEl) {
      if (!this.picked) {
        this.swapHintEl.textContent = 'Select any item to equip onto Hotbar or drop on the ground for other players.';
      } else if (this.picked.source === 'storage') {
        this.swapHintEl.textContent = `Selected ${getItemName(this.picked.item, BLOCK_DEFS)} — click a Hotbar slot (1–0) to equip, or Drop.`;
      } else {
        const cur = this.hud.hotbarSlots[this.picked.index];
        this.swapHintEl.textContent = `Selected Slot ${SLOT_KEYS[this.picked.index]} (${getItemName(cur, BLOCK_DEFS)}) — swap, Move to Backpack, or Drop.`;
      }
    }

    if (this.unequipBtn) {
      const canUnequip =
        this.picked &&
        this.picked.source === 'hotbar' &&
        this.hud.hotbarSlots[this.picked.index] !== null;
      this.unequipBtn.disabled = !canUnequip;
    }

    const canDrop = Boolean(pickedInfo && !pickedInfo.infinite && pickedInfo.count > 0);
    if (this.dropOneBtn) this.dropOneBtn.disabled = !canDrop;
    if (this.dropAllBtn) this.dropAllBtn.disabled = !canDrop;
  }

  handleStorageCellClick(item) {
    if (this.picked && this.picked.source === 'storage' && this.picked.item === item) {
      this.picked = null;
    } else if (this.picked && this.picked.source === 'hotbar') {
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
