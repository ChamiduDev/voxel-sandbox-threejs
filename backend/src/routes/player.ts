import { Router, Response } from 'express';
import { playersCol } from '../db/mongo.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { CharacterConfig, PlayerSettings } from '../types.js';
import { config } from '../config.js';
import { MapRoom } from '../ws/MapRoom.js';

export function createPlayerRouter(room: MapRoom): Router {
  const router = Router();

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const doc = await playersCol().findOne({ id: req.user!.playerId });
    if (!doc) {
      res.status(404).json({ error: 'Player not found' });
      return;
    }

    res.json({
      player: {
        id: doc.id,
        username: doc.username,
        role: doc.role || 'general',
        displayName: doc.displayName,
        characterConfig: doc.characterConfig,
        settings: doc.settings || { masterVolume: 1, sfxVolume: 1, musicVolume: 1 },
        savedState: doc.savedState || null,
        profileCompleted: Boolean(doc.profileCompleted),
      },
      world: {
        id: config.serverMapId,
        seed: room.getSeed(),
        spawn: room.getSpawnPoint(),
        mapServerUrl: config.mapServerUrl,
        paused: room.isPaused(),
      },
    });
  } catch (err) {
    console.error('GET /api/player/me error:', err);
    res.status(500).json({ error: 'Failed to load player profile' });
  }
});

router.put('/character', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const { displayName, characterConfig } = req.body as {
      displayName?: string;
      characterConfig?: Partial<CharacterConfig>;
    };

    const cleanName = typeof displayName === 'string' ? displayName.trim() : '';
    if (cleanName.length < 2 || cleanName.length > 32) {
      res.status(400).json({ error: 'displayName must be between 2 and 32 characters' });
      return;
    }

    const sanitizedConfig: CharacterConfig = {
      skinColor: typeof characterConfig?.skinColor === 'string' ? characterConfig.skinColor : '#f2c29b',
      shirtColor: typeof characterConfig?.shirtColor === 'string' ? characterConfig.shirtColor : '#3b82f6',
      pantsColor: typeof characterConfig?.pantsColor === 'string' ? characterConfig.pantsColor : '#1e3a8a',
      hairColor: typeof characterConfig?.hairColor === 'string' ? characterConfig.hairColor : '#4a2c18',
      bodyScale:
        typeof characterConfig?.bodyScale === 'number' &&
        characterConfig.bodyScale >= 0.8 &&
        characterConfig.bodyScale <= 1.2
          ? characterConfig.bodyScale
          : 1.0,
    };

    await playersCol().updateOne(
      { id: req.user!.playerId },
      {
        $set: {
          displayName: cleanName,
          characterConfig: sanitizedConfig,
          profileCompleted: true,
          updatedAt: new Date(),
        },
      }
    );

    res.json({
      player: {
        id: req.user!.playerId,
        username: req.user!.username,
        role: req.user!.role,
        displayName: cleanName,
        characterConfig: sanitizedConfig,
        profileCompleted: true,
      },
    });
  } catch (err) {
    console.error('PUT /api/player/character error:', err);
    res.status(500).json({ error: 'Failed to save character settings' });
  }
});

router.put('/settings', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const body = req.body as Partial<PlayerSettings>;
    const clamp01 = (v: unknown, fallback = 1) =>
      typeof v === 'number' && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;

    const sanitized: PlayerSettings = {
      masterVolume: clamp01(body?.masterVolume, 1),
      sfxVolume: clamp01(body?.sfxVolume, 1),
      musicVolume: clamp01(body?.musicVolume, 1),
    };

    await playersCol().updateOne(
      { id: req.user!.playerId },
      { $set: { settings: sanitized, updatedAt: new Date() } }
    );

    res.json({ settings: sanitized });
  } catch (err) {
    console.error('PUT /api/player/settings error:', err);
    res.status(500).json({ error: 'Failed to save player settings' });
  }
});

router.get('/deltas', requireAuth, (req: AuthenticatedRequest, res: Response): void => {
  const cx = Math.floor(Number(req.query.cx ?? 256));
  const cy = Math.floor(Number(req.query.cy ?? 1));
  const cz = Math.floor(Number(req.query.cz ?? 256));
  const radius = Math.max(0, Math.min(8, Math.floor(Number(req.query.radius ?? 6))));
  const yRadius = Math.max(1, Math.min(6, Math.floor(Number(req.query.yRadius ?? 5))));
  res.json({
    seed: room.getSeed(),
    spawn: room.getSpawnPoint(),
    blocks: room.getWorldDeltas(cx, cy, cz, radius, yRadius),
  });
});

  return router;
}
