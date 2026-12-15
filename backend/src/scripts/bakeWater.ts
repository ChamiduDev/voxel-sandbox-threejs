import { fileURLToPath } from 'node:url';
import { initDatabase, closeDatabase, worldsCol } from '../db/mongo.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';
import {
  CHUNK_SIZE,
  WATER,
  WATER_SOURCE,
  WORLD_SIZE,
  getLegacySeededWaterSourcesInChunk,
  getSolvedPondForCell,
} from '../../../engine/src/world/TerrainGenerator.js';

export function cleanLegacySeededWaterFromStore(
  seed: number,
  store: SparseBlockStore
): { cleanedSources: number; removedBlocks: number } {
  const checkedChunks = new Set<string>();
  const seedPoints: Array<[number, number, number]> = [];

  for (const [bx, by, bz, type] of store.entries()) {
    if (type !== WATER && type !== WATER_SOURCE) continue;
    const cx = Math.floor(bx / CHUNK_SIZE);
    const cy = Math.floor(by / CHUNK_SIZE);
    const cz = Math.floor(bz / CHUNK_SIZE);
    const cKey = `${cx},${cy},${cz}`;
    if (checkedChunks.has(cKey)) continue;
    checkedChunks.add(cKey);
    for (const pt of getLegacySeededWaterSourcesInChunk(seed, cx, cy, cz)) {
      seedPoints.push(pt);
    }
  }

  let cleanedSources = 0;
  let removedBlocks = 0;

  for (const [sx, sy, sz] of seedPoints) {
    const t = store.get(sx, sy, sz);
    if (t !== WATER && t !== WATER_SOURCE) continue;
    cleanedSources++;

    const queue: Array<[number, number, number]> = [[sx, sy, sz]];
    let head = 0;
    while (head < queue.length) {
      const [x, y, z] = queue[head++];
      const cur = store.get(x, y, z);
      if (cur !== WATER && cur !== WATER_SOURCE) continue;
      store.delete(x, y, z);
      removedBlocks++;

      for (const [nx, ny, nz] of [
        [x + 1, y, z],
        [x - 1, y, z],
        [x, y + 1, z],
        [x, y - 1, z],
        [x, y, z + 1],
        [x, y, z - 1],
      ]) {
        const nt = store.get(nx, ny, nz);
        if (nt === WATER || nt === WATER_SOURCE) {
          queue.push([nx, ny, nz]);
        }
      }
    }
  }

  return { cleanedSources, removedBlocks };
}

export function verifySeedPonds(seed: number): { ponds: number; elapsedMs: number } {
  const t0 = Date.now();
  const CELL = 24;
  const maxCell = Math.floor(WORLD_SIZE / CELL);
  let ponds = 0;
  for (let cz = 0; cz < maxCell; cz++) {
    for (let cx = 0; cx < maxCell; cx++) {
      if (getSolvedPondForCell(seed, cx, cz)) {
        ponds++;
      }
    }
  }
  return { ponds, elapsedMs: Date.now() - t0 };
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
      console.log('[bake:water] No matching world documents found.');
      return;
    }

    for (const doc of docs) {
      const store = new SparseBlockStore();
      if (Array.isArray(doc.modifiedChunks)) {
        store.load(doc.modifiedChunks);
      }
      const { cleanedSources, removedBlocks } = cleanLegacySeededWaterFromStore(doc.seed, store);
      const { ponds, elapsedMs } = verifySeedPonds(doc.seed);

      await worldsCol().updateOne(
        { id: doc.id },
        {
          $set: {
            modifiedChunks: store.serialize(),
            waterBakeVersion: 2,
            updatedAt: new Date(),
          },
        }
      );

      console.log(
        `[bake:water] Map "${doc.id}" (seed=${doc.seed}): cleaned ${cleanedSources} legacy source(s), removed ${removedBlocks} stale block(s), verified ${ponds} flat pond(s) in ${elapsedMs}ms.`
      );
    }
  } finally {
    await closeDatabase();
  }
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isEntryPoint) {
  main().catch((err) => {
    console.error('[bake:water] Failed:', err);
    process.exit(1);
  });
}
