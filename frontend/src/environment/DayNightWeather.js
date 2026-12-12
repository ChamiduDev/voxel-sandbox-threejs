import * as THREE from 'three';
import { VoxelLumen } from './VoxelLumen.js';

const WEATHER_SEQUENCE = ['clear', 'cloudy', 'rain', 'thunder'];
const WEATHER_LABEL = {
  clear: 'Clear',
  cloudy: 'Cloudy',
  rain: 'Rain',
  thunder: 'Thunderstorm'
};

export class DayNightWeather {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;

    this.dayPhaseSeconds = 48 * 60;   // 48 minutes actual daytime (0.25..0.75)
    this.nightPhaseSeconds = 12 * 60; // 12 minutes actual nighttime (0.75..0.25)
    this.time = 0.28;                 // 0..1 (0 = midnight, 0.5 = noon)
    this.timeScale = 1;
    this.timeFrozen = false;

    this.weather = 'clear';
    this.weatherTimer = 40;
    this.weatherFrozen = false;
    this.rainAmount = 0;
    this.rainTarget = 0;

    this.flashTimer = 0;
    this.flashDuration = 0.32;

    /* ---------------- Lights ---------------- */
    this.hemi = new THREE.HemisphereLight(0xbfe3ff, 0x6a5a3a, 0.7);
    scene.add(this.hemi);

    this.sunLight = new THREE.DirectionalLight(0xffffff, 1.1);
    this.sunLight.position.set(80, 120, 50);
    scene.add(this.sunLight);
    this.sunLight.target.position.set(0, 0, 0);
    scene.add(this.sunLight.target);

    this.lumen = new VoxelLumen(world);
    this._lightDir = new THREE.Vector3();

    this.flashLight = new THREE.DirectionalLight(0xffffff, 0);
    this.flashLight.position.set(30, 80, 20);
    scene.add(this.flashLight);

    /* ---------------- Sun & Moon ---------------- */
    this.sunMesh = new THREE.Mesh(
      new THREE.BoxGeometry(16, 16, 16),
      new THREE.MeshBasicMaterial({ color: 0xfff6a8, fog: false })
    );
    scene.add(this.sunMesh);

    this.moonMesh = new THREE.Mesh(
      new THREE.BoxGeometry(11, 11, 11),
      new THREE.MeshBasicMaterial({ color: 0xdde8ff, fog: false })
    );
    scene.add(this.moonMesh);

    /* ---------------- Sky / Fog ---------------- */
    this.skyColor = new THREE.Color(0x87c9ee);
    scene.background = this.skyColor;
    scene.fog = new THREE.FogExp2(0x87c9ee, 0.022);

    this._cNight = new THREE.Color(0x050a18);
    this._cDusk = new THREE.Color(0xf2843c);
    this._cDay = new THREE.Color(0x87c9ee);
    this._cStormDay = new THREE.Color(0x4b5560);
    this._cStormNight = new THREE.Color(0x10141c);
    this._cWhite = new THREE.Color(0xffffff);
    this._cCaveSky = new THREE.Color(0x13161e);
    this._cCaveGround = new THREE.Color(0x0d0f14);
    this._cOutdoorGround = new THREE.Color(0x5f5338);
    this._tmp = new THREE.Color();
    this._tmp2 = new THREE.Color();

    this.sheltered = false;
    this.shelterFactor = 0;

    /* ---------------- Rain ---------------- */
    this.dropCount = 2600;
    this.rainData = [];
    for (let i = 0; i < this.dropCount; i++) {
      this.rainData.push({
        x: (Math.random() - 0.5) * 52,
        y: Math.random() * 34 - 4,
        z: (Math.random() - 0.5) * 52,
        v: 24 + Math.random() * 10
      });
    }
    this.rainPositions = new Float32Array(this.dropCount * 6);
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(this.rainPositions, 3));
    this.rainObj = new THREE.LineSegments(
      this.rainGeo,
      new THREE.LineBasicMaterial({ color: 0xa8c8ff, transparent: true, opacity: 0, fog: false })
    );
    this.rainObj.frustumCulled = false;
    this.rainObj.visible = false;
    scene.add(this.rainObj);

    /* ---------------- Clouds ---------------- */
    this.cloudCount = 34;
    const cloudGeo = new THREE.BoxGeometry(22, 3, 13);
    const cloudMat = new THREE.MeshLambertMaterial({ color: 0xffffff, fog: false, transparent: true, opacity: 0.9 });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, cloudMat, this.cloudCount);
    this.cloudMesh.frustumCulled = false;
    this.clouds = [];
    const dummy = new THREE.Object3D();
    for (let i = 0; i < this.cloudCount; i++) {
      const c = {
        x: (Math.random() - 0.5) * 260,
        y: 58 + Math.random() * 14,
        z: (Math.random() - 0.5) * 260,
        s: 0.7 + Math.random() * 1.1,
        r: Math.random() * Math.PI
      };
      this.clouds.push(c);
      dummy.position.set(c.x, c.y, c.z);
      dummy.scale.set(c.s, 1, c.s);
      dummy.rotation.y = c.r;
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;
    scene.add(this.cloudMesh);
    this._cloudDummy = dummy;

    this.sunDir = new THREE.Vector3(0, 1, 0);
  }

  /* ------------------------------------------------------------------ */
  getWeatherName() {
    if (this.sheltered) return 'Sheltered';
    return WEATHER_LABEL[this.weather];
  }

  isNight() {
    const t = ((this.time % 1) + 1) % 1;
    return t < 0.25 || t >= 0.75;
  }

  cycleWeather() {
    const i = WEATHER_SEQUENCE.indexOf(this.weather);
    this.weather = WEATHER_SEQUENCE[(i + 1) % WEATHER_SEQUENCE.length];
    this.applyWeatherTargets();
    this.weatherTimer = 35 + Math.random() * 45;
  }

  applyWeatherTargets() {
    switch (this.weather) {
      case 'clear': this.rainTarget = 0; break;
      case 'cloudy': this.rainTarget = 0; break;
      case 'rain': this.rainTarget = 0.7; break;
      case 'thunder': this.rainTarget = 1.0; break;
    }
  }

  fastForward() {
    this.time += 0.0833;
    if (this.time >= 1) this.time -= 1;
  }

  toggleTimeFreeze() {
    this.timeFrozen = !this.timeFrozen;
    return this.timeFrozen;
  }

  toggleWeatherFreeze() {
    this.weatherFrozen = !this.weatherFrozen;
    return this.weatherFrozen;
  }

  reset() {
    this.time = 0.28;
    this.timeFrozen = false;
    this.weather = 'clear';
    this.weatherTimer = 40;
    this.weatherFrozen = false;
    this.rainAmount = 0;
    this.rainTarget = 0;
    this.flashTimer = 0;
    this.sheltered = false;
    this.shelterFactor = 0;
    this.rainObj.visible = false;
  }

  /* ------------------------------------------------------------------ */
  update(dt, playerPos) {
    /* ---- Time (locked when timeFrozen) ---- */
    if (!this.timeFrozen) {
      const rate = this.isNight() ? 0.5 / this.nightPhaseSeconds : 0.5 / this.dayPhaseSeconds;
      this.time += dt * this.timeScale * rate;
      if (this.time >= 1) this.time -= 1;
    }

    /* ---- Weather timer (paused when weatherFrozen) ---- */
    if (!this.weatherFrozen) {
      this.weatherTimer -= dt;
      if (this.weatherTimer <= 0) {
        this.cycleWeather();
      }
    }
    this.rainAmount += (this.rainTarget - this.rainAmount) * Math.min(1, dt * 0.6);

    /* ---- Sun geometry ---- */
    const ang = (this.time - 0.25) * Math.PI * 2;
    const sinEl = Math.sin(ang);
    const cosEl = Math.cos(ang);

    this.sunDir.set(cosEl, sinEl, 0.32).normalize();

    const sunDist = 240;
    this.sunMesh.position.set(
      playerPos.x + this.sunDir.x * sunDist,
      playerPos.y + this.sunDir.y * sunDist,
      playerPos.z + this.sunDir.z * sunDist
    );
    this.moonMesh.position.set(
      playerPos.x - this.sunDir.x * sunDist,
      playerPos.y - this.sunDir.y * sunDist,
      playerPos.z - this.sunDir.z * sunDist
    );

    const isDay = sinEl > -0.08;
    this.sunMesh.visible = sinEl > -0.25;
    this.moonMesh.visible = sinEl < 0.2;

    /* ---- Sky colour ---- */
    const elev = sinEl;
    const storm = this.rainAmount;

    if (elev < 0) {
      const t = THREE.MathUtils.smoothstep(elev, -0.32, 0.04);
      this._tmp.copy(this._cNight).lerp(this._cDusk, t);
    } else {
      const t = THREE.MathUtils.smoothstep(elev, 0.0, 0.36);
      this._tmp.copy(this._cDusk).lerp(this._cDay, t);
    }

    if (storm > 0.01) {
      const stormColor = elev > 0 ? this._cStormDay : this._cStormNight;
      this._tmp.lerp(stormColor, Math.min(1, storm * 0.9));
    }

    /* ---- Shelter check (used only for rain/lightning particles, not global lighting) ---- */
    this.sheltered = this.world.isShelteredOrUnderground(playerPos.x, playerPos.y, playerPos.z);
    const shelterTarget = this.sheltered ? 1 : 0;
    this.shelterFactor += (shelterTarget - this.shelterFactor) * Math.min(1, dt * 4.5);
    const sf = this.shelterFactor;

    /* ---- Real-time Lumen Voxel Ray-Traced GI (Level 1 Sky + Level 2 Bounce Cycle) ---- */
    if (isDay) {
      this._lightDir.copy(this.sunDir).normalize();
    } else {
      this._lightDir.copy(this.sunDir).negate().normalize();
    }
    this.lumen.update(dt, playerPos, this._lightDir);
    const skyOpen = this.lumen.skyOpenness;
    const bounce = this.lumen.bounceEnergy;
    const deepCaveFactor = Math.max(0, 1 - skyOpen * 3.8);

    /* ---- Lightning ---- */
    if (this.weather === 'thunder' && this.flashTimer <= 0) {
      if (Math.random() < dt * 0.14) {
        this.flashTimer = this.flashDuration;
      }
    }
    let flash = 0;
    if (this.flashTimer > 0) {
      this.flashTimer -= dt;
      flash = Math.max(0, this.flashTimer / this.flashDuration);
    }
    const outdoorFlash = flash * skyOpen;

    this._tmp2.copy(this._tmp).lerp(this._cWhite, outdoorFlash * 0.85);
    this.skyColor.copy(this._tmp2);
    this.scene.background = this.skyColor;
    this.scene.fog.color.copy(this.skyColor);
    if (deepCaveFactor > 0.01) {
      this.scene.fog.color.lerp(this._cCaveSky, deepCaveFactor * 0.85);
    }

    /* ---- Lights (real-time shadow map + ray-traced Lumen GI) ---- */
    const dayFactor = Math.max(0, Math.sin(ang));
    const nightFactor = Math.max(0, -Math.sin(ang));

    // Snap shadow target to 0.25-block grid to prevent shadow edge shimmer
    const snap = 0.25;
    const tx = Math.round(playerPos.x / snap) * snap;
    const ty = Math.round(playerPos.y / snap) * snap;
    const tz = Math.round(playerPos.z / snap) * snap;
    this.sunLight.target.position.set(tx, ty, tz);
    this.sunLight.target.updateMatrixWorld();

    let sunIntensity;
    if (isDay) {
      this.sunLight.position.set(
        tx + this._lightDir.x * 120,
        ty + this._lightDir.y * 120,
        tz + this._lightDir.z * 120
      );
      this.sunLight.color.setRGB(
        1.0,
        0.94 - (1 - dayFactor) * 0.22,
        0.86 - (1 - dayFactor) * 0.42
      );
      sunIntensity = (0.18 + dayFactor * 1.05) * (1 - storm * 0.62);
    } else {
      this.sunLight.position.set(
        tx + this._lightDir.x * 120,
        ty + this._lightDir.y * 120,
        tz + this._lightDir.z * 120
      );
      this.sunLight.color.setHex(0x8fa8de);
      sunIntensity = (0.10 + nightFactor * 0.16) * (1 - storm * 0.5);
    }
    // Scale direct sun/moon smoothly by 3D ray-traced sky openness (no dimming under small overhangs)
    const directVis = THREE.MathUtils.smoothstep(skyOpen, 0.04, 0.55);
    this.sunLight.intensity = sunIntensity * (0.06 + directVis * 0.94);

    const outdoorHemi = (0.22 + dayFactor * 0.55) * (1 - storm * 0.42);
    const caveHemi = 0.07;
    const ambientVis = Math.min(1, skyOpen * 1.18 + bounce * 0.32);
    this.hemi.intensity = THREE.MathUtils.lerp(caveHemi, outdoorHemi, ambientVis);
    this.hemi.color.copy(this.skyColor);
    this.hemi.groundColor.copy(this._cCaveGround).lerp(this._cOutdoorGround, ambientVis);

    this.flashLight.intensity = outdoorFlash * 6;
    this.flashLight.color.setHex(0xe8f0ff);

    /* ---- Exponential height fog (hides chunk loading edges at ~144 blocks while staying crisp nearby) ---- */
    const heightAttenuation = Math.max(0.72, 1 - Math.max(0, playerPos.y - 24) * 0.005);
    const outdoorDensity = (0.022 + storm * 0.009) * heightAttenuation;
    this.scene.fog.density = THREE.MathUtils.lerp(outdoorDensity, 0.044, deepCaveFactor);

    /* ---- Rain (hidden when sheltered or underground) ---- */
    this.updateRain(dt, playerPos, outdoorFlash);

    /* ---- Clouds (centered around playerPos so they stay visible across 8KM world) ---- */
    const windSpeed = 1.4 + storm * 9;
    for (let i = 0; i < this.cloudCount; i++) {
      const c = this.clouds[i];
      c.x += windSpeed * dt;
      if (c.x > 150) c.x -= 300;
      this._cloudDummy.position.set(playerPos.x + c.x, c.y, playerPos.z + c.z);
      this._cloudDummy.scale.set(c.s, 1, c.s);
      this._cloudDummy.rotation.y = c.r + Math.sin(performance.now() * 0.0002 + i) * 0.05;
      this._cloudDummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, this._cloudDummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;

    const cloudShade = 1 - storm * 0.55 - (1 - dayFactor) * 0.35;
    this.cloudMesh.material.color.setRGB(
      Math.max(0.2, cloudShade),
      Math.max(0.2, cloudShade),
      Math.max(0.25, cloudShade * 1.02)
    );
    this.cloudMesh.material.opacity = 0.55 + storm * 0.4;

    /* ---- Sun/moon brightness in storms ---- */
    this.sunMesh.material.color.setHex(flash > 0.4 ? 0xffffff : 0xfff6a8);
    this.moonMesh.visible = this.moonMesh.visible && storm < 0.8;
  }

  updateRain(dt, playerPos, flash) {
    if (this.sheltered || this.rainAmount < 0.03) {
      this.rainObj.visible = false;
      return;
    }
    this.rainObj.visible = true;
    this.rainObj.material.opacity = this.rainAmount * (0.55 + flash * 0.4);

    this.rainObj.position.set(playerPos.x, playerPos.y, playerPos.z);

    const pos = this.rainPositions;
    const n = this.rainData.length;

    for (let i = 0; i < n; i++) {
      const d = this.rainData[i];
      d.y -= d.v * dt;

      if (d.y < -6) {
        d.y += 34;
        d.x = (Math.random() - 0.5) * 52;
        d.z = (Math.random() - 0.5) * 52;
      }

      const o = i * 6;
      pos[o] = d.x;
      pos[o + 1] = d.y;
      pos[o + 2] = d.z;
      pos[o + 3] = d.x + 0.07;
      pos[o + 4] = d.y - 0.95;
      pos[o + 5] = d.z;
    }

    this.rainGeo.attributes.position.needsUpdate = true;
  }
}