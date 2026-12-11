import { Router, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { getPool, parseJsonField, RowDataPacket } from '../db/mariadb.js';
import { signToken } from '../middleware/auth.js';
import { CharacterConfig } from '../types.js';

const router = Router();
const googleClient = new OAuth2Client(config.googleClientId);

interface PlayerRow extends RowDataPacket {
  id: string;
  google_sub: string | null;
  email: string;
  display_name: string | null;
  character_config: unknown;
  profile_completed: number | boolean;
}

function formatPlayer(row: PlayerRow) {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    characterConfig: parseJsonField<CharacterConfig>(row.character_config),
    profileCompleted: Boolean(row.profile_completed),
  };
}

/**
 * POST /api/auth/google
 * Body: { idToken: string }
 * Verifies Google ID token, upserts player in MariaDB, returns JWT + profile status.
 */
router.post('/google', async (req: Request, res: Response): Promise<void> => {
  try {
    const { idToken } = req.body as { idToken?: string };
    if (!idToken || typeof idToken !== 'string') {
      res.status(400).json({ error: 'idToken is required' });
      return;
    }

    if (!config.googleClientId) {
      res.status(500).json({ error: 'GOOGLE_CLIENT_ID is not configured on the server' });
      return;
    }

    const ticket = await googleClient.verifyIdToken({
      idToken,
      audience: config.googleClientId,
    });
    const payload = ticket.getPayload();
    if (!payload || !payload.sub || !payload.email) {
      res.status(401).json({ error: 'Invalid Google token payload' });
      return;
    }

    const pool = getPool();
    const [existing] = await pool.query<PlayerRow[]>(
      'SELECT * FROM players WHERE google_sub = ? OR email = ? LIMIT 1',
      [payload.sub, payload.email]
    );

    let playerRow: PlayerRow;
    if (existing.length > 0) {
      playerRow = existing[0];
      if (!playerRow.google_sub) {
        await pool.query('UPDATE players SET google_sub = ? WHERE id = ?', [payload.sub, playerRow.id]);
        playerRow.google_sub = payload.sub;
      }
    } else {
      const id = uuidv4();
      await pool.query(
        'INSERT INTO players (id, google_sub, email, display_name, profile_completed) VALUES (?, ?, ?, ?, FALSE)',
        [id, payload.sub, payload.email, payload.name ?? null]
      );
      const [inserted] = await pool.query<PlayerRow[]>('SELECT * FROM players WHERE id = ?', [id]);
      playerRow = inserted[0];
    }

    const token = signToken({ playerId: playerRow.id, email: playerRow.email });
    res.json({
      token,
      player: formatPlayer(playerRow),
      needsCharacterSetup: !Boolean(playerRow.profile_completed),
    });
  } catch (err) {
    console.error('Google auth error:', err);
    res.status(401).json({ error: 'Google authentication failed' });
  }
});

/**
 * POST /api/auth/dev
 * Body: { email: string, displayName?: string }
 * Local development bypass when DEV_AUTH_BYPASS=true.
 */
router.post('/dev', async (req: Request, res: Response): Promise<void> => {
  if (!config.devAuthBypass) {
    res.status(403).json({ error: 'Dev auth bypass is disabled' });
    return;
  }

  try {
    const { email, displayName } = req.body as { email?: string; displayName?: string };
    const cleanEmail = (email || 'dev@local.test').trim().toLowerCase();

    const pool = getPool();
    const [existing] = await pool.query<PlayerRow[]>(
      'SELECT * FROM players WHERE email = ? LIMIT 1',
      [cleanEmail]
    );

    let playerRow: PlayerRow;
    if (existing.length > 0) {
      playerRow = existing[0];
    } else {
      const id = uuidv4();
      await pool.query(
        'INSERT INTO players (id, google_sub, email, display_name, profile_completed) VALUES (?, NULL, ?, ?, FALSE)',
        [id, cleanEmail, displayName?.trim() || null]
      );
      const [inserted] = await pool.query<PlayerRow[]>('SELECT * FROM players WHERE id = ?', [id]);
      playerRow = inserted[0];
    }

    const token = signToken({ playerId: playerRow.id, email: playerRow.email });
    res.json({
      token,
      player: formatPlayer(playerRow),
      needsCharacterSetup: !Boolean(playerRow.profile_completed),
    });
  } catch (err) {
    console.error('Dev auth error:', err);
    res.status(500).json({ error: 'Dev authentication failed' });
  }
});

export default router;
