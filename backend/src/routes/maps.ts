import { Router, Response } from 'express';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { mapMembersCol, mapsCol } from '../db/mongo.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { createDefaultMapState, writeMapFile } from '../utils/mapStorage.js';

const router = Router();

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
 * Lists all maps so every player can see them; passcode is only shown to the owner,
 * and other players must enter the passcode to join.
 */
router.get('/', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const playerId = req.user!.playerId;
    const memberships = await mapMembersCol().find({ playerId }).toArray();
    const joinedSet = new Set(memberships.map((m) => m.mapId));

    const maps = await mapsCol().find({}).sort({ updatedAt: -1 }).toArray();

    res.json({
      maps: maps.map((r) => {
        const isOwner = r.ownerId === playerId;
        const joined = isOwner || joinedSet.has(r.id);
        return {
          id: r.id,
          name: r.name,
          passcode: isOwner ? r.passcode : null,
          ownerId: r.ownerId,
          isOwner,
          joined,
          createdAt: r.createdAt,
          updatedAt: r.updatedAt,
        };
      }),
      mapServerUrl: config.mapServerUrl,
    });
  } catch (err) {
    console.error('GET /api/maps error:', err);
    res.status(500).json({ error: 'Failed to list maps' });
  }
});

/**
 * POST /api/maps
 * Body: { name: string, passcode?: string, seed?: number }
 * Creates a new map metadata record in MongoDB and an initial JSON file in backend/data/maps/.
 */
router.post('/', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { name, passcode: customPasscode, seed } = req.body as {
      name?: string;
      passcode?: string;
      seed?: number;
    };
    const cleanName = typeof name === 'string' && name.trim().length > 0 ? name.trim().slice(0, 100) : 'New World';
    const rawCode = typeof customPasscode === 'string' ? customPasscode.trim().toUpperCase() : '';
    if (rawCode.length > 16) {
      res.status(400).json({ error: 'Passcode must be at most 16 characters' });
      return;
    }
    const passcode = rawCode.length > 0 ? rawCode : generatePasscode(6);

    const existingCode = await mapsCol().findOne({ passcode });
    if (existingCode) {
      res.status(409).json({ error: 'That passcode is already in use by another map' });
      return;
    }

    const mapId = uuidv4();
    const relPath = `maps/${mapId}.json`;

    const initialState = createDefaultMapState(
      typeof seed === 'number' && Number.isFinite(seed) ? seed | 0 : undefined
    );
    await writeMapFile(mapId, initialState);

    const now = new Date();
    await mapsCol().insertOne({
      id: mapId,
      name: cleanName,
      passcode,
      ownerId: req.user!.playerId,
      filePath: relPath,
      createdAt: now,
      updatedAt: now,
    });

    await mapMembersCol().insertOne({
      mapId,
      playerId: req.user!.playerId,
      joinedAt: now,
    });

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

    const mapDoc = await mapsCol().findOne({ passcode: cleanCode });
    if (!mapDoc) {
      res.status(404).json({ error: 'No map found with that passcode' });
      return;
    }

    await mapMembersCol().updateOne(
      { mapId: mapDoc.id, playerId: req.user!.playerId },
      { $setOnInsert: { mapId: mapDoc.id, playerId: req.user!.playerId, joinedAt: new Date() } },
      { upsert: true }
    );

    res.json({
      map: {
        id: mapDoc.id,
        name: mapDoc.name,
        passcode: mapDoc.passcode,
        ownerId: mapDoc.ownerId,
      },
      mapServerUrl: config.mapServerUrl,
    });
  } catch (err) {
    console.error('POST /api/maps/join error:', err);
    res.status(500).json({ error: 'Failed to join map' });
  }
});

export default router;
