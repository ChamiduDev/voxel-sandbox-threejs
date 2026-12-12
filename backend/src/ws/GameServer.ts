import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { URL } from 'url';
import { config } from '../config.js';
import { verifyToken } from '../middleware/auth.js';
import { playersCol } from '../db/mongo.js';
import { MapRoom } from './MapRoom.js';

export class GameServer {
  private wss: WebSocketServer;
  public readonly room: MapRoom;

  constructor(httpServer: HttpServer) {
    this.room = new MapRoom(config.serverMapId, config.tickRateHz, config.interestRadius);
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url || '');
    });
  }

  async init(): Promise<void> {
    await this.room.init();
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const token = parsed.searchParams.get('token') || '';

      const auth = verifyToken(token);
      if (!auth) {
        ws.close(4001, 'Unauthorized');
        return;
      }

      if (this.room.isPaused()) {
        ws.close(4008, 'Server is currently paused by Admin');
        return;
      }

      const profile = await playersCol().findOne({ id: auth.playerId });
      if (!profile) {
        ws.close(4001, 'Player not found');
        return;
      }

      const displayName = profile.displayName || profile.username;
      const role = profile.role || 'general';
      const characterConfig = profile.characterConfig || null;

      this.room.addClient(
        ws,
        auth.playerId,
        displayName,
        characterConfig,
        role,
        profile.savedState || null
      );

      ws.on('message', (data) => {
        this.room.handleMessage(auth.playerId, data.toString());
      });

      ws.on('close', () => {
        this.room.removeClient(auth.playerId, ws);
      });

      ws.on('error', () => {
        this.room.removeClient(auth.playerId, ws);
      });
    } catch (err) {
      console.error('WebSocket connection error:', err);
      ws.close(1011, 'Internal server error');
    }
  }

  async shutdown(): Promise<void> {
    this.wss.close();
    await this.room.destroy();
  }
}
