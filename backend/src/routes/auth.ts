import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import { OAuth2Client } from 'google-auth-library';
import { v4 as uuidv4 } from 'uuid';
import { config } from '../config.js';
import { PlayerDoc, playersCol } from '../db/mongo.js';
import { signToken } from '../middleware/auth.js';

const router = Router();
const googleClient = new OAuth2Client(config.googleClientId);

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

function formatPlayer(doc: PlayerDoc) {
  return {
    id: doc.id,
    username: doc.username || doc.email || doc.id,
    role: doc.role || 'general',
    displayName: doc.displayName,
    characterConfig: doc.characterConfig,
    profileCompleted: Boolean(doc.profileCompleted),
  };
}

/**
 * POST /api/auth/login
 * Body: { username: string, password: string }
 * Username/password login ONLY works for the .env OWNER_USERNAME + OWNER_PASSWORD credentials.
 */
router.post('/login', async (req: Request, res: Response): Promise<void> => {
  try {
    const { username, password } = req.body as { username?: string; password?: string };
    const cleanUser = typeof username === 'string' ? username.trim() : '';
    const cleanPass = typeof password === 'string' ? password : '';

    if (!config.ownerUsername || !config.ownerPassword) {
      res.status(500).json({ error: 'Owner credentials are not configured in .env' });
      return;
    }

    if (!safeEqual(cleanUser, config.ownerUsername) || !safeEqual(cleanPass, config.ownerPassword)) {
      res.status(401).json({ error: 'Invalid credentials (username/password is for server owner only)' });
      return;
    }

    const col = playersCol();
    let ownerDoc: PlayerDoc | null = await col.findOne({ role: 'owner' });
    if (!ownerDoc) {
      const now = new Date();
      const newOwner: PlayerDoc = {
        id: uuidv4(),
        username: config.ownerUsername,
        googleSub: null,
        email: null,
        role: 'owner',
        displayName: config.ownerUsername,
        characterConfig: null,
        profileCompleted: false,
        createdAt: now,
        updatedAt: now,
      };
      await col.insertOne(newOwner);
      ownerDoc = newOwner;
    } else if (ownerDoc.username !== config.ownerUsername) {
      await col.updateOne(
        { id: ownerDoc.id },
        { $set: { username: config.ownerUsername, updatedAt: new Date() } }
      );
      ownerDoc.username = config.ownerUsername;
    }

    const token = signToken({ playerId: ownerDoc.id, username: ownerDoc.username });
    res.json({
      token,
      player: formatPlayer(ownerDoc),
      needsCharacterSetup: !Boolean(ownerDoc.profileCompleted),
    });
  } catch (err) {
    console.error('Owner login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

/**
 * POST /api/auth/google
 * Body: { idToken: string }
 * Players sign in with Google (role defaults to 'general', or keeps 'admin' if promoted by owner).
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
        username: payload.email,
        googleSub: payload.sub,
        email: payload.email,
        role: 'general',
        displayName: payload.name ?? null,
        characterConfig: null,
        profileCompleted: false,
        createdAt: now,
        updatedAt: now,
      };
      await col.insertOne(newPlayer);
      playerDoc = newPlayer;
    }

    const token = signToken({ playerId: playerDoc.id, username: playerDoc.username || payload.email });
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

export default router;
