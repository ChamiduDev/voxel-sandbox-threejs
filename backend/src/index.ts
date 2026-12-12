import express from 'express';
import cors from 'cors';
import http from 'http';
import { config } from './config.js';
import { closeDatabase, initDatabase } from './db/mongo.js';
import authRoutes from './routes/auth.js';
import { createPlayerRouter } from './routes/player.js';
import { createAdminRouter } from './routes/admin.js';
import { GameServer } from './ws/GameServer.js';

async function bootstrap(): Promise<void> {
  await initDatabase();

  const app = express();
  const allowedOrigins = config.corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
  app.use(cors({ origin: allowedOrigins.length > 1 ? allowedOrigins : allowedOrigins[0], credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  const server = http.createServer(app);
  const gameServer = new GameServer(server);
  await gameServer.init();

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'voxel-sandbox-backend',
      mapId: config.serverMapId,
      tickRateHz: config.tickRateHz,
      interestRadius: config.interestRadius,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/player', createPlayerRouter(gameServer.room));
  app.use('/api/admin', createAdminRouter(gameServer.room));

  server.listen(config.port, () => {
    console.log(`[backend] Main game & auth server listening on http://localhost:${config.port}`);
    console.log(`[backend] Single world "${config.serverMapId}" streaming at ws://localhost:${config.port}/ws`);
  });

  let shuttingDown = false;
  const shutdown = async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    const forceTimer = setTimeout(() => process.exit(0), 1500);
    forceTimer.unref();
    await gameServer.shutdown();
    await closeDatabase();
    server.closeAllConnections?.();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[backend] Failed to start:', err);
  process.exit(1);
});
