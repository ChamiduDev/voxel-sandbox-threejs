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
import { NpcTradeUI } from './ui/NpcTradeUI.js';
import { SettingsUI } from './ui/SettingsUI.js';
import { TouchControls, isMobileDevice } from './ui/TouchControls.js';
import { ITEM_TORCH } from './items/Items.js';
import { SoundManager } from './audio/SoundManager.js';
import { AdminUI } from './ui/AdminUI.js';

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
const hudCraftBtn = document.getElementById('hud-craft-btn');
const hudSaveBtn = document.getElementById('hud-save-btn');
const freezeTimeBtn = document.getElementById('freeze-time-btn');
const freezeWeatherBtn = document.getElementById('freeze-weather-btn');
const torchHandBtn = document.getElementById('torch-hand-btn');
const mainMenu = document.getElementById('main-menu');
const mainMenuBtn = document.getElementById('main-menu-btn');
const offlinePlayBtn = document.getElementById('offline-play-btn');
const mainNewWorldBtn = document.getElementById('main-new-world-btn');
const soundMuteBtn = document.getElementById('sound-mute-btn');
const adminMenuBtn = document.getElementById('admin-menu-btn');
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
  if (offlinePlayBtn) offlinePlayBtn.textContent = hasSave ? 'CONTINUE GAME' : 'PLAY GAME';
  if (mainNewWorldBtn) mainNewWorldBtn.classList.toggle('hidden', !hasSave);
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

const npcTradeUI = new NpcTradeUI({
  hud,
  onTrade: () => {
    saveGame(false);
  }
});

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
  descend: false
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
  soundManager.ensureAudioContext();
  mainMenu.classList.add('hidden');
  container.style.display = 'block';
  if (!worldLoopStarted) {
    worldLoopStarted = true;
    clock.getDelta();
    renderer.setAnimationLoop(animate);
  }
  requestLock();
}

const soundManager = new SoundManager();

function updateSoundMuteButton() {
  if (!soundMuteBtn) return;
  const muted = soundManager.isMuted();
  soundMuteBtn.textContent = `[M] Sound: ${muted ? 'MUTED' : 'ON'}`;
  soundMuteBtn.classList.toggle('frozen', muted);
}

function toggleSoundMute() {
  const muted = soundManager.toggleMute();
  updateSoundMuteButton();
  hud.showToast(muted ? 'Sound Muted' : 'Sound Unmuted', 1.4);
}

updateSoundMuteButton();
soundMuteBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  toggleSoundMute();
});

// Play 3D SFX on local block edits & tool swings
const origSetBlock = world.setBlock.bind(world);
world.setBlock = (x, y, z, type, recordMod = true) => {
  const changed = origSetBlock(x, y, z, type, recordMod);
  if (changed && recordMod) {
    soundManager.play3D(type === 0 ? 'mine' : 'place', x + 0.5, y + 0.5, z + 0.5, 0.5);
  }
  return changed;
};

if (typeof player.swing === 'function') {
  const origSwing = player.swing.bind(player);
  player.swing = () => {
    origSwing();
    soundManager.play3D('mine', player.position.x, player.position.y + 1.2, player.position.z, 0.4);
  };
}

const settingsUI = new SettingsUI({
  resources: soundManager,
  hud,
  onMuteChange: () => updateSoundMuteButton()
});
document.getElementById('main-settings-btn')?.addEventListener('click', () => settingsUI.open());
document.getElementById('overlay-settings-btn')?.addEventListener('click', () => settingsUI.open());

mobManager.onMobSound = (soundId, x, y, z, vol) => {
  const maxDur = soundId === 'footstep' ? 0.35 : 1.6;
  soundManager.play3D(soundId, x, y, z, vol, maxDur);
};

const inGameAdminUI = new AdminUI({
  root: inGameAdminOverlay,
  player,
  world,
  environment,
  hud,
  onOpenChange: (isOpen) => {
    if (isOpen) {
      interaction.setLeftDown(false);
      clearMoveInput();
      overlay.classList.add('hidden');
      if (document.pointerLockElement) document.exitPointerLock();
    } else if (!player.dead && !craftingUI.isOpen) {
      requestLock();
    }
  },
  onStateChange: () => saveGame(false)
});

adminMenuBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  if (worldLoopStarted && !player.dead && !craftingUI.isOpen) {
    inGameAdminUI.toggle();
  }
});

offlinePlayBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  enterWorld();
});

mainNewWorldBtn?.addEventListener('click', (e) => {
  e.stopPropagation();
  enterWorld();
  startNewGame();
});

mainMenuBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  saveGame(false);
  worldLoopStarted = false;
  renderer.setAnimationLoop(null);
  interaction.setLeftDown(false);
  clearMoveInput();
  craftingUI.close();
  npcTradeUI.close();
  inGameAdminUI.close();
  touchControls.setVisible(false);
  soundManager.stopAmbience();
  mobManager.reset();
  torchManager.clearAll();
  if (document.pointerLockElement) document.exitPointerLock();
  overlay.classList.add('hidden');
  container.style.display = 'none';
  mainMenu.classList.remove('hidden');
  updateOverlayButtons();
});

renderer.domElement.addEventListener('click', () => {
  if (player.dead || craftingUI.isOpen || inGameAdminUI.isOpen) return;
  if (!document.pointerLockElement) requestLock();
});

document.addEventListener('pointerlockchange', () => {
  if (isMobileDevice()) return;
  const locked = document.pointerLockElement === renderer.domElement;
  if (locked) {
    overlay.classList.add('hidden');
  } else {
    interaction.setLeftDown(false);
    clearMoveInput();
    // Only show pause/escape menu when pointer lock was released while browser still has focus (e.g. Escape key)
    if (document.hasFocus() && worldLoopStarted && !player.dead && !craftingUI.isOpen && !inGameAdminUI.isOpen) {
      overlay.classList.remove('hidden');
    }
  }
});

document.addEventListener('mousemove', (e) => {
  if (document.pointerLockElement !== renderer.domElement || player.dead || craftingUI.isOpen || inGameAdminUI.isOpen) return;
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
  if (isMobileDevice() || player.dead || craftingUI.isOpen || npcTradeUI.isOpen || inGameAdminUI.isOpen) return;
  if (
    e.target.closest('#overlay') ||
    e.target.closest('#hotbar') ||
    e.target.closest('#hud-actions') ||
    e.target.closest('#death-overlay') ||
    e.target.closest('#crafting-overlay') ||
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
  if (player.dead || craftingUI.isOpen) return;
  if (e.deltaY > 0) hud.cycleSlot(1);
  else if (e.deltaY < 0) hud.cycleSlot(-1);
}, { passive: true });

window.addEventListener('keydown', (e) => {
  if (e.code === 'F8' && worldLoopStarted && !player.dead && !craftingUI.isOpen) {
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

  if (e.code === 'KeyE') {
    e.preventDefault();
    if (npcTradeUI.isOpen) {
      npcTradeUI.close();
      if (!player.dead && !isResetting) requestLock();
    } else if (!craftingUI.isOpen) {
      const npc = mobManager.getNearestNpc(4.5);
      if (npc) {
        interaction.setLeftDown(false);
        clearMoveInput();
        npcTradeUI.open(npc);
      }
    }
    return;
  }

  if (npcTradeUI.isOpen) {
    if (e.code === 'Escape') {
      npcTradeUI.close();
      if (!player.dead && !isResetting) requestLock();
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
    case 'ArrowUp': input.ascend = true; e.preventDefault(); break;
    case 'ArrowDown': input.descend = true; e.preventDefault(); break;
    case 'KeyQ': player.cameraYaw += 0.12; if (!player.thirdPerson) player.yaw = player.cameraYaw; break;
    case 'KeyE': player.cameraYaw -= 0.12; if (!player.thirdPerson) player.yaw = player.cameraYaw; break;
    case 'KeyF': interaction.requestEat(); break;
    case 'KeyG': toggleTimeFreeze(); break;
    case 'KeyH': toggleWeatherFreeze(); break;
    case 'KeyL': toggleLeftHandTorch(); break;
    case 'KeyM': toggleSoundMute(); break;
    case 'KeyV': player.toggleView(); break;
    case 'KeyT':
      environment.fastForward();
      break;
    case 'KeyY':
      environment.cycleWeather();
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
    debugHud.innerHTML =
      `XYZ: ${player.position.x.toFixed(1)} / ${player.position.y.toFixed(1)} / ${player.position.z.toFixed(1)}` +
      `<br />FPS: ${currentFps} &middot; Offline Singleplayer`;
  }

  player.update(dt, input);
  player.updateCamera();

  // 3D audio listener + local player walking footsteps + client-side ambient/music
  player.getLookDir(_audioLookDir);
  soundManager.updateListener(camera.position, _audioLookDir);
  soundManager.updateAmbience(dt, environment.isNight());
  if (player.moving && player.onGround && !player.godMode && !player.dead) {
    playerStepTimer -= dt;
    if (playerStepTimer <= 0) {
      playerStepTimer = input.sprint ? 0.28 : 0.4;
      soundManager.play3D(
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
  environment.update(dt, player.position);
  world.syncGrassEnvironment(environment.sunLight, environment.rainAmount);

  if (waterRippleCooldown > 0) waterRippleCooldown -= dt;
  if (player.inWater && (!wasInWater || (player.moving && waterRippleCooldown <= 0))) {
    world.triggerWaterRipple(player.position.x, player.position.z);
    waterRippleCooldown = 0.55;
  }
  wasInWater = player.inWater;

  const touchActive =
    worldLoopStarted &&
    !player.dead &&
    !craftingUI.isOpen &&
    !npcTradeUI.isOpen &&
    !inGameAdminUI.isOpen &&
    overlay.classList.contains('hidden');
  touchControls.setVisible(touchActive, Boolean(mobManager.getNearestNpc(4.5)));

  const holdingTorch =
    player.leftHandTorch ||
    (hud.getSelectedItem() === ITEM_TORCH && hud.hasItem(ITEM_TORCH));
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
