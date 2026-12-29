// Draws the app icons from the same shape the game uses. Run with `npm run icons`.
import { chromium } from '@playwright/test'
import { writeFileSync } from 'node:fs'
import { MINES } from '../src/render/marks.ts'

const svg = (scale, rx) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="${rx}" fill="#d9b76a"/><path transform="translate(12 12) rotate(-12) scale(${scale}) translate(-12 -12)" fill="#16292e" d="${MINES[0].path}"/></svg>`

writeFileSync('public/icon.svg', svg(0.94, 6))
writeFileSync('assets/icon.svg', svg(0.94, 6))
const browser = await chromium.launch()
for (const [name, size, scale, rx] of [['icon-192', 192, 0.94, 6], ['icon-512', 512, 0.94, 6], ['icon-maskable', 512, 0.78, 0], ['apple-touch-icon', 180, 0.9, 0]]) {
  const page = await browser.newPage({ viewport: { width: size, height: size } })
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw}</style>${svg(scale, rx)}`)
  await page.screenshot({ path: `public/${name}.png`, omitBackground: true })
  await page.close()
}
await browser.close()
