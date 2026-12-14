const DB_NAME = 'voxel_resources_db';
const STORE_NAME = 'sounds';
const DB_VERSION = 1;

export class ResourceManager {
  constructor() {
    this.wasm = null;
    this.db = null;
    this.rawBuffers = new Map(); // id -> ArrayBuffer
    this.audioBuffers = new Map(); // id -> AudioBuffer
    this.audioCtx = null;
    this.ambientLoops = new Map(); // id -> { src, gain }
    this.ambientStarted = false;
    this.onProgress = null;
    this.synced = false;
    this.volumes = this._loadLocalVolumes();
  }

  _loadLocalVolumes() {
    try {
      const raw = localStorage.getItem('voxel_player_settings');
      if (raw) {
        const p = JSON.parse(raw);
        return {
          masterVolume: typeof p.masterVolume === 'number' ? Math.max(0, Math.min(1, p.masterVolume)) : 1,
          sfxVolume: typeof p.sfxVolume === 'number' ? Math.max(0, Math.min(1, p.sfxVolume)) : 1,
          musicVolume: typeof p.musicVolume === 'number' ? Math.max(0, Math.min(1, p.musicVolume)) : 1,
        };
      }
    } catch {
      // ignore storage errors
    }
    return { masterVolume: 1, sfxVolume: 1, musicVolume: 1 };
  }

  getVolumes() {
    return { ...this.volumes };
  }

  setVolumes(next) {
    if (!next || typeof next !== 'object') return;
    const clamp01 = (v, fb) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb);
    this.volumes = {
      masterVolume: clamp01(next.masterVolume, this.volumes.masterVolume),
      sfxVolume: clamp01(next.sfxVolume, this.volumes.sfxVolume),
      musicVolume: clamp01(next.musicVolume, this.volumes.musicVolume),
    };
    try {
      localStorage.setItem('voxel_player_settings', JSON.stringify(this.volumes));
    } catch {
      // ignore storage errors
    }
  }

  async initWasm() {
    if (this.wasm) return this.wasm;
    const res = await fetch('/wasm/resource_sync.wasm');
    const bytes = await res.arrayBuffer();
    const { instance } = await WebAssembly.instantiate(bytes);
    this.wasm = instance.exports;
    return this.wasm;
  }

  computeWasmHash(uint8Array) {
    if (!this.wasm) return null;
    const neededPages = Math.ceil(uint8Array.length / 65536);
    const currentPages = this.wasm.memory.buffer.byteLength / 65536;
    if (neededPages > currentPages) {
      this.wasm.memory.grow(neededPages - currentPages);
    }
    const mem = new Uint8Array(this.wasm.memory.buffer);
    mem.set(uint8Array, 0);
    const hash = this.wasm.fnv1a(0, uint8Array.length) >>> 0;
    return hash.toString(16).padStart(8, '0');
  }

  openDb() {
    if (this.db) return Promise.resolve(this.db);
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        }
      };
      req.onsuccess = () => {
        this.db = req.result;
        resolve(this.db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async getAllLocal() {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  }

  async putLocal(record) {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  async deleteLocal(id) {
    const db = await this.openDb();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  }

  /**
   * Syncs sound resources with map-server:
   * - Deletes old local resources no longer in server manifest
   * - Downloads only new/changed resources, verifies with Wasm fnv1a, and saves to IndexedDB
   */
  async syncWithServer(mapServerUrl) {
    await this.initWasm();
    const res = await fetch(`${mapServerUrl}/resources/manifest`);
    if (!res.ok) throw new Error('Failed to fetch resource manifest');
    const { files = [] } = await res.json();

    const localEntries = await this.getAllLocal();
    const localMap = new Map(localEntries.map((item) => [item.id, item]));
    const remoteIds = new Set(files.map((f) => f.id));

    let deletedCount = 0;
    let downloadedCount = 0;

    // 1. Delete old resources that no longer exist on the backend
    for (const localItem of localEntries) {
      if (!remoteIds.has(localItem.id)) {
        await this.deleteLocal(localItem.id);
        this.rawBuffers.delete(localItem.id);
        this.audioBuffers.delete(localItem.id);
        deletedCount++;
      }
    }

    // 2. Download only new or changed resources and verify checksum via Wasm
    let processed = 0;
    const total = files.length;
    if (this.onProgress) {
      this.onProgress({ loaded: 0, total, currentFile: '', done: total === 0 });
    }

    for (const file of files) {
      const existing = localMap.get(file.id);
      if (existing && existing.hash === file.hash && existing.data) {
        this.rawBuffers.set(file.id, existing.data);
        processed++;
        if (this.onProgress) {
          this.onProgress({ loaded: processed, total, currentFile: `${file.filename} (cached)`, done: processed === total });
        }
        continue;
      }

      if (this.onProgress) {
        this.onProgress({ loaded: processed, total, currentFile: `Downloading ${file.filename}...`, done: false });
      }
      const fileRes = await fetch(`${mapServerUrl}${file.url}`);
      if (!fileRes.ok) {
        processed++;
        continue;
      }
      const arrayBuf = await fileRes.arrayBuffer();
      const bytes = new Uint8Array(arrayBuf);
      const wasmHash = this.computeWasmHash(bytes);
      if (wasmHash !== file.hash) {
        console.warn(`[ResourceManager] Wasm checksum mismatch for ${file.filename}: ${wasmHash} !== ${file.hash}`);
        processed++;
        continue;
      }

      await this.putLocal({
        id: file.id,
        filename: file.filename,
        hash: file.hash,
        mimeType: file.mimeType,
        data: arrayBuf,
        updatedAt: Date.now(),
      });
      this.rawBuffers.set(file.id, arrayBuf);
      this.audioBuffers.delete(file.id);
      downloadedCount++;
      processed++;
      if (this.onProgress) {
        this.onProgress({ loaded: processed, total, currentFile: file.filename, done: processed === total });
      }
    }

    this.synced = true;
    if (this.onProgress) {
      this.onProgress({ loaded: total, total, currentFile: 'Ready', done: true, downloadedCount, deletedCount });
    }
    console.log(
      `[ResourceManager] Wasm sync complete: ${files.length} total, ${downloadedCount} downloaded, ${deletedCount} deleted`
    );
    return { total: files.length, downloadedCount, deletedCount };
  }

  ensureAudioContext() {
    if (!this.audioCtx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return null;
      this.audioCtx = new AudioCtx();
    }
    if (this.audioCtx.state === 'suspended') {
      void this.audioCtx.resume();
    }
    return this.audioCtx;
  }

  async getDecodedBuffer(id) {
    const raw = this.rawBuffers.get(id);
    if (!raw) return null;
    const ctx = this.ensureAudioContext();
    if (!ctx) return null;

    let decoded = this.audioBuffers.get(id);
    if (!decoded) {
      decoded = await ctx.decodeAudioData(raw.slice(0));
      this.audioBuffers.set(id, decoded);
    }
    return decoded;
  }

  updateListener(pos, forward) {
    if (!this.audioCtx || this.audioCtx.state !== 'running') return;
    const l = this.audioCtx.listener;
    if (l.positionX) {
      l.positionX.value = pos.x;
      l.positionY.value = pos.y;
      l.positionZ.value = pos.z;
      l.forwardX.value = forward.x;
      l.forwardY.value = forward.y;
      l.forwardZ.value = forward.z;
      l.upX.value = 0;
      l.upY.value = 1;
      l.upZ.value = 0;
    } else if (l.setPosition) {
      l.setPosition(pos.x, pos.y, pos.z);
      l.setOrientation(forward.x, forward.y, forward.z, 0, 1, 0);
    }
  }

  playTntFuseSound(volume = 0.5) {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const gainLevel = Math.max(0, Math.min(1, volume * this.masterVolume * this.sfxVolume));
    if (gainLevel <= 0.001) return;

    const now = ctx.currentTime;
    const duration = 0.7;
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const output = noiseBuffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      output[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.setValueAtTime(2200, now);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gainLevel * 0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    noise.connect(hp);
    hp.connect(g);
    g.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  playExplosionSound(volume = 0.95) {
    const ctx = this.ensureAudioContext();
    if (!ctx) return;
    const gainLevel = Math.max(0, Math.min(1, volume * this.masterVolume * this.sfxVolume));
    if (gainLevel <= 0.001) return;

    const now = ctx.currentTime;
    const duration = 1.5;

    // 1. Sub-bass thump (150 Hz -> 20 Hz)
    const osc = ctx.createOscillator();
    const oscGain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(150, now);
    osc.frequency.exponentialRampToValueAtTime(20, now + 0.4);
    oscGain.gain.setValueAtTime(gainLevel, now);
    oscGain.gain.exponentialRampToValueAtTime(0.001, now + 0.5);
    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.52);

    // 2. Crunchy lowpass white-noise blast (800 Hz -> 80 Hz over 1.5s)
    const bufferSize = Math.floor(ctx.sampleRate * duration);
    const buf = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
    const ch = buf.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      ch[i] = Math.random() * 2 - 1;
    }
    const noise = ctx.createBufferSource();
    noise.buffer = buf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(800, now);
    filter.frequency.exponentialRampToValueAtTime(80, now + 0.6);
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(gainLevel, now);
    noiseGain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    noise.connect(filter);
    filter.connect(noiseGain);
    noiseGain.connect(ctx.destination);
    noise.start(now);
    noise.stop(now + duration);
  }

  async play(id, volume = 0.5) {
    const decoded = await this.getDecodedBuffer(id);
    if (!decoded || !this.audioCtx) return;

    const src = this.audioCtx.createBufferSource();
    src.buffer = decoded;
    const gain = this.audioCtx.createGain();
    gain.gain.value = volume * this.volumes.masterVolume * this.volumes.sfxVolume;
    src.connect(gain);
    gain.connect(this.audioCtx.destination);
    src.start(0);
  }

  async play3D(id, x, y, z, volume = 0.55, maxDuration = null) {
    const decoded = await this.getDecodedBuffer(id);
    if (!decoded || !this.audioCtx || this.audioCtx.state !== 'running') return;

    const src = this.audioCtx.createBufferSource();
    src.buffer = decoded;

    const panner = this.audioCtx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 3;
    panner.maxDistance = 36;
    panner.rolloffFactor = 1.4;
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    } else if (panner.setPosition) {
      panner.setPosition(x, y, z);
    }

    const gain = this.audioCtx.createGain();
    gain.gain.value = volume * this.volumes.masterVolume * this.volumes.sfxVolume;

    src.connect(panner);
    panner.connect(gain);
    gain.connect(this.audioCtx.destination);
    if (maxDuration && decoded.duration > maxDuration) {
      const offset = Math.random() * Math.max(0, decoded.duration - maxDuration);
      src.start(0, offset, maxDuration);
    } else {
      src.start(0);
    }
  }

  async startAmbientLoops() {
    if (this.ambientStarted) return;
    const ctx = this.ensureAudioContext();
    if (!ctx || ctx.state !== 'running') return;
    this.ambientStarted = true;

    const ids = ['birds', 'jungle', 'music_day', 'music_night'];
    for (const id of ids) {
      const decoded = await this.getDecodedBuffer(id);
      if (!decoded) continue;
      const src = ctx.createBufferSource();
      src.buffer = decoded;
      src.loop = true;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      src.connect(gain);
      gain.connect(ctx.destination);
      src.start(0);
      this.ambientLoops.set(id, { src, gain });
    }
  }

  updateAmbience(dt, isNight) {
    if (!this.synced || !this.audioCtx || this.audioCtx.state !== 'running') return;
    if (!this.ambientStarted) {
      void this.startAmbientLoops();
      return;
    }

    const sfxScale = this.volumes.masterVolume * this.volumes.sfxVolume;
    const musicScale = this.volumes.masterVolume * this.volumes.musicVolume;
    const targets = {
      birds: (isNight ? 0.0 : 0.24) * sfxScale,
      jungle: (isNight ? 0.14 : 0.22) * sfxScale,
      music_day: (isNight ? 0.0 : 0.18) * musicScale,
      music_night: (isNight ? 0.20 : 0.0) * musicScale,
    };

    const rate = Math.min(1, dt * 0.8);
    for (const [id, node] of this.ambientLoops.entries()) {
      const target = targets[id] ?? 0;
      node.gain.gain.value += (target - node.gain.gain.value) * rate;
    }
  }

  stopAmbience() {
    for (const node of this.ambientLoops.values()) {
      try {
        node.src.stop();
        node.src.disconnect();
        node.gain.disconnect();
      } catch {
        // ignore already stopped
      }
    }
    this.ambientLoops.clear();
    this.ambientStarted = false;
  }
}
