import * as THREE from 'three';

const DEFAULT_BACKEND_URL = import.meta.env.VITE_BACKEND_URL || 'http://localhost:4000';

export class GameClient {
  constructor({ scene, world, player, environment, hud }) {
    this.scene = scene;
    this.world = world;
    this.player = player;
    this.environment = environment;
    this.hud = hud;

    this.backendUrl = DEFAULT_BACKEND_URL;
    this.mapServerUrl = import.meta.env.VITE_MAP_SERVER_URL || 'http://localhost:4001';
    this.token = localStorage.getItem('voxel_auth_token') || null;
    this.user = null;
    this.currentMap = null;

    this.ws = null;
    this.connected = false;
    this.sendTimer = 0;
    this.sendInterval = 1 / 20;
    this.seq = 0;
    this.lastStreamCx = null;
    this.lastStreamCz = null;
    this.fetchingChunks = false;

    // Remote players rendered as simple colored voxel avatars, interpolated between backend ticks
    this.remoteGroup = new THREE.Group();
    this.remoteGroup.name = 'remote-players-group';
    this.scene.add(this.remoteGroup);
    this.remotePlayers = new Map();

    // Forward local block edits to backend without modifying World.js
    this.applyingRemote = false;
    const origSetBlock = this.world.setBlock.bind(this.world);
    this.world.setBlock = (x, y, z, type, recordMod = true) => {
      const changed = origSetBlock(x, y, z, type, recordMod);
      if (changed && !this.applyingRemote && recordMod && this.connected) {
        this.sendBlockChange(x, y, z, type);
      }
      return changed;
    };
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
    return data.player;
  }

  async listMaps() {
    const data = await this.apiFetch('/api/maps');
    if (data.mapServerUrl) this.mapServerUrl = data.mapServerUrl;
    return data.maps;
  }

  async createMap(name, passcode = '') {
    const data = await this.apiFetch('/api/maps', {
      method: 'POST',
      body: JSON.stringify({ name, passcode }),
    });
    if (data.mapServerUrl) this.mapServerUrl = data.mapServerUrl;
    return data.map;
  }

  async joinMapByPasscode(passcode) {
    const data = await this.apiFetch('/api/maps/join', {
      method: 'POST',
      body: JSON.stringify({ passcode }),
    });
    if (data.mapServerUrl) this.mapServerUrl = data.mapServerUrl;
    return data.map;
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
      torches: [],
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

  async fetchChunksAround(mapId, cx, cz, radius = 6) {
    if (this.fetchingChunks) return null;
    this.fetchingChunks = true;
    try {
      const res = await fetch(
        `${this.mapServerUrl}/maps/${encodeURIComponent(mapId)}/chunks?cx=${cx}&cz=${cz}&radius=${radius}`,
        { headers: { Authorization: `Bearer ${this.token}` } }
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
        if (this.world.hasStreamingChunk(ch.cx, ch.cz)) continue;
        const binStr = atob(ch.dataBase64);
        const bytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) {
          bytes[i] = binStr.charCodeAt(i);
        }
        this.world.setChunkData(ch.cx, ch.cz, bytes);
      }
      return data;
    } finally {
      this.fetchingChunks = false;
    }
  }

  async enterMap(map) {
    this.currentMap = map;
    this.lastStreamCx = 256;
    this.lastStreamCz = 256;
    const initial = await this.fetchChunksAround(map.id, 256, 256, 6);
    if (initial?.spawn) {
      this.player.setSpawn(initial.spawn.x, initial.spawn.y, initial.spawn.z);
    }
    this.connectWs(map.id);
  }

  connectWs(mapId) {
    this.disconnectWs();
    if (!this.token || !mapId) return;

    const wsBase = this.backendUrl.replace(/^http/i, 'ws');
    const url = `${wsBase}/ws?token=${encodeURIComponent(this.token)}&mapId=${encodeURIComponent(mapId)}`;
    this.ws = new WebSocket(url);

    this.ws.addEventListener('open', () => {
      this.connected = true;
      if (this.hud) this.hud.showToast(`Connected to ${this.currentMap?.name || 'Map'}`, 2.0);
    });

    this.ws.addEventListener('close', () => {
      this.connected = false;
      this.clearRemotePlayers();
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

    if (msg.type === 'welcome') {
      if (typeof msg.tickRateHz === 'number' && msg.tickRateHz > 0) {
        this.sendInterval = 1 / msg.tickRateHz;
      }
      return;
    }

    if (msg.type === 'tick') {
      // Apply radius-filtered block changes from other players
      if (Array.isArray(msg.blockChanges)) {
        this.applyingRemote = true;
        try {
          for (const bc of msg.blockChanges) {
            if (bc.playerId === this.user?.id) continue;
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

  createRemotePlayerMesh(p) {
    const cfg = p.characterConfig || {};
    const group = new THREE.Group();

    const shirtMat = new THREE.MeshLambertMaterial({ color: cfg.shirtColor || '#3b82f6' });
    const skinMat = new THREE.MeshLambertMaterial({ color: cfg.skinColor || '#f2c29b' });
    const pantsMat = new THREE.MeshLambertMaterial({ color: cfg.pantsColor || '#1e3a8a' });

    const legs = new THREE.Mesh(new THREE.BoxGeometry(0.48, 0.7, 0.24), pantsMat);
    legs.position.y = 0.35;
    group.add(legs);

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, 0.26), shirtMat);
    torso.position.y = 1.0;
    group.add(torso);

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), skinMat);
    head.position.y = 1.55;
    group.add(head);

    const scale = typeof cfg.bodyScale === 'number' ? cfg.bodyScale : 1.0;
    group.scale.setScalar(scale);
    group.position.set(p.x, p.y, p.z);

    return {
      mesh: group,
      targetPos: new THREE.Vector3(p.x, p.y, p.z),
      velocity: new THREE.Vector3(p.vx || 0, p.vy || 0, p.vz || 0),
      targetYaw: p.yaw || 0,
    };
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

    // Stream 8KM x 8KM chunks around player as they move
    if (this.world.streamingMode && this.currentMap) {
      const cx = Math.floor(this.player.position.x / 16);
      const cz = Math.floor(this.player.position.z / 16);
      if (cx !== this.lastStreamCx || cz !== this.lastStreamCz) {
        this.lastStreamCx = cx;
        this.lastStreamCz = cz;
        void this.fetchChunksAround(this.currentMap.id, cx, cz, 6).then(() => {
          this.world.unloadFarChunks(cx, cz, 8);
        });
      }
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
          godMode: Boolean(this.player.godMode),
        })
      );
    }

    // Simulate/extrapolate remote players smoothly between backend ticks
    const blend = Math.min(1, dt * 14);
    for (const rp of this.remotePlayers.values()) {
      rp.targetPos.addScaledVector(rp.velocity, dt);
      rp.mesh.position.lerp(rp.targetPos, blend);
      rp.mesh.rotation.y += (rp.targetYaw - rp.mesh.rotation.y) * blend;
    }
  }
}
