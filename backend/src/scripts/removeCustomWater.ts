import { fileURLToPath } from 'node:url';
import { CHUNK_SIZE, WATER, WATER_SOURCE } from '../../../engine/src/world/TerrainGenerator.js';
import { closeDatabase, initDatabase, worldsCol } from '../db/mongo.js';
import { SparseBlockStore } from '../world/SparseBlockStore.js';

/**
 * Removes all custom-made WATER and WATER_SOURCE blocks from a SparseBlockStore
 * (preserving all other modified blocks). Returns the number of removed water blocks.
 */
export function removeCustomWaterFromStore(store: SparseBlockStore): number {
  const keptChunks: Array<[string, Array<[number, number]>]> = [];
  let removed = 0;

  for (const [chunkKey, entries] of store.serialize()) {
    const keptEntries: Array<[number, number]> = [];
    for (const [packed, type] of entries) {
      if (type === WATER || type === WATER_SOURCE) {
        removed++;
      } else {
        keptEntries.push([packed, type]);
      }
    }
    if (keptEntries.length > 0) {
      keptChunks.push([chunkKey, keptEntries]);
    }
  }

  if (removed > 0) {
    store.clear();
    store.load(keptChunks);
  }
  return removed;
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
      console.log('[migrate:remove-water] No matching world documents found.');
      return;
    }

    let totalRemoved = 0;
    for (const doc of docs) {
      const store = new SparseBlockStore();
      if (Array.isArray(doc.modifiedChunks)) {
        store.load(doc.modifiedChunks);
      }
      const removed = removeCustomWaterFromStore(store);
      if (removed > 0) {
        await worldsCol().updateOne(
          { id: doc.id },
          { $set: { modifiedChunks: store.serialize(), updatedAt: new Date() } }
        );
      }
      totalRemoved += removed;
      console.log(
        `[migrate:remove-water] Map "${doc.id}": removed ${removed} custom WATER/WATER_SOURCE block(s) (chunkSize=${CHUNK_SIZE}).`
      );
    }

    console.log(`[migrate:remove-water] Done. Total custom water blocks removed: ${totalRemoved}`);
  } finally {
    await closeDatabase();
  }
}

const isEntryPoint = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isEntryPoint) {
  main().catch((err) => {
    console.error('[migrate:remove-water] Migration failed:', err);
    process.exit(1);
  });
}
