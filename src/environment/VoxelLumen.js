import * as THREE from 'three';
import {
  AIR,
  WATER,
  GLASS,
  WOOD_WINDOW,
  GLASS_WINDOW,
  BERRY_BUSH_RIPE,
  BERRY_BUSH_EMPTY,
  DOOR_BOTTOM_OPEN,
  DOOR_TOP_OPEN
} from '../world/World.js';

const TOTAL_PROBE_DIRS = 48;
const RAYS_PER_FRAME = 16;
const PRIMARY_MAX_DIST = 26;
const SUN_RAY_MAX_DIST = 32;

/**
 * Real-time voxel ray-traced Lumen-style GI probe.
 *
 * Level 1: Traces 3D DDA rays through the voxel grid to measure true sky/ambient
 * openness (replacing the naive single-column overhead check).
 * Level 2 (bounce cycle): From hit surfaces, traces shadow rays toward the
 * active sun/moon direction to compute 1-bounce indirect daylight into sheltered
 * spaces, doorways, and caves.
 */
export class VoxelLumen {
  constructor(world) {
    this.world = world;
    this.dirs = this._buildHemisphereDirs(TOTAL_PROBE_DIRS);
    this.cursor = 0;

    this.skyOpenness = 1.0;
    this.bounceEnergy = 0.0;
    this.bouncePos = new THREE.Vector3();
    this._targetBouncePos = new THREE.Vector3();
  }

  _buildHemisphereDirs(count) {
    const dirs = [];
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < count; i++) {
      // Sample from y = -0.15 (near horizon) up to y = 1.0 (zenith)
      const t = (i + 0.5) / count;
      const y = -0.15 + t * 1.15;
      const r = Math.sqrt(Math.max(0, 1 - y * y));
      const theta = goldenAngle * i;
      const x = Math.cos(theta) * r;
      const z = Math.sin(theta) * r;
      const len = Math.hypot(x, y, z) || 1;
      dirs.push({ x: x / len, y: y / len, z: z / len });
    }
    return dirs;
  }

  _isTransparentPassThrough(type) {
    return (
      type === AIR ||
      type === WATER ||
      type === GLASS ||
      type === WOOD_WINDOW ||
      type === GLASS_WINDOW ||
      type === BERRY_BUSH_RIPE ||
      type === BERRY_BUSH_EMPTY ||
      type === DOOR_BOTTOM_OPEN ||
      type === DOOR_TOP_OPEN
    );
  }

  /**
   * 3D DDA voxel ray marcher.
   * Returns { hit, dist, nx, ny, nz, hx, hy, hz, transmission }.
   */
  traceVoxelRay(ox, oy, oz, dx, dy, dz, maxDist, ignoreStartVoxel = false) {
    let bx = Math.floor(ox);
    let by = Math.floor(oy);
    let bz = Math.floor(oz);

    const stepX = dx >= 0 ? 1 : -1;
    const stepY = dy >= 0 ? 1 : -1;
    const stepZ = dz >= 0 ? 1 : -1;

    const tDeltaX = dx !== 0 ? Math.abs(1 / dx) : 1e9;
    const tDeltaY = dy !== 0 ? Math.abs(1 / dy) : 1e9;
    const tDeltaZ = dz !== 0 ? Math.abs(1 / dz) : 1e9;

    let tMaxX = dx >= 0 ? (bx + 1 - ox) * tDeltaX : (ox - bx) * tDeltaX;
    let tMaxY = dy >= 0 ? (by + 1 - oy) * tDeltaY : (oy - by) * tDeltaY;
    let tMaxZ = dz >= 0 ? (bz + 1 - oz) * tDeltaZ : (oz - bz) * tDeltaZ;

    let t = 0;
    let nx = 0;
    let ny = 0;
    let nz = 0;
    let transmission = 1.0;
    let firstStep = ignoreStartVoxel;

    while (t < maxDist) {
      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          bx += stepX;
          t = tMaxX;
          tMaxX += tDeltaX;
          nx = -stepX;
          ny = 0;
          nz = 0;
        } else {
          bz += stepZ;
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          nx = 0;
          ny = 0;
          nz = -stepZ;
        }
      } else {
        if (tMaxY < tMaxZ) {
          by += stepY;
          t = tMaxY;
          tMaxY += tDeltaY;
          nx = 0;
          ny = -stepY;
          nz = 0;
        } else {
          bz += stepZ;
          t = tMaxZ;
          tMaxZ += tDeltaZ;
          nx = 0;
          ny = 0;
          nz = -stepZ;
        }
      }

      if (t >= maxDist) break;

      if (firstStep) {
        firstStep = false;
        continue;
      }

      const type = this.world.getBlock(bx, by, bz);
      if (this._isTransparentPassThrough(type)) continue;

      if (this.world.isLeaves(type)) {
        transmission *= 0.55;
        if (transmission < 0.12) {
          return {
            hit: true,
            dist: t,
            nx,
            ny,
            nz,
            hx: ox + dx * t,
            hy: oy + dy * t,
            hz: oz + dz * t,
            transmission: 0
          };
        }
        continue;
      }

      if (this.world.isSolid(bx, by, bz)) {
        return {
          hit: true,
          dist: t,
          nx,
          ny,
          nz,
          hx: ox + dx * t,
          hy: oy + dy * t,
          hz: oz + dz * t,
          transmission
        };
      }
    }

    return { hit: false, dist: maxDist, nx: 0, ny: 1, nz: 0, hx: 0, hy: 0, hz: 0, transmission };
  }

  /**
   * Advances one temporal ray-tracing cycle around playerPos and updates
   * smoothed skyOpenness, bounceEnergy, and bouncePos.
   */
  update(dt, playerPos, lightDir) {
    const ox = playerPos.x;
    const oy = playerPos.y + 1.5;
    const oz = playerPos.z;

    let skySum = 0;
    let bounceSum = 0;
    let bxSum = 0;
    let bySum = 0;
    let bzSum = 0;
    let bounceWeightSum = 0;

    for (let i = 0; i < RAYS_PER_FRAME; i++) {
      const dir = this.dirs[this.cursor];
      this.cursor = (this.cursor + 1) % TOTAL_PROBE_DIRS;

      const primary = this.traceVoxelRay(ox, oy, oz, dir.x, dir.y, dir.z, PRIMARY_MAX_DIST, false);
      if (!primary.hit) {
        skySum += primary.transmission;
      } else if (lightDir.y > 0.02) {
        // Level 2 bounce cycle: check if the hit voxel face receives direct sunlight
        const nDotL = primary.nx * lightDir.x + primary.ny * lightDir.y + primary.nz * lightDir.z;
        if (nDotL > 0.05) {
          const sx = primary.hx + primary.nx * 0.05;
          const sy = primary.hy + primary.ny * 0.05;
          const sz = primary.hz + primary.nz * 0.05;
          const sunRay = this.traceVoxelRay(
            sx,
            sy,
            sz,
            lightDir.x,
            lightDir.y,
            lightDir.z,
            SUN_RAY_MAX_DIST,
            false
          );
          if (!sunRay.hit || sunRay.transmission > 0.15) {
            const sunTrans = sunRay.hit ? sunRay.transmission : 1.0;
            const distAtten = 1 / (1 + primary.dist * 0.18);
            const w = nDotL * distAtten * primary.transmission * sunTrans;
            bounceSum += w;
            bxSum += primary.hx * w;
            bySum += primary.hy * w;
            bzSum += primary.hz * w;
            bounceWeightSum += w;
          }
        }
      }
    }

    const sampleSky = Math.min(1, skySum / RAYS_PER_FRAME);
    const sampleBounce = Math.min(1, (bounceSum / RAYS_PER_FRAME) * 3.2);
    const alpha = Math.min(1, dt * 5.5);

    this.skyOpenness += (sampleSky - this.skyOpenness) * alpha;
    this.bounceEnergy += (sampleBounce - this.bounceEnergy) * alpha;

    if (bounceWeightSum > 0.001) {
      this._targetBouncePos.set(
        bxSum / bounceWeightSum,
        bySum / bounceWeightSum,
        bzSum / bounceWeightSum
      );
      if (this.bouncePos.lengthSq() === 0) {
        this.bouncePos.copy(this._targetBouncePos);
      } else {
        this.bouncePos.lerp(this._targetBouncePos, alpha);
      }
    }
  }
}
