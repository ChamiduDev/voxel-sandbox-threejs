import { fileURLToPath } from 'node:url';
import { CHUNK_SIZE, WATER, WATER_SOURCE } from '../../../engine/src/world/TerrainGenerator.js';
import { closeDatabase, initDatabase, worldsCol } from '../db/mongo.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';

/**
 * Finds each connected component of modified WATER blocks in a SparseBlockStore
 * that lacks a WATER_SOURCE and converts one randomly selected block per
 * component into a WATER_SOURCE.
 */
export function migrateWaterComponents(store: SparseBlockStore): { components: number; converted: number } {
  const waterCells = new Map<string, [number, number, number, number]>();

  for (const [chunkKey, entries] of store.serialize()) {
    const [cx, cy, cz] = chunkKey.split(',').map(Number);
    const baseX = cx * CHUNK_SIZE;
    const baseY = cy * CHUNK_SIZE;
    const baseZ = cz * CHUNK_SIZE;

    for (const [packed, type] of entries) {
      if (type !== WATER && type !== WATER_SOURCE) continue;
      const lx = packed & 15;
      const lz = (packed >> 4) & 15;
      const ly = (packed >> 8) & 15;
      const wx = baseX + lx;
      const wy = baseY + ly;
      const wz = baseZ + lz;
      waterCells.set(`${wx},${wy},${wz}`, [wx, wy, wz, type]);
    }
  }

  const visited = new Set<string>();
  let components = 0;
  let converted = 0;

  for (const [startKey, startCell] of waterCells.entries()) {
    if (visited.has(startKey)) continue;
    visited.add(startKey);

    const queue: Array<[number, number, number, number]> = [startCell];
    const waterCandidates: Array<[number, number, number]> = [];
    let hasSource = false;
    let head = 0;

    while (head < queue.length) {
      const [cx, cy, cz, type] = queue[head++];
      if (type === WATER_SOURCE) {
        hasSource = true;
      } else {
        waterCandidates.push([cx, cy, cz]);
      }

      for (const [nx, ny, nz] of [
        [cx + 1, cy, cz],
        [cx - 1, cy, cz],
        [cx, cy + 1, cz],
        [cx, cy - 1, cz],
        [cx, cy, cz + 1],
        [cx, cy, cz - 1],
      ]) {
        const nk = `${nx},${ny},${nz}`;
        if (visited.has(nk)) continue;
        const nb = waterCells.get(nk);
        if (!nb) continue;
        visited.add(nk);
        queue.push(nb);
      }
    }

    components++;
    if (!hasSource && waterCandidates.length > 0) {
      const pick = waterCandidates[Math.floor(Math.random() * waterCandidates.length)];
      store.set(pick[0], pick[1], pick[2], WATER_SOURCE);
      converted++;
    }
  }

  return { components, converted };
}

function parseMapIdArg(argv: string[]): string | null {
  const idx = argv.indexOf('--mapId');
  if (idx !== -1 && typeof argv[idx + 1] === 'string' && argv[idx + 1].trim()) {
    return argv[idx + 1].trim();
  }
  return null;
}

async function main(): Promise<void> {
  const targetMapId = parseMapIdArg(process.argv.slice(2));
  await initDatabase();

  try {
    const filter = targetMapId ? { id: targetMapId } : {};
    const docs = await worldsCol().find(filter).toArray();

    if (docs.length === 0) {
      console.log('[migrate:water] No matching world documents found.');
      return;
    }

    let totalConverted = 0;
    for (const doc of docs) {
      const store = new SparseBlockStore();
      if (Array.isArray(doc.modifiedChunks)) {
        store.load(doc.modifiedChunks);
      }
      const { components, converted } = migrateWaterComponents(store);
      if (converted > 0) {
        await worldsCol().updateOne(
          { id: doc.id },
          { $set: { modifiedChunks: store.serialize(), updatedAt: new Date() } }
        );
      }
      totalConverted += converted;
      console.log(
        `[migrate:water] Map "${doc.id}": ${components} water component(s), ${converted} converted to WATER_SOURCE.`
      );
    }

    console.log(`[migrate:water] Done. Total WATER_SOURCE blocks created: ${totalConverted}`);
  } finally {
    await closeDatabase();
  }
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isEntryPoint) {
  main().catch((err) => {
    console.error('[migrate:water] Migration failed:', err);
    process.exit(1);
  });
}
