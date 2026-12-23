import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const config = {
  port: Number(process.env.PORT ?? 8790),
  // 127.0.0.1 by default. Set HOST=0.0.0.0 to reach the API from a phone/emulator on your network.
  host: process.env.HOST ?? '127.0.0.1',
  cacheDir: process.env.CACHE_DIR ?? path.join(root, '.cache'),
  dataDir: process.env.DATA_DIR ?? path.join(root, 'data'),
  /** Allowed browser origins (comma-separated). Capacitor's Android WebView uses http(s)://localhost. */
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:5174,http://127.0.0.1:5174,http://localhost,https://localhost,capacitor://localhost')
    .split(',')
    .map((s) => s.trim()),
  userAgent:
    process.env.USER_AGENT ??
    'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
};
