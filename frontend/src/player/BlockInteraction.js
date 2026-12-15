import * as THREE from 'three';
import {
  AIR,
  MIN_Y,
  WATER,
  WATER_SOURCE,
  GRASS,
  DIRT,
  STONE,
  COBBLESTONE,
  COAL_ORE,
  IRON_ORE,
  GOLD_ORE,
  LEAVES,
  PINE_LEAVES,
  BIRCH_LEAVES,
  AUTUMN_LEAVES,
  FARMLAND,
  BERRY_BUSH_RIPE,
  BERRY_BUSH_EMPTY,
  DOOR_BOTTOM,
  DOOR_TOP,
  DOOR_BOTTOM_OPEN,
  DOOR_TOP_OPEN,
  CRAFTING_TABLE,
  BED_PILLOW,
  BED_BODY,
  TNT,
  LEVER_OFF,
  LEVER_ON,
  REDSTONE_WIRE,
  REDSTONE_WIRE_ON,
  REDSTONE_LAMP_OFF,
  REDSTONE_LAMP_ON,
  PROGRAMMABLE_BLOCK,
  GLOWING_LAMP,
  isDoorBlock,
  isBedBlock,
  isCraftingTableBlock,
  BLOCK_DEFS
} from '../world/World.js';
import { createCrackTexture } from '../world/Textures.js';
import { supportedStructures } from '../world/SupportedStructure.js';
import {
  TOOL_PICKAXE,
  TOOL_HOE,
  TOOL_STONE_PICKAXE,
  TOOL_STONE_HOE,
  ITEM_TORCH,
  ITEM_DOOR,
  ITEM_CRAFTING_TABLE,
  ITEM_BED,
  ITEM_BUCKET_EMPTY,
  ITEM_BUCKET_WATER,
  FOOD_APPLE,
  FOOD_BERRIES,
  FOOD_DEFS,
  isFood,
  isPickaxe,
  isHoe
} from '../items/Items.js';

const PICKAXE_BLOCKS = new Set([STONE, COBBLESTONE, COAL_ORE, IRON_ORE, GOLD_ORE]);
const HOE_BLOCKS = new Set([GRASS, DIRT, FARMLAND, LEAVES, PINE_LEAVES, BIRCH_LEAVES, AUTUMN_LEAVES, BERRY_BUSH_RIPE, BERRY_BUSH_EMPTY]);

/* ------------------------------------------------------------------ */
/*  Particle pool                                                     */
/* ------------------------------------------------------------------ */
class BreakParticles {
  constructor(scene) {
    this.capacity = 320;
    this.items = [];
    for (let i = 0; i < this.capacity; i++) {
      this.items.push({ life: 0, maxLife: 1, vx: 0, vy: 0, vz: 0, x: 0, y: 0, z: 0, scale: 1 });
    }

    const geo = new THREE.BoxGeometry(0.14, 0.14, 0.14);
    const mat = new THREE.MeshLambertMaterial({});
    this.mesh = new THREE.InstancedMesh(geo, mat, this.capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.frustumCulled = false;

    this.color = new THREE.Color();
    for (let i = 0; i < this.capacity; i++) this.mesh.setColorAt(i, this.color.setHex(0xffffff));

    this.dummy = new THREE.Object3D();
    this.dummy.scale.setScalar(0.0001);
    this.dummy.updateMatrix();
    for (let i = 0; i < this.capacity; i++) this.mesh.setMatrixAt(i, this.dummy.matrix);
    this.mesh.instanceMatrix.needsUpdate = true;

    this.active = false;
    scene.add(this.mesh);
  }

  spawn(x, y, z, colorHex, count, spread = 0.7, speedMul = 1.0, scaleMul = 1.0) {
    let spawned = 0;
    for (let i = 0; i < this.capacity && spawned < count; i++) {
      const p = this.items[i];
      if (p.life > 0) continue;
      p.life = (0.45 + Math.random() * 0.45) * (scaleMul < 0.7 ? 0.75 : 1);
      p.maxLife = p.life;
      p.x = x + 0.5 + (Math.random() - 0.5) * spread;
      p.y = y + 0.5 + (Math.random() - 0.5) * spread;
      p.z = z + 0.5 + (Math.random() - 0.5) * spread;
      p.vx = (Math.random() - 0.5) * 4.5 * speedMul;
      p.vy = (Math.random() * 4.2 + 1.0) * speedMul;
      p.vz = (Math.random() - 0.5) * 4.5 * speedMul;
      p.scale = scaleMul;
      this.mesh.setColorAt(i, this.color.setHex(colorHex));
      spawned++;
    }
    if (spawned > 0 && this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.active = true;
  }

  update(dt) {
    if (!this.active) return;
    let any = false;
    const d = this.dummy;

    for (let i = 0; i < this.capacity; i++) {
      const p = this.items[i];
      if (p.life > 0) {
        p.life -= dt;
        p.vy -= 22 * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;

        if (p.life <= 0) {
          d.position.set(0, -1000, 0);
          d.scale.setScalar(0.0001);
        } else {
          d.position.set(p.x, p.y, p.z);
          const s = Math.min(1, (p.life / p.maxLife) * 1.6) * p.scale;
          d.scale.setScalar(s);
          d.rotation.set(p.x * 3, p.y * 3, p.z * 3);
          any = true;
        }
        d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
      } else {
        d.position.set(0, -1000, 0);
        d.scale.setScalar(0.0001);
        d.updateMatrix();
        this.mesh.setMatrixAt(i, d.matrix);
      }
    }

    this.mesh.instanceMatrix.needsUpdate = true;
    this.active = any;
  }
}

/* ------------------------------------------------------------------ */
/*  BlockInteraction                                                  */
/* ------------------------------------------------------------------ */
export class BlockInteraction {
  constructor({ world, player, camera, scene, hud, mobManager, torchManager, onStateChange }) {
    this.world = world;
    this.player = player;
    this.camera = camera;
    this.scene = scene;
    this.hud = hud;
    this.mobManager = mobManager;
    this.torchManager = torchManager || null;
    this.onStateChange = onStateChange || null;
    this.playerId = 'local';
    this.isServerOwner = false;
    this._lastDoorToastAt = 0;

    this.maxDistance = 6;
    this.meleeRange = 4.2;
    this.target = null;
    this.mobTarget = null;
    this.playerTarget = null;
    this.gameClient = null;
    this.targetKey = '';
    this.breakKey = '';
    this.leftDown = false;
    this.leftJustPressed = false;
    this.rightPressed = false;
    this.eatRequested = false;
    this.progress = 0;
    this.attackCooldown = 0;
    this.eatCooldown = 0;

    /* Highlight */
    const edges = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.003, 1.003, 1.003));
    this.highlight = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.65 })
    );
    this.highlight.visible = false;
    this.highlight.renderOrder = 2;
    scene.add(this.highlight);

    this.waterSourceHighlight = new THREE.Mesh(
      new THREE.BoxGeometry(1.01, 1.01, 1.01),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.45,
        depthWrite: false
      })
    );
    this.waterSourceHighlight.visible = false;
    this.waterSourceHighlight.renderOrder = 3;
    scene.add(this.waterSourceHighlight);

    /* Crack overlay */
    this.crackMat = new THREE.MeshBasicMaterial({
      map: createCrackTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    });
    this.crackMesh = new THREE.Mesh(new THREE.BoxGeometry(1.008, 1.008, 1.008), this.crackMat);
    this.crackMesh.visible = false;
    this.crackMesh.renderOrder = 3;
    scene.add(this.crackMesh);

    this.particles = new BreakParticles(scene);

    this._origin = new THREE.Vector3();
    this._dir = new THREE.Vector3();
    this._knock = new THREE.Vector3();
  }

  /* ------------------------------------------------------------------ */
  /*  Voxel raycast (Amanatides & Woo)                                  */
  /* ------------------------------------------------------------------ */
  raycast(origin, dir, maxDist, includeWater = false) {
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);

    const stepX = dir.x > 0 ? 1 : dir.x < 0 ? -1 : 0;
    const stepY = dir.y > 0 ? 1 : dir.y < 0 ? -1 : 0;
    const stepZ = dir.z > 0 ? 1 : dir.z < 0 ? -1 : 0;

    const tDeltaX = stepX !== 0 ? Math.abs(1 / dir.x) : Infinity;
    const tDeltaY = stepY !== 0 ? Math.abs(1 / dir.y) : Infinity;
    const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dir.z) : Infinity;

    let tMaxX = stepX > 0 ? (x + 1 - origin.x) / dir.x : stepX < 0 ? (x - origin.x) / dir.x : Infinity;
    let tMaxY = stepY > 0 ? (y + 1 - origin.y) / dir.y : stepY < 0 ? (y - origin.y) / dir.y : Infinity;
    let tMaxZ = stepZ > 0 ? (z + 1 - origin.z) / dir.z : stepZ < 0 ? (z - origin.z) / dir.z : Infinity;

    let nx = 0, ny = 0, nz = 0;
    let dist = 0;

    for (let i = 0; i < 256; i++) {
      const type = this.world.getBlock(x, y, z);
      if (type !== AIR && (includeWater || (type !== WATER && type !== WATER_SOURCE))) {
        return { x, y, z, nx, ny, nz, type, dist };
      }

      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDist) break;
        dist = tMaxX;
        x += stepX;
        tMaxX += tDeltaX;
        nx = -stepX; ny = 0; nz = 0;
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDist) break;
        dist = tMaxY;
        y += stepY;
        tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        if (tMaxZ > maxDist) break;
        dist = tMaxZ;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    }
    return null;
  }

  /* ------------------------------------------------------------------ */
  /*  Public input hooks                                                */
  /* ------------------------------------------------------------------ */
  setLeftDown(v) {
    if (v && !this.leftDown) {
      this.leftJustPressed = true;
    }
    this.leftDown = v;
    if (!v) {
      this.progress = 0;
      this.breakKey = '';
      this.hud.setMiningProgress(0);
    }
  }

  requestPlace() {
    this.rightPressed = true;
  }

  requestEat() {
    this.eatRequested = true;
  }

  reset() {
    this.target = null;
    this.mobTarget = null;
    this.playerTarget = null;
    this.gameClient = null;
    this.targetKey = '';
    this.leftDown = false;
    this.leftJustPressed = false;
    this.rightPressed = false;
    this.eatRequested = false;
    this.attackCooldown = 0;
    this.eatCooldown = 0;
    this.highlight.visible = false;
    this.waterSourceHighlight.visible = false;
    this.resetMining();
    for (let i = 0; i < this.particles.items.length; i++) {
      this.particles.items[i].life = 0;
    }
    this.particles.update(0.016);
  }

  /* ------------------------------------------------------------------ */
  /*  Main update                                                       */
  /* ------------------------------------------------------------------ */
  update(dt) {
    if (this.attackCooldown > 0) this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    if (this.eatCooldown > 0) this.eatCooldown = Math.max(0, this.eatCooldown - dt);

    if (this.player.dead) {
      this.highlight.visible = false;
      this.waterSourceHighlight.visible = false;
      this.crackMesh.visible = false;
      this.hud.setMiningProgress(0);
      this.leftJustPressed = false;
      this.rightPressed = false;
      this.eatRequested = false;
      this.particles.update(dt);
      return;
    }

    this.player.getEyePosition(this._origin);
    this.player.getLookDir(this._dir);

    this.target = this.raycast(this._origin, this._dir, this.maxDistance);

    // Check mob or remote player target within melee range (only if closer than any solid block)
    const blockDist = this.target ? this.target.dist : this.meleeRange;
    const maxMelee = Math.min(this.meleeRange, blockDist);
    this.mobTarget = this.mobManager
      ? this.mobManager.raycastMob(this._origin, this._dir, maxMelee)
      : null;
    this.playerTarget = (!this.mobTarget && this.gameClient && this.gameClient.connected)
      ? this.gameClient.raycastRemotePlayer(this._origin, this._dir, maxMelee)
      : null;

    if (this.target && !this.mobTarget && !this.playerTarget) {
      const t = this.target;
      this.targetKey = `${t.x},${t.y},${t.z}`;
      this.highlight.visible = true;
      this.highlight.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    } else {
      this.targetKey = '';
      this.highlight.visible = false;
    }

    const waterHit = this.raycast(this._origin, this._dir, this.maxDistance, true);
    if (
      waterHit &&
      waterHit.type === WATER_SOURCE &&
      (!this.target || waterHit.dist <= this.target.dist)
    ) {
      this.waterSourceHighlight.visible = true;
      this.waterSourceHighlight.position.set(waterHit.x + 0.5, waterHit.y + 0.5, waterHit.z + 0.5);
    } else {
      this.waterSourceHighlight.visible = false;
    }

    // Attack mob if targeting one, otherwise mine block
    const attackedMob = this.handleCombat();
    if (!attackedMob) {
      this.handleMining(dt);
    } else {
      this.resetMining();
    }

    if (this.eatRequested) {
      this.eatRequested = false;
      this.tryEatSelectedFood();
    }

    this.handleRightClick();

    if (this.leftJustPressed) {
      this.player.swing();
      this.leftJustPressed = false;
    } else if (this.leftDown && this.target && !this.mobTarget && !this.playerTarget) {
      if (this.player.swingTimer <= 0.04) this.player.swing();
    }

    this.particles.update(dt);
  }

  resetMining() {
    this.progress = 0;
    this.breakKey = '';
    this.hud.setMiningProgress(0);
    this.crackMesh.visible = false;
    this.crackMat.opacity = 0;
  }

  /* ------------------------------------------------------------------ */
  /*  Eating held food                                                  */
  /* ------------------------------------------------------------------ */
  tryEatSelectedFood() {
    if (this.eatCooldown > 0) return false;
    const selected = this.hud.getSelectedItem();
    if (!isFood(selected)) return false;
    if (!this.hud.hasItem(selected)) return false;
    if (this.player.hp >= this.player.maxHp) return false;

    const foodDef = FOOD_DEFS[selected];
    if (!foodDef) return false;

    this.hud.addItem(selected, -1);
    this.player.heal(foodDef.heal);
    this.player.startEat();
    this.eatCooldown = 0.45;

    // Subtle food crumb particles in front of the player's mouth/camera
    const cx = this._origin.x + this._dir.x * 0.65 - 0.5;
    const cy = this._origin.y + this._dir.y * 0.65 - 0.72;
    const cz = this._origin.z + this._dir.z * 0.65 - 0.5;
    this.particles.spawn(cx, cy, cz, foodDef.crumbColor, 10, 0.25, 0.55, 0.55);

    if (this.onStateChange) this.onStateChange();
    return true;
  }

  /* ------------------------------------------------------------------ */
  /*  Melee combat against Sheep & Monsters                             */
  /* ------------------------------------------------------------------ */
  handleCombat() {
    if (!this.mobTarget && !this.playerTarget) return false;
    if (!this.leftDown && !this.leftJustPressed) return false;

    if (this.attackCooldown <= 0) {
      const selected = this.hud.getSelectedItem();
      const damage =
        selected === TOOL_STONE_PICKAXE ? 7 :
        selected === TOOL_PICKAXE ? 5 :
        selected === TOOL_STONE_HOE ? 5 :
        selected === TOOL_HOE ? 4 : 3;

      this._knock.set(this._dir.x, 0, this._dir.z);
      const len = Math.hypot(this._knock.x, this._knock.z);
      if (len > 0.001) {
        this._knock.x /= len;
        this._knock.z /= len;
      }

      if (this.mobTarget) {
        this.mobManager.damageMob(this.mobTarget.mob, damage, this._knock, this.particles);
      } else if (this.playerTarget && this.gameClient) {
        const pos = this.playerTarget.rp.mesh.position;
        this.gameClient.attackPlayer(this.playerTarget.playerId, damage, this._knock);
        this.particles.spawn(pos.x, pos.y + 1.0, pos.z, 0xdc2626, 8, 0.35, 0.55, 0.5);
      }
      this.player.swing();
      this.attackCooldown = 0.34;
    }
    return true;
  }

  /* ------------------------------------------------------------------ */
  /*  Block mining                                                      */
  /* ------------------------------------------------------------------ */
  getDoorBaseY(x, y, z, type) {
    if (type === DOOR_TOP || type === DOOR_TOP_OPEN) return y - 1;
    return y;
  }

  isDoorOwner(x, y, z) {
    if (this.isServerOwner) return true;
    const type = this.world.getBlock(x, y, z);
    const baseY = this.getDoorBaseY(x, y, z, type);
    const owner = this.world.doorOwners?.get(`${x},${baseY},${z}`) || this.world.doorOwners?.get(`${x},${y},${z}`);
    if (!owner) return true;
    return owner === this.playerId;
  }

  isDoorLocked(x, y, z) {
    const type = this.world.getBlock(x, y, z);
    const baseY = this.getDoorBaseY(x, y, z, type);
    const owner = this.world.doorOwners?.get(`${x},${baseY},${z}`) || this.world.doorOwners?.get(`${x},${y},${z}`);
    if (!owner) return false;
    const lockVal = this.world.doorLocks?.get(`${x},${baseY},${z}`);
    if (typeof lockVal === 'boolean') return lockVal;
    const altVal = this.world.doorLocks?.get(`${x},${y},${z}`);
    if (typeof altVal === 'boolean') return altVal;
    return true;
  }

  canBreakDoor(x, y, z) {
    return this.isDoorOwner(x, y, z);
  }

  canInteractDoor(x, y, z) {
    return this.isDoorOwner(x, y, z) || !this.isDoorLocked(x, y, z);
  }

  toggleDoorOpenAtTarget() {
    if (!this.target || !isDoorBlock(this.target.type)) return false;
    const t = this.target;
    if (!this.canInteractDoor(t.x, t.y, t.z)) {
      this.hud.showToast('This door is locked by its owner!', 2.0);
      return false;
    }
    const baseY = this.getDoorBaseY(t.x, t.y, t.z, t.type);
    const isClosed = t.type === DOOR_BOTTOM || t.type === DOOR_TOP;
    this.world.setBlock(t.x, baseY, t.z, isClosed ? DOOR_BOTTOM_OPEN : DOOR_BOTTOM);
    this.world.setBlock(t.x, baseY + 1, t.z, isClosed ? DOOR_TOP_OPEN : DOOR_TOP);
    this.player.swing();
    if (this.onStateChange) this.onStateChange();
    return true;
  }

  toggleDoorLockAtTarget() {
    if (!this.target || !isDoorBlock(this.target.type)) return false;
    const t = this.target;
    if (!this.isDoorOwner(t.x, t.y, t.z)) {
      this.hud.showToast('Only the door owner can lock or unlock this door!', 2.0);
      return false;
    }
    const baseY = this.getDoorBaseY(t.x, t.y, t.z, t.type);
    const nextLocked = !this.isDoorLocked(t.x, t.y, t.z);
    this.world.doorLocks?.set(`${t.x},${baseY},${t.z}`, nextLocked);
    this.world.doorLocks?.set(`${t.x},${baseY + 1},${t.z}`, nextLocked);
    if (this.gameClient && typeof this.gameClient.sendDoorLock === 'function') {
      this.gameClient.sendDoorLock(t.x, baseY, t.z, nextLocked);
    }
    this.hud.showToast(nextLocked ? 'Door Locked (Owner Only)' : 'Door Unlocked (Anyone can open)', 1.8);
    if (this.onStateChange) this.onStateChange();
    return true;
  }

  getBedUnderOrTargeted() {
    if (this.target && isBedBlock(this.target.type)) {
      return this.world.getBedAt(this.target.x, this.target.y, this.target.z);
    }
    const px = Math.floor(this.player.position.x);
    const pyBelow = Math.floor(this.player.position.y - 0.15);
    const pyAt = Math.floor(this.player.position.y);
    for (const cy of [pyBelow, pyAt]) {
      const b = this.world.getBlock(px, cy, Math.floor(this.player.position.z));
      if (isBedBlock(b)) {
        const bed = this.world.getBedAt(px, cy, Math.floor(this.player.position.z));
        if (bed) return bed;
      }
    }
    return null;
  }

  canBreakBed(x, y, z) {
    const bed = this.world.getBedAt(x, y, z);
    if (!bed) return true;
    return bed.originalOwnerId === this.playerId;
  }

  canUseBed(bed) {
    if (!bed) return false;
    return bed.originalOwnerId === this.playerId || (Array.isArray(bed.owners) && bed.owners.includes(this.playerId));
  }

  isTargetingCraftingTable() {
    return Boolean(this.target && isCraftingTableBlock(this.target.type));
  }

  interactSpecialAtTarget() {
    if (!this.target) return false;
    const t = this.target;
    if (t.type === TNT) {
      if (this.world.igniteTNT(t.x, t.y, t.z, 2.0)) {
        this.particles.spawn(t.x + 0.5, t.y + 1.0, t.z + 0.5, 0xff8822, 10, 0.35, 0.45, 0.5);
        this.hud.showToast('TNT ignited! (2.0s)', 1.5);
      }
      return true;
    }
    if (t.type === LEVER_OFF || t.type === LEVER_ON) {
      const next = t.type === LEVER_OFF ? LEVER_ON : LEVER_OFF;
      this.world.setBlock(t.x, t.y, t.z, next, true);
      this.world.updateRedstoneNetwork(t.x, t.y, t.z);
      this.hud.showToast(next === LEVER_ON ? 'Lever: ON' : 'Lever: OFF', 1.2);
      if (this.onStateChange) this.onStateChange();
      return true;
    }
    if (t.type === PROGRAMMABLE_BLOCK) {
      if (typeof this.onOpenProgrammable === 'function') {
        this.onOpenProgrammable(t.x, t.y, t.z);
      }
      return true;
    }
    if (t.type === REDSTONE_LAMP_OFF || t.type === REDSTONE_LAMP_ON || t.type === GLOWING_LAMP) {
      const color = this.world.cycleLampColor(t.x, t.y, t.z);
      const colorIdx = this.world.blockColors.get(`${t.x},${t.y},${t.z}`) || 0;
      if (this.gameClient && typeof this.gameClient.sendLampColor === 'function') {
        this.gameClient.sendLampColor(t.x, t.y, t.z, colorIdx);
      }
      this.hud.showToast(`Lamp Color: ${color.name}`, 1.2);
      if (this.onStateChange) this.onStateChange();
      return true;
    }
    if (t.type === REDSTONE_WIRE || t.type === REDSTONE_WIRE_ON) {
      if (typeof this.onOpenWireConfig === 'function') {
        this.onOpenWireConfig(t.x, t.y, t.z);
        return true;
      }
      return false;
    }
    return false;
  }

  getCardinalAxes() {
    const yaw = this.player.yaw || 0;
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    if (Math.abs(sin) >= Math.abs(cos)) {
      const fx = sin >= 0 ? -1 : 1;
      return { fx, fz: 0, rx: 0, rz: fx };
    }
    const fz = cos >= 0 ? -1 : 1;
    return { fx: 0, fz, rx: -fz, rz: 0 };
  }

  playerOverlapsCell(cx, cy, cz) {
    const hw = this.player.width / 2;
    const pMinX = this.player.position.x - hw;
    const pMaxX = this.player.position.x + hw;
    const pMinY = this.player.position.y;
    const pMaxY = this.player.position.y + this.player.height;
    const pMinZ = this.player.position.z - hw;
    const pMaxZ = this.player.position.z + hw;
    return (
      pMaxX > cx && pMinX < cx + 1 &&
      pMaxY > cy && pMinY < cy + 1 &&
      pMaxZ > cz && pMinZ < cz + 1
    );
  }

  getInteractionPrompt(nearestNpc = null) {
    if (this.target && this.target.type === TNT) {
      return { badge: 'TNT', badgeClass: 'locked', lines: ['[E] Ignite TNT (2.0s fuse)'] };
    }
    if (this.target && (this.target.type === LEVER_OFF || this.target.type === LEVER_ON)) {
      return {
        badge: this.target.type === LEVER_ON ? 'LEVER: ON' : 'LEVER: OFF',
        badgeClass: this.target.type === LEVER_ON ? 'unlocked' : 'locked',
        lines: ['[E] Toggle Switch']
      };
    }
    if (this.target && this.target.type === PROGRAMMABLE_BLOCK) {
      return { badge: 'PROGRAMMABLE GATE', badgeClass: 'unlocked', lines: ['[E] Configure Clock / Logic'] };
    }
    if (this.target && (this.target.type === REDSTONE_WIRE || this.target.type === REDSTONE_WIRE_ON)) {
      const axis = this.world.wireAxes.get(`${this.target.x},${this.target.y},${this.target.z}`) || 'x';
      return { badge: `WIRE (${axis.toUpperCase()})`, badgeClass: 'unlocked', lines: ['[E] Select Wire Shape'] };
    }
    if (this.target && (this.target.type === REDSTONE_LAMP_OFF || this.target.type === REDSTONE_LAMP_ON || this.target.type === GLOWING_LAMP)) {
      const color = this.world.getLampColor(this.target.x, this.target.y, this.target.z);
      return { badge: `LAMP (${color.name.toUpperCase()})`, badgeClass: 'unlocked', lines: ['[E] Change Lamp Color'] };
    }
    if (this.target && isCraftingTableBlock(this.target.type)) {
      return {
        badge: 'CRAFTING TABLE',
        badgeClass: 'unlocked',
        lines: ['[E / Right-Click] Open Crafting Table']
      };
    }
    const bed = this.getBedUnderOrTargeted();
    if (bed) {
      const isOrig = bed.originalOwnerId === this.playerId;
      const canUse = this.canUseBed(bed);
      const lines = [];
      if (canUse) {
        lines.push(`[E] Open Telepad "${bed.name}"`);
      } else {
        lines.push(`Telepad "${bed.name}" — Ask ${bed.originalOwnerName} for access`);
      }
      if (!isOrig && this.target && isBedBlock(this.target.type)) {
        lines.push(`Only ${bed.originalOwnerName} can destroy this bed`);
      }
      return {
        badge: isOrig ? 'YOUR TELEPAD' : canUse ? 'SHARED TELEPAD' : 'LOCKED TELEPAD',
        badgeClass: canUse ? 'unlocked' : 'locked',
        lines
      };
    }
    if (this.target && isDoorBlock(this.target.type)) {
      const t = this.target;
      const locked = this.isDoorLocked(t.x, t.y, t.z);
      const isOwner = this.isDoorOwner(t.x, t.y, t.z);
      const canUse = this.canInteractDoor(t.x, t.y, t.z);
      const isClosed = t.type === DOOR_BOTTOM || t.type === DOOR_TOP;
      const lines = [];
      if (canUse) {
        lines.push(`[E / Right-Click] ${isClosed ? 'Open' : 'Close'} Door`);
      } else {
        lines.push('Locked — Only owner can open');
      }
      if (isOwner) {
        lines.push(`[R] ${locked ? 'Unlock Door (Allow Anyone)' : 'Lock Door (Owner Only)'}`);
      }
      return {
        badge: locked ? 'LOCKED' : 'OPEN ACCESS',
        badgeClass: locked ? 'locked' : 'unlocked',
        lines
      };
    }
    if (nearestNpc) {
      return { badge: null, badgeClass: '', lines: ['[E] Trade with Villager'] };
    }
    if (this.target && this.target.type === BERRY_BUSH_RIPE) {
      return { badge: null, badgeClass: '', lines: ['[Right-Click] Harvest Wild Berries'] };
    }
    return null;
  }

  handleMining(dt) {
    if (!this.leftDown || !this.target) {
      this.resetMining();
      return;
    }

    if (isDoorBlock(this.target.type) && !this.canBreakDoor(this.target.x, this.target.y, this.target.z)) {
      this.resetMining();
      const now = performance.now();
      if (now - this._lastDoorToastAt > 1500) {
        this._lastDoorToastAt = now;
        this.hud.showToast('Only the door owner or server owner can break this door!', 2.0);
      }
      return;
    }

    if (isBedBlock(this.target.type) && !this.canBreakBed(this.target.x, this.target.y, this.target.z)) {
      this.resetMining();
      const now = performance.now();
      if (now - this._lastDoorToastAt > 1500) {
        this._lastDoorToastAt = now;
        this.hud.showToast('Only the original owner can destroy this bed!', 2.0);
      }
      return;
    }

    if (this.breakKey !== this.targetKey) {
      this.progress = 0;
      this.breakKey = this.targetKey;
    }

    const def = BLOCK_DEFS[this.target.type];
    let hardness = def && def.hardness > 0 ? def.hardness : 1;

    const selected = this.hud.getSelectedItem();
    if (isPickaxe(selected) && PICKAXE_BLOCKS.has(this.target.type)) {
      hardness *= selected === TOOL_STONE_PICKAXE ? 0.28 : 0.55;
    } else if (isHoe(selected) && HOE_BLOCKS.has(this.target.type)) {
      hardness *= selected === TOOL_STONE_HOE ? 0.45 : 0.68;
    }

    this.progress += dt / hardness;

    const t = this.target;
    this.crackMesh.visible = true;
    this.crackMesh.position.set(t.x + 0.5, t.y + 0.5, t.z + 0.5);
    this.crackMat.opacity = Math.min(0.95, 0.15 + this.progress * 0.85);
    this.hud.setMiningProgress(Math.min(1, this.progress));

    if (this.progress >= 1) {
      this.breakBlock(t);
      this.resetMining();
    }
  }

  harvestBerryAt(t) {
    if (!this.world.harvestBerryBush(t.x, t.y, t.z)) return false;
    const count = 1 + (Math.random() < 0.55 ? 1 : 0);
    if (this.mobManager) {
      this.mobManager.spawnDrop(FOOD_BERRIES, count, t.x + 0.5, t.y + 0.55, t.z + 0.5);
    } else {
      this.hud.addItem(FOOD_BERRIES, count);
    }
    this.particles.spawn(t.x, t.y, t.z, FOOD_DEFS[FOOD_BERRIES].crumbColor, 12);
    this.player.swing();
    if (this.onStateChange) this.onStateChange();
    return true;
  }

  breakBlock(t) {
    const minBreakY = this.world.streamingMode ? MIN_Y : 0;
    if (t.y <= minBreakY) return;
    const def = BLOCK_DEFS[t.type];
    if (!def) return;

    // Harvesting a ripe berry bush resets it to regrow rather than destroying it
    if (t.type === BERRY_BUSH_RIPE) {
      this.harvestBerryAt(t);
      return;
    }

    if (isDoorBlock(t.type)) {
      if (!this.canBreakDoor(t.x, t.y, t.z)) return;
      const baseY = this.getDoorBaseY(t.x, t.y, t.z, t.type);
      this.world.setBlock(t.x, baseY, t.z, AIR);
      this.world.setBlock(t.x, baseY + 1, t.z, AIR);
      this.world.doorOwners?.delete(`${t.x},${baseY},${t.z}`);
      this.world.doorOwners?.delete(`${t.x},${baseY + 1},${t.z}`);
      this.world.doorLocks?.delete(`${t.x},${baseY},${t.z}`);
      this.world.doorLocks?.delete(`${t.x},${baseY + 1},${t.z}`);
      if (!this.isServerOwner) {
        this.hud.addItem(ITEM_DOOR, 1);
      }
      this.particles.spawn(t.x, baseY + 0.8, t.z, def.color, 14);
      if (this.onStateChange) this.onStateChange();
      return;
    }

    if (isCraftingTableBlock(t.type)) {
      const key = `${t.x},${t.y},${t.z}`;
      let partnerKey = this.world.craftingTableLinks?.get(key);
      if (!partnerKey) {
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          if (isCraftingTableBlock(this.world.getBlock(t.x + dx, t.y, t.z + dz))) {
            partnerKey = `${t.x + dx},${t.y},${t.z + dz}`;
            break;
          }
        }
      }
      this.world.setBlock(t.x, t.y, t.z, AIR);
    supportedStructures.checkSupportAbove(this.world, t.x, t.y, t.z, this);
      this.world.craftingTableLinks?.delete(key);
      if (partnerKey) {
        const [px, py, pz] = partnerKey.split(',').map(Number);
        if (isCraftingTableBlock(this.world.getBlock(px, py, pz))) {
          this.world.setBlock(px, py, pz, AIR);
        }
        this.world.craftingTableLinks?.delete(partnerKey);
      }
      this.hud.addItem(ITEM_CRAFTING_TABLE, 1);
      this.particles.spawn(t.x, t.y + 0.5, t.z, def.color, 14);
      if (this.onStateChange) this.onStateChange();
      return;
    }

    if (isBedBlock(t.type)) {
      if (!this.canBreakBed(t.x, t.y, t.z)) return;
      const bed = this.world.getBedAt(t.x, t.y, t.z);
      if (bed) {
        for (const [cx, cy, cz] of bed.cells) {
          this.world.setBlock(cx, cy, cz, AIR);
        }
        this.world.deleteBedRecord(bed.id);
        if (this.gameClient && typeof this.gameClient.sendBedDelete === 'function') {
          this.gameClient.sendBedDelete(bed.id);
        }
      } else {
        this.world.setBlock(t.x, t.y, t.z, AIR);
    supportedStructures.checkSupportAbove(this.world, t.x, t.y, t.z, this);
      }
      this.hud.addItem(ITEM_BED, 1);
      this.particles.spawn(t.x, t.y + 0.5, t.z, def.color, 16);
      if (this.onStateChange) this.onStateChange();
      return;
    }

    this.world.setBlock(t.x, t.y, t.z, AIR);
    supportedStructures.checkSupportAbove(this.world, t.x, t.y, t.z, this);

    // Pop any torches attached to this block back into inventory
    if (this.torchManager) {
      const popped = this.torchManager.removeTorchesSupportedBy(t.x, t.y, t.z);
      if (popped > 0) this.hud.addItem(ITEM_TORCH, popped);
    }

    // Breaking tree leaves gives a chance to forage apples
    if (t.type === LEAVES || t.type === PINE_LEAVES || t.type === BIRCH_LEAVES || t.type === AUTUMN_LEAVES) {
      if (Math.random() < 0.35) {
        if (this.mobManager) {
          this.mobManager.spawnDrop(FOOD_APPLE, 1, t.x + 0.5, t.y + 0.45, t.z + 0.5);
        } else {
          this.hud.addItem(FOOD_APPLE, 1);
        }
        this.particles.spawn(t.x, t.y, t.z, FOOD_DEFS[FOOD_APPLE].crumbColor, 8);
      }
      this.particles.spawn(t.x, t.y, t.z, def.color, 12);
      if (this.onStateChange) this.onStateChange();
      return;
    }

    // Empty berry bushes don't drop blocks when broken
    if (t.type === BERRY_BUSH_EMPTY) {
      this.particles.spawn(t.x, t.y, t.z, def.color, 10);
      if (this.onStateChange) this.onStateChange();
      return;
    }

    const dropType =
      t.type === STONE ? COBBLESTONE :
      t.type === FARMLAND ? DIRT : t.type;

    this.hud.addItem(dropType, 1);
    this.particles.spawn(t.x, t.y, t.z, def.color, 16);
    if (this.onStateChange) this.onStateChange();
  }

  /* ------------------------------------------------------------------ */
  /*  Right-click: Harvest Berry Bush / Eat Food / Hoe Till / Place     */
  /* ------------------------------------------------------------------ */
  handleRightClick() {
    if (!this.rightPressed) return;
    this.rightPressed = false;

    const selected = this.hud.getSelectedItem();

    // 1. Harvest ripe wild berry bush with right-click
    if (this.target && this.target.type === BERRY_BUSH_RIPE) {
      this.harvestBerryAt(this.target);
      return;
    }

    // 1b. Toggle door open/closed on right-click
    if (this.target && isDoorBlock(this.target.type)) {
      this.toggleDoorOpenAtTarget();
      return;
    }

    // 1c. Open Crafting Table on right-click
    if (this.target && isCraftingTableBlock(this.target.type)) {
      if (typeof this.onOpenCraftingTable === 'function') {
        this.onOpenCraftingTable();
      }
      return;
    }

    // 2. Eat held food item if hp < maxHp
    if (isFood(selected)) {
      this.tryEatSelectedFood();
      return;
    }

    // 2b. Empty Bucket: scoop water or water source
    if (selected === ITEM_BUCKET_EMPTY) {
      if (!this.hud.hasItem(ITEM_BUCKET_EMPTY)) return;
      const waterHit = this.raycast(this._origin, this._dir, this.maxDistance, true);
      if (waterHit && (waterHit.type === WATER || waterHit.type === WATER_SOURCE)) {
        this.world.setBlock(waterHit.x, waterHit.y, waterHit.z, AIR, true);
        this.hud.addItem(ITEM_BUCKET_EMPTY, -1);
        this.hud.addItem(ITEM_BUCKET_WATER, 1);
        this.particles.spawn(waterHit.x + 0.5, waterHit.y + 0.7, waterHit.z + 0.5, 0x38bdf8, 10, 0.35, 0.5, 0.5);
        this.hud.showToast('Filled Water Bucket', 1.2);
        this.player.swing();
        if (this.onStateChange) this.onStateChange();
      }
      return;
    }

    // 2c. Water Bucket: place water source block
    if (selected === ITEM_BUCKET_WATER) {
      if (!this.hud.hasItem(ITEM_BUCKET_WATER) || !this.target) return;
      const t = this.target;
      const px = t.x + t.nx;
      const py = t.y + t.ny;
      const pz = t.z + t.nz;
      const existing = this.world.getBlock(px, py, pz);
      if (existing !== AIR && existing !== WATER && existing !== WATER_SOURCE) return;
      this.world.setBlock(px, py, pz, WATER_SOURCE, true);
      this.hud.addItem(ITEM_BUCKET_WATER, -1);
      this.hud.addItem(ITEM_BUCKET_EMPTY, 1);
      this.particles.spawn(px + 0.5, py + 0.6, pz + 0.5, 0x38bdf8, 12, 0.4, 0.55, 0.5);
      this.player.swing();
      if (this.onStateChange) this.onStateChange();
      return;
    }

    if (!this.target) return;
    const t = this.target;

    // 3. Place Torch on floor or wall surface
    if (selected === ITEM_TORCH) {
      if (!this.torchManager || !this.hud.hasItem(ITEM_TORCH)) return;
      if (t.nx === 0 && t.ny === 0 && t.nz === 0) return;
      const tx = t.x + t.nx;
      const ty = t.y + t.ny;
      const tz = t.z + t.nz;
      if (this.torchManager.placeTorch(tx, ty, tz, t.nx, t.ny, t.nz)) {
        this.hud.addItem(ITEM_TORCH, -1);
        this.particles.spawn(tx, ty + 0.15, tz, 0xffb12b, 6, 0.25, 0.45, 0.5);
        this.player.swing();
        if (this.onStateChange) this.onStateChange();
      }
      return;
    }

    // 3b. Place 2-block tall Door
    if (selected === ITEM_DOOR) {
      if (!this.hud.hasItem(ITEM_DOOR)) return;
      if (t.nx === 0 && t.ny === 0 && t.nz === 0) return;
      const px = t.x + t.nx;
      const py = t.y + t.ny;
      const pz = t.z + t.nz;
      const b0 = this.world.getBlock(px, py, pz);
      const b1 = this.world.getBlock(px, py + 1, pz);
      if ((b0 !== AIR && b0 !== WATER) || (b1 !== AIR && b1 !== WATER)) return;
      if (this.torchManager && (this.torchManager.hasTorchAt(px, py, pz) || this.torchManager.hasTorchAt(px, py + 1, pz))) return;

      const hw = this.player.width / 2;
      const pMinX = this.player.position.x - hw;
      const pMaxX = this.player.position.x + hw;
      const pMinY = this.player.position.y;
      const pMaxY = this.player.position.y + this.player.height;
      const pMinZ = this.player.position.z - hw;
      const pMaxZ = this.player.position.z + hw;
      if (
        pMaxX > px && pMinX < px + 1 &&
        pMaxY > py && pMinY < py + 2 &&
        pMaxZ > pz && pMinZ < pz + 1
      ) {
        return;
      }

      this.world.doorOwners?.set(`${px},${py},${pz}`, this.playerId);
      this.world.doorOwners?.set(`${px},${py + 1},${pz}`, this.playerId);
      this.world.doorLocks?.set(`${px},${py},${pz}`, true);
      this.world.doorLocks?.set(`${px},${py + 1},${pz}`, true);
      this.world.setBlock(px, py, pz, DOOR_BOTTOM);
      this.world.setBlock(px, py + 1, pz, DOOR_TOP);
      this.hud.addItem(ITEM_DOOR, -1);
      this.particles.spawn(px, py + 0.8, pz, BLOCK_DEFS[DOOR_BOTTOM].color, 10, 0.25, 0.45, 0.5);
      this.player.swing();
      if (this.onStateChange) this.onStateChange();
      return;
    }

    // 3c. Place 2x1x1 Crafting Table
    if (selected === ITEM_CRAFTING_TABLE) {
      if (!this.hud.hasItem(ITEM_CRAFTING_TABLE)) return;
      if (t.nx === 0 && t.ny === 0 && t.nz === 0) return;
      const px = t.x + t.nx;
      const py = t.y + t.ny;
      const pz = t.z + t.nz;
      const { rx, rz } = this.getCardinalAxes();
      const cells = [
        [px, py, pz],
        [px + rx, py, pz + rz]
      ];
      for (const [cx, cy, cz] of cells) {
        const b = this.world.getBlock(cx, cy, cz);
        if (b !== AIR && b !== WATER) return;
        if (this.torchManager && this.torchManager.hasTorchAt(cx, cy, cz)) return;
        if (this.playerOverlapsCell(cx, cy, cz)) return;
      }
      if (!supportedStructures.hasAnySupportBelow(this.world, cells)) {
        this.hud.showToast('Need at least 1 solid block below!', 1.8);
        return;
      }
      const k1 = `${cells[0][0]},${cells[0][1]},${cells[0][2]}`;
      const k2 = `${cells[1][0]},${cells[1][1]},${cells[1][2]}`;
      this.world.craftingTableLinks?.set(k1, k2);
      this.world.craftingTableLinks?.set(k2, k1);
      for (const [cx, cy, cz] of cells) {
        this.world.setBlock(cx, cy, cz, CRAFTING_TABLE);
      }
      this.hud.addItem(ITEM_CRAFTING_TABLE, -1);
      this.particles.spawn(px, py + 0.5, pz, BLOCK_DEFS[CRAFTING_TABLE].color, 10, 0.25, 0.45, 0.5);
      this.player.swing();
      if (this.onStateChange) this.onStateChange();
      return;
    }

    // 3d. Place 4x3x1 (w x l x h) Bed Telepad
    if (selected === ITEM_BED) {
      if (!this.hud.hasItem(ITEM_BED)) return;
      if (t.nx === 0 && t.ny === 0 && t.nz === 0) return;
      const px = t.x + t.nx;
      const py = t.y + t.ny;
      const pz = t.z + t.nz;
      const { fx, fz, rx, rz } = this.getCardinalAxes();
      const cells = [];
      let sumX = 0;
      let sumZ = 0;
      for (let l = 0; l < 3; l++) {
        for (let w = -1; w <= 2; w++) {
          const cx = px + rx * w + fx * l;
          const cz = pz + rz * w + fz * l;
          const b = this.world.getBlock(cx, py, cz);
          if (b !== AIR && b !== WATER) {
            this.hud.showToast('Need 4×3×1 clear space to place Bed!', 1.8);
            return;
          }
          if (this.torchManager && this.torchManager.hasTorchAt(cx, py, cz)) return;
          if (this.playerOverlapsCell(cx, py, cz)) {
            this.hud.showToast('Step back to place 4×3×1 Bed!', 1.8);
            return;
          }
          cells.push([cx, py, cz, l === 2 ? BED_PILLOW : BED_BODY]);
          sumX += cx;
          sumZ += cz;
        }
      }
      if (!supportedStructures.hasAnySupportBelow(this.world, cells)) {
        this.hud.showToast('Need at least 1 solid block below!', 1.8);
        return;
      }
      const bedRecord = {
        id: `${px},${py},${pz}`,
        x: px,
        y: py,
        z: pz,
        spawnX: sumX / cells.length + 0.5,
        spawnY: py + 1,
        spawnZ: sumZ / cells.length + 0.5,
        name: `Bed (${px}, ${pz})`,
        originalOwnerId: this.playerId,
        originalOwnerName: this.playerName || 'Player',
        owners: [this.playerId],
        cells: cells.map(([cx, cy, cz]) => [cx, cy, cz])
      };
      this.world.setBedRecord(bedRecord);
      for (const [cx, cy, cz, type] of cells) {
        this.world.setBlock(cx, cy, cz, type);
      }
      if (this.gameClient && typeof this.gameClient.sendBedUpsert === 'function') {
        this.gameClient.sendBedUpsert(bedRecord);
      }
      this.hud.addItem(ITEM_BED, -1);
      this.particles.spawn(px, py + 0.5, pz, BLOCK_DEFS[BED_BODY].color, 14, 0.35, 0.5, 0.6);
      this.player.swing();
      if (this.onStateChange) this.onStateChange();
      return;
    }

    // 4. Ground Tilling (Polawa Harana Eka) with Wooden or Stone Hoe
    if (isHoe(selected)) {
      if (t.type === GRASS || t.type === DIRT) {
        const above = this.world.getBlock(t.x, t.y + 1, t.z);
        if (above === AIR) {
          this.world.setBlock(t.x, t.y, t.z, FARMLAND);
          this.particles.spawn(t.x, t.y + 0.4, t.z, BLOCK_DEFS[FARMLAND].color, 12);
          this.player.swing();
          if (this.onStateChange) this.onStateChange();
        }
      }
      return;
    }

    // 5. Block placement
    if (typeof selected !== 'number' || !this.hud.hasItem(selected)) return;
    if (t.nx === 0 && t.ny === 0 && t.nz === 0) return;

    const px = t.x + t.nx;
    const py = t.y + t.ny;
    const pz = t.z + t.nz;

    if (this.torchManager && this.torchManager.hasTorchAt(px, py, pz)) return;

    const existing = this.world.getBlock(px, py, pz);
    if (existing !== AIR && existing !== WATER && existing !== WATER_SOURCE) return;

    // Prevent placing inside the player's bounding box
    const hw = this.player.width / 2;
    const pMinX = this.player.position.x - hw;
    const pMaxX = this.player.position.x + hw;
    const pMinY = this.player.position.y;
    const pMaxY = this.player.position.y + this.player.height;
    const pMinZ = this.player.position.z - hw;
    const pMaxZ = this.player.position.z + hw;

    if (px + 1 > pMinX && px < pMaxX &&
        py + 1 > pMinY && py < pMaxY &&
        pz + 1 > pMinZ && pz < pMaxZ) {
      return;
    }

    // Prevent placing inside any mob's bounding box
    if (this.mobManager && this.mobManager.overlapsAnyMob(px, py, pz)) {
      return;
    }

    if (selected === PROGRAMMABLE_BLOCK) {
      this.player.getLookDir(this._dir);
      const dx = this._dir.x;
      const dy = this._dir.y;
      const dz = this._dir.z;
      let outDir = '+x';
      if (Math.abs(dy) > 0.7) {
        outDir = dy > 0 ? '+y' : '-y';
      } else if (Math.abs(dx) >= Math.abs(dz)) {
        outDir = dx >= 0 ? '+x' : '-x';
      } else {
        outDir = dz >= 0 ? '+z' : '-z';
      }
      this.world.programmableConfigs.set(`${px},${py},${pz}`, {
        x: px,
        y: py,
        z: pz,
        mode: 'clock',
        intervalMs: 1000,
        gateType: 'OR',
        actionType: 'redstone',
        timerAccum: 0,
        outputOn: false,
        outDir
      });
    }

    if (this.world.setBlock(px, py, pz, selected)) {
      this.hud.addItem(selected, -1);
      this.player.swing();
      if (this.onStateChange) this.onStateChange();
    }
  }
}
