import { FLAG, OPEN, type Game } from './game'
import type { Grid } from './grid'
import { describe, type Hint } from './hint'
import { deduce, MINE, SAFE, shrinkProof, UNKNOWN, type Step } from './solver'

/** Everything that can be proved from one position without opening anything, and how. */
export class Proofs {
  readonly safe: number[] = []
  readonly mines: number[] = []
  private readonly how = new Map<number, { step: Step; cells: Int8Array }>()

  constructor(private readonly grid: Grid, start: Int8Array, total: number) {
    let cells = start
    for (;;) {
      const fresh = new Map<number, Step>()
      for (const step of deduce(cells, grid, total))
        for (const i of [...step.safe, ...step.mines]) if (!fresh.has(i)) fresh.set(i, step)
      if (!fresh.size) return
      const next = cells.slice()
      for (const [i, step] of fresh) {
        this.how.set(i, { step, cells })
        const safe = step.safe.includes(i)
        next[i] = safe ? SAFE : MINE
        ;(safe ? this.safe : this.mines).push(i)
      }
      cells = next
    }
  }

  has(i: number) {
    return this.how.has(i)
  }

  /** The deductions that lead to one cell, in the order a person would make them. */
  explain(target: number): Hint[] {
    const out: Hint[] = []
    const seen = new Set<number>()
    const visit = (i: number) => {
      const found = this.how.get(i)
      if (!found || seen.has(i)) return
      const s = shrinkProof(found.cells, this.grid, found.step, i)
      for (const c of [...s.safe, ...s.mines]) seen.add(c)
      // What this step takes as known has to be shown first.
      for (const from of s.sources) for (const j of this.grid.near[from]) if (found.cells[j] === MINE || found.cells[j] === SAFE) visit(j)
      out.push({ ...describe(this.grid, found.cells, s), known: { safe: out.flatMap((h) => h.safe), mines: out.flatMap((h) => h.mines) } })
    }
    visit(target)
    return out
  }
}

/** The numbers a player can see. Flags are left out, because they can be wrong. */
export function visible(g: Game, trustFlags = false): Int8Array {
  return Int8Array.from(g.state, (s, i) => (s === OPEN ? g.adj[i] : trustFlags && s === FLAG ? MINE : UNKNOWN))
}

export interface Lesson {
  /** One line for the end screen. */
  verdict: string
  steps: Hint[]
}

/** A longer explanation than this teaches nothing. An easier move is shown instead. */
const LONGEST = 4

/** Why a lost game was lost, and what could have been seen. `last` is the cell that was tapped. */
export function learn(g: Game, last: number): Lesson {
  const hit = g.exploded!
  const proofs = new Proofs(g.grid, visible(g), g.mines)
  if (g.state[last] === OPEN) {
    // A tap on a number opened its neighbours, so one of the flags around it was wrong.
    const flag = g.near[last].find((i) => g.state[i] === FLAG && !g.isMine(i))
    const target = [flag, hit].find((i) => i !== undefined && proofs.has(i) && proofs.explain(i).length <= LONGEST)
    return { verdict: 'One of the flags was on a safe cell.', steps: target === undefined ? [] : proofs.explain(target) }
  }
  if (proofs.has(hit)) {
    const steps = proofs.explain(hit)
    if (steps.length <= LONGEST) return { verdict: 'That mine could be worked out.', steps }
  }
  let best: Hint[] = []
  for (const i of proofs.safe.slice().sort((a, b) => g.grid.gap(a, hit) - g.grid.gap(b, hit)).slice(0, 12)) {
    const steps = proofs.explain(i)
    if (!best.length || steps.length < best.length) best = steps
  }
  if (proofs.has(hit)) return best.length
    ? { verdict: 'That mine could be worked out, but another cell was easier.', steps: best }
    : { verdict: 'That mine could be worked out, in many steps.', steps: proofs.explain(hit) }
  return best.length
    ? { verdict: 'That was a guess, but another cell was safe.', steps: best }
    : { verdict: 'No safe cell could be proved here. That was bad luck.', steps: [] }
}
