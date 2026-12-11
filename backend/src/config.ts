import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT || 12046),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:12045',
  mapServerUrl: process.env.MAP_SERVER_URL || 'http://localhost:12047',
  dataDir: path.resolve(backendRoot, process.env.DATA_DIR || './data'),

  mongo: {
    uri: process.env.MONGODB_URI || 'mongodb://192.168.1.4:27017/?replicaSet=rs0',
    dbName: process.env.DB_NAME || 'voxel_sandbox',
  },

  serverMapId: process.env.SERVER_MAP_ID || 'main-world',
  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  ownerUsername: process.env.OWNER_USERNAME || '',
  ownerPassword: process.env.OWNER_PASSWORD || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-me',

  tickRateHz: Math.max(1, Number(process.env.TICK_RATE_HZ || 20)),
  interestRadius: Math.max(4, Number(process.env.INTEREST_RADIUS || 500)),
};
