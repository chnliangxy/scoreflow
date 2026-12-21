import { localSample } from './scripts/local-sample'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { VitePWA } from 'vite-plugin-pwa'
import { recognize } from './scripts/omr-server'
export default defineConfig(({ mode }) => ({
  preview: { host: '127.0.0.1', port: 4173, strictPort: true },
  server: {
    host: '127.0.0.1',
    fs: { deny: ['.env', '.env.*', '*.{crt,pem}', '**/.git/**', '**/.tools/**', '**/output/**'] },
  },
  plugins: [
    react(),
    {
      name: 'local-sheet-recognition',
      configureServer(server) {
        server.middlewares.use('/api/recognize', recognize)
        server.middlewares.use('/api/sample', localSample)
      },
      configurePreviewServer(server) {
        server.middlewares.use('/api/recognize', recognize)
        server.middlewares.use('/api/sample', localSample)
      },
    },
    VitePWA({
      disable: mode === 'tablet',
      registerType: 'autoUpdate',
      manifest: {
        name: '自由钢琴谱',
        short_name: '自由钢琴谱',
        theme_color: '#165c54',
        background_color: '#f6f7f4',
        display: 'standalone',
        icons: [192, 512].map((size) => ({
          src: '/icon-' + size + '.png',
          sizes: size + 'x' + size,
          type: 'image/png',
        })),
      },
      workbox: {
        globPatterns: ['**/*.{html,png,svg,js,mjs,css,mp3,webmanifest}'],
        maximumFileSizeToCacheInBytes: 12 * 1024 * 1024,
      },
    }),
  ],
  build: { target: 'es2022', chunkSizeWarningLimit: 8500 },
}))
