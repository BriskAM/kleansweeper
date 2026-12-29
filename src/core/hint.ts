import { FLAG, OPEN, type Game } from './game'
import { deduce, MINE, shrinkProof, UNKNOWN, type Step } from './solver'

export interface Hint {
  sources: number[]
  safe: number[]
  mines: number[]
  /** Flags that sit on safe cells. */
  wrong: number[]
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
    return Math.hypot((c % g.w) - (focus % g.w), Math.floor(c / g.w) - Math.floor(focus / g.w))
  }
  const steps = deduce(cells, g.w, g.h, g.mines, g.hole)
  if (!steps.length) return null
  // A cell you can open beats a mine you can flag, then closest to the last move.
  steps.sort((a, b) => Number(!a.safe.length) - Number(!b.safe.length) || dist(a) - dist(b))
  const s = shrinkProof(cells, g.w, g.h, steps[0], g.hole)
  return { sources: s.sources, safe: s.safe, mines: s.mines, wrong: [], why: explain(g, cells, s), result: result(s) }
}

function result(s: Step): string {
  if (s.safe.length && s.mines.length) return 'The ringed cells are safe. The crossed cells are mines.'
  if (s.safe.length) return many(s.safe.length, 'This cell is safe to dig.', `These ${s.safe.length} cells are safe to dig.`)
  return many(s.mines.length, 'This cell is a mine. Flag it.', `These ${s.mines.length} cells are mines. Flag them.`)
}

function explain(g: Game, cells: Int8Array, s: Step): string {
  if (s.kind === 'single') {
    const n = cells[s.sources[0]]
    if (s.safe.length) return `This ${n} already touches ${n} ${many(n, 'mine', 'mines')}, so nothing else around it can be one.`
    const known = g.near[s.sources[0]].filter((j) => cells[j] === MINE).length
    const left = n - known
    return `This ${n} still needs ${left} ${many(left, 'mine', 'mines')}, and it has exactly ${left} hidden ${many(left, 'cell', 'cells')} left.`
  }
  if (s.kind === 'pair') {
    const [a, b] = s.sources
    return `Compare this ${cells[a]} and ${cells[b]}. They share hidden cells, and the mines they still need decide what is in the cells they do not share.`
  }
  if (s.kind === 'cases')
    return `Look at these ${s.sources.length} numbers together. Every arrangement of mines that fits them gives the same answer for one cell.`
  return 'Count the mines that are left. Only some arrangements use exactly that many.'
}
