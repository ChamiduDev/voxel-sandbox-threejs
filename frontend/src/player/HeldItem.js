import * as THREE from 'three';
import { BLOCK_DEFS, CRAFTING_TABLE, BED_BODY } from '../world/World.js';
import { createFoodTexture } from '../world/Textures.js';
import {
  TOOL_PICKAXE,
  TOOL_HOE,
  TOOL_STONE_PICKAXE,
  TOOL_STONE_HOE,
  ITEM_STICK,
  ITEM_TORCH,
  ITEM_DOOR,
  ITEM_CRAFTING_TABLE,
  ITEM_BED,
  isFood,
  isTool
} from '../items/Items.js';

export { TOOL_PICKAXE, TOOL_HOE, TOOL_STONE_PICKAXE, TOOL_STONE_HOE };

/**
 * Shared procedural 3D mesh factory for tools, torches, materials, food items, and blocks.
 * Reused by both local HeldItem (1st/3rd person) and remote player rendering.
 */
export class ItemMeshBuilder {
  constructor(world) {
    this.world = world;
    this.woodMat = new THREE.MeshLambertMaterial({ color: 0x7c5229 });
    this.woodHeadMat = new THREE.MeshLambertMaterial({ color: 0xb4804a });
    this.woodHeadDarkMat = new THREE.MeshLambertMaterial({ color: 0x875c30 });
    this.stoneMat = new THREE.MeshLambertMaterial({ color: 0x9aa0a6 });
    this.stoneDarkMat = new THREE.MeshLambertMaterial({ color: 0x676d73 });
    this.flameMat = new THREE.MeshBasicMaterial({ color: 0xffb12b });
    this.flameCoreMat = new THREE.MeshBasicMaterial({ color: 0xfff5bd });
    this.foodGeo = new THREE.BoxGeometry(0.28, 0.28, 0.045);
    this.foodMaterials = new Map();
  }

  buildPickaxeMesh(isStone) {
    const g = new THREE.Group();
    const mainMat = isStone ? this.stoneMat : this.woodHeadMat;
    const darkMat = isStone ? this.stoneDarkMat : this.woodHeadDarkMat;

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.52, 0.055), this.woodMat);
    handle.position.set(0, 0.18, 0);
    g.add(handle);

    const center = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.085, 0.085), darkMat);
    center.position.set(0, 0.42, 0);
    g.add(center);

    const front1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.18), mainMat);
    front1.position.set(0, 0.42, -0.12);
    g.add(front1);

    const frontTip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.12), mainMat);
    frontTip.position.set(0, 0.37, -0.23);
    frontTip.rotation.x = 0.45;
    g.add(frontTip);

    const back1 = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.16), mainMat);
    back1.position.set(0, 0.42, 0.11);
    g.add(back1);

    const backTip = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.06, 0.10), darkMat);
    backTip.position.set(0, 0.38, 0.21);
    backTip.rotation.x = -0.42;
    g.add(backTip);

    return g;
  }

  buildHoeMesh(isStone) {
    const g = new THREE.Group();
    const mainMat = isStone ? this.stoneMat : this.woodHeadMat;
    const darkMat = isStone ? this.stoneDarkMat : this.woodHeadDarkMat;

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.54, 0.055), this.woodMat);
    handle.position.set(0, 0.19, 0);
    g.add(handle);

    const collar = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), darkMat);
    collar.position.set(0, 0.44, 0);
    g.add(collar);

    const blade = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.07, 0.22), mainMat);
    blade.position.set(0, 0.44, -0.13);
    g.add(blade);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.12, 0.06), darkMat);
    tip.position.set(0, 0.36, -0.21);
    g.add(tip);

    return g;
  }

  buildTorchMesh() {
    const g = new THREE.Group();

    const shaft = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.42, 0.075), this.woodMat);
    shaft.position.set(0, 0.16, 0);
    g.add(shaft);

    const tip = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.095, 0.095), this.flameMat);
    tip.position.set(0, 0.39, 0);
    g.add(tip);

    const core = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.08, 0.06), this.flameCoreMat);
    core.position.set(0, 0.43, 0);
    g.add(core);

    return g;
  }

  buildStickMesh() {
    const stick = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.46, 0.055), this.woodMat);
    stick.position.set(0, 0.16, 0);
    return stick;
  }

  buildDoorMesh() {
    const g = new THREE.Group();
    const panel = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.4, 0.045), this.woodHeadMat);
    panel.position.set(0, 0.12, 0);
    g.add(panel);

    const handle = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.06, 0.07), this.woodHeadDarkMat);
    handle.position.set(0.06, 0.12, 0);
    g.add(handle);

    return g;
  }

  buildFoodMesh(foodId) {
    let mat = this.foodMaterials.get(foodId);
    if (!mat) {
      const tex = createFoodTexture(foodId);
      const faceMat = new THREE.MeshLambertMaterial({
        map: tex,
        transparent: false,
        alphaTest: 0.5,
        side: THREE.DoubleSide
      });
      const sideMat = new THREE.MeshLambertMaterial({
        transparent: true,
        opacity: 0
      });
      mat = [sideMat, sideMat, sideMat, sideMat, faceMat, faceMat];
      this.foodMaterials.set(foodId, mat);
    }
    return new THREE.Mesh(this.foodGeo, mat);
  }

  buildBlockMesh(blockType) {
    const geo = this.world.getGeometry(blockType);
    const mat = this.world.getMaterial(blockType);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.scale.setScalar(0.26);
    mesh.position.set(0, 0.08, -0.05);
    mesh.rotation.set(0.25, 0.55, 0.1);
    return mesh;
  }

  buildMesh(item) {
    if (item === TOOL_PICKAXE) return this.buildPickaxeMesh(false);
    if (item === TOOL_STONE_PICKAXE) return this.buildPickaxeMesh(true);
    if (item === TOOL_HOE) return this.buildHoeMesh(false);
    if (item === TOOL_STONE_HOE) return this.buildHoeMesh(true);
    if (item === ITEM_TORCH) return this.buildTorchMesh();
    if (item === ITEM_STICK) return this.buildStickMesh();
    if (item === ITEM_DOOR) return this.buildDoorMesh();
    if (item === ITEM_CRAFTING_TABLE) return this.buildBlockMesh(CRAFTING_TABLE);
    if (item === ITEM_BED) return this.buildBlockMesh(BED_BODY);
    if (isFood(item)) return this.buildFoodMesh(item);
    if (typeof item === 'number' && BLOCK_DEFS[item]) return this.buildBlockMesh(item);
    return null;
  }
}

export function applyThirdPersonItemPose(mesh, item) {
  if (!mesh) return;
  if (isTool(item) || item === ITEM_STICK) {
    // Negative X tilts +Y handle forward (-Z) out of the fist without clipping the forearm
    mesh.rotation.set(-0.95, 0, 0);
    mesh.position.set(0, -0.02, -0.02);
  } else if (item === ITEM_TORCH) {
    mesh.rotation.set(-0.45, 0, 0);
    mesh.position.set(0, -0.02, -0.02);
  } else if (item === ITEM_DOOR) {
    mesh.rotation.set(-0.25, 0.35, 0);
    mesh.position.set(0, 0.02, -0.08);
  } else if (isFood(item)) {
    mesh.rotation.set(-0.2, 0.45, 0.1);
    mesh.position.set(0, 0.02, -0.08);
  } else {
    // Blocks (0.26 scale -> half-extent 0.13): sit flush in front of the hand
    mesh.rotation.set(0.15, 0.55, 0.05);
    mesh.position.set(0, 0.0, -0.11);
  }
}

/**
 * Shared procedural 3D meshes for Pickaxes, Hoes, Torches, Food items, and Blocks,
 * mounted both on the player's third-person rightArmPivot and
 * on a first-person camera arm viewmodel.
 */
export class HeldItem {
  constructor(world, rightArmPivot, camera, armTexture, leftArmPivot = null) {
    this.world = world;
    this.camera = camera;
    this.currentItem = null;
    this.leftHandTorchEnabled = false;
    this.builder = new ItemMeshBuilder(world);

    /* ---------------- Third-person mount (attached to rightArmPivot) ---------------- */
    this.tpMount = new THREE.Group();
    this.tpMount.position.set(0.0, -0.54, -0.13);
    this.tpMount.rotation.set(0, 0, 0);
    rightArmPivot.add(this.tpMount);

    /* ---------------- First-person viewmodel (attached to camera) ---------------- */
    this.fpRoot = new THREE.Group();
    this.fpRoot.position.set(0.46, -0.44, -0.62);
    this.fpRoot.rotation.set(0.18, -0.28, 0.08);
    camera.add(this.fpRoot);

    this.fpSwingPivot = new THREE.Group();
    this.fpRoot.add(this.fpSwingPivot);

    const fpArmGeo = new THREE.BoxGeometry(0.18, 0.48, 0.18);
    const fpArmMat = new THREE.MeshLambertMaterial({ map: armTexture });
    this.fpArm = new THREE.Mesh(fpArmGeo, fpArmMat);
    this.fpArm.position.set(0.06, -0.16, 0.12);
    this.fpArm.rotation.set(-0.95, 0.12, -0.18);
    this.fpSwingPivot.add(this.fpArm);

    this.fpMount = new THREE.Group();
    this.fpMount.position.set(-0.04, 0.04, -0.12);
    this.fpSwingPivot.add(this.fpMount);

    /* ---------------- Left-hand (off-hand) Torch ---------------- */
    this.tpLeftTorch = this.builder.buildTorchMesh();
    this.tpLeftTorch.position.set(0.0, -0.54, -0.15);
    this.tpLeftTorch.rotation.set(-0.45, 0, 0);
    this.tpLeftTorch.visible = false;
    if (leftArmPivot) leftArmPivot.add(this.tpLeftTorch);

    this.fpLeftRoot = new THREE.Group();
    this.fpLeftRoot.position.set(-0.46, -0.44, -0.62);
    this.fpLeftRoot.rotation.set(0.18, 0.28, -0.08);
    this.fpLeftRoot.visible = false;
    camera.add(this.fpLeftRoot);

    const fpLeftArm = new THREE.Mesh(fpArmGeo, fpArmMat);
    fpLeftArm.position.set(-0.06, -0.16, 0.12);
    fpLeftArm.rotation.set(-0.95, -0.12, 0.18);
    this.fpLeftRoot.add(fpLeftArm);

    const fpLeftTorch = this.builder.buildTorchMesh();
    fpLeftTorch.position.set(0.04, 0.04, -0.12);
    this.fpLeftRoot.add(fpLeftTorch);

    /* Caches for 3D tool/torch/food/block meshes */
    this.tpMeshes = new Map();
    this.fpMeshes = new Map();

    this.setItem(TOOL_PICKAXE);
  }

  setLeftHandTorch(enabled) {
    this.leftHandTorchEnabled = Boolean(enabled);
    this.tpLeftTorch.visible = this.leftHandTorchEnabled;
  }

  getOrCreateMesh(cache, item) {
    if (cache.has(item)) return cache.get(item);
    const obj = this.builder.buildMesh(item);
    if (obj) cache.set(item, obj);
    return obj;
  }

  /* ------------------------------------------------------------------ */
  /*  Public API                                                        */
  /* ------------------------------------------------------------------ */
  setItem(item) {
    if (this.currentItem === item) return;
    this.currentItem = item;

    this.tpMount.clear();
    this.fpMount.clear();

    const isHandheldTool = isTool(item) || item === ITEM_STICK;

    const tpMesh = this.getOrCreateMesh(this.tpMeshes, item);
    if (tpMesh) {
      applyThirdPersonItemPose(tpMesh, item);
      this.tpMount.add(tpMesh);
    }

    const fpMesh = this.getOrCreateMesh(this.fpMeshes, item);
    if (fpMesh) {
      if (isHandheldTool) {
        fpMesh.rotation.set(0.18, 0.18, -0.1);
        fpMesh.position.set(0, -0.06, -0.02);
      } else if (item === ITEM_TORCH) {
        fpMesh.rotation.set(0.12, 0.1, -0.08);
        fpMesh.position.set(0.0, -0.04, -0.04);
      } else if (item === ITEM_DOOR) {
        fpMesh.rotation.set(0.1, 0.35, 0);
        fpMesh.position.set(0.0, 0.04, -0.08);
      } else if (isFood(item)) {
        fpMesh.rotation.set(-0.08, 0.42, 0.06);
        fpMesh.position.set(0.0, 0.08, -0.08);
      } else {
        fpMesh.position.set(0, 0.04, -0.08);
      }
      this.fpMount.add(fpMesh);
    }
  }

  update(dt, {
    thirdPerson,
    swingTimer,
    swingDuration,
    eatTimer,
    eatDuration,
    walkTime,
    moving,
    onGround,
    dead
  }) {
    this.fpLeftRoot.visible = this.leftHandTorchEnabled && !thirdPerson && !dead;
    this.tpLeftTorch.visible = this.leftHandTorchEnabled && thirdPerson && !dead;

    this.fpRoot.visible = !thirdPerson && !dead;
    if (!this.fpRoot.visible) return;

    const bobAmp = moving && onGround ? 0.028 : 0.006;
    const bobX = Math.cos(walkTime) * bobAmp;
    const bobY = Math.abs(Math.sin(walkTime)) * bobAmp * 1.4;
    if (this.fpLeftRoot.visible) {
      this.fpLeftRoot.position.set(-0.46 - bobX * 0.7, -0.44 - bobY * 0.7, -0.62);
    }

    let offsetX = bobX;
    let offsetY = -bobY;
    let offsetZ = 0;
    let rotX = 0;
    let rotY = 0;
    let rotZ = 0;

    if (eatTimer > 0) {
      const t = 1 - eatTimer / eatDuration;
      const lift = Math.sin(Math.min(1, t * 2.5) * (Math.PI / 2)) * (1 - Math.max(0, (t - 0.8) * 5));
      const munch = Math.sin(t * Math.PI * 6) * 0.045;
      offsetX -= lift * 0.24;
      offsetY += lift * 0.18 + munch;
      offsetZ += lift * 0.10;
      rotX += lift * 0.35 + munch * 2.4;
      rotY += lift * 0.55;
      rotZ += lift * 0.22;
    } else if (swingTimer > 0) {
      const t = 1 - swingTimer / swingDuration;
      const s = Math.sin(t * Math.PI);
      rotX = -s * 1.15;
      rotY = s * 0.45;
      rotZ = s * 0.35;
      offsetZ = -s * 0.14;
      offsetY -= s * 0.06;
    }

    this.fpSwingPivot.position.set(offsetX, offsetY, offsetZ);
    this.fpSwingPivot.rotation.set(rotX, rotY, rotZ);
  }
}
