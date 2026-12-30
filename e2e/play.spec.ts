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
  await page.getByLabel('Pause and go to menu').click()
  await page.getByRole('button', { name: 'Stats' }).click()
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
  await page.getByLabel(/^Hint/).click()
  await expect(page.locator('.hint').getByText('There is a move')).toBeVisible()
  await page.getByText('Why?').click()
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
    await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
    await page.waitForTimeout(ms)
    await page.getByLabel('Pause and go to menu').click()
    await page.waitForFunction(() => !(window as any).ks.game())
    await expect(page.getByLabel('Pause and go to menu')).toHaveCount(0)
    await expect(page.locator('.on > .face')).toBeVisible()
  }
})

test('phones never scroll sideways', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 })
  await page.goto('/')
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320)
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(page.getByRole('dialog')).toBeVisible()
  await page.goBack()
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

const wallet = (page: import('@playwright/test').Page) => page.locator('.wallet b')
const firstDig = async (page: import('@playwright/test').Page, i = 40) => {
  await page.touchscreen.tap(...(await spot(page, i)))
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  await settle(page)
}

test('hints cost by step, reopening is free, and wins pay', async ({ page }) => {
  await start(page)
  await firstDig(page)
  const ask = page.locator('.ask')
  await ask.click()
  await expect(ask).toContainText('2.8')
  await page.getByText('Got it').click()
  await ask.click()
  await expect(ask).toContainText('2.8')
  await page.getByText('Why?').click()
  await expect(ask).toContainText('2.5')
  await page.getByText('Show me').click()
  await expect(ask).toContainText('2')
  for (;;) {
    const g = await look(page)
    if (g.status !== 'playing') break
    await page.touchscreen.tap(...(await spot(page, g.state.findIndex((s: number, i: number) => s === 0 && !g.mines![i]))))
  }
  await expect(page.getByText('You earned 0.1 hints')).toBeVisible()
  await settle(page)
  await page.getByLabel('Pause and go to menu').click()
  await expect(wallet(page)).toHaveText('2.1')
  await page.reload()
  await expect(wallet(page)).toHaveText('2.1')
})

test('out of hints: pause Hard, earn on Medium, and Hard is still there', async ({ page }) => {
  await page.goto('/')
  await page.evaluate(() => new Promise<void>((done) => {
    const q = indexedDB.open('kleansweeper')
    q.onsuccess = () => {
      const t = q.result.transaction('kv', 'readwrite')
      t.objectStore('kv').put(1, 'wallet')
      t.oncomplete = () => { q.result.close(); done() }
    }
  }))
  await page.reload()
  await page.getByRole('button', { name: /^Hard/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  await firstDig(page, 200)
  const before = await look(page)
  await page.locator('.ask').click()
  await expect(page.getByText('Not enough hints.')).toBeVisible()
  await page.getByRole('button', { name: 'Go to Medium' }).click()
  await expect(page.getByText('Win to earn 1 hint')).toBeVisible()
  await page.getByRole('button', { name: /^Hard/ }).click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  expect(await look(page)).toEqual(before)
})

test('a shared link opens the same board', async ({ page }) => {
  await start(page)
  await firstDig(page)
  const a = await look(page)
  const code = await page.evaluate(async () => {
    const { encodeBoard } = await import('/src/state/share.ts' as string)
    return encodeBoard((window as any).ks.game(), 40, 'fair')
  })
  await page.goto('about:blank')
  await page.goto(`/#b=${code}`)
  await expect(page.getByText('Someone sent you this one')).toBeVisible()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  expect((await look(page)).mines).toEqual(a.mines)
  await page.goto('about:blank')
  await page.goto('/#b=broken')
  await expect(page.getByText('This link is damaged')).toBeVisible()
})

test('export and import carry a paused game', async ({ page }) => {
  await start(page)
  await firstDig(page)
  const before = await look(page)
  await page.getByLabel('Pause and go to menu').click()
  await page.getByRole('button', { name: 'Settings' }).click()
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: 'Export' }).click()])
  const path = await file.path()
  await page.evaluate(() => new Promise((ok) => { const q = indexedDB.open('kleansweeper'); q.onsuccess = () => { const t = q.result.transaction('kv', 'readwrite'); t.objectStore('kv').clear(); t.oncomplete = ok } }))
  await page.reload()
  await expect(page.getByRole('button', { name: 'Continue' })).toHaveCount(0)
  await page.getByRole('button', { name: 'Settings' }).click()
  await page.locator('input[type=file]').setInputFiles({ name: 'bad.json', mimeType: 'application/json', buffer: Buffer.from('{"app":"other"}') })
  await expect(page.getByText('Nothing was changed')).toBeVisible()
  await page.locator('input[type=file]').setInputFiles(path)
  await expect(page.getByText('Your save is loaded')).toBeVisible()
  await page.getByRole('button', { name: 'Close' }).last().click()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  expect(await look(page)).toEqual(before)
})

test('the tab icon and page follow light and dark', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('/')
  const icon = () => page.locator('link[rel=icon]').getAttribute('href')
  const dark = await icon()
  await page.emulateMedia({ colorScheme: 'light' })
  await expect.poll(icon).not.toBe(dark)
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toMatch(/237, 241, 236/)
})

test('grid lines are on at first, can be turned off, and stay off', async ({ page }) => {
  await page.goto('/')
  const lines = () => page.evaluate(() => (window as any).ks.r.gridLines)
  const toggle = page.getByRole('switch', { name: /^Grid lines/ })
  expect(await lines()).toBe(true)
  await page.getByRole('button', { name: 'Look', exact: true }).click()
  await toggle.click()
  await expect(toggle).not.toBeChecked()
  expect(await lines()).toBe(false)
  await page.reload()
  await page.waitForFunction(() => (window as any).ks)
  expect(await lines()).toBe(false)
})

test('the corner style reaches the board, survives a reload, and the loop still sleeps', async ({ page }) => {
  await start(page)
  const round = () => page.evaluate(() => (window as any).ks.r.round)
  expect(await round()).toBe(0.22)
  await page.getByRole('button', { name: 'Look', exact: true }).last().click()
  await page.getByRole('radio', { name: 'Slight' }).click()
  await expect.poll(round).toBe(0.1)
  await settle(page)
  await page.reload()
  await page.waitForFunction(() => (window as any).ks?.r.round === 0.1)
})

test('a paused game opens again exactly where the player was looking', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Hard/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  const mid = await page.evaluate(() => { const g = (window as any).ks.game(); return Math.floor(g.h / 2) * g.w + Math.floor(g.w / 2) })
  await firstDig(page, mid)
  // Look somewhere else than the first dig.
  await page.evaluate(() => { const c = (window as any).ks.r.camera; c.show({ x: 4, y: 5, s: c.playSize() * 1.2 }) })
  const view = () => page.evaluate(() => (window as any).ks.r.camera.view() as { x: number; y: number; s: number })
  const before = await view()
  await page.getByLabel('Pause and go to menu').click()
  await page.waitForFunction(() => !(window as any).ks.game())
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  const after = await view()
  for (const k of ['x', 'y', 's'] as const) expect(Math.abs(after[k] - before[k])).toBeLessThan(0.1)
})

test('a panel leaves the screen completely before it is removed', async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 915 })
  await page.goto('/')
  for (const name of ['Look', 'Stats', 'Settings', 'Help']) {
    await page.getByRole('button', { name, exact: true }).click()
    // Fully open first: at its place, with nothing moving.
    await page.waitForFunction(() => {
      const el = document.querySelector('.sheet')
      return el && Math.abs(el.getBoundingClientRect().bottom - innerHeight) < 1 && !el.getAnimations().some((a) => a.playState === 'running')
    })
    // Stop the closing animation just before its end and look where the panel is.
    const top = await page.evaluate(async () => {
      const sheet = document.querySelector('.sheet')!
      history.back()
      for (;;) {
        const a = sheet.getAnimations().find((a) => !(a instanceof CSSTransition) && a.playState === 'running')
        if (a) {
          a.pause()
          a.currentTime = Number(a.effect!.getComputedTiming().endTime) - 0.01
          const y = sheet.getBoundingClientRect().top
          a.play()
          return y
        }
        await new Promise(requestAnimationFrame)
      }
    })
    // The shadow reaches 32 px above the panel, so that has to be gone too.
    expect(top).toBeGreaterThan(915 + 32)
    await expect(page.getByRole('dialog')).toHaveCount(0)
  }
})

test('a panel can be swiped down, and springs back after a short pull', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: 'Settings', exact: true }).click()
  await page.waitForTimeout(450)
  const pull = async (by: number) => {
    const b = (await page.locator('.sheet h2').boundingBox())!
    await page.mouse.move(b.x + 10, b.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + 10, b.y + 10 + by, { steps: 8 })
    await page.waitForTimeout(120)
    await page.mouse.up()
  }
  await pull(40)
  await page.waitForTimeout(400)
  await expect(page.getByRole('dialog')).toBeVisible()
  await pull(330)
  await expect(page.getByRole('dialog')).toHaveCount(0)
})

const winNow = (page: import('@playwright/test').Page) => page.evaluate(() => {
  const g = (window as any).ks.game()
  return [...g.state.keys()].filter((i: number) => g.state[i] === 0 && !g.mineMap[i])
})

test('irregular: the menu shows the shape, taps outside do nothing, and the board survives a reload', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Unusual/ }).click()
  await page.getByRole('radio', { name: 'Shapes' }).click()
  await expect(page.locator('.on .art path')).toHaveCount(1)
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  const at = await page.evaluate(() => {
    const g = (window as any).ks.game()
    const mid = [...g.hole.keys()].filter((i: number) => !g.hole[i]).sort((a: number, b: number) => g.near[b].length - g.near[a].length)[0]
    return { hole: g.hole.indexOf(1) as number, mid: mid as number }
  })
  if (at.hole >= 0) {
    await page.touchscreen.tap(...(await spot(page, at.hole)))
    await page.waitForTimeout(150)
    expect((await look(page)).status).toBe('ready')
  }
  await firstDig(page, at.mid)
  const before = await page.evaluate(() => { const g = (window as any).ks.game(); return [...g.hole].join('') + g.shape })
  await page.reload()
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  expect(await page.evaluate(() => { const g = (window as any).ks.game(); return [...g.hole].join('') + g.shape })).toBe(before)
})

test('daily: opens by itself, pays once, and remembers that it is done', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Daily/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(async () => (await look(page))?.status).toBe('playing')
  await settle(page)
  const map = (await look(page)).mines!.join('')
  for (let i = (await winNow(page))[0]; i !== undefined; i = (await winNow(page))[0]) {
    await page.evaluate((i) => { const w = (window as any).ks; const at = w.r.find(i); w.r.camera.reveal(performance.now(), 0, at.x, at.y); w.r.wake() }, i)
    await page.touchscreen.tap(...(await spot(page, i)))
  }
  await expect(page.getByText('You earned 1 hint.')).toBeVisible()
  await page.getByRole('button', { name: 'Back to menu' }).click()
  await expect(page.getByText('New board tomorrow')).toBeVisible()
  await expect(wallet(page)).toHaveText('4')
  await page.reload()
  await page.getByRole('button', { name: 'Play again' }).click()
  await expect.poll(async () => (await look(page))?.status).toBe('playing')
  expect((await look(page)).mines!.join('')).toBe(map)
})

test('flagging from numbers is off until you choose it', async ({ page }) => {
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('kleansweeper.settings')!))
  const toggle = page.getByRole('switch', { name: /Flag from numbers/ })
  await page.goto('/')
  await expect.poll(async () => (await saved())?.autoFlag).toBe(false)
  // Someone who played before this was off by default.
  await page.evaluate(() => {
    const s = JSON.parse(localStorage.getItem('kleansweeper.settings')!)
    delete s.rev
    localStorage.setItem('kleansweeper.settings', JSON.stringify({ ...s, autoFlag: true, theme: 'fern' }))
  })
  await page.reload()
  await expect.poll(async () => (await saved()).autoFlag).toBe(false)
  expect((await saved()).theme).toBe('fern')
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(toggle).not.toBeChecked()
  await toggle.click()
  await expect.poll(async () => (await saved()).autoFlag).toBe(true)
  await page.reload()
  await page.getByRole('button', { name: 'Settings' }).click()
  await expect(toggle).toBeChecked()
})

test('zooming out past the whole board stays, and a tap on tiny tiles goes closer instead of digging', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Extreme/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  // Two fingers that close, sent by hand because Playwright has no pinch.
  const pinch = () => page.evaluate(async () => {
    const c = document.querySelector('canvas')!
    c.setPointerCapture = () => {}
    const send = (t: string, id: number, y: number) => c.dispatchEvent(new PointerEvent(t, { pointerId: id, pointerType: 'touch', clientX: innerWidth / 2, clientY: innerHeight / 2 + y, bubbles: true, cancelable: true }))
    send('pointerdown', 5, -200)
    send('pointerdown', 6, 200)
    for (let d = 190; d >= 30; d -= 10) {
      send('pointermove', 5, -d)
      send('pointermove', 6, d)
      await new Promise(requestAnimationFrame)
    }
    send('pointerup', 5, -30)
    send('pointerup', 6, 30)
  })
  const cam = () => page.evaluate(() => {
    const { r, game } = (window as any).ks, c = r.camera
    return { size: c.s / c.fitSize(), s: c.s, comfort: c.comfort, off: Math.abs(c.x + (game().w * c.s) / 2 - innerWidth / 2) }
  })
  await pinch()
  await settle(page)
  const out = await cam()
  expect(out.size).toBeCloseTo(0.5, 1)
  expect(out.off).toBeLessThan(1)
  await page.screenshot({ path: `test-results/zoomed-out-${test.info().project.name}.png` })
  await page.touchscreen.tap(...(await spot(page, 500)))
  await settle(page)
  expect((await look(page)).status).toBe('ready')
  expect((await cam()).s).toBeGreaterThanOrEqual(out.comfort - 0.1)
  await page.touchscreen.tap(...(await spot(page, 500)))
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  // The small view is kept with a paused game.
  await settle(page)
  await pinch()
  await pinch()
  await settle(page)
  expect((await cam()).size).toBeCloseTo(0.5, 1)
  await page.getByLabel('Pause and go to menu').click()
  await page.waitForFunction(() => !(window as any).ks.game())
  await page.getByRole('button', { name: 'Continue' }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  expect((await cam()).size).toBeCloseTo(0.5, 1)
})

const unusual = async (page: import('@playwright/test').Page, kind: string) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Unusual/ }).click()
  await page.getByRole('radio', { name: kind }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
}
/** Brings a cell into view and taps it, like a person who pans first. */
const tapCell = async (page: import('@playwright/test').Page, i: number) => {
  await page.evaluate((i) => { const { r } = (window as any).ks, at = r.find(i); r.camera.reveal(performance.now(), 0, at.x, at.y); r.wake() }, i)
  await page.touchscreen.tap(...(await spot(page, i)))
}
const clear = async (page: import('@playwright/test').Page) => {
  for (let i = (await winNow(page))[0]; i !== undefined; i = (await winNow(page))[0]) await tapCell(page, i)
}

for (const kind of ['Hexagons', 'Endless', 'Möbius'])
  test(`${kind}: every tap hits its cell, the game can be won, watched and continued`, async ({ page }) => {
    await unusual(page, kind)
    await firstDig(page, 40)
    const before = (await look(page)).state.filter((s: number) => s === 1).length
    // The kind of board survives a pause and a reload.
    await page.getByLabel('Pause and go to menu').click()
    await page.waitForFunction(() => !(window as any).ks.game())
    await page.reload()
    await page.getByRole('button', { name: 'Continue' }).click()
    await page.waitForFunction(() => (window as any).ks.game())
    await settle(page)
    expect(await page.evaluate(() => (window as any).ks.game().grid.kind)).toBe({ Hexagons: 'hex', Endless: 'torus', Möbius: 'mobius' }[kind])
    expect((await look(page)).state.filter((s: number) => s === 1).length).toBe(before)
    await clear(page)
    await expect(page.getByRole('heading', { name: /^Cleared in/ })).toBeVisible()
    await page.getByRole('button', { name: 'Watch' }).click()
    await expect(page.locator('.card').getByText(/^\d+ of \d+$/)).toBeVisible()
    await page.getByRole('button', { name: 'Done' }).click()
    await expect(page.getByRole('heading', { name: /^Cleared in/ })).toBeVisible()
    expect((await look(page)).status).toBe('won')
  })

test('endless boards come round again: a copy past the edge is the same cell', async ({ page }) => {
  await unusual(page, 'Möbius')
  const cells = await page.evaluate(() => {
    const { r, game } = (window as any).ks, c = r.camera, g = game()
    const cell = (u: number, v: number) => r.cellAt(c.x + (u + 0.5) * c.s, c.y + (v + 0.5) * c.s)
    return { right: cell(g.w, 0), left: cell(-1, 2), twice: g.grid.at(2 * g.w, 0), far: cell(-2, 2), above: cell(3, -1), w: g.w, h: g.h }
  })
  const { w, h } = cells
  expect(cells.right).toBe((h - 1) * w)
  expect(cells.left).toBe((h - 3) * w + w - 1)
  expect(cells.twice).toBe(0)
  // That copy has faded away completely, so a tap there does nothing.
  expect(cells.far).toBeNull()
  expect(cells.above).toBeNull()
  // Drag far past the edge. The loop still comes to rest, with whole cells in the bright area.
  await page.evaluate(async () => {
    const c = document.querySelector('canvas')!
    c.setPointerCapture = () => {}
    const send = (t: string, x: number) => c.dispatchEvent(new PointerEvent(t, { pointerId: 5, pointerType: 'touch', clientX: x, clientY: 400, bubbles: true, cancelable: true }))
    for (let k = 0; k < 4; k++) {
      send('pointerdown', 360)
      for (let x = 350; x >= 20; x -= 30) { send('pointermove', x); await new Promise(requestAnimationFrame) }
      send('pointerup', 20)
    }
  })
  await settle(page)
  const rest = await page.evaluate(() => { const c = (window as any).ks.r.camera; return { gone: -c.x, off: ((c.middle.x - (c.w * c.s) / 2 - c.x) / c.s) % 1, w: c.w * c.s } })
  expect(rest.gone).toBeGreaterThan(rest.w)
  expect(Math.min(Math.abs(rest.off), 1 - Math.abs(rest.off))).toBeLessThan(0.02)
  await firstDig(page, 40)
  expect((await look(page)).state[40]).toBe(1)
})

test('a loss can be explained, and played on without counting', async ({ page }) => {
  await start(page)
  await firstDig(page, 40)
  // A mine that a number shows, so there is something to learn.
  const mine = await page.evaluate(() => { const g = (window as any).ks.game(); return [...g.state.keys()].find((i: number) => g.isMine(i) && g.near[i].some((j: number) => g.state[j] === 1)) })
  await page.touchscreen.tap(...(await spot(page, mine)))
  await page.getByRole('button', { name: 'See why' }).click()
  await expect(page.getByRole('heading', { name: /Just before the mine/ })).toBeVisible()
  // Android's back gesture returns to the result, and a second one leaves.
  await page.goBack()
  await expect(page.getByRole('heading', { name: 'You hit a mine' })).toBeVisible()
  await page.getByRole('button', { name: 'See why' }).click()
  const next = page.getByRole('button', { name: 'Next' })
  while (await next.count()) await next.click()
  await page.getByRole('button', { name: 'Play on from here' }).click()
  await settle(page)
  expect((await look(page)).status).toBe('playing')
  expect((await look(page)).state[mine]).toBe(0)
  await clear(page)
  await expect(page.getByRole('heading', { name: /^Cleared in/ })).toBeVisible()
  await expect(page.getByText(/You earned/)).toHaveCount(0)
  await page.goBack()
  await page.waitForFunction(() => !(window as any).ks.game())
  await page.getByRole('button', { name: 'Stats' }).click()
  await expect(page.getByText('0 of 1')).toBeVisible()
})

test('a finished game can be watched and sent, and the link plays it', async ({ page }) => {
  await start(page)
  await firstDig(page, 40)
  await clear(page)
  await page.getByRole('button', { name: 'Watch' }).click()
  await expect(page.getByRole('heading', { name: /^Watching|^Thinking/ })).toBeVisible()
  await page.evaluate(() => {
    const w = window as any
    Object.defineProperty(navigator, 'share', { value: async (d: { url: string }) => { w.sent = d.url }, configurable: true })
  })
  await page.getByRole('button', { name: 'Send' }).click()
  const url: string = await page.evaluate(() => (window as any).sent)
  expect(url).toContain('#r=')
  const mines = (await look(page)).mines!.join('')
  // It ends by itself with the result.
  await expect(page.getByRole('heading', { name: /^Cleared in/ })).toBeVisible({ timeout: 15000 })
  await page.goto('about:blank')
  await page.goto(url)
  await expect(page.getByRole('heading', { name: /^Watching|^Thinking/ })).toBeVisible()
  expect((await look(page)).mines!.join('')).toBe(mines)
  await expect(page.getByRole('button', { name: 'Play this board' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Play this board' }).click()
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  await page.goto('about:blank')
  await page.goto(url.slice(0, -9))
  await expect(page.getByText('This link is damaged')).toBeVisible()
})

test('practice: wrong cells teach, right ones pay once, and progress stays', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Practice/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.waitForFunction(() => (window as any).ks.game())
  await settle(page)
  const mine = await page.evaluate(() => { const g = (window as any).ks.game(); return [...g.state.keys()].find((i: number) => g.isMine(i) && !g.state[i]) })
  await page.touchscreen.tap(...(await spot(page, mine)))
  await expect(page.locator('.card').getByText(/^That one has to be a mine|^Nothing proves/)).toBeVisible()
  expect((await look(page)).status).toBe('playing')
  // Solve it without help: the cell that the finished number leaves over.
  const safe = await page.evaluate(() => {
    const g = (window as any).ks.game()
    for (const [i, s] of g.state.entries()) {
      if (s !== 1 || !g.adj[i]) continue
      const hidden = g.near[i].filter((j: number) => !g.state[j])
      if (hidden.length && g.near[i].filter((j: number) => g.state[j] === 2).length === g.adj[i]) return hidden[0]
    }
  })
  await page.touchscreen.tap(...(await spot(page, safe)))
  await expect(page.getByRole('heading', { name: /^Right/ })).toBeVisible()
  await page.getByRole('button', { name: 'Next puzzle' }).click()
  await expect(page.locator('.card').getByText('2 of 5')).toBeVisible()
  await settle(page)
  // A double tap must not press the button that takes its place.
  const at = (await page.getByRole('button', { name: 'Show me' }).boundingBox())!
  for (let k = 0; k < 2; k++) await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2)
  await expect(page.locator('.card').getByText(/safe to dig/)).toBeVisible()
  await expect(page.locator('.card').getByText('2 of 5')).toBeVisible()
  await expect(page.locator('.card')).toBeFocused()
  await page.goBack()
  await page.waitForFunction(() => !(window as any).ks.game())
  await page.reload()
  await expect(page.getByText('1 of 35 puzzles solved')).toBeVisible()
  await expect(wallet(page)).toHaveText('3.1')
})

test('a hint near the join frames the cells that are on screen', async ({ page }) => {
  await unusual(page, 'Möbius')
  await firstDig(page, 0)
  // Every place for a hint next to the join, on both sides of it.
  const off = await page.evaluate(async () => {
    const { r, game } = (window as any).ks, g = game(), bad: string[] = []
    for (const x of [0, 8]) for (let y = 0; y < g.h; y++) {
      const i = y * g.w + x
      for (const j of g.near[i]) {
        r.showHint({ sources: [i], safe: [], mines: [j], wrong: [], why: '', result: '' }, 1)
        r.camera.step(performance.now() + 9999, 0.016)
        const c = r.camera, [l, , right] = r.hint.box, a = c.window
        if (c.x + (l + 1) * c.s < a.x - 1 || c.x + (right - 1) * c.s > a.x + a.w + 1) bad.push(`${i} ${j}`)
      }
    }
    r.showHint(null)
    return bad
  })
  expect(off).toEqual([])
})

test('without motion a loss is explained too, and playing on does not spoil the daily', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto('/')
  await page.getByRole('button', { name: /^Daily/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await expect.poll(async () => (await look(page))?.status).toBe('playing')
  const lose = async () => {
    const mine = await page.evaluate(() => { const g = (window as any).ks.game(); return [...g.state.keys()].find((i: number) => g.isMine(i) && g.near[i].some((j: number) => g.state[j] === 1)) })
    await tapCell(page, mine)
  }
  await lose()
  await page.getByRole('button', { name: 'See why' }).click()
  await expect(page.locator('.card.low')).toBeFocused()
  const next = page.getByRole('button', { name: 'Next' })
  while (await next.count()) await next.click()
  await page.getByRole('button', { name: 'Play on from here' }).click()
  await lose()
  await page.getByRole('button', { name: 'Try again' }).click()
  await expect.poll(async () => (await look(page)).status).toBe('playing')
  for (let i = (await winNow(page))[0]; i !== undefined; i = (await winNow(page))[0]) await tapCell(page, i)
  await expect(page.getByText('You earned 1 hint.')).toBeVisible()
})

test('leaving a puzzle with marks on it lets the loop sleep', async ({ page }) => {
  await page.goto('/')
  await page.getByRole('button', { name: /^Practice/ }).click()
  await page.locator('.on').getByRole('button', { name: 'Play', exact: true }).click()
  await page.getByRole('button', { name: 'Show me' }).click()
  await page.waitForTimeout(300)
  await page.goBack()
  await page.waitForFunction(() => !(window as any).ks.game())
  await settle(page)
})

test('a film on a phone on its side makes room for its result, and asks before it replaces a paused game', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 })
  await start(page)
  await firstDig(page, 40)
  await clear(page)
  const [film, board] = await page.evaluate(async () => {
    const { encodeFilm, encodeBoard } = await import('/src/state/share.ts' as string)
    const { Game } = await import('/src/core/game.ts' as string)
    const g = (window as any).ks.game()
    const first = [...g.state.keys()].find((i: number) => !g.adj[i] && !g.mineMap[i])
    const n = new Game(g.config())
    n.setMines(g.mineMap)
    const moves = [[0, first, 0]]
    n.dig(first)
    for (let i = 0; n.status === 'playing'; i++) if (!n.mineMap[i] && !n.state[i]) { n.dig(i); moves.push([0, i, moves.length * 2]) }
    // Another board: the same one upside down.
    const o = new Game(g.config())
    o.setMines(Uint8Array.from(g.mineMap).reverse())
    return [encodeFilm(n, first, 'fair', moves, 5), encodeBoard(o, g.size - 1 - first, 'fair')]
  })
  await page.goto('about:blank')
  await page.goto('/#b=' + board)
  await expect(page.getByText('Someone sent you this one')).toBeVisible()
  await page.goto('about:blank')
  await page.goto('/#r=' + film)
  const play = page.getByRole('button', { name: 'Play this board' })
  await expect(play).toBeVisible({ timeout: 15000 })
  await settle(page)
  const gap = await page.evaluate(() => { const c = (window as any).ks.r.camera; return document.querySelector('.card.end')!.getBoundingClientRect().top - (c.y + c.h * c.s) })
  expect(gap).toBeGreaterThanOrEqual(0)
  await play.click()
  await expect(page.getByText('Another shared game is paused')).toBeVisible()
  await page.getByRole('button', { name: 'Replace it' }).click()
  await expect.poll(async () => (await look(page)).status).toBe('playing')
})
