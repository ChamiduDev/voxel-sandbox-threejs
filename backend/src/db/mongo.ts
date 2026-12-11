import { Collection, Db, MongoClient } from 'mongodb';
import { config } from '../config.js';
import { CharacterConfig } from '../types.js';

export interface PlayerDoc {
  id: string;
  googleSub: string | null;
  email: string;
  displayName: string | null;
  characterConfig: CharacterConfig | null;
  profileCompleted: boolean;
  createdAt: Date;
  updatedAt: Date;
}

export interface MapDoc {
  id: string;
  name: string;
  passcode: string;
  ownerId: string;
  filePath: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MapMemberDoc {
  mapId: string;
  playerId: string;
  joinedAt: Date;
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
    await playersCol().createIndex({ email: 1 }, { unique: true });
    await playersCol().createIndex(
      { googleSub: 1 },
      { unique: true, partialFilterExpression: { googleSub: { $type: 'string' } } }
    );

    await mapsCol().createIndex({ id: 1 }, { unique: true });
    await mapsCol().createIndex({ passcode: 1 }, { unique: true });

    await mapMembersCol().createIndex({ mapId: 1, playerId: 1 }, { unique: true });
    await mapMembersCol().createIndex({ playerId: 1 });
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

export function mapsCol(): Collection<MapDoc> {
  return getDb().collection<MapDoc>('maps');
}

export function mapMembersCol(): Collection<MapMemberDoc> {
  return getDb().collection<MapMemberDoc>('map_members');
}

export async function closeDatabase(): Promise<void> {
  if (client) {
    await client.close();
    client = null;
    db = null;
  }
}
