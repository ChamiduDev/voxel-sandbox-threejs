import express from 'express';
import cors from 'cors';
import http from 'http';
import { config } from './config.js';
import { closeDatabase, initDatabase } from './db/mongo.js';
import { ensureMapsDir } from './utils/mapStorage.js';
import authRoutes from './routes/auth.js';
import playerRoutes from './routes/player.js';
import mapRoutes from './routes/maps.js';
import { GameServer } from './ws/GameServer.js';

async function bootstrap(): Promise<void> {
  await ensureMapsDir();
  await initDatabase();

  const app = express();
  app.use(cors({ origin: config.corsOrigin, credentials: true }));
  app.use(express.json({ limit: '1mb' }));

  app.get('/health', (_req, res) => {
    res.json({
      ok: true,
      service: 'voxel-sandbox-backend',
      tickRateHz: config.tickRateHz,
      interestRadius: config.interestRadius,
    });
  });

  app.use('/api/auth', authRoutes);
  app.use('/api/player', playerRoutes);
  app.use('/api/maps', mapRoutes);

  const server = http.createServer(app);
  const gameServer = new GameServer(server);

  server.listen(config.port, () => {
    console.log(`[backend] Main game & auth server listening on http://localhost:${config.port}`);
    console.log(`[backend] WebSocket streaming endpoint at ws://localhost:${config.port}/ws`);
  });

  const shutdown = async () => {
    await gameServer.shutdown();
    await closeDatabase();
    server.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[backend] Failed to start:', err);
  process.exit(1);
});
