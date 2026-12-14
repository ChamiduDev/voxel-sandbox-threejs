import * as THREE from 'three';
import {
  AIR,
  WORLD_SIZE,
  WORLD_HEIGHT,
  WATER_LEVEL,
  GRASS,
  WATER,
  WATER_SOURCE,
  WOOL,
  COBBLESTONE,
  DIRT
} from '../world/World.js';
import {
  createSheepTextures,
  createMonsterTextures,
  createFoodTexture,
  drawToolIcon
} from '../world/Textures.js';
import { FOOD_APPLE, FOOD_RAW_MEAT, isFood, isTool, isMaterialItem } from '../items/Items.js';
import { getEntityBlueprint } from '../../../engine/src/entities/EntityRegistry.js';
import { animateRegisteredModel, buildRegisteredModel } from './ModelRegistry.js';

const GRAVITY = 26;

/* ------------------------------------------------------------------ */
/*  Base Mob                                                          */
/* ------------------------------------------------------------------ */
class Mob {
  constructor(world, kind, x, y, z, { maxHp, width, height, hitColor }) {
    this.world = world;
    this.kind = kind;
    this.position = new THREE.Vector3(x, y, z);
    this.velocity = new THREE.Vector3();
    this.yaw = Math.random() * Math.PI * 2;

    this.maxHp = maxHp;
    this.hp = maxHp;
    this.width = width;
    this.height = height;
    this.hitColor = hitColor;

    this.onGround = false;
    this.inWater = false;
    this.alive = true;

    this.hitFlashTimer = 0;
    this.invulnTimer = 0;
    this.walkTime = Math.random() * 10;

    this.root = new THREE.Group();
    this.root.position.copy(this.position);
    this.flashMaterials = [];

    this.hpBar = null;
    this.hpFill = null;
    this.hpFillMat = null;
  }

  attachHealthBar(shared) {
    const group = new THREE.Group();
    group.position.set(0, this.height + 0.32, 0);
    group.visible = false;

    const bg = new THREE.Mesh(shared.hpBgGeo, shared.hpBgMat);
    group.add(bg);

    this.hpFillMat = new THREE.MeshBasicMaterial({ color: 0x4be05c, depthTest: true });
    const fill = new THREE.Mesh(shared.hpFgGeo, this.hpFillMat);
    fill.position.set(0, 0, 0.005);
    group.add(fill);

    this.root.add(group);
    this.hpBar = group;
    this.hpFill = fill;
  }

  updateHealthBar(camera) {
    if (!this.hpBar) return;
    if (this.hp >= this.maxHp) {
      this.hpBar.visible = false;
      return;
    }
    this.hpBar.visible = true;
    const ratio = Math.max(0, this.hp / this.maxHp);
    this.hpFill.scale.x = Math.max(0.001, ratio);
    this.hpFill.position.x = -(1 - ratio) * 0.44;

    if (ratio > 0.5) this.hpFillMat.color.setHex(0x4be05c);
    else if (ratio > 0.25) this.hpFillMat.color.setHex(0xf2c94c);
    else this.hpFillMat.color.setHex(0xeb4d4b);

    this.hpBar.lookAt(camera.position);
  }

  collidesAt(px, py, pz) {
    const hw = this.width / 2;
    const x0 = Math.floor(px - hw);
    const x1 = Math.floor(px + hw - 1e-4);
    const y0 = Math.floor(py);
    const y1 = Math.floor(py + this.height - 1e-4);
    const z0 = Math.floor(pz - hw);
    const z1 = Math.floor(pz + hw - 1e-4);

    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (this.world.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  moveAxisWithStep(axis, amount) {
    if (amount === 0) return false;
    const steps = Math.ceil(Math.abs(amount) / 0.2);
    const step = amount / steps;

    for (let i = 0; i < steps; i++) {
      const nextX = axis === 'x' ? this.position.x + step : this.position.x;
      const nextY = axis === 'y' ? this.position.y + step : this.position.y;
      const nextZ = axis === 'z' ? this.position.z + step : this.position.z;

      if (!this.collidesAt(nextX, nextY, nextZ)) {
        this.position.set(nextX, nextY, nextZ);
      } else {
        if (axis === 'y') {
          if (step < 0) this.onGround = true;
          this.velocity.y = 0;
          return true;
        }

        // Strict 1-block step-up: at most once per tick, never stepping onto leaves
        const stepY = Math.floor(this.position.y) + 1.02;
        if (!this.steppedThisTick && (this.onGround || this.inWater) && stepY - this.position.y <= 1.05 && stepY - this.position.y > 0.05) {
          const floorBelow = this.world.getBlock(Math.floor(nextX), Math.floor(stepY - 0.1), Math.floor(nextZ));
          if (!this.world.isLeaves(floorBelow) && !this.collidesAt(nextX, stepY, nextZ)) {
            this.position.set(nextX, stepY, nextZ);
            this.steppedThisTick = true;
            continue;
          }
        }

        this.velocity[axis] = 0;
        return true;
      }
    }
    return false;
  }

  applyPhysics(dt, moveX, moveZ, speed) {
    this.steppedThisTick = false;
    const midBlock = this.world.getBlock(
      Math.floor(this.position.x),
      Math.floor(this.position.y + 0.45),
      Math.floor(this.position.z)
    );
    this.inWater = midBlock === WATER;

    const effSpeed = this.inWater ? speed * 0.55 : speed;
    const accel = this.onGround ? 12 : 4;
    const k = Math.min(1, accel * dt);
    this.velocity.x += (moveX * effSpeed - this.velocity.x) * k;
    this.velocity.z += (moveZ * effSpeed - this.velocity.z) * k;

    if (this.inWater) {
      this.velocity.y += (3.0 - this.velocity.y) * Math.min(1, 5 * dt);
    } else {
      this.velocity.y -= GRAVITY * dt;
      if (this.velocity.y < -35) this.velocity.y = -35;
    }

    const hitX = this.moveAxisWithStep('x', this.velocity.x * dt);
    const hitZ = this.moveAxisWithStep('z', this.velocity.z * dt);

    this.onGround = false;
    this.moveAxisWithStep('y', this.velocity.y * dt);

    // Keep inside world bounds
    const worldLimit = this.world.worldSize || WORLD_SIZE;
    const margin = 1.2;
    let hitBound = false;
    if (this.position.x < margin) { this.position.x = margin; hitBound = true; }
    if (this.position.x > worldLimit - margin) { this.position.x = worldLimit - margin; hitBound = true; }
    if (this.position.z < margin) { this.position.z = margin; hitBound = true; }
    if (this.position.z > worldLimit - margin) { this.position.z = worldLimit - margin; hitBound = true; }

    return hitX || hitZ || hitBound;
  }

  takeDamage(amount, knockbackDir) {
    if (!this.alive || this.invulnTimer > 0) return { hit: false, killed: false };

    this.hp = Math.max(0, this.hp - amount);
    this.hitFlashTimer = 0.22;
    this.invulnTimer = 0.24;

    if (knockbackDir) {
      this.velocity.x = knockbackDir.x * 6.5;
      this.velocity.z = knockbackDir.z * 6.5;
      this.velocity.y = 4.6;
      this.onGround = false;
    }

    for (const mat of this.flashMaterials) {
      mat.emissive.setHex(0xaa1a1a);
    }

    if (this.hp <= 0) {
      this.alive = false;
      return { hit: true, killed: true };
    }
    return { hit: true, killed: false };
  }

  updateTimers(dt) {
    if (this.invulnTimer > 0) this.invulnTimer = Math.max(0, this.invulnTimer - dt);
    if (this.hitFlashTimer > 0) {
      this.hitFlashTimer -= dt;
      if (this.hitFlashTimer <= 0) {
        this.hitFlashTimer = 0;
        for (const mat of this.flashMaterials) {
          mat.emissive.setHex(0x000000);
        }
      }
    }
  }

  disposeOwnMaterials() {
    for (const mat of this.flashMaterials) mat.dispose();
    if (this.hpFillMat) this.hpFillMat.dispose();
  }
}

/* ------------------------------------------------------------------ */
/*  Sheep (Passive Animal)                                            */
/* ------------------------------------------------------------------ */
class Sheep extends Mob {
  constructor(world, shared, x, y, z) {
    super(world, 'sheep', x, y, z, {
      maxHp: 8,
      width: 0.78,
      height: 1.15,
      hitColor: 0xebe8e1
    });

    this.stateTimer = 1 + Math.random() * 3;
    this.wandering = Math.random() < 0.6;
    this.panicTimer = 0;
    this.targetYaw = this.yaw;

    this.buildModel(shared);
    this.attachHealthBar(shared);
  }

  buildModel(shared) {
    const tex = shared.sheepTex;
    const mkMat = (map) => {
      const m = new THREE.MeshLambertMaterial({ map });
      this.flashMaterials.push(m);
      return m;
    };

    const woolMat = mkMat(tex.wool);
    const legMat = mkMat(tex.leg);
    const headMats = [
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.wool),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.face)
    ];

    // White wooly body
    const body = new THREE.Mesh(shared.sheepBodyGeo, woolMat);
    body.position.set(0, 0.72, 0);
    this.root.add(body);

    // Head pivot (front is -z)
    const headPivot = new THREE.Group();
    headPivot.position.set(0, 0.88, -0.52);
    const head = new THREE.Mesh(shared.sheepHeadGeo, headMats);
    head.position.set(0, 0.04, -0.14);
    headPivot.add(head);
    this.root.add(headPivot);

    // 4 legs
    const legOffsets = [
      [-0.22, 0.44, -0.34],
      [ 0.22, 0.44, -0.34],
      [-0.22, 0.44,  0.34],
      [ 0.22, 0.44,  0.34]
    ];
    this.legs = [];
    for (const [lx, ly, lz] of legOffsets) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const leg = new THREE.Mesh(shared.sheepLegGeo, legMat);
      leg.position.set(0, -0.22, 0);
      pivot.add(leg);
      this.root.add(pivot);
      this.legs.push(pivot);
    }

    this.headPivot = headPivot;
  }

  takeDamage(amount, knockbackDir) {
    const res = super.takeDamage(amount, knockbackDir);
    if (res.hit && !res.killed) {
      this.panicTimer = 3.2;
      this.wandering = true;
      if (knockbackDir) {
        this.targetYaw = Math.atan2(-knockbackDir.x, -knockbackDir.z);
      } else {
        this.targetYaw = Math.random() * Math.PI * 2;
      }
    }
    return res;
  }

  update(dt, player, camera) {
    this.updateTimers(dt);

    if (this.panicTimer > 0) {
      this.panicTimer = Math.max(0, this.panicTimer - dt);
    }

    this.stateTimer -= dt;
    if (this.stateTimer <= 0 && this.panicTimer <= 0) {
      this.wandering = !this.wandering;
      if (this.wandering) {
        this.targetYaw = this.yaw + (Math.random() - 0.5) * Math.PI * 1.4;
        this.stateTimer = 2.0 + Math.random() * 3.5;
      } else {
        this.stateTimer = 1.5 + Math.random() * 2.8;
      }
    }

    // Smoothly turn toward targetYaw
    let diff = this.targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * 5);

    let mx = 0, mz = 0;
    const speed = this.panicTimer > 0 ? 3.8 : 1.55;
    if (this.wandering || this.panicTimer > 0) {
      mx = -Math.sin(this.yaw);
      mz = -Math.cos(this.yaw);

      // Avoid walking into deep water when casually wandering
      if (this.panicTimer <= 0) {
        const aheadX = Math.floor(this.position.x + mx * 1.1);
        const aheadZ = Math.floor(this.position.z + mz * 1.1);
        const aheadBlock = this.world.getBlock(aheadX, Math.floor(this.position.y), aheadZ);
        if (aheadBlock === WATER) {
          this.targetYaw += Math.PI * 0.65;
          mx = 0; mz = 0;
        }
      }
    }

    const blocked = this.applyPhysics(dt, mx, mz, speed);
    if (blocked && (this.wandering || this.panicTimer > 0)) {
      this.targetYaw += (Math.random() < 0.5 ? 1 : -1) * (1.2 + Math.random() * 1.2);
    }

    // Animate legs & grazing head
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.2) {
      this.walkTime += dt * horizSpeed * 3.6;
      const s = Math.sin(this.walkTime) * 0.65;
      this.legs[0].rotation.x = s;
      this.legs[1].rotation.x = -s;
      this.legs[2].rotation.x = -s;
      this.legs[3].rotation.x = s;
      this.headPivot.rotation.x = 0.05;
    } else {
      for (const l of this.legs) l.rotation.x *= Math.max(0, 1 - dt * 10);
      this.walkTime += dt * 1.8;
      // Subtle grazing nod
      this.headPivot.rotation.x = 0.22 + Math.sin(this.walkTime) * 0.12;
    }

    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.updateHealthBar(camera);
  }
}

/* ------------------------------------------------------------------ */
/*  Monster (Hostile Enemy)                                           */
/* ------------------------------------------------------------------ */
class Monster extends Mob {
  constructor(world, shared, x, y, z) {
    super(world, 'monster', x, y, z, {
      maxHp: 20,
      width: 0.64,
      height: 1.82,
      hitColor: 0x4b7c46
    });

    this.detectRange = 16;
    this.attackRange = 1.55;
    this.attackDamage = 3;
    this.attackCooldown = 0;
    this.lungeTimer = 0;

    this.wanderTimer = 1 + Math.random() * 3;
    this.wandering = true;
    this.targetYaw = this.yaw;

    this.buildModel(shared);
    this.attachHealthBar(shared);
  }

  buildModel(shared) {
    const tex = shared.monsterTex;
    const mkMat = (map) => {
      const m = new THREE.MeshLambertMaterial({ map });
      this.flashMaterials.push(m);
      return m;
    };

    const headMats = [
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.headSide),
      mkMat(tex.face)
    ];

    const head = new THREE.Mesh(shared.monsterHeadGeo, headMats);
    head.position.set(0, 1.56, 0);
    this.root.add(head);

    const torso = new THREE.Mesh(shared.monsterTorsoGeo, mkMat(tex.body));
    torso.position.set(0, 1.0, 0);
    this.root.add(torso);

    const armMat = mkMat(tex.arm);
    this.leftArmPivot = new THREE.Group();
    this.leftArmPivot.position.set(-0.37, 1.28, 0);
    const leftArm = new THREE.Mesh(shared.monsterArmGeo, armMat);
    leftArm.position.set(0, -0.3, 0);
    this.leftArmPivot.add(leftArm);
    this.root.add(this.leftArmPivot);

    this.rightArmPivot = new THREE.Group();
    this.rightArmPivot.position.set(0.37, 1.28, 0);
    const rightArm = new THREE.Mesh(shared.monsterArmGeo, armMat);
    rightArm.position.set(0, -0.3, 0);
    this.rightArmPivot.add(rightArm);
    this.root.add(this.rightArmPivot);

    const legMat = mkMat(tex.leg);
    this.leftLegPivot = new THREE.Group();
    this.leftLegPivot.position.set(-0.14, 0.7, 0);
    const leftLeg = new THREE.Mesh(shared.monsterLegGeo, legMat);
    leftLeg.position.set(0, -0.35, 0);
    this.leftLegPivot.add(leftLeg);
    this.root.add(this.leftLegPivot);

    this.rightLegPivot = new THREE.Group();
    this.rightLegPivot.position.set(0.14, 0.7, 0);
    const rightLeg = new THREE.Mesh(shared.monsterLegGeo, legMat);
    rightLeg.position.set(0, -0.35, 0);
    this.rightLegPivot.add(rightLeg);
    this.root.add(this.rightLegPivot);
  }

  update(dt, player, camera, tmpVec) {
    this.updateTimers(dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.lungeTimer > 0) this.lungeTimer = Math.max(0, this.lungeTimer - dt);

    const dx = player.position.x - this.position.x;
    const dy = player.position.y - this.position.y;
    const dz = player.position.z - this.position.z;
    const distSq = dx * dx + dy * dy + dz * dz;
    const horizDist = Math.hypot(dx, dz);

    const chasing = !player.dead && distSq <= this.detectRange * this.detectRange;
    let mx = 0, mz = 0;
    let speed = 1.25;

    if (chasing) {
      speed = 2.85;
      this.targetYaw = Math.atan2(-dx, -dz);
      if (horizDist > 0.85) {
        mx = dx / horizDist;
        mz = dz / horizDist;
      }

      // Deal melee damage when close
      if (distSq <= this.attackRange * this.attackRange && this.attackCooldown <= 0) {
        this.attackCooldown = 1.05;
        this.lungeTimer = 0.25;
        const len = Math.max(0.001, horizDist);
        tmpVec.set(dx / len, 0, dz / len);
        player.takeDamage(this.attackDamage, tmpVec);
      }
    } else {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wandering = !this.wandering;
        if (this.wandering) {
          this.targetYaw = this.yaw + (Math.random() - 0.5) * Math.PI * 1.6;
          this.wanderTimer = 2.0 + Math.random() * 3.0;
        } else {
          this.wanderTimer = 1.2 + Math.random() * 2.0;
        }
      }
      if (this.wandering) {
        mx = -Math.sin(this.yaw);
        mz = -Math.cos(this.yaw);
      }
    }

    // Smooth yaw turn
    let diff = this.targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * (chasing ? 8 : 4));

    const blocked = this.applyPhysics(dt, mx, mz, speed);
    if (blocked && !chasing) {
      this.targetYaw += Math.PI * 0.75;
    }

    // Animate limbs
    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.15) {
      this.walkTime += dt * horizSpeed * 2.6;
      const legSwing = Math.sin(this.walkTime) * 0.7;
      this.leftLegPivot.rotation.x = legSwing;
      this.rightLegPivot.rotation.x = -legSwing;
    } else {
      this.leftLegPivot.rotation.x *= Math.max(0, 1 - dt * 10);
      this.rightLegPivot.rotation.x *= Math.max(0, 1 - dt * 10);
    }

    // Zombie outstretched arms + attack lunge
    const baseArm = chasing ? -1.35 : -0.75;
    const armSway = Math.sin(this.walkTime * 0.7) * 0.12;
    const lunge = this.lungeTimer > 0 ? Math.sin((this.lungeTimer / 0.25) * Math.PI) * 0.8 : 0;
    this.leftArmPivot.rotation.x = baseArm + armSway - lunge;
    this.rightArmPivot.rotation.x = baseArm - armSway - lunge;

    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.updateHealthBar(camera);
  }
}

/* ------------------------------------------------------------------ */
/*  Wolf (Day & Night Predator — hunts Players and Prey)              */
/* ------------------------------------------------------------------ */
class Wolf extends Mob {
  constructor(world, shared, x, y, z) {
    super(world, 'wolf', x, y, z, {
      maxHp: 14,
      width: 0.72,
      height: 0.88,
      hitColor: 0x6b7280
    });

    this.detectRange = 18;
    this.attackRange = 1.45;
    this.attackDamage = 3;
    this.attackCooldown = 0;

    this.wanderTimer = 1 + Math.random() * 3;
    this.wandering = true;
    this.targetYaw = this.yaw;

    this.buildModel(shared);
    this.attachHealthBar(shared);
  }

  buildModel(shared) {
    const mkColorMat = (hex) => {
      const m = new THREE.MeshLambertMaterial({ color: hex });
      this.flashMaterials.push(m);
      return m;
    };

    const furMat = mkColorMat(0x5b616a);
    const snoutMat = mkColorMat(0x8e959e);
    const darkMat = mkColorMat(0x2d3238);
    const eyeMat = mkColorMat(0xd93838);

    const body = new THREE.Mesh(shared.wolfBodyGeo, furMat);
    body.position.set(0, 0.56, 0);
    this.root.add(body);

    const head = new THREE.Mesh(shared.wolfHeadGeo, furMat);
    head.position.set(0, 0.72, -0.58);
    this.root.add(head);

    const snout = new THREE.Mesh(shared.wolfSnoutGeo, snoutMat);
    snout.position.set(0, 0.66, -0.82);
    this.root.add(snout);

    const earL = new THREE.Mesh(shared.wolfEarGeo, darkMat);
    earL.position.set(-0.13, 0.96, -0.54);
    this.root.add(earL);

    const earR = new THREE.Mesh(shared.wolfEarGeo, darkMat);
    earR.position.set(0.13, 0.96, -0.54);
    this.root.add(earR);

    const eyeL = new THREE.Mesh(shared.wolfEyeGeo, eyeMat);
    eyeL.position.set(-0.1, 0.76, -0.78);
    this.root.add(eyeL);

    const eyeR = new THREE.Mesh(shared.wolfEyeGeo, eyeMat);
    eyeR.position.set(0.1, 0.76, -0.78);
    this.root.add(eyeR);

    const tail = new THREE.Mesh(shared.wolfTailGeo, darkMat);
    tail.position.set(0, 0.64, 0.58);
    tail.rotation.x = 0.55;
    this.root.add(tail);

    const legPos = [
      [-0.2, 0.4, -0.34],
      [0.2, 0.4, -0.34],
      [-0.2, 0.4, 0.34],
      [0.2, 0.4, 0.34]
    ];
    this.legs = legPos.map(([lx, ly, lz]) => {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const mesh = new THREE.Mesh(shared.wolfLegGeo, furMat);
      mesh.position.set(0, -0.2, 0);
      pivot.add(mesh);
      this.root.add(pivot);
      return pivot;
    });
  }

  update(dt, player, camera, tmpVec, allMobs, onKillMob) {
    this.updateTimers(dt);
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);

    let targetPos = null;
    let targetMob = null;
    let bestDistSq = this.detectRange * this.detectRange;

    if (!player.dead && !player.godMode && !player.immuneMode) {
      const pdx = player.position.x - this.position.x;
      const pdy = player.position.y - this.position.y;
      const pdz = player.position.z - this.position.z;
      const pDistSq = pdx * pdx + pdy * pdy + pdz * pdz;
      if (pDistSq <= bestDistSq) {
        bestDistSq = pDistSq;
        targetPos = player.position;
      }
    }

    for (let i = 0; i < allMobs.length; i++) {
      const m = allMobs[i];
      if (!m.alive || m.kind !== 'sheep') continue;
      const mdx = m.position.x - this.position.x;
      const mdy = m.position.y - this.position.y;
      const mdz = m.position.z - this.position.z;
      const mDistSq = mdx * mdx + mdy * mdy + mdz * mdz;
      if (mDistSq < bestDistSq) {
        bestDistSq = mDistSq;
        targetPos = m.position;
        targetMob = m;
      }
    }

    let mx = 0, mz = 0;
    let speed = 1.6;
    const chasing = targetPos !== null;

    if (chasing) {
      speed = 3.35;
      const dx = targetPos.x - this.position.x;
      const dz = targetPos.z - this.position.z;
      const horizDist = Math.hypot(dx, dz);
      this.targetYaw = Math.atan2(-dx, -dz);
      if (horizDist > 0.75) {
        mx = dx / horizDist;
        mz = dz / horizDist;
      }

      if (bestDistSq <= this.attackRange * this.attackRange && this.attackCooldown <= 0) {
        this.attackCooldown = 0.95;
        const len = Math.max(0.001, horizDist);
        tmpVec.set(dx / len, 0, dz / len);
        if (targetMob) {
          const res = targetMob.takeDamage(this.attackDamage, tmpVec);
          if (res.killed && onKillMob) onKillMob(targetMob);
        } else {
          player.takeDamage(this.attackDamage, tmpVec);
        }
      }
    } else {
      this.wanderTimer -= dt;
      if (this.wanderTimer <= 0) {
        this.wandering = !this.wandering;
        if (this.wandering) {
          this.targetYaw = this.yaw + (Math.random() - 0.5) * Math.PI * 1.6;
          this.wanderTimer = 2.0 + Math.random() * 3.0;
        } else {
          this.wanderTimer = 1.0 + Math.random() * 2.0;
        }
      }
      if (this.wandering) {
        mx = -Math.sin(this.yaw);
        mz = -Math.cos(this.yaw);
      }
    }

    let diff = this.targetYaw - this.yaw;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;
    this.yaw += diff * Math.min(1, dt * (chasing ? 10 : 5));

    const blocked = this.applyPhysics(dt, mx, mz, speed);
    if (blocked && !chasing) {
      this.targetYaw += Math.PI * 0.75;
    }

    const horizSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    if (horizSpeed > 0.15) {
      this.walkTime += dt * horizSpeed * 3.0;
      const swing = Math.sin(this.walkTime) * 0.65;
      this.legs[0].rotation.x = swing;
      this.legs[1].rotation.x = -swing;
      this.legs[2].rotation.x = -swing;
      this.legs[3].rotation.x = swing;
    } else {
      for (const leg of this.legs) leg.rotation.x *= Math.max(0, 1 - dt * 10);
    }

    this.root.position.copy(this.position);
    this.root.rotation.y = this.yaw;
    this.updateHealthBar(camera);
  }
}

/* ------------------------------------------------------------------ */
/*  Dropped Collectible Item                                          */
/* ------------------------------------------------------------------ */
class ItemDrop {
  constructor(world, shared, type, count, x, y, z, options = null) {
    this.world = world;
    this.type = type;
    this.count = count;
    this.position = new THREE.Vector3(x, y, z);
    this.velocity = new THREE.Vector3(
      typeof options?.vx === 'number' ? options.vx : (Math.random() - 0.5) * 3.0,
      typeof options?.vy === 'number' ? options.vy : 3.5 + Math.random() * 1.5,
      typeof options?.vz === 'number' ? options.vz : (Math.random() - 0.5) * 3.0
    );
    this.pickupDelay = typeof options?.pickupDelay === 'number' ? options.pickupDelay : 0.25;
    this.age = 0;
    this.alive = true;

    if (isFood(type) || isTool(type) || isMaterialItem(type)) {
      let mat = shared.foodDropMats.get(type);
      if (!mat) {
        let tex;
        if (isFood(type)) {
          tex = createFoodTexture(type);
        } else {
          const canvas = document.createElement('canvas');
          canvas.width = 32;
          canvas.height = 32;
          const ctx = canvas.getContext('2d');
          ctx.imageSmoothingEnabled = false;
          drawToolIcon(ctx, type, 32);
          tex = new THREE.CanvasTexture(canvas);
          tex.magFilter = THREE.NearestFilter;
          tex.minFilter = THREE.NearestFilter;
          tex.colorSpace = THREE.SRGBColorSpace;
        }
        const faceMat = new THREE.MeshLambertMaterial({
          map: tex,
          transparent: false,
          alphaTest: 0.5,
          side: THREE.DoubleSide
        });
        const sideMat = new THREE.MeshLambertMaterial({ transparent: true, opacity: 0 });
        mat = [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat];
        shared.foodDropMats.set(type, mat);
      }
      this.mesh = new THREE.Mesh(shared.foodDropGeo, mat);
    } else {
      const geo = world.getGeometry(type);
      const mat = world.getMaterial(type);
      this.mesh = new THREE.Mesh(geo, mat);
      this.mesh.scale.setScalar(0.28);
    }
    this.mesh.position.copy(this.position);
  }

  update(dt, player, hud, onPickup) {
    this.age += dt;
    if (this.age > 90) {
      this.alive = false;
      return;
    }

    // Gravity and ground stop
    this.velocity.y -= 18 * dt;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    this.velocity.x *= Math.max(0, 1 - dt * 4);
    this.velocity.z *= Math.max(0, 1 - dt * 4);

    const nextY = this.position.y + this.velocity.y * dt;
    if (this.world.isSolid(Math.floor(this.position.x), Math.floor(nextY - 0.18), Math.floor(this.position.z))) {
      this.position.y = Math.floor(nextY - 0.18) + 1.18;
      this.velocity.y = 0;
    } else {
      this.position.y = nextY;
    }

    // Magnetize & pick up when player is nearby
    if (!player.dead && this.age > this.pickupDelay) {
      const dx = player.position.x - this.position.x;
      const dy = (player.position.y + 0.9) - this.position.y;
      const dz = player.position.z - this.position.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist < 2.6) {
        const pull = Math.min(1, dt * 11);
        this.position.x += dx * pull;
        this.position.y += dy * pull;
        this.position.z += dz * pull;
      }
      if (dist < 0.85) {
        hud.addItem(this.type, this.count);
        if (onPickup) onPickup(this.type, this.count);
        this.alive = false;
        return;
      }
    }

    this.mesh.position.set(
      this.position.x,
      this.position.y + Math.sin(this.age * 4) * 0.08,
      this.position.z
    );
    this.mesh.rotation.y += dt * 2.2;
  }
}

/* ------------------------------------------------------------------ */
/*  MobManager                                                        */
/* ------------------------------------------------------------------ */
export class MobManager {
  constructor(world, scene, player, hud, camera, environment = null) {
    this.world = world;
    this.scene = scene;
    this.player = player;
    this.hud = hud;
    this.camera = camera;
    this.environment = environment;
    this.particles = null;

    this.mobs = [];
    this.drops = [];
    this.group = new THREE.Group();
    this.group.name = 'mobs-group';
    scene.add(this.group);

    this.maxSheep = 6;
    this.maxWolves = 1;
    this.maxMonsters = 4;
    this.respawnTimer = 4;
    this.appleDropTimer = 14;
    this.onItemPickup = null;
    this.onDropPickup = null;
    this.onMobSound = null;
    this.onAttackEntity = null;
    this.remoteControlled = false;
    this.remoteEntityMap = new Map();
    this.wasNight = this.isNightTime();

    /* Shared geometries & textures (allocated once for 60 FPS) */
    this.shared = {
      sheepTex: createSheepTextures(),
      monsterTex: createMonsterTextures(),
      sheepBodyGeo: new THREE.BoxGeometry(0.72, 0.56, 1.04),
      sheepHeadGeo: new THREE.BoxGeometry(0.42, 0.42, 0.44),
      sheepLegGeo: new THREE.BoxGeometry(0.18, 0.44, 0.18),
      monsterHeadGeo: new THREE.BoxGeometry(0.5, 0.5, 0.5),
      monsterTorsoGeo: new THREE.BoxGeometry(0.5, 0.6, 0.26),
      monsterArmGeo: new THREE.BoxGeometry(0.22, 0.6, 0.22),
      monsterLegGeo: new THREE.BoxGeometry(0.24, 0.7, 0.24),
      wolfBodyGeo: new THREE.BoxGeometry(0.56, 0.44, 0.96),
      wolfHeadGeo: new THREE.BoxGeometry(0.38, 0.36, 0.38),
      wolfSnoutGeo: new THREE.BoxGeometry(0.22, 0.18, 0.22),
      wolfEarGeo: new THREE.BoxGeometry(0.1, 0.14, 0.08),
      wolfEyeGeo: new THREE.BoxGeometry(0.06, 0.06, 0.04),
      wolfTailGeo: new THREE.BoxGeometry(0.14, 0.14, 0.42),
      wolfLegGeo: new THREE.BoxGeometry(0.15, 0.4, 0.15),
      foodDropGeo: new THREE.BoxGeometry(0.32, 0.32, 0.05),
      foodDropMats: new Map(),
      hpBgGeo: new THREE.PlaneGeometry(0.92, 0.13),
      hpFgGeo: new THREE.PlaneGeometry(0.88, 0.09),
      hpBgMat: new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.75 })
    };

    this._tmpVec = new THREE.Vector3();

    this.spawnInitialMobs();
    // Scatter a few fallen apples beneath trees for immediate surface foraging
    for (let i = 0; i < 3; i++) this.spawnTreeApple();
  }

  isNightTime() {
    return this.environment ? this.environment.isNight() : false;
  }

  setRemoteControlled(enabled) {
    this.remoteControlled = Boolean(enabled);
    if (this.remoteControlled) {
      for (const m of this.mobs) {
        this.group.remove(m.root);
      }
      this.mobs.length = 0;
      this.remoteEntityMap.clear();
    }
  }

  createMobForKind(kind, x, y, z, variant) {
    if (kind === 'wolf') return new Wolf(this.world, this.shared, x, y, z);
    if (kind === 'monster') return new Monster(this.world, this.shared, x, y, z);
    if (kind === 'sheep') return new Sheep(this.world, this.shared, x, y, z);

    const bp = getEntityBlueprint(kind);
    const dims = bp.physics;

    const m = new Mob(this.world, kind, x, y, z, {
      maxHp: dims.maxHp,
      width: dims.width,
      height: dims.height,
      hitColor: 0xffffff
    });
    m.variant = variant;
    m.modelKey = bp.replication?.modelKey || kind;
    buildRegisteredModel(m, m.modelKey, variant);
    m.attachHealthBar(this.shared);
    return m;
  }

  getNearestNpc(maxDist = 4.5) {
    let best = null;
    let bestSq = maxDist * maxDist;
    const px = this.player.position.x;
    const py = this.player.position.y;
    const pz = this.player.position.z;
    for (const m of this.mobs) {
      if (m.kind !== 'npc' || !m.alive) continue;
      const dSq = (m.position.x - px) ** 2 + (m.position.y - py) ** 2 + (m.position.z - pz) ** 2;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = m;
      }
    }
    return best;
  }

  syncRemoteEntities(serverEntities, isDelta = false, removedEntityIds = []) {
    if (!this.remoteControlled) return;
    const seen = isDelta ? null : new Set();

    if (isDelta && Array.isArray(removedEntityIds) && removedEntityIds.length > 0) {
      const removedSet = new Set(removedEntityIds);
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        const m = this.mobs[i];
        if (m.netId && removedSet.has(m.netId)) {
          this.group.remove(m.root);
          this.remoteEntityMap.delete(m.netId);
          this.mobs.splice(i, 1);
        }
      }
    }

    for (const se of serverEntities) {
      let chunkLoaded = true;
      if (this.world.streamingMode) {
        const cx = Math.floor(se.x / 16);
        const cy = Math.floor((typeof se.y === 'number' ? se.y : 20) / 16);
        const cz = Math.floor(se.z / 16);
        chunkLoaded = this.world.hasStreamingChunk(cx, cy, cz);
      }
      if (seen) seen.add(se.id);
      let m = this.remoteEntityMap.get(se.id);
      // Trust backend 3D authoritative Y (never snap to treetop getSurfaceHeight)
      const targetY = typeof se.y === 'number'
        ? se.y
        : this.world.getSurfaceHeight(Math.floor(se.x), Math.floor(se.z)) + 1.02;

      if (!m) {
        m = this.createMobForKind(se.kind, se.x, targetY, se.z, se.variant);
        m.netId = se.id;
        m.targetPos = new THREE.Vector3(se.x, targetY, se.z);
        m.targetYaw = se.yaw || 0;
        m.remoteVx = se.vx || 0;
        m.remoteVy = se.vy || 0;
        m.remoteVz = se.vz || 0;
        m.remoteState = se.state || 'idle';
        m.root.visible = chunkLoaded;
        this.group.add(m.root);
        this.mobs.push(m);
        this.remoteEntityMap.set(se.id, m);
      } else {
        m.targetPos.set(se.x, targetY, se.z);
        m.targetYaw = se.yaw || 0;
        m.remoteVx = se.vx || 0;
        m.remoteVy = se.vy || 0;
        m.remoteVz = se.vz || 0;
        m.remoteState = se.state || 'idle';
        m.hp = se.hp;
        m.maxHp = se.maxHp;
        m.root.visible = chunkLoaded;
      }
    }

    if (seen) {
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        const m = this.mobs[i];
        if (m.netId && !seen.has(m.netId)) {
          this.group.remove(m.root);
          this.remoteEntityMap.delete(m.netId);
          this.mobs.splice(i, 1);
        }
      }
    }
  }

  setParticles(particles) {
    this.particles = particles;
  }

  findSpawnPosition(requireGrass, minPlayerDist) {
    const worldLimit = this.world.worldSize || WORLD_SIZE;
    const px = this.player.position.x;
    const pz = this.player.position.z;
    const maxDist = 34;

    for (let attempt = 0; attempt < 60; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = minPlayerDist + Math.random() * Math.max(4, maxDist - minPlayerDist);
      const x = Math.max(3, Math.min(worldLimit - 4, Math.floor(px + Math.cos(ang) * dist)));
      const z = Math.max(3, Math.min(worldLimit - 4, Math.floor(pz + Math.sin(ang) * dist)));

      const dx = x + 0.5 - px;
      const dz = z + 0.5 - pz;
      if (dx * dx + dz * dz < minPlayerDist * minPlayerDist) continue;

      const y = this.world.getSurfaceHeight(x, z);
      if (y <= WATER_LEVEL) continue;

      const surfaceBlock = this.world.getBlock(x, y, z);
      if (requireGrass && surfaceBlock !== GRASS) continue;

      // Ensure 2 blocks of headroom above surface
      if (this.world.isSolid(x, y + 1, z) || this.world.isSolid(x, y + 2, z)) continue;

      return { x: x + 0.5, y: y + 1.02, z: z + 0.5 };
    }
    return null;
  }

  spawnSheep(minPlayerDist = 6) {
    const pos = this.findSpawnPosition(true, minPlayerDist);
    if (!pos) return null;
    const sheep = new Sheep(this.world, this.shared, pos.x, pos.y, pos.z);
    this.mobs.push(sheep);
    this.group.add(sheep.root);
    return sheep;
  }

  spawnMonster(minPlayerDist = 11) {
    if (!this.isNightTime()) return null;
    const pos = this.findSpawnPosition(false, minPlayerDist);
    if (!pos) return null;
    const monster = new Monster(this.world, this.shared, pos.x, pos.y, pos.z);
    this.mobs.push(monster);
    this.group.add(monster.root);
    return monster;
  }

  despawnAllMonsters(withBurnEffect = false) {
    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      if (m.kind !== 'monster') continue;

      if (withBurnEffect && this.particles) {
        this.particles.spawn(
          m.position.x - 0.5,
          m.position.y + m.height * 0.5 - 0.5,
          m.position.z - 0.5,
          0xffaa44,
          12
        );
      }

      this.group.remove(m.root);
      m.disposeOwnMaterials();
      this.mobs.splice(i, 1);
    }
  }

  spawnWolf(minPlayerDist = 12) {
    const pos = this.findSpawnPosition(false, minPlayerDist);
    if (!pos) return null;
    const wolf = new Wolf(this.world, this.shared, pos.x, pos.y, pos.z);
    this.group.add(wolf.root);
    this.mobs.push(wolf);
    return wolf;
  }

  spawnInitialMobs() {
    for (let i = 0; i < this.maxSheep; i++) this.spawnSheep(5);
    if (!this.isNightTime()) {
      for (let i = 0; i < this.maxWolves; i++) this.spawnWolf(14);
    }
    if (this.isNightTime()) {
      for (let i = 0; i < this.maxMonsters; i++) this.spawnMonster(12);
    }
  }

  reset() {
    for (let i = 0; i < this.mobs.length; i++) {
      const m = this.mobs[i];
      this.group.remove(m.root);
      m.disposeOwnMaterials();
    }
    this.mobs.length = 0;

    for (let i = 0; i < this.drops.length; i++) {
      this.group.remove(this.drops[i].mesh);
    }
    this.drops.length = 0;

    this.respawnTimer = 6;
    this.appleDropTimer = 14;
    this.wasNight = this.isNightTime();
    this.spawnInitialMobs();
    for (let i = 0; i < 3; i++) this.spawnTreeApple();
  }

  spawnDrop(type, count, x, y, z, options = null) {
    const drop = new ItemDrop(this.world, this.shared, type, count, x, y, z, options);
    this.drops.push(drop);
    this.group.add(drop.mesh);
    return drop;
  }

  spawnTreeApple() {
    const trees = this.world.treePositions;
    if (!trees || trees.length === 0) return;

    // Limit ground apples so drops stay lightweight
    let appleDrops = 0;
    for (let i = 0; i < this.drops.length; i++) {
      if (this.drops[i].type === FOOD_APPLE) appleDrops++;
    }
    if (appleDrops >= 5) return;

    const tree = trees[Math.floor(Math.random() * trees.length)];
    const ox = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2));
    const oz = (Math.random() < 0.5 ? -1 : 1) * (1 + Math.floor(Math.random() * 2));
    const ax = Math.max(1, Math.min(WORLD_SIZE - 2, tree[0] + ox));
    const az = Math.max(1, Math.min(WORLD_SIZE - 2, tree[2] + oz));
    const ay = this.world.getSurfaceHeight(ax, az);
    if (ay <= WATER_LEVEL) return;

    this.spawnDrop(FOOD_APPLE, 1, ax + 0.5, ay + 1.4, az + 0.5);
  }

  /* ------------------------------------------------------------------ */
  /*  Combat & Raycast                                                  */
  /* ------------------------------------------------------------------ */
  raycastMob(origin, dir, maxDist) {
    let best = null;
    let bestDist = maxDist;

    for (let i = 0; i < this.mobs.length; i++) {
      const m = this.mobs[i];
      if (!m.alive) continue;

      const hw = m.width * 0.62;
      const minX = m.position.x - hw;
      const maxX = m.position.x + hw;
      const minY = m.position.y;
      const maxY = m.position.y + m.height;
      const minZ = m.position.z - hw;
      const maxZ = m.position.z + hw;

      const t = intersectRayAABB(origin, dir, minX, minY, minZ, maxX, maxY, maxZ);
      if (t !== null && t >= 0 && t < bestDist) {
        bestDist = t;
        best = { mob: m, dist: t };
      }
    }
    return best;
  }

  damageMob(mob, amount, knockbackDir, particles) {
    if (!mob || !mob.alive) return false;
    if (this.remoteControlled && mob.netId && this.onAttackEntity) {
      this.onAttackEntity(mob.netId, amount);
    }
    const { hit, killed } = mob.takeDamage(amount, knockbackDir);
    if (!hit) return false;
    if (this.onMobSound) this.onMobSound('hurt', mob.position.x, mob.position.y + 0.8, mob.position.z, 0.20);

    if (particles) {
      particles.spawn(
        mob.position.x - 0.5,
        mob.position.y + mob.height * 0.5 - 0.5,
        mob.position.z - 0.5,
        killed ? mob.hitColor : 0xd93838,
        killed ? 18 : 8
      );
    }

    if (killed) {
      if (!this.remoteControlled) {
        if (mob.kind === 'sheep') {
          const woolCount = 1 + (Math.random() < 0.5 ? 1 : 0);
          const meatCount = 1 + (Math.random() < 0.45 ? 1 : 0);
          this.spawnDrop(WOOL, woolCount, mob.position.x, mob.position.y + 0.5, mob.position.z);
          this.spawnDrop(FOOD_RAW_MEAT, meatCount, mob.position.x, mob.position.y + 0.55, mob.position.z);
        } else if (mob.kind === 'monster') {
          const dropType = Math.random() < 0.6 ? COBBLESTONE : DIRT;
          this.spawnDrop(dropType, 1, mob.position.x, mob.position.y + 0.5, mob.position.z);
        }
      }

      this.group.remove(mob.root);
      mob.disposeOwnMaterials();
    }
    return true;
  }

  overlapsAnyMob(bx, by, bz) {
    for (let i = 0; i < this.mobs.length; i++) {
      const m = this.mobs[i];
      if (!m.alive) continue;
      const hw = m.width / 2;
      if (
        bx + 1 > m.position.x - hw && bx < m.position.x + hw &&
        by + 1 > m.position.y && by < m.position.y + m.height &&
        bz + 1 > m.position.z - hw && bz < m.position.z + hw
      ) {
        return true;
      }
    }
    return false;
  }

  _isWaterAt(x, y, z) {
    const b = this.world.getBlock(x, y, z);
    return b === WATER || b === WATER_SOURCE;
  }

  _canFishSwimAt(x, y, z) {
    const by = Math.floor(y);
    const margin = 0.24;
    return (
      this._isWaterAt(Math.floor(x), by, Math.floor(z)) &&
      this._isWaterAt(Math.floor(x + margin), by, Math.floor(z)) &&
      this._isWaterAt(Math.floor(x - margin), by, Math.floor(z)) &&
      this._isWaterAt(Math.floor(x), by, Math.floor(z + margin)) &&
      this._isWaterAt(Math.floor(x), by, Math.floor(z - margin))
    );
  }

  _findContainedPool(bx, by, bz) {
    if (!this._isWaterAt(bx, by, bz)) return null;
    if (this.world.getBlock(bx, by + 1, bz) !== AIR) return null;

    const MAX_SCAN = 256;
    const isNatural = by <= WATER_LEVEL;
    const visited = new Set([`${bx},${bz}`]);
    const queue = [[bx, bz]];
    const cells = [];
    let head = 0;

    while (head < queue.length) {
      if (visited.size > MAX_SCAN) {
        return isNatural ? cells : null;
      }
      const [cx, cz] = queue[head++];
      if (this.world.getBlock(cx, by - 1, cz) === AIR) return null;
      if (this.world.getBlock(cx, by + 1, cz) !== AIR) continue;
      cells.push([cx, by, cz]);

      for (const [nx, nz] of [
        [cx + 1, cz],
        [cx - 1, cz],
        [cx, cz + 1],
        [cx, cz - 1]
      ]) {
        const nk = `${nx},${nz}`;
        if (visited.has(nk)) continue;
        if (this._isWaterAt(nx, by, nz)) {
          visited.add(nk);
          queue.push([nx, nz]);
        } else if (!isNatural && this.world.getBlock(nx, by, nz) === AIR) {
          return null;
        }
      }
    }

    return cells.length >= 3 ? cells : null;
  }

  ensureFishInContainedPools(maxFish = 16) {
    const px = this.player.position.x;
    const py = this.player.position.y;
    const pz = this.player.position.z;
    const existing = this.mobs.filter((m) => m.kind === 'fish');
    let fishCount = existing.length;
    if (fishCount >= maxFish) return;

    const fishVariants = getEntityBlueprint('fish').ai.variants || ['clownfish', 'tang', 'koi', 'angelfish', 'neon', 'coral'];
    const checked = new Set();
    const minY = Math.max(1, Math.floor(py) - 12);
    const maxY = Math.min(WORLD_HEIGHT - 2, Math.floor(py) + 12);
    const minX = Math.max(1, Math.floor(px) - 24);
    const maxX = Math.min(WORLD_SIZE - 2, Math.floor(px) + 24);
    const minZ = Math.max(1, Math.floor(pz) - 24);
    const maxZ = Math.min(WORLD_SIZE - 2, Math.floor(pz) + 24);

    for (let y = minY; y <= maxY && fishCount < maxFish; y++) {
      for (let z = minZ; z <= maxZ && fishCount < maxFish; z += 2) {
        for (let x = minX; x <= maxX && fishCount < maxFish; x += 2) {
          const ck = `${x},${y},${z}`;
          if (checked.has(ck)) continue;
          if (!this._isWaterAt(x, y, z) || this.world.getBlock(x, y + 1, z) !== AIR) continue;

          const pool = this._findContainedPool(x, y, z);
          if (!pool) continue;

          const poolKeys = new Set();
          for (const [cx, cy, cz] of pool) {
            const k = `${cx},${cy},${cz}`;
            checked.add(k);
            poolKeys.add(k);
          }

          let inPool = 0;
          for (const f of existing) {
            const fk = `${Math.floor(f.position.x)},${Math.floor(f.position.y)},${Math.floor(f.position.z)}`;
            const fkSurf = `${Math.floor(f.position.x)},${y},${Math.floor(f.position.z)}`;
            if (poolKeys.has(fk) || poolKeys.has(fkSurf)) inPool++;
          }

          const target = Math.min(3, Math.max(1, Math.floor(pool.length / 4)));
          while (inPool < target && fishCount < maxFish) {
            const [sx, sy, sz] = pool[Math.floor(Math.random() * pool.length)];
            const variant = fishVariants[Math.floor(Math.random() * fishVariants.length)];
            const m = this.createMobForKind('fish', sx + 0.5, sy + 0.35, sz + 0.5, variant);
            m.homeY = sy;
            m.localStateTimer = 1 + Math.random() * 3;
            m.targetYaw = Math.random() * Math.PI * 2;
            this.mobs.push(m);
            existing.push(m);
            this.group.add(m.root);
            inPool++;
            fishCount++;
          }
        }
      }
    }
  }

  spawnLocalEcosystemMob(kind, minPlayerDist = 8) {
    if (kind === 'fish') {
      this.ensureFishInContainedPools(16);
      return null;
    }

    const pos = this.findSpawnPosition(kind === 'deer', minPlayerDist);
    if (!pos) return null;
    const spawnY = kind === 'bird' ? pos.y + 4 + Math.random() * 5 : pos.y;
    const variant = kind === 'bird' ? (Math.random() < 0.5 ? 'songbird' : 'jay') : kind === 'npc' ? 'trader' : undefined;
    const m = this.createMobForKind(kind, pos.x, spawnY, pos.z, variant);
    m.localStateTimer = 1 + Math.random() * 3;
    m.targetYaw = Math.random() * Math.PI * 2;
    this.mobs.push(m);
    this.group.add(m.root);
    return m;
  }

  /* ------------------------------------------------------------------ */
  /*  Update                                                            */
  /* ------------------------------------------------------------------ */
  update(dt) {
    if (this.remoteControlled) {
      const blend = Math.min(1, dt * 12);
      for (let i = this.mobs.length - 1; i >= 0; i--) {
        const m = this.mobs[i];
        m.updateTimers(dt);
        if (m.targetPos) {
          m.position.lerp(m.targetPos, blend);
          if (this.world.streamingMode) {
            const cx = Math.floor(m.position.x / 16);
            const cy = Math.floor(m.position.y / 16);
            const cz = Math.floor(m.position.z / 16);
            m.root.visible = this.world.hasStreamingChunk(cx, cy, cz);
          }
          let dyaw = (m.targetYaw || 0) - m.yaw;
          while (dyaw > Math.PI) dyaw -= Math.PI * 2;
          while (dyaw < -Math.PI) dyaw += Math.PI * 2;
          m.yaw += dyaw * blend;
          m.root.position.copy(m.position);
          m.root.rotation.y = m.yaw;
          m.updateHealthBar(this.camera);

          const spd = Math.hypot(m.remoteVx || 0, m.remoteVz || 0);
          animateRegisteredModel(m, dt, spd, m.remoteState || 'idle');
          if (this.onMobSound) {
            m._stepSoundTimer = (m._stepSoundTimer ?? Math.random() * 0.4) - dt;
            if (spd > 0.35 && m.kind !== 'bird' && m.kind !== 'fish' && m._stepSoundTimer <= 0) {
              m._stepSoundTimer = 0.44;
              this.onMobSound('footstep', m.position.x, m.position.y, m.position.z, 0.22);
            }
            m._vocalTimer = (m._vocalTimer ?? 4 + Math.random() * 8) - dt;
            if (m._vocalTimer <= 0) {
              m._vocalTimer = 7 + Math.random() * 10;
              if (m.kind === 'sheep' || m.kind === 'wolf' || m.kind === 'monster') {
                this.onMobSound(m.kind === 'sheep' ? 'sheep' : 'predator', m.position.x, m.position.y + 0.8, m.position.z, 0.45);
              }
            }
          }
        }
      }
      for (let i = this.drops.length - 1; i >= 0; i--) {
        const d = this.drops[i];
        d.update(dt, this.player, this.hud, this.onItemPickup);
        if (!d.alive) {
          if (d.netId && this.onDropPickup) {
            this.onDropPickup(d.netId);
          }
          this.group.remove(d.mesh);
          this.drops.splice(i, 1);
        }
      }
      return;
    }

    const nowNight = this.isNightTime();
    this.wasNight = nowNight;

    let sheepCount = 0;
    let wolfCount = 0;
    let monsterCount = 0;
    let rabbitCount = 0;
    let deerCount = 0;
    let birdCount = 0;
    let fishCount = 0;
    let npcCount = 0;
    const px = this.player.position.x;
    const pz = this.player.position.z;

    for (let i = this.mobs.length - 1; i >= 0; i--) {
      const m = this.mobs[i];
      const distSq = (m.position.x - px) ** 2 + (m.position.z - pz) ** 2;
      if (!m.alive || distSq > 58 * 58) {
        if (m.alive) this.group.remove(m.root);
        this.mobs.splice(i, 1);
        continue;
      }

      if (m.kind === 'sheep') {
        sheepCount++;
        m.update(dt, this.player, this.camera);
      } else if (m.kind === 'wolf') {
        wolfCount++;
        m.update(dt, this.player, this.camera, this._tmpVec, this.mobs, (killedSheep) => {
          this.spawnDrop(FOOD_RAW_MEAT, 1, killedSheep.position.x, killedSheep.position.y + 0.5, killedSheep.position.z);
        });
      } else if (m.kind === 'monster') {
        monsterCount++;
        m.update(dt, this.player, this.camera, this._tmpVec);
      } else {
        if (m.kind === 'rabbit') rabbitCount++;
        else if (m.kind === 'deer') deerCount++;
        else if (m.kind === 'bird') birdCount++;
        else if (m.kind === 'fish') fishCount++;
        else if (m.kind === 'npc') npcCount++;

        m.updateTimers(dt);
        m.localStateTimer = (m.localStateTimer ?? 2) - dt;
        if (m.localStateTimer <= 0) {
          m.localStateTimer = 1.8 + Math.random() * 2.8;
          m.targetYaw = (m.targetYaw || 0) + (Math.random() - 0.5) * 2.4;
        }
        const dx = -Math.sin(m.targetYaw || 0);
        const dz = -Math.cos(m.targetYaw || 0);
        if (m.kind === 'bird') {
          m.position.x += dx * 2.8 * dt;
          m.position.z += dz * 2.8 * dt;
          m.position.y += Math.sin(performance.now() * 0.002 + m.walkTime) * 0.5 * dt;
        } else if (m.kind === 'fish') {
          const bx = Math.floor(m.position.x);
          const by = Math.floor(m.position.y);
          const bz = Math.floor(m.position.z);
          if (!this._isWaterAt(bx, by, bz)) {
            let rescued = false;
            for (const [ox, oy, oz] of [[0,1,0],[0,-1,0],[1,0,0],[-1,0,0],[0,0,1],[0,0,-1]]) {
              if (this._isWaterAt(bx + ox, by + oy, bz + oz)) {
                m.position.set(bx + ox + 0.5, by + oy + 0.35, bz + oz + 0.5);
                m.homeY = by + oy;
                rescued = true;
                break;
              }
            }
            if (!rescued) {
              this.group.remove(m.root);
              this.mobs.splice(i, 1);
              continue;
            }
          }
          const nx = m.position.x + dx * 1.4 * dt;
          const nz = m.position.z + dz * 1.4 * dt;
          if (this._canFishSwimAt(nx, m.position.y, nz)) {
            m.position.x = nx;
            m.position.z = nz;
          } else {
            m.targetYaw += Math.PI * (0.65 + Math.random() * 0.45);
          }
          const poolY = Number.isFinite(m.homeY) ? Math.floor(m.homeY) : Math.floor(m.position.y);
          const deeper = this._isWaterAt(Math.floor(m.position.x), poolY - 1, Math.floor(m.position.z));
          const minSwimY = deeper ? poolY - 0.65 : poolY + 0.14;
          const maxSwimY = poolY + 0.58;
          const targetY = (minSwimY + maxSwimY) * 0.5 + Math.sin(performance.now() * 0.002 + (m.walkTime || 0)) * ((maxSwimY - minSwimY) * 0.35);
          const ny = Math.max(minSwimY, Math.min(maxSwimY, m.position.y + (targetY - m.position.y) * Math.min(1, dt * 3)));
          if (this._isWaterAt(Math.floor(m.position.x), Math.floor(ny), Math.floor(m.position.z))) {
            m.position.y = ny;
          }
        } else {
          const spd = m.kind === 'rabbit' ? 1.5 : 1.3;
          const hit = m.applyPhysics(dt, dx, dz, spd);
          if (hit) m.targetYaw += Math.PI * 0.7;
          if (m.kind === 'rabbit' && m.onGround) {
            m.velocity.y = 4.0;
            m.onGround = false;
          }
        }
        let dyaw = (m.targetYaw || 0) - m.yaw;
        while (dyaw > Math.PI) dyaw -= Math.PI * 2;
        while (dyaw < -Math.PI) dyaw += Math.PI * 2;
        m.yaw += dyaw * Math.min(1, dt * 6);
        m.root.position.copy(m.position);
        m.root.rotation.y = m.yaw;
        m.updateHealthBar(this.camera);
        animateRegisteredModel(m, dt, m.kind === 'bird' ? 2.8 : 1.3, m.kind === 'bird' ? 'fly' : 'walk');
      }

      // 3D entity footstep and vocalization sounds
      if (this.onMobSound) {
        m._stepSoundTimer = (m._stepSoundTimer ?? Math.random() * 0.4) - dt;
        const speed = Math.hypot(m.velocity.x, m.velocity.z);
        if (speed > 0.35 && m.onGround && m._stepSoundTimer <= 0) {
          m._stepSoundTimer = 0.42;
          this.onMobSound('footstep', m.position.x, m.position.y, m.position.z, 0.28);
        }

        m._vocalTimer = (m._vocalTimer ?? 3 + Math.random() * 8) - dt;
        if (m._vocalTimer <= 0) {
          m._vocalTimer = 6 + Math.random() * 10;
          this.onMobSound(
            m.kind === 'sheep' ? 'sheep' : 'predator',
            m.position.x,
            m.position.y + 0.8,
            m.position.z,
            0.48
          );
        }
      }
    }

    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i];
      d.update(dt, this.player, this.hud, this.onItemPickup);
      if (!d.alive) {
        this.group.remove(d.mesh);
        this.drops.splice(i, 1);
      }
    }

    // Occasionally drop wild apples beneath trees
    this.appleDropTimer -= dt;
    if (this.appleDropTimer <= 0) {
      this.appleDropTimer = 18 + Math.random() * 14;
      this.spawnTreeApple();
    }

    // Gently maintain prey and predator population around player
    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) {
      this.respawnTimer = 4;
      if (sheepCount < this.maxSheep) this.spawnSheep(10);
      if (!nowNight && wolfCount < this.maxWolves) this.spawnWolf(16);
      if (nowNight && monsterCount < this.maxMonsters) this.spawnMonster(15);
      if (rabbitCount < 3) this.spawnLocalEcosystemMob('rabbit', 8);
      if (deerCount < 2) this.spawnLocalEcosystemMob('deer', 12);
      if (!nowNight && birdCount < 3) this.spawnLocalEcosystemMob('bird', 10);
      if (fishCount < 16) this.ensureFishInContainedPools(16);
      if (npcCount < 1) this.spawnLocalEcosystemMob('npc', 8);
    }
  }
}

/* ------------------------------------------------------------------ */
/*  Slab ray-AABB intersection                                        */
/* ------------------------------------------------------------------ */
function intersectRayAABB(o, d, minX, minY, minZ, maxX, maxY, maxZ) {
  let tmin = -Infinity;
  let tmax = Infinity;

  if (Math.abs(d.x) > 1e-8) {
    let tx1 = (minX - o.x) / d.x;
    let tx2 = (maxX - o.x) / d.x;
    if (tx1 > tx2) { const tmp = tx1; tx1 = tx2; tx2 = tmp; }
    tmin = Math.max(tmin, tx1);
    tmax = Math.min(tmax, tx2);
  } else if (o.x < minX || o.x > maxX) {
    return null;
  }

  if (Math.abs(d.y) > 1e-8) {
    let ty1 = (minY - o.y) / d.y;
    let ty2 = (maxY - o.y) / d.y;
    if (ty1 > ty2) { const tmp = ty1; ty1 = ty2; ty2 = tmp; }
    tmin = Math.max(tmin, ty1);
    tmax = Math.min(tmax, ty2);
  } else if (o.y < minY || o.y > maxY) {
    return null;
  }

  if (Math.abs(d.z) > 1e-8) {
    let tz1 = (minZ - o.z) / d.z;
    let tz2 = (maxZ - o.z) / d.z;
    if (tz1 > tz2) { const tmp = tz1; tz1 = tz2; tz2 = tmp; }
    tmin = Math.max(tmin, tz1);
    tmax = Math.min(tmax, tz2);
  } else if (o.z < minZ || o.z > maxZ) {
    return null;
  }

  if (tmax < 0 || tmin > tmax) return null;
  return tmin >= 0 ? tmin : tmax;
}
