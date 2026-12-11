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
import { ITEM_TORCH } from './items/Items.js';
import { GameClient } from './network/GameClient.js';
import { AuthAndMapUI } from './network/AuthAndMapUI.js';

/* ------------------------------------------------------------------ */
/*  Renderer / Scene / Camera                                         */
/* ------------------------------------------------------------------ */
const container = document.getElementById('app');

const renderer = new THREE.WebGLRenderer({
  antialias: true,
  powerPreference: 'high-performance'
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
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
const hudCraftBtn = document.getElementById('hud-craft-btn');
const hudSaveBtn = document.getElementById('hud-save-btn');
const freezeTimeBtn = document.getElementById('freeze-time-btn');
const freezeWeatherBtn = document.getElementById('freeze-weather-btn');
const mainMenu = document.getElementById('main-menu');
const mainMenuBtn = document.getElementById('main-menu-btn');
const offlinePlayBtn = document.getElementById('offline-play-btn');
const mpAuthRoot = document.getElementById('mp-auth-root');

// Hide 3D world canvas until player enters a game from the Main Menu
container.style.display = 'none';
let worldLoopStarted = false;

let isResetting = false;
let autoSaveTimer = 15;

function updateOverlayButtons() {
  const hasSave = saveManager.hasSave();
  playBtn.textContent = hasSave ? 'CONTINUE' : 'CLICK TO PLAY';
  newWorldBtn.classList.toggle('hidden', !hasSave);
}

function saveGame(showToast = false) {
  if (player.dead || isResetting) return;
  if (saveManager.save()) {
    updateOverlayButtons();
    if (showToast) hud.showToast('Game Saved!', 1.8);
  }
}

function toggleTimeFreeze() {
  const frozen = environment.toggleTimeFreeze();
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  hud.showToast(frozen ? 'Time Frozen' : 'Time Unfrozen', 1.4);
  saveGame(false);
}

function toggleWeatherFreeze() {
  const frozen = environment.toggleWeatherFreeze();
  hud.updateFreezeIndicators(environment.timeFrozen, environment.weatherFrozen);
  hud.showToast(frozen ? 'Weather Frozen' : 'Weather Unfrozen', 1.4);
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
  saveGame(false);
};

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
    saveGame(false);
  }
});
mobManager.setParticles(interaction.particles);

const craftingUI = new CraftingUI({
  hud,
  atlasCanvas: world.atlas.canvas,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !isResetting) {
      requestLock();
    }
  },
  onCraft: () => {
    saveGame(false);
  },
  onInventorySwap: () => {
    saveGame(false);
  }
});

/* ------------------------------------------------------------------ */
/*  Clean New Game reset (clears localStorage + all world state)      */
/* ------------------------------------------------------------------ */
function startNewGame() {
  isResetting = true;
  saveManager.clear();
  clearMoveInput();
  craftingUI.close();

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
/*  Player health / respawn hooks                                     */
/* ------------------------------------------------------------------ */
function requestLock() {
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
};

player.onRespawn = (hp, maxHp) => {
  hud.updateHealth(hp, maxHp);
  hud.setDead(false);
  saveGame(false);
};

function handleRespawn() {
  if (!player.dead) return;
  player.respawn();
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
  jump: false,
  sprint: false,
  descend: false
};

function clearMoveInput() {
  input.forward = false;
  input.back = false;
  input.left = false;
  input.right = false;
  input.jump = false;
  input.sprint = false;
  input.descend = false;
}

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

hudCraftBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  if (!player.dead) craftingUI.toggle();
});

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

function toggleGodMode() {
  const enabled = player.toggleGodMode();
  hud.showToast(enabled ? 'God Mode ON (Fly + Invulnerable)' : 'God Mode OFF', 1.8);
}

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

const gameClient = new GameClient({ scene, world, player, environment, hud });
new AuthAndMapUI({
  container: mpAuthRoot,
  gameClient,
  onEnterMap: () => {
    enterWorld();
  }
});

offlinePlayBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  enterWorld();
});

mainMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  saveGame(false);
  gameClient.disconnectWs();
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.classList.add('hidden');
  container.style.display = 'none';
  mainMenu.classList.remove('hidden');
});

renderer.domElement.addEventListener('click', () => {
  if (player.dead || craftingUI.isOpen) return;
  if (!document.pointerLockElement) requestLock();
});

document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  overlay.classList.toggle('hidden', locked || player.dead || craftingUI.isOpen);
  if (!locked) {
    interaction.setLeftDown(false);
    clearMoveInput();
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement || player.dead || craftingUI.isOpen) return;
  const sens = 0.0022;
  player.yaw -= e.movementX * sens;
  player.pitch -= e.movementY * sens;
  const lim = Math.PI / 2 - 0.02;
  player.pitch = Math.max(-lim, Math.min(lim, player.pitch));
});

window.addEventListener('mousedown', (e) => {
  if (player.dead || craftingUI.isOpen) return;
  if (
    e.target.closest('#overlay') ||
    e.target.closest('#hotbar') ||
    e.target.closest('#hud-actions') ||
    e.target.closest('#death-overlay') ||
    e.target.closest('#crafting-overlay')
  ) return;
  if (e.button === 0) interaction.setLeftDown(true);
  if (e.button === 2) interaction.requestPlace();
});

window.addEventListener('mouseup', (e) => {
  if (e.button === 0) interaction.setLeftDown(false);
});

window.addEventListener('contextmenu', (e) => e.preventDefault());

window.addEventListener('wheel', (e) => {
  if (player.dead || craftingUI.isOpen) return;
  if (e.deltaY > 0) hud.cycleSlot(1);
  else if (e.deltaY < 0) hud.cycleSlot(-1);
}, { passive: true });

let cheatBuffer = '';
const GOD_CHEAT_CODE = 'godmode';

window.addEventListener('keydown', (e) => {
  if (worldLoopStarted && e.key && e.key.length === 1 && /[a-z]/i.test(e.key)) {
    cheatBuffer = (cheatBuffer + e.key.toLowerCase()).slice(-GOD_CHEAT_CODE.length);
    if (cheatBuffer === GOD_CHEAT_CODE) {
      cheatBuffer = '';
      toggleGodMode();
    }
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

  if (e.code === 'KeyC') {
    e.preventDefault();
    craftingUI.toggle();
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
    case 'ControlLeft':
    case 'ControlRight': input.descend = true; break;
    case 'KeyQ': player.yaw += 0.12; break;
    case 'KeyE': player.yaw -= 0.12; break;
    case 'KeyF': interaction.requestEat(); break;
    case 'KeyG': toggleTimeFreeze(); break;
    case 'KeyH': toggleWeatherFreeze(); break;
    case 'KeyV': player.toggleView(); break;
    case 'KeyT': environment.fastForward(); break;
    case 'KeyY': environment.cycleWeather(); break;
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
    case 'ControlLeft':
    case 'ControlRight': input.descend = false; break;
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

function animate() {
  let dt = clock.getDelta();
  if (dt > 0.05) dt = 0.05;

  player.update(dt, input);
  player.updateCamera();
  gameClient.update(dt);

  interaction.update(dt);
  mobManager.update(dt);
  world.update(dt);
  environment.update(dt, player.position);

  const holdingTorch = hud.getSelectedItem() === ITEM_TORCH && hud.hasItem(ITEM_TORCH);
  torchManager.update(dt, player.position, holdingTorch, player.dead);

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
