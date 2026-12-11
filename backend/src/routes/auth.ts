import { Router, Request, Response } from 'express';
import { OAuth2Client } from 'google-auth-library';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { PlayerDoc, playersCol } from '../db/mongo.js';
import { signToken } from '../middleware/auth.js';

const router = Router();
const googleClient = new OAuth2Client(config.googleClientId);

function formatPlayer(doc: PlayerDoc) {
  return {
    id: doc.id,
    email: doc.email,
    displayName: doc.displayName,
    characterConfig: doc.characterConfig,
    profileCompleted: Boolean(doc.profileCompleted),
  };
}

/**
 * POST /api/auth/google
 * Body: { idToken: string }
 * Verifies Google ID token, upserts player in MongoDB, returns JWT + profile status.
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

    const col = playersCol();
    let playerDoc: PlayerDoc | null = await col.findOne({
      $or: [{ googleSub: payload.sub }, { email: payload.email }],
    });

    if (playerDoc) {
      if (!playerDoc.googleSub) {
        await col.updateOne(
          { id: playerDoc.id },
          { $set: { googleSub: payload.sub, updatedAt: new Date() } }
        );
        playerDoc.googleSub = payload.sub;
      }
    } else {
      const now = new Date();
      const newPlayer: PlayerDoc = {
        id: uuidv4(),
        googleSub: payload.sub,
        email: payload.email,
        displayName: payload.name ?? null,
        characterConfig: null,
        profileCompleted: false,
        createdAt: now,
        updatedAt: now,
      };
      await col.insertOne(newPlayer);
      playerDoc = newPlayer;
    }

    const token = signToken({ playerId: playerDoc.id, email: playerDoc.email });
    res.json({
      token,
      player: formatPlayer(playerDoc),
      needsCharacterSetup: !Boolean(playerDoc.profileCompleted),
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

    const col = playersCol();
    let playerDoc: PlayerDoc | null = await col.findOne({ email: cleanEmail });

    if (!playerDoc) {
      const now = new Date();
      const newPlayer: PlayerDoc = {
        id: uuidv4(),
        googleSub: null,
        email: cleanEmail,
        displayName: displayName?.trim() || null,
        characterConfig: null,
        profileCompleted: false,
        createdAt: now,
        updatedAt: now,
      };
      await col.insertOne(newPlayer);
      playerDoc = newPlayer;
    }

    const token = signToken({ playerId: playerDoc.id, email: playerDoc.email });
    res.json({
      token,
      player: formatPlayer(playerDoc),
      needsCharacterSetup: !Boolean(playerDoc.profileCompleted),
    });
  } catch (err) {
    console.error('Dev auth error:', err);
    res.status(500).json({ error: 'Dev authentication failed' });
  }
});

export default router;
