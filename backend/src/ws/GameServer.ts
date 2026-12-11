import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { ChildProcess, fork } from 'child_process';
import path from 'path';
import { fileURLToPath, URL } from 'url';
import { verifyToken } from '../middleware/auth.js';
import { mapMembersCol, playersCol } from '../db/mongo.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

interface WorkerEntry {
  child: ChildProcess;
  readyPromise: Promise<number>;
}

export class GameServer {
  private wss: WebSocketServer;
  private workers = new Map<string, WorkerEntry>();

  constructor(httpServer: HttpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url || '');
    });
  }

  private getOrSpawnWorker(mapId: string): Promise<number> {
    const existing = this.workers.get(mapId);
    if (existing) return existing.readyPromise;

    const isTs = import.meta.url.endsWith('.ts');
    const workerFile = path.join(__dirname, isTs ? 'mapWorker.ts' : 'mapWorker.js');
    const child = fork(workerFile, [mapId], {
      execArgv: isTs ? ['--import', 'tsx'] : [],
      stdio: 'inherit',
    });

    const readyPromise = new Promise<number>((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error(`Timed out waiting for mapWorker ${mapId}`));
      }, 10_000);

      child.on('message', (msg: unknown) => {
        const data = msg as { type?: string; port?: number };
        if (data?.type === 'ready' && typeof data.port === 'number') {
          clearTimeout(timeout);
          resolve(data.port);
        }
      });

      child.once('error', (err) => {
        clearTimeout(timeout);
        this.workers.delete(mapId);
        reject(err);
      });

      child.once('exit', () => {
        clearTimeout(timeout);
        this.workers.delete(mapId);
      });
    });

    this.workers.set(mapId, { child, readyPromise });
    return readyPromise;
  }

  private async handleConnection(clientWs: WebSocket, rawUrl: string): Promise<void> {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const token = parsed.searchParams.get('token') || '';
      const mapId = parsed.searchParams.get('mapId') || '';

      const auth = verifyToken(token);
      if (!auth || !mapId) {
        clientWs.close(4001, 'Unauthorized or missing mapId');
        return;
      }

      const membership = await mapMembersCol().findOne({
        mapId,
        playerId: auth.playerId,
      });
      if (!membership) {
        clientWs.close(4003, 'Not a member of this map');
        return;
      }

      const profile = await playersCol().findOne({ id: auth.playerId });
      const displayName = profile?.displayName || auth.email.split('@')[0];
      const characterConfig = profile?.characterConfig || null;

      // Spawn or reuse the child_process for this map, then proxy WebSocket signals to it
      const workerPort = await this.getOrSpawnWorker(mapId);

      const upstreamUrl = new URL(`ws://127.0.0.1:${workerPort}/`);
      upstreamUrl.searchParams.set('playerId', auth.playerId);
      upstreamUrl.searchParams.set('displayName', displayName);
      if (characterConfig) {
        upstreamUrl.searchParams.set('characterConfig', JSON.stringify(characterConfig));
      }

      const upstreamWs = new WebSocket(upstreamUrl.toString());
      const bufferedMessages: string[] = [];

      clientWs.on('message', (data) => {
        const text = data.toString();
        if (upstreamWs.readyState === WebSocket.OPEN) {
          upstreamWs.send(text);
        } else if (upstreamWs.readyState === WebSocket.CONNECTING) {
          bufferedMessages.push(text);
        }
      });

      upstreamWs.on('open', () => {
        for (const msg of bufferedMessages) {
          upstreamWs.send(msg);
        }
        bufferedMessages.length = 0;
      });

      upstreamWs.on('message', (data) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.send(data.toString());
        }
      });

      clientWs.on('close', () => {
        if (upstreamWs.readyState === WebSocket.OPEN || upstreamWs.readyState === WebSocket.CONNECTING) {
          upstreamWs.close();
        }
      });

      upstreamWs.on('close', (code, reason) => {
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(code === 1005 ? 1000 : code, reason.toString());
        }
      });

      upstreamWs.on('error', (err) => {
        console.error(`[GameServer] Proxy upstream error for map ${mapId}:`, err);
        if (clientWs.readyState === WebSocket.OPEN) {
          clientWs.close(1011, 'Worker proxy error');
        }
      });
    } catch (err) {
      console.error('WebSocket proxy connection error:', err);
      if (clientWs.readyState === WebSocket.OPEN) {
        clientWs.close(1011, 'Internal server error');
      }
    }
  }

  async shutdown(): Promise<void> {
    for (const entry of this.workers.values()) {
      entry.child.kill('SIGTERM');
    }
    this.workers.clear();
    this.wss.close();
  }
}
