import * as THREE from 'three';
import { ResourceManager } from './ResourceManager.js';
import { createPlayerTextures } from '../world/Textures.js';
import { ItemMeshBuilder, applyThirdPersonItemPose } from '../player/HeldItem.js';
import { ITEM_TORCH } from '../items/Items.js';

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
    this.intentionalDisconnect = false;
    this.reconnectTimer = null;
    this.reconnectAttempts = 0;
    this.lastMessageAt = 0;
    this.lastPingSentAt = 0;
    this.awaitingPong = false;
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
    this.itemMeshBuilder = new ItemMeshBuilder(this.world);
    this._remoteTorchHolders = [];
    this.corpses = new Map();
    this.seenCorpseIds = new Set();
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
      this.mobManager.onDropPickup = (id) => {
        this.syncedDropIds.delete(id);
        if (this.connected) {
          this.sendJson({ type: 'drop_pickup', id });
        }
      };
    }

    // Hook mobManager.spawnDrop so dropped items sync across all players on the map
    if (this.mobManager && typeof this.mobManager.spawnDrop === 'function') {
      const origSpawnDrop = this.mobManager.spawnDrop.bind(this.mobManager);
      this.mobManager.spawnDrop = (type, count, x, y, z, netIdOrOptions = null, maybeOptions = null) => {
        const netId = typeof netIdOrOptions === 'string' ? netIdOrOptions : null;
        const options =
          netIdOrOptions && typeof netIdOrOptions === 'object'
            ? netIdOrOptions
            : maybeOptions;
        const drop = origSpawnDrop(type, count, x, y, z, options);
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
    if (this.user?.settings) this.resources.setVolumes(this.user.settings);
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
    if (this.user?.settings) this.resources.setVolumes(this.user.settings);
    localStorage.setItem('voxel_auth_token', data.token);
    return data;
  }

  async fetchMe() {
    if (!this.token) return null;
    try {
      const data = await this.apiFetch('/api/player/me');
      this.user = data.player;
      if (this.user?.settings) this.resources.setVolumes(this.user.settings);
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

  async savePlayerSettings(settings) {
    const data = await this.apiFetch('/api/player/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    });
    if (this.user) this.user.settings = data.settings;
    this.resources.setVolumes(data.settings);
    return data.settings;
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

  async fetchChunksAround(mapId, cx, cy, cz, radius = 6, yRadius = 5) {
    if (this.chunkAbortController) {
      this.chunkAbortController.abort();
    }
    const controller = new AbortController();
    this.chunkAbortController = controller;
    try {
      // Server sends ONLY sparse modified block deltas; client generates all chunks from seed!
      const res = await fetch(
        `${this.backendUrl}/api/player/deltas?cx=${cx}&cy=${cy}&cz=${cz}&radius=${radius}&yRadius=${yRadius}`,
        {
          headers: { Authorization: `Bearer ${this.token}` },
          signal: controller.signal,
        }
      );
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err.error || 'Failed to fetch world deltas from backend');
      }
      const data = await res.json();
      const seed = typeof data.seed === 'number' ? data.seed : (this.worldInfo?.seed ?? 1337);
      if (!this.world.streamingMode) {
        this.world.enableStreamingMode(8192, seed);
      } else if (this.world.seed !== (seed | 0)) {
        this.world.enableStreamingMode(8192, seed);
      }
      this.world.generateStreamingChunksAround(cx, cy, cz, radius, yRadius, data.blocks || []);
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
    this._clearReconnectTimer();
    this._closeSocketOnly();
    if (!this.token || !mapId) return;

    this.intentionalDisconnect = false;
    this.lastMessageAt = performance.now();
    this.lastPingSentAt = 0;
    this.awaitingPong = false;

    const wsBase = this.backendUrl.replace(/^http/i, 'ws');
    const url = `${wsBase}/ws?token=${encodeURIComponent(this.token)}`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.addEventListener('open', () => {
      if (this.ws !== ws) return;
      this.connected = true;
      if (this.world) this.world.serverAuthoritative = true;
      this.reconnectAttempts = 0;
      this.lastMessageAt = performance.now();
      this.awaitingPong = false;
      if (this.hud) this.hud.showToast(`Connected to ${this.currentMap?.name || 'Map'}`, 2.0);
    });

    ws.addEventListener('close', (ev) => {
      if (this.ws !== ws) return;
      this.connected = false;
      if (this.world) this.world.serverAuthoritative = false;
      this.ws = null;
      this.clearRemotePlayers();
      if (ev.code === 4008 && this.onServerPaused) {
        this.intentionalDisconnect = true;
        this.onServerPaused(ev.reason || 'Server paused by Admin');
        return;
      }
      if (ev.code === 4010 || ev.code === 4000 || this.intentionalDisconnect) {
        return;
      }
      this.scheduleReconnect('Connection lost');
    });

    ws.addEventListener('message', (event) => {
      if (this.ws !== ws) return;
      this.lastMessageAt = performance.now();
      this.handleWsMessage(event.data);
    });
  }

  _clearReconnectTimer() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  _closeSocketOnly() {
    this.connected = false;
    if (this.ws) {
      const old = this.ws;
      this.ws = null;
      try {
        old.close();
      } catch {
        // ignore
      }
    }
    this.clearRemotePlayers();
  }

  scheduleReconnect(reason = 'Disconnected') {
    if (this.intentionalDisconnect || !this.token || !this.currentMap || this.reconnectTimer) return;
    const delay = Math.min(5000, 1500 * Math.pow(1.5, this.reconnectAttempts));
    this.reconnectAttempts++;
    if (this.hud) {
      this.hud.showToast(`${reason}. Reconnecting in ${(delay / 1000).toFixed(1)}s...`, 2.2);
    }
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (!this.intentionalDisconnect && this.currentMap && this.token) {
        this.connectWs(this.currentMap.id);
      }
    }, delay);
  }

  forceReconnect(reason = 'High ping (>5000ms)') {
    if (this.intentionalDisconnect || !this.currentMap) return;
    this._closeSocketOnly();
    this.scheduleReconnect(reason);
  }

  disconnectWs() {
    this.intentionalDisconnect = true;
    this._clearReconnectTimer();
    this._closeSocketOnly();
  }

  clearRemotePlayers() {
    for (const rp of this.remotePlayers.values()) {
      this.remoteGroup.remove(rp.mesh);
    }
    this.remotePlayers.clear();
    this.clearCorpses();
    this.syncedDropIds.clear();
    if (this.mobManager && Array.isArray(this.mobManager.drops)) {
      for (let i = this.mobManager.drops.length - 1; i >= 0; i--) {
        const d = this.mobManager.drops[i];
        if (d.netId) {
          this.mobManager.group.remove(d.mesh);
          this.mobManager.drops.splice(i, 1);
        }
      }
    }
  }

  clearCorpses() {
    for (const corpse of this.corpses.values()) {
      this.disposeCorpse(corpse);
    }
    this.corpses.clear();
    this.seenCorpseIds.clear();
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
      this.awaitingPong = false;
      if (typeof msg.clientTime === 'number') {
        this.pingMs = Math.max(1, Math.round(performance.now() - msg.clientTime));
        if (this.pingMs > 5000) {
          this.forceReconnect(`High ping (${this.pingMs} ms)`);
        }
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
      const ownerFlag = typeof msg.infiniteResources === 'boolean' ? msg.infiniteResources : this.isOwner();
      if (this.hud && typeof this.hud.setServerOwner === 'function') {
        this.hud.setServerOwner(ownerFlag);
      }
      if (this.player && typeof this.player.applyCharacterConfig === 'function') {
        this.player.applyCharacterConfig(this.user?.characterConfig);
      }
      if (this.interaction) {
        this.interaction.playerId = msg.playerId || this.user?.id || 'local';
        this.interaction.playerName = this.user?.display_name || this.user?.email || 'Player';
        this.interaction.isServerOwner = ownerFlag;
      }
      if (Array.isArray(msg.doorOwners) && this.world?.doorOwners) {
        this.world.doorOwners.clear();
        for (const [k, ownerId] of msg.doorOwners) {
          this.world.doorOwners.set(k, ownerId);
        }
      }
      if (Array.isArray(msg.doorLocks) && this.world?.doorLocks) {
        this.world.doorLocks.clear();
        for (const [k, locked] of msg.doorLocks) {
          this.world.doorLocks.set(k, Boolean(locked));
        }
      }
      if (Array.isArray(msg.beds) && this.world?.beds) {
        this.world.beds.clear();
        this.world.bedCellToId?.clear();
        for (const bed of msg.beds) {
          this.world.setBedRecord?.(bed);
        }
      }
      if (Array.isArray(msg.wireAxes) && this.world?.wireAxes) {
        this.world.wireAxes.clear();
        for (const [k, axis] of msg.wireAxes) {
          this.world.wireAxes.set(k, axis);
          const [wx, wy, wz] = k.split(',').map(Number);
          const cKey = `${Math.floor(wx / 16)},${Math.floor(wy / 16)},${Math.floor(wz / 16)}`;
          if (this.world.hasStreamingChunk?.(Math.floor(wx / 16), Math.floor(wy / 16), Math.floor(wz / 16))) {
            this.world.dirtyChunks?.add(cKey);
          }
        }
      }
      if (Array.isArray(msg.blockColors) && this.world?.blockColors) {
        this.world.blockColors.clear();
        for (const [k, colorIdx] of msg.blockColors) {
          this.world.blockColors.set(k, colorIdx);
          const [bx, by, bz] = k.split(',').map(Number);
          const b = this.world.getBlock(bx, by, bz);
          this.world.syncLampVisual?.(bx, by, bz, b);
        }
      }
      if (Array.isArray(msg.programmableBlocks) && this.world?.programmableConfigs) {
        this.world.programmableConfigs.clear();
        for (const [k, cfg] of msg.programmableBlocks) {
          this.world.programmableConfigs.set(k, cfg);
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
        this.world.setBlock(msg.x, msg.y, msg.z, msg.blockType, false);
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
      // Apply wireAxisChanges BEFORE blockChanges so newly placed/updated wires render with their synced orientation
      if (Array.isArray(msg.wireAxisChanges) && msg.wireAxisChanges.length > 0 && this.world?.wireAxes) {
        for (const wa of msg.wireAxisChanges) {
          const key = `${wa.x},${wa.y},${wa.z}`;
          if (wa.removed) {
            this.world.wireAxes.delete(key);
          } else {
            this.world.wireAxes.set(key, wa.axis);
          }
          if (this.world.streamingMode) {
            const cKey = `${Math.floor(wa.x / 16)},${Math.floor(wa.y / 16)},${Math.floor(wa.z / 16)}`;
            this.world.dirtyChunks?.add(cKey);
          } else {
            this.world.markDirty?.(wa.x >> 4, wa.z >> 4);
          }
        }
      }
      // Apply radius-filtered block changes from other players (and system redstone/water updates)
      if (Array.isArray(msg.blockChanges)) {
        this.applyingRemote = true;
        try {
          for (const bc of msg.blockChanges) {
            if (bc.playerId === this.user?.id) continue;
            if ((bc.type === 23 || bc.type === 24 || bc.type === 25 || bc.type === 26) && this.world.doorOwners && !this.world.doorOwners.has(`${bc.x},${bc.y},${bc.z}`)) {
              this.world.doorOwners.set(`${bc.x},${bc.y},${bc.z}`, bc.playerId);
              if (this.world.doorLocks && !this.world.doorLocks.has(`${bc.x},${bc.y},${bc.z}`)) {
                this.world.doorLocks.set(`${bc.x},${bc.y},${bc.z}`, true);
              }
            } else if (bc.type === 0 && this.world.doorOwners) {
              this.world.doorOwners.delete(`${bc.x},${bc.y},${bc.z}`);
              this.world.doorLocks?.delete(`${bc.x},${bc.y},${bc.z}`);
            }
            if (this.world.getBlock(bc.x, bc.y, bc.z) !== bc.type) {
              this.world.setBlock(bc.x, bc.y, bc.z, bc.type, false);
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
          const nextLeftTorch = Boolean(p.leftHandTorch);
          if (rp.leftHandTorch !== nextLeftTorch) {
            rp.leftHandTorch = nextLeftTorch;
            if (rp.parts?.leftTorch) rp.parts.leftTorch.visible = nextLeftTorch;
          }
          const nextHeldItem = p.heldItem ?? null;
          if (rp.heldItemId !== nextHeldItem) {
            rp.heldItemId = nextHeldItem;
            this.updateRemoteHeldItem(rp, rp.heldItemId);
          }
        }
      }

      // Sync server-simulated entities (delta or full) within radius
      if (this.mobManager && Array.isArray(msg.entities)) {
        this.mobManager.syncRemoteEntities(
          msg.entities,
          Boolean(msg.entityDelta),
          msg.removedEntityIds || []
        );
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

      // Sync door lock state changes within radius
      if (Array.isArray(msg.doorLockChanges) && this.world?.doorLocks) {
        for (const dl of msg.doorLockChanges) {
          this.world.doorLocks.set(`${dl.x},${dl.y},${dl.z}`, Boolean(dl.locked));
          this.world.doorLocks.set(`${dl.x},${dl.y + 1},${dl.z}`, Boolean(dl.locked));
        }
      }

      if (Array.isArray(msg.explosions) && msg.explosions.length > 0 && this.world?.triggerExplosionEffects) {
        for (const ex of msg.explosions) {
          this.world.triggerExplosionEffects(ex.x, ex.y, ex.z, ex.radius || 3.5);
        }
      }

      if (Array.isArray(msg.lampColorChanges) && msg.lampColorChanges.length > 0 && this.world?.blockColors) {
        for (const lc of msg.lampColorChanges) {
          this.world.blockColors.set(`${lc.x},${lc.y},${lc.z}`, lc.colorIdx);
          const b = this.world.getBlock(lc.x, lc.y, lc.z);
          this.world.syncLampVisual?.(lc.x, lc.y, lc.z, b);
        }
      }

      if (Array.isArray(msg.programmableChanges) && msg.programmableChanges.length > 0 && this.world?.programmableConfigs) {
        for (const pc of msg.programmableChanges) {
          const key = `${pc.x},${pc.y},${pc.z}`;
          if (pc.removed) {
            this.world.programmableConfigs.delete(key);
          } else {
            this.world.programmableConfigs.set(key, pc);
          }
        }
      }

      // Remove players that left interest radius, died, or disconnected
      for (const [id, rp] of this.remotePlayers.entries()) {
        if (!seenIds.has(id)) {
          this.remoteGroup.remove(rp.mesh);
          this.remotePlayers.delete(id);
        }
      }

      // Spawn disposable dead-player corpses on the ground
      if (Array.isArray(msg.corpses)) {
        const activeServerCorpseIds = new Set();
        for (const c of msg.corpses) {
          activeServerCorpseIds.add(c.id);
          if (!this.seenCorpseIds.has(c.id)) {
            this.seenCorpseIds.add(c.id);
            this.spawnCorpse(c);
          }
        }
        for (const seenId of this.seenCorpseIds) {
          if (!activeServerCorpseIds.has(seenId) && !this.corpses.has(seenId)) {
            this.seenCorpseIds.delete(seenId);
          }
        }
      }
    } else if (msg.type === 'bed_upsert' && msg.bed && this.world?.setBedRecord) {
      this.world.setBedRecord(msg.bed);
    } else if (msg.type === 'bed_delete' && typeof msg.bedId === 'string' && this.world?.deleteBedRecord) {
      this.world.deleteBedRecord(msg.bedId);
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

  attackPlayer(targetPlayerId, damage, knockbackDir) {
    if (!this.connected || !targetPlayerId) return;
    this.sendJson({
      type: 'attack_player',
      targetPlayerId,
      damage,
      knockbackX: knockbackDir?.x || 0,
      knockbackZ: knockbackDir?.z || 0,
    });
  }

  raycastRemotePlayer(origin, dir, maxDist = 4.2) {
    let best = null;
    let bestDist = maxDist;
    const hw = 0.38;
    const h = 1.85;

    for (const [playerId, rp] of this.remotePlayers.entries()) {
      const p = rp.mesh.position;
      let tmin = -Infinity;
      let tmax = Infinity;
      const bounds = [
        [origin.x, dir.x, p.x - hw, p.x + hw],
        [origin.y, dir.y, p.y, p.y + h],
        [origin.z, dir.z, p.z - hw, p.z + hw],
      ];
      let miss = false;
      for (const [o, d, bmin, bmax] of bounds) {
        if (Math.abs(d) > 1e-8) {
          let t1 = (bmin - o) / d;
          let t2 = (bmax - o) / d;
          if (t1 > t2) {
            const tmp = t1;
            t1 = t2;
            t2 = tmp;
          }
          tmin = Math.max(tmin, t1);
          tmax = Math.min(tmax, t2);
        } else if (o < bmin || o > bmax) {
          miss = true;
          break;
        }
      }
      if (miss || tmax < 0 || tmin > tmax) continue;
      const dist = tmin >= 0 ? tmin : tmax;
      if (dist >= 0 && dist <= bestDist) {
        bestDist = dist;
        best = { playerId, rp, dist };
      }
    }
    return best;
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

  buildCharacterBody(characterConfig) {
    const cfg = characterConfig || {};
    const tex = createPlayerTextures();
    const bodyGroup = new THREE.Group();
    const materials = [];
    const geometries = [];
    const textures = Object.values(tex);

    const mkMat = (map, tintHex = null) => {
      const mat = new THREE.MeshLambertMaterial({
        map,
        ...(tintHex ? { color: tintHex } : {}),
      });
      materials.push(mat);
      return mat;
    };

    const headMats = [
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.headTop),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.face),
    ];

    const headGeo = new THREE.BoxGeometry(0.5, 0.5, 0.5);
    const torsoGeo = new THREE.BoxGeometry(0.5, 0.6, 0.26);
    const armGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
    const legGeo = new THREE.BoxGeometry(0.24, 0.7, 0.24);
    geometries.push(headGeo, torsoGeo, armGeo, legGeo);

    const head = new THREE.Mesh(headGeo, headMats);
    head.position.set(0, 1.55, 0);
    bodyGroup.add(head);

    const torso = new THREE.Mesh(torsoGeo, mkMat(tex.body, cfg.shirtColor || null));
    torso.position.set(0, 1.0, 0);
    bodyGroup.add(torso);

    const armMat = mkMat(tex.arm);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.36, 1.28, 0);
    const leftArm = new THREE.Mesh(armGeo, armMat);
    leftArm.position.set(0, -0.3, 0);
    leftArmPivot.add(leftArm);
    bodyGroup.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.36, 1.28, 0);
    const rightArm = new THREE.Mesh(armGeo, armMat);
    rightArm.position.set(0, -0.3, 0);
    rightArmPivot.add(rightArm);
    bodyGroup.add(rightArmPivot);

    const legMat = mkMat(tex.leg, cfg.pantsColor || null);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.13, 0.7, 0);
    const leftLeg = new THREE.Mesh(legGeo, legMat);
    leftLeg.position.set(0, -0.35, 0);
    leftLegPivot.add(leftLeg);
    bodyGroup.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.13, 0.7, 0);
    const rightLeg = new THREE.Mesh(legGeo, legMat);
    rightLeg.position.set(0, -0.35, 0);
    rightLegPivot.add(rightLeg);
    bodyGroup.add(rightLegPivot);

    const scale = typeof cfg.bodyScale === 'number' ? cfg.bodyScale : 1.0;

    return {
      bodyGroup,
      parts: { head, torso, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot },
      materials,
      geometries,
      textures,
      scale,
    };
  }

  createRemotePlayerMesh(p) {
    const group = new THREE.Group();
    const { bodyGroup, parts, scale } = this.buildCharacterBody(p.characterConfig);
    group.add(bodyGroup);

    // Held item mount attached to remote player's right hand (matches local third-person HeldItem)
    const heldMount = new THREE.Group();
    heldMount.position.set(0.0, -0.54, -0.13);
    heldMount.rotation.set(0, 0, 0);
    parts.rightArmPivot.add(heldMount);

    // Off-hand torch attached to remote player's left hand
    const leftTorch = this.itemMeshBuilder.buildTorchMesh();
    leftTorch.position.set(0.0, -0.54, -0.15);
    leftTorch.rotation.set(-0.45, 0, 0);
    leftTorch.visible = Boolean(p.leftHandTorch);
    parts.leftArmPivot.add(leftTorch);

    group.scale.setScalar(scale);
    group.position.set(p.x, p.y, p.z);

    const nameSprite = this.createNameSprite(p.displayName || 'Player');
    nameSprite.position.set(0, 2.22, 0);
    group.add(nameSprite);

    const rp = {
      mesh: group,
      parts: { ...parts, heldMount, leftTorch, nameSprite },
      walkTime: 0,
      actionTime: 0,
      swinging: Boolean(p.swinging),
      eating: Boolean(p.eating),
      leftHandTorch: Boolean(p.leftHandTorch),
      heldItemId: p.heldItem ?? null,
      heldMeshes: new Map(),
      targetPos: new THREE.Vector3(p.x, p.y, p.z),
      velocity: new THREE.Vector3(p.vx || 0, p.vy || 0, p.vz || 0),
      targetYaw: p.yaw || 0,
    };
    this.updateRemoteHeldItem(rp, rp.heldItemId);
    return rp;
  }

  spawnCorpse(c) {
    const group = new THREE.Group();
    const { bodyGroup, parts, materials, geometries, textures, scale } = this.buildCharacterBody(c.characterConfig);
    group.add(bodyGroup);
    group.scale.setScalar(scale);
    group.position.set(c.x, c.y, c.z);
    group.rotation.y = c.yaw || 0;
    this.remoteGroup.add(group);

    const remainingSec = typeof c.remainingMs === 'number' ? c.remainingMs / 1000 : 5.0;
    const maxAge = Math.max(1.5, remainingSec);
    this.corpses.set(c.id, {
      id: c.id,
      mesh: group,
      bodyGroup,
      parts,
      materials,
      geometries,
      textures,
      baseY: c.y,
      age: 0,
      maxAge,
    });
  }

  disposeCorpse(corpse) {
    this.remoteGroup.remove(corpse.mesh);
    for (const geo of corpse.geometries) {
      geo.dispose();
    }
    for (const mat of corpse.materials) {
      mat.dispose();
    }
    for (const tex of corpse.textures) {
      if (tex && typeof tex.dispose === 'function') tex.dispose();
    }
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
    const mat = new THREE.SpriteMaterial({
      map: tex,
      transparent: true,
      depthTest: false,
      depthWrite: false
    });
    const sprite = new THREE.Sprite(mat);
    sprite.scale.set(1.8, 0.45, 1);
    sprite.renderOrder = 999;
    return sprite;
  }

  updateRemoteHeldItem(rp, itemId) {
    const heldMount = rp?.parts?.heldMount;
    if (!heldMount) return;
    heldMount.clear();
    if (itemId === null || itemId === undefined) return;

    let mesh = rp.heldMeshes?.get(itemId);
    if (!mesh) {
      mesh = this.itemMeshBuilder.buildMesh(itemId);
      if (mesh && rp.heldMeshes) rp.heldMeshes.set(itemId, mesh);
    }
    if (mesh) {
      applyThirdPersonItemPose(mesh, itemId);
      heldMount.add(mesh);
    }
  }

  getRemoteTorchHolders() {
    this._remoteTorchHolders.length = 0;
    for (const rp of this.remotePlayers.values()) {
      if (rp.leftHandTorch || rp.heldItemId === ITEM_TORCH) {
        this._remoteTorchHolders.push(rp.mesh.position);
      }
    }
    return this._remoteTorchHolders;
  }

  sendBlockChange(x, y, z, blockType) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    const payload = { type: 'block_change', x, y, z, blockType };
    if (blockType === 44 || blockType === 45) {
      payload.wireMode = this.world?.wireAxes?.get(`${x},${y},${z}`) || this.world?.lastWireAxis || 'x';
    } else if (blockType === 50) {
      const cfg = this.world?.programmableConfigs?.get(`${x},${y},${z}`);
      payload.gateDir = cfg?.outDir || '+x';
    }
    this.ws.send(JSON.stringify(payload));
  }

  sendDoorLock(x, y, z, locked) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'door_lock', x, y, z, locked: Boolean(locked) }));
  }

  sendBedUpsert(bed) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'bed_upsert', bed }));
  }

  sendBedDelete(bedId) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'bed_delete', bedId }));
  }

  sendTntIgnite(x, y, z) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'tnt_ignite', x, y, z }));
  }

  sendProgrammableUpdate(cfg) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'programmable_update', ...cfg }));
  }

  sendWireAxis(x, y, z, axis) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'wire_axis', x, y, z, axis }));
  }

  sendLampColor(x, y, z, colorIdx) {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify({ type: 'lamp_color', x, y, z, colorIdx }));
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

    const now = performance.now();
    if (
      (this.awaitingPong && now - this.lastPingSentAt > 5000) ||
      (this.lastMessageAt > 0 && now - this.lastMessageAt > 6500)
    ) {
      this.pingMs = Math.round(now - (this.awaitingPong ? this.lastPingSentAt : this.lastMessageAt));
      this.forceReconnect('Ping > 5000ms');
      return;
    }

    this.pingTimer += dt;
    if (this.pingTimer >= 2.0) {
      this.pingTimer = 0;
      if (!this.awaitingPong) {
        this.lastPingSentAt = now;
        this.awaitingPong = true;
      }
      this.sendJson({ type: 'ping', clientTime: now });
    }

    this.sendTimer += dt;
    if (this.sendTimer >= this.sendInterval) {
      this.sendTimer = 0;
      this.sendPlayerState();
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

      const nameSprite = rp.parts?.nameSprite;
      if (nameSprite) {
        const dx = rp.mesh.position.x - this.player.position.x;
        const dy = rp.mesh.position.y - this.player.position.y;
        const dz = rp.mesh.position.z - this.player.position.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        const ALWAYS_VISIBLE_DIST = 48;
        const MAX_LABEL_DIST = 96;
        if (distSq <= ALWAYS_VISIBLE_DIST * ALWAYS_VISIBLE_DIST) {
          nameSprite.visible = true;
          nameSprite.material.depthTest = false;
          nameSprite.renderOrder = 999;
          nameSprite.material.opacity = 1;
        } else if (distSq <= MAX_LABEL_DIST * MAX_LABEL_DIST) {
          nameSprite.visible = true;
          nameSprite.material.depthTest = true;
          nameSprite.renderOrder = 0;
          const dist = Math.sqrt(distSq);
          nameSprite.material.opacity = Math.max(
            0.25,
            1 - (dist - ALWAYS_VISIBLE_DIST) / (MAX_LABEL_DIST - ALWAYS_VISIBLE_DIST)
          );
        } else {
          nameSprite.visible = false;
        }
      }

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
          rp.parts.leftArmPivot.rotation.x = rp.leftHandTorch ? 0.45 - legSwing * 0.25 : -legSwing * 0.8;
        } else {
          rp.walkTime += dt * 1.2;
          rp.parts.leftLegPivot.rotation.x = 0;
          rp.parts.rightLegPivot.rotation.x = 0;
          rp.parts.leftArmPivot.rotation.x = rp.leftHandTorch ? 0.45 : 0;
          rp.parts.head.rotation.x = Math.sin(rp.walkTime * 0.5) * 0.03;
        }

        if (rp.eating) {
          rp.actionTime += dt * 16;
          rp.parts.rightArmPivot.rotation.x = 1.35 + Math.sin(rp.actionTime) * 0.22;
          rp.parts.rightArmPivot.rotation.z = -0.38;
        } else if (rp.swinging) {
          rp.actionTime += dt * 18;
          rp.parts.rightArmPivot.rotation.x = 1.65 - Math.sin(rp.actionTime) * 1.35;
          rp.parts.rightArmPivot.rotation.z = -0.15;
        } else {
          rp.actionTime = 0;
          rp.parts.rightArmPivot.rotation.x = 0.35 + legSwing * 0.65;
          rp.parts.rightArmPivot.rotation.z = 0;
        }
      }
    }

    // Animate and dispose temporary dead-player corpses on the ground
    for (const [id, corpse] of this.corpses.entries()) {
      corpse.age += dt;
      if (corpse.age >= corpse.maxAge) {
        this.disposeCorpse(corpse);
        this.corpses.delete(id);
        continue;
      }

      const fallT = Math.min(1, corpse.age / 0.35);
      const ease = 1 - (1 - fallT) * (1 - fallT);
      corpse.bodyGroup.rotation.x = -ease * (Math.PI / 2);
      corpse.bodyGroup.position.y = ease * 0.22;
      corpse.parts.leftArmPivot.rotation.z = -ease * 0.42;
      corpse.parts.rightArmPivot.rotation.z = ease * 0.42;
      corpse.parts.leftLegPivot.rotation.z = -ease * 0.16;
      corpse.parts.rightLegPivot.rotation.z = ease * 0.16;
      corpse.parts.head.rotation.y = ease * 0.25;

      const fadeWindow = 0.6;
      if (corpse.age > corpse.maxAge - fadeWindow) {
        const fade = Math.max(0, (corpse.maxAge - corpse.age) / fadeWindow);
        corpse.mesh.position.y = corpse.baseY - (1 - fade) * 0.25;
        for (const mat of corpse.materials) {
          if (!mat.transparent) mat.transparent = true;
          mat.opacity = fade;
        }
      }
    }
  }

  sendPlayerState() {
    if (!this.connected || !this.ws || this.ws.readyState !== WebSocket.OPEN) return;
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
        dead: Boolean(this.player.dead),
        heldItem: this.hud ? this.hud.getSelectedItem() : null,
        leftHandTorch: Boolean(this.player.leftHandTorch),
        swinging: this.player.swingTimer > 0,
        eating: this.player.eatTimer > 0,
        godMode: Boolean(this.player.godMode),
      })
    );
  }
}
