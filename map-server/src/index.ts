import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';
import { Db, MongoClient } from 'mongodb';
import { validateMapJson } from './validation.js';
import {
  CHUNK_SIZE,
  CHUNKS_PER_AXIS,
  MAX_Y,
  MIN_Y,
  SPAWN_X,
  SPAWN_Z,
  WORLD_SIZE,
  cubicChunkIndex,
  generateCubicChunk,
  getSurfaceHeight,
} from './terrain/TerrainGenerator.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceRoot = path.resolve(__dirname, '..');

const port = Number(process.env.PORT || 12047);
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:12045';
const dataDir = path.resolve(serviceRoot, process.env.DATA_DIR || '../backend/data');
const jwtSecret = process.env.JWT_SECRET || 'dev-insecure-secret-change-me';
const mongoUri = process.env.MONGODB_URI || 'mongodb://192.168.1.4:27017/?replicaSet=rs0';
const dbName = process.env.DB_NAME || 'voxel_sandbox';

let mongoClient: MongoClient | null = null;
let db: Db | null = null;

async function getDb(): Promise<Db> {
  if (!db) {
    console.log(`[map-server] Connecting to MongoDB (${mongoUri})...`);
    const useDirect = !mongoUri.includes(',') && !mongoUri.includes('directConnection=');
    mongoClient = new MongoClient(mongoUri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      ...(useDirect ? { directConnection: true } : {}),
    });
    await mongoClient.connect();
    db = mongoClient.db(dbName);
    console.log(`[map-server] Connected to MongoDB database "${dbName}"`);
  }
  return db;
}

interface AuthPayload {
  playerId: string;
  username: string;
}

interface AuthenticatedRequest extends Request {
  user?: AuthPayload;
}

function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing Authorization header' });
    return;
  }
  try {
    req.user = jwt.verify(header.slice('Bearer '.length).trim(), jwtSecret) as AuthPayload;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

async function verifyMapMembership(mapId: string, playerId: string): Promise<boolean> {
  const database = await getDb();
  const doc = await database.collection('map_members').findOne({ mapId, playerId });
  return Boolean(doc);
}

function resolveMapPath(mapId: string): string {
  const safeId = mapId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(dataDir, 'maps', `${safeId}.json`);
}

function resolveChunksDir(mapId: string): string {
  const safeId = mapId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(dataDir, 'maps', `${safeId}_chunks`);
}

const app = express();
const allowedOrigins = corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length > 1 ? allowedOrigins : allowedOrigins[0], credentials: true }));
app.use(express.json({ limit: '25mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'voxel-sandbox-map-server', dataDir });
});

function fnv1a32(buf: Buffer): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < buf.length; i++) {
    hash = Math.imul(hash ^ buf[i], 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

const MIME_BY_EXT: Record<string, string> = {
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
};

/**
 * GET /resources/manifest
 * Lists all sound resources in backend/data/sounds with their FNV-1a 32-bit hash for Wasm verification.
 */
app.get('/resources/manifest', async (_req: Request, res: Response): Promise<void> => {
  try {
    const soundsDir = path.join(dataDir, 'sounds');
    await fs.mkdir(soundsDir, { recursive: true });
    const entries = await fs.readdir(soundsDir);

    const files = [];
    for (const filename of entries.sort()) {
      const ext = path.extname(filename).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType) continue;

      const fullPath = path.join(soundsDir, filename);
      const buf = await fs.readFile(fullPath);
      const hash = fnv1a32(buf).toString(16).padStart(8, '0');
      const id = path.basename(filename, ext);
      files.push({
        id,
        filename,
        hash,
        sizeBytes: buf.length,
        mimeType,
        url: `/resources/files/${encodeURIComponent(filename)}`,
      });
    }

    res.json({ files });
  } catch (err) {
    console.error('GET /resources/manifest error:', err);
    res.status(500).json({ error: 'Failed to read resource manifest' });
  }
});

/**
 * GET /resources/files/:filename
 * Streams a sound resource file to the client.
 */
app.get('/resources/files/:filename', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawName = String(req.params.filename || '');
    const safeName = path.basename(rawName);
    const ext = path.extname(safeName).toLowerCase();
    const mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      res.status(400).json({ error: 'Unsupported resource type' });
      return;
    }

    const fullPath = path.join(dataDir, 'sounds', safeName);
    const buf = await fs.readFile(fullPath);
    res.type(mimeType).send(buf);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      res.status(404).json({ error: 'Resource not found' });
      return;
    }
    console.error('GET /resources/files error:', err);
    res.status(500).json({ error: 'Failed to stream resource' });
  }
});

/**
 * GET /maps/:mapId/chunks?cx=256&cz=256&radius=9
 * Generates/loads 8KM x 8KM chunks around (cx, cz), applies saved block edits, and returns base64 chunk buffers.
 */
app.get('/maps/:mapId/chunks', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const mapId = String(req.params.mapId || 'main-world');

    const filePath = resolveMapPath(mapId);
    let seed = 1337;
    let modBlocks: Array<[number, number, number, number]> = [];
    try {
      const raw = await fs.readFile(filePath, 'utf-8');
      const parsed = JSON.parse(raw) as { world?: { seed?: number; blocks?: Array<[number, number, number, number]> } };
      if (typeof parsed.world?.seed === 'number') seed = parsed.world.seed | 0;
      if (Array.isArray(parsed.world?.blocks)) modBlocks = parsed.world.blocks;
    } catch (err: unknown) {
      if ((err as NodeJS.ErrnoException)?.code !== 'ENOENT') throw err;
    }

    const spawnSurface = getSurfaceHeight(seed, SPAWN_X, SPAWN_Z);
    const centerCx = Math.floor(Number(req.query.cx ?? SPAWN_X / CHUNK_SIZE));
    const centerCy = Math.floor(Number(req.query.cy ?? spawnSurface / CHUNK_SIZE));
    const centerCz = Math.floor(Number(req.query.cz ?? SPAWN_Z / CHUNK_SIZE));
    const radius = Math.max(0, Math.min(8, Math.floor(Number(req.query.radius ?? 5))));
    const yRadius = Math.max(1, Math.min(6, Math.floor(Number(req.query.yRadius ?? 4))));
    const minCy = Math.floor(MIN_Y / CHUNK_SIZE);
    const maxCy = Math.floor((MAX_Y - 1) / CHUNK_SIZE);

    // Index sparse modified blocks by "cx,cy,cz" for O(1) lookup per cubic chunk
    const modsByChunk = new Map<string, Array<[number, number, number, number]>>();
    for (const entry of modBlocks) {
      if (!Array.isArray(entry) || entry.length < 4) continue;
      const [bx, by, bz, type] = entry;
      const mcx = Math.floor(bx / CHUNK_SIZE);
      const mcy = Math.floor(by / CHUNK_SIZE);
      const mcz = Math.floor(bz / CHUNK_SIZE);
      if (
        Math.abs(mcx - centerCx) > radius ||
        Math.abs(mcy - centerCy) > yRadius ||
        Math.abs(mcz - centerCz) > radius
      ) {
        continue;
      }
      const key = `${mcx},${mcy},${mcz}`;
      let list = modsByChunk.get(key);
      if (!list) {
        list = [];
        modsByChunk.set(key, list);
      }
      list.push([bx - mcx * CHUNK_SIZE, by - mcy * CHUNK_SIZE, bz - mcz * CHUNK_SIZE, type]);
    }

    const chunksDir = resolveChunksDir(mapId);
    const chunks: Array<{ cx: number; cy: number; cz: number; dataBase64: string }> = [];

    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const cx = centerCx + dx;
        const cz = centerCz + dz;
        const isEdgeExpansion = cx < 0 || cz < 0 || cx >= CHUNKS_PER_AXIS || cz >= CHUNKS_PER_AXIS;

        for (let dy = -yRadius; dy <= yRadius; dy++) {
          const cy = centerCy + dy;
          if (cy < minCy || cy > maxCy) continue;

          let data: Uint8Array | null = null;
          if (isEdgeExpansion) {
            const chunkPath = path.join(chunksDir, `${cx}_${cy}_${cz}.bin`);
            try {
              const buf = await fs.readFile(chunkPath);
              if (buf.length === CHUNK_SIZE * CHUNK_SIZE * CHUNK_SIZE) {
                data = new Uint8Array(buf);
              }
            } catch {
              // Not yet persisted on disk
            }
            if (!data) {
              data = generateCubicChunk(seed, cx, cy, cz);
              await fs.mkdir(chunksDir, { recursive: true });
              await fs.writeFile(chunkPath, Buffer.from(data));
            }
          } else {
            data = generateCubicChunk(seed, cx, cy, cz);
          }

          const mods = modsByChunk.get(`${cx},${cy},${cz}`);
          if (mods) {
            for (const [lx, ly, lz, type] of mods) {
              if (
                lx >= 0 && lx < CHUNK_SIZE &&
                ly >= 0 && ly < CHUNK_SIZE &&
                lz >= 0 && lz < CHUNK_SIZE
              ) {
                data[cubicChunkIndex(lx, ly, lz)] = type;
              }
            }
          }
          chunks.push({ cx, cy, cz, dataBase64: Buffer.from(data).toString('base64') });
        }
      }
    }

    res.json({
      seed,
      worldSize: WORLD_SIZE,
      chunkSize: CHUNK_SIZE,
      minY: MIN_Y,
      maxY: MAX_Y,
      spawn: { x: SPAWN_X + 0.5, y: spawnSurface + 1.4, z: SPAWN_Z + 0.5 },
      chunks,
    });
  } catch (err) {
    console.error('GET /maps/:mapId/chunks error:', err);
    res.status(500).json({ error: 'Failed to generate/stream chunks' });
  }
});

/**
 * GET /maps/:mapId/file
 * Downloads the map JSON file when a player joins a map.
 */
app.get('/maps/:mapId/file', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const mapId = String(req.params.mapId || 'main-world');

    const filePath = resolveMapPath(mapId);
    const raw = await fs.readFile(filePath, 'utf-8');
    res.type('application/json').send(raw);
  } catch (err: unknown) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === 'ENOENT') {
      res.status(404).json({ error: 'Map file not found' });
      return;
    }
    console.error('GET /maps/:mapId/file error:', err);
    res.status(500).json({ error: 'Failed to read map file' });
  }
});

/**
 * POST /maps/:mapId/upload
 * Uploads a player's map JSON file to the shared data/maps directory.
 * Offloads heavy file transfer from the main game streaming backend.
 */
app.post('/maps/:mapId/upload', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const mapId = String(req.params.mapId || 'main-world');

    const validation = validateMapJson(req.body);
    if (!validation.valid) {
      res.status(400).json({ error: validation.error });
      return;
    }

    const mapsDir = path.join(dataDir, 'maps');
    await fs.mkdir(mapsDir, { recursive: true });

    const filePath = resolveMapPath(mapId);
    const tmpPath = `${filePath}.${Date.now()}.tmp`;
    const serialized = JSON.stringify(validation.data);
    await fs.writeFile(tmpPath, serialized, 'utf-8');
    await fs.rename(tmpPath, filePath);

    res.json({
      ok: true,
      mapId,
      sizeBytes: Buffer.byteLength(serialized, 'utf-8'),
      updatedAt: validation.data.savedAt,
    });
  } catch (err) {
    console.error('POST /maps/:mapId/upload error:', err);
    res.status(500).json({ error: 'Failed to upload map file' });
  }
});

getDb()
  .then(() => {
    app.listen(port, () => {
      console.log(`[map-server] Map file upload/download server listening on http://localhost:${port}`);
      console.log(`[map-server] Using map storage directory: ${path.join(dataDir, 'maps')}`);
    });
  })
  .catch((err) => {
    console.error('[map-server] Failed to connect to MongoDB:', err);
    process.exit(1);
  });
