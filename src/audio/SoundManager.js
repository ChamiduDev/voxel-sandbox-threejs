const SETTINGS_STORAGE_KEY = 'voxel_player_settings';

const SOUND_FILES = {
  birds: '/sounds/birds.ogg',
  footstep: '/sounds/footstep.ogg',
  hurt: '/sounds/hurt.ogg',
  jungle: '/sounds/jungle.ogg',
  mine: '/sounds/mine.mp3',
  music_night: '/sounds/music_night.ogg',
  place: '/sounds/place.mp3',
  predator: '/sounds/predator.ogg',
  sheep: '/sounds/sheep.ogg',
};

/**
 * Self-contained local Web Audio sound & ambience manager.
 * Loads local sound assets from /sounds/ (with procedural fallback if needed),
 * provides 3D spatialization, ambient/music loops, and persistent mute/volume controls.
 */
export class SoundManager {
  constructor() {
    this.audioCtx = null;
    this.rawBuffers = new Map(); // id -> ArrayBuffer
    this.audioBuffers = new Map(); // id -> AudioBuffer
    this.pendingLoads = new Map(); // id -> Promise<AudioBuffer | null>
    this.ambientLoops = new Map(); // id -> { src, gain }
    this.ambientStarted = false;
    this.volumes = this._loadLocalSettings();
  }

  _loadLocalSettings() {
    try {
      const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
      if (raw) {
        const p = JSON.parse(raw);
        return {
          masterVolume: typeof p.masterVolume === 'number' ? Math.max(0, Math.min(1, p.masterVolume)) : 1,
          sfxVolume: typeof p.sfxVolume === 'number' ? Math.max(0, Math.min(1, p.sfxVolume)) : 1,
          musicVolume: typeof p.musicVolume === 'number' ? Math.max(0, Math.min(1, p.musicVolume)) : 1,
          muted: Boolean(p.muted),
        };
      }
    } catch {
      // ignore storage errors
    }
    return { masterVolume: 1, sfxVolume: 1, musicVolume: 1, muted: false };
  }

  _persistSettings() {
    try {
      localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(this.volumes));
    } catch {
      // ignore storage errors
    }
  }

  getVolumes() {
    return { ...this.volumes };
  }

  isMuted() {
    return Boolean(this.volumes.muted);
  }

  setMuted(muted) {
    this.volumes.muted = Boolean(muted);
    this._persistSettings();
    if (this.volumes.muted) {
      for (const node of this.ambientLoops.values()) {
        node.gain.gain.value = 0;
      }
    }
    return this.volumes.muted;
  }

  toggleMute() {
    return this.setMuted(!this.volumes.muted);
  }

  setVolumes(next) {
    if (!next || typeof next !== 'object') return;
    const clamp01 = (v, fb) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fb;
    this.volumes = {
      masterVolume: clamp01(next.masterVolume, this.volumes.masterVolume),
      sfxVolume: clamp01(next.sfxVolume, this.volumes.sfxVolume),
      musicVolume: clamp01(next.musicVolume, this.volumes.musicVolume),
      muted: typeof next.muted === 'boolean' ? next.muted : this.volumes.muted,
    };
    this._persistSettings();
    if (this.volumes.muted) {
      for (const node of this.ambientLoops.values()) {
        node.gain.gain.value = 0;
      }
    }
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

  async _getOrLoadBuffer(id) {
    const existing = this.audioBuffers.get(id);
    if (existing) return existing;

    const pending = this.pendingLoads.get(id);
    if (pending) return pending;

    const ctx = this.ensureAudioContext();
    if (!ctx) return null;

    const task = (async () => {
      try {
        const url = SOUND_FILES[id];
        if (url) {
          let raw = this.rawBuffers.get(id);
          if (!raw) {
            const res = await fetch(url);
            if (res.ok) {
              raw = await res.arrayBuffer();
              this.rawBuffers.set(id, raw);
            }
          }
          if (raw) {
            const decoded = await ctx.decodeAudioData(raw.slice(0));
            this.audioBuffers.set(id, decoded);
            return decoded;
          }
        }
      } catch (err) {
        console.warn(`[SoundManager] Failed to load ${id}, using fallback:`, err);
      }

      const fallback = this._synthesizeFallback(ctx, id);
      if (fallback) {
        this.audioBuffers.set(id, fallback);
      }
      return fallback;
    })();

    this.pendingLoads.set(id, task);
    try {
      return await task;
    } finally {
      this.pendingLoads.delete(id);
    }
  }

  _synthesizeFallback(ctx, id) {
    const sr = ctx.sampleRate;

    if (id === 'music_day' || id === 'music_night') {
      const dur = 16.0;
      const len = Math.floor(sr * dur);
      const buf = ctx.createBuffer(1, len, sr);
      const d = buf.getChannelData(0);
      const notes =
        id === 'music_day'
          ? [261.63, 329.63, 392.0, 523.25, 392.0, 329.63, 293.66, 392.0]
          : [196.0, 233.08, 293.66, 349.23, 293.66, 233.08, 174.61, 220.0];
      const step = dur / notes.length;
      for (let n = 0; n < notes.length; n++) {
        const sIdx = Math.floor(n * step * sr);
        const nLen = Math.floor(step * sr);
        const freq = notes[n];
        for (let j = 0; j < nLen && sIdx + j < len; j++) {
          const t = j / sr;
          const env = Math.sin((j / nLen) * Math.PI);
          const pad =
            Math.sin(2 * Math.PI * freq * t) * 0.55 +
            Math.sin(2 * Math.PI * freq * 0.5 * t) * 0.3 +
            Math.sin(2 * Math.PI * freq * 1.5 * t) * 0.15;
          d[sIdx + j] += pad * env * 0.14;
        }
      }
      return buf;
    }

    return null;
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

  async play(id, volume = 0.5) {
    if (this.volumes.muted) return;
    const decoded = await this._getOrLoadBuffer(id);
    if (!decoded || !this.audioCtx || this.audioCtx.state !== 'running' || this.volumes.muted) return;

    const src = this.audioCtx.createBufferSource();
    src.buffer = decoded;
    const gain = this.audioCtx.createGain();
    gain.gain.value = volume * this.volumes.masterVolume * this.volumes.sfxVolume;
    src.connect(gain);
    gain.connect(this.audioCtx.destination);
    src.start(0);
  }

  async play3D(id, x, y, z, volume = 0.55, maxDuration = null) {
    if (this.volumes.muted) return;
    const decoded = await this._getOrLoadBuffer(id);
    if (!decoded || !this.audioCtx || this.audioCtx.state !== 'running' || this.volumes.muted) return;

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
      const decoded = await this._getOrLoadBuffer(id);
      if (!decoded || !this.ambientStarted) continue;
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
    if (!this.audioCtx || this.audioCtx.state !== 'running') return;
    if (!this.ambientStarted) {
      void this.startAmbientLoops();
      return;
    }

    if (this.volumes.muted) {
      for (const node of this.ambientLoops.values()) {
        node.gain.gain.value = 0;
      }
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
      } catch {
        // already stopped
      }
    }
    this.ambientLoops.clear();
    this.ambientStarted = false;
  }
}
