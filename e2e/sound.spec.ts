import { expect, test, type Page } from '@playwright/test'
import { look, settle, spot, start } from './helpers'

/** Counts every sound that starts, because a test cannot listen. */
const count = (page: Page) => page.addInitScript(() => {
  const w = window as unknown as { heard: number }
  w.heard = 0
  const go = AudioBufferSourceNode.prototype.start
  AudioBufferSourceNode.prototype.start = function (...a) {
    w.heard++
    return go.apply(this, a)
  }
})
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: number }).heard)

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

test('is silent until it is switched on, then plays moves', async ({ page }) => {
  await count(page)
  await start(page)
  await page.touchscreen.tap(...(await spot(page, 40)))
  await expect.poll(async () => (await look(page)).status).not.toBe('ready')
  await settle(page)
  expect(await heard(page)).toBe(0)
  await page.getByLabel('Pause and go to menu').click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const box = page.getByRole('switch', { name: /^Sound/ })
  await box.click()
  // Some test machines have no sound device, and there the clock of an audio context never starts.
  const works = await page.evaluate(() => {
    const c = new AudioContext()
    return Promise.race([c.resume().then(() => true), new Promise<boolean>((ok) => setTimeout(() => ok(false), 3000))]).finally(() => void c.close())
  })
  test.skip(!works, 'This machine cannot play sound')
  await expect.poll(() => heard(page)).toBe(3)
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).click()
  await page.getByRole('button', { name: /Resume|Continue/ }).first().click()
  await settle(page)
  const g = await look(page)
  await page.touchscreen.tap(...(await spot(page, g.state.findIndex((s: number, i: number) => s === 0 && !!g.mines![i]))))
  await expect.poll(() => heard(page)).toBe(4)
})
