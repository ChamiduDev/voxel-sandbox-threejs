import { Router, Response } from 'express';
import { PlayerRole, playersCol } from '../db/mongo.js';
import { AuthenticatedRequest, requireAuth } from '../middleware/auth.js';
import { MapRoom } from '../ws/MapRoom.js';

export function createAdminRouter(room: MapRoom): Router {
  const router = Router();

  function isPrivileged(role?: PlayerRole): boolean {
    return role === 'owner' || role === 'admin';
  }

  router.get('/players', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (!isPrivileged(req.user?.role)) {
      res.status(403).json({ error: 'Admin or Owner role required' });
      return;
    }

    const docs = await playersCol()
      .find({}, { projection: { passwordHash: 0 } })
      .sort({ createdAt: 1 })
      .toArray();

    res.json({
      players: docs.map((d) => ({
        id: d.id,
        username: d.username,
        displayName: d.displayName,
        role: d.role || 'general',
        profileCompleted: Boolean(d.profileCompleted),
      })),
    });
  });

  router.put('/players/:playerId/role', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the server owner can change player roles' });
      return;
    }

    const targetId = String(req.params.playerId || '');
    const { role } = req.body as { role?: string };
    if (role !== 'admin' && role !== 'general') {
      res.status(400).json({ error: 'Role must be "admin" or "general"' });
      return;
    }

    if (targetId === req.user.playerId) {
      res.status(400).json({ error: 'Owner cannot demote themselves' });
      return;
    }

    const result = await playersCol().updateOne(
      { id: targetId },
      { $set: { role, updatedAt: new Date() } }
    );
    if (result.matchedCount === 0) {
      res.status(404).json({ error: 'Player not found' });
      return;
    }

    res.json({ ok: true, playerId: targetId, role });
  });

  router.get('/settings', requireAuth, (req: AuthenticatedRequest, res: Response): void => {
    if (!isPrivileged(req.user?.role)) {
      res.status(403).json({ error: 'Admin or Owner role required' });
      return;
    }
    res.json({ environment: room.getEnvironment(), worldStats: room.getWorldStats() });
  });

  router.put('/settings', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (!isPrivileged(req.user?.role)) {
      res.status(403).json({ error: 'Admin or Owner role required' });
      return;
    }
    const body = req.body as {
      time?: number;
      weather?: string;
      timeFrozen?: boolean;
      weatherFrozen?: boolean;
      paused?: boolean;
    };
    let updated = room.updateEnvironment(body);
    if (typeof body.paused === 'boolean') {
      updated = await room.setPaused(body.paused);
    }
    res.json({ environment: updated, worldStats: room.getWorldStats() });
  });

  router.post('/world/reset', requireAuth, async (req: AuthenticatedRequest, res: Response): Promise<void> => {
    if (req.user?.role !== 'owner') {
      res.status(403).json({ error: 'Only the server owner can destroy and recreate the world' });
      return;
    }
    const worldStats = await room.destroyAndRecreateWorld();
    res.json({ ok: true, worldStats });
  });

  return router;
}
