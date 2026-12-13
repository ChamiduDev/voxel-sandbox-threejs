import { MANSION_ORIGIN } from '../world/World.js';

/**
 * Offline Admin & God Mode Panel (F8) — all admin controls directly accessible in single-player.
 */
export class AdminUI {
  constructor({ root, player, world, environment, hud, onOpenChange, onStateChange }) {
    this.root = root;
    this.player = player;
    this.world = world;
    this.environment = environment;
    this.hud = hud;
    this.onOpenChange = onOpenChange;
    this.onStateChange = onStateChange;
    this.isOpen = false;
  }

  toggle() {
    if (this.isOpen) this.close();
    else this.open();
  }

  open() {
    this.isOpen = true;
    this.root.classList.remove('hidden');
    this.render();
    if (this.onOpenChange) this.onOpenChange(true);
  }

  close() {
    this.isOpen = false;
    this.root.classList.add('hidden');
    if (this.onOpenChange) this.onOpenChange(false);
  }

  render() {
    const px = this.player.position.x.toFixed(1);
    const py = this.player.position.y.toFixed(1);
    const pz = this.player.position.z.toFixed(1);

    this.root.innerHTML = `
      <div style="
        width: 440px; max-width: 94vw; padding: 18px 20px;
        background: rgba(10, 16, 26, 0.94); border: 2px solid rgba(251, 191, 36, 0.55);
        border-radius: 6px; color: #e2e8f0; font-size: 13px; text-align: left;
      ">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:12px;">
          <strong style="color:#fde047; letter-spacing:1px;">ADMIN &amp; GOD MODE MENU (F8)</strong>
          <button id="iga-close" class="hud-btn" style="padding:3px 9px;">CLOSE</button>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:10px;">
          <button id="iga-god" class="hud-btn" style="border-color:${this.player.godMode ? '#4ade80' : 'rgba(255,255,255,0.24)'}">
            God Mode: ${this.player.godMode ? 'ON' : 'OFF'}
          </button>
          <button id="iga-immune" class="hud-btn" style="border-color:${this.player.immuneMode ? '#60a5fa' : 'rgba(255,255,255,0.24)'}">
            Immune: ${this.player.immuneMode ? 'ON' : 'OFF'}
          </button>
        </div>

        <div style="display:grid; grid-template-columns:1fr 1fr; gap:8px; margin-bottom:12px;">
          <button id="iga-heal" class="hud-btn" style="border-color:#4ade80; color:#bbf7d0;">
            FULL HEAL
          </button>
          <button id="iga-clear-inv" class="hud-btn" style="border-color:#f87171; color:#fecaca;">
            EMPTY INVENTORY
          </button>
        </div>

        <div style="border-top:1px solid rgba(255,255,255,0.14); padding-top:10px; margin-bottom:12px;">
          <div style="font-size:11px; color:#94a3b8; margin-bottom:6px;">WORLD TIME &amp; WEATHER</div>
          <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px;">
            <button id="iga-skip-time" class="hud-btn">Advance Time</button>
            <button id="iga-freeze-time" class="hud-btn ${this.environment.timeFrozen ? 'frozen' : ''}">
              Time: ${this.environment.timeFrozen ? 'Frozen' : 'Live'}
            </button>
            <button id="iga-cycle-weather" class="hud-btn">Cycle Weather</button>
            <button id="iga-freeze-weather" class="hud-btn ${this.environment.weatherFrozen ? 'frozen' : ''}">
              Weather: ${this.environment.weatherFrozen ? 'Frozen' : 'Live'}
            </button>
          </div>
        </div>

        <div style="border-top:1px solid rgba(255,255,255,0.14); padding-top:10px;">
          <div style="font-size:11px; color:#94a3b8; margin-bottom:6px;">TELEPORT TO LOCATION (X / Y / Z)</div>
          <div style="display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-bottom:8px;">
            <input id="iga-x" type="number" step="0.5" value="${px}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <input id="iga-y" type="number" step="0.5" value="${py}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
            <input id="iga-z" type="number" step="0.5" value="${pz}" style="padding:5px 6px; background:#0f172a; border:1px solid #475569; color:#fff; font-family:inherit;" />
          </div>
          <button id="iga-tp-loc" class="hud-btn" style="width:100%; margin-bottom:6px;">TELEPORT TO LOCATION</button>
          <button id="iga-tp-mansion" class="hud-btn" style="width:100%; border-color:#fde047; color:#fef08a;">TELEPORT TO MANSION (X:${MANSION_ORIGIN.x + 7}, Z:${MANSION_ORIGIN.z - 2})</button>
        </div>
      </div>
    `;

    this.root.querySelector('#iga-close').addEventListener('click', () => this.close());
    this.root.querySelector('#iga-god').addEventListener('click', () => {
      const enabled = this.player.toggleGodMode();
      this.hud.showToast(enabled ? 'God Mode ON (Fly + Invulnerable)' : 'God Mode OFF', 1.5);
      this.render();
    });
    this.root.querySelector('#iga-immune').addEventListener('click', () => {
      const enabled = this.player.toggleImmuneMode();
      this.hud.showToast(enabled ? 'Immune Mode ON' : 'Immune Mode OFF', 1.5);
      this.render();
    });
    this.root.querySelector('#iga-heal').addEventListener('click', () => {
      this.player.heal(this.player.maxHp);
      this.hud.showToast('Health restored!', 1.4);
    });
    this.root.querySelector('#iga-clear-inv').addEventListener('click', () => {
      this.hud.importInventory({ entries: [], hotbarSlots: new Array(10).fill(null), selectedSlot: 0 });
      this.player.setHeldItem(null);
      this.hud.showToast('Inventory emptied', 1.4);
      if (this.onStateChange) this.onStateChange();
    });

    this.root.querySelector('#iga-skip-time').addEventListener('click', () => {
      this.environment.fastForward();
      if (this.onStateChange) this.onStateChange();
    });
    this.root.querySelector('#iga-freeze-time').addEventListener('click', () => {
      const frozen = this.environment.toggleTimeFreeze();
      this.hud.updateFreezeIndicators(this.environment.timeFrozen, this.environment.weatherFrozen);
      this.hud.showToast(frozen ? 'Time Frozen' : 'Time Unfrozen', 1.4);
      if (this.onStateChange) this.onStateChange();
      this.render();
    });
    this.root.querySelector('#iga-cycle-weather').addEventListener('click', () => {
      this.environment.cycleWeather();
      if (this.onStateChange) this.onStateChange();
    });
    this.root.querySelector('#iga-freeze-weather').addEventListener('click', () => {
      const frozen = this.environment.toggleWeatherFreeze();
      this.hud.updateFreezeIndicators(this.environment.timeFrozen, this.environment.weatherFrozen);
      this.hud.showToast(frozen ? 'Weather Frozen' : 'Weather Unfrozen', 1.4);
      if (this.onStateChange) this.onStateChange();
      this.render();
    });

    this.root.querySelector('#iga-tp-loc').addEventListener('click', () => {
      const x = Number(this.root.querySelector('#iga-x').value) || 0;
      const y = Number(this.root.querySelector('#iga-y').value) || 30;
      const z = Number(this.root.querySelector('#iga-z').value) || 0;
      this.player.position.set(x, y, z);
      this.player.velocity.set(0, 0, 0);
      this.hud.showToast(`Teleported to ${x.toFixed(1)}, ${y.toFixed(1)}, ${z.toFixed(1)}`, 1.6);
      if (this.onStateChange) this.onStateChange();
    });

    this.root.querySelector('#iga-tp-mansion').addEventListener('click', () => {
      const mx = MANSION_ORIGIN.x + 7.5;
      const mz = MANSION_ORIGIN.z - 2.5;
      const my = typeof this.world?.getSafeSpawnY === 'function' ? this.world.getSafeSpawnY(mx, mz) : 25;
      this.player.position.set(mx, my, mz);
      this.player.velocity.set(0, 0, 0);
      this.hud.showToast('Teleported to Mansion!', 1.6);
      if (this.onStateChange) this.onStateChange();
    });
  }
}

