import { expect, test } from '@playwright/test'
import { look, settle, spot, start } from './helpers'

test.beforeEach(({ page }) => {
  page.on('pageerror', (e) => { throw e })
})

const hold = async (page: import('@playwright/test').Page, i: number) => {
  const [x, y] = await spot(page, i)
  // Touch pointers, sent by hand because Playwright has no long press.
  await page.evaluate(async ([x, y]) => {
    const c = document.querySelector('canvas')!
    c.setPointerCapture = () => {}
    const send = (t: string) => c.dispatchEvent(new PointerEvent(t, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, cancelable: true }))
    send('pointerdown')
    await new Promise((r) => setTimeout(r, 330))
    send('pointerup')
  }, [x, y])
}

test('a full game: win, stats, replay', async ({ page }) => {
  await start(page)
  await page.touchscreen.tap(...(await spot(page, 40)))
  await expect.poll(async () => (await look(page)).status).not.toBe('ready')
  await settle(page)
  for (;;) {
    const g = await look(page)
    if (g.status !== 'playing') break
    await page.touchscreen.tap(...(await spot(page, g.state.findIndex((s: number, i: number) => s === 0 && !g.mines![i]))))
  }
  expect((await look(page)).status).toBe('won')
  await expect(page.getByRole('heading', { name: /Cleared in/ })).toBeVisible()
  const before = await look(page)
  await page.getByRole('button', { name: 'Same board' }).click()
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  const after = await look(page)
  expect(after.mines).toEqual(before.mines)
  expect(after.state[40]).toBe(1)
  await settle(page)
  await page.getByLabel('Back to menu').click()
  await page.getByLabel('Statistics').click()
  await expect(page.getByText('1 of 1')).toBeVisible()
})

test('hold flags, tapping a flag does not dig, losing shows the end', async ({ page }) => {
  await start(page)
  await page.touchscreen.tap(...(await spot(page, 0)))
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  await settle(page)
  const mine = (await look(page)).mines!.indexOf(1)
  await hold(page, mine)
  expect((await look(page)).state[mine]).toBe(2)
  await page.touchscreen.tap(...(await spot(page, mine)))
  expect((await look(page)).status).toBe('playing')
  await hold(page, mine)
  expect((await look(page)).state[mine]).toBe(0)
  await page.touchscreen.tap(...(await spot(page, mine)))
  expect((await look(page)).status).toBe('lost')
  await expect(page.getByRole('heading', { name: 'You hit a mine' })).toBeVisible()
  await settle(page)
  await page.locator('.end').getByRole('button', { name: 'New game' }).click()
  await expect.poll(async () => (await look(page)).status).toBe('ready')
})

test('a game survives a reload', async ({ page }) => {
  await start(page)
  await page.touchscreen.tap(...(await spot(page, 40)))
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  const before = await look(page)
  await settle(page)
  await page.reload()
  await page.getByRole('button', { name: /Continue/ }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  expect(await look(page)).toEqual(before)
})

test('hints explain a move in steps and are correct', async ({ page }) => {
  await start(page)
  await page.touchscreen.tap(...(await spot(page, 40)))
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  await settle(page)
  await page.getByLabel('Hint').click()
  await expect(page.getByText('There is a move')).toBeVisible()
  await page.getByText('Tell me why').click()
  await page.getByText('Show me').click()
  const data = await page.evaluate(() => (window as any).ks.r.hint.data)
  const g = await look(page)
  expect(data.safe.length + data.mines.length).toBeGreaterThan(0)
  for (const i of data.safe) expect(g.mines![i]).toBe(0)
  for (const i of data.mines) expect(g.mines![i]).toBe(1)
  // The explained cells must not be under the hint card.
  await page.waitForTimeout(700)
  const top = (await page.locator('.hint').boundingBox())!.y
  for (const i of [...data.safe, ...data.mines]) expect((await spot(page, i))[1]).toBeLessThan(top)
  await page.getByText('Got it').click()
})

test('leaving quickly, at any moment, always gets back to a working menu', async ({ page }) => {
  await page.goto('/')
  for (const ms of [20, 120, 260, 600]) {
    await page.getByRole('button', { name: 'New game' }).click()
    await page.waitForTimeout(ms)
    await page.getByLabel('Back to menu').click()
    await page.waitForFunction(() => !(window as any).ks.game())
    await expect(page.getByLabel('Back to menu')).toHaveCount(0)
    await expect(page.locator('.mine')).toBeVisible()
  }
})

test('phones never scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByLabel('Settings').click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})
