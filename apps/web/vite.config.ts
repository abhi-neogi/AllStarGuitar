import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The API server's port (apps/server/src/config.ts); PORT overrides both, so they stay in step.
const apiPort = process.env.PORT ?? '8790';

export default defineConfig({
  plugins: [react()],
  // Relative asset paths so the same build works inside a Capacitor Android app.
  base: './',
  server: {
    port: 5174,
    // Fail loudly instead of drifting to another port if 5174 is taken.
    strictPort: true,
    proxy: { '/api': `http://127.0.0.1:${apiPort}` },
  },
});
