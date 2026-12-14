import { v4 as uuidv4 } from 'uuid';
import {
  getAllEntityBlueprints,
  getEntityBlueprint,
} from '../../../engine/src/entities/EntityRegistry.js';
import { Quadtree } from '../../../engine/src/spatial/Quadtree.js';
import { findNextStepAStar } from '../../../engine/src/spatial/Pathfinder.js';
import { AIR, GRASS } from '../../../engine/src/world/TerrainGenerator.js';
import { EntityAnimState, LiveEntityState, LivePlayerState } from '../types.js';
import {
  MAX_Y,
  MIN_Y,
  TerrainQuery,
  WATER,
  WATER_LEVEL,
} from '../world/TerrainQuery.js';

export interface SimEntity extends LiveEntityState {
  wanderTimer: number;
  targetYaw: number;
  attackCooldown: number;
  stateTimer: number;
  onGround: boolean;
  inWater: boolean;
  steppedThisTick: boolean;
  homeY: number;
}

export interface PlayerDamageEvent {
  playerId: string;
  amount: number;
  knockbackX: number;
  knockbackZ: number;
  attackerKind: string;
}

export interface PreyKilledEvent {
  x: number;
  y: number;
  z: number;
  itemType: number;
  count: number;
}

export interface SimulationStepResult {
  playerDamages: PlayerDamageEvent[];
  drops: PreyKilledEvent[];
  dirty: boolean;
}

const GRAVITY = 26;
const SIMULATION_RADIUS = 160;
const FOG_SPAWN_MIN_DIST = 75;
const FOG_SPAWN_MAX_DIST = 105;
const OTHER_PLAYER_MIN_DIST = 68;

export class EntitySimulator {
  private readonly terrain: TerrainQuery;
  private entityTree = new Quadtree<SimEntity>(4096, 4096, 8192, 12, 7);
  private queryBuf: SimEntity[] = [];

  constructor(terrain: TerrainQuery) {
    this.terrain = terrain;
  }

  getSpec(kind: string) {
    return getEntityBlueprint(kind).physics;
  }

  createEntity(kind: string, x: number, y: number, z: number, variant?: string): SimEntity {
    const bp = getEntityBlueprint(kind);
    const spec = bp.physics;
    const chosenVariant =
      variant ??
      (bp.ai.variants && bp.ai.variants.length > 0
        ? bp.ai.variants[Math.floor(Math.random() * bp.ai.variants.length)]
        : undefined);
    return {
      id: `${kind}-${uuidv4().slice(0, 8)}`,
      kind,
      x,
      y,
      z,
      yaw: Math.random() * Math.PI * 2,
      vx: 0,
      vy: 0,
      vz: 0,
      hp: spec.maxHp,
      maxHp: spec.maxHp,
      state: spec.locomotion === 'fly' ? 'fly' : spec.locomotion === 'swim' ? 'swim' : 'idle',
      variant: chosenVariant,
      targetId: null,
      wanderTimer: 1 + Math.random() * 3,
      targetYaw: Math.random() * Math.PI * 2,
      attackCooldown: 0,
      stateTimer: 1 + Math.random() * 4,
      onGround: false,
      inWater: spec.locomotion === 'swim',
      steppedThisTick: false,
      homeY: y,
    };
  }

  /**
   * Spawns wildlife & NPCs strictly outside players' visible range (inside fog 75-105 blocks away)
   * so entities never pop into view.
   */
  ensureWildlifeNear(
    entities: Map<string, SimEntity>,
    px: number,
    py: number,
    pz: number,
    isNight: boolean,
    allPlayers: LivePlayerState[] = []
  ): boolean {
    const counts = new Map<string, number>();
    for (const bp of getAllEntityBlueprints()) {
      counts.set(bp.kind, 0);
    }

    for (const e of entities.values()) {
      const dSq = (e.x - px) ** 2 + (e.z - pz) ** 2;
      if (dSq <= 115 * 115 && counts.has(e.kind)) {
        counts.set(e.kind, (counts.get(e.kind) || 0) + 1);
      }
    }

    let spawnedAny = false;

    const isHiddenFromAllPlayers = (x: number, z: number): boolean => {
      for (const p of allPlayers) {
        const dSq = (p.x - x) ** 2 + (p.z - z) ** 2;
        if (dSq < OTHER_PLAYER_MIN_DIST * OTHER_PLAYER_MIN_DIST) return false;
      }
      return true;
    };

    const trySpawn = (kind: string): boolean => {
      const bp = getEntityBlueprint(kind);
      const spec = bp.physics;
      for (let attempt = 0; attempt < 20; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = FOG_SPAWN_MIN_DIST + Math.random() * (FOG_SPAWN_MAX_DIST - FOG_SPAWN_MIN_DIST);
        const x = Math.floor(px + Math.cos(ang) * dist) + 0.5;
        const z = Math.floor(pz + Math.sin(ang) * dist) + 0.5;
        if (!isHiddenFromAllPlayers(x, z)) continue;

        const bx = Math.floor(x);
        const bz = Math.floor(z);

        if (spec.locomotion === 'swim') {
          if (!this.terrain.isWater(bx, WATER_LEVEL, bz)) continue;
          const depthOk = this.terrain.isWater(bx, WATER_LEVEL - 1, bz);
          const spawnY = depthOk ? WATER_LEVEL - 0.6 : WATER_LEVEL + 0.1;
          const ent = this.createEntity(kind, x, spawnY, z);
          entities.set(ent.id, ent);
          return true;
        }

        const groundY = this.terrain.getWalkableGroundY(x, z, py, 2);
        if (groundY === null || groundY <= WATER_LEVEL + 0.5) continue;

        if (spec.locomotion === 'fly') {
          const flyY = Math.min(MAX_Y - 4, groundY + 4 + Math.random() * 6);
          const ent = this.createEntity(kind, x, flyY, z);
          ent.homeY = groundY;
          entities.set(ent.id, ent);
          return true;
        }

        if (bp.ai.requireGrass) {
          const floorBlock = this.terrain.getBlock(bx, Math.floor(groundY - 1), bz);
          if (floorBlock !== GRASS) continue;
        }

        if (this.collidesAt(x, groundY, z, spec.width, spec.height)) continue;

        const ent = this.createEntity(kind, x, groundY, z);
        entities.set(ent.id, ent);
        return true;
      }
      return false;
    };

    for (const bp of getAllEntityBlueprints()) {
      if (bp.ai.dayOnly && isNight) continue;
      if (bp.ai.nightOnly && !isNight) continue;
      if (bp.physics.locomotion === 'swim') {
        if (this.ensureFishInContainedPools(entities, px, py, pz, bp.ai.spawnCap ?? 16)) {
          spawnedAny = true;
        }
        continue;
      }
      const cap = bp.ai.spawnCap ?? 2;
      let cur = counts.get(bp.kind) || 0;
      let guard = 0;
      while (cur < cap && guard < 4) {
        guard++;
        if (trySpawn(bp.kind)) {
          cur++;
          spawnedAny = true;
        } else {
          break;
        }
      }
    }

    return spawnedAny;
  }

  /**
   * Finds a contained (non-flowing) waterbody at surface level `by` starting from (bx, by, bz).
   * Returns its cells if it has >= 3 water cells, has no AIR floor leak, and is either
   * enclosed on all sides at `by` or is natural sea-level water (by <= WATER_LEVEL).
   */
  private findContainedPool(bx: number, by: number, bz: number): Array<[number, number, number]> | null {
    if (!this.terrain.isWater(bx, by, bz)) return null;
    if (this.terrain.getBlock(bx, by + 1, bz) !== AIR) return null;

    const MAX_SCAN = 256;
    const isNatural = by <= WATER_LEVEL;
    const visited = new Set<string>([`${bx},${bz}`]);
    const queue: Array<[number, number]> = [[bx, bz]];
    const cells: Array<[number, number, number]> = [];
    let head = 0;

    while (head < queue.length) {
      if (visited.size > MAX_SCAN) {
        return isNatural ? cells : null;
      }
      const [cx, cz] = queue[head++];
      if (this.terrain.getBlock(cx, by - 1, cz) === AIR) return null;
      if (this.terrain.getBlock(cx, by + 1, cz) !== AIR) continue;
      cells.push([cx, by, cz]);

      for (const [nx, nz] of [
        [cx + 1, cz],
        [cx - 1, cz],
        [cx, cz + 1],
        [cx, cz - 1],
      ]) {
        const nk = `${nx},${nz}`;
        if (visited.has(nk)) continue;
        if (this.terrain.isWater(nx, by, nz)) {
          visited.add(nk);
          queue.push([nx, nz]);
        } else if (!isNatural && this.terrain.getBlock(nx, by, nz) === AIR) {
          // Open edge above sea level -> flowing stream, not contained
          return null;
        }
      }
    }

    return cells.length >= 3 ? cells : null;
  }

  private ensureFishInContainedPools(
    entities: Map<string, SimEntity>,
    px: number,
    py: number,
    pz: number,
    maxFishNearby: number
  ): boolean {
    let existingFish = 0;
    const fishPositions: Array<[number, number, number]> = [];
    for (const e of entities.values()) {
      if (e.kind !== 'fish') continue;
      const dSq = (e.x - px) ** 2 + (e.z - pz) ** 2;
      if (dSq <= 96 * 96) {
        existingFish++;
        fishPositions.push([e.x, e.y, e.z]);
      }
    }
    if (existingFish >= maxFishNearby) return false;

    const checkedCells = new Set<string>();
    const minY = Math.max(MIN_Y + 2, Math.floor(py) - 14);
    const maxY = Math.min(MAX_Y - 2, Math.floor(py) + 14);
    const minX = Math.floor(px) - 42;
    const maxX = Math.floor(px) + 42;
    const minZ = Math.floor(pz) - 42;
    const maxZ = Math.floor(pz) + 42;

    let spawnedAny = false;
    for (let y = minY; y <= maxY && existingFish < maxFishNearby; y++) {
      for (let z = minZ; z <= maxZ && existingFish < maxFishNearby; z += 2) {
        for (let x = minX; x <= maxX && existingFish < maxFishNearby; x += 2) {
          const ck = `${x},${y},${z}`;
          if (checkedCells.has(ck)) continue;
          if (!this.terrain.isWater(x, y, z) || this.terrain.getBlock(x, y + 1, z) !== AIR) continue;

          const pool = this.findContainedPool(x, y, z);
          if (!pool) continue;

          const poolKeySet = new Set<string>();
          for (const [cx, cy, cz] of pool) {
            const k = `${cx},${cy},${cz}`;
            checkedCells.add(k);
            poolKeySet.add(k);
          }

          let fishInPool = 0;
          for (const [fx, fy, fz] of fishPositions) {
            const fk = `${Math.floor(fx)},${Math.floor(fy)},${Math.floor(fz)}`;
            if (poolKeySet.has(fk) || poolKeySet.has(`${Math.floor(fx)},${y},${Math.floor(fz)}`)) {
              fishInPool++;
            }
          }

          const targetCount = Math.min(3, Math.max(1, Math.floor(pool.length / 4)));
          while (fishInPool < targetCount && existingFish < maxFishNearby) {
            const [sx, sy, sz] = pool[Math.floor(Math.random() * pool.length)];
            const ent = this.createEntity('fish', sx + 0.5, sy + 0.35, sz + 0.5);
            ent.homeY = sy;
            entities.set(ent.id, ent);
            fishPositions.push([ent.x, ent.y, ent.z]);
            fishInPool++;
            existingFish++;
            spawnedAny = true;
          }
        }
      }
    }

    return spawnedAny;
  }

  collidesAt(px: number, py: number, pz: number, width: number, height: number): boolean {
    const hw = width / 2;
    const x0 = Math.floor(px - hw);
    const x1 = Math.floor(px + hw - 1e-4);
    const y0 = Math.floor(py);
    const y1 = Math.floor(py + height - 1e-4);
    const z0 = Math.floor(pz - hw);
    const z1 = Math.floor(pz + hw - 1e-4);

    for (let y = y0; y <= y1; y++) {
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if (this.terrain.isSolid(x, y, z)) return true;
        }
      }
    }
    return false;
  }

  private moveAxisWithStep(
    e: SimEntity,
    axis: 'x' | 'y' | 'z',
    amount: number,
    width: number,
    height: number
  ): boolean {
    if (amount === 0) return false;
    const steps = Math.max(1, Math.ceil(Math.abs(amount) / 0.2));
    const step = amount / steps;

    for (let i = 0; i < steps; i++) {
      const nextX = axis === 'x' ? e.x + step : e.x;
      const nextY = axis === 'y' ? e.y + step : e.y;
      const nextZ = axis === 'z' ? e.z + step : e.z;

      if (!this.collidesAt(nextX, nextY, nextZ, width, height)) {
        e.x = nextX;
        e.y = nextY;
        e.z = nextZ;
      } else {
        if (axis === 'y') {
          if (step < 0) e.onGround = true;
          e.vy = 0;
          return true;
        }

        const stepY = Math.floor(e.y) + 1.02;
        if (
          !e.steppedThisTick &&
          (e.onGround || e.inWater) &&
          stepY - e.y <= 1.05 &&
          stepY - e.y > 0.05
        ) {
          const floorBelow = this.terrain.getBlock(Math.floor(nextX), Math.floor(stepY - 0.1), Math.floor(nextZ));
          if (!this.terrain.isLeaves(floorBelow) && !this.collidesAt(nextX, stepY, nextZ, width, height)) {
            e.x = nextX;
            e.y = stepY;
            e.z = nextZ;
            e.steppedThisTick = true;
            continue;
          }
        }

        if (axis === 'x') e.vx = 0;
        else e.vz = 0;
        return true;
      }
    }
    return false;
  }

  private isDirectionBlocked(
    e: SimEntity,
    dirX: number,
    dirZ: number,
    width: number,
    height: number,
    avoidWater: boolean
  ): boolean {
    const probeDist = width * 0.5 + 0.85;
    const px = e.x + dirX * probeDist;
    const pz = e.z + dirZ * probeDist;
    const baseFeetY = Math.floor(e.y);

    const blockedAtFeet = this.collidesAt(px, e.y + 0.1, pz, width * 0.8, height);
    if (blockedAtFeet) {
      const canStepOne = !this.collidesAt(px, baseFeetY + 1.05, pz, width * 0.8, height);
      const floorType = this.terrain.getBlock(Math.floor(px), baseFeetY, Math.floor(pz));
      if (!canStepOne || this.terrain.isLeaves(floorType)) {
        return true;
      }
    }

    const bx = Math.floor(px);
    const bz = Math.floor(pz);
    if (avoidWater && this.terrain.isWater(bx, baseFeetY, bz)) return true;

    for (let dy = 0; dy <= 2; dy++) {
      if (this.terrain.isSolid(bx, baseFeetY - 1 - dy, bz)) return false;
      if (!avoidWater && this.terrain.isWater(bx, baseFeetY - 1 - dy, bz)) return false;
    }
    return true;
  }

  private steerAroundObstacles(
    e: SimEntity,
    desiredYaw: number,
    speed: number,
    width: number,
    height: number,
    avoidWater: boolean,
    goalX?: number,
    goalZ?: number
  ): void {
    const dirX = -Math.sin(desiredYaw);
    const dirZ = -Math.cos(desiredYaw);
    if (!this.isDirectionBlocked(e, dirX, dirZ, width, height, avoidWater)) {
      e.targetYaw = desiredYaw;
      e.vx = dirX * speed;
      e.vz = dirZ * speed;
      return;
    }

    // Use bounded A* pathfinder when pursuing a target around obstacles
    if (goalX !== undefined && goalZ !== undefined) {
      const next = findNextStepAStar(this.terrain, e.x, e.y, e.z, goalX, goalZ, 24);
      if (next) {
        const dx = next.x - e.x;
        const dz = next.z - e.z;
        const d = Math.hypot(dx, dz) || 1;
        e.targetYaw = Math.atan2(-dx, -dz);
        e.vx = (dx / d) * speed;
        e.vz = (dz / d) * speed;
        return;
      }
    }

    const offsets = [0.55, -0.55, 1.1, -1.1, 1.75, -1.75, Math.PI];
    for (const off of offsets) {
      const testYaw = desiredYaw + off;
      const dx = -Math.sin(testYaw);
      const dz = -Math.cos(testYaw);
      if (!this.isDirectionBlocked(e, dx, dz, width, height, avoidWater)) {
        e.targetYaw = testYaw;
        e.vx = dx * speed;
        e.vz = dz * speed;
        return;
      }
    }
    e.vx = 0;
    e.vz = 0;
  }

  private stepLandPhysics(e: SimEntity, dt: number, width: number, height: number): void {
    e.steppedThisTick = false;
    const midBlock = this.terrain.getBlock(Math.floor(e.x), Math.floor(e.y + 0.4), Math.floor(e.z));
    e.inWater = midBlock === WATER;

    if (e.inWater) {
      e.vy += (2.8 - e.vy) * Math.min(1, 5 * dt);
    } else {
      e.vy -= GRAVITY * dt;
      if (e.vy < -35) e.vy = -35;
    }

    const effVx = e.inWater ? e.vx * 0.55 : e.vx;
    const effVz = e.inWater ? e.vz * 0.55 : e.vz;

    this.moveAxisWithStep(e, 'x', effVx * dt, width, height);
    this.moveAxisWithStep(e, 'z', effVz * dt, width, height);

    e.onGround = false;
    this.moveAxisWithStep(e, 'y', e.vy * dt, width, height);

    if (e.y < MIN_Y + 2) {
      e.y = MIN_Y + 2.02;
      e.vy = 0;
      e.onGround = true;
    }
  }

  private stepFlyPhysics(e: SimEntity, dt: number, isNight: boolean, isRaining: boolean): void {
    const groundY = this.terrain.getWalkableGroundY(e.x, e.z, e.homeY, 2) ?? WATER_LEVEL + 2;
    const baseAlt = Math.max(groundY, WATER_LEVEL + 1);
    e.homeY = baseAlt;

    if (isNight || isRaining) {
      e.state = 'perch';
      e.vx *= 0.85;
      e.vz *= 0.85;
      e.vy = (baseAlt + 0.1 - e.y) * 2.5;
    } else {
      e.state = 'fly';
      const targetFlyY = Math.min(MAX_Y - 3, baseAlt + 5.5 + Math.sin(e.stateTimer * 1.5) * 2.0);
      e.vy = (targetFlyY - e.y) * 2.0;
    }

    const nx = e.x + e.vx * dt;
    const nz = e.z + e.vz * dt;
    const ny = Math.max(baseAlt, Math.min(MAX_Y - 2, e.y + e.vy * dt));
    if (!this.collidesAt(nx, ny, nz, 0.4, 0.4)) {
      e.x = nx;
      e.y = ny;
      e.z = nz;
    } else {
      e.targetYaw += Math.PI * 0.75;
      e.vx = -Math.sin(e.targetYaw) * 2.5;
      e.vz = -Math.cos(e.targetYaw) * 2.5;
    }
  }

  private canSwimAt(x: number, y: number, z: number): boolean {
    const by = Math.floor(y);
    const margin = 0.24;
    return (
      this.terrain.isWater(Math.floor(x), by, Math.floor(z)) &&
      this.terrain.isWater(Math.floor(x + margin), by, Math.floor(z)) &&
      this.terrain.isWater(Math.floor(x - margin), by, Math.floor(z)) &&
      this.terrain.isWater(Math.floor(x), by, Math.floor(z + margin)) &&
      this.terrain.isWater(Math.floor(x), by, Math.floor(z - margin))
    );
  }

  private stepSwimPhysics(e: SimEntity, dt: number, speed: number): void {
    e.state = 'swim';
    const bx = Math.floor(e.x);
    const bz = Math.floor(e.z);
    const by = Math.floor(e.y);

    // Safety: if current block is no longer water, relocate to nearest water block or stop
    if (!this.terrain.isWater(bx, by, bz)) {
      let rescued = false;
      for (const [ox, oy, oz] of [
        [0, 1, 0], [0, -1, 0],
        [1, 0, 0], [-1, 0, 0],
        [0, 0, 1], [0, 0, -1],
      ]) {
        if (this.terrain.isWater(bx + ox, by + oy, bz + oz)) {
          e.x = bx + ox + 0.5;
          e.y = by + oy + 0.35;
          e.z = bz + oz + 0.5;
          e.homeY = by + oy;
          rescued = true;
          break;
        }
      }
      if (!rescued) {
        e.hp = 0;
        return;
      }
    }

    e.wanderTimer -= dt;
    if (e.wanderTimer <= 0) {
      e.targetYaw += (Math.random() - 0.5) * Math.PI * 1.1;
      e.wanderTimer = 1.6 + Math.random() * 2.4;
    }

    let vx = -Math.sin(e.targetYaw) * speed;
    let vz = -Math.cos(e.targetYaw) * speed;
    const nx = e.x + vx * dt;
    const nz = e.z + vz * dt;

    if (this.canSwimAt(nx, e.y, nz)) {
      e.x = nx;
      e.z = nz;
      e.vx = vx;
      e.vz = vz;
    } else {
      // Pick a valid neighboring water direction smoothly
      let turned = false;
      for (let i = 0; i < 6; i++) {
        const candYaw = e.targetYaw + Math.PI * (0.5 + i * 0.25);
        const cvx = -Math.sin(candYaw) * speed;
        const cvz = -Math.cos(candYaw) * speed;
        if (this.canSwimAt(e.x + cvx * Math.max(dt, 0.12), e.y, e.z + cvz * Math.max(dt, 0.12))) {
          e.targetYaw = candYaw;
          e.vx = cvx;
          e.vz = cvz;
          turned = true;
          break;
        }
      }
      if (!turned) {
        e.targetYaw += Math.PI;
        e.vx = 0;
        e.vz = 0;
      }
    }

    // Clamp vertical swim height strictly below the water surface and above the floor
    const poolY = Number.isFinite(e.homeY) ? Math.floor(e.homeY) : Math.floor(e.y);
    const deeperBelow = this.terrain.isWater(Math.floor(e.x), poolY - 1, Math.floor(e.z));
    const minSwimY = (deeperBelow ? poolY - 0.65 : poolY + 0.14);
    const maxSwimY = poolY + 0.58;
    const targetWaterY = (minSwimY + maxSwimY) * 0.5 + Math.sin(e.stateTimer * 2.2) * ((maxSwimY - minSwimY) * 0.38);
    const ny = Math.max(minSwimY, Math.min(maxSwimY, e.y + (targetWaterY - e.y) * Math.min(1, dt * 3)));
    if (this.terrain.isWater(Math.floor(e.x), Math.floor(ny), Math.floor(e.z))) {
      e.y = ny;
    }
  }

  private stepWander(
    e: SimEntity,
    dt: number,
    speed: number,
    width: number,
    height: number,
    avoidWater: boolean,
    behavior: string
  ): void {
    e.wanderTimer -= dt;
    if (e.wanderTimer <= 0) {
      if (Math.random() < 0.68) {
        const yaw = e.yaw + (Math.random() - 0.5) * Math.PI * 1.6;
        this.steerAroundObstacles(e, yaw, speed, width, height, avoidWater);
        e.wanderTimer = 2.0 + Math.random() * 3.0;
        e.state = 'walk';
      } else {
        e.vx = 0;
        e.vz = 0;
        e.wanderTimer = 1.4 + Math.random() * 2.4;
        e.state = behavior === 'graze_herd' ? 'graze' : 'idle';
      }
    } else if (Math.abs(e.vx) > 0.05 || Math.abs(e.vz) > 0.05) {
      const curSpd = Math.hypot(e.vx, e.vz);
      this.steerAroundObstacles(e, e.targetYaw, curSpd, width, height, avoidWater);
    }
  }

  simulate(
    entities: Map<string, SimEntity>,
    players: LivePlayerState[],
    dt: number,
    isNight: boolean,
    weather: string
  ): SimulationStepResult {
    const result: SimulationStepResult = { playerDamages: [], drops: [], dirty: false };
    if (players.length === 0) return result;
    const isRaining = weather === 'rain' || weather === 'storm';

    // Build spatial Quadtree centered around player centroid for O(log N) queries
    let sumX = 0;
    let sumZ = 0;
    for (const p of players) {
      sumX += p.x;
      sumZ += p.z;
    }
    this.entityTree.clear(sumX / players.length, sumZ / players.length, 4096);
    for (const e of entities.values()) {
      this.entityTree.insert(e);
    }

    for (const e of entities.values()) {
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);
      e.stateTimer += dt;

      let nearestPlayer: LivePlayerState | null = null;
      let nearestDistSq = SIMULATION_RADIUS * SIMULATION_RADIUS;
      for (const p of players) {
        const dSq = (p.x - e.x) ** 2 + (p.z - e.z) ** 2;
        if (dSq < nearestDistSq) {
          nearestDistSq = dSq;
          nearestPlayer = p;
        }
      }
      if (!nearestPlayer) {
        e.vx = 0;
        e.vz = 0;
        continue;
      }

      const bp = getEntityBlueprint(e.kind);
      const spec = bp.physics;
      const ai = bp.ai;
      const avoidWater = spec.avoidWater !== false;

      if (spec.locomotion === 'fly') {
        if (!isNight && !isRaining) {
          this.stepWander(e, dt, spec.walkSpeed, spec.width, spec.height, false, ai.behavior);
        }
        this.stepFlyPhysics(e, dt, isNight, isRaining);
      } else if (spec.locomotion === 'swim') {
        this.stepSwimPhysics(e, dt, spec.walkSpeed * 0.85);
        if (e.hp <= 0) {
          entities.delete(e.id);
          result.dirty = true;
          continue;
        }
      } else if (ai.behavior === 'hostile') {
        const aggro = ai.aggroRadius ?? 18;
        if (!nearestPlayer.godMode && nearestDistSq <= aggro * aggro) {
          const dx = nearestPlayer.x - e.x;
          const dz = nearestPlayer.z - e.z;
          const dist = Math.hypot(dx, dz) || 1;
          const chaseYaw = Math.atan2(-dx, -dz);
          const speed = dist > 1.25 ? spec.runSpeed : 0;
          this.steerAroundObstacles(e, chaseYaw, speed, spec.width, spec.height, avoidWater, nearestPlayer.x, nearestPlayer.z);
          e.state = dist <= 1.7 ? 'attack' : 'run';

          if (dist <= 1.7 && Math.abs(nearestPlayer.y - e.y) <= 2.2 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.15;
            result.playerDamages.push({
              playerId: nearestPlayer.id,
              amount: ai.attackDamage ?? 3,
              knockbackX: dx / dist,
              knockbackZ: dz / dist,
              attackerKind: e.kind,
            });
          }
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec.width, spec.height, avoidWater, ai.behavior);
        }
        this.stepLandPhysics(e, dt, spec.width, spec.height);
      } else if (ai.behavior === 'predator') {
        const aggro = ai.aggroRadius ?? 16;
        let targetX: number | null = null;
        let targetZ: number | null = null;
        let targetY = e.y;
        let targetPrey: SimEntity | null = null;
        let targetPlayer: LivePlayerState | null = null;
        let bestSq = aggro * aggro;

        if (!nearestPlayer.godMode && nearestDistSq <= bestSq) {
          bestSq = nearestDistSq;
          targetX = nearestPlayer.x;
          targetZ = nearestPlayer.z;
          targetY = nearestPlayer.y;
          targetPlayer = nearestPlayer;
        }

        const preySet = ai.preyKinds;
        if (preySet && preySet.length > 0) {
          this.queryBuf.length = 0;
          this.entityTree.queryRadius(e.x, e.z, aggro, this.queryBuf);
          for (const other of this.queryBuf) {
            if (!preySet.includes(other.kind)) continue;
            const sSq = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
            if (sSq < bestSq) {
              bestSq = sSq;
              targetX = other.x;
              targetZ = other.z;
              targetY = other.y;
              targetPrey = other;
              targetPlayer = null;
            }
          }
        }

        if (targetX !== null && targetZ !== null) {
          const dx = targetX - e.x;
          const dz = targetZ - e.z;
          const d = Math.hypot(dx, dz) || 1;
          const chaseYaw = Math.atan2(-dx, -dz);
          const speed = d > 1.1 ? spec.runSpeed : 0;
          this.steerAroundObstacles(e, chaseYaw, speed, spec.width, spec.height, avoidWater, targetX, targetZ);
          e.state = d <= 1.6 ? 'attack' : 'run';

          if (d <= 1.65 && Math.abs(targetY - e.y) <= 2.0 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.05;
            if (targetPrey) {
              targetPrey.hp -= 4;
              if (targetPrey.hp <= 0) {
                entities.delete(targetPrey.id);
                const drops = getEntityBlueprint(targetPrey.kind).replication.drops;
                for (const dr of drops) {
                  result.drops.push({
                    x: targetPrey.x,
                    y: targetPrey.y + 0.5,
                    z: targetPrey.z,
                    itemType: dr.itemType,
                    count: dr.count,
                  });
                }
              }
            } else if (targetPlayer) {
              result.playerDamages.push({
                playerId: targetPlayer.id,
                amount: ai.attackDamage ?? 2,
                knockbackX: dx / d,
                knockbackZ: dz / d,
                attackerKind: e.kind,
              });
            }
          }
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec.width, spec.height, avoidWater, ai.behavior);
        }
        this.stepLandPhysics(e, dt, spec.width, spec.height);
      } else if (ai.behavior === 'friendly_npc') {
        const fleeR = ai.fleeRadius ?? 11;
        const greetR = ai.greetRadius ?? 4.5;
        let threatX: number | null = null;
        let threatZ: number | null = null;
        let threatSq = fleeR * fleeR;
        this.queryBuf.length = 0;
        this.entityTree.queryRadius(e.x, e.z, fleeR, this.queryBuf);
        for (const other of this.queryBuf) {
          if (other.kind !== 'monster' && other.kind !== 'wolf') continue;
          const dSq = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
          if (dSq < threatSq) {
            threatSq = dSq;
            threatX = other.x;
            threatZ = other.z;
          }
        }

        if (threatX !== null && threatZ !== null) {
          const fleeYaw = Math.atan2(-(e.x - threatX), -(e.z - threatZ));
          this.steerAroundObstacles(e, fleeYaw, spec.runSpeed, spec.width, spec.height, avoidWater);
          e.state = 'flee';
        } else if (nearestDistSq <= greetR * greetR) {
          e.vx = 0;
          e.vz = 0;
          e.targetYaw = Math.atan2(-(nearestPlayer.x - e.x), -(nearestPlayer.z - e.z));
          e.state = 'idle';
        } else if (isNight && this.terrain.isSheltered(e.x, e.y, e.z)) {
          e.vx = 0;
          e.vz = 0;
          e.state = 'sleep';
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec.width, spec.height, avoidWater, ai.behavior);
        }
        this.stepLandPhysics(e, dt, spec.width, spec.height);
      } else {
        // grazer / skittish
        const fleeR = ai.fleeRadius ?? 10;
        let threatX: number | null = null;
        let threatZ: number | null = null;
        let threatDistSq = fleeR * fleeR;

        this.queryBuf.length = 0;
        this.entityTree.queryRadius(e.x, e.z, fleeR, this.queryBuf);
        for (const other of this.queryBuf) {
          if (other.kind !== 'wolf' && other.kind !== 'monster') continue;
          const dSq = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
          if (dSq < threatDistSq) {
            threatDistSq = dSq;
            threatX = other.x;
            threatZ = other.z;
          }
        }
        const playerFleeR = ai.playerFleeRadius ?? 0;
        if (playerFleeR > 0 && nearestDistSq < playerFleeR * playerFleeR) {
          threatX = nearestPlayer.x;
          threatZ = nearestPlayer.z;
        }

        if (threatX !== null && threatZ !== null) {
          const fleeYaw = Math.atan2(-(e.x - threatX), -(e.z - threatZ));
          this.steerAroundObstacles(e, fleeYaw, spec.runSpeed, spec.width, spec.height, avoidWater);
          e.state = 'flee';
        } else if (isNight && ai.behavior === 'graze_herd') {
          e.vx = 0;
          e.vz = 0;
          e.state = 'sleep';
        } else if (isRaining && !this.terrain.isSheltered(e.x, e.y, e.z)) {
          this.stepWander(e, dt, spec.walkSpeed * 0.7, spec.width, spec.height, avoidWater, ai.behavior);
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec.width, spec.height, avoidWater, ai.behavior);
        }

        if (spec.hops && e.onGround && Math.hypot(e.vx, e.vz) > 0.3) {
          e.vy = 4.2;
          e.onGround = false;
        }

        this.stepLandPhysics(e, dt, spec.width, spec.height);
      }

      let diff = e.targetYaw - e.yaw;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      e.yaw += diff * Math.min(1, dt * 8);

      if (Math.abs(e.vx) > 0.05 || Math.abs(e.vy) > 0.05 || Math.abs(e.vz) > 0.05) {
        result.dirty = true;
      }
    }

    return result;
  }
}
