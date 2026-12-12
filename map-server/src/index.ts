import express, { Request, Response } from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

dotenv.config();

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serviceRoot = path.resolve(__dirname, '..');

const port = Number(process.env.PORT || 12047);
const corsOrigin = process.env.CORS_ORIGIN || 'http://localhost:12045';
const dataDir = path.resolve(serviceRoot, process.env.DATA_DIR || '../backend/data');

const app = express();
const allowedOrigins = corsOrigin.split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: allowedOrigins.length > 1 ? allowedOrigins : allowedOrigins[0], credentials: true }));
app.use(express.json({ limit: '25mb' }));

app.get('/health', (_req, res) => {
  res.json({ ok: true, service: 'voxel-sandbox-map-server', dataDir });
});

function fnv1a32(buf: Buffer): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < buf.length; i++) {
    hash = Math.imul(hash ^ buf[i], 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

const MIME_BY_EXT: Record<string, string> = {
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.mp3': 'audio/mpeg',
};

/**
 * GET /resources/manifest
 * Lists all sound resources in backend/data/sounds with their FNV-1a 32-bit hash for Wasm verification.
 */
app.get('/resources/manifest', async (_req: Request, res: Response): Promise<void> => {
  try {
    const soundsDir = path.join(dataDir, 'sounds');
    await fs.mkdir(soundsDir, { recursive: true });
    const entries = await fs.readdir(soundsDir);

    const files = [];
    for (const filename of entries.sort()) {
      const ext = path.extname(filename).toLowerCase();
      const mimeType = MIME_BY_EXT[ext];
      if (!mimeType) continue;

      const fullPath = path.join(soundsDir, filename);
      const buf = await fs.readFile(fullPath);
      const hash = fnv1a32(buf).toString(16).padStart(8, '0');
      const id = path.basename(filename, ext);
      files.push({
        id,
        filename,
        hash,
        sizeBytes: buf.length,
        mimeType,
        url: `/resources/files/${encodeURIComponent(filename)}`,
      });
    }

    res.json({ files });
  } catch (err) {
    console.error('GET /resources/manifest error:', err);
    res.status(500).json({ error: 'Failed to read resource manifest' });
  }
});

/**
 * GET /resources/files/:filename
 * Streams a sound resource file to the client.
 */
app.get('/resources/files/:filename', async (req: Request, res: Response): Promise<void> => {
  try {
    const rawName = String(req.params.filename || '');
    const safeName = path.basename(rawName);
    const ext = path.extname(safeName).toLowerCase();
    const mimeType = MIME_BY_EXT[ext];
    if (!mimeType) {
      res.status(400).json({ error: 'Unsupported resource type' });
      return;
    }

    const fullPath = path.join(dataDir, 'sounds', safeName);
    const buf = await fs.readFile(fullPath);
    res.type(mimeType).send(buf);
  } catch (err: unknown) {
    if ((err as NodeJS.ErrnoException)?.code === 'ENOENT') {
      res.status(404).json({ error: 'Resource not found' });
      return;
    }
    console.error('GET /resources/files error:', err);
    res.status(500).json({ error: 'Failed to stream resource' });
  }
});

app.listen(port, () => {
  console.log(`[map-server] Static sound resource server listening on http://localhost:${port}`);
});
