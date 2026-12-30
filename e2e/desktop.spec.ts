import { expect, test } from '@playwright/test'
import { look, settle, spot, start } from './helpers'

test('keyboard and right click', async ({ page, isMobile }) => {
  test.skip(isMobile)
  await start(page)
  await page.locator('canvas').click({ position: { x: 640, y: 360 } })
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  await settle(page)
  const g = await look(page)
  const mine = g.mines!.indexOf(1)
  const [x, y] = await spot(page, mine)
  await page.mouse.click(x, y, { button: 'right' })
  expect((await look(page)).state[mine]).toBe(2)
  await page.evaluate((i) => { const { r } = (window as any).ks; r.cursor = r.spot(i) }, mine)
  await page.keyboard.press('f')
  expect((await look(page)).state[mine]).toBe(0)
  await page.keyboard.press('ArrowRight')
  expect(await page.evaluate(() => { const { r, game } = (window as any).ks; return game().grid.at(r.cursor.u, r.cursor.v) })).toBe(mine % 9 === 8 ? mine : mine + 1)
})
