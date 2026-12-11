import express, { Request, Response, NextFunction } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';
import jwt from 'jsonwebtoken';
import mysql, { RowDataPacket } from 'mysql2/promise';
import { validateMapJson } from './validation.js';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceRoot = path.resolve(__dirname, '..');

const port = Number(process.env.PORT || 4001);
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:5173';
const dataDir = path.resolve(serviceRoot, process.env.DATA_DIR || '../backend/data');
const jwtSecret = process.env.JWT_SECRET || 'dev-insecure-secret-change-me';

const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'voxel_sandbox',
  waitForConnections: true,
  connectionLimit: 5,
});

interface AuthPayload {
  playerId: string;
  email: string;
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

interface MemberRow extends RowDataPacket {
  map_id: string;
}

async function verifyMapMembership(mapId: string, playerId: string): Promise<boolean> {
  const [rows] = await pool.query<MemberRow[]>(
    'SELECT map_id FROM map_members WHERE map_id = ? AND player_id = ? LIMIT 1',
    [mapId, playerId]
  );
  return rows.length > 0;
}

function resolveMapPath(mapId: string): string {
  const safeId = mapId.replace(/[^a-zA-Z0-9_-]/g, '');
  return path.join(dataDir, 'maps', `${safeId}.json`);
}

const app = express();
app.use(cors({ origin: corsOrigin, credentials: true }));
app.use(express.json({ limit: '25mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'voxel-sandbox-map-server', dataDir });
});

/**
 * GET /maps/:mapId/file
 * Downloads the map JSON file when a player joins a map.
 */
app.get('/maps/:mapId/file', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const mapId = String(req.params.mapId || '');
    const isMember = await verifyMapMembership(mapId, req.user!.playerId);
    if (!isMember) {
      res.status(403).json({ error: 'You are not a member of this map' });
      return;
    }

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
    const mapId = String(req.params.mapId || '');
    const isMember = await verifyMapMembership(mapId, req.user!.playerId);
    if (!isMember) {
      res.status(403).json({ error: 'You are not a member of this map' });
      return;
    }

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

app.listen(port, () => {
  console.log(`[map-server] Map file upload/download server listening on http://localhost:${port}`);
  console.log(`[map-server] Using map storage directory: ${path.join(dataDir, 'maps')}`);
});
