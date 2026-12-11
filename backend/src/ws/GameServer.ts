import { Server as HttpServer } from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import { URL } from 'url';
import { config } from '../config.js';
import { verifyToken } from '../middleware/auth.js';
import { getPool, parseJsonField, RowDataPacket } from '../db/mariadb.js';
import { CharacterConfig } from '../types.js';
import { MapRoom } from './MapRoom.js';

interface PlayerProfileRow extends RowDataPacket {
  id: string;
  display_name: string | null;
  character_config: unknown;
}

interface MemberRow extends RowDataPacket {
  map_id: string;
}

export class GameServer {
  private wss: WebSocketServer;
  private rooms = new Map<string, MapRoom>();

  constructor(httpServer: HttpServer) {
    this.wss = new WebSocketServer({ server: httpServer, path: '/ws' });
    this.wss.on('connection', (ws, req) => {
      void this.handleConnection(ws, req.url || '');
    });
  }

  private async handleConnection(ws: WebSocket, rawUrl: string): Promise<void> {
    try {
      const parsed = new URL(rawUrl, 'http://localhost');
      const token = parsed.searchParams.get('token') || '';
      const mapId = parsed.searchParams.get('mapId') || '';

      const auth = verifyToken(token);
      if (!auth || !mapId) {
        ws.close(4001, 'Unauthorized or missing mapId');
        return;
      }

      const pool = getPool();
      const [memberRows] = await pool.query<MemberRow[]>(
        'SELECT map_id FROM map_members WHERE map_id = ? AND player_id = ? LIMIT 1',
        [mapId, auth.playerId]
      );
      if (memberRows.length === 0) {
        ws.close(4003, 'Not a member of this map');
        return;
      }

      const [playerRows] = await pool.query<PlayerProfileRow[]>(
        'SELECT id, display_name, character_config FROM players WHERE id = ? LIMIT 1',
        [auth.playerId]
      );
      const profile = playerRows[0];
      const displayName = profile?.display_name || auth.email.split('@')[0];
      const characterConfig = parseJsonField<CharacterConfig>(profile?.character_config);

      let room = this.rooms.get(mapId);
      if (!room) {
        room = new MapRoom(mapId, config.tickRateHz, config.interestRadius);
        await room.init();
        this.rooms.set(mapId, room);
      }

      room.addClient(ws, auth.playerId, displayName, characterConfig);

      ws.on('message', (data) => {
        room?.handleMessage(auth.playerId, data.toString());
      });

      ws.on('close', () => {
        if (!room) return;
        const remaining = room.removeClient(auth.playerId);
        if (remaining === 0) {
          void room.destroy().then(() => {
            this.rooms.delete(mapId);
          });
        }
      });
    } catch (err) {
      console.error('WebSocket connection error:', err);
      ws.close(1011, 'Internal server error');
    }
  }

  async shutdown(): Promise<void> {
    for (const room of this.rooms.values()) {
      await room.destroy();
    }
    this.rooms.clear();
    this.wss.close();
  }
}
