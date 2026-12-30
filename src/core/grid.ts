/**
 * How cells touch each other. `torus` joins left with right and top with bottom. `mobius` joins
 * left with right after a half twist, so the top of one side meets the bottom of the other.
 */
export type GridKind = 'square' | 'hex' | 'torus' | 'mobius'
export const KINDS: GridKind[] = ['square', 'hex', 'torus', 'mobius']

export interface Size {
  w: number
  h: number
  /** For boards that are not rectangles: 1 where there is no cell. */
  hole?: Uint8Array
  /** Left out for the usual square board. */
  grid?: GridKind
}

/** Height of one row of hexagons, when each is 1 wide. */
export const HEX_ROW = Math.sqrt(3) / 2
/** Height of one whole hexagon, tip to tip. */
export const HEX_TALL = 2 / Math.sqrt(3)

export interface Grid {
  kind: GridKind
  w: number
  h: number
  /** Which cells each cell touches. Everything else about a board follows from this. */
  near: number[][]
  /**
   * The cell at a place on the plane, or -1. Boards that wrap repeat for ever, so any column
   * (and on a torus any row) has a cell. Every second lap of a Möbius strip is upside down.
   */
  at(u: number, v: number): number
  /** Distance between two cells, the short way round. */
  gap(a: number, b: number): number
}

const mod = (n: number, m: number) => ((n % m) + m) % m
const plain = new Map<string, Grid>()
const shaped = new WeakMap<Uint8Array, Grid>()

/** Rows of hexagons are shifted: odd ones sit half a cell to the right. */
const shift = (kind: GridKind, y: number) => (kind === 'hex' && y & 1 ? 0.5 : 0)

/** The grid for a board. Cached, because every module needs it. */
export function gridOf({ w, h, hole, grid: kind = 'square' }: Size): Grid {
  const key = `${kind}${w}x${h}`
  const hit = hole ? shaped.get(hole) : plain.get(key)
  if (hit && hit.kind === kind && hit.w === w) return hit

  const at = (u: number, v: number) => {
    if (kind === 'torus') return mod(v, h) * w + mod(u, w)
    if (v < 0 || v >= h) return -1
    if (kind === 'mobius') return (mod(Math.floor(u / w), 2) ? h - 1 - v : v) * w + mod(u, w)
    return u < 0 || u >= w ? -1 : v * w + u
  }
  const gap = (a: number, b: number) => {
    const ax = a % w, bx = b % w, ay = Math.floor(a / w), by = Math.floor(b / w)
    const dx = Math.abs(ax - bx), dy = Math.abs(ay - by)
    if (kind === 'torus') return Math.hypot(Math.min(dx, w - dx), Math.min(dy, h - dy))
    if (kind === 'mobius') return Math.min(Math.hypot(dx, dy), Math.hypot(w - dx, ay - (h - 1 - by)))
    if (kind === 'hex') return Math.hypot(ax + shift(kind, ay) - bx - shift(kind, by), dy * HEX_ROW)
    return Math.hypot(dx, dy)
  }
  const around = (x: number, y: number): [number, number][] => {
    if (kind !== 'hex') return [[x - 1, y - 1], [x, y - 1], [x + 1, y - 1], [x - 1, y], [x + 1, y], [x - 1, y + 1], [x, y + 1], [x + 1, y + 1]]
    const o = y & 1
    return [[x - 1 + o, y - 1], [x + o, y - 1], [x - 1, y], [x + 1, y], [x - 1 + o, y + 1], [x + o, y + 1]]
  }
  const near: number[][] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x
      // On a very small board two sides can lead to the same cell. It still counts once.
      near.push(hole?.[i] ? [] : [...new Set(around(x, y).map(([u, v]) => at(u, v)))].filter((j) => j >= 0 && j !== i && !hole?.[j]))
    }
  const out: Grid = { kind, w, h, near, at, gap }
  if (hole) shaped.set(hole, out)
  else plain.set(key, out)
  return out
}
