import * as THREE from 'three';
import { WATER, WATER_SOURCE, BLOCK_DEFS } from '../world/World.js';
import { createPlayerTextures } from '../world/Textures.js';
import { HeldItem } from './HeldItem.js';

export class Player {
  constructor(world, camera, scene) {
    this.world = world;
    this.camera = camera;
    this.scene = scene;

    this.position = new THREE.Vector3(24.5, 40, 24.5);
    this.spawnPoint = new THREE.Vector3(24.5, 40, 24.5);
    this.velocity = new THREE.Vector3();

    this.yaw = 0;
    this.pitch = 0;
    this.cameraYaw = 0;
    this.cameraPitch = 0;

    this.width = 0.6;
    this.height = 1.8;
    this.eyeHeight = 1.62;

    this.onGround = false;
    this.inWater = false;
    this._flowCacheKey = '';
    this._flowCacheVec = new THREE.Vector3();
    this.thirdPerson = false;
    this.godMode = false;
    this.immuneMode = false;
    this.leftHandTorch = false;

    /* Health & combat state */
    this.maxHp = 20;
    this.hp = this.maxHp;
    this.invulnTimer = 0;
    this.dead = false;

    /* Callbacks (set by main.js) */
    this.onDamage = null;
    this.onHeal = null;
    this.onDeath = null;
    this.onRespawn = null;

    /* Animation state */
    this.walkTime = 0;
    this.swingDuration = 0.28;
    this.swingTimer = 0;
    this.eatDuration = 0.42;
    this.eatTimer = 0;
    this.moving = false;

    this.bodyMaterials = [];
    const { root, armTexture } = this.buildModel();
    this.model = root;
    scene.add(this.model);

    /* Visible 3D held tool / block (attached to rightArmPivot + 1st-person camera) */
    this.heldItem = new HeldItem(world, this.parts.rightArmPivot, camera, armTexture, this.parts.leftArmPivot);

    /* Scratch vectors to avoid per-frame allocations */
    this._forward = new THREE.Vector3();
    this._right = new THREE.Vector3();
    this._eye = new THREE.Vector3();
    this._dir = new THREE.Vector3();
  }

  /* ------------------------------------------------------------------ */
  /*  Character model                                                   */
  /* ------------------------------------------------------------------ */
  buildModel() {
    const tex = createPlayerTextures();
    const root = new THREE.Group();

    const mkMat = (map) => {
      const mat = new THREE.MeshLambertMaterial({ map });
      this.bodyMaterials.push(mat);
      return mat;
    };

    const headMats = [
      mkMat(tex.headSide),  // +x
      mkMat(tex.headSide),  // -x
      mkMat(tex.headTop),   // +y
      mkMat(tex.headSide),  // -y
      mkMat(tex.headSide),  // +z (back)
      mkMat(tex.face)       // -z (front)
    ];

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.5, 0.5), headMats);
    head.position.set(0, 1.55, 0);
    root.add(head);

    const torsoMat = mkMat(tex.body);
    const torso = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.6, 0.26),
      torsoMat
    );
    torso.position.set(0, 1.0, 0);
    root.add(torso);

    const armGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
    const armMat = mkMat(tex.arm);

    const leftArmPivot = new THREE.Group();
    leftArmPivot.position.set(-0.36, 1.28, 0);
    const leftArm = new THREE.Mesh(armGeo, armMat);
    leftArm.position.set(0, -0.3, 0);
    leftArmPivot.add(leftArm);
    root.add(leftArmPivot);

    const rightArmPivot = new THREE.Group();
    rightArmPivot.position.set(0.36, 1.28, 0);
    const rightArm = new THREE.Mesh(armGeo, armMat);
    rightArm.position.set(0, -0.3, 0);
    rightArmPivot.add(rightArm);
    root.add(rightArmPivot);

    const legGeo = new THREE.BoxGeometry(0.24, 0.7, 0.24);
    const legMat = mkMat(tex.leg);

    const leftLegPivot = new THREE.Group();
    leftLegPivot.position.set(-0.13, 0.7, 0);
    const leftLeg = new THREE.Mesh(legGeo, legMat);
    leftLeg.position.set(0, -0.35, 0);
    leftLegPivot.add(leftLeg);
    root.add(leftLegPivot);

    const rightLegPivot = new THREE.Group();
    rightLegPivot.position.set(0.13, 0.7, 0);
    const rightLeg = new THREE.Mesh(legGeo, legMat);
    rightLeg.position.set(0, -0.35, 0);
    rightLegPivot.add(rightLeg);
    root.add(rightLegPivot);

    this.torsoMat = torsoMat;
    this.legMat = legMat;
    this.parts = { head, torso, leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot };
    return { root, armTexture: tex.arm };
  }

  applyCharacterConfig(cfg) {
    if (!cfg) return;
    if (this.torsoMat) {
      this.torsoMat.color.set(cfg.shirtColor || '#ffffff');
    }
    if (this.legMat) {
      this.legMat.color.set(cfg.pantsColor || '#ffffff');
    }
    if (this.model && typeof cfg.bodyScale === 'number' && cfg.bodyScale > 0) {
      this.model.scale.setScalar(cfg.bodyScale);
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Health & Spawn                                                    */
  /* ------------------------------------------------------------------ */
  setSpawn(x, y, z) {
    this.spawnPoint.set(x, y, z);
    this.position.set(x, y, z);
  }

  toggleGodMode() {
    this.godMode = !this.godMode;
    this.velocity.set(0, 0, 0);
    return this.godMode;
  }

  toggleLeftHandTorch() {
    this.leftHandTorch = !this.leftHandTorch;
    this.heldItem.setLeftHandTorch(this.leftHandTorch);
    return this.leftHandTorch;
  }

  toggleImmuneMode() {
    this.immuneMode = !this.immuneMode;
    return this.immuneMode;
  }

  takeDamage(amount, knockbackDir = null) {
    if (this.godMode || this.immuneMode || this.dead || this.invulnTimer > 0 || amount <= 0) return false;

    this.hp = Math.max(0, this.hp - amount);
    this.invulnTimer = 0.85;

    if (knockbackDir) {
      this.velocity.x += knockbackDir.x * 6.5;
      this.velocity.z += knockbackDir.z * 6.5;
      this.velocity.y = Math.max(this.velocity.y, 4.8);
      this.onGround = false;
    }

    if (this.onDamage) this.onDamage(amount, this.hp, this.maxHp);

    if (this.hp <= 0) {
      this.dead = true;
      this.velocity.set(0, 0, 0);
      if (this.onDeath) this.onDeath();
    }
    return true;
  }

  heal(amount) {
    if (this.dead || amount <= 0 || this.hp >= this.maxHp) return false;
    const prev = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + amount);
    if (this.hp > prev && this.onHeal) {
      this.onHeal(this.hp - prev, this.hp, this.maxHp);
    }
    return this.hp > prev;
  }

  startEat() {
    this.eatTimer = this.eatDuration;
  }

  respawn() {
    this.dead = false;
    this.hp = this.maxHp;
    this.invulnTimer = 1.5;
    this.velocity.set(0, 0, 0);
    this.position.copy(this.spawnPoint);
    this.swingTimer = 0;
    this.eatTimer = 0;

    for (const mat of this.bodyMaterials) {
      mat.emissive.setHex(0x000000);
    }

    if (this.onRespawn) this.onRespawn(this.hp, this.maxHp);
  }

  resetForNewGame(x, y, z) {
    this.dead = false;
    this.hp = this.maxHp;
    this.invulnTimer = 0;
    this.velocity.set(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.cameraYaw = 0;
    this.cameraPitch = 0;
    this.thirdPerson = false;
    this.swingTimer = 0;
    this.eatTimer = 0;
    this.setSpawn(x, y, z);

    for (const mat of this.bodyMaterials) {
      mat.emissive.setHex(0x000000);
    }
  }

  setHeldItem(item) {
    this.heldItem.setItem(item);
  }

  /* ------------------------------------------------------------------ */
  /*  Physics helpers                                                   */
  /* ------------------------------------------------------------------ */
  collides() {
    const hw = this.width / 2;
    const x0 = Math.floor(this.position.x - hw);
    const x1 = Math.floor(this.position.x + hw - 1e-4);
    const y0 = Math.floor(this.position.y);
    const y1 = Math.floor(this.position.y + this.height - 1e-4);
    const z0 = Math.floor(this.position.z - hw);
    const z1 = Math.floor(this.position.z + hw - 1e-4);

    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (this.world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  getWaterFlowVector() {
    const isW = (t) => t === WATER || t === WATER_SOURCE;
    const bx = Math.floor(this.position.x);
    let by = Math.floor(this.position.y + 0.6);
    if (!isW(this.world.getBlock(bx, by, Math.floor(this.position.z)))) {
      by = Math.floor(this.position.y + 0.2);
    }
    const bz = Math.floor(this.position.z);
    const key = `${bx},${by},${bz}`;
    if (this._flowCacheKey === key) {
      return this._flowCacheVec;
    }
    this._flowCacheKey = key;

    const center = this.world.getBlock(bx, by, bz);
    if (!isW(center)) {
      return this._flowCacheVec.set(0, 0, 0);
    }

    let fx = 0;
    let fy = 0;
    let fz = 0;

    const above = this.world.getBlock(bx, by + 1, bz);
    const below = this.world.getBlock(bx, by - 1, bz);
    if (isW(above) && (below === 0 || isW(below))) {
      fy = -1.5;
    }

    // Bounded BFS on the same Y level to detect upstream sources/waterfalls and downstream drops/open edges
    const visited = new Set([`${bx},${bz}`]);
    const queue = [[bx, bz, 0]];
    let head = 0;
    const MAX_SCAN = 128;
    const MAX_DIST = 24;

    while (head < queue.length && visited.size < MAX_SCAN) {
      const [cx, cz, dist] = queue[head++];
      const ct = this.world.getBlock(cx, by, cz);
      const cAbove = this.world.getBlock(cx, by + 1, cz);
      const cBelow = this.world.getBlock(cx, by - 1, cz);

      if (dist > 0) {
        const dx = cx - bx;
        const dz = cz - bz;
        const len = Math.hypot(dx, dz) || 1;
        const w = 1 / (dist * len);

        // Upstream: WATER_SOURCE or waterfall pouring down from above -> push player away
        if (ct === WATER_SOURCE || isW(cAbove)) {
          fx -= dx * w;
          fz -= dz * w;
        }
        // Downstream drop: air below this water cell -> pull player toward it
        if (cBelow === 0) {
          fx += dx * w;
          fz += dz * w;
        }
      }

      if (dist >= MAX_DIST) continue;
      for (const [nx, nz] of [[cx + 1, cz], [cx - 1, cz], [cx, cz + 1], [cx, cz - 1]]) {
        const nk = `${nx},${nz}`;
        if (visited.has(nk)) continue;
        const nt = this.world.getBlock(nx, by, nz);
        if (isW(nt)) {
          visited.add(nk);
          queue.push([nx, nz, dist + 1]);
        } else if (nt === 0) {
          // Open air edge at water level -> flowing edge, pull toward it
          visited.add(nk);
          const dx = nx - bx;
          const dz = nz - bz;
          const len = Math.hypot(dx, dz) || 1;
          const w = 1 / ((dist + 1) * len);
          fx += dx * w;
          fz += dz * w;
        }
      }
    }

    const hLen = Math.hypot(fx, fz);
    if (hLen > 0.05) {
      fx /= hLen;
      fz /= hLen;
    } else {
      fx = 0;
      fz = 0;
    }
    return this._flowCacheVec.set(fx, fy, fz);
  }

  moveAxis(axis, amount) {
    if (amount === 0) return;
    const steps = Math.ceil(Math.abs(amount) / 0.2);
    const step = amount / steps;
    for (let i = 0; i < steps; i++) {
      this.position[axis] += step;
      if (this.collides()) {
        this.position[axis] -= step;
        if (axis === 'y') {
          if (step < 0) this.onGround = true;
          this.velocity.y = 0;
        } else {
          this.velocity[axis] = 0;
        }
        return;
      }
    }
  }

  /* ------------------------------------------------------------------ */
  /*  Update                                                            */
  /* ------------------------------------------------------------------ */
  update(dt, input) {
    if (this.invulnTimer > 0) {
      this.invulnTimer = Math.max(0, this.invulnTimer - dt);
      const flash = this.invulnTimer > 0.55;
      for (const mat of this.bodyMaterials) {
        mat.emissive.setHex(flash ? 0x881818 : 0x000000);
      }
    }

    if (this.dead) {
      this.moving = false;
      this.heldItem.update(dt, {
        thirdPerson: this.thirdPerson,
        swingTimer: 0,
        swingDuration: this.swingDuration,
        eatTimer: 0,
        eatDuration: this.eatDuration,
        walkTime: this.walkTime,
        moving: false,
        onGround: true,
        dead: true
      });
      return;
    }

    if (this.world.streamingMode && !this.godMode) {
      const cx = Math.floor(this.position.x / 16);
      const cy = Math.floor(this.position.y / 16);
      const cyFeet = Math.floor((this.position.y - 0.5) / 16);
      const cz = Math.floor(this.position.z / 16);
      if (!this.world.hasStreamingChunk(cx, cy, cz) || !this.world.hasStreamingChunk(cx, cyFeet, cz)) {
        this.velocity.set(0, 0, 0);
        return;
      }
    }

    const activeYaw = this.thirdPerson ? this.cameraYaw : this.yaw;
    this._forward.set(-Math.sin(activeYaw), 0, -Math.cos(activeYaw));
    this._right.set(Math.cos(activeYaw), 0, -Math.sin(activeYaw));

    const kbX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const kbY = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    const stickX = input.moveX || 0;
    const stickY = input.moveY || 0;
    const axisX = Math.abs(stickX) > 0.01 ? stickX : kbX;
    const axisY = Math.abs(stickY) > 0.01 ? stickY : kbY;

    let mx = this._forward.x * axisY + this._right.x * axisX;
    let mz = this._forward.z * axisY + this._right.z * axisX;

    const len = Math.hypot(mx, mz);
    const moveScale = Math.min(1, Math.hypot(axisX, axisY));
    this.moving = len > 0.001 && moveScale > 0.05;
    if (len > 0.001) {
      mx = (mx / len) * moveScale;
      mz = (mz / len) * moveScale;
      if (this.thirdPerson) {
        const targetYaw = Math.atan2(-mx, -mz);
        let diff = targetYaw - this.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        this.yaw += diff * Math.min(1, dt * 14);
      }
    }
    if (!this.thirdPerson) {
      this.yaw = this.cameraYaw;
      this.pitch = this.cameraPitch;
    }

    // Water check (torso level)
    const feetBlock = this.world.getBlock(
      Math.floor(this.position.x),
      Math.floor(this.position.y + 0.6),
      Math.floor(this.position.z)
    );
    this.inWater = feetBlock === WATER || feetBlock === WATER_SOURCE;

    if (this.godMode) {
      const flySpeed = input.sprint ? 16 : 10.5;
      let vy = 0;
      if (input.ascend) vy += flySpeed;
      if (input.descend) vy -= flySpeed;

      this.velocity.set(mx * flySpeed, vy, mz * flySpeed);
      this.position.x += this.velocity.x * dt;
      this.position.y += this.velocity.y * dt;
      this.position.z += this.velocity.z * dt;
      this.onGround = false;
    } else {
      let speed = input.sprint && !this.inWater ? 7.2 : 4.5;
      if (this.inWater) speed *= 0.62;
      if (!this.onGround && !this.inWater) speed *= 0.92;

      const flow = this.getWaterFlowVector();
      const flowSpeed = 2.8;
      const targetVX = mx * speed + flow.x * flowSpeed;
      const targetVZ = mz * speed + flow.z * flowSpeed;
      const accel = this.onGround ? 22 : this.inWater ? 8 : 6;
      const k = Math.min(1, accel * dt);

      this.velocity.x += (targetVX - this.velocity.x) * k;
      this.velocity.z += (targetVZ - this.velocity.z) * k;

      if (this.inWater) {
        this.velocity.y += 14 * dt;                       // buoyancy
        this.velocity.y -= 9 * dt;                        // gravity
        if (flow.y < 0) {
          this.velocity.y += flow.y * 8 * dt;             // waterfall downward current
        }
        this.velocity.y = Math.max(-4.5, Math.min(4.2, this.velocity.y));
        if (input.jump) {
          const headBlock = this.world.getBlock(
            Math.floor(this.position.x),
            Math.floor(this.position.y + 1.05),
            Math.floor(this.position.z)
          );
          const headInWater = headBlock === WATER || headBlock === WATER_SOURCE;
          // At the water surface, give enough vertical boost to climb onto 1-block shoreline edges
          this.velocity.y = headInWater ? 4.2 : 7.4;
        }
      } else {
        this.velocity.y -= 30 * dt;
        if (this.velocity.y < -55) this.velocity.y = -55;
        if (input.jump && this.onGround) {
          this.velocity.y = 9.2;
          this.onGround = false;
        }
      }

      this.onGround = false;
      this.moveAxis('x', this.velocity.x * dt);
      this.moveAxis('z', this.velocity.z * dt);
      this.moveAxis('y', this.velocity.y * dt);
    }

    // Keep inside world bounds (endless horizontal in streaming mode; -2km to +2km vertical)
    if (!this.world.streamingMode) {
      const maxBound = (this.world.worldSize || 48) - 0.35;
      this.position.x = Math.max(0.35, Math.min(maxBound, this.position.x));
      this.position.z = Math.max(0.35, Math.min(maxBound, this.position.z));
    }
    const voidLimit = this.world.streamingMode ? -2080 : -20;
    if (!this.godMode && this.position.y < voidLimit) {
      this.takeDamage(this.maxHp);
    }

    // Animation (no passive health regeneration)
    if (this.swingTimer > 0) this.swingTimer = Math.max(0, this.swingTimer - dt);
    if (this.eatTimer > 0) this.eatTimer = Math.max(0, this.eatTimer - dt);
    this.animate(dt);

    this.heldItem.update(dt, {
      thirdPerson: this.thirdPerson,
      swingTimer: this.swingTimer,
      swingDuration: this.swingDuration,
      eatTimer: this.eatTimer,
      eatDuration: this.eatDuration,
      walkTime: this.walkTime,
      moving: this.moving,
      onGround: this.onGround,
      dead: this.dead
    });
  }

  animate(dt) {
    const { leftArmPivot, rightArmPivot, leftLegPivot, rightLegPivot, head } = this.parts;

    if (this.moving && this.onGround) {
      this.walkTime += dt * (this.velocity.length() * 1.8);
    } else {
      this.walkTime += dt * 1.2;
    }

    const swing = this.moving ? Math.sin(this.walkTime) * 0.75 : 0;
    const legSwing = this.moving && this.onGround ? swing : 0;

    leftLegPivot.rotation.x = legSwing;
    rightLegPivot.rotation.x = -legSwing;

    // Right arm: eating or tool swing overrides walk swing (positive X = forward toward -Z)
    if (this.eatTimer > 0) {
      const t = 1 - this.eatTimer / this.eatDuration;
      const munch = Math.sin(t * Math.PI * 6) * 0.22;
      rightArmPivot.rotation.x = 1.35 + munch;
      rightArmPivot.rotation.z = -0.38;
    } else if (this.swingTimer > 0) {
      const t = 1 - this.swingTimer / this.swingDuration;
      rightArmPivot.rotation.x = 1.65 - Math.sin(t * Math.PI) * 1.35;
      rightArmPivot.rotation.z = -0.15;
    } else {
      // Slight forward hold pose when carrying a tool/block/food
      rightArmPivot.rotation.x = 0.35 + legSwing * 0.65;
      rightArmPivot.rotation.z = 0;
    }

    leftArmPivot.rotation.x = this.leftHandTorch ? 0.45 - legSwing * 0.25 : -legSwing * 0.8;
    leftArmPivot.rotation.z = 0;

    // Idle breathing
    head.rotation.x = Math.sin(this.walkTime * 0.5) * 0.03;

    this.model.position.copy(this.position);
    this.model.rotation.y = this.yaw;
  }

  swing() {
    this.swingTimer = this.swingDuration;
  }

  /* ------------------------------------------------------------------ */
  /*  Camera                                                            */
  /* ------------------------------------------------------------------ */
  getLookDir(out) {
    const yaw = this.thirdPerson ? this.cameraYaw : this.yaw;
    const pitch = this.thirdPerson ? this.cameraPitch : this.pitch;
    out.set(
      -Math.sin(yaw) * Math.cos(pitch),
      Math.sin(pitch),
      -Math.cos(yaw) * Math.cos(pitch)
    );
    return out;
  }

  getEyePosition(out) {
    out.set(this.position.x, this.position.y + this.eyeHeight, this.position.z);
    return out;
  }

  updateCamera() {
    const eye = this._eye;
    this.getEyePosition(eye);

    this.model.visible = this.thirdPerson && !this.dead;

    if (this.thirdPerson) {
      const dir = this._dir;
      this.getLookDir(dir);

      // Over-the-right-shoulder offset: keeps crosshair centered while placing player slightly left
      const shoulderOffset = 0.65;
      const rightX = Math.cos(this.cameraYaw) * shoulderOffset;
      const rightZ = -Math.sin(this.cameraYaw) * shoulderOffset;
      const targetX = eye.x + rightX;
      const targetY = eye.y + 0.12;
      const targetZ = eye.z + rightZ;

      let dist = 4.2;
      const step = 0.12;
      for (let d = 0.4; d <= 4.2; d += step) {
        const px = targetX - dir.x * d;
        const py = targetY - dir.y * d;
        const pz = targetZ - dir.z * d;
        const def = BLOCK_DEFS[this.world.getBlock(Math.floor(px), Math.floor(py), Math.floor(pz))];
        if (def && def.solid) { dist = Math.max(0.6, d - 0.25); break; }
        dist = d;
      }

      this.camera.position.set(
        targetX - dir.x * dist,
        targetY - dir.y * dist,
        targetZ - dir.z * dist
      );
      this.camera.lookAt(targetX, targetY, targetZ);
      this.camera.rotation.order = 'YXZ';
    } else {
      this.camera.position.copy(eye);
      this.camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
    }
  }

  toggleView() {
    this.thirdPerson = !this.thirdPerson;
  }
}
