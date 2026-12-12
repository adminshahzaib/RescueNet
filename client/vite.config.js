// Vite dev-server settings.
// The proxy forwards /api and /socket.io to the backend, so the browser sees ONE origin
// (http://localhost:5173). That keeps the refresh-token cookie working without any CORS setup.
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const backend = process.env.VITE_API_TARGET || 'http://localhost:5000';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': backend,
      '/health': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
});
