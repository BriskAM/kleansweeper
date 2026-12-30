import { FLAG, Game, OPEN } from './game'
import { generate } from './generate'
import { gridOf } from './grid'
import { Proofs, visible } from './lesson'
import { rng } from './rng'
import { deduce, MINE, UNKNOWN, type Step } from './solver'

export interface Topic {
  id: string
  name: string
  /** What to look for, in one or two short sentences. */
  tip: string
  /** Seeds that are known to give a good puzzle, so the set is the same for everyone. */
  seeds: number[]
}

const W = 7
const H = 7
const MINES = 10

export const TOPICS: Topic[] = [
  { id: 'done', name: 'Finished numbers', tip: 'When a number already touches all its mines, every other cell around it is safe.', seeds: [2, 3, 4, 5, 7] },
  { id: 'same', name: 'Two equal numbers', tip: 'If two numbers need the same mines and one sees extra cells, those extra cells are safe.', seeds: [3, 4, 9, 11, 16] },
  { id: 'more', name: 'One needs more', tip: 'Compare two numbers side by side. The one that needs more must have its extra mines in the cells only it can see.', seeds: [6, 17, 36, 38, 43] },
  { id: '121', name: 'The 1-2-1', tip: 'Three numbers in a row that still need 1, 2 and 1 against a wall: the mines are next to the 1s, and the cell next to the 2 is safe.', seeds: [4, 6, 10, 16, 20] },
  { id: '1221', name: 'The 1-2-2-1', tip: 'Four numbers that still need 1, 2, 2 and 1 against a wall: the mines are next to the 2s, and the cells next to the 1s are safe.', seeds: [65, 99, 132, 166, 200] },
  { id: 'cases', name: 'Try every case', tip: 'Put a mine in one cell and follow what it forces. If that breaks a number, the cell is safe.', seeds: [119, 205, 225, 403, 457] },
  { id: 'count', name: 'Count the rest', tip: 'Near the end, count how many mines are left. That number can rule out a cell that nothing else can.', seeds: [9, 11, 23, 38, 46] },
]

/** Looks for numbers in a straight line that still need `want`, with all their hidden cells on one side. */
function line(cells: Int8Array, want: number[]): boolean {
  const { near } = gridOf({ w: W, h: H })
  const need = (i: number) => (cells[i] < 0 ? -1 : cells[i] - near[i].filter((j) => cells[j] === MINE).length)
  const inside = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H
  for (const [dx, dy] of [[1, 0], [0, 1]])
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++)
        for (const side of [-1, 1]) {
          const ok = want.every((n, k) => {
            const cx = x + dx * k, cy = y + dy * k
            if (!inside(cx, cy) || need(cy * W + cx) !== n) return false
            const wx = cx + dy * side, wy = cy + dx * side
            if (!inside(wx, wy) || cells[wy * W + wx] !== UNKNOWN) return false
            return near[cy * W + cx].every((j) => cells[j] !== UNKNOWN || (dx ? Math.floor(j / W) === wy : j % W === wx))
          })
          if (ok) return true
        }
  return false
}

function fits(id: string, cells: Int8Array, steps: Step[]): boolean {
  const kind = steps[0].kind
  const { near } = gridOf({ w: W, h: H })
  const need = (i: number) => cells[i] - near[i].filter((j) => cells[j] === MINE).length
  if (id === 'done') return kind === 'single' && steps.some((s) => s.safe.length > 0) && steps.length < 4
  if (id === 'cases' || id === 'count') return kind === id && steps.some((s) => s.safe.length > 0)
  if (kind !== 'pair') return false
  if (id === '121') return line(cells, [1, 2, 1]) && !line(cells, [1, 2, 2, 1])
  if (id === '1221') return line(cells, [1, 2, 2, 1])
  if (id === 'same') return steps.every((s) => !s.mines.length) && steps.some((s) => need(s.sources[0]) === need(s.sources[1]))
  // The mine has to be found first, so no safe cell may follow from two equal numbers alone.
  return steps.some((s) => s.mines.length > 0) && steps.every((s) => s.mines.length > 0) && !line(cells, [1, 2, 1]) && !line(cells, [1, 2, 2, 1])
}

/** A small position that needs exactly one idea, or null when this seed does not lead to one. */
export function makePuzzle(id: string, seed: number): Game | null {
  const rand = rng(seed)
  const cfg = { w: W, h: H, mines: MINES }
  const start = Math.floor(rand() * W * H)
  const board = generate(cfg, start, seed, true, id === 'done' ? 'gentle' : 'any', 400)
  if (!board.fair) return null
  const grid = gridOf(cfg)
  const g = new Game(cfg)
  g.setMines(board.mineMap)
  g.dig(start)
  const marked = new Set<number>()
  while (g.status === 'playing') {
    const cells = visible(g, true)
    const steps = deduce(cells, grid, MINES)
    if (!steps.length) return null
    // A few open numbers to look at, and not just the last corner.
    const open = cells.filter((c) => c > 0).length, hidden = cells.filter((c) => c === UNKNOWN).length
    if (open >= 6 && hidden >= 3 && hidden <= (id === 'count' ? 9 : 32) && fits(id, cells, steps)) {
      // Few right answers, or a guess would do.
      const { length } = new Proofs(grid, cells, MINES).safe
      if (length > 0 && length <= 4 && length * 2 <= hidden) return g
    }
    for (const s of steps) {
      for (const i of s.mines) if (!marked.has(i)) { marked.add(i); if (g.state[i] !== FLAG) g.toggleFlag(i) }
      for (const i of s.safe) if (g.status === 'playing' && g.state[i] !== OPEN) g.dig(i)
    }
  }
  return null
}

/** Looks for a new puzzle, starting from a random seed. */
export function findPuzzle(id: string, seed: number, tries = 400): Game | null {
  for (let k = 0; k < tries; k++) {
    const g = makePuzzle(id, (seed + k * 7919) >>> 0)
    if (g) return g
  }
  return null
}
