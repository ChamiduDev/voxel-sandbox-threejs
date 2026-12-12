import * as THREE from 'three';
import { ResourceManager } from './ResourceManager.js';
import { createPlayerTextures } from '../world/Textures.js';
import { BLOCK_DEFS } from '../world/World.js';

const DEFAULT_BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:12046';

export class GameClient {
  constructor({ scene, world, player, environment, hud, mobManager = null, torchManager = null }) {
    this.scene = scene;
    this.world = world;
    this.player = player;
    this.environment = environment;
    this.hud = hud;
    this.mobManager = mobManager;
    this.torchManager = torchManager;
    this.interaction = null;
    this.resources = new ResourceManager();

    this.backendUrl = DEFAULT_BACKEND_URL;
    this.mapServerUrl = import.meta.env.VITE_MAP_SERVER_URL || 'http://localhost:12047';
    this.token = localStorage.getItem('voxel_auth_token') || null;
    this.user = null;
    this.worldInfo = { id: 'main-world', mapServerUrl: this.mapServerUrl };
    this.currentMap = null;

    this.ws = null;
    this.connected = false;
    this.sendTimer = 0;
    this.sendInterval = 1 / 20;
    this.seq = 0;
    this.pingMs = null;
    this.pingTimer = 0;
    this.onlinePlayers = [];
    this.onOnlinePlayersUpdate = null;
    this.onServerPaused = null;
    this.lastStreamCx = null;
    this.lastStreamCy = null;
    this.lastStreamCz = null;
    this.chunkAbortController = null;

    // Remote players rendered as simple colored voxel avatars, interpolated between backend ticks
    this.remoteGroup = new THREE.Group();
    this.remoteGroup.name = 'remote-players-group';
    this.scene.add(this.remoteGroup);
    this.remotePlayers = new Map();
    this.syncedDropIds = new Set();

    if (this.torchManager) {
      this.torchManager.onTorchChange = (tc) => {
        if (this.connected) {
          this.sendJson({ type: 'torch_change', ...tc });
        }
      };
    }
    this.entitySyncTimer = 0;

    if (this.mobManager) {
      this.mobManager.onAttackEntity = (entityId, damage) => {
        this.sendJson({ type: 'attack_entity', entityId, damage });
      };
    }

    // Hook mobManager.spawnDrop so dropped items sync across all players on the map
    if (this.mobManager && typeof this.mobManager.spawnDrop === 'function') {
      const origSpawnDrop = this.mobManager.spawnDrop.bind(this.mobManager);
      this.mobManager.spawnDrop = (type, count, x, y, z, netId = null) => {
        const drop = origSpawnDrop(type, count, x, y, z);
        if (drop) {
          drop.netId = netId || `${this.user?.id || 'local'}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
          this.syncedDropIds.add(drop.netId);
          if (!netId && this.connected) {
            this.sendJson({ type: 'drop_spawn', id: drop.netId, itemType: type, count, x, y, z });
          }
        }
        return drop;
      };
    }

    // Forward local block edits to backend and play synced SFX without modifying World.js
    this.applyingRemote = false;
    const origSetBlock = this.world.setBlock.bind(this.world);
    this.world.setBlock = (x, y, z, type, recordMod = true) => {
      const changed = origSetBlock(x, y, z, type, recordMod);
      if (changed && !this.applyingRemote && recordMod) {
        void this.resources.play3D(
          type === 0 ? 'mine' : 'place',
          x + 0.5,
          y + 0.5,
          z + 0.5,
          0.5
        );
        if (this.connected) {
          this.sendBlockChange(x, y, z, type);
        }
      }
      return changed;
    };

    // Play mining sound when player swings tool/hand (mob hits already play 'hurt' via MobManager)
    if (typeof this.player.swing === 'function') {
      const origSwing = this.player.swing.bind(this.player);
      this.player.swing = () => {
        origSwing();
        void this.resources.play3D(
          'mine',
          this.player.position.x,
          this.player.position.y + 1.2,
          this.player.position.z,
          0.4
        );
      };
    }

    // Play 3D sounds for blocks in GameClient
    const prevSetBlock = this.world.setBlock;
    // Also update 3D audio listener & ambience in update(dt)
    void this.syncResources();
  }

  async syncResources() {
    try {
      await this.resources.syncWithServer(this.mapServerUrl);
    } catch (err) {
      console.warn('[GameClient] Resource sync skipped:', err.message);
    }
  }

  getHeaders() {
    const headers = { 'Content-Type': 'application/json' };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    return headers;
  }

  async apiFetch(path, options = {}) {
    const res = await fetch(`${this.backendUrl}${path}`, {
      ...options,
      headers: { ...this.getHeaders(), ...(options.headers || {}) },
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `Request failed (${res.status})`);
    }
    return data;
  }

  isAdminOrOwner() {
    return this.user?.role === 'owner' || this.user?.role === 'admin';
  }

  isOwner() {
    return this.user?.role === 'owner';
  }

  async login(username, password) {
    const data = await this.apiFetch('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password }),
    });
    this.token = data.token;
    this.user = data.player;
    localStorage.setItem('voxel_auth_token', data.token);
    return data;
  }

  async loginWithGoogle(idToken) {
    const data = await this.apiFetch('/api/auth/google', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    });
    this.token = data.token;
    this.user = data.player;
    localStorage.setItem('voxel_auth_token', data.token);
    return data;
  }

  async fetchMe() {
    if (!this.token) return null;
    try {
      const data = await this.apiFetch('/api/player/me');
      this.user = data.player;
      if (data.world) {
        this.worldInfo = data.world;
        if (data.world.mapServerUrl) this.mapServerUrl = data.world.mapServerUrl;
      }
      return data.player;
    } catch {
      this.logout();
      return null;
    }
  }

  logout() {
    this.token = null;
    this.user = null;
    this.currentMap = null;
    localStorage.removeItem('voxel_auth_token');
    this.disconnectWs();
  }

  async saveCharacter(displayName, characterConfig) {
    const data = await this.apiFetch('/api/player/character', {
      method: 'PUT',
      body: JSON.stringify({ displayName, characterConfig }),
    });
    this.user = data.player;
    if (this.player && typeof this.player.applyCharacterConfig === 'function') {
      this.player.applyCharacterConfig(this.user?.characterConfig);
    }
    return data.player;
  }

  async getAdminPlayers() {
    const data = await this.apiFetch('/api/admin/players');
    return data.players || [];
  }

  async setPlayerRole(playerId, role) {
    return this.apiFetch(`/api/admin/players/${encodeURIComponent(playerId)}/role`, {
      method: 'PUT',
      body: JSON.stringify({ role }),
    });
  }

  async getAdminSettings() {
    const data = await this.apiFetch('/api/admin/settings');
    return { ...(data.environment || {}), worldStats: data.worldStats || null };
  }

  async updateAdminSettings(settings) {
    const data = await this.apiFetch('/api/admin/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    if (data.environment) this.applyRemoteEnvironment(data.environment);
    return { ...(data.environment || {}), worldStats: data.worldStats || null };
  }

  async resetWorld() {
    return this.apiFetch('/api/admin/world/reset', {
      method: 'POST',
    });
  }

  async enterServerWorld() {
    const mapId = this.worldInfo?.id || 'main-world';
    return this.enterMap({ id: mapId, name: 'Main World' });
  }

  /**
   * Downloads map JSON from the dedicated second server (map-server)
   * and applies it to the local world.
   */
  async downloadMapFromMapServer(mapId) {
    const res = await fetch(`${this.mapServerUrl}/maps/${encodeURIComponent(mapId)}/file`, {
      headers: { Authorization: `Bearer ${this.token}` },
    });
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err.error || 'Failed to download map file from map-server');
    }
    const mapJson = await res.json();
    if (mapJson.world) {
      this.world.applySavedState(mapJson.world);
    }
    if (mapJson.environment && this.environment) {
      if (typeof mapJson.environment.time === 'number') {
        this.environment.time = mapJson.environment.time % 1;
      }
      if (typeof mapJson.environment.weather === 'string') {
        this.environment.weather = mapJson.environment.weather;
        this.environment.applyWeatherTargets();
      }
    }
    return mapJson;
  }

  /**
   * Uploads current local world state JSON to the dedicated second server (map-server).
   */
  async uploadMapToMapServer(mapId) {
    const payload = {
      version: 1,
      savedAt: Date.now(),
      world: this.world.serializeState(),
      torches: this.torchManager ? this.torchManager.serialize() : [],
      environment: {
        time: this.environment ? this.environment.time : 0.25,
        weather: this.environment ? this.environment.weather : 'clear',
        timeFrozen: Boolean(this.environment?.timeFrozen),
        weatherFrozen: Boolean(this.environment?.weatherFrozen),
      },
    };
    const res = await fetch(`${this.mapServerUrl}/maps/${encodeURIComponent(mapId)}/upload`, {
      method: 'POST',
      headers: this.getHeaders(),
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || 'Failed to upload map file to map-server');
    }
    return data;
  }

  async fetchChunksAround(mapId, cx, cy, cz, radius = 5, yRadius = 4) {
    if (this.chunkAbortController) {
      this.chunkAbortController.abort();
    }
    const controller = new AbortController();
    this.chunkAbortController = controller;
    try {
      const res = await fetch(
        `${this.mapServerUrl}/maps/${encodeURIComponent(mapId)}/chunks?cx=${cx}&cy=${cy}&cz=${cz}&radius=${radius}&yRadius=${yRadius}`,
        {
          headers: { Authorization: `Bearer ${this.token}` },
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to stream chunks from map-server');
      }
      const data = await res.json();
      if (!this.world.streamingMode) {
        this.world.enableStreamingMode(data.worldSize || 8192, data.seed || 0);
      }
      for (const ch of data.chunks || []) {
        const chY = typeof ch.cy === 'number' ? ch.cy : 0;
        if (this.world.hasStreamingChunk(ch.cx, chY, ch.cz)) continue;
        const binStr = atob(ch.dataBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        this.world.setCubicChunkData(ch.cx, chY, ch.cz, bytes);
      }
      return data;
    } catch (err) {
      if (err?.name === 'AbortError') return null;
      throw err;
    } finally {
      if (this.chunkAbortController === controller) {
        this.chunkAbortController = null;
      }
    }
  }

  async enterMap(map) {
    this.currentMap = map;
    await this.syncResources();
    if (this.mobManager) this.mobManager.setRemoteControlled(true);

    const saved = this.user?.savedState;
    const startX = typeof saved?.x === 'number' ? saved.x : 4096.5;
    const startY = typeof saved?.y === 'number' ? saved.y : 24;
    const startZ = typeof saved?.z === 'number' ? saved.z : 4096.5;
    const startCx = Math.floor(startX / 16);
    const startCy = Math.floor(startY / 16);
    const startCz = Math.floor(startZ / 16);

    this.lastStreamCx = startCx;
    this.lastStreamCy = startCy;
    this.lastStreamCz = startCz;

    const initial = await this.fetchChunksAround(map.id, startCx, startCy, startCz, 4, 3);
    if (this.world.dirtyChunks) {
      for (const key of this.world.dirtyChunks) {
        const chunk = this.world.streamingChunks.get(key);
        if (chunk) this.world.buildChunkMesh(chunk);
      }
      this.world.dirtyChunks.clear();
    }
    if (saved) {
      await this.applySavedPlayerState(saved);
    } else if (initial?.spawn) {
      this.player.setSpawn(initial.spawn.x, initial.spawn.y, initial.spawn.z);
    }
    this.connectWs(map.id);
    void this.fetchChunksAround(map.id, startCx, startCy, startCz, 6, 5);
  }

  connectWs(mapId) {
    this.disconnectWs();
    if (!this.token || !mapId) return;

    const wsBase = this.backendUrl.replace(/^http/i, 'ws');
    const url = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
    this.ws = new WebSocket(url);

    this.ws.addEventListener('open', () => {
      this.connected = true;
      if (this.hud) this.hud.showToast(`Connected to ${this.currentMap?.name || 'Map'}`, 2.0);
    });

    this.ws.addEventListener('close', (ev) => {
      this.connected = false;
      this.clearRemotePlayers();
      if (ev.code === 4008 && this.onServerPaused) {
        this.onServerPaused(ev.reason || 'Server paused by Admin');
      }
    });

    this.ws.addEventListener('message', (event) => {
      this.handleWsMessage(event.data);
    });
  }

  disconnectWs() {
    this.connected = false;
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
    this.clearRemotePlayers();
  }

  clearRemotePlayers() {
    for (const rp of this.remotePlayers.values()) {
      this.remoteGroup.remove(rp.mesh);
    }
    this.remotePlayers.clear();
  }

  handleWsMessage(raw) {
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      return;
    }

    if (msg.type === 'player_damage') {
      if (this.player && !this.player.dead && !this.player.godMode) {
        const kb =
          typeof msg.knockbackX === 'number' && typeof msg.knockbackZ === 'number'
            ? { x: msg.knockbackX, z: msg.knockbackZ }
            : null;
        this.player.takeDamage(Number(msg.amount) || 2, kb);
      }
      return;
    }

    if (msg.type === 'npc_trade_result') {
      if (this.onNpcTradeResult) this.onNpcTradeResult(msg);
      return;
    }

    if (msg.type === 'pong') {
      if (typeof msg.clientTime === 'number') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
      }
      return;
    }

    if (msg.type === 'teleport') {
      if (typeof msg.x === 'number' && typeof msg.y === 'number' && typeof msg.z === 'number') {
        void this.teleportSelf(msg.x, msg.y, msg.z);
      }
      return;
    }

    if (msg.type === 'admin_online_players' && Array.isArray(msg.players)) {
      this.onlinePlayers = msg.players;
      if (this.onOnlinePlayersUpdate) this.onOnlinePlayersUpdate(msg.players);
      return;
    }

    if (msg.type === 'world_reset') {
      this.disconnectWs();
      alert(msg.message || 'World was destroyed and recreated. Returning to lobby.');
      window.location.reload();
      return;
    }

    if (msg.type === 'server_paused') {
      if (this.worldInfo) this.worldInfo.paused = true;
      if (this.onServerPaused) this.onServerPaused(msg.message || 'Server paused by Admin');
      return;
    }

    if (msg.type === 'save_ack') {
      if (this.hud && this._pendingSaveToast) {
        this._pendingSaveToast = false;
        const label =
          msg.scope === 'owner_all'
            ? `Saved Map + ${msg.savedPlayers || 1} Player(s) to Server!`
            : 'Saved Player Data to Server!';
        this.hud.showToast(label, 2.0);
      }
      return;
    }

    if (msg.type === 'welcome') {
      if (typeof msg.tickRateHz === 'number' && msg.tickRateHz > 0) {
        this.sendInterval = 1 / msg.tickRateHz;
      }
      const ownerFlag = this.isOwner();
      if (this.hud && typeof this.hud.setServerOwner === 'function') {
        this.hud.setServerOwner(ownerFlag);
      }
      if (this.player && typeof this.player.applyCharacterConfig === 'function') {
        this.player.applyCharacterConfig(this.user?.characterConfig);
      }
      if (this.interaction) {
        this.interaction.playerId = msg.playerId || this.user?.id || 'local';
        this.interaction.isServerOwner = ownerFlag;
      }
      if (Array.isArray(msg.doorOwners) && this.world?.doorOwners) {
        this.world.doorOwners.clear();
        for (const [k, ownerId] of msg.doorOwners) {
          this.world.doorOwners.set(k, ownerId);
        }
      }
      if (msg.environment) this.applyRemoteEnvironment(msg.environment);
      if (Array.isArray(msg.torches) && this.torchManager && typeof this.torchManager.load === 'function') {
        this.torchManager.load(msg.torches);
      }
      if (msg.savedState) {
        void this.applySavedPlayerState(msg.savedState);
      }
      if (this.hud && typeof this.hud.setServerOwner === 'function') {
        this.hud.setServerOwner(ownerFlag);
      }
      return;
    }

    if (msg.type === 'block_revert') {
      this.applyingRemote = true;
      try {
        this.world.setBlock(msg.x, msg.y, msg.z, msg.blockType, true);
      } finally {
        this.applyingRemote = false;
      }
      if (this.hud) this.hud.showToast('Only the door owner or server owner can break this door!', 2.0);
      return;
    }

    if (msg.type === 'tick') {
      if (msg.environment) {
        this.applyRemoteEnvironment(msg.environment);
      }
      // Apply radius-filtered block changes from other players
      if (Array.isArray(msg.blockChanges)) {
        this.applyingRemote = true;
        try {
          for (const bc of msg.blockChanges) {
            if (bc.playerId === this.user?.id) continue;
            if ((bc.type === 23 || bc.type === 24 || bc.type === 25 || bc.type === 26) && this.world.doorOwners && !this.world.doorOwners.has(`${bc.x},${bc.y},${bc.z}`)) {
              this.world.doorOwners.set(`${bc.x},${bc.y},${bc.z}`, bc.playerId);
            } else if (bc.type === 0 && this.world.doorOwners) {
              this.world.doorOwners.delete(`${bc.x},${bc.y},${bc.z}`);
            }
            if (this.world.getBlock(bc.x, bc.y, bc.z) !== bc.type) {
              this.world.setBlock(bc.x, bc.y, bc.z, bc.type, true);
            }
          }
        } finally {
          this.applyingRemote = false;
        }
        if (msg.blockChanges.length > 0 && this.world.dirtyChunks) {
          for (const key of this.world.dirtyChunks) {
            const chunk = this.world.streamingMode ? this.world.streamingChunks.get(key) : this.world.chunks[key];
            if (chunk) this.world.buildChunkMesh(chunk);
          }
          this.world.dirtyChunks.clear();
        }
      }

      // Update target states for remote players within interest radius
      const seenIds = new Set();
      if (Array.isArray(msg.players)) {
        for (const p of msg.players) {
          seenIds.add(p.id);
          let rp = this.remotePlayers.get(p.id);
          if (!rp) {
            rp = this.createRemotePlayerMesh(p);
            this.remotePlayers.set(p.id, rp);
            this.remoteGroup.add(rp.mesh);
          }
          rp.targetPos.set(p.x, p.y, p.z);
          rp.velocity.set(p.vx || 0, p.vy || 0, p.vz || 0);
          rp.targetYaw = p.yaw || 0;
          rp.swinging = Boolean(p.swinging);
          rp.eating = Boolean(p.eating);
          if (rp.heldItemId !== p.heldItem) {
            rp.heldItemId = p.heldItem ?? null;
            this.updateRemoteHeldItem(rp, rp.heldItemId);
          }
        }
      }

      // Sync server-simulated entities (sheep, wolves, zombies) within radius
      if (this.mobManager && Array.isArray(msg.entities)) {
        this.mobManager.syncRemoteEntities(msg.entities);
      }

      // Sync dropped items within radius
      if (this.mobManager) {
        if (Array.isArray(msg.removedDropIds) && msg.removedDropIds.length > 0) {
          const removedSet = new Set(msg.removedDropIds);
          for (let i = this.mobManager.drops.length - 1; i >= 0; i--) {
            const d = this.mobManager.drops[i];
            if (d.netId && removedSet.has(d.netId)) {
              this.mobManager.group.remove(d.mesh);
              this.mobManager.drops.splice(i, 1);
              this.syncedDropIds.delete(d.netId);
            }
          }
        }
        if (Array.isArray(msg.drops)) {
          for (const rd of msg.drops) {
            if (!this.syncedDropIds.has(rd.id)) {
              this.mobManager.spawnDrop(rd.type, rd.count, rd.x, rd.y, rd.z, rd.id);
            }
          }
        }
      }

      // Sync torch changes within radius
      if (Array.isArray(msg.torchChanges) && this.torchManager) {
        for (const tc of msg.torchChanges) {
          if (tc.playerId === this.user?.id) continue;
          if (tc.action === 'add' && typeof this.torchManager.placeTorch === 'function') {
            this.torchManager.placeTorch(
              tc.x,
              tc.y,
              tc.z,
              tc.nx ?? 0,
              tc.ny ?? 1,
              tc.nz ?? 0,
              true,
              true
            );
          } else if (tc.action === 'remove' && typeof this.torchManager.removeTorchAt === 'function') {
            this.torchManager.removeTorchAt(tc.x, tc.y, tc.z, true);
          }
        }
      }

      // Remove players that left interest radius or disconnected
      for (const [id, rp] of this.remotePlayers.entries()) {
        if (!seenIds.has(id)) {
          this.remoteGroup.remove(rp.mesh);
          this.remotePlayers.delete(id);
        }
      }
    }
  }

  applyRemoteEnvironment(env) {
    if (!this.environment || !env) return;
    if (typeof env.time === 'number') {
      this.environment.time = env.time % 1;
    }
    if (typeof env.weather === 'string' && env.weather !== this.environment.weather) {
      this.environment.weather = env.weather;
      if (typeof this.environment.applyWeatherTargets === 'function') {
        this.environment.applyWeatherTargets();
      }
    }
    const freezeChanged =
      this.environment.timeFrozen !== Boolean(env.timeFrozen) ||
      this.environment.weatherFrozen !== Boolean(env.weatherFrozen);
    this.environment.timeFrozen = Boolean(env.timeFrozen);
    this.environment.weatherFrozen = Boolean(env.weatherFrozen);
    if (freezeChanged && this.hud && typeof this.hud.updateFreezeIndicators === 'function') {
      this.hud.updateFreezeIndicators(this.environment.timeFrozen, this.environment.weatherFrozen);
    }
  }

  sendJson(obj) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(obj));
  }

  requestOnlinePlayers() {
    this.sendJson({ type: 'admin_list_online' });
  }

  sendNpcTrade(npcId, offerId) {
    this.sendJson({ type: 'npc_trade', npcId, offerId });
  }

  teleportPlayer(targetPlayerId, x, y, z) {
    this.sendJson({ type: 'admin_teleport', targetPlayerId, x, y, z });
  }

  async teleportSelf(x, y, z) {
    if (this.world.streamingMode && this.currentMap) {
      if (this.hud) this.hud.showToast('Loading terrain...', 1.2);
      const cx = Math.floor(x / 16);
      const cy = Math.floor(y / 16);
      const cz = Math.floor(z / 16);
      this.lastStreamCx = cx;
      this.lastStreamCy = cy;
      this.lastStreamCz = cz;
      await this.fetchChunksAround(this.currentMap.id, cx, cy, cz, 4, 3);
      if (this.world.dirtyChunks) {
        for (const key of this.world.dirtyChunks) {
          const chunk = this.world.streamingChunks.get(key);
          if (chunk) this.world.buildChunkMesh(chunk);
        }
        this.world.dirtyChunks.clear();
      }
      this.world.unloadFarChunks(cx, cy, cz, 7, 6);
      void this.fetchChunksAround(this.currentMap.id, cx, cy, cz, 6, 5);
    }
    const safeY = this.findSafeGroundY(x, y, z);
    this.player.position.set(x, safeY, z);
    this.player.velocity.set(0, 0, 0);
    if (this.hud) this.hud.showToast(`Teleported to ${x.toFixed(1)}, ${safeY.toFixed(1)}, ${z.toFixed(1)}`, 1.6);
  }

  findSafeGroundY(x, y, z) {
    const bx = Math.floor(x);
    const bz = Math.floor(z);
    const by = Math.floor(y);
    if (!this.world.isSolid(bx, by, bz) && !this.world.isSolid(bx, by + 1, bz)) {
      return y;
    }
    for (let dy = 1; dy <= 32; dy++) {
      if (!this.world.isSolid(bx, by + dy, bz) && !this.world.isSolid(bx, by + dy + 1, bz)) {
        return by + dy + 0.05;
      }
    }
    return y;
  }

  async streamChunksAtPosition(x, y, z) {
    if (!this.world.streamingMode || !this.currentMap) return;
    const cx = Math.floor(x / 16);
    const cy = Math.floor(y / 16);
    const cz = Math.floor(z / 16);
    if (
      cx === this.lastStreamCx &&
      cy === this.lastStreamCy &&
      cz === this.lastStreamCz &&
      this.world.hasStreamingChunk(cx, cy, cz)
    ) {
      return;
    }
    this.lastStreamCx = cx;
    this.lastStreamCy = cy;
    this.lastStreamCz = cz;
    const data = await this.fetchChunksAround(this.currentMap.id, cx, cy, cz, 6, 5);
    if (data) this.world.unloadFarChunks(cx, cy, cz, 7, 6);
  }

  async applySavedPlayerState(s) {
    if (!s) return;
    if (typeof s.x === 'number' && typeof s.y === 'number' && typeof s.z === 'number') {
      await this.streamChunksAtPosition(s.x, s.y, s.z);
      const safeY = this.findSafeGroundY(s.x, s.y, s.z);
      this.player.setSpawn(s.x, safeY, s.z);
      this.player.position.set(s.x, safeY, s.z);
    }
    if (typeof s.yaw === 'number') {
      this.player.yaw = s.yaw;
      this.player.cameraYaw = s.yaw;
    }
    if (typeof s.pitch === 'number') {
      this.player.pitch = s.pitch;
      this.player.cameraPitch = s.pitch;
    }
    if (typeof s.maxHp === 'number' && s.maxHp > 0) this.player.maxHp = s.maxHp;
    if (typeof s.hp === 'number') {
      this.player.hp = Math.max(1, Math.min(this.player.maxHp, s.hp));
    }
    if (typeof s.thirdPerson === 'boolean') this.player.thirdPerson = s.thirdPerson;
    this.player.dead = false;
    this.player.velocity.set(0, 0, 0);
    if (this.hud) {
      this.hud.updateHealth(this.player.hp, this.player.maxHp);
      if (s.inventory) this.hud.importInventory(s.inventory);
    }
  }

  saveToServer(showToast = false) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return false;
    this._pendingSaveToast = showToast;
    this.sendJson({
      type: 'save_game',
      state: {
        x: Number(this.player.position.x.toFixed(3)),
        y: Number(this.player.position.y.toFixed(3)),
        z: Number(this.player.position.z.toFixed(3)),
        yaw: Number(this.player.yaw.toFixed(4)),
        pitch: Number(this.player.pitch.toFixed(4)),
        hp: this.player.hp,
        maxHp: this.player.maxHp,
        thirdPerson: Boolean(this.player.thirdPerson),
        inventory: this.hud ? this.hud.exportInventory() : null,
      },
    });
    return true;
  }

  sendEnvUpdate() {
    if (!this.environment) return;
    this.sendJson({
      type: 'env_update',
      time: this.environment.time,
      weather: this.environment.weather,
      timeFrozen: Boolean(this.environment.timeFrozen),
      weatherFrozen: Boolean(this.environment.weatherFrozen),
    });
  }

  createRemotePlayerMesh(p) {
    const cfg = p.characterConfig || {};
    const tex = createPlayerTextures();
    const group = new THREE.Group();

    const mkMat = (map, tintHex = null) =>
      new THREE.MeshLambertMaterial({
        map,
        ...(tintHex ? { color: tintHex } : {}),
      });

    const headMats = [
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.headTop),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.face),
    ];

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), headMats);
    head.position.set(0, 1.55, 0);
    group.add(head);

    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.6, 0.26),
      mkMat(tex.body, cfg.shirtColor || null)
    );
    torso.position.set(0, 1.0, 0);
    group.add(torso);

    const armGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
    const armMat = mkMat(tex.arm);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.36, 1.28, 0);
    const leftArm = new THREE.Mesh(armGeo, armMat);
    leftArm.position.set(0, -0.3, 0);
    leftArmPivot.add(leftArm);
    group.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.36, 1.28, 0);
    const rightArm = new THREE.Mesh(armGeo, armMat);
    rightArm.position.set(0, -0.3, 0);
    rightArmPivot.add(rightArm);
    group.add(rightArmPivot);

    const legGeo = new THREE.BoxGeometry(0.24, 0.7, 0.24);
    const legMat = mkMat(tex.leg, cfg.pantsColor || null);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.13, 0.7, 0);
    const leftLeg = new THREE.Mesh(legGeo, legMat);
    leftLeg.position.set(0, -0.35, 0);
    leftLegPivot.add(leftLeg);
    group.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.13, 0.7, 0);
    const rightLeg = new THREE.Mesh(legGeo, legMat);
    rightLeg.position.set(0, -0.35, 0);
    rightLegPivot.add(rightLeg);
    group.add(rightLegPivot);

    // Held item indicator attached to remote player's right hand
    const heldMesh = new THREE.Mesh(
      new THREE.BoxGeometry(0.22, 0.22, 0.22),
      new THREE.MeshLambertMaterial({ color: 0xffffff })
    );
    heldMesh.position.set(0, -0.58, -0.14);
    heldMesh.visible = false;
    rightArmPivot.add(heldMesh);

    const scale = typeof cfg.bodyScale === 'number' ? cfg.bodyScale : 1.0;
    group.scale.setScalar(scale);
    group.position.set(p.x, p.y, p.z);

    const nameSprite = this.createNameSprite(p.displayName || 'Player');
    nameSprite.position.set(0, 2.22, 0);
    group.add(nameSprite);

    const rp = {
      mesh: group,
      parts: { head, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot, heldMesh, nameSprite },
      walkTime: 0,
      actionTime: 0,
      swinging: Boolean(p.swinging),
      eating: Boolean(p.eating),
      heldItemId: p.heldItem ?? null,
      targetPos: new THREE.Vector3(p.x, p.y, p.z),
      velocity: new THREE.Vector3(p.vx || 0, p.vy || 0, p.vz || 0),
      targetYaw: p.yaw || 0,
    };
    this.updateRemoteHeldItem(rp, rp.heldItemId);
    return rp;
  }

  createNameSprite(label) {
    const text = String(label || 'Player').slice(0, 20);
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 64;
    const ctx = canvas.getContext('2d');
    ctx.font = 'bold 28px system-ui, -apple-system, sans-serif';
    const textW = Math.min(230, ctx.measureText(text).width);
    const boxW = textW + 24;
    const boxX = (256 - boxW) / 2;

    ctx.fillStyle = 'rgba(10, 14, 22, 0.72)';
    ctx.beginPath();
    ctx.roundRect(boxX, 10, boxW, 42, 10);
    ctx.fill();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 32, 226);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: true });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.8, 0.45, 1);
    return sprite;
  }

  updateRemoteHeldItem(rp, itemId) {
    const heldMesh = rp?.parts?.heldMesh;
    if (!heldMesh) return;
    if (itemId === null || itemId === undefined) {
      heldMesh.visible = false;
      return;
    }
    const def = BLOCK_DEFS[itemId];
    heldMesh.material.color.setHex(def?.color ?? 0xd4a373);
    heldMesh.visible = true;
  }

  sendBlockChange(x, y, z, blockType) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'block_change', x, y, z, blockType }));
  }

  /**
   * Called every render frame:
   * - Local player movement stays 100% client-side.
   * - Sends local player state at backend tick rate.
   * - Smoothly simulates/interpolates remote players between backend ticks.
   */
  update(dt) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;

    // Stream endless 3D cubic chunks around player as they move
    if (this.world.streamingMode && this.currentMap) {
      const cx = Math.floor(this.player.position.x / 16);
      const cy = Math.floor(this.player.position.y / 16);
      const cz = Math.floor(this.player.position.z / 16);
      if (cx !== this.lastStreamCx || cy !== this.lastStreamCy || cz !== this.lastStreamCz) {
        this.lastStreamCx = cx;
        this.lastStreamCy = cy;
        this.lastStreamCz = cz;
        void this.fetchChunksAround(this.currentMap.id, cx, cy, cz, 6, 5).then(() => {
          this.world.unloadFarChunks(cx, cy, cz, 7, 6);
        });
      }
    }

    this.pingTimer += dt;
    if (this.pingTimer >= 2.0) {
      this.pingTimer = 0;
      this.sendJson({ type: 'ping', clientTime: performance.now() });
    }

    this.sendTimer += dt;
    if (this.sendTimer >= this.sendInterval) {
      this.sendTimer = 0;
      this.seq += 1;
      this.ws.send(
        JSON.stringify({
          type: 'player_state',
          seq: this.seq,
          x: Number(this.player.position.x.toFixed(3)),
          y: Number(this.player.position.y.toFixed(3)),
          z: Number(this.player.position.z.toFixed(3)),
          yaw: Number(this.player.yaw.toFixed(4)),
          pitch: Number(this.player.pitch.toFixed(4)),
          vx: Number(this.player.velocity.x.toFixed(3)),
          vy: Number(this.player.velocity.y.toFixed(3)),
          vz: Number(this.player.velocity.z.toFixed(3)),
          hp: this.player.hp,
          maxHp: this.player.maxHp,
          heldItem: this.hud ? this.hud.getSelectedItem() : null,
          swinging: this.player.swingTimer > 0,
          eating: this.player.eatTimer > 0,
          godMode: Boolean(this.player.godMode),
        })
      );
    }

    // Simulate/extrapolate remote players smoothly between backend ticks + animate limbs
    const blend = Math.min(1, dt * 14);
    for (const rp of this.remotePlayers.values()) {
      rp.targetPos.addScaledVector(rp.velocity, dt);
      rp.mesh.position.lerp(rp.targetPos, blend);
      let yawDiff = rp.targetYaw - rp.mesh.rotation.y;
      while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
      while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
      rp.mesh.rotation.y += yawDiff * blend;

      const horizSpeed = Math.hypot(rp.velocity.x, rp.velocity.z);
      if (horizSpeed > 0.35) {
        rp.stepTimer = (rp.stepTimer ?? 0) - dt;
        if (rp.stepTimer <= 0) {
          rp.stepTimer = 0.4;
          void this.resources.play3D('footstep', rp.mesh.position.x, rp.mesh.position.y, rp.mesh.position.z, 0.35, 0.35);
        }
      }
      if (rp.parts) {
        let legSwing = 0;
        if (horizSpeed > 0.2) {
          rp.walkTime += dt * horizSpeed * 1.8;
          legSwing = Math.sin(rp.walkTime) * 0.75;
          rp.parts.leftLegPivot.rotation.x = legSwing;
          rp.parts.rightLegPivot.rotation.x = -legSwing;
          rp.parts.leftArmPivot.rotation.x = legSwing * 0.8;
        } else {
          rp.walkTime += dt * 1.2;
          rp.parts.leftLegPivot.rotation.x = 0;
          rp.parts.rightLegPivot.rotation.x = 0;
          rp.parts.leftArmPivot.rotation.x = 0;
          rp.parts.head.rotation.x = Math.sin(rp.walkTime * 0.5) * 0.03;
        }

        if (rp.eating) {
          rp.actionTime += dt * 16;
          rp.parts.rightArmPivot.rotation.x = -1.35 + Math.sin(rp.actionTime) * 0.22;
          rp.parts.rightArmPivot.rotation.z = 0.42;
        } else if (rp.swinging) {
          rp.actionTime += dt * 18;
          rp.parts.rightArmPivot.rotation.x = -1.1 + Math.sin(rp.actionTime) * 0.9;
          rp.parts.rightArmPivot.rotation.z = -0.18;
        } else {
          rp.actionTime = 0;
          rp.parts.rightArmPivot.rotation.x = -0.35 - legSwing * 0.7;
          rp.parts.rightArmPivot.rotation.z = 0;
        }
      }
    }
  }
}
