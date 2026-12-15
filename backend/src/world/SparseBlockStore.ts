import { CHUNK_SIZE } from '../../../engine/src/world/TerrainGenerator.js';

/**
 * Memory-efficient sparse voxel delta store:
 * Groups modified blocks by cubic chunk key "cx,cy,cz" and packs local (lx,ly,lz)
 * into a 12-bit integer (0..4095) instead of allocating "x,y,z" string keys.
 */
export class SparseBlockStore {
  private chunks = new Map<string, Map<number, number>>();
  private count = 0;

  private coords(x: number, y: number, z: number) {
    const bx = Math.floor(x);
    const by = Math.floor(y);
    const bz = Math.floor(z);
    const cx = Math.floor(bx / CHUNK_SIZE);
    const cy = Math.floor(by / CHUNK_SIZE);
    const cz = Math.floor(bz / CHUNK_SIZE);
    const lx = bx - cx * CHUNK_SIZE;
    const ly = by - cy * CHUNK_SIZE;
    const lz = bz - cz * CHUNK_SIZE;
    const packed = lx | (lz << 4) | (ly << 8);
    return { key: `${cx},${cy},${cz}`, cx, cy, cz, packed };
  }

  get(x: number, y: number, z: number): number | undefined {
    const { key, packed } = this.coords(x, y, z);
    return this.chunks.get(key)?.get(packed);
  }

  set(x: number, y: number, z: number, type: number): void {
    const { key, packed } = this.coords(x, y, z);
    let chunk = this.chunks.get(key);
    if (!chunk) {
      chunk = new Map<number, number>();
      this.chunks.set(key, chunk);
    }
    if (!chunk.has(packed)) this.count++;
    chunk.set(packed, type);
  }

  delete(x: number, y: number, z: number): boolean {
    const { key, packed } = this.coords(x, y, z);
    const chunk = this.chunks.get(key);
    if (!chunk || !chunk.has(packed)) return false;
    chunk.delete(packed);
    this.count--;
    if (chunk.size === 0) this.chunks.delete(key);
    return true;
  }

  *entries(): IterableIterator<[number, number, number, number]> {
    for (const [key, chunk] of this.chunks.entries()) {
      const [cx, cy, cz] = key.split(',').map(Number);
      const baseX = cx * CHUNK_SIZE;
      const baseY = cy * CHUNK_SIZE;
      const baseZ = cz * CHUNK_SIZE;
      for (const [packed, type] of chunk.entries()) {
        const lx = packed & 15;
        const lz = (packed >> 4) & 15;
        const ly = (packed >> 8) & 15;
        yield [baseX + lx, baseY + ly, baseZ + lz, type];
      }
    }
  }

  clear(): void {
    this.chunks.clear();
    this.count = 0;
  }

  get size(): number {
    return this.count;
  }

  getDeltasInWindow(
    centerCx: number,
    centerCy: number,
    centerCz: number,
    radius: number,
    yRadius: number
  ): Array<[number, number, number, number]> {
    const out: Array<[number, number, number, number]> = [];
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        for (let dy = -yRadius; dy <= yRadius; dy++) {
          const cx = centerCx + dx;
          const cy = centerCy + dy;
          const cz = centerCz + dz;
          const chunk = this.chunks.get(`${cx},${cy},${cz}`);
          if (!chunk) continue;
          const baseX = cx * CHUNK_SIZE;
          const baseY = cy * CHUNK_SIZE;
          const baseZ = cz * CHUNK_SIZE;
          for (const [packed, type] of chunk.entries()) {
            const lx = packed & 15;
            const lz = (packed >> 4) & 15;
            const ly = (packed >> 8) & 15;
            out.push([baseX + lx, baseY + ly, baseZ + lz, type]);
          }
        }
      }
    }
    return out;
  }

  serialize(): Array<[string, Array<[number, number]>]> {
    const out: Array<[string, Array<[number, number]>]> = [];
    for (const [key, map] of this.chunks.entries()) {
      if (map.size > 0) {
        out.push([key, Array.from(map.entries())]);
      }
    }
    return out;
  }

  load(data: Array<[string, Array<[number, number]>]> | Array<[number, number, number, number]> | undefined): void {
    this.clear();
    if (!Array.isArray(data)) return;
    for (const entry of data) {
      if (!Array.isArray(entry)) continue;
      if (typeof entry[0] === 'string' && Array.isArray(entry[1])) {
        const map = new Map<number, number>();
        for (const [packed, type] of entry[1]) {
          map.set(packed, type);
          this.count++;
        }
        if (map.size > 0) this.chunks.set(entry[0], map);
      } else if (entry.length >= 4 && typeof entry[0] === 'number') {
        this.set(entry[0], entry[1] as number, entry[2] as number, entry[3] as number);
      }
    }
  }
}
