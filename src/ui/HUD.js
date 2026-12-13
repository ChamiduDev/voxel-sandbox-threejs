import {
  TILES,
  TILE_SIZE,
  drawToolIcon,
  drawFoodIcon
} from '../world/Textures.js';
import {
  BLOCK_DEFS,
  COBBLESTONE,
  WOOD,
  PLANKS,
  WOOD_WINDOW,
  GLASS_WINDOW
} from '../world/World.js';
import {
  TOOL_PICKAXE,
  TOOL_HOE,
  ITEM_TORCH,
  ITEM_DOOR,
  isTool,
  isFood,
  isMaterialItem,
  getItemLabel
} from '../items/Items.js';

export const HOTBAR_SIZE = 10;
const SLOT_KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'];
const INFINITE_STARTER_TOOLS = new Set([TOOL_PICKAXE, TOOL_HOE]);

function createHeartSVG(state) {
  const fillLeft = state === 'empty' ? '#2c2224' : '#e03131';
  const fillRight = state === 'full' ? '#e03131' : '#2c2224';
  const shine = state === 'empty' ? 'none' : '#ff8787';

  return `
    <svg viewBox="0 0 9 9" width="18" height="18" shape-rendering="crispEdges">
      <path d="M1 1h2v1h-2zM6 1h2v1h-2zM0 2h1v3h-1zM8 2h1v3h-1zM3 2h1v1h-1zM5 2h1v1h-1zM4 3h1v1h-1zM1 5h1v1h-1zM7 5h1v1h-1zM2 6h1v1h-1zM6 6h1v1h-1zM3 7h1v1h-1zM5 7h1v1h-1zM4 8h1v1h-1z" fill="#12090a"/>
      <path d="M1 2h2v1h1v1h1v4h-1v-1h-1v-1h-1v-1h-1z" fill="${fillLeft}"/>
      <path d="M5 3h1v-1h2v3h-1v1h-1v1h-1z" fill="${fillRight}"/>
      ${shine !== 'none' ? `<rect x="2" y="2" width="1" height="1" fill="${shine}"/>` : ''}
    </svg>
  `;
}

export class HUD {
  constructor(atlasCanvas) {
    this.atlasCanvas = atlasCanvas;
    this.inventory = new Map();
    this.hotbarSlots = new Array(HOTBAR_SIZE).fill(null);
    this.selected = 0;
    this.isServerOwner = false;
    this.onSelectSlot = null;
    this.onInventoryChange = null;

    this.hotbarEl = document.getElementById('hotbar');
    this.clockEl = document.getElementById('clock');
    this.weatherEl = document.getElementById('weather');
    this.freezeTimeBtn = document.getElementById('freeze-time-btn');
    this.freezeWeatherBtn = document.getElementById('freeze-weather-btn');
    this.mineBarEl = document.getElementById('mine-bar');
    this.mineFillEl = document.getElementById('mine-fill');
    this.heartsEl = document.getElementById('hearts');
    this.hpTextEl = document.getElementById('hp-text');
    this.itemLabelEl = document.getElementById('item-label');
    this.damageVignetteEl = document.getElementById('damage-vignette');
    this.deathOverlayEl = document.getElementById('death-overlay');
    this.toastEl = document.getElementById('hud-toast');

    this.damageFlashTimer = 0;
    this.toastTimer = 0;
    this.lastHp = -1;
    this.lastMaxHp = -1;

    this.slotEls = [];
    this.buildHotbarDOM();
    this.resetToStarterKit();
  }

  /* ------------------------------------------------------------------ */
  /*  Icon rendering & Hotbar DOM                                       */
  /* ------------------------------------------------------------------ */
  drawItemIcon(canvas, item) {
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = false;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (item === null || item === undefined) return;

    if (isTool(item) || isMaterialItem(item)) {
      drawToolIcon(ctx, item, canvas.width);
    } else if (isFood(item)) {
      drawFoodIcon(ctx, item, canvas.width);
    } else if (typeof item === 'number' && BLOCK_DEFS[item]) {
      const tile = TILES[BLOCK_DEFS[item].side];
      if (tile) {
        ctx.drawImage(
          this.atlasCanvas,
          tile[0] * TILE_SIZE, tile[1] * TILE_SIZE, TILE_SIZE, TILE_SIZE,
          0, 0, canvas.width, canvas.height
        );
      }
    }
  }

  buildHotbarDOM() {
    this.hotbarEl.innerHTML = '';
    this.slotEls = [];
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const slot = document.createElement('div');
      slot.className = 'slot' + (i === 0 ? ' selected' : '');

      const key = document.createElement('span');
      key.className = 'key';
      key.textContent = SLOT_KEYS[i];
      slot.appendChild(key);

      const canvas = document.createElement('canvas');
      canvas.width = 32;
      canvas.height = 32;
      slot.appendChild(canvas);

      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = '';
      slot.appendChild(count);

      slot.addEventListener('mousedown', (e) => {
        e.stopPropagation();
        this.selectSlot(i);
      });
      slot.addEventListener('touchstart', (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.selectSlot(i);
      }, { passive: false });

      this.hotbarEl.appendChild(slot);
      this.slotEls.push({ el: slot, canvas, countEl: count });
    }
  }

  resetToStarterKit() {
    this.inventory.clear();
    this.hotbarSlots.fill(null);

    this.hotbarSlots[0] = TOOL_PICKAXE;
    this.hotbarSlots[1] = TOOL_HOE;

    this.inventory.set(ITEM_TORCH, 2);
    this.inventory.set(COBBLESTONE, 16);
    this.inventory.set(PLANKS, 16);
    this.inventory.set(WOOD, 8);
    this.inventory.set(ITEM_DOOR, 2);
    this.inventory.set(WOOD_WINDOW, 4);
    this.inventory.set(GLASS_WINDOW, 4);

    this.hotbarSlots[2] = ITEM_TORCH;
    this.hotbarSlots[3] = COBBLESTONE;
    this.hotbarSlots[4] = PLANKS;
    this.hotbarSlots[5] = WOOD;

    this.selected = 0;
    this.lastHp = -1;
    this.lastMaxHp = -1;
    this.setDead(false);
    this.updateHealth(20, 20);
    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
  }

  refreshHotbar() {
    for (let i = 0; i < HOTBAR_SIZE; i++) {
      const item = this.hotbarSlots[i];
      const ui = this.slotEls[i];
      ui.el.classList.toggle('selected', i === this.selected);
      ui.el.classList.toggle('food-slot', isFood(item));
      ui.el.classList.toggle('empty-slot', item === null);

      this.drawItemIcon(ui.canvas, item);

      if (item === null) {
        ui.countEl.textContent = '';
        ui.el.style.opacity = '0.55';
      } else if (this.isInfiniteItem(item)) {
        ui.countEl.textContent = item === ITEM_DOOR ? '∞' : '';
        ui.el.style.opacity = '1';
      } else {
        const n = this.inventory.get(item) || 0;
        ui.countEl.textContent = isTool(item) ? '' : (n > 0 ? String(n) : '');
        ui.el.style.opacity = n > 0 || i === this.selected ? '1' : '0.6';
      }
    }
    this.updateItemLabel();
  }

  updateItemLabel() {
    if (!this.itemLabelEl) return;
    const item = this.getSelectedItem();
    this.itemLabelEl.textContent = item !== null ? getItemLabel(item, BLOCK_DEFS) : 'Empty Hand';
  }

  /* ------------------------------------------------------------------ */
  /*  Slot selection & Hotbar <-> Storage move/swap                     */
  /* ------------------------------------------------------------------ */
  selectSlot(index) {
    if (index < 0 || index >= HOTBAR_SIZE) return;
    this.selected = index;
    this.refreshHotbar();
    if (this.onSelectSlot) {
      this.onSelectSlot(this.getSelectedItem());
    }
  }

  cycleSlot(dir) {
    let i = this.selected + dir;
    if (i < 0) i = HOTBAR_SIZE - 1;
    if (i >= HOTBAR_SIZE) i = 0;
    this.selectSlot(i);
  }

  assignToHotbarSlot(slotIndex, item) {
    if (slotIndex < 0 || slotIndex >= HOTBAR_SIZE) return;
    const prevSlot = this.hotbarSlots.indexOf(item);
    if (prevSlot === slotIndex) return;

    if (prevSlot !== -1) {
      // Swap two hotbar slots
      const tmp = this.hotbarSlots[slotIndex];
      this.hotbarSlots[slotIndex] = item;
      this.hotbarSlots[prevSlot] = tmp;
    } else {
      // Move item from Crafting Storage into this hotbar slot (displaced item stays safely in inventory)
      this.hotbarSlots[slotIndex] = item;
    }

    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
    if (this.onInventoryChange) this.onInventoryChange();
  }

  swapHotbarSlots(indexA, indexB) {
    if (indexA < 0 || indexA >= HOTBAR_SIZE || indexB < 0 || indexB >= HOTBAR_SIZE || indexA === indexB) return;
    const tmp = this.hotbarSlots[indexA];
    this.hotbarSlots[indexA] = this.hotbarSlots[indexB];
    this.hotbarSlots[indexB] = tmp;
    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
    if (this.onInventoryChange) this.onInventoryChange();
  }

  unequipHotbarSlot(slotIndex) {
    if (slotIndex < 0 || slotIndex >= HOTBAR_SIZE) return;
    if (this.hotbarSlots[slotIndex] === null) return;
    this.hotbarSlots[slotIndex] = null;
    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
    if (this.onInventoryChange) this.onInventoryChange();
  }

  /**
   * Returns items currently stored in the Crafting Inventory (not on the hotbar)
   */
  getStorageItems() {
    const onHotbar = new Set(this.hotbarSlots.filter((x) => x !== null));
    const list = [];

    // Include starter tools if unequipped from hotbar
    for (const tool of INFINITE_STARTER_TOOLS) {
      if (!onHotbar.has(tool)) {
        list.push({ item: tool, count: 1, infinite: true });
      }
    }

    for (const [item, count] of this.inventory) {
      if (count > 0 && !onHotbar.has(item)) {
        list.push({ item, count, infinite: false });
      }
    }
    return list;
  }

  /* ------------------------------------------------------------------ */
  /*  Inventory operations                                              */
  /* ------------------------------------------------------------------ */
  isInfiniteItem(type) {
    return INFINITE_STARTER_TOOLS.has(type);
  }

  setServerOwner(enabled) {
    this.isServerOwner = Boolean(enabled);
    if (this.isServerOwner) {
      if (!this.inventory.has(ITEM_DOOR)) {
        this.inventory.set(ITEM_DOOR, 1);
      }
      if (!this.hotbarSlots.includes(ITEM_DOOR)) {
        const emptyIdx = this.hotbarSlots.indexOf(null);
        if (emptyIdx !== -1) this.hotbarSlots[emptyIdx] = ITEM_DOOR;
      }
    }
    this.refreshHotbar();
    if (this.onInventoryChange) this.onInventoryChange();
  }

  addItem(type, amount) {
    if (this.isInfiniteItem(type)) return;

    const cur = this.inventory.get(type) || 0;
    const next = Math.max(0, Math.min(999, cur + amount));
    if (next > 0) {
      this.inventory.set(type, next);
      // Place into first available hotbar slot if not already on hotbar
      if (!this.hotbarSlots.includes(type)) {
        const emptyIdx = this.hotbarSlots.indexOf(null);
        if (emptyIdx !== -1) {
          this.hotbarSlots[emptyIdx] = type;
        }
      }
    } else {
      this.inventory.delete(type);
      const idx = this.hotbarSlots.indexOf(type);
      if (idx !== -1) {
        this.hotbarSlots[idx] = null;
      }
    }

    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
    if (this.onInventoryChange) this.onInventoryChange();
  }

  getItemCount(type) {
    if (this.isInfiniteItem(type)) return 1;
    return this.inventory.get(type) || 0;
  }

  hasItem(type, amount = 1) {
    if (this.isInfiniteItem(type)) return true;
    return (this.inventory.get(type) || 0) >= amount;
  }

  getSelectedItem() {
    return this.hotbarSlots[this.selected] ?? null;
  }

  getSelectedBlock() {
    const item = this.getSelectedItem();
    return typeof item === 'number' ? item : null;
  }

  /* ------------------------------------------------------------------ */
  /*  Save / Load serialization                                         */
  /* ------------------------------------------------------------------ */
  exportInventory() {
    const entries = [];
    for (const [k, v] of this.inventory) {
      if (v > 0) entries.push([k, v]);
    }
    return {
      entries,
      hotbarSlots: this.hotbarSlots.slice(),
      selected: this.selected
    };
  }

  importInventory(data) {
    if (!data) return;
    this.inventory.clear();
    if (Array.isArray(data.entries)) {
      for (const entry of data.entries) {
        if (!Array.isArray(entry) || entry.length < 2) continue;
        const [rawKey, count] = entry;
        if (typeof count !== 'number' || count <= 0) continue;
        const key = typeof rawKey === 'number' ? rawKey : String(rawKey);
        this.inventory.set(key, Math.min(999, Math.floor(count)));
      }
    }

    if (Array.isArray(data.hotbarSlots) && data.hotbarSlots.length === HOTBAR_SIZE) {
      for (let i = 0; i < HOTBAR_SIZE; i++) {
        const val = data.hotbarSlots[i];
        if (val === null || val === undefined) {
          this.hotbarSlots[i] = null;
        } else if (this.isInfiniteItem(val) || this.hasItem(val)) {
          this.hotbarSlots[i] = val;
        } else {
          this.hotbarSlots[i] = null;
        }
      }
    } else {
      // Backwards-compatible fallback for older saves without hotbarSlots
      this.hotbarSlots.fill(null);
      this.hotbarSlots[0] = TOOL_PICKAXE;
      this.hotbarSlots[1] = TOOL_HOE;
      let idx = 2;
      for (const [key, count] of this.inventory) {
        if (count > 0 && idx < HOTBAR_SIZE) {
          this.hotbarSlots[idx++] = key;
        }
      }
    }

    if (typeof data.selected === 'number') {
      this.selected = Math.max(0, Math.min(HOTBAR_SIZE - 1, data.selected));
    }
    if (this.isServerOwner) {
      if (!this.inventory.has(ITEM_DOOR)) this.inventory.set(ITEM_DOOR, 1);
      if (!this.hotbarSlots.includes(ITEM_DOOR)) {
        const emptyIdx = this.hotbarSlots.indexOf(null);
        if (emptyIdx !== -1) this.hotbarSlots[emptyIdx] = ITEM_DOOR;
      }
    }
    this.refreshHotbar();
    if (this.onSelectSlot) this.onSelectSlot(this.getSelectedItem());
  }

  /* ------------------------------------------------------------------ */
  /*  Health, Freeze indicators, Damage / Heal & Toast                  */
  /* ------------------------------------------------------------------ */
  updateHealth(hp, maxHp) {
    if (hp === this.lastHp && maxHp === this.lastMaxHp) return;
    this.lastHp = hp;
    this.lastMaxHp = maxHp;

    if (this.heartsEl) {
      const totalHearts = Math.ceil(maxHp / 2);
      let html = '';
      for (let i = 0; i < totalHearts; i++) {
        const threshold = (i + 1) * 2;
        const state = hp >= threshold ? 'full' : hp === threshold - 1 ? 'half' : 'empty';
        html += `<span class="heart">${createHeartSVG(state)}</span>`;
      }
      this.heartsEl.innerHTML = html;
    }

    if (this.hpTextEl) {
      this.hpTextEl.textContent = `${Math.ceil(hp)}/${maxHp}`;
    }
  }

  updateFreezeIndicators(timeFrozen, weatherFrozen) {
    if (this.freezeTimeBtn) {
      this.freezeTimeBtn.classList.toggle('frozen', timeFrozen);
      this.freezeTimeBtn.textContent = timeFrozen ? '[G] Time: FROZEN' : '[G] Time: Live';
    }
    if (this.freezeWeatherBtn) {
      this.freezeWeatherBtn.classList.toggle('frozen', weatherFrozen);
      this.freezeWeatherBtn.textContent = weatherFrozen ? '[H] Weather: FROZEN' : '[H] Weather: Live';
    }
    if (this.clockEl) this.clockEl.classList.toggle('frozen', timeFrozen);
    if (this.weatherEl) this.weatherEl.classList.toggle('frozen', weatherFrozen);
  }

  triggerDamageFlash() {
    this.damageFlashTimer = 0.35;
    if (this.damageVignetteEl) {
      this.damageVignetteEl.style.opacity = '0.85';
    }
    if (this.heartsEl) {
      this.heartsEl.classList.remove('hurt', 'heal');
      void this.heartsEl.offsetWidth;
      this.heartsEl.classList.add('hurt');
    }
  }

  triggerHealFlash() {
    if (this.heartsEl) {
      this.heartsEl.classList.remove('hurt', 'heal');
      void this.heartsEl.offsetWidth;
      this.heartsEl.classList.add('heal');
    }
  }

  showToast(message, duration = 2.0) {
    if (!this.toastEl) return;
    this.toastEl.textContent = message;
    this.toastEl.classList.add('visible');
    this.toastTimer = duration;
  }

  setDead(isDead) {
    if (this.deathOverlayEl) {
      this.deathOverlayEl.classList.toggle('hidden', !isDead);
    }
  }

  /* ------------------------------------------------------------------ */
  setMiningProgress(p) {
    if (p <= 0.001) {
      this.mineBarEl.style.opacity = '0';
      this.mineFillEl.style.width = '0%';
      return;
    }
    this.mineBarEl.style.opacity = '1';
    this.mineFillEl.style.width = `${Math.round(p * 100)}%`;
  }

  /* ------------------------------------------------------------------ */
  update(dt, timeOfDay, weatherName, timeFrozen = false, weatherFrozen = false) {
    const totalMinutes = Math.floor(timeOfDay * 24 * 60);
    const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
    const mm = String(totalMinutes % 60).padStart(2, '0');
    this.clockEl.textContent = timeFrozen ? `❄ ${hh}:${mm}` : `${hh}:${mm}`;
    this.weatherEl.textContent = weatherFrozen ? `❄ ${weatherName}` : weatherName;

    if (this.damageFlashTimer > 0) {
      this.damageFlashTimer = Math.max(0, this.damageFlashTimer - dt);
      if (this.damageVignetteEl) {
        this.damageVignetteEl.style.opacity = String((this.damageFlashTimer / 0.35) * 0.85);
      }
    }

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0 && this.toastEl) {
        this.toastEl.classList.remove('visible');
      }
    }
  }
}
