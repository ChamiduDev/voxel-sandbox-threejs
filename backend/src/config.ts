import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const backendRoot = path.resolve(__dirname, '..');

export const config = {
  port: Number(process.env.PORT || 4000),
  corsOrigin: process.env.CORS_ORIGIN || 'http://localhost:5173',
  mapServerUrl: process.env.MAP_SERVER_URL || 'http://localhost:4001',
  dataDir: path.resolve(backendRoot, process.env.DATA_DIR || './data'),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'voxel_sandbox',
  },

  googleClientId: process.env.GOOGLE_CLIENT_ID || '',
  jwtSecret: process.env.JWT_SECRET || 'dev-insecure-secret-change-me',
  devAuthBypass: process.env.DEV_AUTH_BYPASS === 'true',

  tickRateHz: Math.max(1, Number(process.env.TICK_RATE_HZ || 20)),
  interestRadius: Math.max(4, Number(process.env.INTEREST_RADIUS || 28)),
};
