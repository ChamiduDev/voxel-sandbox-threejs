import { WebSocket } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { playersCol, PlayerSavedState } from '../db/mongo.js';
import {
  BlockChange,
  CharacterConfig,
  EnvironmentState,
  LiveDropState,
  LiveEntityState,
  LivePlayerState,
  MapJsonState,
  TorchChange,
} from '../types.js';
import { createDefaultMapState, readMapFile, writeMapFile } from '../utils/mapStorage.js';
import { filterTickForPlayer, isWithinRadius } from './interest.js';

interface ClientConnection {
  ws: WebSocket;
  role: 'owner' | 'admin' | 'general';
  player: LivePlayerState;
  lastInventory?: unknown;
  thirdPerson?: boolean;
}

interface SimEntity extends LiveEntityState {
  wanderTimer: number;
  targetYaw: number;
  attackCooldown: number;
}

const DAY_LENGTH_SECONDS = 240;
const SIMULATION_RADIUS = 500; // 0.5 KM around each connected player

export class MapRoom {
  public readonly mapId: string;
  private readonly interestRadius: number;
  private readonly tickRateHz: number;

  private clients = new Map<string, ClientConnection>();
  private entities = new Map<string, SimEntity>();
  private drops = new Map<string, LiveDropState>();
  private removedDropIds: string[] = [];
  private pendingBlockChanges: BlockChange[] = [];
  private pendingTorchChanges: TorchChange[] = [];

  private mapState: MapJsonState | null = null;
  private blockMap = new Map<string, number>();
  private torchSet = new Set<string>();
  private environment: EnvironmentState = {
    time: 0.28,
    weather: 'clear',
    timeFrozen: false,
    weatherFrozen: false,
  };
  private paused = false;
  private wasNight = false;
  private dirty = false;
  private tickCount = 0;

  private tickTimer: NodeJS.Timeout | null = null;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor(mapId: string, tickRateHz: number, interestRadius: number) {
    this.mapId = mapId;
    this.tickRateHz = tickRateHz;
    this.interestRadius = interestRadius;
  }

  async init(): Promise<void> {
    try {
      this.mapState = await readMapFile(this.mapId);
    } catch {
      this.mapState = createDefaultMapState();
      await writeMapFile(this.mapId, this.mapState);
    }

    this.paused = Boolean(this.mapState.paused);

    this.blockMap.clear();
    for (const [x, y, z, type] of this.mapState.world.blocks) {
      this.blockMap.set(`${x},${y},${z}`, type);
    }

    this.torchSet.clear();
    if (Array.isArray(this.mapState.torches)) {
      for (const t of this.mapState.torches) {
        this.torchSet.add(`${t.x},${t.y},${t.z}`);
      }
    }

    if (this.mapState.environment) {
      this.environment = {
        time: typeof this.mapState.environment.time === 'number' ? this.mapState.environment.time : 0.28,
        weather: typeof this.mapState.environment.weather === 'string' ? this.mapState.environment.weather : 'clear',
        timeFrozen: Boolean(this.mapState.environment.timeFrozen),
        weatherFrozen: Boolean(this.mapState.environment.weatherFrozen),
      };
    }
    this.wasNight = this.isNightTime();

    this.entities.clear();
    if (Array.isArray(this.mapState.entities) && this.mapState.entities.length > 0) {
      for (const e of this.mapState.entities) {
        this.entities.set(e.id, {
          ...e,
          wanderTimer: 1 + Math.random() * 3,
          targetYaw: e.yaw || 0,
          attackCooldown: 0,
        });
      }
    } else {
      this.ensureWildlifeNear(4096.5, 22, 4096.5);
    }

    const tickMs = Math.max(16, Math.floor(1000 / this.tickRateHz));
    this.tickTimer = setInterval(() => this.broadcastTick(), tickMs);
    this.saveTimer = setInterval(() => {
      void this.flushIfDirty();
    }, 10_000);
  }

  isNightTime(): boolean {
    return this.environment.time < 0.24 || this.environment.time > 0.76;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getEnvironment(): EnvironmentState & { paused: boolean } {
    return { ...this.environment, paused: this.paused };
  }

  updateEnvironment(env: Partial<EnvironmentState>): EnvironmentState & { paused: boolean } {
    if (typeof env.time === 'number' && Number.isFinite(env.time)) {
      this.environment.time = ((env.time % 1) + 1) % 1;
    }
    if (typeof env.weather === 'string') {
      this.environment.weather = env.weather;
    }
    if (typeof env.timeFrozen === 'boolean') {
      this.environment.timeFrozen = env.timeFrozen;
    }
    if (typeof env.weatherFrozen === 'boolean') {
      this.environment.weatherFrozen = env.weatherFrozen;
    }
    this.dirty = true;
    if (this.isNightTime()) {
      for (const c of this.clients.values()) {
        this.ensureWildlifeNear(c.player.x, c.player.y, c.player.z);
      }
    }
    return this.getEnvironment();
  }

  async setPaused(paused: boolean): Promise<EnvironmentState & { paused: boolean }> {
    this.paused = paused;
    this.dirty = true;

    if (paused) {
      // Save all connected players' data to MongoDB, flush map + entities, then kick all clients
      const col = playersCol();
      const ops = Array.from(this.clients.entries()).map(([id, c]) =>
        col.updateOne(
          { id },
          { $set: { savedState: this.buildSavedState(c), updatedAt: new Date() } }
        )
      );
      await Promise.all(ops);
      await this.flushIfDirty();

      for (const conn of this.clients.values()) {
        if (conn.ws.readyState === WebSocket.OPEN) {
          this.sendJson(conn.ws, {
            type: 'server_paused',
            message: 'Server has been paused by an Admin. All progress saved.',
          });
          conn.ws.close(4008, 'Server paused by Admin');
        }
      }
      this.clients.clear();
    } else {
      await this.flushIfDirty();
    }

    return this.getEnvironment();
  }

  private ensureWildlifeNear(px: number, py: number, pz: number): void {
    let nearSheep = 0;
    let nearWolves = 0;
    let nearMonsters = 0;
    for (const e of this.entities.values()) {
      const dSq = (e.x - px) ** 2 + (e.z - pz) ** 2;
      if (dSq <= 45 * 45) {
        if (e.kind === 'sheep') nearSheep++;
        else if (e.kind === 'wolf') nearWolves++;
        else if (e.kind === 'monster') nearMonsters++;
      }
    }

    const spawnMob = (kind: 'sheep' | 'wolf' | 'monster') => {
      const ang = Math.random() * Math.PI * 2;
      const dist = (kind === 'monster' ? 14 : 10) + Math.random() * 18;
      const x = Math.max(4, Math.min(8188, px + Math.cos(ang) * dist));
      const z = Math.max(4, Math.min(8188, pz + Math.sin(ang) * dist));
      const id = `${kind}-${uuidv4().slice(0, 8)}`;
      const maxHp = kind === 'monster' ? 20 : kind === 'wolf' ? 14 : 10;
      this.entities.set(id, {
        id,
        kind,
        x,
        y: Math.max(16, py),
        z,
        yaw: Math.random() * Math.PI * 2,
        vx: 0,
        vy: 0,
        vz: 0,
        hp: maxHp,
        maxHp,
        wanderTimer: 1 + Math.random() * 3,
        targetYaw: Math.random() * Math.PI * 2,
        attackCooldown: 0,
      });
      this.dirty = true;
    };

    while (nearSheep < 5) {
      spawnMob('sheep');
      nearSheep++;
    }
    if (!this.isNightTime()) {
      while (nearWolves < 1) {
        spawnMob('wolf');
        nearWolves++;
      }
    }
    if (this.isNightTime()) {
      while (nearMonsters < 4) {
        spawnMob('monster');
        nearMonsters++;
      }
    }
  }

  private simulateEntities(dt: number): void {
    const players = Array.from(this.clients.values());
    if (players.length === 0) return;

    const nowNight = this.isNightTime();
    if (nowNight && !this.wasNight) {
      for (const c of players) {
        this.ensureWildlifeNear(c.player.x, c.player.y, c.player.z);
      }
    } else if (!nowNight && this.wasNight) {
      for (const [id, ent] of this.entities.entries()) {
        if (ent.kind === 'monster') {
          this.entities.delete(id);
          this.dirty = true;
        }
      }
    }
    this.wasNight = nowNight;

    // Ensure wildlife exists around active players without resetting existing ones
    if (this.tickCount % 60 === 0) {
      for (const c of players) {
        this.ensureWildlifeNear(c.player.x, c.player.y, c.player.z);
      }
    }

    for (const e of this.entities.values()) {
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      // Only simulate entities within 0.5 KM (500 blocks) of at least one connected player
      let nearestPlayer: ClientConnection | null = null;
      let nearestDistSq = SIMULATION_RADIUS * SIMULATION_RADIUS;
      for (const c of players) {
        const dSq = (c.player.x - e.x) ** 2 + (c.player.z - e.z) ** 2;
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestPlayer = c;
        }
      }
      if (!nearestPlayer) {
        e.vx = 0;
        e.vz = 0;
        continue;
      }

      if (e.kind === 'monster') {
        if (!nearestPlayer.player.godMode && nearestDistSq <= 16 * 16) {
          const dx = nearestPlayer.player.x - e.x;
          const dz = nearestPlayer.player.z - e.z;
          const d = Math.hypot(dx, dz) || 1;
          e.targetYaw = Math.atan2(-dx, -dz);
          const speed = d > 1.0 ? 2.75 : 0;
          e.vx = (dx / d) * speed;
          e.vz = (dz / d) * speed;
        } else {
          this.stepWander(e, dt, 1.25);
        }
      } else if (e.kind === 'wolf') {
        // Wolf hunts nearest player (if not godMode) or nearest sheep within 16 blocks
        let targetX: number | null = null;
        let targetZ: number | null = null;
        let targetSheep: SimEntity | null = null;
        let bestSq = 16 * 16;

        if (!nearestPlayer.player.godMode && nearestDistSq <= bestSq) {
          bestSq = nearestDistSq;
          targetX = nearestPlayer.player.x;
          targetZ = nearestPlayer.player.z;
        }

        for (const other of this.entities.values()) {
          if (other.kind !== 'sheep') continue;
          const sSq = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
          if (sSq < bestSq) {
            bestSq = sSq;
            targetX = other.x;
            targetZ = other.z;
            targetSheep = other;
          }
        }

        if (targetX !== null && targetZ !== null) {
          const dx = targetX - e.x;
          const dz = targetZ - e.z;
          const d = Math.hypot(dx, dz) || 1;
          e.targetYaw = Math.atan2(-dx, -dz);
          const speed = d > 1.0 ? 3.2 : 0;
          e.vx = (dx / d) * speed;
          e.vz = (dz / d) * speed;

          if (d <= 1.5 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.0;
            if (targetSheep) {
              targetSheep.hp -= 3;
              if (targetSheep.hp <= 0) {
                this.entities.delete(targetSheep.id);
                const dropId = `drop-${uuidv4().slice(0, 8)}`;
                this.drops.set(dropId, {
                  id: dropId,
                  type: 103, // FOOD_RAW_MEAT
                  count: 1,
                  x: targetSheep.x,
                  y: targetSheep.y + 0.5,
                  z: targetSheep.z,
                  playerId: 'server',
                  updatedAt: Date.now(),
                });
              }
            }
          }
        } else {
          this.stepWander(e, dt, 1.4);
        }
      } else {
        this.stepWander(e, dt, 1.1);
      }

      e.x = Math.max(2, Math.min(8190, e.x + e.vx * dt));
      e.z = Math.max(2, Math.min(8190, e.z + e.vz * dt));
      let diff = e.targetYaw - e.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.yaw += diff * Math.min(1, dt * 8);
      if (Math.abs(e.vx) > 0.05 || Math.abs(e.vz) > 0.05) {
        this.dirty = true;
      }
    }
  }

  private stepWander(e: SimEntity, dt: number, speed: number): void {
    e.wanderTimer -= dt;
    if (e.wanderTimer <= 0) {
      if (Math.random() < 0.65) {
        e.targetYaw = e.yaw + (Math.random() - 0.5) * Math.PI * 1.6;
        e.vx = -Math.sin(e.targetYaw) * speed;
        e.vz = -Math.cos(e.targetYaw) * speed;
        e.wanderTimer = 2 + Math.random() * 3;
      } else {
        e.vx = 0;
        e.vz = 0;
        e.wanderTimer = 1.5 + Math.random() * 2.5;
      }
    }
  }

  addClient(
    ws: WebSocket,
    playerId: string,
    displayName: string,
    characterConfig: CharacterConfig | null,
    role: 'owner' | 'admin' | 'general' = 'general',
    savedState: PlayerSavedState | null = null
  ): void {
    const existing = this.clients.get(playerId);
    if (existing && existing.ws.readyState === WebSocket.OPEN) {
      existing.ws.close(4000, 'Replaced by new session');
    }

    const player: LivePlayerState = {
      id: playerId,
      displayName,
      characterConfig,
      x: savedState?.x ?? 4096.5,
      y: savedState?.y ?? 40,
      z: savedState?.z ?? 4096.5,
      yaw: savedState?.yaw ?? 0,
      pitch: savedState?.pitch ?? 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: savedState?.hp ?? 20,
      maxHp: savedState?.maxHp ?? 20,
      heldItem: null,
      swinging: false,
      eating: false,
      godMode: false,
      seq: 0,
      updatedAt: Date.now(),
    };

    this.clients.set(playerId, {
      ws,
      role,
      player,
      lastInventory: savedState?.inventory,
      thirdPerson: savedState?.thirdPerson,
    });

    this.ensureWildlifeNear(player.x, player.y, player.z);

    const torches = Array.from(this.torchSet).map((k) => {
      const [x, y, z] = k.split(',').map(Number);
      return { x, y, z };
    });

    this.sendJson(ws, {
      type: 'welcome',
      playerId,
      mapId: this.mapId,
      tickRateHz: this.tickRateHz,
      interestRadius: this.interestRadius,
      environment: this.getEnvironment(),
      torches,
      savedState,
      serverTime: Date.now(),
    });
  }

  removeClient(playerId: string): number {
    this.clients.delete(playerId);
    return this.clients.size;
  }

  handleMessage(playerId: string, raw: string): void {
    const conn = this.clients.get(playerId);
    if (!conn) return;

    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw) as Record<string, unknown>;
    } catch {
      return;
    }

    if (msg.type === 'player_state') {
      const p = conn.player;
      if (typeof msg.x === 'number' && Number.isFinite(msg.x)) p.x = msg.x;
      if (typeof msg.y === 'number' && Number.isFinite(msg.y)) p.y = msg.y;
      if (typeof msg.z === 'number' && Number.isFinite(msg.z)) p.z = msg.z;
      if (typeof msg.yaw === 'number' && Number.isFinite(msg.yaw)) p.yaw = msg.yaw;
      if (typeof msg.pitch === 'number' && Number.isFinite(msg.pitch)) p.pitch = msg.pitch;
      if (typeof msg.vx === 'number' && Number.isFinite(msg.vx)) p.vx = msg.vx;
      if (typeof msg.vy === 'number' && Number.isFinite(msg.vy)) p.vy = msg.vy;
      if (typeof msg.vz === 'number' && Number.isFinite(msg.vz)) p.vz = msg.vz;
      if (typeof msg.hp === 'number' && Number.isFinite(msg.hp)) p.hp = msg.hp;
      if (typeof msg.maxHp === 'number' && Number.isFinite(msg.maxHp)) p.maxHp = msg.maxHp;
      if (typeof msg.heldItem === 'number' || msg.heldItem === null) p.heldItem = msg.heldItem;
      if (typeof msg.swinging === 'boolean') p.swinging = msg.swinging;
      if (typeof msg.eating === 'boolean') p.eating = msg.eating;
      if (typeof msg.godMode === 'boolean') {
        p.godMode = conn.role === 'owner' || conn.role === 'admin' ? msg.godMode : false;
      }
      if (typeof msg.seq === 'number') p.seq = msg.seq;
      if (msg.inventory !== undefined) conn.lastInventory = msg.inventory;
      if (typeof msg.thirdPerson === 'boolean') conn.thirdPerson = msg.thirdPerson;
      p.updatedAt = Date.now();
    } else if (msg.type === 'save_game') {
      void this.handleSaveGame(conn, msg.state as Record<string, unknown> | undefined);
    } else if (msg.type === 'attack_entity') {
      const entityId = typeof msg.entityId === 'string' ? msg.entityId : '';
      const dmg = Math.max(1, Math.min(20, Number(msg.damage) || 3));
      const ent = this.entities.get(entityId);
      if (ent) {
        ent.hp -= dmg;
        this.dirty = true;
        if (ent.hp <= 0) {
          this.entities.delete(entityId);
          const dropId = `drop-${uuidv4().slice(0, 8)}`;
          this.drops.set(dropId, {
            id: dropId,
            type: ent.kind === 'sheep' ? 103 : 103,
            count: 1,
            x: ent.x,
            y: ent.y + 0.5,
            z: ent.z,
            playerId,
            updatedAt: Date.now(),
          });
        }
      }
    } else if (msg.type === 'block_change') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const blockType = Number(msg.blockType);
      if (
        Number.isInteger(x) &&
        Number.isInteger(y) &&
        Number.isInteger(z) &&
        Number.isInteger(blockType) &&
        blockType >= 0
      ) {
        this.blockMap.set(`${x},${y},${z}`, blockType);
        this.dirty = true;
        this.pendingBlockChanges.push({
          x,
          y,
          z,
          type: blockType,
          playerId,
          timestamp: Date.now(),
        });
      }
    } else if (msg.type === 'env_update') {
      if (conn.role !== 'owner' && conn.role !== 'admin') return;
      this.updateEnvironment({
        time: typeof msg.time === 'number' ? msg.time : undefined,
        weather: typeof msg.weather === 'string' ? msg.weather : undefined,
        timeFrozen: typeof msg.timeFrozen === 'boolean' ? msg.timeFrozen : undefined,
        weatherFrozen: typeof msg.weatherFrozen === 'boolean' ? msg.weatherFrozen : undefined,
      });
    } else if (msg.type === 'torch_change') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const action = msg.action === 'remove' ? 'remove' : 'add';
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)) {
        const key = `${x},${y},${z}`;
        if (action === 'add') this.torchSet.add(key);
        else this.torchSet.delete(key);
        this.dirty = true;
        this.pendingTorchChanges.push({ x, y, z, action, playerId });
      }
    } else if (msg.type === 'drop_spawn') {
      const id = typeof msg.id === 'string' ? msg.id : '';
      if (!id) return;
      this.drops.set(id, {
        id,
        type: Number(msg.itemType) || 0,
        count: Number(msg.count) || 1,
        x: Number(msg.x) || 0,
        y: Number(msg.y) || 0,
        z: Number(msg.z) || 0,
        playerId,
        updatedAt: Date.now(),
      });
    } else if (msg.type === 'drop_pickup') {
      const id = typeof msg.id === 'string' ? msg.id : '';
      if (id && this.drops.delete(id)) {
        this.removedDropIds.push(id);
      }
    } else if (msg.type === 'ping') {
      this.sendJson(conn.ws, {
        type: 'pong',
        clientTime: typeof msg.clientTime === 'number' ? msg.clientTime : Date.now(),
      });
    } else if (msg.type === 'admin_list_online') {
      if (conn.role !== 'owner' && conn.role !== 'admin') return;
      const list = Array.from(this.clients.values()).map((c) => ({
        id: c.player.id,
        displayName: c.player.displayName,
        role: c.role,
        x: Number(c.player.x.toFixed(2)),
        y: Number(c.player.y.toFixed(2)),
        z: Number(c.player.z.toFixed(2)),
      }));
      this.sendJson(conn.ws, { type: 'admin_online_players', players: list });
    } else if (msg.type === 'admin_teleport') {
      if (conn.role !== 'owner' && conn.role !== 'admin') return;
      const targetId = typeof msg.targetPlayerId === 'string' ? msg.targetPlayerId : '';
      const tx = Number(msg.x);
      const ty = Number(msg.y);
      const tz = Number(msg.z);
      if (!targetId || !Number.isFinite(tx) || !Number.isFinite(ty) || !Number.isFinite(tz)) return;
      const targetConn = this.clients.get(targetId);
      if (!targetConn) return;
      targetConn.player.x = tx;
      targetConn.player.y = ty;
      targetConn.player.z = tz;
      this.sendJson(targetConn.ws, { type: 'teleport', x: tx, y: ty, z: tz });
    }
  }

  private broadcastTick(): void {
    if (this.paused) return;

    const dt = 1 / this.tickRateHz;
    this.tickCount++;
    if (!this.environment.timeFrozen) {
      this.environment.time = (this.environment.time + dt / DAY_LENGTH_SECONDS) % 1;
    }

    if (this.clients.size === 0) {
      // No players connected: only time advances (already updated above if not paused/frozen).
      // Skip all entity/animal/weather simulation to keep CPU idle.
      this.pendingBlockChanges.length = 0;
      this.pendingTorchChanges.length = 0;
      this.removedDropIds.length = 0;
      return;
    }

    // Active players present: simulate entities only within 0.5 KM (500 blocks) of each player
    this.simulateEntities(dt);

    const allPlayers: LivePlayerState[] = [];
    for (const c of this.clients.values()) {
      allPlayers.push(c.player);
    }

    const serverTime = Date.now();
    for (const conn of this.clients.values()) {
      if (conn.ws.readyState !== WebSocket.OPEN) continue;

      const filtered = filterTickForPlayer(
        conn.player,
        allPlayers,
        this.entities.values(),
        this.pendingBlockChanges,
        this.interestRadius
      );

      const nearbyDrops: LiveDropState[] = [];
      for (const d of this.drops.values()) {
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, d.x, d.y, d.z, this.interestRadius)) {
          nearbyDrops.push(d);
        }
      }

      const nearbyTorches = this.pendingTorchChanges.filter((t) =>
        isWithinRadius(conn.player.x, conn.player.y, conn.player.z, t.x + 0.5, t.y + 0.5, t.z + 0.5, this.interestRadius)
      );

      this.sendJson(conn.ws, {
        type: 'tick',
        tick: this.tickCount,
        serverTime,
        environment: this.getEnvironment(),
        players: filtered.players,
        entities: filtered.entities,
        drops: nearbyDrops,
        removedDropIds: this.removedDropIds,
        blockChanges: filtered.blockChanges,
        torchChanges: nearbyTorches,
      });
    }

    this.pendingBlockChanges.length = 0;
    this.pendingTorchChanges.length = 0;
    this.removedDropIds.length = 0;
  }

  private buildSavedState(conn: ClientConnection, override?: Record<string, unknown>): PlayerSavedState {
    const p = conn.player;
    return {
      x: typeof override?.x === 'number' ? override.x : p.x,
      y: typeof override?.y === 'number' ? override.y : p.y,
      z: typeof override?.z === 'number' ? override.z : p.z,
      yaw: typeof override?.yaw === 'number' ? override.yaw : p.yaw,
      pitch: typeof override?.pitch === 'number' ? override.pitch : p.pitch,
      hp: typeof override?.hp === 'number' ? override.hp : p.hp,
      maxHp: typeof override?.maxHp === 'number' ? override.maxHp : p.maxHp,
      thirdPerson: typeof override?.thirdPerson === 'boolean' ? override.thirdPerson : Boolean(conn.thirdPerson),
      inventory: override?.inventory !== undefined ? override.inventory : conn.lastInventory,
      savedAt: Date.now(),
    };
  }

  private async handleSaveGame(conn: ClientConnection, state?: Record<string, unknown>): Promise<void> {
    try {
      const col = playersCol();
      const myState = this.buildSavedState(conn, state);
      if (state?.inventory !== undefined) conn.lastInventory = state.inventory;
      if (typeof state?.thirdPerson === 'boolean') conn.thirdPerson = state.thirdPerson;

      if (conn.role === 'owner') {
        this.dirty = true;
        await this.flushIfDirty();

        const ops = Array.from(this.clients.entries()).map(([id, c]) => {
          const s = id === conn.player.id ? myState : this.buildSavedState(c);
          return col.updateOne({ id }, { $set: { savedState: s, updatedAt: new Date() } });
        });
        await Promise.all(ops);
        this.sendJson(conn.ws, {
          type: 'save_ack',
          scope: 'owner_all',
          savedPlayers: ops.length,
        });
      } else {
        await col.updateOne({ id: conn.player.id }, { $set: { savedState: myState, updatedAt: new Date() } });
        this.sendJson(conn.ws, { type: 'save_ack', scope: 'player_only' });
      }
    } catch (err) {
      console.error('[MapRoom] Save error:', err);
    }
  }

  async flushIfDirty(): Promise<void> {
    if (!this.dirty || !this.mapState) return;
    this.dirty = false;

    const blocks: Array<[number, number, number, number]> = [];
    for (const [key, type] of this.blockMap.entries()) {
      const [x, y, z] = key.split(',').map(Number);
      blocks.push([x, y, z, type]);
    }

    const torches = Array.from(this.torchSet).map((k) => {
      const [x, y, z] = k.split(',').map(Number);
      return { x, y, z };
    });

    const entities: LiveEntityState[] = Array.from(this.entities.values()).map((e) => ({
      id: e.id,
      kind: e.kind,
      x: Number(e.x.toFixed(3)),
      y: Number(e.y.toFixed(3)),
      z: Number(e.z.toFixed(3)),
      yaw: Number(e.yaw.toFixed(4)),
      vx: 0,
      vy: 0,
      vz: 0,
      hp: e.hp,
      maxHp: e.maxHp,
    }));

    this.mapState.savedAt = Date.now();
    this.mapState.paused = this.paused;
    this.mapState.world.blocks = blocks;
    this.mapState.torches = torches;
    this.mapState.entities = entities;
    this.mapState.environment = { ...this.environment };
    await writeMapFile(this.mapId, this.mapState);
  }

  async destroy(): Promise<void> {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.saveTimer) clearInterval(this.saveTimer);
    await this.flushIfDirty();
  }

  private sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }
}
