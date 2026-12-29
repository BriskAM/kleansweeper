// Draws the PNG icons from one shape. Run with `npm run icons`.
import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'

const mine = (scale) => `<g transform="translate(50 50) scale(${scale}) translate(-50 -50)"><g stroke="#f0714f" stroke-width="17" stroke-linecap="round">${[30, 90, 150]
  .map((a) => `<path d="M8 50H92" transform="rotate(${a} 50 50)"/>`).join('')}</g><circle cx="50" cy="50" r="30" fill="#f0714f"/><circle cx="50" cy="50" r="9" fill="#17161a"/></g>`
const svg = (scale, rx) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="${rx}" fill="#17161a"/>${mine(scale)}</svg>`

writeFileSync('public/icon.svg', svg(0.72, 22))
writeFileSync('assets/icon.svg', svg(0.72, 22))
const browser = await chromium.launch({ channel: 'chrome' })
for (const [name, size, scale, rx] of [['icon-192', 192, 0.72, 22], ['icon-512', 512, 0.72, 22], ['icon-maskable', 512, 0.58, 0], ['apple-touch-icon', 180, 0.68, 0]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg(scale, rx)}`)
  await page.screenshot({ path: `public/${name}.png`, omitBackground: true })
  await page.close()
}
await browser.close()
