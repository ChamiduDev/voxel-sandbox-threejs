import fs from 'fs/promises';
import path from 'path';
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
import { createDefaultMapState, getMapFilePath, getMapsDir, readMapFile, writeMapFile } from '../utils/mapStorage.js';
import { BERRY_BUSH_EMPTY, BERRY_BUSH_RIPE, CHUNK_SIZE, MAX_Y, MIN_Y, TerrainQuery } from '../world/TerrainQuery.js';
import { EntitySimulator, SimEntity } from './EntitySimulator.js';
import { filterTickForPlayer, isWithinRadius } from './interest.js';

interface ClientConnection {
  ws: WebSocket;
  role: 'owner' | 'admin' | 'general';
  player: LivePlayerState;
  lastInventory?: unknown;
  thirdPerson?: boolean;
}

const DAY_PHASE_SECONDS = 48 * 60; // 48 minutes actual daytime (time 0.25..0.75)
const NIGHT_PHASE_SECONDS = 12 * 60; // 12 minutes actual nighttime (time 0.75..1.0 and 0.0..0.25)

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
  private berryTimers = new Map<string, number>();
  private torchMap = new Map<string, { x: number; y: number; z: number; nx: number; ny: number; nz: number }>();
  private doorOwners = new Map<string, string>();
  private bounds = { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
  private expandedChunks = 0;
  private terrain!: TerrainQuery;
  private simulator!: EntitySimulator;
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

    this.berryTimers.clear();
    if (Array.isArray(this.mapState.world.berryTimers)) {
      for (const [key, secs] of this.mapState.world.berryTimers) {
        if (typeof key === 'string' && typeof secs === 'number') {
          this.berryTimers.set(key, secs);
        }
      }
    }

    this.bounds = this.mapState.world.bounds
      ? { ...this.mapState.world.bounds }
      : { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
    this.expandedChunks = Number(this.mapState.world.expandedChunks || 0);

    this.terrain = new TerrainQuery(this.mapState.world.seed, this.blockMap);
    this.simulator = new EntitySimulator(this.terrain);

    this.torchMap.clear();
    if (Array.isArray(this.mapState.torches)) {
      for (const t of this.mapState.torches as Array<Record<string, number> | number[]>) {
        if (Array.isArray(t) && t.length >= 3) {
          const [x, y, z, nx = 0, ny = 1, nz = 0] = t;
          this.torchMap.set(`${x},${y},${z}`, { x, y, z, nx, ny, nz });
        } else if (t && !Array.isArray(t) && typeof t === 'object' && typeof t.x === 'number') {
          this.torchMap.set(`${t.x},${t.y},${t.z}`, {
            x: t.x,
            y: t.y,
            z: t.z,
            nx: typeof t.nx === 'number' ? t.nx : 0,
            ny: typeof t.ny === 'number' ? t.ny : 1,
            nz: typeof t.nz === 'number' ? t.nz : 0,
          });
        }
      }
    }

    this.doorOwners.clear();
    if (Array.isArray(this.mapState.doorOwners)) {
      for (const [k, ownerId] of this.mapState.doorOwners) {
        if (typeof k === 'string' && typeof ownerId === 'string') {
          this.doorOwners.set(k, ownerId);
        }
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
          stateTimer: Math.random() * 4,
          onGround: false,
          inWater: false,
          steppedThisTick: false,
          homeY: e.y,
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
    const t = ((this.environment.time % 1) + 1) % 1;
    return t < 0.25 || t >= 0.75;
  }

  isPaused(): boolean {
    return this.paused;
  }

  getEnvironment(): EnvironmentState & { paused: boolean } {
    return { ...this.environment, paused: this.paused };
  }

  getWorldStats() {
    const widthChunks = this.bounds.maxCx - this.bounds.minCx + 1;
    const depthChunks = this.bounds.maxCz - this.bounds.minCz + 1;
    return {
      seed: this.mapState?.world.seed ?? 0,
      widthBlocks: widthChunks * CHUNK_SIZE,
      depthBlocks: depthChunks * CHUNK_SIZE,
      minY: MIN_Y,
      maxY: MAX_Y,
      bounds: { ...this.bounds },
      expandedChunks: this.expandedChunks,
    };
  }

  private expandBoundsForPlayer(px: number, pz: number): void {
    const cx = Math.floor(px / CHUNK_SIZE);
    const cz = Math.floor(pz / CHUNK_SIZE);
    const pad = 10;
    let changed = false;
    let added = 0;
    if (cx - pad < this.bounds.minCx) {
      added += (this.bounds.minCx - (cx - pad)) * (this.bounds.maxCz - this.bounds.minCz + 1);
      this.bounds.minCx = cx - pad;
      changed = true;
    }
    if (cx + pad > this.bounds.maxCx) {
      added += (cx + pad - this.bounds.maxCx) * (this.bounds.maxCz - this.bounds.minCz + 1);
      this.bounds.maxCx = cx + pad;
      changed = true;
    }
    if (cz - pad < this.bounds.minCz) {
      added += (this.bounds.minCz - (cz - pad)) * (this.bounds.maxCx - this.bounds.minCx + 1);
      this.bounds.minCz = cz - pad;
      changed = true;
    }
    if (cz + pad > this.bounds.maxCz) {
      added += (cz + pad - this.bounds.maxCz) * (this.bounds.maxCx - this.bounds.minCx + 1);
      this.bounds.maxCz = cz + pad;
      changed = true;
    }
    if (changed) {
      this.expandedChunks += added;
      this.dirty = true;
    }
  }

  async destroyAndRecreateWorld(): Promise<ReturnType<MapRoom['getWorldStats']>> {
    for (const conn of this.clients.values()) {
      if (conn.ws.readyState === WebSocket.OPEN) {
        this.sendJson(conn.ws, {
          type: 'world_reset',
          message: 'World was destroyed and recreated by the Server Owner.',
        });
        conn.ws.close(4010, 'World recreated');
      }
    }
    this.clients.clear();
    this.entities.clear();
    this.drops.clear();
    this.removedDropIds.length = 0;
    this.pendingBlockChanges.length = 0;
    this.pendingTorchChanges.length = 0;
    this.blockMap.clear();
    this.berryTimers.clear();
    this.torchMap.clear();
    this.doorOwners.clear();

    // Delete map JSON & persisted chunk directory from disk
    const mapFile = getMapFilePath(this.mapId);
    const safeId = this.mapId.replace(/[^a-zA-Z0-9_-]/g, '');
    const chunksDir = path.join(getMapsDir(), `${safeId}_chunks`);
    await fs.rm(mapFile, { force: true });
    await fs.rm(chunksDir, { recursive: true, force: true });

    // Clear saved player positions/inventories in MongoDB
    await playersCol().updateMany({}, { $unset: { savedState: '' }, $set: { updatedAt: new Date() } });

    // Create fresh world with brand-new random seed
    const newSeed = Math.floor(Math.random() * 2147483000) + 1;
    this.mapState = createDefaultMapState(newSeed);
    this.bounds = { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
    this.expandedChunks = 0;
    this.mapState.world.bounds = { ...this.bounds };
    this.mapState.world.expandedChunks = 0;
    this.environment = { ...this.mapState.environment };
    this.paused = false;
    this.wasNight = this.isNightTime();
    await writeMapFile(this.mapId, this.mapState);

    this.terrain = new TerrainQuery(newSeed, this.blockMap);
    this.simulator = new EntitySimulator(this.terrain);
    this.ensureWildlifeNear(4096.5, 22, 4096.5);
    this.dirty = true;
    await this.flushIfDirty();

    return this.getWorldStats();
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
    if (!this.simulator) return;
    if (this.simulator.ensureWildlifeNear(this.entities, px, py, pz, this.isNightTime())) {
      this.dirty = true;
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

    // Regrow harvested berry bushes server-side
    if (this.berryTimers.size > 0) {
      for (const [key, remaining] of this.berryTimers.entries()) {
        const next = remaining - dt;
        if (next <= 0) {
          this.berryTimers.delete(key);
          if (this.blockMap.get(key) === BERRY_BUSH_EMPTY) {
            const [bx, by, bz] = key.split(',').map(Number);
            this.blockMap.set(key, BERRY_BUSH_RIPE);
            this.dirty = true;
            this.pendingBlockChanges.push({
              x: bx,
              y: by,
              z: bz,
              type: BERRY_BUSH_RIPE,
              playerId: 'server',
              timestamp: Date.now(),
            });
          }
        } else {
          this.berryTimers.set(key, next);
        }
      }
    }

    const simResult = this.simulator.simulate(
      this.entities,
      players.map((c) => c.player),
      dt,
      nowNight,
      this.environment.weather
    );
    if (simResult.dirty) this.dirty = true;

    for (const dmg of simResult.playerDamages) {
      const targetConn = this.clients.get(dmg.playerId);
      if (targetConn && targetConn.ws.readyState === WebSocket.OPEN && !targetConn.player.godMode) {
        this.sendJson(targetConn.ws, {
          type: 'player_damage',
          amount: dmg.amount,
          knockbackX: dmg.knockbackX,
          knockbackZ: dmg.knockbackZ,
          attackerKind: dmg.attackerKind,
        });
      }
    }

    for (const drop of simResult.drops) {
      const dropId = `drop-${uuidv4().slice(0, 8)}`;
      this.drops.set(dropId, {
        id: dropId,
        type: drop.itemType,
        count: drop.count,
        x: drop.x,
        y: drop.y,
        z: drop.z,
        playerId: 'server',
        updatedAt: Date.now(),
      });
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

    const torches = Array.from(this.torchMap.values());
    const doorOwners = Array.from(this.doorOwners.entries());

    this.sendJson(ws, {
      type: 'welcome',
      playerId,
      mapId: this.mapId,
      tickRateHz: this.tickRateHz,
      interestRadius: this.interestRadius,
      environment: this.getEnvironment(),
      torches,
      doorOwners,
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
      this.expandBoundsForPlayer(p.x, p.z);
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
        const key = `${x},${y},${z}`;
        const existingType = this.blockMap.get(key);
        const isDoorExisting = existingType === 23 || existingType === 24 || existingType === 25 || existingType === 26;
        const isDoorNew = blockType === 23 || blockType === 24 || blockType === 25 || blockType === 26;

        if (isDoorExisting) {
          const ownerId = this.doorOwners.get(key);
          if (conn.role !== 'owner' && ownerId && ownerId !== playerId) {
            this.sendJson(conn.ws, { type: 'block_revert', x, y, z, blockType: existingType });
            return;
          }
          if (blockType === 0) {
            this.doorOwners.delete(key);
          }
        } else if (isDoorNew && !this.doorOwners.has(key)) {
          this.doorOwners.set(key, playerId);
        }

        this.blockMap.set(key, blockType);
        if (blockType === BERRY_BUSH_EMPTY) {
          this.berryTimers.set(key, 24 + Math.random() * 14);
        } else {
          this.berryTimers.delete(key);
        }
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
      const nx = Number.isInteger(Number(msg.nx)) ? Number(msg.nx) : 0;
      const ny = Number.isInteger(Number(msg.ny)) ? Number(msg.ny) : 1;
      const nz = Number.isInteger(Number(msg.nz)) ? Number(msg.nz) : 0;
      const action = msg.action === 'remove' ? 'remove' : 'add';
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)) {
        const key = `${x},${y},${z}`;
        if (action === 'add') this.torchMap.set(key, { x, y, z, nx, ny, nz });
        else this.torchMap.delete(key);
        this.dirty = true;
        this.pendingTorchChanges.push({ x, y, z, nx, ny, nz, action, playerId });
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
    } else if (msg.type === 'npc_trade') {
      const npcId = typeof msg.npcId === 'string' ? msg.npcId : '';
      const offerId = typeof msg.offerId === 'string' ? msg.offerId : '';
      const npc = this.entities.get(npcId);
      if (!npc || npc.kind !== 'npc') {
        this.sendJson(conn.ws, { type: 'npc_trade_result', ok: false, reason: 'NPC not found' });
        return;
      }
      const dSq = (npc.x - conn.player.x) ** 2 + (npc.z - conn.player.z) ** 2;
      if (dSq > 6 * 6) {
        this.sendJson(conn.ws, { type: 'npc_trade_result', ok: false, reason: 'Too far from NPC' });
        return;
      }
      this.sendJson(conn.ws, { type: 'npc_trade_result', ok: true, npcId, offerId });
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
      const rate = this.isNightTime() ? 0.5 / NIGHT_PHASE_SECONDS : 0.5 / DAY_PHASE_SECONDS;
      this.environment.time = (this.environment.time + dt * rate) % 1;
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

    const torches = Array.from(this.torchMap.values());
    const doorOwners = Array.from(this.doorOwners.entries());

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
    this.mapState.world.bounds = { ...this.bounds };
    this.mapState.world.expandedChunks = this.expandedChunks;
    this.mapState.torches = torches;
    this.mapState.doorOwners = doorOwners;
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
