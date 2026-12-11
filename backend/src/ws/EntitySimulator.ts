import { v4 as uuidv4 } from 'uuid';
import { EntityAnimState, LiveEntityState, LivePlayerState } from '../types.js';
import {
  GRASS,
  TerrainQuery,
  WATER,
  WATER_LEVEL,
  WORLD_HEIGHT,
  WORLD_SIZE,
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

interface SpeciesSpec {
  width: number;
  height: number;
  maxHp: number;
  walkSpeed: number;
  runSpeed: number;
  locomotion: 'land' | 'fly' | 'swim';
}

export const SPECIES_CONFIG: Record<string, SpeciesSpec> = {
  sheep: { width: 0.8, height: 1.1, maxHp: 10, walkSpeed: 1.15, runSpeed: 2.8, locomotion: 'land' },
  wolf: { width: 0.75, height: 0.95, maxHp: 14, walkSpeed: 1.45, runSpeed: 3.35, locomotion: 'land' },
  monster: { width: 0.75, height: 1.85, maxHp: 20, walkSpeed: 1.3, runSpeed: 2.85, locomotion: 'land' },
  rabbit: { width: 0.45, height: 0.55, maxHp: 6, walkSpeed: 1.6, runSpeed: 3.6, locomotion: 'land' },
  deer: { width: 0.85, height: 1.55, maxHp: 14, walkSpeed: 1.35, runSpeed: 3.7, locomotion: 'land' },
  bird: { width: 0.4, height: 0.4, maxHp: 5, walkSpeed: 3.6, runSpeed: 4.8, locomotion: 'fly' },
  fish: { width: 0.45, height: 0.35, maxHp: 4, walkSpeed: 1.7, runSpeed: 2.5, locomotion: 'swim' },
  npc: { width: 0.65, height: 1.8, maxHp: 20, walkSpeed: 1.45, runSpeed: 2.5, locomotion: 'land' },
};

const GRAVITY = 26;
const SIMULATION_RADIUS = 500;

export class EntitySimulator {
  private readonly terrain: TerrainQuery;

  constructor(terrain: TerrainQuery) {
    this.terrain = terrain;
  }

  getSpec(kind: string): SpeciesSpec {
    return SPECIES_CONFIG[kind] ?? SPECIES_CONFIG.sheep;
  }

  createEntity(
    kind: string,
    x: number,
    y: number,
    z: number,
    variant?: string
  ): SimEntity {
    const spec = this.getSpec(kind);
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
      state: kind === 'bird' ? 'fly' : kind === 'fish' ? 'swim' : 'idle',
      variant,
      targetId: null,
      wanderTimer: 1 + Math.random() * 3,
      targetYaw: Math.random() * Math.PI * 2,
      attackCooldown: 0,
      stateTimer: 1 + Math.random() * 4,
      onGround: false,
      inWater: kind === 'fish',
      steppedThisTick: false,
      homeY: y,
    };
  }

  ensureWildlifeNear(
    entities: Map<string, SimEntity>,
    px: number,
    py: number,
    pz: number,
    isNight: boolean
  ): boolean {
    const counts: Record<string, number> = {
      sheep: 0,
      wolf: 0,
      monster: 0,
      rabbit: 0,
      deer: 0,
      bird: 0,
      fish: 0,
      npc: 0,
    };

    for (const e of entities.values()) {
      const dSq = (e.x - px) ** 2 + (e.z - pz) ** 2;
      if (dSq <= 55 * 55 && counts[e.kind] !== undefined) {
        counts[e.kind]++;
      }
    }

    let spawnedAny = false;

    const trySpawn = (kind: string, minDist: number, maxDist: number, variant?: string): boolean => {
      for (let attempt = 0; attempt < 25; attempt++) {
        const ang = Math.random() * Math.PI * 2;
        const dist = minDist + Math.random() * (maxDist - minDist);
        const x = Math.max(4, Math.min(WORLD_SIZE - 5, Math.floor(px + Math.cos(ang) * dist) + 0.5));
        const z = Math.max(4, Math.min(WORLD_SIZE - 5, Math.floor(pz + Math.sin(ang) * dist) + 0.5));
        const bx = Math.floor(x);
        const bz = Math.floor(z);

        if (kind === 'fish') {
          if (!this.terrain.isWater(bx, WATER_LEVEL, bz)) continue;
          const depthOk = this.terrain.isWater(bx, WATER_LEVEL - 1, bz);
          const spawnY = depthOk ? WATER_LEVEL - 0.6 : WATER_LEVEL + 0.1;
          const ent = this.createEntity(kind, x, spawnY, z);
          entities.set(ent.id, ent);
          return true;
        }

        const groundY = this.terrain.getWalkableGroundY(x, z, py, 2);
        if (groundY === null) continue;
        if (groundY <= WATER_LEVEL + 0.5) continue;

        if (kind === 'bird') {
          const flyY = Math.min(WORLD_HEIGHT - 4, groundY + 4 + Math.random() * 6);
          const ent = this.createEntity(kind, x, flyY, z, variant);
          ent.homeY = groundY;
          entities.set(ent.id, ent);
          return true;
        }

        if (kind === 'sheep' || kind === 'deer') {
          const floorBlock = this.terrain.getBlock(bx, Math.floor(groundY - 1), bz);
          if (floorBlock !== GRASS) continue;
        }

        const spec = this.getSpec(kind);
        if (this.collidesAt(x, groundY, z, spec.width, spec.height)) continue;

        const ent = this.createEntity(kind, x, groundY, z, variant);
        entities.set(ent.id, ent);
        return true;
      }
      return false;
    };

    const targets: Array<[string, number, number, number, string | undefined]> = [
      ['sheep', 4, 10, 32, undefined],
      ['rabbit', 3, 8, 28, undefined],
      ['deer', 2, 12, 38, undefined],
      ['bird', isNight ? 1 : 4, 10, 36, Math.random() < 0.5 ? 'songbird' : 'jay'],
      ['fish', 4, 8, 40, undefined],
      ['npc', 1, 8, 24, Math.random() < 0.6 ? 'trader' : 'scout'],
    ];

    if (!isNight) {
      targets.push(['wolf', 1, 16, 40, undefined]);
    } else {
      targets.push(['monster', 4, 14, 34, undefined]);
    }

    for (const [kind, targetCount, minD, maxD, variant] of targets) {
      let guard = 0;
      while (counts[kind] < targetCount && guard < 6) {
        guard++;
        if (trySpawn(kind, minD, maxD, variant)) {
          counts[kind]++;
          spawnedAny = true;
        } else {
          break;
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

  /**
   * Moves an entity along a single axis with strict 1-block step-up (no vertical tree climbing).
   */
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

        // Strict 1-block step-up: at most once per tick, only if grounded or in water,
        // and never stepping onto tree leaves or climbing multiple blocks.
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

  /**
   * Checks if moving in (dirX, dirZ) hits a 2+ block wall/tree trunk, steep cliff, or deep water.
   */
  private isDirectionBlocked(e: SimEntity, dirX: number, dirZ: number, spec: SpeciesSpec, avoidWater: boolean): boolean {
    const probeDist = spec.width * 0.5 + 0.85;
    const px = e.x + dirX * probeDist;
    const pz = e.z + dirZ * probeDist;

    if (px < 3 || pz < 3 || px >= WORLD_SIZE - 3 || pz >= WORLD_SIZE - 3) return true;

    const baseFeetY = Math.floor(e.y);
    // Check if 2+ blocks high obstacle blocks us (can't step up 1 block)
    const blockedAtFeet = this.collidesAt(px, e.y + 0.1, pz, spec.width * 0.8, spec.height);
    if (blockedAtFeet) {
      const canStepOne = !this.collidesAt(px, baseFeetY + 1.05, pz, spec.width * 0.8, spec.height);
      const floorType = this.terrain.getBlock(Math.floor(px), baseFeetY, Math.floor(pz));
      if (!canStepOne || this.terrain.isLeaves(floorType)) {
        return true;
      }
    }

    // Cliff / deep water check
    const bx = Math.floor(px);
    const bz = Math.floor(pz);
    if (avoidWater && this.terrain.isWater(bx, baseFeetY, bz)) return true;

    let hasFloorNearby = false;
    for (let dy = 0; dy <= 2; dy++) {
      if (this.terrain.isSolid(bx, baseFeetY - 1 - dy, bz)) {
        hasFloorNearby = true;
        break;
      }
      if (!avoidWater && this.terrain.isWater(bx, baseFeetY - 1 - dy, bz)) {
        hasFloorNearby = true;
        break;
      }
    }
    return !hasFloorNearby;
  }

  private steerAroundObstacles(e: SimEntity, desiredYaw: number, speed: number, spec: SpeciesSpec, avoidWater: boolean): void {
    const offsets = [0, 0.55, -0.55, 1.1, -1.1, 1.75, -1.75, Math.PI];
    for (const off of offsets) {
      const testYaw = desiredYaw + off;
      const dx = -Math.sin(testYaw);
      const dz = -Math.cos(testYaw);
      if (!this.isDirectionBlocked(e, dx, dz, spec, avoidWater)) {
        e.targetYaw = testYaw;
        e.vx = dx * speed;
        e.vz = dz * speed;
        return;
      }
    }
    // Boxed in: pause briefly
    e.vx = 0;
    e.vz = 0;
  }

  private stepLandPhysics(e: SimEntity, dt: number, spec: SpeciesSpec): void {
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

    this.moveAxisWithStep(e, 'x', effVx * dt, spec.width, spec.height);
    this.moveAxisWithStep(e, 'z', effVz * dt, spec.width, spec.height);

    e.onGround = false;
    this.moveAxisWithStep(e, 'y', e.vy * dt, spec.width, spec.height);

    e.x = Math.max(2, Math.min(WORLD_SIZE - 2, e.x));
    e.z = Math.max(2, Math.min(WORLD_SIZE - 2, e.z));
    if (e.y < 1) {
      e.y = 1.02;
      e.vy = 0;
      e.onGround = true;
    }
  }

  private stepFlyPhysics(e: SimEntity, dt: number, isNight: boolean, isRaining: boolean): void {
    const groundY = this.terrain.getWalkableGroundY(e.x, e.z, e.homeY, 2) ?? WATER_LEVEL + 2;
    e.homeY = groundY;

    if (isNight || isRaining) {
      e.state = 'perch';
      e.vx *= 0.85;
      e.vz *= 0.85;
      const perchY = groundY + 0.1;
      e.vy = (perchY - e.y) * 2.5;
    } else {
      e.state = 'fly';
      const targetFlyY = Math.min(WORLD_HEIGHT - 3, groundY + 5.5 + Math.sin(e.stateTimer * 1.5) * 2.0);
      e.vy = (targetFlyY - e.y) * 2.0;
    }

    const nx = e.x + e.vx * dt;
    const nz = e.z + e.vz * dt;
    const ny = Math.max(groundY, Math.min(WORLD_HEIGHT - 2, e.y + e.vy * dt));
    if (!this.collidesAt(nx, ny, nz, 0.4, 0.4)) {
      e.x = Math.max(2, Math.min(WORLD_SIZE - 2, nx));
      e.y = ny;
      e.z = Math.max(2, Math.min(WORLD_SIZE - 2, nz));
    } else {
      e.targetYaw += Math.PI * 0.75;
      e.vx = -Math.sin(e.targetYaw) * 2.5;
      e.vz = -Math.cos(e.targetYaw) * 2.5;
    }
  }

  private stepSwimPhysics(e: SimEntity, dt: number): void {
    e.state = 'swim';
    const nx = e.x + e.vx * dt;
    const nz = e.z + e.vz * dt;
    const bx = Math.floor(nx);
    const bz = Math.floor(nz);

    if (this.terrain.isWater(bx, Math.floor(e.y), bz) && !this.terrain.isSolid(bx, Math.floor(e.y), bz)) {
      e.x = Math.max(2, Math.min(WORLD_SIZE - 2, nx));
      e.z = Math.max(2, Math.min(WORLD_SIZE - 2, nz));
    } else {
      e.targetYaw += Math.PI * 0.75 + (Math.random() - 0.5);
      e.vx = -Math.sin(e.targetYaw) * 1.4;
      e.vz = -Math.cos(e.targetYaw) * 1.4;
    }

    const targetWaterY = WATER_LEVEL - 0.4 + Math.sin(e.stateTimer * 2) * 0.25;
    const ny = Math.max(2, Math.min(WATER_LEVEL + 0.05, e.y + (targetWaterY - e.y) * Math.min(1, dt * 3)));
    if (this.terrain.isWater(Math.floor(e.x), Math.floor(ny), Math.floor(e.z))) {
      e.y = ny;
    }
  }

  private stepWander(e: SimEntity, dt: number, speed: number, spec: SpeciesSpec, avoidWater: boolean): void {
    e.wanderTimer -= dt;
    if (e.wanderTimer <= 0) {
      if (Math.random() < 0.68) {
        const yaw = e.yaw + (Math.random() - 0.5) * Math.PI * 1.6;
        this.steerAroundObstacles(e, yaw, speed, spec, avoidWater);
        e.wanderTimer = 2.0 + Math.random() * 3.0;
        e.state = 'walk';
      } else {
        e.vx = 0;
        e.vz = 0;
        e.wanderTimer = 1.4 + Math.random() * 2.4;
        e.state = e.kind === 'sheep' || e.kind === 'deer' ? 'graze' : 'idle';
      }
    } else if (Math.abs(e.vx) > 0.05 || Math.abs(e.vz) > 0.05) {
      const curSpd = Math.hypot(e.vx, e.vz);
      this.steerAroundObstacles(e, e.targetYaw, curSpd, spec, avoidWater);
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

      const spec = this.getSpec(e.kind);

      if (e.kind === 'bird') {
        if (!isNight && !isRaining) {
          this.stepWander(e, dt, spec.walkSpeed, spec, false);
        }
        this.stepFlyPhysics(e, dt, isNight, isRaining);
      } else if (e.kind === 'fish') {
        this.stepWander(e, dt, spec.walkSpeed, spec, false);
        this.stepSwimPhysics(e, dt);
      } else if (e.kind === 'monster') {
        if (!nearestPlayer.godMode && nearestDistSq <= 18 * 18) {
          const dx = nearestPlayer.x - e.x;
          const dz = nearestPlayer.z - e.z;
          const dist = Math.hypot(dx, dz) || 1;
          const chaseYaw = Math.atan2(-dx, -dz);
          const speed = dist > 1.25 ? spec.runSpeed : 0;
          this.steerAroundObstacles(e, chaseYaw, speed, spec, true);
          e.state = dist <= 1.7 ? 'attack' : 'run';

          if (dist <= 1.7 && Math.abs(nearestPlayer.y - e.y) <= 2.2 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.15;
            result.playerDamages.push({
              playerId: nearestPlayer.id,
              amount: 3,
              knockbackX: dx / dist,
              knockbackZ: dz / dist,
              attackerKind: 'monster',
            });
          }
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec, true);
        }
        this.stepLandPhysics(e, dt, spec);
      } else if (e.kind === 'wolf') {
        let targetX: number | null = null;
        let targetZ: number | null = null;
        let targetY = e.y;
        let targetPrey: SimEntity | null = null;
        let targetPlayer: LivePlayerState | null = null;
        let bestSq = 16 * 16;

        if (!nearestPlayer.godMode && nearestDistSq <= bestSq) {
          bestSq = nearestDistSq;
          targetX = nearestPlayer.x;
          targetZ = nearestPlayer.z;
          targetY = nearestPlayer.y;
          targetPlayer = nearestPlayer;
        }

        for (const other of entities.values()) {
          if (other.kind !== 'sheep' && other.kind !== 'rabbit') continue;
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

        if (targetX !== null && targetZ !== null) {
          const dx = targetX - e.x;
          const dz = targetZ - e.z;
          const d = Math.hypot(dx, dz) || 1;
          const chaseYaw = Math.atan2(-dx, -dz);
          const speed = d > 1.1 ? spec.runSpeed : 0;
          this.steerAroundObstacles(e, chaseYaw, speed, spec, true);
          e.state = d <= 1.6 ? 'attack' : 'run';

          if (d <= 1.65 && Math.abs(targetY - e.y) <= 2.0 && e.attackCooldown <= 0) {
            e.attackCooldown = 1.05;
            if (targetPrey) {
              targetPrey.hp -= 4;
              if (targetPrey.hp <= 0) {
                entities.delete(targetPrey.id);
                result.drops.push({
                  x: targetPrey.x,
                  y: targetPrey.y + 0.5,
                  z: targetPrey.z,
                  itemType: 103, // FOOD_RAW_MEAT
                  count: 1,
                });
              }
            } else if (targetPlayer) {
              result.playerDamages.push({
                playerId: targetPlayer.id,
                amount: 2,
                knockbackX: dx / d,
                knockbackZ: dz / d,
                attackerKind: 'wolf',
              });
            }
          }
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec, true);
        }
        this.stepLandPhysics(e, dt, spec);
      } else if (e.kind === 'rabbit' || e.kind === 'deer' || e.kind === 'sheep') {
        // Flee from nearby predators (or close players for rabbit/deer)
        let threatX: number | null = null;
        let threatZ: number | null = null;
        let threatDistSq = e.kind === 'sheep' ? 10 * 10 : 12 * 12;

        for (const other of entities.values()) {
          if (other.kind !== 'wolf' && other.kind !== 'monster') continue;
          const dSq = (other.x - e.x) ** 2 + (other.z - e.z) ** 2;
          if (dSq < threatDistSq) {
            threatDistSq = dSq;
            threatX = other.x;
            threatZ = other.z;
          }
        }
        if ((e.kind === 'rabbit' || e.kind === 'deer') && nearestDistSq < 7 * 7) {
          threatX = nearestPlayer.x;
          threatZ = nearestPlayer.z;
        }

        if (threatX !== null && threatZ !== null) {
          const awayX = e.x - threatX;
          const awayZ = e.z - threatZ;
          const fleeYaw = Math.atan2(-awayX, -awayZ);
          this.steerAroundObstacles(e, fleeYaw, spec.runSpeed, spec, true);
          e.state = 'flee';
        } else if (isNight && (e.kind === 'sheep' || e.kind === 'deer')) {
          e.vx = 0;
          e.vz = 0;
          e.state = 'sleep';
        } else if (isRaining && !this.terrain.isSheltered(e.x, e.y, e.z)) {
          this.stepWander(e, dt, spec.walkSpeed * 0.7, spec, true);
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec, true);
        }

        // Rabbits hop when moving on ground
        if (e.kind === 'rabbit' && e.onGround && Math.hypot(e.vx, e.vz) > 0.3) {
          e.vy = 4.2;
          e.onGround = false;
        }

        this.stepLandPhysics(e, dt, spec);
      } else if (e.kind === 'npc') {
        // Friendly NPC: avoid monsters/wolves, greet close players, shelter at night/rain
        let threatX: number | null = null;
        let threatZ: number | null = null;
        let threatSq = 11 * 11;
        for (const other of entities.values()) {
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
          this.steerAroundObstacles(e, fleeYaw, spec.runSpeed, spec, true);
          e.state = 'flee';
        } else if (nearestDistSq <= 4.5 * 4.5) {
          // Face nearby player to greet/trade
          e.vx = 0;
          e.vz = 0;
          e.targetYaw = Math.atan2(-(nearestPlayer.x - e.x), -(nearestPlayer.z - e.z));
          e.state = 'idle';
        } else if (isNight && this.terrain.isSheltered(e.x, e.y, e.z)) {
          e.vx = 0;
          e.vz = 0;
          e.state = 'sleep';
        } else {
          this.stepWander(e, dt, spec.walkSpeed, spec, true);
        }
        this.stepLandPhysics(e, dt, spec);
      } else {
        this.stepWander(e, dt, spec.walkSpeed, spec, true);
        this.stepLandPhysics(e, dt, spec);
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
