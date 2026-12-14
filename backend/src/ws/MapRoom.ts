import { WebSocket } from 'ws';
import { v4 as uuidv4 } from 'uuid';
import { Quadtree } from '../../../engine/src/spatial/Quadtree.js';
import {
  AIR,
  WATER,
  OBSIDIAN,
  TNT,
  LEVER_ON,
  LEVER_OFF,
  REDSTONE_WIRE,
  REDSTONE_WIRE_ON,
  REDSTONE_LAMP_OFF,
  REDSTONE_LAMP_ON,
  PROGRAMMABLE_BLOCK,
  GLOWING_LAMP,
  getSurfaceHeight,
} from '../../../engine/src/world/TerrainGenerator.js';
import { isDatabaseConnected, playersCol, PlayerSavedState, WorldDoc, worldsCol } from '../db/mongo.js';
import {
  BedTelepadRecord,
  BlockChange,
  CharacterConfig,
  DeadPlayerCorpse,
  EnvironmentState,
  LiveDropState,
  LiveEntityState,
  LivePlayerState,
  TorchChange,
} from '../types.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';
import { BERRY_BUSH_EMPTY, BERRY_BUSH_RIPE, CHUNK_SIZE, MAX_Y, MIN_Y, TerrainQuery } from '../world/TerrainQuery.js';
import { EntitySimulator, SimEntity } from './EntitySimulator.js';
import { isWithinRadius } from './interest.js';

interface ClientConnection {
  ws: WebSocket;
  role: 'owner' | 'admin' | 'general';
  player: LivePlayerState;
  lastInventory?: unknown;
  thirdPerson?: boolean;
  knownEntities: Map<string, string>;
  knownTorches: Map<string, string>;
  knownDrops: Set<string>;
}

const DAY_PHASE_SECONDS = 48 * 60; // 48 minutes actual daytime (time 0.25..0.75)
const NIGHT_PHASE_SECONDS = 12 * 60; // 12 minutes actual nighttime (time 0.75..1.0 and 0.0..0.25)

export class MapRoom {
  public readonly mapId: string;
  private readonly interestRadius: number;
  private readonly tickRateHz: number;

  private static readonly CORPSE_TTL_MS = 5000;

  private clients = new Map<string, ClientConnection>();
  private entities = new Map<string, SimEntity>();
  private drops = new Map<string, LiveDropState>();
  private corpses = new Map<string, DeadPlayerCorpse>();
  private removedDropIds: string[] = [];
  private pendingBlockChanges: BlockChange[] = [];
  private pendingTorchChanges: TorchChange[] = [];
  private pendingDoorLockChanges: Array<{ x: number; y: number; z: number; locked: boolean; playerId: string }> = [];
  private pendingExplosions: Array<{ x: number; y: number; z: number; radius: number }> = [];
  private pendingWireAxisChanges: Array<{ x: number; y: number; z: number; axis: 'x' | 'y' | 'z' }> = [];
  private pendingLampColorChanges: Array<{ x: number; y: number; z: number; colorIdx: number }> = [];
  private waterFlowQueue: Array<{ x: number; y: number; z: number; depth: number }> = [];
  private waterFlowSeen = new Set<string>();
  private primedTnt = new Map<string, { x: number; y: number; z: number; explodeAtMs: number; playerId: string }>();
  private programmableBlocks = new Map<string, { x: number; y: number; z: number; mode: string; intervalMs: number; gateType: string; actionType: string; timerAccum: number; outputOn: boolean }>();
  private wireAxes = new Map<string, 'x' | 'y' | 'z'>();
  private blockColors = new Map<string, number>();
  private _updatingRedstone = false;

  private seed = 1337;
  private blockStore = new SparseBlockStore();
  private berryTimers = new Map<string, number>();
  private torchMap = new Map<string, { x: number; y: number; z: number; nx: number; ny: number; nz: number }>();
  private doorOwners = new Map<string, string>();
  private doorLocks = new Map<string, boolean>();
  private beds = new Map<string, BedTelepadRecord>();
  private bedCellToId = new Map<string, string>();
  private bounds = { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
  private expandedChunks = 0;
  private terrain!: TerrainQuery;
  private simulator!: EntitySimulator;
  private entityInterestTree = new Quadtree<SimEntity>(4096, 4096, 8192, 12, 7);
  private queryEntityBuf: SimEntity[] = [];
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
    const col = worldsCol();
    const existing = await col.findOne({ id: this.mapId });
    let doc: WorldDoc;
    if (!existing) {
      doc = {
        id: this.mapId,
        seed: Math.floor(Math.random() * 2147483000) + 1,
        paused: false,
        bounds: { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 },
        expandedChunks: 0,
        modifiedChunks: [],
        berryTimers: [],
        torches: [],
        doorOwners: [],
        environment: { time: 0.28, weather: 'clear', timeFrozen: false, weatherFrozen: false },
        updatedAt: new Date(),
      };
      await col.insertOne(doc);
    } else {
      doc = existing;
    }

    this.seed = doc.seed | 0;
    this.paused = Boolean(doc.paused);
    this.blockStore.load(doc.modifiedChunks);

    this.berryTimers.clear();
    if (Array.isArray(doc.berryTimers)) {
      for (const [key, secs] of doc.berryTimers) {
        if (typeof key === 'string' && typeof secs === 'number') {
          this.berryTimers.set(key, secs);
        }
      }
    }

    this.bounds = doc.bounds ? { ...doc.bounds } : { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
    this.expandedChunks = Number(doc.expandedChunks || 0);

    this.terrain = new TerrainQuery(this.seed, this.blockStore);
    this.simulator = new EntitySimulator(this.terrain);

    this.torchMap.clear();
    if (Array.isArray(doc.torches)) {
      for (const t of doc.torches) {
        if (t && typeof t.x === 'number') {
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
    if (Array.isArray(doc.doorOwners)) {
      for (const [k, ownerId] of doc.doorOwners) {
        if (typeof k === 'string' && typeof ownerId === 'string') {
          this.doorOwners.set(k, ownerId);
        }
      }
    }

    this.doorLocks.clear();
    if (Array.isArray(doc.doorLocks)) {
      for (const [k, locked] of doc.doorLocks) {
        if (typeof k === 'string' && typeof locked === 'boolean') {
          this.doorLocks.set(k, locked);
        }
      }
    }

    this.beds.clear();
    this.bedCellToId.clear();
    this.wireAxes.clear();
    this.blockColors.clear();
    this.programmableBlocks.clear();
    this.pendingWireAxisChanges.length = 0;
    this.pendingLampColorChanges.length = 0;
    if (Array.isArray(doc.beds)) {
      for (const bed of doc.beds) {
        if (bed && typeof bed.id === 'string' && Array.isArray(bed.cells)) {
          this.beds.set(bed.id, bed);
          for (const [cx, cy, cz] of bed.cells) {
            this.bedCellToId.set(`${cx},${cy},${cz}`, bed.id);
          }
        }
      }
    }

    this.wireAxes.clear();
    if (Array.isArray(doc.wireAxes)) {
      for (const [k, axis] of doc.wireAxes) {
        if (typeof k === 'string' && (axis === 'x' || axis === 'y' || axis === 'z')) {
          this.wireAxes.set(k, axis);
        }
      }
    }

    this.blockColors.clear();
    if (Array.isArray(doc.blockColors)) {
      for (const [k, colorIdx] of doc.blockColors) {
        if (typeof k === 'string' && typeof colorIdx === 'number') {
          this.blockColors.set(k, colorIdx);
        }
      }
    }

    this.programmableBlocks.clear();
    if (Array.isArray(doc.programmableBlocks)) {
      for (const [k, cfg] of doc.programmableBlocks) {
        if (typeof k === 'string' && cfg && typeof cfg.x === 'number') {
          this.programmableBlocks.set(k, { ...cfg, timerAccum: 0 });
        }
      }
    }

    if (doc.environment) {
      this.environment = {
        time: typeof doc.environment.time === 'number' ? doc.environment.time : 0.28,
        weather: typeof doc.environment.weather === 'string' ? doc.environment.weather : 'clear',
        timeFrozen: Boolean(doc.environment.timeFrozen),
        weatherFrozen: Boolean(doc.environment.weatherFrozen),
      };
    }
    this.wasNight = this.isNightTime();
    this.entities.clear();

    const tickMs = Math.max(16, Math.floor(1000 / this.tickRateHz));
    this.tickTimer = setInterval(() => this.broadcastTick(), tickMs);
    this.saveTimer = setInterval(() => {
      void this.flushIfDirty();
    }, 15_000);
  }

  getSeed(): number {
    return this.seed;
  }

  getSpawnPoint(): { x: number; y: number; z: number } {
    const sy = getSurfaceHeight(this.seed, 4096, 4096);
    return { x: 4096.5, y: sy + 1.4, z: 4096.5 };
  }

  getWorldDeltas(cx: number, cy: number, cz: number, radius: number, yRadius: number) {
    return this.blockStore.getDeltasInWindow(cx, cy, cz, radius, yRadius);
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
      seed: this.seed,
      widthBlocks: widthChunks * CHUNK_SIZE,
      depthBlocks: depthChunks * CHUNK_SIZE,
      minY: MIN_Y,
      maxY: MAX_Y,
      bounds: { ...this.bounds },
      expandedChunks: this.expandedChunks,
      modifiedBlocks: this.blockStore.size,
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
    this.pendingDoorLockChanges.length = 0;
    this.blockStore.clear();
    this.berryTimers.clear();
    this.torchMap.clear();
    this.doorOwners.clear();
    this.doorLocks.clear();
    this.beds.clear();
    this.bedCellToId.clear();
    this.wireAxes.clear();
    this.blockColors.clear();
    this.programmableBlocks.clear();
    this.pendingWireAxisChanges.length = 0;
    this.pendingLampColorChanges.length = 0;

    // Clear saved player positions/inventories in MongoDB
    await playersCol().updateMany({}, { $unset: { savedState: '' }, $set: { updatedAt: new Date() } });

    // Create fresh world with brand-new random seed (MongoDB-only, zero disk files)
    this.seed = Math.floor(Math.random() * 2147483000) + 1;
    this.bounds = { minCx: 0, maxCx: 511, minCz: 0, maxCz: 511 };
    this.expandedChunks = 0;
    this.environment = { time: 0.25, weather: 'clear', timeFrozen: false, weatherFrozen: false };
    this.paused = false;
    this.wasNight = this.isNightTime();

    this.terrain = new TerrainQuery(this.seed, this.blockStore);
    this.simulator = new EntitySimulator(this.terrain);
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
    const allPlayers = Array.from(this.clients.values()).map((c) => c.player);
    if (this.simulator.ensureWildlifeNear(this.entities, px, py, pz, this.isNightTime(), allPlayers)) {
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
          const [bx, by, bz] = key.split(',').map(Number);
          if (this.blockStore.get(bx, by, bz) === BERRY_BUSH_EMPTY) {
            this.blockStore.set(bx, by, bz, BERRY_BUSH_RIPE);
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

    const alivePlayers = players.filter((c) => !c.player.dead && c.player.hp > 0).map((c) => c.player);
    const simResult = this.simulator.simulate(
      this.entities,
      alivePlayers,
      dt,
      nowNight,
      this.environment.weather
    );
    if (simResult.dirty) this.dirty = true;

    for (const dmg of simResult.playerDamages) {
      const targetConn = this.clients.get(dmg.playerId);
      if (targetConn && targetConn.ws.readyState === WebSocket.OPEN && !targetConn.player.godMode && !targetConn.player.dead) {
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

    const spawn = this.getSpawnPoint();
    const player: LivePlayerState = {
      id: playerId,
      displayName,
      characterConfig,
      x: savedState?.x ?? spawn.x,
      y: savedState?.y ?? spawn.y,
      z: savedState?.z ?? spawn.z,
      yaw: savedState?.yaw ?? 0,
      pitch: savedState?.pitch ?? 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: savedState?.hp ?? 20,
      maxHp: savedState?.maxHp ?? 20,
      heldItem: null,
      leftHandTorch: false,
      swinging: false,
      eating: false,
      godMode: false,
      dead: false,
      seq: 0,
      updatedAt: Date.now(),
    };

    const knownTorches = new Map<string, string>();
    for (const [k, t] of this.torchMap.entries()) {
      knownTorches.set(k, `${t.nx},${t.ny},${t.nz}`);
    }

    this.clients.set(playerId, {
      ws,
      role,
      player,
      lastInventory: savedState?.inventory,
      thirdPerson: savedState?.thirdPerson,
      knownEntities: new Map(),
      knownTorches,
      knownDrops: new Set(),
    });

    this.ensureWildlifeNear(player.x, player.y, player.z);

    const torches = Array.from(this.torchMap.values());
    const doorOwners = Array.from(this.doorOwners.entries());
    const doorLocks = Array.from(this.doorLocks.entries());
    const beds = Array.from(this.beds.values());
    const wireAxes = Array.from(this.wireAxes.entries());
    const blockColors = Array.from(this.blockColors.entries());
    const programmableBlocks = Array.from(this.programmableBlocks.entries());

    this.sendJson(ws, {
      type: 'welcome',
      playerId,
      playerRole: role,
      infiniteResources: role === 'owner',
      mapId: this.mapId,
      seed: this.seed,
      tickRateHz: this.tickRateHz,
      interestRadius: this.interestRadius,
      environment: this.getEnvironment(),
      torches,
      doorOwners,
      doorLocks,
      beds,
      wireAxes,
      blockColors,
      programmableBlocks,
      savedState,
      serverTime: Date.now(),
    });
  }

  removeClient(playerId: string, ws?: WebSocket): number {
    const existing = this.clients.get(playerId);
    if (existing && (!ws || existing.ws === ws)) {
      this.clients.delete(playerId);
    }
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
      const wasDead = Boolean(p.dead);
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
      if (
        msg.heldItem === null ||
        (typeof msg.heldItem === 'number' && Number.isFinite(msg.heldItem)) ||
        (typeof msg.heldItem === 'string' && msg.heldItem.length > 0 && msg.heldItem.length <= 64)
      ) {
        p.heldItem = msg.heldItem;
      }
      if (typeof msg.leftHandTorch === 'boolean') p.leftHandTorch = msg.leftHandTorch;
      if (typeof msg.swinging === 'boolean') p.swinging = msg.swinging;
      if (typeof msg.eating === 'boolean') p.eating = msg.eating;
      if (typeof msg.godMode === 'boolean') {
        p.godMode = conn.role === 'owner' || conn.role === 'admin' ? msg.godMode : false;
      }
      const isDead = typeof msg.dead === 'boolean' ? msg.dead : p.hp <= 0;
      p.dead = isDead;
      if (typeof msg.seq === 'number') p.seq = msg.seq;
      if (msg.inventory !== undefined) conn.lastInventory = msg.inventory;
      if (typeof msg.thirdPerson === 'boolean') conn.thirdPerson = msg.thirdPerson;
      p.updatedAt = Date.now();
      if (!wasDead && isDead) {
        const corpseId = `corpse-${playerId}-${p.updatedAt}`;
        this.corpses.set(corpseId, {
          id: corpseId,
          playerId,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          characterConfig: p.characterConfig,
          createdAt: p.updatedAt,
          expiresAt: p.updatedAt + MapRoom.CORPSE_TTL_MS,
        });
      }
      this.expandBoundsForPlayer(p.x, p.z);
    } else if (msg.type === 'save_game') {
      void this.handleSaveGame(conn, msg.state as Record<string, unknown> | undefined);
    } else if (msg.type === 'attack_player') {
      const targetPlayerId = typeof msg.targetPlayerId === 'string' ? msg.targetPlayerId : '';
      if (!targetPlayerId || targetPlayerId === playerId) return;
      const targetConn = this.clients.get(targetPlayerId);
      if (
        !targetConn ||
        targetConn.player.godMode ||
        targetConn.player.dead ||
        targetConn.player.hp <= 0 ||
        targetConn.ws.readyState !== WebSocket.OPEN
      ) {
        return;
      }
      const dx = targetConn.player.x - conn.player.x;
      const dy = targetConn.player.y - conn.player.y;
      const dz = targetConn.player.z - conn.player.z;
      if (dx * dx + dy * dy + dz * dz > 6 * 6) return;
      const dmg = Math.max(1, Math.min(10, Number(msg.damage) || 3));
      const d = Math.hypot(dx, dz) || 1;
      const kx = typeof msg.knockbackX === 'number' && Number.isFinite(msg.knockbackX) ? msg.knockbackX : dx / d;
      const kz = typeof msg.knockbackZ === 'number' && Number.isFinite(msg.knockbackZ) ? msg.knockbackZ : dz / d;
      this.sendJson(targetConn.ws, {
        type: 'player_damage',
        amount: dmg,
        knockbackX: kx,
        knockbackZ: kz,
        attackerKind: 'player',
        attackerId: playerId,
      });
    } else if (msg.type === 'attack_entity') {
      const entityId = typeof msg.entityId === 'string' ? msg.entityId : '';
      const dmg = Math.max(1, Math.min(20, Number(msg.damage) || 3));
      const ent = this.entities.get(entityId);
      if (ent) {
        ent.hp -= dmg;
        this.dirty = true;
        if (ent.hp <= 0) {
          this.entities.delete(entityId);
          const now = Date.now();
          if (ent.kind === 'sheep') {
            const woolDropId = `drop-${uuidv4().slice(0, 8)}`;
            this.drops.set(woolDropId, {
              id: woolDropId,
              type: 15, // WOOL
              count: 1 + (Math.random() < 0.5 ? 1 : 0),
              x: ent.x,
              y: ent.y + 0.5,
              z: ent.z,
              playerId,
              updatedAt: now,
            });
            const meatDropId = `drop-${uuidv4().slice(0, 8)}`;
            this.drops.set(meatDropId, {
              id: meatDropId,
              type: 'raw_meat',
              count: 1 + (Math.random() < 0.45 ? 1 : 0),
              x: ent.x + 0.15,
              y: ent.y + 0.55,
              z: ent.z,
              playerId,
              updatedAt: now,
            });
          } else {
            const dropId = `drop-${uuidv4().slice(0, 8)}`;
            this.drops.set(dropId, {
              id: dropId,
              type: Math.random() < 0.6 ? 4 : 2, // COBBLESTONE or DIRT
              count: 1,
              x: ent.x,
              y: ent.y + 0.5,
              z: ent.z,
              playerId,
              updatedAt: now,
            });
          }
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
        const existingType = this.blockStore.get(x, y, z);
        const isDoorExisting = existingType === 23 || existingType === 24 || existingType === 25 || existingType === 26;
        const isDoorNew = blockType === 23 || blockType === 24 || blockType === 25 || blockType === 26;
        const isBedExisting = existingType === 30 || existingType === 31;

        if (isBedExisting && blockType === 0) {
          const bedId = this.bedCellToId.get(key);
          const bed = bedId ? this.beds.get(bedId) : undefined;
          if (bed && bed.originalOwnerId !== playerId) {
            this.sendJson(conn.ws, { type: 'block_revert', x, y, z, blockType: existingType });
            return;
          }
        }

        if (isDoorExisting) {
          const ownerId = this.doorOwners.get(key);
          const isUnlocked = this.doorLocks.get(key) === false;
          const isBreaking = blockType === 0;
          const allowed =
            conn.role === 'owner' ||
            !ownerId ||
            ownerId === playerId ||
            (!isBreaking && isUnlocked);
          if (!allowed) {
            this.sendJson(conn.ws, { type: 'block_revert', x, y, z, blockType: existingType });
            return;
          }
          if (isBreaking) {
            this.doorOwners.delete(key);
            this.doorLocks.delete(key);
          }
        } else if (isDoorNew && !this.doorOwners.has(key)) {
          this.doorOwners.set(key, playerId);
          if (!this.doorLocks.has(key)) {
            this.doorLocks.set(key, true);
          }
        }

        this.blockStore.set(x, y, z, blockType);
        if (blockType === BERRY_BUSH_EMPTY) {
          this.berryTimers.set(key, 24 + Math.random() * 14);
        } else {
          this.berryTimers.delete(key);
        }
        if (blockType === WATER) {
          this.enqueueWaterFlow(x, y, z, 0);
        } else if (blockType === AIR) {
          this.programmableBlocks.delete(key);
          this.primedTnt.delete(key);
          this.wireAxes.delete(key);
          this.blockColors.delete(key);
          for (const [nx, ny, nz] of [[x + 1, y, z], [x - 1, y, z], [x, y, z + 1], [x, y, z - 1], [x, y + 1, z]]) {
            if (this.getBlockAt(nx, ny, nz) === WATER) {
              this.enqueueWaterFlow(nx, ny, nz, 0);
            }
          }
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
        if (!this._updatingRedstone) {
          if (this.isRedstoneConductive(blockType)) {
            this.updateRedstoneNetwork(x, y, z);
          } else if (blockType === AIR) {
            for (const [nx, ny, nz] of [
              [x + 1, y, z], [x - 1, y, z],
              [x, y + 1, z], [x, y - 1, z],
              [x, y, z + 1], [x, y, z - 1]
            ]) {
              if (this.isRedstoneConductive(this.getBlockAt(nx, ny, nz))) {
                this.updateRedstoneNetwork(nx, ny, nz);
                break;
              }
            }
          }
        }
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
    } else if (msg.type === 'door_lock') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const locked = Boolean(msg.locked);
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)) {
        const key = `${x},${y},${z}`;
        const ownerId = this.doorOwners.get(key);
        if (conn.role !== 'owner' && ownerId && ownerId !== playerId) {
          return;
        }
        this.doorLocks.set(key, locked);
        this.doorLocks.set(`${x},${y + 1},${z}`, locked);
        this.dirty = true;
        this.pendingDoorLockChanges.push({ x, y, z, locked, playerId });
      }
    } else if (msg.type === 'bed_upsert') {
      const raw = msg.bed as Partial<BedTelepadRecord> | undefined;
      if (!raw || typeof raw.id !== 'string' || !Array.isArray(raw.cells) || raw.cells.length === 0) return;
      const existing = this.beds.get(raw.id);
      if (existing && existing.originalOwnerId !== playerId) {
        return;
      }
      const origId = existing ? existing.originalOwnerId : playerId;
      const origName = existing
        ? existing.originalOwnerName
        : (conn.player.displayName || String(raw.originalOwnerName || 'Player'));
      const ownersSet = new Set<string>(
        Array.isArray(raw.owners) ? raw.owners.filter((o): o is string => typeof o === 'string' && o.length > 0) : []
      );
      ownersSet.add(origId);
      const record: BedTelepadRecord = {
        id: raw.id,
        x: Number(raw.x) || 0,
        y: Number(raw.y) || 0,
        z: Number(raw.z) || 0,
        spawnX: Number(raw.spawnX) || (Number(raw.x) + 0.5),
        spawnY: Number(raw.spawnY) || (Number(raw.y) + 1),
        spawnZ: Number(raw.spawnZ) || (Number(raw.z) + 0.5),
        name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim().slice(0, 32) : `Bed (${Number(raw.x) || 0}, ${Number(raw.z) || 0})`,
        originalOwnerId: origId,
        originalOwnerName: origName,
        owners: Array.from(ownersSet),
        cells: raw.cells.map((c) => [Number(c[0]) | 0, Number(c[1]) | 0, Number(c[2]) | 0]),
      };
      if (existing) {
        for (const [cx, cy, cz] of existing.cells) {
          this.bedCellToId.delete(`${cx},${cy},${cz}`);
        }
      }
      this.beds.set(record.id, record);
      for (const [cx, cy, cz] of record.cells) {
        this.bedCellToId.set(`${cx},${cy},${cz}`, record.id);
      }
      this.dirty = true;
      for (const client of this.clients.values()) {
        if (client.player.id !== playerId) {
          this.sendJson(client.ws, { type: 'bed_upsert', bed: record });
        }
      }
    } else if (msg.type === 'bed_delete') {
      const bedId = typeof msg.bedId === 'string' ? msg.bedId : '';
      const existing = this.beds.get(bedId);
      if (!existing || existing.originalOwnerId !== playerId) {
        return;
      }
      for (const [cx, cy, cz] of existing.cells) {
        this.bedCellToId.delete(`${cx},${cy},${cz}`);
      }
      this.beds.delete(bedId);
      this.dirty = true;
      for (const client of this.clients.values()) {
        if (client.player.id !== playerId) {
          this.sendJson(client.ws, { type: 'bed_delete', bedId });
        }
      }
    } else if (msg.type === 'drop_spawn') {
      const id = typeof msg.id === 'string' ? msg.id : '';
      if (!id) return;
      const rawType = msg.itemType;
      const itemType =
        typeof rawType === 'string' && rawType.length > 0 && rawType.length <= 64
          ? rawType
          : Number(rawType) || 0;
      this.drops.set(id, {
        id,
        type: itemType,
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
      if (typeof msg.ping === 'boolean' || msg.type === 'ping') {
        conn.player.updatedAt = Date.now();
      }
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
    } else if (msg.type === 'tnt_ignite') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)) {
        const key = `${x},${y},${z}`;
        if (!this.primedTnt.has(key) && this.getBlockAt(x, y, z) === TNT) {
          this.primedTnt.set(key, { x, y, z, explodeAtMs: Date.now() + 2000, playerId });
        }
      }
    } else if (msg.type === 'programmable_update') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z)) {
        const key = `${x},${y},${z}`;
        this.programmableBlocks.set(key, {
          x,
          y,
          z,
          mode: typeof msg.mode === 'string' ? msg.mode : 'clock',
          intervalMs: Math.max(250, Math.min(30000, Number(msg.intervalMs) || 1000)),
          gateType: typeof msg.gateType === 'string' ? msg.gateType : 'OR',
          actionType: typeof msg.actionType === 'string' ? msg.actionType : 'redstone',
          timerAccum: 0,
          outputOn: Boolean(msg.outputOn),
        });
        this.dirty = true;
        this.updateRedstoneNetwork(x, y, z);
      }
    } else if (msg.type === 'wire_axis') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const axis = msg.axis;
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) && (axis === 'x' || axis === 'y' || axis === 'z')) {
        this.wireAxes.set(`${x},${y},${z}`, axis);
        this.dirty = true;
        this.pendingWireAxisChanges.push({ x, y, z, axis });
        this.updateRedstoneNetwork(x, y, z);
      }
    } else if (msg.type === 'lamp_color') {
      const x = Number(msg.x);
      const y = Number(msg.y);
      const z = Number(msg.z);
      const colorIdx = Number(msg.colorIdx);
      if (Number.isInteger(x) && Number.isInteger(y) && Number.isInteger(z) && Number.isInteger(colorIdx)) {
        this.blockColors.set(`${x},${y},${z}`, colorIdx);
        this.dirty = true;
        this.pendingLampColorChanges.push({ x, y, z, colorIdx });
      }
    }
  }

  private isRedstoneConductive(type: number): boolean {
    return (
      type === REDSTONE_WIRE ||
      type === REDSTONE_WIRE_ON ||
      type === LEVER_OFF ||
      type === LEVER_ON ||
      type === REDSTONE_LAMP_OFF ||
      type === REDSTONE_LAMP_ON ||
      type === PROGRAMMABLE_BLOCK ||
      type === TNT
    );
  }

  private getWireNeighbors(x: number, y: number, z: number, type: number): Array<[number, number, number]> {
    if (type === REDSTONE_WIRE || type === REDSTONE_WIRE_ON) {
      const axis = this.wireAxes.get(`${x},${y},${z}`) || 'x';
      if (axis === 'x') return [[x + 1, y, z], [x - 1, y, z]];
      if (axis === 'z') return [[x, y, z + 1], [x, y, z - 1]];
      return [[x, y + 1, z], [x, y - 1, z]];
    }
    return [
      [x + 1, y, z], [x - 1, y, z],
      [x, y + 1, z], [x, y - 1, z],
      [x, y, z + 1], [x, y, z - 1],
    ];
  }

  private canWireConnect(fromX: number, fromY: number, fromZ: number, _fromType: number, toX: number, toY: number, toZ: number, toType: number): boolean {
    if (toType === REDSTONE_WIRE || toType === REDSTONE_WIRE_ON) {
      const axis = this.wireAxes.get(`${toX},${toY},${toZ}`) || 'x';
      if (axis === 'x' && (toY !== fromY || toZ !== fromZ)) return false;
      if (axis === 'z' && (toY !== fromY || toX !== fromX)) return false;
      if (axis === 'y' && (toX !== fromX || toZ !== fromZ)) return false;
    }
    return true;
  }

  private updateRedstoneNetwork(startX: number, startY: number, startZ: number, depth = 0): void {
    if (this._updatingRedstone || depth > 8) return;
    this._updatingRedstone = true;
    const changedGates: Array<[number, number, number]> = [];
    try {
      const sources: Array<[number, number, number, number]> = [];
      const scanned = new Set<string>();
      const scanQ: Array<[number, number, number]> = [[startX, startY, startZ]];
      scanned.add(`${startX},${startY},${startZ}`);
      while (scanQ.length > 0 && scanned.size < 2048) {
        const [cx, cy, cz] = scanQ.shift()!;
        const b = this.getBlockAt(cx, cy, cz);
        const key = `${cx},${cy},${cz}`;
        const prog = this.programmableBlocks.get(key);
        if (b === LEVER_ON || (b === PROGRAMMABLE_BLOCK && prog?.outputOn)) {
          sources.push([cx, cy, cz, 1000]);
        }
        const nbs = this.getWireNeighbors(cx, cy, cz, b);
        for (const [nx, ny, nz] of nbs) {
          if (ny < MIN_Y || ny >= MAX_Y) continue;
          const nk = `${nx},${ny},${nz}`;
          if (scanned.has(nk)) continue;
          const nb = this.getBlockAt(nx, ny, nz);
          if (this.isRedstoneConductive(nb) && this.canWireConnect(cx, cy, cz, b, nx, ny, nz, nb)) {
            scanned.add(nk);
            scanQ.push([nx, ny, nz]);
          }
        }
      }

      const powerMap = new Map<string, number>();
      const gateInputPowered = new Set<string>();
      const bfsQ: Array<[number, number, number, number]> = [];
      for (const [sx, sy, sz, p] of sources) {
        powerMap.set(`${sx},${sy},${sz}`, p);
        bfsQ.push([sx, sy, sz, p]);
      }
      while (bfsQ.length > 0) {
        const [cx, cy, cz, p] = bfsQ.shift()!;
        if (p <= 1) continue;
        const cb = this.getBlockAt(cx, cy, cz);
        const nbs = this.getWireNeighbors(cx, cy, cz, cb);
        for (const [nx, ny, nz] of nbs) {
          if (ny < MIN_Y || ny >= MAX_Y) continue;
          const nk = `${nx},${ny},${nz}`;
          const nb = this.getBlockAt(nx, ny, nz);
          if (!this.isRedstoneConductive(nb)) continue;
          if (!this.canWireConnect(cx, cy, cz, cb, nx, ny, nz, nb)) continue;
          if (nb === PROGRAMMABLE_BLOCK) {
            gateInputPowered.add(nk);
          }
          const nextP = p - 1;
          if ((powerMap.get(nk) || 0) < nextP) {
            powerMap.set(nk, nextP);
            if (
              nb === REDSTONE_WIRE ||
              nb === REDSTONE_WIRE_ON ||
              nb === LEVER_ON ||
              nb === LEVER_OFF
            ) {
              bfsQ.push([nx, ny, nz, nextP]);
            }
          }
        }
      }

      const now = Date.now();
      for (const key of scanned) {
        const [bx, by, bz] = key.split(',').map(Number);
        const b = this.getBlockAt(bx, by, bz);
        const powered = (powerMap.get(key) || 0) > 0;
        let nextType: number | null = null;
        if (b === REDSTONE_WIRE && powered) nextType = REDSTONE_WIRE_ON;
        else if (b === REDSTONE_WIRE_ON && !powered) nextType = REDSTONE_WIRE;
        else if (b === REDSTONE_LAMP_OFF && powered) nextType = REDSTONE_LAMP_ON;
        else if (b === REDSTONE_LAMP_ON && !powered) nextType = REDSTONE_LAMP_OFF;
        else if (b === TNT && powered) {
          if (!this.primedTnt.has(key)) {
            this.primedTnt.set(key, { x: bx, y: by, z: bz, explodeAtMs: now + 2000, playerId: 'system' });
          }
        } else if (b === PROGRAMMABLE_BLOCK) {
          const cfg = this.programmableBlocks.get(key);
          if (cfg && cfg.mode === 'gate') {
            const hasExtInput = gateInputPowered.has(key);
            const nextOut = cfg.gateType === 'NOT' ? !hasExtInput : hasExtInput;
            if (cfg.outputOn !== nextOut) {
              cfg.outputOn = nextOut;
              this.dirty = true;
              changedGates.push([bx, by, bz]);
            }
          }
        }

        if (nextType !== null) {
          this.blockStore.set(bx, by, bz, nextType);
          this.dirty = true;
          this.pendingBlockChanges.push({ x: bx, y: by, z: bz, type: nextType, playerId: 'system', timestamp: now });
        }
      }
    } finally {
      this._updatingRedstone = false;
    }
    for (const [gx, gy, gz] of changedGates) {
      this.updateRedstoneNetwork(gx, gy, gz, depth + 1);
    }
  }

  private getBlockAt(x: number, y: number, z: number): number {
    if (this.terrain && typeof this.terrain.getBlock === 'function') {
      return this.terrain.getBlock(x, y, z);
    }
    return this.blockStore.get(x, y, z) ?? AIR;
  }

  private enqueueWaterFlow(x: number, y: number, z: number, depth = 0): void {
    if (y < MIN_Y || y >= MAX_Y) return;
    const key = `${x},${y},${z}`;
    if (this.waterFlowSeen.has(key)) return;
    this.waterFlowSeen.add(key);
    this.waterFlowQueue.push({ x, y, z, depth });
  }

  private stepWaterFlow(maxOps = 24): void {
    let ops = 0;
    while (this.waterFlowQueue.length > 0 && ops < maxOps) {
      const cell = this.waterFlowQueue.shift()!;
      this.waterFlowSeen.delete(`${cell.x},${cell.y},${cell.z}`);
      if (this.getBlockAt(cell.x, cell.y, cell.z) !== WATER) continue;
      ops++;

      if (cell.y > MIN_Y + 1 && this.getBlockAt(cell.x, cell.y - 1, cell.z) === AIR) {
        this.blockStore.set(cell.x, cell.y - 1, cell.z, WATER);
        this.dirty = true;
        this.pendingBlockChanges.push({
          x: cell.x,
          y: cell.y - 1,
          z: cell.z,
          type: WATER,
          playerId: 'system',
          timestamp: Date.now(),
        });
        this.enqueueWaterFlow(cell.x, cell.y - 1, cell.z, 0);
        continue;
      }

      if (cell.depth < 7) {
        for (const [nx, ny, nz] of [
          [cell.x + 1, cell.y, cell.z],
          [cell.x - 1, cell.y, cell.z],
          [cell.x, cell.y, cell.z + 1],
          [cell.x, cell.y, cell.z - 1],
        ]) {
          if (this.getBlockAt(nx, ny, nz) === AIR) {
            this.blockStore.set(nx, ny, nz, WATER);
            this.dirty = true;
            this.pendingBlockChanges.push({
              x: nx,
              y: ny,
              z: nz,
              type: WATER,
              playerId: 'system',
              timestamp: Date.now(),
            });
            this.enqueueWaterFlow(nx, ny, nz, cell.depth + 1);
          }
        }
      }
    }
  }

  private explodeAt(cx: number, cy: number, cz: number, radius = 3.5, playerId = 'system'): void {
    const rCeil = Math.ceil(radius);
    const rSq = radius * radius;
    const now = Date.now();
    for (let dx = -rCeil; dx <= rCeil; dx++) {
      for (let dy = -rCeil; dy <= rCeil; dy++) {
        for (let dz = -rCeil; dz <= rCeil; dz++) {
          if (dx * dx + dy * dy + dz * dz > rSq) continue;
          const bx = cx + dx;
          const by = cy + dy;
          const bz = cz + dz;
          if (by <= MIN_Y || by >= MAX_Y) continue;
          const b = this.getBlockAt(bx, by, bz);
          if (b === AIR) continue;
          if (b === TNT && !(dx === 0 && dy === 0 && dz === 0)) {
            const k = `${bx},${by},${bz}`;
            if (!this.primedTnt.has(k)) {
              this.primedTnt.set(k, { x: bx, y: by, z: bz, explodeAtMs: now + 350, playerId });
            }
            continue;
          }
          this.blockStore.set(bx, by, bz, AIR);
          this.dirty = true;
          this.pendingBlockChanges.push({ x: bx, y: by, z: bz, type: AIR, playerId: 'system', timestamp: now });
        }
      }
    }
    this.pendingExplosions.push({ x: cx, y: cy, z: cz, radius });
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
      this.pendingDoorLockChanges.length = 0;
      this.removedDropIds.length = 0;
      return;
    }

    const nowMs = Date.now();
    for (const [id, c] of this.clients.entries()) {
      if (c.ws.readyState !== WebSocket.OPEN || nowMs - c.player.updatedAt > 10_000) {
        try {
          c.ws.terminate();
        } catch {
          // ignore
        }
        this.clients.delete(id);
      }
    }

    if (this.clients.size === 0) {
      this.pendingBlockChanges.length = 0;
      this.pendingTorchChanges.length = 0;
      this.pendingDoorLockChanges.length = 0;
      this.removedDropIds.length = 0;
      return;
    }

    // Active players present: simulate entities only within 0.5 KM (500 blocks) of each player
    this.simulateEntities(dt);

    if (this.tickCount % 3 === 0 && this.waterFlowQueue.length > 0) {
      this.stepWaterFlow(24);
    }
    if (this.primedTnt.size > 0) {
      for (const [key, tnt] of this.primedTnt.entries()) {
        if (nowMs >= tnt.explodeAtMs) {
          this.primedTnt.delete(key);
          this.explodeAt(tnt.x, tnt.y, tnt.z, 3.5, tnt.playerId);
        }
      }
    }
    if (this.programmableBlocks.size > 0) {
      for (const [key, cfg] of this.programmableBlocks.entries()) {
        if (cfg.mode !== 'clock') continue;
        cfg.timerAccum = (cfg.timerAccum || 0) + dt * 1000;
        if (cfg.timerAccum >= (cfg.intervalMs || 1000)) {
          cfg.timerAccum = 0;
          cfg.outputOn = !cfg.outputOn;
          this.dirty = true;
          if (this.getBlockAt(cfg.x, cfg.y, cfg.z) === PROGRAMMABLE_BLOCK) {
            this.updateRedstoneNetwork(cfg.x, cfg.y, cfg.z);
          } else {
            this.programmableBlocks.delete(key);
          }
        }
      }
    }

    const allPlayers: LivePlayerState[] = [];
    let sumX = 0;
    let sumZ = 0;
    for (const c of this.clients.values()) {
      allPlayers.push(c.player);
      sumX += c.player.x;
      sumZ += c.player.z;
    }

    // Quadtree O(log N) interest management + delta-only entity replication
    this.entityInterestTree.clear(sumX / allPlayers.length, sumZ / allPlayers.length, 4096);
    for (const e of this.entities.values()) {
      this.entityInterestTree.insert(e);
    }

    const serverTime = Date.now();
    for (const [cid, corpse] of this.corpses.entries()) {
      if (corpse.expiresAt <= serverTime) {
        this.corpses.delete(cid);
      }
    }

    for (const conn of this.clients.values()) {
      if (conn.ws.readyState !== WebSocket.OPEN) continue;

      const nearbyPlayers: LivePlayerState[] = [];
      for (const p of allPlayers) {
        if (p.id === conn.player.id) continue;
        if (p.dead || p.hp <= 0) continue;
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, p.x, p.y, p.z, this.interestRadius)) {
          nearbyPlayers.push(p);
        }
      }

      this.queryEntityBuf.length = 0;
      this.entityInterestTree.queryRadius(conn.player.x, conn.player.z, this.interestRadius, this.queryEntityBuf);
      const changedEntities: LiveEntityState[] = [];
      const seenEntityIds = new Set<string>();

      for (const e of this.queryEntityBuf) {
        seenEntityIds.add(e.id);
        const qx = Math.round(e.x * 50) / 50;
        const qy = Math.round(e.y * 50) / 50;
        const qz = Math.round(e.z * 50) / 50;
        const qyaw = Math.round(e.yaw * 100) / 100;
        const sig = `${qx},${qy},${qz},${qyaw},${e.hp},${e.state || 'idle'}`;
        if (conn.knownEntities.get(e.id) !== sig) {
          conn.knownEntities.set(e.id, sig);
          changedEntities.push({
            id: e.id,
            kind: e.kind,
            x: qx,
            y: qy,
            z: qz,
            yaw: qyaw,
            vx: Math.round(e.vx * 20) / 20,
            vy: Math.round(e.vy * 20) / 20,
            vz: Math.round(e.vz * 20) / 20,
            hp: e.hp,
            maxHp: e.maxHp,
            state: e.state,
            variant: e.variant,
          });
        }
      }

      const removedEntityIds: string[] = [];
      for (const knownId of conn.knownEntities.keys()) {
        if (!seenEntityIds.has(knownId)) {
          conn.knownEntities.delete(knownId);
          removedEntityIds.push(knownId);
        }
      }

      const blockChanges: BlockChange[] = [];
      for (const b of this.pendingBlockChanges) {
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, b.x + 0.5, b.y + 0.5, b.z + 0.5, this.interestRadius)) {
          blockChanges.push(b);
        }
      }

      const nearbyDrops: LiveDropState[] = [];
      const seenDropIds = new Set<string>();
      for (const d of this.drops.values()) {
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, d.x, d.y, d.z, this.interestRadius)) {
          seenDropIds.add(d.id);
          if (!conn.knownDrops.has(d.id)) {
            conn.knownDrops.add(d.id);
            nearbyDrops.push(d);
          }
        }
      }
      const removedDropIds: string[] = [];
      for (const knownDropId of conn.knownDrops) {
        if (!seenDropIds.has(knownDropId)) {
          conn.knownDrops.delete(knownDropId);
          removedDropIds.push(knownDropId);
        }
      }

      const pendingTorchByKey = new Map<string, TorchChange>();
      for (const tc of this.pendingTorchChanges) {
        pendingTorchByKey.set(`${tc.x},${tc.y},${tc.z}`, tc);
      }

      const nearbyTorches: TorchChange[] = [];
      const seenTorchKeys = new Set<string>();
      for (const [key, t] of this.torchMap.entries()) {
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, t.x + 0.5, t.y + 0.5, t.z + 0.5, this.interestRadius)) {
          seenTorchKeys.add(key);
          const sig = `${t.nx},${t.ny},${t.nz}`;
          if (conn.knownTorches.get(key) !== sig) {
            conn.knownTorches.set(key, sig);
            const pending = pendingTorchByKey.get(key);
            nearbyTorches.push({
              x: t.x,
              y: t.y,
              z: t.z,
              nx: t.nx,
              ny: t.ny,
              nz: t.nz,
              action: 'add',
              playerId: pending?.playerId || 'server',
            });
          }
        }
      }
      for (const knownKey of conn.knownTorches.keys()) {
        if (!seenTorchKeys.has(knownKey)) {
          conn.knownTorches.delete(knownKey);
          const [tx, ty, tz] = knownKey.split(',').map(Number);
          const pending = pendingTorchByKey.get(knownKey);
          nearbyTorches.push({
            x: tx,
            y: ty,
            z: tz,
            action: 'remove',
            playerId: pending?.playerId || 'server',
          });
        }
      }

      const nearbyCorpses = [];
      for (const corpse of this.corpses.values()) {
        if (isWithinRadius(conn.player.x, conn.player.y, conn.player.z, corpse.x, corpse.y, corpse.z, this.interestRadius)) {
          nearbyCorpses.push({
            id: corpse.id,
            x: corpse.x,
            y: corpse.y,
            z: corpse.z,
            yaw: corpse.yaw,
            characterConfig: corpse.characterConfig,
            remainingMs: Math.max(0, corpse.expiresAt - serverTime),
          });
        }
      }

      const nearbyDoorLocks = this.pendingDoorLockChanges.filter((dl) =>
        isWithinRadius(conn.player.x, conn.player.y, conn.player.z, dl.x + 0.5, dl.y + 0.5, dl.z + 0.5, this.interestRadius)
      );

      this.sendJson(conn.ws, {
        type: 'tick',
        tick: this.tickCount,
        serverTime,
        environment: this.getEnvironment(),
        players: nearbyPlayers,
        corpses: nearbyCorpses,
        entityDelta: true,
        entities: changedEntities,
        removedEntityIds,
        drops: nearbyDrops,
        removedDropIds,
        blockChanges,
        torchChanges: nearbyTorches,
        doorLockChanges: nearbyDoorLocks,
        explosions: this.pendingExplosions,
        wireAxisChanges: this.pendingWireAxisChanges,
        lampColorChanges: this.pendingLampColorChanges,
      });
    }

    this.pendingBlockChanges.length = 0;
    this.pendingTorchChanges.length = 0;
    this.pendingDoorLockChanges.length = 0;
    this.pendingExplosions.length = 0;
    this.pendingWireAxisChanges.length = 0;
    this.pendingLampColorChanges.length = 0;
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
    if (!isDatabaseConnected()) return;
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
    if (!this.dirty || !isDatabaseConnected()) return;
    this.dirty = false;

    const torches = Array.from(this.torchMap.values());
    const doorOwners = Array.from(this.doorOwners.entries());
    const doorLocks = Array.from(this.doorLocks.entries());
    const beds = Array.from(this.beds.values());
    const berryTimers = Array.from(this.berryTimers.entries());
    const wireAxes = Array.from(this.wireAxes.entries());
    const blockColors = Array.from(this.blockColors.entries());
    const programmableBlocks = Array.from(this.programmableBlocks.entries());

    const worldDoc: WorldDoc = {
      id: this.mapId,
      seed: this.seed,
      paused: this.paused,
      bounds: { ...this.bounds },
      expandedChunks: this.expandedChunks,
      modifiedChunks: this.blockStore.serialize(),
      berryTimers,
      torches,
      doorOwners,
      doorLocks,
      beds,
      wireAxes,
      blockColors,
      programmableBlocks,
      environment: { ...this.environment },
      updatedAt: new Date(),
    };

    await worldsCol().updateOne(
      { id: this.mapId },
      { $set: worldDoc },
      { upsert: true }
    );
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
