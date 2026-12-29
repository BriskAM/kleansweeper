import { expect, test } from '@playwright/test'

test('the built app loads and plays offline', async ({ page, context }) => {
  await page.goto('/')
  await page.evaluate(() => navigator.serviceWorker.ready)
  await page.reload()
  await page.waitForFunction(() => navigator.serviceWorker.controller)
  await context.setOffline(true)
  await page.reload()
  await page.getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForTimeout(1200)
  await page.locator('canvas').click({ position: { x: 640, y: 360 } })
  // The first dig needs the worker file, so a running clock proves it was cached.
  await expect(page.locator('.time')).toContainText(/[1-9]s/, { timeout: 8000 })
})
