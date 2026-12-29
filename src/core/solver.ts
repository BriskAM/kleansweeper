import { neighbours } from './grid'

export const UNKNOWN = -1
export const MINE = -2

export type StepKind = 'single' | 'pair' | 'cases' | 'count'

/** One logical deduction: `sources` are the numbers that prove it. */
export interface Step {
  kind: StepKind
  sources: number[]
  safe: number[]
  mines: number[]
}

interface Constraint {
  cell: number
  unknown: number[]
  need: number
}

/** Above this many unknown cells, counting the remaining mines is not something a person can do. */
const COUNT_LIMIT = 32
const NODE_LIMIT = 40000
const EFFORT: Record<StepKind, number> = { single: 0, pair: 1, cases: 4, count: 6 }

/**
 * Finds what can be proved from the visible board. `cells` holds 0-8 for open
 * numbers, UNKNOWN for hidden cells and MINE for known mines. The simplest kind
 * of reasoning that finds something wins, so hints stay as easy as possible.
 */
export function deduce(cells: Int8Array, w: number, h: number, mines: number, hole?: Uint8Array): Step[] {
  const near = neighbours(w, h, hole)
  const cons: Constraint[] = []
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] < 0) continue
    let need = cells[i]
    const unknown: number[] = []
    for (const j of near[i]) {
      if (cells[j] === MINE) need--
      else if (cells[j] === UNKNOWN) unknown.push(j)
    }
    if (unknown.length) cons.push({ cell: i, unknown, need })
  }

  const steps: Step[] = []
  for (const c of cons) {
    if (c.need === 0) steps.push({ kind: 'single', sources: [c.cell], safe: c.unknown, mines: [] })
    else if (c.need === c.unknown.length) steps.push({ kind: 'single', sources: [c.cell], safe: [], mines: c.unknown })
  }
  if (steps.length) return steps

  const byCell = new Map<number, Constraint>()
  for (const c of cons) byCell.set(c.cell, c)
  for (const a of cons) {
    const ax = a.cell % w
    const ay = (a.cell / w) | 0
    for (let y = Math.max(0, ay - 2); y <= Math.min(h - 1, ay + 2); y++)
      for (let x = Math.max(0, ax - 2); x <= Math.min(w - 1, ax + 2); x++) {
        const b = byCell.get(y * w + x)
        if (!b || b === a) continue
        const onlyB = b.unknown.filter((c) => !a.unknown.includes(c))
        if (onlyB.length === b.unknown.length || b.need - a.need !== onlyB.length) continue
        const onlyA = a.unknown.filter((c) => !b.unknown.includes(c))
        if (onlyA.length || onlyB.length)
          steps.push({ kind: 'pair', sources: [a.cell, b.cell], safe: onlyA, mines: onlyB })
      }
  }
  if (steps.length) return steps
  return byCases(cells, cons, mines)
}

interface Part {
  cons: Constraint[]
  boxes: number[][]
  size: number
  /** For each possible mine total: the fewest and most mines each box can hold. */
  totals: Map<number, { min: number[]; max: number[] }> | null
}

function split(cons: Constraint[]): Constraint[][] {
  const owner = new Map<number, number[]>()
  cons.forEach((c, k) => c.unknown.forEach((u) => (owner.get(u) ?? owner.set(u, []).get(u)!).push(k)))
  const seen = new Uint8Array(cons.length)
  const out: Constraint[][] = []
  for (let k = 0; k < cons.length; k++) {
    if (seen[k]) continue
    seen[k] = 1
    const queue = [k]
    for (let q = 0; q < queue.length; q++)
      for (const u of cons[queue[q]].unknown)
        for (const n of owner.get(u)!)
          if (!seen[n]) {
            seen[n] = 1
            queue.push(n)
          }
    out.push(queue.map((n) => cons[n]))
  }
  return out
}

/** Tries every arrangement for a connected group. Cells seen by the same numbers are one box. */
function enumerate(cons: Constraint[]): Part {
  const touching = new Map<number, number[]>()
  cons.forEach((c, k) => c.unknown.forEach((u) => (touching.get(u) ?? touching.set(u, []).get(u)!).push(k)))
  const groups = new Map<string, { cells: number[]; cons: number[] }>()
  for (const [cell, ks] of touching) {
    const key = ks.join()
    const g = groups.get(key)
    if (g) g.cells.push(cell)
    else groups.set(key, { cells: [cell], cons: ks })
  }
  const list = [...groups.values()].sort((a, b) => a.cons[0] - b.cons[0])
  const need = cons.map((c) => c.need)
  const room = cons.map((c) => c.unknown.length)
  const pick = new Array<number>(list.length).fill(0)
  const totals: NonNullable<Part['totals']> = new Map()
  let nodes = 0

  const walk = (b: number, total: number): boolean => {
    if (++nodes > NODE_LIMIT) return false
    if (b === list.length) {
      const t = totals.get(total)
      if (!t) totals.set(total, { min: pick.slice(), max: pick.slice() })
      else
        for (let k = 0; k < pick.length; k++) {
          if (pick[k] < t.min[k]) t.min[k] = pick[k]
          if (pick[k] > t.max[k]) t.max[k] = pick[k]
        }
      return true
    }
    const box = list[b]
    const n = box.cells.length
    let low = 0
    let high = n
    for (const c of box.cons) {
      high = Math.min(high, need[c])
      low = Math.max(low, need[c] - (room[c] - n))
    }
    for (const c of box.cons) room[c] -= n
    let ok = true
    for (let k = low; ok && k <= high; k++) {
      for (const c of box.cons) need[c] -= k
      pick[b] = k
      ok = walk(b + 1, total + k)
      for (const c of box.cons) need[c] += k
    }
    for (const c of box.cons) room[c] += n
    return ok
  }
  const done = walk(0, 0)
  return { cons, boxes: list.map((g) => g.cells), size: touching.size, totals: done ? totals : null }
}

function read(part: Part, allowed: (total: number) => boolean) {
  const safe: number[] = []
  const mines: number[] = []
  if (!part.totals) return { safe, mines }
  const live = [...part.totals].filter(([t]) => allowed(t)).map(([, v]) => v)
  if (!live.length) return { safe, mines }
  part.boxes.forEach((box, k) => {
    if (live.every((v) => v.max[k] === 0)) safe.push(...box)
    else if (live.every((v) => v.min[k] === box.length)) mines.push(...box)
  })
  return { safe, mines }
}

function byCases(cells: Int8Array, cons: Constraint[], mines: number): Step[] {
  const parts = split(cons).map(enumerate)
  const steps: Step[] = []
  for (const p of parts) {
    const r = read(p, () => true)
    if (r.safe.length || r.mines.length) steps.push({ kind: 'cases', sources: p.cons.map((c) => c.cell), ...r })
  }
  if (steps.length) return steps

  let left = mines
  const unknown: number[] = []
  for (let i = 0; i < cells.length; i++) {
    if (cells[i] === MINE) left--
    else if (cells[i] === UNKNOWN) unknown.push(i)
  }
  if (!unknown.length || unknown.length > COUNT_LIMIT || parts.some((p) => !p.totals)) return []

  const edge = new Set(cons.flatMap((c) => c.unknown))
  const far = unknown.filter((i) => !edge.has(i))
  const sums = (skip: number) => {
    let set = new Set([0])
    parts.forEach((p, k) => {
      if (k === skip) return
      const next = new Set<number>()
      for (const s of set) for (const t of p.totals!.keys()) next.add(s + t)
      set = next
    })
    return [...set]
  }
  const fits = (n: number) => n >= 0 && n <= far.length
  const safe: number[] = []
  const found: number[] = []
  parts.forEach((p, k) => {
    const others = sums(k)
    const r = read(p, (t) => others.some((o) => fits(left - t - o)))
    safe.push(...r.safe)
    found.push(...r.mines)
  })
  if (far.length) {
    const rest = sums(-1).map((s) => left - s).filter(fits)
    if (rest.length && rest.every((n) => n === 0)) safe.push(...far)
    else if (rest.length && rest.every((n) => n === far.length)) found.push(...far)
  }
  if (!safe.length && !found.length) return []
  return [{ kind: 'count', sources: cons.map((c) => c.cell), safe, mines: found }]
}

/** Cuts a long proof down to the few numbers that are really needed for one cell. */
export function shrinkProof(cells: Int8Array, w: number, h: number, step: Step, hole?: Uint8Array): Step {
  if (step.kind !== 'cases') return step
  const isSafe = step.safe.length > 0
  const target = isSafe ? step.safe[0] : step.mines[0]
  const near = neighbours(w, h, hole)
  const far = (i: number) => Math.hypot((i % w) - (target % w), ((i / w) | 0) - ((target / w) | 0))
  const all = [...step.sources].sort((a, b) => far(a) - far(b)).map((cell): Constraint => {
    let need = cells[cell]
    const unknown: number[] = []
    for (const j of near[cell]) {
      if (cells[j] === MINE) need--
      else if (cells[j] === UNKNOWN) unknown.push(j)
    }
    return { cell, unknown, need }
  })
  const proves = (cs: Constraint[]) => {
    const part = split(cs).find((p) => p.some((c) => c.unknown.includes(target)))
    if (!part) return false
    const r = read(enumerate(part), () => true)
    return (isSafe ? r.safe : r.mines).includes(target)
  }
  let n = 1
  while (n < all.length && !proves(all.slice(0, n))) n++
  let kept = all.slice(0, n)
  if (!proves(kept)) return step
  for (const c of [...kept].reverse()) {
    const without = kept.filter((k) => k !== c)
    if (without.length && proves(without)) kept = without
  }
  return { kind: 'cases', sources: kept.map((c) => c.cell), safe: isSafe ? [target] : [], mines: isSafe ? [] : [target] }
}

/** Plays a board from `first` using logic only. Returns the final view of the board. */
export function solve(mineMap: Uint8Array, w: number, h: number, first: number, hole?: Uint8Array) {
  const near = neighbours(w, h, hole)
  let mines = 0
  for (const m of mineMap) mines += m
  const cells = new Int8Array(mineMap.length).fill(UNKNOWN)
  let left = mineMap.length - mines
  if (hole)
    for (let i = 0; i < hole.length; i++)
      if (hole[i]) {
        cells[i] = 0
        left--
      }
  const open = (start: number) => {
    const stack = [start]
    while (stack.length) {
      const i = stack.pop()!
      if (cells[i] !== UNKNOWN) continue
      let n = 0
      for (const j of near[i]) n += mineMap[j]
      cells[i] = n
      left--
      if (!n) stack.push(...near[i])
    }
  }
  // How much reasoning the board asks for beyond reading single numbers.
  let effort = 0
  open(first)
  while (left) {
    const steps = deduce(cells, w, h, mines, hole)
    if (!steps.length) break
    effort += EFFORT[steps[0].kind]
    for (const s of steps) {
      for (const i of s.mines) cells[i] = MINE
      for (const i of s.safe) open(i)
    }
  }
  return { solved: left === 0, cells, effort }
}
