import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Deployed under sre.gep.com/<app-name>, served from / locally.
// Normalised to a leading and trailing slash, which is what Vite expects and
// what makes import.meta.env.BASE_URL safe to concatenate at runtime.
const rawBase = process.env.PUBLIC_BASE_PATH || '';
const base = rawBase ? `/${rawBase.replace(/^\/+|\/+$/g, '')}/` : '/';

export default defineConfig({
  base,
  plugins: [react(), tailwindcss()],
  server: {
    // Forward /api to the local dev API server (npm run dev:api), which holds
    // the managed identity / SPN credentials. Same-origin from the browser.
    proxy: {
      '/api': {
        target: `http://localhost:${process.env.API_PORT ?? 5174}`,
        changeOrigin: true,
      },
    },
  },
});
