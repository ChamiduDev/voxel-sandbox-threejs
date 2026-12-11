import { WebSocket } from 'ws';
import {
  BlockChange,
  CharacterConfig,
  LiveEntityState,
  LivePlayerState,
  MapJsonState,
} from '../types.js';
import { createDefaultMapState, readMapFile, writeMapFile } from '../utils/mapStorage.js';
import { filterTickForPlayer } from './interest.js';

interface ClientConnection {
  ws: WebSocket;
  player: LivePlayerState;
}

export class MapRoom {
  public readonly mapId: string;
  private readonly interestRadius: number;
  private readonly tickRateHz: number;

  private clients = new Map<string, ClientConnection>();
  private entities = new Map<string, LiveEntityState>();
  private pendingBlockChanges: BlockChange[] = [];

  private mapState: MapJsonState | null = null;
  private blockMap = new Map<string, number>();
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

    this.blockMap.clear();
    for (const [x, y, z, type] of this.mapState.world.blocks) {
      this.blockMap.set(`${x},${y},${z}`, type);
    }

    const tickMs = Math.max(16, Math.floor(1000 / this.tickRateHz));
    this.tickTimer = setInterval(() => this.broadcastTick(), tickMs);
    this.saveTimer = setInterval(() => {
      void this.flushIfDirty();
    }, 10_000);
  }

  async reloadFromDisk(): Promise<void> {
    try {
      this.mapState = await readMapFile(this.mapId);
      this.blockMap.clear();
      for (const [x, y, z, type] of this.mapState.world.blocks) {
        this.blockMap.set(`${x},${y},${z}`, type);
      }
      this.dirty = false;
    } catch (err) {
      console.error(`Failed to reload map ${this.mapId}:`, err);
    }
  }

  addClient(
    ws: WebSocket,
    playerId: string,
    displayName: string,
    characterConfig: CharacterConfig | null
  ): void {
    const existing = this.clients.get(playerId);
    if (existing && existing.ws.readyState === WebSocket.OPEN) {
      existing.ws.close(4000, 'Replaced by new session');
    }

    const player: LivePlayerState = {
      id: playerId,
      displayName,
      characterConfig,
      x: 4096.5,
      y: 40,
      z: 4096.5,
      yaw: 0,
      pitch: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: 20,
      maxHp: 20,
      heldItem: 0,
      godMode: false,
      seq: 0,
      updatedAt: Date.now(),
    };

    this.clients.set(playerId, { ws, player });

    // Send lightweight welcome + tick configuration (map file itself is fetched from map-server)
    this.sendJson(ws, {
      type: 'welcome',
      playerId,
      mapId: this.mapId,
      tickRateHz: this.tickRateHz,
      interestRadius: this.interestRadius,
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
      if (typeof msg.heldItem === 'number') p.heldItem = msg.heldItem;
      if (typeof msg.godMode === 'boolean') p.godMode = msg.godMode;
      if (typeof msg.seq === 'number') p.seq = msg.seq;
      p.updatedAt = Date.now();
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
    } else if (msg.type === 'entity_sync' && Array.isArray(msg.entities)) {
      // Allows authoritative/host client or server simulation to sync mob states
      for (const item of msg.entities as Array<Record<string, unknown>>) {
        if (typeof item.id !== 'string' || typeof item.kind !== 'string') continue;
        this.entities.set(item.id, {
          id: item.id,
          kind: item.kind,
          x: Number(item.x) || 0,
          y: Number(item.y) || 0,
          z: Number(item.z) || 0,
          yaw: Number(item.yaw) || 0,
          vx: Number(item.vx) || 0,
          vy: Number(item.vy) || 0,
          vz: Number(item.vz) || 0,
          hp: Number(item.hp) || 10,
          maxHp: Number(item.maxHp) || 10,
        });
      }
    }
  }

  private broadcastTick(): void {
    if (this.clients.size === 0) {
      this.pendingBlockChanges.length = 0;
      return;
    }

    this.tickCount++;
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

      this.sendJson(conn.ws, {
        type: 'tick',
        tick: this.tickCount,
        serverTime,
        players: filtered.players,
        entities: filtered.entities,
        blockChanges: filtered.blockChanges,
      });
    }

    // Clear delta queue after broadcasting to all interested players
    this.pendingBlockChanges.length = 0;
  }

  async flushIfDirty(): Promise<void> {
    if (!this.dirty || !this.mapState) return;
    this.dirty = false;

    const blocks: Array<[number, number, number, number]> = [];
    for (const [key, type] of this.blockMap.entries()) {
      const [x, y, z] = key.split(',').map(Number);
      blocks.push([x, y, z, type]);
    }

    this.mapState.savedAt = Date.now();
    this.mapState.world.blocks = blocks;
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
