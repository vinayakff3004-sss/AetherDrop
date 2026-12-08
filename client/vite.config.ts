import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const backendTarget = process.env.VITE_PROXY_TARGET || 'http://localhost:45678';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    port: 45679,
    strictPort: true,
    host: true,
    allowedHosts: true,
    proxy: {
      '/socket.io': {
        target: backendTarget,
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },
      '/health': {
        target: backendTarget,
        changeOrigin: true,
      },
    },
  },
  preview: {
    port: 45680,
    strictPort: true,
    host: true,
    allowedHosts: true,
    proxy: {
      '/socket.io': {
        target: backendTarget,
        ws: true,
        changeOrigin: true,
      },
      '/api': {
        target: backendTarget,
        changeOrigin: true,
      },
      '/health': {
        target: backendTarget,
        changeOrigin: true,
      },
    },
  },
});
