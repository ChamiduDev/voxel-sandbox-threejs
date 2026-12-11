import { Collection, Db, MongoClient } from 'mongodb';
import { config } from '../config.js';
import { CharacterConfig } from '../types.js';

export type PlayerRole = 'owner' | 'admin' | 'general';

export interface PlayerSavedState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  hp: number;
  maxHp: number;
  thirdPerson?: boolean;
  inventory?: unknown;
  savedAt?: number;
}

export interface PlayerDoc {
  id: string;
  username: string;
  googleSub: string | null;
  email: string | null;
  role: PlayerRole;
  displayName: string | null;
  characterConfig: CharacterConfig | null;
  savedState?: PlayerSavedState | null;
  profileCompleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

let client: MongoClient | null = null;
let db: Db | null = null;

export async function initDatabase(): Promise<void> {
  if (!client) {
    console.log(`[backend] Connecting to MongoDB (${config.mongo.uri})...`);
    const useDirect = !config.mongo.uri.includes(',') && !config.mongo.uri.includes('directConnection=');
    client = new MongoClient(config.mongo.uri, {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 5000,
      ...(useDirect ? { directConnection: true } : {}),
    });
    await client.connect();
    db = client.db(config.mongo.dbName);
    console.log(`[backend] Connected to MongoDB database "${config.mongo.dbName}"`);

    await playersCol().createIndex({ id: 1 }, { unique: true });
    await playersCol().createIndex(
      { username: 1 },
      { unique: true, partialFilterExpression: { username: { $type: 'string' } } }
    );
    await playersCol().createIndex(
      { googleSub: 1 },
      { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }
    );
  }
}

export function getDb(): Db {
  if (!db) {
    throw new Error('MongoDB not initialized. Call initDatabase() first.');
  }
  return db;
}

export function playersCol(): Collection<PlayerDoc> {
  return getDb().collection<PlayerDoc>('players');
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}
