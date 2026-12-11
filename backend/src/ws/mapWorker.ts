import { WebSocketServer } from 'ws';
import { AddressInfo } from 'net';
import { URL } from 'url';
import { config } from '../config.js';
import { CharacterConfig } from '../types.js';
import { MapRoom } from './MapRoom.js';

const mapId = process.argv[2];
if (!mapId) {
  console.error('[mapWorker] Missing mapId argument');
  process.exit(1);
}

async function main(): Promise<void> {
  const room = new MapRoom(mapId, config.tickRateHz, config.interestRadius);
  await room.init();

  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  let idleShutdownTimer: NodeJS.Timeout | null = null;

  wss.on('listening', () => {
    const addr = wss.address() as AddressInfo;
    console.log(`[mapWorker:${mapId}] Child process streaming on 127.0.0.1:${addr.port} (pid=${process.pid})`);
    process.send?.({ type: 'ready', port: addr.port });
  });

  wss.on('connection', (ws, req) => {
    if (idleShutdownTimer) {
      clearTimeout(idleShutdownTimer);
      idleShutdownTimer = null;
    }

    const parsed = new URL(req.url || '/', 'http://127.0.0.1');
    const playerId = parsed.searchParams.get('playerId') || '';
    const displayName = parsed.searchParams.get('displayName') || 'Player';
    const rawChar = parsed.searchParams.get('characterConfig');
    let characterConfig: CharacterConfig | null = null;
    if (rawChar) {
      try {
        characterConfig = JSON.parse(rawChar) as CharacterConfig;
      } catch {
        characterConfig = null;
      }
    }

    if (!playerId) {
      ws.close(4001, 'Missing playerId');
      return;
    }

    room.addClient(ws, playerId, displayName, characterConfig);

    ws.on('message', (data) => {
      room.handleMessage(playerId, data.toString());
    });

    ws.on('close', () => {
      const remaining = room.removeClient(playerId);
      if (remaining === 0) {
        idleShutdownTimer = setTimeout(() => {
          console.log(`[mapWorker:${mapId}] No clients remaining, flushing & exiting (pid=${process.pid})`);
          void room.destroy().then(() => {
            wss.close(() => process.exit(0));
          });
        }, 3000);
      }
    });
  });

  const shutdown = async () => {
    if (idleShutdownTimer) clearTimeout(idleShutdownTimer);
    await room.destroy();
    wss.close(() => process.exit(0));
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error(`[mapWorker:${mapId}] Fatal error:`, err);
  process.exit(1);
});
