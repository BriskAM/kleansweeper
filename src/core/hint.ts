import { FLAG, OPEN, type Game } from './game'
import type { Grid } from './grid'
import { deduce, MINE, shrinkProof, UNKNOWN, type Step } from './solver'

export interface Hint {
  sources: number[]
  safe: number[]
  mines: number[]
  /** Flags that sit on safe cells. */
  wrong: number[]
  /** Cells that earlier steps have already settled. */
  known?: { safe: number[]; mines: number[] }
  why: string
  result: string
}

const many = (n: number, one: string, more: string) => (n === 1 ? one : more)

export function findHint(g: Game, focus: number | null): Hint | null {
  if (g.status !== 'playing') return null
  const cells = new Int8Array(g.size).fill(UNKNOWN)
  const wrong: number[] = []
  for (let i = 0; i < g.size; i++) {
    if (g.state[i] === OPEN) cells[i] = g.adj[i]
    else if (g.state[i] === FLAG) {
      if (g.isMine(i)) cells[i] = MINE
      else wrong.push(i)
    }
  }
  if (wrong.length)
    return {
      sources: [], safe: [], mines: [], wrong: [wrong[0]],
      why: 'Something here does not add up. Check the flags against the numbers next to them.',
      result: 'This flag is on a safe cell. Remove it before you go on.',
    }

  const dist = (s: Step) => {
    if (focus === null) return 0
    const c = s.safe[0] ?? s.mines[0]
    return g.grid.gap(c, focus)
  }
  const steps = deduce(cells, g.grid, g.mines)
  if (!steps.length) return null
  // A cell you can open beats a mine you can flag, then closest to the last move.
  steps.sort((a, b) => Number(!a.safe.length) - Number(!b.safe.length) || dist(a) - dist(b))
  return describe(g.grid, cells, shrinkProof(cells, g.grid, steps[0]))
}

/** Puts one deduction into words. `cells` is the board as it was before that deduction. */
export function describe(grid: Grid, cells: Int8Array, s: Step): Hint {
  return { sources: s.sources, safe: s.safe, mines: s.mines, wrong: [], why: explain(grid, cells, s), result: result(s) }
}

function result(s: Step): string {
  if (s.safe.length && s.mines.length) return `${many(s.safe.length, 'The cell with a circle is', 'The cells with a circle are')} safe. ${many(s.mines.length, 'The red cell is a mine.', 'The red cells are mines.')}`
  if (s.safe.length) return many(s.safe.length, 'This cell is safe to dig.', `These ${s.safe.length} cells are safe to dig.`)
  return many(s.mines.length, 'This cell is a mine. Flag it.', `These ${s.mines.length} cells are mines. Flag them.`)
}

function explain({ near }: Grid, cells: Int8Array, s: Step): string {
  if (s.kind === 'single') {
    const n = cells[s.sources[0]]
    if (s.safe.length) return `This ${n} already touches ${n} ${many(n, 'mine', 'mines')}, so nothing else around it can be one.`
    const known = near[s.sources[0]].filter((j) => cells[j] === MINE).length
    const left = n - known
    return `This ${n} still needs ${left} ${many(left, 'mine', 'mines')}, and it has exactly ${left} hidden ${many(left, 'cell', 'cells')} left.`
  }
  if (s.kind === 'pair') {
    // `b` needs more mines than `a`, by exactly as many cells as only `b` touches.
    const [a, b] = s.sources
    const hidden = (i: number) => near[i].filter((j) => cells[j] === UNKNOWN)
    const need = cells[a] - near[a].filter((j) => cells[j] === MINE).length
    const extra = hidden(b).filter((j) => !near[a].includes(j)).length
    if (!extra) return `These two numbers both still need ${need}. Every hidden cell of the ${cells[b]} also touches the other number, so the mines are all there and the rest are safe.`
    return `One of these numbers needs ${extra} more ${many(extra, 'mine', 'mines')} than the other, and only ${extra} of its hidden cells ${many(extra, 'is', 'are')} out of the other's reach. So the extra ${many(extra, 'mine is', 'mines are')} there${s.safe.length ? ', and the cells only the other one touches are safe' : ''}.`
  }
  if (s.kind === 'cases')
    return `Look at these ${s.sources.length} numbers together. ${s.safe.length ? 'With a mine in one of the cells next to them' : 'Without a mine in one of the cells next to them'}, they could not all be right.`
  return 'Count the mines that are left. Only some arrangements use exactly that many.'
}
