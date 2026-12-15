import * as THREE from 'three';
import { World } from './world/World.js';
import { TorchManager } from './world/TorchManager.js';
import { SaveManager } from './world/SaveManager.js';
import { Player } from './player/Player.js';
import { BlockInteraction } from './player/BlockInteraction.js';
import { DayNightWeather } from './environment/DayNightWeather.js';
import { MobManager } from './entities/MobManager.js';
import { HUD } from './ui/HUD.js';
import { CraftingUI } from './ui/CraftingUI.js';
import { InventoryUI } from './ui/InventoryUI.js';
import { NpcTradeUI } from './ui/NpcTradeUI.js';
import { SettingsUI } from './ui/SettingsUI.js';
import { TouchControls, isMobileDevice } from './ui/TouchControls.js';
import { ITEM_TORCH } from './items/Items.js';
import { GameClient } from './network/GameClient.js';
import { AuthAndMapUI } from './network/AuthAndMapUI.js';
import { InGameAdminUI } from './network/InGameAdminUI.js';
import { TelepadMenuUI } from './ui/TelepadMenuUI.js';
import { ProgrammableBlockUI } from './ui/ProgrammableBlockUI.js';
import { WireConfigUI } from './ui/WireConfigUI.js';

/* ------------------------------------------------------------------ */
/*  Renderer / Scene / Camera                                         */
/* ------------------------------------------------------------------ */
const container = document.getElementById('app');

const isMobile = isMobileDevice();
if (typeof document !== 'undefined' && document.body) {
  document.body.classList.toggle('is-mobile', isMobile);
}

const renderer = new THREE.WebGLRenderer({
  antialias: !isMobile,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(
  isMobile
    ? Math.min(window.devicePixelRatio || 1, 1.35)
    : Math.min(window.devicePixelRatio || 1, 2)
);
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.outputColorSpace = THREE.SRGBColorSpace;
container.appendChild(renderer.domElement);

const scene = new THREE.Scene();

const camera = new THREE.PerspectiveCamera(
  75,
  window.innerWidth / window.innerHeight,
  0.08,
  700
);
camera.rotation.order = 'YXZ';
scene.add(camera); // Required so first-person held tool/torch/food attached to camera renders

/* ------------------------------------------------------------------ */
/*  Game objects                                                      */
/* ------------------------------------------------------------------ */
const world = new World(scene);
const torchManager = new TorchManager(world, scene);
const player = new Player(world, camera, scene);

const spawnX = 24, spawnZ = 24;
const groundY = world.getSurfaceHeight(spawnX, spawnZ);
player.setSpawn(spawnX + 0.5, groundY + 1.4, spawnZ + 0.5);

const hud = new HUD(world.atlas.canvas);
hud.onSelectSlot = (item) => player.setHeldItem(item);
player.setHeldItem(hud.getSelectedItem());

const environment = new DayNightWeather(scene, world);
const saveManager = new SaveManager({ world, player, hud, environment, torchManager });

/* DOM controls */
const overlay = document.getElementById('overlay');
const playBtn = document.getElementById('play-btn');
const newWorldBtn = document.getElementById('new-world-btn');
const respawnBtn = document.getElementById('respawn-btn');
const hudInvBtn = document.getElementById('hud-inv-btn');
const hudCraftBtn = document.getElementById('hud-craft-btn');
const hudActionsMenuBtn = document.getElementById('hud-actions-menu-btn');
const interactPromptEl = document.getElementById('interact-prompt');
const hudSaveBtn = document.getElementById('hud-save-btn');
const freezeTimeBtn = document.getElementById('freeze-time-btn');
const freezeWeatherBtn = document.getElementById('freeze-weather-btn');
const torchHandBtn = document.getElementById('torch-hand-btn');
const mainMenu = document.getElementById('main-menu');
const mainMenuBtn = document.getElementById('main-menu-btn');
const offlinePlayBtn = document.getElementById('offline-play-btn');
const mpAuthRoot = document.getElementById('mp-auth-root');
const resourceSyncWrap = document.getElementById('resource-sync-wrap');
const resourceSyncLabel = document.getElementById('resource-sync-label');
const resourceSyncFill = document.getElementById('resource-sync-fill');
const debugHud = document.getElementById('debug-hud');
const inGameAdminOverlay = document.getElementById('in-game-admin-overlay');

// Hide 3D world canvas until player enters a game from the Main Menu
container.style.display = 'none';
let worldLoopStarted = false;

let isResetting = false;
let autoSaveTimer = 15;
let wasInWater = false;
let waterRippleCooldown = 0;

function updateOverlayButtons() {
  const hasSave = saveManager.hasSave();
  playBtn.textContent = hasSave ? 'CONTINUE' : 'CLICK TO PLAY';
  newWorldBtn.classList.toggle('hidden', !hasSave);
}

function saveGame(showToast = false) {
  if (player.dead || isResetting) return;
  // In multiplayer, NEVER save to browser localStorage — always save to server
  if (world.streamingMode || (typeof gameClient !== 'undefined' && gameClient.connected)) {
    if (typeof gameClient !== 'undefined') {
      gameClient.saveToServer(showToast);
    }
    return;
  }
  if (saveManager.save()) {
    updateOverlayButtons();
    if (showToast) hud.showToast('Game Saved!', 1.8);
  }
}

function requireAdminOrOffline(actionName) {
  if (gameClient.connected && !gameClient.isAdminOrOwner()) {
    hud.showToast(`${actionName}: Admin or Owner role required`, 1.8);
    return false;
  }
  return true;
}

function toggleTimeFreeze() {
  if (!requireAdminOrOffline('Time Freeze')) return;
  const frozen = environment.toggleTimeFreeze();
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  hud.showToast(frozen ? 'Time Frozen' : 'Time Unfrozen', 1.4);
  if (typeof gameClient !== 'undefined') gameClient.sendEnvUpdate();
  saveGame(false);
}

function toggleWeatherFreeze() {
  if (!requireAdminOrOffline('Weather Freeze')) return;
  const frozen = environment.toggleWeatherFreeze();
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  hud.showToast(frozen ? 'Weather Frozen' : 'Weather Unfrozen', 1.4);
  if (typeof gameClient !== 'undefined') gameClient.sendEnvUpdate();
  saveGame(false);
}

if (saveManager.hasSave() && saveManager.load()) {
  updateOverlayButtons();
} else {
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  updateOverlayButtons();
}

const mobManager = new MobManager(world, scene, player, hud, camera, environment);
mobManager.onItemPickup = () => {
  if (craftingUI.isOpen) craftingUI.refresh();
  if (inventoryUI.isOpen) inventoryUI.refresh();
  saveGame(false);
};

const _dropLookDir = new THREE.Vector3();
function dropItemToWorld(item, count = 1) {
  if (item === null || item === undefined || count <= 0) return false;
  if (hud.isInfiniteItem(item)) {
    hud.showToast('Starter tools cannot be dropped', 1.4);
    return false;
  }
  const available = hud.getItemCount(item);
  const actualCount = Math.min(count, available);
  if (actualCount <= 0) return false;

  hud.addItem(item, -actualCount);
  player.getLookDir(_dropLookDir);
  const sx = player.position.x + _dropLookDir.x * 1.25;
  const sy = player.position.y + 1.2;
  const sz = player.position.z + _dropLookDir.z * 1.25;
  mobManager.spawnDrop(item, actualCount, sx, sy, sz, {
    vx: _dropLookDir.x * 4.2,
    vy: 2.8,
    vz: _dropLookDir.z * 4.2,
    pickupDelay: 1.1
  });
  if (craftingUI.isOpen) craftingUI.refresh();
  if (inventoryUI.isOpen) inventoryUI.refresh();
  saveGame(false);
  return true;
}

const interaction = new BlockInteraction({
  world,
  player,
  camera,
  scene,
  hud,
  mobManager,
  torchManager,
  onStateChange: () => {
    if (craftingUI.isOpen) craftingUI.refresh();
    if (inventoryUI.isOpen) inventoryUI.refresh();
    saveGame(false);
  }
});
mobManager.setParticles(interaction.particles);

const npcTradeUI = new NpcTradeUI({
  hud,
  onTrade: (npc, offer) => {
    if (gameClient.connected && npc.netId) {
      gameClient.sendNpcTrade(npc.netId, offer.id);
    }
    saveGame(false);
  }
});

const programmableUI = new ProgrammableBlockUI({
  world,
  gameClient,
  hud,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting) {
      requestLock();
    }
  }
});

const wireConfigUI = new WireConfigUI({
  world,
  gameClient,
  hud,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting) {
      requestLock();
    }
  }
});

interaction.onOpenProgrammable = (x, y, z) => programmableUI.open(x, y, z);
interaction.onOpenWireConfig = (x, y, z) => wireConfigUI.open(x, y, z);

world.onTntIgnite = (x, y, z) => {
  resources.playTntFuseSound(0.6);
  if (gameClient.connected) gameClient.sendTntIgnite(x, y, z);
};

world.onWireAxisChange = (x, y, z, axis) => {
  if (gameClient.connected) gameClient.sendWireAxis(x, y, z, axis);
};

world.onTntFuseTick = (tx, ty, tz) => {
  interaction.particles.spawn(tx + 0.5, ty + 1.05, tz + 0.5, 0xffaa33, 3, 0.2, 0.55, 0.45);
  interaction.particles.spawn(tx + 0.5, ty + 1.1, tz + 0.5, 0x333333, 2, 0.15, 0.4, 0.5);
};

world.onExplosion = (ex, ey, ez, radius) => {
  resources.playExplosionSound(0.95);
  interaction.particles.spawn(ex + 0.5, ey + 0.5, ez + 0.5, 0xfff4b8, 22, 0.9, 1.5, 0.6);
  interaction.particles.spawn(ex + 0.5, ey + 0.5, ez + 0.5, 0xff6611, 32, 1.2, 1.9, 0.85);
  interaction.particles.spawn(ex + 0.5, ey + 0.7, ez + 0.5, 0x262626, 26, 1.3, 1.4, 1.1);
  interaction.particles.spawn(ex + 0.5, ey + 0.5, ez + 0.5, 0x828288, 18, 1.4, 1.8, 0.95);
  const dx = player.position.x - (ex + 0.5);
  const dy = player.position.y - (ey + 0.5);
  const dz = player.position.z - (ez + 0.5);
  const dist = Math.hypot(dx, dy, dz);
  if (dist < radius + 1.5 && !player.dead) {
    const falloff = Math.max(0.2, 1 - dist / (radius + 1.5));
    const dmg = Math.round(12 * falloff);
    if (dmg > 0) player.takeDamage(dmg, new THREE.Vector3(dx, 0.6, dz).normalize().multiplyScalar(1.6 * falloff));
  }
};

const overlayControlsBtn = document.getElementById('overlay-controls-btn');
const controlsSubpanel = document.getElementById('controls-subpanel');
if (overlayControlsBtn && controlsSubpanel) {
  overlayControlsBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    controlsSubpanel.classList.toggle('open');
  });
}

const craftingUI = new CraftingUI({
  hud,
  atlasCanvas: world.atlas.canvas,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      if (inventoryUI.isOpen) inventoryUI.close();
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting && !inventoryUI.isOpen) {
      requestLock();
    }
  },
  onCraft: () => {
    if (inventoryUI.isOpen) inventoryUI.refresh();
    saveGame(false);
  }
});

const inventoryUI = new InventoryUI({
  hud,
  atlasCanvas: world.atlas.canvas,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      if (craftingUI.isOpen) craftingUI.close();
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting && !craftingUI.isOpen) {
      requestLock();
    }
  },
  onInventorySwap: () => {
    saveGame(false);
  },
  onDropItem: (item, count) => {
    dropItemToWorld(item, count);
  }
});

const telepadMenuUI = new TelepadMenuUI({
  world,
  hud,
  getPlayerId: () => interaction.playerId || 'local',
  getKnownPlayers: () => {
    const list = [];
    if (gameClient?.remotePlayers) {
      for (const [id, rp] of gameClient.remotePlayers.entries()) {
        list.push({ id, name: rp.displayName || id });
      }
    }
    return list;
  },
  onTeleport: (bed) => {
    if (!bed) return;
    if (world.streamingMode && gameClient?.connected && typeof gameClient.requestChunksAround === 'function') {
      gameClient.requestChunksAround(bed.spawnX, bed.spawnZ);
    } else if (world.streamingMode && typeof world.ensureTerrainAround === 'function') {
      world.ensureTerrainAround(bed.spawnX, bed.spawnZ, 2);
    }
    player.position.set(bed.spawnX, bed.spawnY, bed.spawnZ);
    player.velocity.set(0, 0, 0);
    player.onGround = false;
    hud.showToast(`Teleported to "${bed.name}"`, 2.0);
  },
  onUpdateBed: (bed) => {
    if (gameClient?.connected && typeof gameClient.sendBedUpsert === 'function') {
      gameClient.sendBedUpsert(bed);
    }
    saveGame(false);
  },
  onOpenChange: (isOpen) => {
    if (isOpen) {
      if (craftingUI.isOpen) craftingUI.close();
      if (inventoryUI.isOpen) inventoryUI.close();
      if (npcTradeUI.isOpen) npcTradeUI.close();
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting && !craftingUI.isOpen && !inventoryUI.isOpen && !npcTradeUI.isOpen) {
      requestLock();
    }
  }
});

interaction.onOpenCraftingTable = () => {
  if (!player.dead && !inventoryUI.isOpen && !npcTradeUI.isOpen && !telepadMenuUI.isOpen) {
    craftingUI.open(true);
  }
};

/* ------------------------------------------------------------------ */
/*  Clean New Game reset (clears localStorage + all world state)      */
/* ------------------------------------------------------------------ */
function startNewGame() {
  isResetting = true;
  saveManager.clear();
  clearMoveInput();
  craftingUI.close();
  inventoryUI.close();

  const newSeed = Math.floor(Math.random() * 100000) + 1;
  world.reset(newSeed);
  torchManager.clearAll();

  const newGroundY = world.getSurfaceHeight(spawnX, spawnZ);
  player.resetForNewGame(spawnX + 0.5, newGroundY + 1.4, spawnZ + 0.5);

  environment.reset();
  mobManager.reset();
  hud.resetToStarterKit();
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  interaction.reset();

  autoSaveTimer = 15;
  updateOverlayButtons();
  isResetting = false;

  hud.showToast('Started New Game!', 2.0);
  requestLock();
}

/* ------------------------------------------------------------------ */
/*  Input                                                             */
/* ------------------------------------------------------------------ */
const input = {
  forward: false,
  back: false,
  left: false,
  right: false,
  moveX: 0,
  moveY: 0,
  jump: false,
  sprint: false,
  ascend: false,
  descend: false,
  swimUp: false,
  swimDown: false
};

function clearMoveInput() {
  input.forward = false;
  input.back = false;
  input.left = false;
  input.right = false;
  input.moveX = 0;
  input.moveY = 0;
  input.jump = false;
  input.sprint = false;
  input.ascend = false;
  input.descend = false;
  input.swimUp = false;
  input.swimDown = false;
}

/* ------------------------------------------------------------------ */
/*  Player health / respawn hooks                                     */
/* ------------------------------------------------------------------ */
const touchControls = new TouchControls({
  input,
  player,
  interaction,
  onToggleCraft: () => {
    if (!player.dead && !npcTradeUI.isOpen) craftingUI.toggle();
  },
  onInteractNpc: () => {
    if (player.dead || craftingUI.isOpen || npcTradeUI.isOpen) return;
    const npc = mobManager.getNearestNpc(4.5);
    if (npc) {
      interaction.setLeftDown(false);
      clearMoveInput();
      npcTradeUI.open(npc);
    }
  },
  onToggleMenu: () => {
    if (player.dead) return;
    interaction.setLeftDown(false);
    clearMoveInput();
    overlay.classList.toggle('hidden');
  },
  onToggleCamera: () => {
    if (!player.dead) {
      const third = player.toggleThirdPerson();
      hud.showToast(third ? 'Third-person view' : 'First-person view', 1.4);
    }
  },
  onToggleTorch: () => {
    if (!player.dead) toggleLeftHandTorch();
  }
});

function requestLock() {
  if (isMobileDevice()) {
    overlay.classList.add('hidden');
    void touchControls.requestFullscreenAndLandscape();
    return;
  }
  if (document.pointerLockElement !== renderer.domElement) {
    renderer.domElement.requestPointerLock();
  }
}

player.onDamage = (_amount, hp, maxHp) => {
  hud.updateHealth(hp, maxHp);
  hud.triggerDamageFlash();
  saveGame(false);
};

player.onHeal = (_amount, hp, maxHp) => {
  hud.updateHealth(hp, maxHp);
  hud.triggerHealFlash();
  saveGame(false);
};

player.onDeath = () => {
  interaction.setLeftDown(false);
  craftingUI.close();
  hud.setDead(true);
  overlay.classList.add('hidden');
  if (document.pointerLockElement) {
    document.exitPointerLock();
  }
  if (gameClient.connected) {
    gameClient.sendPlayerState();
  }
};

player.onRespawn = (hp, maxHp) => {
  hud.updateHealth(hp, maxHp);
  hud.setDead(false);
  if (gameClient.connected) {
    gameClient.sendPlayerState();
  }
  saveGame(false);
};

async function handleRespawn() {
  if (!player.dead) return;
  if (gameClient.connected) {
    await gameClient.streamChunksAtPosition(player.spawnPoint.x, player.spawnPoint.y, player.spawnPoint.z);
  }
  player.respawn();
  requestLock();
}

// Input handlers below use the `input` state declared above.

playBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  requestLock();
});

newWorldBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  startNewGame();
});

respawnBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  handleRespawn();
});

if (hudInvBtn) {
  hudInvBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!player.dead) inventoryUI.toggle();
  });
}

hudCraftBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!player.dead) craftingUI.toggle();
});

if (hudActionsMenuBtn) {
  hudActionsMenuBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!player.dead) {
      if (telepadMenuUI.isOpen && telepadMenuUI.mode === 'actions') telepadMenuUI.close();
      else telepadMenuUI.openActions();
    }
  });
}

hudSaveBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  saveGame(true);
});

freezeTimeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleTimeFreeze();
});

freezeWeatherBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleWeatherFreeze();
});

function toggleLeftHandTorch() {
  const active = player.toggleLeftHandTorch();
  torchHandBtn.textContent = `[L] Torch: ${active ? 'ON' : 'OFF'}`;
  torchHandBtn.classList.toggle('frozen', active);
  hud.showToast(active ? 'Left-Hand Torch Equipped' : 'Left-Hand Torch Unequipped', 1.4);
}

torchHandBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleLeftHandTorch();
});

function enterWorld() {
  mainMenu.classList.add('hidden');
  container.style.display = 'block';
  if (!worldLoopStarted) {
    worldLoopStarted = true;
    clock.getDelta();
    renderer.setAnimationLoop(animate);
  }
  requestLock();
}

const gameClient = new GameClient({ scene, world, player, environment, hud, mobManager, torchManager });
gameClient.interaction = interaction;
interaction.gameClient = gameClient;
const settingsUI = new SettingsUI({ gameClient, resources: gameClient.resources, hud });
document.getElementById('main-settings-btn')?.addEventListener('click', () => settingsUI.open());
document.getElementById('overlay-settings-btn')?.addEventListener('click', () => settingsUI.open());
gameClient.resources.onProgress = ({ loaded, total, currentFile, done, downloadedCount }) => {
  if (!resourceSyncWrap || !resourceSyncLabel || !resourceSyncFill) return;
  const pct = total > 0 ? Math.round((loaded / total) * 100) : 100;
  resourceSyncFill.style.width = `${pct}%`;
  if (done) {
    resourceSyncLabel.textContent =
      downloadedCount > 0
        ? `Resources synced (${downloadedCount} downloaded, ${total} ready)`
        : `Resources ready (${total} loaded from local cache)`;
  } else {
    resourceSyncLabel.textContent = `Syncing resources (${loaded}/${total}): ${currentFile}`;
  }
};
mobManager.onMobSound = (soundId, x, y, z, vol) => {
  const maxDur = soundId === 'footstep' ? 0.35 : 1.6;
  void gameClient.resources.play3D(soundId, x, y, z, vol, maxDur);
};
const inGameAdminUI = new InGameAdminUI({
  root: inGameAdminOverlay,
  player,
  hud,
  gameClient,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !craftingUI.isOpen && !inventoryUI.isOpen) {
      requestLock();
    }
  }
});

const authAndMapUI = new AuthAndMapUI({
  container: mpAuthRoot,
  gameClient,
  player,
  onEnterMap: () => {
    enterWorld();
  }
});

gameClient.onServerPaused = (message) => {
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.classList.add('hidden');
  inGameAdminUI.close();
  container.style.display = 'none';
  mainMenu.classList.remove('hidden');
  if (gameClient.worldInfo) gameClient.worldInfo.paused = true;
  authAndMapUI.showLobby();
  authAndMapUI.setError(message || 'Server paused by Admin. All progress saved.');
};

offlinePlayBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  enterWorld();
});

window.addEventListener('beforeunload', () => {
  gameClient.disconnectWs();
});

mainMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  saveGame(false);
  worldLoopStarted = false;
  renderer.setAnimationLoop(null);
  interaction.setLeftDown(false);
  clearMoveInput();
  craftingUI.close();
  inventoryUI.close();
  npcTradeUI.close();
  inGameAdminUI.close();
  touchControls.setVisible(false);
  gameClient.disconnectWs();
  gameClient.resources.stopAmbience();
  mobManager.reset();
  torchManager.clearAll();
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.classList.add('hidden');
  container.style.display = 'none';
  mainMenu.classList.remove('hidden');
  if (gameClient.token) {
    void gameClient.fetchMe().then(() => authAndMapUI.refresh());
  }
});

renderer.domElement.addEventListener('click', () => {
  if (player.dead || craftingUI.isOpen || inventoryUI.isOpen || npcTradeUI.isOpen || telepadMenuUI.isOpen || programmableUI.isOpen || wireConfigUI.isOpen || inGameAdminUI.isOpen) return;
  if (!document.pointerLockElement) requestLock();
});

document.addEventListener('pointerlockchange', () => {
  if (isMobileDevice()) return;
  const locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    overlay.classList.add('hidden');
    if (controlsSubpanel) controlsSubpanel.classList.remove('open');
  } else {
    interaction.setLeftDown(false);
    clearMoveInput();
    // Only show pause/escape menu when pointer lock was released while browser still has focus (e.g. Escape key)
    if (
      document.hasFocus() &&
      worldLoopStarted &&
      !player.dead &&
      !craftingUI.isOpen &&
      !inventoryUI.isOpen &&
      !npcTradeUI.isOpen &&
      !telepadMenuUI.isOpen &&
      !programmableUI.isOpen &&
      !wireConfigUI.isOpen &&
      !inGameAdminUI.isOpen
    ) {
      overlay.classList.remove('hidden');
    }
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement || player.dead || craftingUI.isOpen || inventoryUI.isOpen || npcTradeUI.isOpen || telepadMenuUI.isOpen || programmableUI.isOpen || wireConfigUI.isOpen || inGameAdminUI.isOpen) return;
  const sens = 0.0022;
  player.cameraYaw -= e.movementX * sens;
  player.cameraPitch -= e.movementY * sens;
  const lim = Math.PI / 2 - 0.02;
  player.cameraPitch = Math.max(-lim, Math.min(lim, player.cameraPitch));
  if (!player.thirdPerson) {
    player.yaw = player.cameraYaw;
    player.pitch = player.cameraPitch;
  }
});

window.addEventListener('mousedown', (e) => {
  if (isMobileDevice() || player.dead || craftingUI.isOpen || inventoryUI.isOpen || npcTradeUI.isOpen || telepadMenuUI.isOpen || programmableUI.isOpen || wireConfigUI.isOpen || inGameAdminUI.isOpen) return;
  if (
    e.target.closest('#overlay') ||
    e.target.closest('#hotbar') ||
    e.target.closest('#hud-actions') ||
    e.target.closest('#death-overlay') ||
    e.target.closest('#crafting-overlay') ||
    e.target.closest('#inventory-overlay') ||
    e.target.closest('#touch-controls')
  ) return;
  if (e.button === 0) interaction.setLeftDown(true);
  if (e.button === 2) interaction.requestPlace();
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) interaction.setLeftDown(false);
});

window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('wheel', (e) => {
  if (player.dead || craftingUI.isOpen || inventoryUI.isOpen) return;
  if (e.deltaY > 0) hud.cycleSlot(1);
  else if (e.deltaY < 0) hud.cycleSlot(-1);
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (e.code === 'F8' && worldLoopStarted && !player.dead && !craftingUI.isOpen && !inventoryUI.isOpen) {
    e.preventDefault();
    inGameAdminUI.toggle();
    return;
  }

  if (inGameAdminUI.isOpen) {
    if (e.code === 'Escape') inGameAdminUI.close();
    return;
  }

  if (e.code === 'F5') {
    e.preventDefault();
    saveGame(true);
    return;
  }

  if (player.dead) {
    if (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter') {
      handleRespawn();
    }
    return;
  }

  if (telepadMenuUI.isOpen) {
    if (telepadMenuUI.handleKeyDown(e)) return;
    return;
  }

  if (programmableUI.isOpen) {
    if (e.code === 'Escape') programmableUI.close();
    return;
  }

  if (wireConfigUI.isOpen) {
    if (e.code === 'Escape') wireConfigUI.close();
    return;
  }

  if (e.code === 'KeyE') {
    e.preventDefault();
    if (player.inWater && !npcTradeUI.isOpen && !craftingUI.isOpen && !inventoryUI.isOpen) {
      input.swimDown = true;
      return;
    }
    if (npcTradeUI.isOpen) {
      npcTradeUI.close();
      if (!player.dead && !isResetting) requestLock();
    } else if (!craftingUI.isOpen && !inventoryUI.isOpen) {
      if (interaction.isTargetingCraftingTable()) {
        craftingUI.open(true);
        return;
      }
      if (interaction.interactSpecialAtTarget()) {
        return;
      }
      const bed = interaction.getBedUnderOrTargeted();
      if (bed) {
        if (interaction.canUseBed(bed)) {
          telepadMenuUI.openTelepad(bed);
        } else {
          hud.showToast(`Only owners of "${bed.name}" can use this telepad!`, 2.0);
        }
        return;
      }
      if (interaction.toggleDoorOpenAtTarget()) {
        return;
      }
      const npc = mobManager.getNearestNpc(4.5);
      if (npc) {
        interaction.setLeftDown(false);
        clearMoveInput();
        npcTradeUI.open(npc);
      }
    }
    return;
  }

  if (e.code === 'KeyM' && !craftingUI.isOpen && !inventoryUI.isOpen && !npcTradeUI.isOpen) {
    if (!worldLoopStarted) return;
    e.preventDefault();
    if (telepadMenuUI.isOpen) telepadMenuUI.close();
    else telepadMenuUI.openActions();
    return;
  }

  if (e.code === 'KeyR' && !craftingUI.isOpen && !inventoryUI.isOpen && !npcTradeUI.isOpen) {
    if (interaction.toggleDoorLockAtTarget()) {
      e.preventDefault();
      return;
    }
  }

  if (npcTradeUI.isOpen) {
    if (e.code === 'Escape') {
      npcTradeUI.close();
      if (!player.dead && !isResetting) requestLock();
    }
    return;
  }

  if (e.code === 'KeyI' || e.code === 'Tab') {
    if (!worldLoopStarted) return;
    e.preventDefault();
    inventoryUI.toggle();
    return;
  }

  if (e.code === 'KeyC') {
    e.preventDefault();
    craftingUI.toggle();
    return;
  }

  if (inventoryUI.isOpen) {
    if (e.code === 'Escape') {
      inventoryUI.close();
    }
    return;
  }

  if (craftingUI.isOpen) {
    if (e.code === 'Escape') {
      craftingUI.close();
    }
    return;
  }

  switch (e.code) {
    case 'KeyW': input.forward = true; break;
    case 'KeyS': input.back = true; break;
    case 'KeyA': input.left = true; break;
    case 'KeyD': input.right = true; break;
    case 'Space': input.jump = true; e.preventDefault(); break;
    case 'ShiftLeft':
    case 'ShiftRight': input.sprint = true; break;
    case 'ArrowUp': input.ascend = true; e.preventDefault(); break;
    case 'ArrowDown': input.descend = true; e.preventDefault(); break;
    case 'KeyQ': input.swimUp = true; break;
    case 'KeyX': dropItemToWorld(hud.getSelectedItem(), 1); break;
    case 'KeyF': interaction.requestEat(); break;
    case 'KeyG': toggleTimeFreeze(); break;
    case 'KeyH': toggleWeatherFreeze(); break;
    case 'KeyL': toggleLeftHandTorch(); break;
    case 'KeyV': player.toggleView(); break;
    case 'KeyT':
      if (requireAdminOrOffline('Time Skip')) {
        environment.fastForward();
        gameClient.sendEnvUpdate();
      }
      break;
    case 'KeyY':
      if (requireAdminOrOffline('Weather Cycle')) {
        environment.cycleWeather();
        gameClient.sendEnvUpdate();
      }
      break;
    case 'Digit1': hud.selectSlot(0); break;
    case 'Digit2': hud.selectSlot(1); break;
    case 'Digit3': hud.selectSlot(2); break;
    case 'Digit4': hud.selectSlot(3); break;
    case 'Digit5': hud.selectSlot(4); break;
    case 'Digit6': hud.selectSlot(5); break;
    case 'Digit7': hud.selectSlot(6); break;
    case 'Digit8': hud.selectSlot(7); break;
    case 'Digit9': hud.selectSlot(8); break;
    case 'Digit0': hud.selectSlot(9); break;
    default: break;
  }
});

window.addEventListener('keyup', (e) => {
  switch (e.code) {
    case 'KeyW': input.forward = false; break;
    case 'KeyS': input.back = false; break;
    case 'KeyA': input.left = false; break;
    case 'KeyD': input.right = false; break;
    case 'Space': input.jump = false; break;
    case 'ShiftLeft':
    case 'ShiftRight': input.sprint = false; break;
    case 'ArrowUp': input.ascend = false; break;
    case 'ArrowDown': input.descend = false; break;
    case 'KeyQ': input.swimUp = false; break;
    case 'KeyE': input.swimDown = false; break;
    default: break;
  }
});

window.addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

window.addEventListener('beforeunload', () => {
  if (!isResetting) saveGame(false);
});

/* ------------------------------------------------------------------ */
/*  Game loop                                                         */
/* ------------------------------------------------------------------ */
const clock = new THREE.Clock();
const _audioLookDir = new THREE.Vector3();
let playerStepTimer = 0;
let fpsFrames = 0;
let fpsAccum = 0;
let currentFps = 60;

function animate() {
  if (!worldLoopStarted) return;
  const rawDt = clock.getDelta();
  let dt = rawDt;
  if (dt > 0.05) dt = 0.05;

  fpsFrames++;
  fpsAccum += rawDt;
  if (fpsAccum >= 0.5) {
    currentFps = Math.round(fpsFrames / fpsAccum);
    fpsFrames = 0;
    fpsAccum = 0;
  }

  if (debugHud) {
    const pingText = gameClient.connected
      ? gameClient.pingMs !== null
        ? `${gameClient.pingMs} ms`
        : '...'
      : 'Offline';
    debugHud.innerHTML =
      `XYZ: ${player.position.x.toFixed(1)} / ${player.position.y.toFixed(1)} / ${player.position.z.toFixed(1)}` +
      `<br />FPS: ${currentFps} &middot; Ping: ${pingText}`;
  }

  player.update(dt, input);
  player.updateCamera();
  gameClient.update(dt);

  // 3D audio listener + local player walking footsteps + client-side ambient/music
  player.getLookDir(_audioLookDir);
  gameClient.resources.updateListener(camera.position, _audioLookDir);
  gameClient.resources.updateAmbience(dt, environment.isNight());
  if (player.moving && player.onGround && !player.godMode && !player.dead) {
    playerStepTimer -= dt;
    if (playerStepTimer <= 0) {
      playerStepTimer = input.sprint ? 0.28 : 0.4;
      void gameClient.resources.play3D(
        'footstep',
        player.position.x,
        player.position.y,
        player.position.z,
        0.32,
        0.35
      );
    }
  } else {
    playerStepTimer = 0;
  }

  interaction.update(dt);
  mobManager.update(dt);
  world.update(dt);
  world.updateLOD(player.position.x, player.position.z, player.position.y);
  environment.update(dt, player.position);
  world.syncGrassEnvironment(environment.sunLight, environment.rainAmount);

  if (waterRippleCooldown > 0) waterRippleCooldown -= dt;
  if (player.inWater && (!wasInWater || (player.moving && waterRippleCooldown <= 0))) {
    world.triggerWaterRipple(player.position.x, player.position.z);
    waterRippleCooldown = 0.55;
  }
  wasInWater = player.inWater;

  const nearestNpc = mobManager.getNearestNpc(4.5);
  const modalOpen =
    player.dead ||
    craftingUI.isOpen ||
    inventoryUI.isOpen ||
    npcTradeUI.isOpen ||
    telepadMenuUI.isOpen ||
    programmableUI.isOpen ||
    wireConfigUI.isOpen ||
    inGameAdminUI.isOpen ||
    !overlay.classList.contains('hidden');

  if (interactPromptEl) {
    const prompt = modalOpen ? null : interaction.getInteractionPrompt(nearestNpc);
    if (prompt && prompt.lines.length > 0) {
      let html = '';
      if (prompt.badge) {
        html += `<span class="prompt-badge ${prompt.badgeClass}">${prompt.badge}</span>`;
      }
      html += prompt.lines.map((l) => `<div>${l}</div>`).join('');
      interactPromptEl.innerHTML = html;
      interactPromptEl.classList.remove('hidden');
    } else {
      interactPromptEl.classList.add('hidden');
    }
  }

  const touchActive = worldLoopStarted && !modalOpen;
  touchControls.setVisible(touchActive, Boolean(nearestNpc));

  const holdingTorch =
    player.leftHandTorch ||
    (hud.getSelectedItem() === ITEM_TORCH && hud.hasItem(ITEM_TORCH));
  torchManager.update(dt, player.position, holdingTorch, player.dead, gameClient.getRemoteTorchHolders());

  hud.update(
    dt,
    environment.time,
    environment.getWeatherName(),
    environment.timeFrozen,
    environment.weatherFrozen
  );

  autoSaveTimer -= dt;
  if (autoSaveTimer <= 0) {
    autoSaveTimer = 15;
    saveGame(false);
  }

  renderer.render(scene, camera);
}

// Render loop starts only after leaving Main Menu via enterWorld()

/* Expose for quick debugging in the console */
window.__game = {
  scene,
  camera,
  renderer,
  world,
  torchManager,
  player,
  environment,
  hud,
  interaction,
  mobManager,
  craftingUI,
  saveManager,
  startNewGame
};
