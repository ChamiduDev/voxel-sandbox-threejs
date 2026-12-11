import { Router, Response } from 'express';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { getPool, RowDataPacket } from '../db/mariadb.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { createDefaultMapState, writeMapFile } from '../utils/mapStorage.js';

const router = Router();

interface MapRow extends RowDataPacket {
  id: string;
  name: string;
  passcode: string;
  owner_id: string;
  file_path: string;
  created_at: string;
  updated_at: string;
}

function generatePasscode(length = 6): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += alphabet[bytes[i] % alphabet.length];
  }
  return code;
}

/**
 * GET /api/maps
 * Lists maps the authenticated player owns or has joined.
 */
router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const pool = getPool();
    const [rows] = await pool.query<MapRow[]>(
      `SELECT m.* FROM maps m
       INNER JOIN map_members mm ON mm.map_id = m.id
       WHERE mm.player_id = ?
       ORDER BY m.updated_at DESC`,
      [req.user!.playerId]
    );

    res.json({
      maps: rows.map((r) => ({
        id: r.id,
        name: r.name,
        passcode: r.passcode,
        ownerId: r.owner_id,
        createdAt: r.created_at,
        updatedAt: r.updated_at,
      })),
      mapServerUrl: config.mapServerUrl,
    });
  } catch (err) {
    console.error('GET /api/maps error:', err);
    res.status(500).json({ error: 'Failed to list maps' });
  }
});

/**
 * POST /api/maps
 * Body: { name: string, seed?: number }
 * Creates a new map metadata record in MariaDB and an initial JSON file in backend/data/maps/.
 */
router.post('/', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { name, seed } = req.body as { name?: string; seed?: number };
    const cleanName = typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 100) : 'New World';

    const mapId = uuidv4();
    const passcode = generatePasscode(6);
    const relPath = `maps/${mapId}.json`;

    const initialState = createDefaultMapState(
      typeof seed === 'number' && Number.isFinite(seed) ? seed | 0 : undefined
    );
    await writeMapFile(mapId, initialState);

    const pool = getPool();
    await pool.query(
      'INSERT INTO maps (id, name, passcode, owner_id, file_path) VALUES (?, ?, ?, ?, ?)',
      [mapId, cleanName, passcode, req.user!.playerId, relPath]
    );
    await pool.query(
      'INSERT INTO map_members (map_id, player_id) VALUES (?, ?)',
      [mapId, req.user!.playerId]
    );

    res.status(201).json({
      map: {
        id: mapId,
        name: cleanName,
        passcode,
        ownerId: req.user!.playerId,
      },
      mapServerUrl: config.mapServerUrl,
    });
  } catch (err) {
    console.error('POST /api/maps error:', err);
    res.status(500).json({ error: 'Failed to create map' });
  }
});

/**
 * POST /api/maps/join
 * Body: { passcode: string }
 * Joins an existing map by passcode, records membership, and returns mapServerUrl for map file download/upload.
 */
router.post('/join', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { passcode } = req.body as { passcode?: string };
    const cleanCode = typeof passcode === 'string' ? passcode.trim().toUpperCase() : '';
    if (!cleanCode) {
      res.status(400).json({ error: 'passcode is required' });
      return;
    }

    const pool = getPool();
    const [rows] = await pool.query<MapRow[]>(
      'SELECT * FROM maps WHERE passcode = ? LIMIT 1',
      [cleanCode]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'No map found with that passcode' });
      return;
    }

    const mapRow = rows[0];
    await pool.query(
      'INSERT IGNORE INTO map_members (map_id, player_id) VALUES (?, ?)',
      [mapRow.id, req.user!.playerId]
    );

    res.json({
      map: {
        id: mapRow.id,
        name: mapRow.name,
        passcode: mapRow.passcode,
        ownerId: mapRow.owner_id,
      },
      mapServerUrl: config.mapServerUrl,
    });
  } catch (err) {
    console.error('POST /api/maps/join error:', err);
    res.status(500).json({ error: 'Failed to join map' });
  }
});

export default router;
