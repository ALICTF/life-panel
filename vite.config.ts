import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  base: './',
  plugins: [
    react(),
    tailwindcss(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['favicon.svg', 'apple-touch-icon-180x180.png'],
      manifest: {
        name: 'پنل من',
        short_name: 'پنل',
        description: 'داشبورد شخصی: سلامت، عادت‌ها، تقویم، اهداف، مالی و یادداشت',
        lang: 'fa',
        dir: 'rtl',
        start_url: './',
        scope: './',
        display: 'standalone',
        orientation: 'portrait',
        background_color: '#f4f3ef',
        theme_color: '#f4f3ef',
        shortcuts: [
          { name: 'ثبت خرج', short_name: 'خرج', url: './#/money?new=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'ثبت وزن', short_name: 'وزن', url: './#/health', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'کار جدید', short_name: 'کار', url: './#/calendar?new=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
          { name: 'فردا را بچین', short_name: 'فردا', url: './#/calendar?review=1', icons: [{ src: 'pwa-192x192.png', sizes: '192x192' }] },
        ],
        icons: [
          { src: 'pwa-64x64.png', sizes: '64x64', type: 'image/png' },
          { src: 'pwa-192x192.png', sizes: '192x192', type: 'image/png' },
          { src: 'pwa-512x512.png', sizes: '512x512', type: 'image/png' },
          { src: 'maskable-icon-512x512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,woff2}'],
        // یادآوری هوشمند پس‌زمینه
        importScripts: ['sw-extra.js'],
      },
    }),
  ],
})
