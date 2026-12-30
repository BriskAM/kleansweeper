import { describe, expect, it } from 'vitest'
import { FLAG, Game, HIDDEN, OPEN } from '../src/core/game'
import { generate } from '../src/core/generate'
import { findHint } from '../src/core/hint'
import { rng } from '../src/core/rng'
import { deduce, MINE, solve, UNKNOWN } from '../src/core/solver'
import { gridOf, KINDS } from '../src/core/grid'
import { centre, makeShape, SHAPES } from '../src/core/shape'
import { dayBefore, daySeed, LEVELS, shaped } from '../src/state/levels'
import { decodeBoard, decodeFilm, encodeBoard, encodeFilm } from '../src/state/share'
import { learn, Proofs, visible } from '../src/core/lesson'
import { makePuzzle, TOPICS } from '../src/core/puzzle'
import { CHORD, DIG, MARK, pace, perform, type Move } from '../src/core/replay'
import { tune, VOICES } from '../src/core/tune'
import { parseProgress } from '../src/state/store'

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
  for (const kind of KINDS) it(`agrees with brute force on small random positions: ${kind}`, () => {
    const w = 5, h = 4, grid = gridOf({ w, h, grid: kind }), { near } = grid, rand = rng(7)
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
        const steps = deduce(know, grid, mines)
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
        expect(gridOf(cfg).near[first].some((j) => b.mineMap[j])).toBe(false)
        expect(solve(b.mineMap, gridOf(cfg), first).solved).toBe(true)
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
          const { near } = gridOf({ w, h, hole: s.hole })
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

const JOINED = LEVELS.filter((l) => l.grid)

describe('boards that touch in other ways', () => {
  it('touching works both ways, and nobody touches themselves', () => {
    for (const grid of KINDS)
      for (const [w, h] of [[4, 4], [9, 13], [13, 9], [10, 14]]) {
        const { near } = gridOf({ w, h, grid })
        near.forEach((list, i) => {
          expect(new Set(list).size).toBe(list.length)
          for (const j of list) { expect(j).not.toBe(i); expect(near[j]).toContain(i) }
        })
      }
  })
  it('have the right number of neighbours', () => {
    const count = (grid: (typeof KINDS)[number]) => new Set(gridOf({ w: 9, h: 13, grid }).near.map((l) => l.length))
    expect([...count('torus')]).toEqual([8])
    expect([...count('mobius')].sort()).toEqual([5, 8])
    expect(Math.max(...count('hex'))).toBe(6)
  })
  it('a Möbius strip joins its sides upside down', () => {
    const { near, at, gap } = gridOf({ w: 9, h: 13, grid: 'mobius' })
    expect(near[0]).toContain(12 * 9 + 8)
    expect(near[0]).not.toContain(8)
    expect(at(9, 0)).toBe(12 * 9)
    expect(at(18, 0)).toBe(0)
    expect(gap(0, 12 * 9 + 8)).toBe(1)
  })
  it('neighbours are always the closest cells', () => {
    for (const grid of KINDS) {
      const g = gridOf({ w: 9, h: 13, grid })
      g.near.forEach((list, i) => { for (const j of list) { expect(g.gap(i, j)).toBeLessThan(1.42); expect(g.gap(i, j)).toBeCloseTo(g.gap(j, i), 9) } })
    }
  })
  for (const l of JOINED)
    it(`${l.name}: boards are fair both ways up, and hints win them`, () => {
      for (const cfg of [l, { ...l, w: l.h, h: l.w }])
        for (let seed = 1; seed <= 12; seed++) {
          const first = Math.floor(rng(seed)() * l.w * l.h)
          const b = generate(cfg, first, seed, true)
          expect(b.fair).toBe(true)
          const g = new Game(cfg)
          g.setMines(b.mineMap)
          g.dig(first)
          for (let k = 0; g.status === 'playing' && k < 400; k++) {
            const hint = findHint(g, first)!
            for (const i of hint.mines) { expect(g.isMine(i)).toBe(true); if (g.state[i] === HIDDEN) g.toggleFlag(i) }
            for (const i of hint.safe) { expect(g.isMine(i)).toBe(false); g.dig(i) }
          }
          expect(g.status).toBe('won')
        }
    }, 30000)
  it('survive a share link and a save file', () => {
    for (const l of JOINED) {
      const g = new Game(l)
      g.setMines(generate(l, 40, 5, true).mineMap)
      const code = encodeBoard(g, 40, 'fair')
      expect(decodeBoard(code)!.board.grid).toBe(l.grid)
      expect(decodeBoard(code)!.board.mineMap).toEqual(g.mineMap)
      g.dig(40)
      const board = g.snapshot()
      const text = JSON.stringify({ app: 'kleansweeper', records: {}, wallet: 5, practice: { done: 3, bad: 'x' }, games: [{ level: l.id, mode: 'fair', seconds: 3, hints: 0, replay: false, first: 40, moves: [[DIG, 40, 0]], board: { ...board, mineMap: [...board.mineMap!], state: [...board.state] } }] })
      const back = parseProgress(text)
      expect(Game.restore(back.sessions[l.id]!.board).snapshot()).toEqual(board)
      expect(back.sessions[l.id]!.moves).toEqual([[DIG, 40, 0]])
      expect(back.practice).toEqual({ done: 3 })
    }
  })
})

describe('lessons', () => {
  /** Plays on by logic for a while, then stops at a position with something left to find. */
  const midway = (cfg: (typeof LEVELS)[number], seed: number, moves: number) => {
    const g = new Game(cfg)
    const first = Math.floor(rng(seed)() * cfg.w * cfg.h)
    g.setMines(generate(cfg, first, seed, true).mineMap)
    g.dig(first)
    for (let k = 0; k < moves && g.status === 'playing'; k++) for (const i of findHint(g, first)!.safe) if (g.status === 'playing') g.dig(i)
    return g
  }
  it('are always true, on every kind of board', () => {
    for (const l of LEVELS.filter((l) => l.mines && l.id !== 'custom'))
      for (let seed = 1; seed <= 6; seed++) {
        const g = midway(l, seed, seed)
        if (g.status !== 'playing') continue
        const proofs = new Proofs(g.grid, visible(g), g.mines)
        for (const i of proofs.safe) expect(g.isMine(i)).toBe(false)
        for (const i of proofs.mines) expect(g.isMine(i)).toBe(true)
        for (const i of [...proofs.safe, ...proofs.mines].slice(0, 20)) {
          const steps = proofs.explain(i)
          expect([...steps.at(-1)!.safe, ...steps.at(-1)!.mines]).toContain(i)
          for (const s of steps) for (const c of s.sources) expect(g.state[c]).toBe(OPEN)
        }
        // Any mine that is hit leaves something to learn, because the board is fair.
        const mines = [...g.state.keys()].filter((i) => g.isMine(i))
        g.dig(mines[seed % mines.length])
        const lesson = learn(g, g.exploded!)
        expect(lesson.steps.length).toBeGreaterThan(0)
        // It never calls a mine a guess when the numbers prove it.
        expect(/guess|luck/.test(lesson.verdict)).toBe(!proofs.has(g.exploded!))
      }
  }, 30000)
  it('find the wrong flag behind a tap on a number', () => {
    const g = board(['*...', '....', '....', '...*'])
    g.dig(5); g.dig(1); g.dig(4)
    g.toggleFlag(8)
    expect(g.chord(5).exploded).toBe(0)
    expect(learn(g, 5).verdict).toMatch(/flags/)
  })
})

describe('practice', () => {
  const kinds: Record<string, string> = { done: 'touches', same: 'both still need', more: 'needs' }
  for (const t of TOPICS)
    it(`${t.name}: five different puzzles with a provable answer`, () => {
      expect(t.seeds).toHaveLength(5)
      const seen = new Set<string>()
      for (const seed of t.seeds) {
        const g = makePuzzle(t.id, seed)!
        expect(g).not.toBeNull()
        expect(g.status).toBe('playing')
        seen.add(g.state.join('') + g.adj.join(''))
        const p = new Proofs(g.grid, visible(g, true), g.mines)
        expect(p.safe.length).toBeGreaterThan(0)
        for (const i of p.safe) expect(g.isMine(i)).toBe(false)
        for (let i = 0; i < g.size; i++) if (g.state[i] === FLAG) expect(g.isMine(i)).toBe(true)
        if (kinds[t.id]) expect(p.safe.some((i) => p.explain(i).some((h) => h.why.includes(kinds[t.id])))).toBe(true)
      }
      expect(seen.size).toBe(5)
    })
})

describe('watching a game', () => {
  const record = () => {
    const l = LEVELS.find((l) => l.id === 'hex')!
    const g = new Game(l)
    g.setMines(generate(l, 40, 5, true).mineMap)
    const moves: Move[] = [[DIG, 40, 0]]
    g.dig(40)
    for (let k = 1; g.status === 'playing'; k++) {
      const hint = findHint(g, 40)!
      const cell = hint.safe[0] ?? hint.mines.find((i) => g.state[i] === HIDDEN)!
      const m: Move = [hint.safe.length ? DIG : MARK, cell, moves.at(-1)![2] + (k === 9 ? 250 : 7)]
      perform(g, m)
      moves.push(m)
    }
    return { g, moves }
  }
  it('a link holds the whole game', () => {
    const { g, moves } = record()
    const code = encodeFilm(g, 40, 'fair', moves, 81.4)
    const f = decodeFilm(code)!
    expect(f.moves).toEqual(moves)
    expect(f).toMatchObject({ seconds: 81.4, won: true, first: 40, mode: 'fair' })
    expect(f.cfg.grid).toBe('hex')
    expect(f.mineMap).toEqual(g.mineMap)
    expect(code.length).toBeLessThan(700)
  })
  it('damaged links are refused and never throw', () => {
    const { g, moves } = record()
    const code = encodeFilm(g, 40, 'fair', moves, 81.4)
    for (let k = 1; k < code.length; k += 7) expect(decodeFilm(code.slice(0, k))).toBeNull()
    const rand = rng(3)
    for (let k = 0; k < 300; k++) {
      const at = Math.floor(rand() * code.length)
      const f = decodeFilm(code.slice(0, at) + 'ABxy_-09'[k % 8] + code.slice(at + 1))
      if (f) expect(['won', 'lost']).toContain(f.won ? 'won' : 'lost')
    }
    expect(decodeFilm(encodeFilm(g, 40, 'fair', [...moves, [CHORD, 40, 9999]], 1))).toBeNull()
    // A cell number that only fits the board after it is cut to 32 bits.
    expect(decodeFilm('AQQEAAAACIAKgYCAgAgBPAE')).toBeNull()
    for (const cell of [2 ** 29, 2 ** 30 + 1, g.size]) expect(decodeFilm(encodeFilm(g, 40, 'fair', [moves[0], [MARK, cell, 1], ...moves.slice(1)], 1))).toBeNull()
  })
  it('is quick, and stops longest where the player thought longest', () => {
    const { moves } = record()
    const beats = pace(moves)
    expect(beats).toHaveLength(moves.length)
    expect(beats.reduce((a, b) => a + b.wait, 0)).toBeLessThan(13000)
    expect(beats.filter((b) => b.thought).map((b) => b.thought)).toEqual([25])
    expect(beats.indexOf(beats.reduce((a, b) => (b.wait > a.wait ? b : a)))).toBe(9)
  })
})

describe('sound', () => {
  const none = { origin: 0, opened: [], flagged: [], unflagged: [], exploded: null }
  it('plays the number of a cell, and climbs as an area opens', () => {
    const one = (n: number) => tune({ ...none, opened: [{ i: 0, dist: 0 }] }, [n], false)
    expect(one(3)).toHaveLength(1)
    expect(one(3)[0].rate).toBeGreaterThan(one(1)[0].rate)
    const wave = tune({ ...none, opened: Array.from({ length: 40 }, (_, i) => ({ i, dist: i / 4 })) }, new Uint8Array(40), false)
    expect(wave.length).toBeGreaterThan(3)
    wave.slice(1).forEach((c, k) => {
      expect(c.rate).toBeGreaterThan(wave[k].rate)
      expect(c.at - wave[k].at).toBeGreaterThanOrEqual(50)
    })
  })
  it('stays short and in range on the largest boards', () => {
    const c = tune({ ...none, opened: Array.from({ length: 960 }, (_, i) => ({ i, dist: i / 16 })), flagged: Array.from({ length: 200 }, (_, i) => i) }, new Uint8Array(960), true)
    expect(c.length).toBeLessThan(25)
    for (const x of c) expect(Number.isFinite(x.rate) && x.rate >= 0.5 && x.rate <= 4.5 && x.at < 2000).toBe(true)
  })
  it('plays only the mine when a move hits one', () => {
    expect(tune({ ...none, opened: [{ i: 1, dist: 1 }], exploded: 0 }, [0, 1], false).map((c) => c.voice)).toEqual(['boom'])
  })
  it('makes voices that start and end in silence, so nothing clicks', () => {
    for (const [name, make] of Object.entries(VOICES)) {
      const v = make()
      expect(v.every(Number.isFinite), name).toBe(true)
      expect(Math.max(...v.map(Math.abs)), name).toBeCloseTo(1, 5)
      expect(Math.abs(v[0]) + Math.abs(v[v.length - 1]), name).toBeLessThan(0.001)
    }
  })
})
