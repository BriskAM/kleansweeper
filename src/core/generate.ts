import { gridOf } from './grid'
import { rng } from './rng'
import { solve, UNKNOWN } from './solver'
import type { Config } from './game'

export interface Board {
  mineMap: Uint8Array
  /** True when the board is proven to be winnable without guessing. */
  fair: boolean
  tries: number
  /** How much reasoning beyond single numbers the board needs. */
  effort: number
}

/** Which of several fair boards to keep. */
export type Challenge = 'gentle' | 'any' | 'tricky'

const CANDIDATES = 6
/** Stop comparing boards after this long. The player is waiting for the first dig. */
const COMPARE_MS = 120

export function generate(cfg: Config, first: number, seed: number, noGuess: boolean, challenge: Challenge = 'any', budgetMs = 6000): Board {
  const { w, h, mines, hole } = cfg
  const size = w * h
  const grid = gridOf(cfg)
  const { near } = grid
  const rand = rng(seed)
  let zone = new Set([first, ...near[first]])
  const cells = hole ? size - hole.reduce((a, b) => a + b, 0) : size
  if (cells - zone.size < mines) zone = new Set([first])
  const free: number[] = []
  for (let i = 0; i < size; i++) if (!zone.has(i) && !hole?.[i]) free.push(i)

  const place = () => {
    const pool = free.slice()
    const map = new Uint8Array(size)
    for (let k = 0; k < mines; k++) {
      const r = k + Math.floor(rand() * (pool.length - k))
      ;[pool[k], pool[r]] = [pool[r], pool[k]]
      map[pool[k]] = 1
    }
    return map
  }
  if (!noGuess) return { mineMap: place(), fair: false, tries: 1, effort: 0 }

  const start = performance.now()
  const end = start + budgetMs
  const wanted = challenge === 'any' ? 1 : CANDIDATES
  let found = 0
  let best: Board | null = null
  let tries = 0
  let map = place()
  while (performance.now() < end && !(best && performance.now() - start > COMPARE_MS)) {
    // Most random boards get stuck somewhere. Moving a mine away from the stuck
    // edge fixes that spot far faster than starting over.
    for (let k = 0; k < 150 && performance.now() < end; k++) {
      tries++
      const { solved, cells, effort } = solve(map, grid, first, hole)
      if (solved) {
        if (!best || (challenge === 'tricky' ? effort > best.effort : effort < best.effort))
          best = { mineMap: map, fair: true, tries, effort }
        if (++found >= wanted) return best
        break
      }
      const edge: number[] = []
      const spots: number[] = []
      for (const i of free) {
        if (cells[i] !== UNKNOWN) continue
        const onEdge = near[i].some((j) => cells[j] >= 0)
        if (map[i] && onEdge) edge.push(i)
        else if (!map[i] && !onEdge) spots.push(i)
      }
      if (!spots.length) for (const i of free) if (!map[i]) spots.push(i)
      if (!edge.length || !spots.length) break
      map[edge[Math.floor(rand() * edge.length)]] = 0
      map[spots[Math.floor(rand() * spots.length)]] = 1
    }
    map = place()
  }
  return best ?? { mineMap: map, fair: false, tries, effort: 0 }
}
