import { Router, Response } from 'express';
import { getPool, parseJsonField, RowDataPacket } from '../db/mariadb.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { CharacterConfig } from '../types.js';

const router = Router();

interface PlayerRow extends RowDataPacket {
  id: string;
  email: string;
  display_name: string | null;
  character_config: unknown;
  profile_completed: number | boolean;
}

router.get('/me', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
  try {
    const pool = getPool();
    const [rows] = await pool.query<PlayerRow[]>(
      'SELECT id, email, display_name, character_config, profile_completed FROM players WHERE id = ? LIMIT 1',
      [req.user!.playerId]
    );
    if (rows.length === 0) {
      res.status(404).json({ error: 'Player not found' });
      return;
    }

    const row = rows[0];
    res.json({
      player: {
        id: row.id,
        email: row.email,
        displayName: row.display_name,
        characterConfig: parseJsonField<CharacterConfig>(row.character_config),
        profileCompleted: Boolean(row.profile_completed),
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

    const pool = getPool();
    await pool.query(
      'UPDATE players SET display_name = ?, character_config = ?, profile_completed = TRUE WHERE id = ?',
      [cleanName, JSON.stringify(sanitizedConfig), req.user!.playerId]
    );

    res.json({
      player: {
        id: req.user!.playerId,
        email: req.user!.email,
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

export default router;
