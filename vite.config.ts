import { svelte } from '@sveltejs/vite-plugin-svelte'
import { defineConfig } from 'vitest/config'
import { VitePWA } from 'vite-plugin-pwa'

export default defineConfig({
  // Relative paths, so the build works at any address, including GitHub Pages.
  base: './',
  plugins: [
    svelte(),
    VitePWA({
      registerType: 'prompt',
      includeAssets: ['icon.svg', 'apple-touch-icon.png'],
      workbox: { globPatterns: ['**/*.{js,css,html,svg,png,woff2}'], globIgnores: ['**/*latin-ext*'] },
      manifest: {
        id: './', name: 'KleanSweeper', short_name: 'KleanSweeper',
        description: 'A calm Minesweeper with boards you never have to guess on.',
        start_url: './', scope: './', display: 'standalone',
        background_color: '#17161a', theme_color: '#17161a', categories: ['games', 'puzzle'],
        icons: [
          { src: 'icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: 'icon-512.png', sizes: '512x512', type: 'image/png' },
          { src: 'icon-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
        ],
      },
    }),
  ],
  build: { target: 'es2022' },
  test: { include: ['tests/**/*.test.ts'] },
})
