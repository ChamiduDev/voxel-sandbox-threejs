import * as THREE from 'three';
import { AIR } from './World.js';

const LIGHT_POOL_SIZE = 10;
const REMOTE_HELD_LIGHT_POOL_SIZE = 6;
const LIGHT_MAX_DIST = 22;
const LIGHT_MAX_DIST_SQ = LIGHT_MAX_DIST * LIGHT_MAX_DIST;

export class TorchManager {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;

    this.group = new THREE.Group();
    this.group.name = 'torches-group';
    scene.add(this.group);

    this.torches = new Map(); // "x,y,z" -> { key, x, y, z, nx, ny, nz, mesh, flame, flamePos, phase }
    this.time = 0;
    this.onTorchChange = null;

    /* Shared geometries & materials for 60 FPS */
    this.shaftGeo = new THREE.BoxGeometry(0.11, 0.56, 0.11);
    this.tipGeo = new THREE.BoxGeometry(0.13, 0.13, 0.13);
    this.coreGeo = new THREE.BoxGeometry(0.08, 0.10, 0.08);

    this.shaftMat = new THREE.MeshLambertMaterial({ color: 0x7c5229 });
    this.tipMat = new THREE.MeshBasicMaterial({ color: 0xffa826 });
    this.coreMat = new THREE.MeshBasicMaterial({ color: 0xfff3b0 });

    /* Fixed pool of PointLights attached dynamically to nearest torches */
    this.lightPool = [];
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffb45c, 0, 14, 1.5);
      light.visible = false;
      scene.add(light);
      this.lightPool.push(light);
    }

    /* Dedicated PointLight when player is holding a torch in hand */
    this.heldLight = new THREE.PointLight(0xffba66, 0, 12, 1.6);
    this.heldLight.visible = false;
    scene.add(this.heldLight);

    /* Pooled PointLights for remote players carrying a torch */
    this.remoteHeldLightPool = [];
    for (let i = 0; i < REMOTE_HELD_LIGHT_POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffba66, 0, 12, 1.6);
      light.visible = false;
      scene.add(light);
      this.remoteHeldLightPool.push(light);
    }

    /* Reusable scratch lists for nearest-torch selection (zero GC churn) */
    this._nearest = [];
    this._nearestRemote = [];
  }

  keyOf(x, y, z) {
    return `${x},${y},${z}`;
  }

  hasTorchAt(x, y, z) {
    return this.torches.has(this.keyOf(x, y, z));
  }

  canPlaceAt(x, y, z, nx, ny, nz) {
    // Disallow hanging upside-down on ceilings
    if (ny < 0) return false;
    if (this.world.getBlock(x, y, z) !== AIR) return false;
    if (this.hasTorchAt(x, y, z)) return false;
    // Must attach to a solid supporting block
    const sx = x - nx;
    const sy = y - ny;
    const sz = z - nz;
    return this.world.isSolid(sx, sy, sz);
  }

  placeTorch(x, y, z, nx = 0, ny = 1, nz = 0, skipSupportCheck = false, silent = false) {
    if (!skipSupportCheck && !this.canPlaceAt(x, y, z, nx, ny, nz)) return false;
    if (this.hasTorchAt(x, y, z)) return false;

    const root = new THREE.Group();

    const shaft = new THREE.Mesh(this.shaftGeo, this.shaftMat);
    shaft.position.set(0, 0.28, 0);
    root.add(shaft);

    const flame = new THREE.Group();
    flame.position.set(0, 0.59, 0);
    const tip = new THREE.Mesh(this.tipGeo, this.tipMat);
    const core = new THREE.Mesh(this.coreGeo, this.coreMat);
    core.position.set(0, 0.04, 0);
    flame.add(tip);
    flame.add(core);
    root.add(flame);

    // Position on floor or mounted at an angle on a wall
    const flamePos = new THREE.Vector3();
    if (ny === 1) {
      root.position.set(x + 0.5, y, z + 0.5);
      flamePos.set(x + 0.5, y + 0.68, z + 0.5);
    } else {
      const tilt = 0.42;
      const wallOffset = 0.44;
      const baseY = y + 0.22;
      root.position.set(
        x + 0.5 - nx * wallOffset,
        baseY,
        z + 0.5 - nz * wallOffset
      );
      if (nx === 1) root.rotation.z = -tilt;
      else if (nx === -1) root.rotation.z = tilt;
      else if (nz === 1) root.rotation.x = tilt;
      else if (nz === -1) root.rotation.x = -tilt;

      flamePos.set(
        x + 0.5 - nx * 0.16,
        baseY + 0.56,
        z + 0.5 - nz * 0.16
      );
    }

    this.group.add(root);
    const key = this.keyOf(x, y, z);
    this.torches.set(key, {
      key,
      x, y, z,
      nx, ny, nz,
      mesh: root,
      flame,
      flamePos,
      phase: Math.random() * Math.PI * 2
    });
    if (!silent && this.onTorchChange) {
      this.onTorchChange({ x, y, z, nx, ny, nz, action: 'add' });
    }
    return true;
  }

  removeTorchAt(x, y, z, silent = false) {
    const key = this.keyOf(x, y, z);
    const t = this.torches.get(key);
    if (!t) return false;
    this.group.remove(t.mesh);
    this.torches.delete(key);
    if (!silent && this.onTorchChange) {
      this.onTorchChange({ x, y, z, action: 'remove' });
    }
    return true;
  }

  /**
   * Remove any torches whose supporting block was just mined.
   * Returns the number of popped torches so they can be returned to inventory.
   */
  removeTorchesSupportedBy(bx, by, bz) {
    let removed = 0;
    const toDelete = [];
    for (const t of this.torches.values()) {
      const sx = t.x - t.nx;
      const sy = t.y - t.ny;
      const sz = t.z - t.nz;
      if (sx === bx && sy === by && sz === bz) {
        toDelete.push(t);
      }
    }
    for (const t of toDelete) {
      this.group.remove(t.mesh);
      this.torches.delete(t.key);
      if (this.onTorchChange) {
        this.onTorchChange({ x: t.x, y: t.y, z: t.z, action: 'remove' });
      }
      removed++;
    }
    return removed;
  }

  clearAll() {
    for (const t of this.torches.values()) {
      this.group.remove(t.mesh);
    }
    this.torches.clear();
    for (let i = 0; i < this.lightPool.length; i++) {
      this.lightPool[i].intensity = 0;
      this.lightPool[i].visible = false;
    }
    for (let i = 0; i < this.remoteHeldLightPool.length; i++) {
      this.remoteHeldLightPool[i].intensity = 0;
      this.remoteHeldLightPool[i].visible = false;
    }
  }

  serialize() {
    const out = [];
    for (const t of this.torches.values()) {
      out.push([t.x, t.y, t.z, t.nx, t.ny, t.nz]);
    }
    return out;
  }

  load(entries) {
    this.clearAll();
    if (!Array.isArray(entries)) return;
    for (const e of entries) {
      if (Array.isArray(e) && e.length >= 3) {
        const [x, y, z, nx = 0, ny = 1, nz = 0] = e;
        this.placeTorch(x, y, z, nx, ny, nz, true, true);
      } else if (e && typeof e === 'object' && typeof e.x === 'number') {
        this.placeTorch(
          e.x,
          e.y,
          e.z,
          typeof e.nx === 'number' ? e.nx : 0,
          typeof e.ny === 'number' ? e.ny : 1,
          typeof e.nz === 'number' ? e.nz : 0,
          true,
          true
        );
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Per-frame flicker + dynamic pooled PointLight assignment          */
  /* ------------------------------------------------------------------ */
  update(dt, playerPos, holdingTorch, playerDead, remoteTorchHolders = null) {
    this.time += dt;

    // 1. Held torch warm glow around the player
    if (holdingTorch && !playerDead) {
      const flicker = 1 + Math.sin(this.time * 11.5) * 0.07 + Math.sin(this.time * 23.1) * 0.04;
      this.heldLight.visible = true;
      this.heldLight.position.set(playerPos.x, playerPos.y + 1.48, playerPos.z);
      this.heldLight.intensity = 2.4 * flicker;
    } else {
      this.heldLight.visible = false;
      this.heldLight.intensity = 0;
    }

    // 1b. Remote players carrying torches
    const nearestRemote = this._nearestRemote;
    nearestRemote.length = 0;
    if (Array.isArray(remoteTorchHolders)) {
      for (let i = 0; i < remoteTorchHolders.length; i++) {
        const pos = remoteTorchHolders[i];
        const dx = pos.x - playerPos.x;
        const dy = pos.y - playerPos.y;
        const dz = pos.z - playerPos.z;
        const distSq = dx * dx + dy * dy + dz * dz;
        if (distSq <= LIGHT_MAX_DIST_SQ) {
          nearestRemote.push({ pos, distSq, idx: i });
        }
      }
      if (nearestRemote.length > REMOTE_HELD_LIGHT_POOL_SIZE) {
        nearestRemote.sort((a, b) => a.distSq - b.distSq);
      }
    }
    const activeRemoteCount = Math.min(REMOTE_HELD_LIGHT_POOL_SIZE, nearestRemote.length);
    for (let i = 0; i < REMOTE_HELD_LIGHT_POOL_SIZE; i++) {
      const light = this.remoteHeldLightPool[i];
      if (i < activeRemoteCount) {
        const { pos, distSq, idx } = nearestRemote[i];
        const dist = Math.sqrt(distSq);
        const fade = Math.max(0, Math.min(1, 1 - (dist - 15) / (LIGHT_MAX_DIST - 15)));
        const flicker = 1 + Math.sin(this.time * 11.5 + idx) * 0.07 + Math.sin(this.time * 23.1 + idx) * 0.04;
        light.visible = true;
        light.position.set(pos.x, pos.y + 1.48, pos.z);
        light.intensity = 2.4 * fade * flicker;
      } else {
        light.visible = false;
        light.intensity = 0;
      }
    }

    // 2. Collect nearby placed torches & animate subtle flame flicker
    const nearest = this._nearest;
    nearest.length = 0;

    for (const t of this.torches.values()) {
      const dx = t.flamePos.x - playerPos.x;
      const dy = t.flamePos.y - (playerPos.y + 1.0);
      const dz = t.flamePos.z - playerPos.z;
      const distSq = dx * dx + dy * dy + dz * dz;

      if (distSq <= LIGHT_MAX_DIST_SQ) {
        const pulse = 0.92 + Math.sin(this.time * 10 + t.phase) * 0.1 + Math.sin(this.time * 19 + t.phase * 1.7) * 0.05;
        t.flame.scale.set(pulse, 0.9 + pulse * 0.15, pulse);
        nearest.push({ t, distSq });
      }
    }

    if (nearest.length > LIGHT_POOL_SIZE) {
      nearest.sort((a, b) => a.distSq - b.distSq);
    }

    // 3. Assign pooled PointLights to up to LIGHT_POOL_SIZE nearest torches
    const activeCount = Math.min(LIGHT_POOL_SIZE, nearest.length);
    for (let i = 0; i < LIGHT_POOL_SIZE; i++) {
      const light = this.lightPool[i];
      if (i < activeCount) {
        const { t, distSq } = nearest[i];
        const dist = Math.sqrt(distSq);
        const fade = Math.max(0, Math.min(1, 1 - (dist - 15) / (LIGHT_MAX_DIST - 15)));
        const flicker = 1 + Math.sin(this.time * 9.5 + t.phase) * 0.09 + Math.sin(this.time * 21.3 + t.phase) * 0.04;

        light.visible = true;
        light.position.copy(t.flamePos);
        light.intensity = 3.2 * fade * flicker;
      } else {
        light.visible = false;
        light.intensity = 0;
      }
    }
  }
}
