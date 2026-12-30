import { gridOf, type Grid, type Size } from './grid'

export const HIDDEN = 0
export const OPEN = 1
export const FLAG = 2

export type Status = 'ready' | 'playing' | 'won' | 'lost'

export interface Config extends Size {
  mines: number
  /** Name of the shape, if it has one. */
  shape?: string
}

/** What a move changed. The renderer turns this into animation. */
export interface Change {
  origin: number
  /** Opened cells, with the distance the ripple travelled to reach each one. */
  opened: { i: number; dist: number }[]
  flagged: number[]
  unflagged: number[]
  exploded: number | null
}

export interface Snapshot extends Config {
  mineMap: Uint8Array | null
  state: Uint8Array
  status: Status
  exploded: number | null
}

const none = (origin: number): Change => ({ origin, opened: [], flagged: [], unflagged: [], exploded: null })

export class Game {
  readonly w: number
  readonly h: number
  readonly mines: number
  readonly size: number
  readonly hole?: Uint8Array
  readonly shape?: string
  readonly grid: Grid
  readonly near: number[][]
  /** Null until the first dig, so the first dig can always be safe. */
  mineMap: Uint8Array | null = null
  readonly adj: Uint8Array
  readonly state: Uint8Array
  status: Status = 'ready'
  exploded: number | null = null

  constructor({ w, h, mines, hole, shape, grid }: Config) {
    this.w = w
    this.h = h
    this.mines = mines
    this.size = w * h
    this.hole = hole
    this.shape = shape
    this.grid = gridOf({ w, h, hole, grid })
    this.near = this.grid.near
    this.adj = new Uint8Array(this.size)
    this.state = new Uint8Array(this.size)
    // A hole counts as open and empty, so nothing has to treat it as special.
    if (hole) for (let i = 0; i < this.size; i++) if (hole[i]) this.state[i] = OPEN
  }

  static restore(s: Snapshot): Game {
    const g = new Game(s)
    if (s.mineMap) g.setMines(s.mineMap)
    g.state.set(s.state)
    g.status = s.status
    g.exploded = s.exploded
    return g
  }

  /** Everything needed to make this board again, without its mines. */
  config(): Config {
    const { kind } = this.grid
    return { w: this.w, h: this.h, mines: this.mines, ...(this.hole && { hole: this.hole, shape: this.shape }), ...(kind !== 'square' && { grid: kind }) }
  }

  snapshot(): Snapshot {
    return {
      ...this.config(),
      mineMap: this.mineMap?.slice() ?? null,
      state: this.state.slice(), status: this.status, exploded: this.exploded,
    }
  }

  setMines(map: Uint8Array) {
    this.mineMap = map.slice()
    for (let i = 0; i < this.size; i++) {
      let n = 0
      for (const j of this.near[i]) n += map[j]
      this.adj[i] = n
    }
    if (this.status === 'ready') this.status = 'playing'
  }

  get flags(): number {
    let n = 0
    for (const s of this.state) if (s === FLAG) n++
    return n
  }

  isMine(i: number) {
    return this.mineMap?.[i] === 1
  }

  dig(i: number): Change {
    const c = none(i)
    if (this.status !== 'playing' || this.state[i] !== HIDDEN) return c
    this.open([i], c)
    return c
  }

  toggleFlag(i: number): Change {
    const c = none(i)
    if (this.status !== 'playing' || this.state[i] === OPEN) return c
    if (this.state[i] === FLAG) {
      this.state[i] = HIDDEN
      c.unflagged.push(i)
    } else {
      this.state[i] = FLAG
      c.flagged.push(i)
    }
    return c
  }

  /**
   * Tap on a number. Opens the rest when its flags are all placed, or flags the
   * rest when every hidden neighbour has to be a mine.
   */
  chord(i: number, autoFlag = true): Change {
    const c = none(i)
    if (this.status !== 'playing' || this.state[i] !== OPEN || !this.adj[i]) return c
    const hidden = this.near[i].filter((j) => this.state[j] === HIDDEN)
    const flags = this.near[i].filter((j) => this.state[j] === FLAG).length
    if (!hidden.length) return c
    if (flags === this.adj[i]) this.open(hidden, c)
    else if (autoFlag && flags + hidden.length === this.adj[i]) {
      for (const j of hidden) this.state[j] = FLAG
      c.flagged.push(...hidden)
    }
    return c
  }

  private open(starts: number[], c: Change) {
    const hit = starts.find((i) => this.isMine(i))
    if (hit !== undefined) {
      this.status = 'lost'
      this.exploded = hit
      c.exploded = hit
      c.origin = hit
      return
    }
    const dist = new Map<number, number>()
    const queue: number[] = []
    for (const s of starts) {
      this.state[s] = OPEN
      dist.set(s, starts.length > 1 ? 1 : 0)
      queue.push(s)
    }
    for (let q = 0; q < queue.length; q++) {
      const i = queue[q]
      if (this.adj[i]) continue
      const d = dist.get(i)!
      for (const j of this.near[i]) {
        const nd = d + this.grid.gap(i, j)
        const known = dist.get(j)
        if (known !== undefined) {
          if (nd < known) dist.set(j, nd)
        } else if (this.state[j] === HIDDEN) {
          this.state[j] = OPEN
          dist.set(j, nd)
          queue.push(j)
        }
      }
    }
    c.opened = queue.map((i) => ({ i, dist: dist.get(i)! }))
    let left = 0
    for (const s of this.state) if (s !== OPEN) left++
    if (left === this.mines) this.status = 'won'
  }
}
