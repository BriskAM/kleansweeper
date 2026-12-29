import { describe, expect, it } from 'vitest'
import { FLAG, Game, HIDDEN, OPEN } from '../src/core/game'
import { generate } from '../src/core/generate'
import { findHint } from '../src/core/hint'
import { rng } from '../src/core/rng'
import { deduce, MINE, solve, UNKNOWN } from '../src/core/solver'
import { neighbours } from '../src/core/grid'
import { centre, makeShape, SHAPES } from '../src/core/shape'
import { dayBefore, daySeed, LEVELS, shaped } from '../src/state/levels'
import { decodeBoard, encodeBoard } from '../src/state/share'

const board = (rows: string[]) => {
  const g = new Game({ w: rows[0].length, h: rows.length, mines: rows.join('').replaceAll('.', '').length })
  g.setMines(Uint8Array.from(rows.join(''), (c) => (c === '*' ? 1 : 0)))
  return g
}

describe('game', () => {
  it('floods empty cells and wins', () => {
    const g = board(['*...', '....', '....'])
    const c = g.dig(11)
    expect(c.opened).toHaveLength(11)
    expect(g.status).toBe('won')
    expect(c.opened.find((o) => o.i === 11)!.dist).toBe(0)
  })
  it('loses on a mine and ignores later moves', () => {
    const g = board(['*...', '....'])
    expect(g.dig(0).exploded).toBe(0)
    expect(g.status).toBe('lost')
    expect(g.dig(3).opened).toHaveLength(0)
  })
  it('does not dig flags, and does not flood through them', () => {
    const g = board(['*...', '....', '....'])
    g.toggleFlag(3)
    expect(g.dig(3).opened).toHaveLength(0)
    g.dig(11)
    expect(g.state[3]).toBe(FLAG)
    expect(g.status).toBe('playing')
  })
  it('chords in both directions', () => {
    const g = board(['*..', '...', '..*'])
    g.dig(1)
    g.toggleFlag(0)
    expect(g.chord(1).opened.map((o) => o.i).sort()).toEqual([2, 3, 4, 5])
    const p = board(['*.*', '...', '...', '..*'])
    p.dig(4)
    expect(p.chord(4).flagged).toEqual([])
    p.dig(1); p.dig(3); p.dig(5)
    expect(p.chord(1).flagged).toEqual([0, 2])
  })
  it('chording on a wrong flag loses', () => {
    const g = board(['*..', '...', '...'])
    g.dig(4)
    g.toggleFlag(1)
    expect(g.chord(4).exploded).toBe(0)
  })
  it('survives a save and restore', () => {
    const g = board(['*...', '....', '...*'])
    g.dig(3); g.toggleFlag(0)
    expect(Game.restore(structuredClone(g.snapshot())).snapshot()).toEqual(g.snapshot())
  })
})

describe('solver', () => {
  it('agrees with brute force on small random positions', () => {
    const w = 5, h = 4, near = neighbours(w, h), rand = rng(7)
    let checked = 0
    for (let round = 0; round < 150; round++) {
      const map = Uint8Array.from({ length: 20 }, () => (rand() < 0.22 ? 1 : 0))
      const mines = map.reduce((a, b) => a + b, 0)
      const cells = new Int8Array(20).fill(UNKNOWN)
      for (let i = 0; i < 20; i++) if (!map[i] && rand() < 0.45) cells[i] = near[i].filter((j) => map[j]).length
      const unknown = [...cells.keys()].filter((i) => cells[i] === UNKNOWN)
      if (unknown.length > 15) continue
      const seen = new Map<number, Set<number>>(unknown.map((u) => [u, new Set()]))
      for (let bits = 0; bits < 1 << unknown.length; bits++) {
        const t = new Uint8Array(20)
        unknown.forEach((u, k) => (t[u] = (bits >> k) & 1))
        if (t.reduce((a, b) => a + b, 0) !== mines) continue
        if (cells.some((c, i) => c >= 0 && near[i].filter((j) => t[j]).length !== c)) continue
        unknown.forEach((u) => seen.get(u)!.add(t[u]))
      }
      // Apply steps until nothing is left. The solver must find everything that is provable.
      const know = cells.slice()
      const safe = new Set<number>()
      for (;;) {
        const steps = deduce(know, w, h, mines)
        const before = safe.size + know.filter((c) => c === MINE).length
        for (const s of steps) {
          s.mines.forEach((i) => { expect([...seen.get(i)!]).toEqual([1]); know[i] = MINE })
          s.safe.forEach((i) => { expect([...seen.get(i)!]).toEqual([0]); safe.add(i) })
        }
        if (safe.size + know.filter((c) => c === MINE).length === before) break
      }
      const provable = unknown.some((u) => seen.get(u)!.size === 1)
      expect(safe.size + know.filter((c) => c === MINE).length > 0).toBe(provable)
      checked++
    }
    expect(checked).toBeGreaterThan(60)
  })
})

describe('no-guess boards', () => {
  const sizes = [
    { w: 9, h: 9, mines: 10 }, { w: 16, h: 16, mines: 40 },
    { w: 16, h: 30, mines: 99 }, { w: 24, h: 40, mines: 200 },
  ]
  for (const cfg of sizes)
    it(`${cfg.w}x${cfg.h}/${cfg.mines} are solvable`, () => {
      const times: number[] = []
      for (let seed = 1; seed <= 12; seed++) {
        const first = Math.floor(rng(seed)() * cfg.w * cfg.h)
        const t = performance.now()
        const b = generate(cfg, first, seed, true, cfg.w > 9 ? 'tricky' : 'gentle')
        times.push(performance.now() - t)
        expect(b.fair).toBe(true)
        expect(b.mineMap.reduce((a, c) => a + c, 0)).toBe(cfg.mines)
        expect(neighbours(cfg.w, cfg.h)[first].some((j) => b.mineMap[j])).toBe(false)
        expect(solve(b.mineMap, cfg.w, cfg.h, first).solved).toBe(true)
      }
      times.sort((a, b) => a - b)
      expect(times[6]).toBeLessThan(1000)
    }, 90000)
  it('a whole game can be won by following hints', () => {
    for (let seed = 1; seed <= 5; seed++) {
      const g = new Game(sizes[2])
      g.setMines(generate(sizes[2], 200, seed, true).mineMap)
      g.dig(200)
      let guard = 0
      while (g.status === 'playing' && guard++ < 1000) {
        const hint = findHint(g, 200)!
        expect(hint).not.toBeNull()
        for (const i of hint.mines) { expect(g.isMine(i)).toBe(true); if (g.state[i] === HIDDEN) g.toggleFlag(i) }
        for (const i of hint.safe) { expect(g.isMine(i)).toBe(false); g.dig(i); expect(g.state[i]).toBe(OPEN) }
      }
      expect(g.status).toBe('won')
    }
  }, 60000)
})

describe('economy and themes', () => {
  it('pays custom boards by the level they match, and never for tiny ones', async () => {
    const { price, reward } = await import('../src/state/economy')
    expect(reward('custom', { w: 6, h: 6, mines: 10 })).toBe(0)
    expect(reward('custom', { w: 40, h: 40, mines: 4 })).toBe(0)
    expect(reward('custom', { w: 30, h: 16, mines: 99 })).toBe(30)
    expect(reward('medium', { w: 16, h: 16, mines: 40 })).toBe(10)
    expect(price(0, 3)).toBe(10)
  })
  it('every theme is readable in light and dark', async () => {
    const { contrast, hex, palette, THEMES } = await import('../src/render/themes')
    for (const t of THEMES)
      for (const c of [t.dark, t.light]) {
        const p = palette(c)
        expect(contrast(p.fg, p.bg), `${t.name} numbers`).toBeGreaterThan(7)
        expect(contrast(p.onTile, p.tile), `${t.name} text on tiles`).toBeGreaterThan(4.5)
        expect(contrast(p.tile, hex(c.bg)), `${t.name} tiles`).toBeGreaterThan(3)
      }
  })
})

describe('shaped boards', () => {
  it('are one connected piece, big enough, and the same for the same seed', () => {
    for (const name of SHAPES)
      for (const [w, h] of [[11, 15], [15, 19]])
        for (let seed = 0; seed < 25; seed++) {
          const s = makeShape(seed, w, h, name)
          expect(makeShape(seed, w, h, name)).toEqual(s)
          expect(s.cells).toBeGreaterThan(60)
          const near = neighbours(w, h, s.hole)
          const seen = new Set([s.hole.indexOf(0)])
          for (const i of seen) for (const j of near[i]) seen.add(j)
          expect(seen.size).toBe(s.cells)
          expect(s.hole[centre(s, w, h)]).toBe(0)
        }
  })
  it('are fair in every shape, never put a mine in a hole, and can be won', () => {
    for (const name of SHAPES)
      for (let seed = 1; seed <= 4; seed++) {
        const s = makeShape(seed, 11, 15, name)
        const cfg = { w: 11, h: 15, mines: Math.round(s.cells * 0.165), hole: s.hole }
        const first = centre(s, 11, 15)
        const b = generate(cfg, first, seed, true)
        expect(b.fair).toBe(true)
        expect(b.mineMap.some((m, i) => m && s.hole[i])).toBe(false)
        const g = new Game(cfg)
        g.setMines(b.mineMap)
        for (let i = 0; i < g.size; i++) if (!b.mineMap[i]) g.dig(i)
        expect(g.status).toBe('won')
      }
  })
  it('make the same daily board every time', () => {
    const l = shaped(LEVELS.find((l) => l.id === 'daily')!, daySeed('2026-12-30'))
    const make = () => generate(l, centre({ hole: l.hole! }, l.w, l.h), daySeed('2026-12-30'), true).mineMap.join('')
    expect(make()).toBe(make())
    // A fixed fingerprint. If it changes, people on different versions would get different boards.
    expect(Array.from(make()).reduce((a, c) => (Math.imul(a, 31) + Number(c)) >>> 0, 7)).toMatchInlineSnapshot(`509701178`)
  })
  it('survive a share link and a save file', () => {
    const l = shaped(LEVELS.find((l) => l.id === 'irregular')!, 3)
    const first = centre({ hole: l.hole! }, l.w, l.h)
    const g = new Game(l)
    g.setMines(generate(l, first, 9, true).mineMap)
    const back = decodeBoard(encodeBoard(g, first, 'fair'))!
    expect(back.board.hole).toEqual(l.hole)
    expect(back.board.mineMap).toEqual(g.mineMap)
    expect(Game.restore(structuredClone(g.snapshot())).snapshot()).toEqual(g.snapshot())
  })
  it('know the day before', () => {
    expect(dayBefore('2027-01-01')).toBe('2026-12-31')
    expect(dayBefore('2028-03-01')).toBe('2028-02-29')
  })
})
