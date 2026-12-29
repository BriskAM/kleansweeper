import type { Page } from '@playwright/test'

/** Screen position of a cell. The page exposes `ks` in development only. */
export const spot = (p: Page, i: number) =>
  p.evaluate((i) => {
    const { r, game } = (window as any).ks
    const c = r.camera
    const w = game().w
    return [c.x + ((i % w) + 0.5) * c.s, c.y + (Math.floor(i / w) + 0.5) * c.s] as [number, number]
  }, i)

export const look = (p: Page) =>
  p.evaluate(() => {
    const g = (window as any).ks.game()
    return g && { status: g.status, state: [...g.state], mines: g.mineMap ? [...g.mineMap] : null, adj: [...g.adj], w: g.w, near: g.near as number[][] }
  })

/** Wait until every animation has finished and the loop is asleep. */
export const settle = (p: Page) => p.waitForFunction(() => {
  const w = window as any
  const f = w.ks.r.frames
  // `raf` is 0 when no frame is planned. A slow machine can take longer than one check per frame.
  const same = w.lastFrames === f && w.ks.r.raf === 0
  w.lastFrames = f
  return same
}, null, { polling: 120 })

export async function start(p: Page) {
  await p.goto('/')
  await p.getByRole('button', { name: 'Play', exact: true }).click()
  await p.waitForFunction(() => (window as any).ks.game())
  await settle(p)
}
