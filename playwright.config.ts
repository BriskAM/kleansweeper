import { defineConfig, devices } from '@playwright/test'

const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 }
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  timeout: 20000,
  projects: [
    { name: 'android', use: { browserName: 'chromium', ...phone }, testIgnore: /offline/ },
    { name: 'iphone', use: { browserName: 'webkit', ...phone }, testIgnore: /offline/ },
    { name: 'desktop', use: { ...devices['Desktop Chrome'] }, testMatch: /desktop/ },
    { name: 'built', use: { browserName: 'chromium', baseURL: 'http://localhost:5198/' }, testMatch: /offline/ },
  ],
  use: { baseURL: 'http://localhost:5199/' },
  webServer: [
    { command: 'npx vite --port 5199 --strictPort', port: 5199, reuseExistingServer: !process.env.CI },
    { command: 'npx vite build && npx vite preview --port 5198 --strictPort', port: 5198, reuseExistingServer: !process.env.CI },
  ],
})
