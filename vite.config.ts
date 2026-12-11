/// <reference types="vitest/config" />
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  test: {
    // The Cloud Functions import the app's categorizing code from functions/lib/shared.js, which is only built for
    // deploys (npm run build:functions). Tests use the source instead, so they run on a fresh clone.
    alias: [{ find: /^\.\/lib\/shared\.js$/, replacement: fileURLToPath(new URL('./src/engine/serverShared.ts', import.meta.url)) }],
  },
  plugins: [
    react(),
    VitePWA({
      registerType: 'autoUpdate',
      // Shows push notifications and opens the app when one is tapped (public/push-handler.js).
      workbox: { importScripts: ['push-handler.js'] },
      manifest: {
        name: 'Punchcard',
        short_name: 'Punchcard',
        description: 'Log hours and project pay',
        theme_color: '#2f5bd3',
        background_color: '#f7f7f5',
        display: 'standalone',
        icons: [
          { src: '/favicon.svg', sizes: 'any', type: 'image/svg+xml' },
          { src: '/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icon-512.png', sizes: '512x512', type: 'image/png' },
          // Full-bleed tile with the card inside the safe zone, for Android's shaped icons.
          { src: '/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
});
