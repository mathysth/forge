import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

// In dev, the API is the forge server started with `forge ui --no-docker` (port 4747). changeOrigin
// makes the Host header match the hosts that server accepts.
export default defineConfig({
  plugins: [vue()],
  server: {
    proxy: { '/api': { target: 'http://127.0.0.1:4747', changeOrigin: true } },
  },
});
