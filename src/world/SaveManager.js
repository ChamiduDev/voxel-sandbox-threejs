const SAVE_KEY = 'voxel_sandbox_survival_save_v1';

export class SaveManager {
  constructor({ world, player, hud, environment, torchManager }) {
    this.world = world;
    this.player = player;
    this.hud = hud;
    this.environment = environment;
    this.torchManager = torchManager || null;
  }

  hasSave() {
    try {
      return localStorage.getItem(SAVE_KEY) !== null;
    } catch {
      return false;
    }
  }

  save() {
    try {
      const payload = {
        version: 1,
        savedAt: Date.now(),
        player: {
          x: Number(this.player.position.x.toFixed(3)),
          y: Number(this.player.position.y.toFixed(3)),
          z: Number(this.player.position.z.toFixed(3)),
          yaw: Number(this.player.yaw.toFixed(4)),
          pitch: Number(this.player.pitch.toFixed(4)),
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          thirdPerson: this.player.thirdPerson
        },
        inventory: this.hud.exportInventory(),
        world: this.world.serializeState(),
        torches: this.torchManager ? this.torchManager.serialize() : [],
        environment: {
          time: Number(this.environment.time.toFixed(4)),
          weather: this.environment.weather,
          timeFrozen: Boolean(this.environment.timeFrozen),
          weatherFrozen: Boolean(this.environment.weatherFrozen)
        }
      };
      localStorage.setItem(SAVE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      return false;
    }
  }

  load() {
    try {
      const raw = localStorage.getItem(SAVE_KEY);
      if (!raw) return false;
      const data = JSON.parse(raw);
      if (!data || data.version !== 1) return false;

      if (data.world) {
        this.world.applySavedState(data.world);
        if (typeof this.world.getSafeSpawnY === 'function') {
          const sx = this.player.spawnPoint.x || 24.5;
          const sz = this.player.spawnPoint.z || 24.5;
          this.player.spawnPoint.set(sx, this.world.getSafeSpawnY(sx, sz), sz);
        }
      }

      if (this.torchManager && Array.isArray(data.torches)) {
        this.torchManager.load(data.torches);
      }

      if (data.player) {
        const p = data.player;
        if (typeof p.x === 'number' && typeof p.y === 'number' && typeof p.z === 'number') {
          this.player.position.set(p.x, p.y, p.z);
        }
        if (typeof p.yaw === 'number') this.player.yaw = p.yaw;
        if (typeof p.pitch === 'number') this.player.pitch = p.pitch;
        if (typeof p.maxHp === 'number' && p.maxHp > 0) this.player.maxHp = p.maxHp;
        if (typeof p.hp === 'number') {
          this.player.hp = Math.max(1, Math.min(this.player.maxHp, p.hp));
        }
        if (typeof p.thirdPerson === 'boolean') {
          this.player.thirdPerson = p.thirdPerson;
        }
        this.player.dead = false;
        this.player.velocity.set(0, 0, 0);
        this.hud.updateHealth(this.player.hp, this.player.maxHp);
      }

      if (data.inventory) {
        this.hud.importInventory(data.inventory);
      }

      if (data.environment) {
        if (typeof data.environment.time === 'number') {
          this.environment.time = data.environment.time % 1;
        }
        if (typeof data.environment.weather === 'string') {
          this.environment.weather = data.environment.weather;
          this.environment.applyWeatherTargets();
        }
        this.environment.timeFrozen = Boolean(data.environment.timeFrozen);
        this.environment.weatherFrozen = Boolean(data.environment.weatherFrozen);
        this.hud.updateFreezeIndicators(this.environment.timeFrozen, this.environment.weatherFrozen);
      }

      return true;
    } catch {
      return false;
    }
  }

  clear() {
    try {
      localStorage.removeItem(SAVE_KEY);
    } catch {
      // Ignore storage errors
    }
  }
}
