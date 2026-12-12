import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config.js';
import { PlayerRole, playersCol } from '../db/mongo.js';

export interface AuthPayload {
  playerId: string;
  username: string;
}

export interface AuthenticatedRequest extends Request {
  user?: AuthPayload & { role: PlayerRole };
}

export function signToken(payload: AuthPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '7d' });
}

export function verifyToken(token: string): AuthPayload | null {
  try {
    return jwt.verify(token, config.jwtSecret) as AuthPayload;
  } catch {
    return null;
  }
}

export async function requireAuth(req: AuthenticatedRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }

  const token = header.slice('Bearer '.length).trim();
  const decoded = verifyToken(token);
  if (!decoded) {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }

  const doc = await playersCol().findOne({ id: decoded.playerId });
  if (!doc) {
    res.status(401).json({ error: 'Account not found' });
    return;
  }

  req.user = {
    playerId: doc.id,
    username: doc.username,
    role: doc.role || 'general',
  };
  next();
}
