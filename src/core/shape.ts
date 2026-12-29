import { rng } from './rng'

/** A board that is not a rectangle. `hole` is 1 where there is no cell. */
export interface Shape {
  name: string
  hole: Uint8Array
  cells: number
}

type Rule = (x: number, y: number, rand: () => number) => boolean
const sq = (v: number) => v * v
const disc = (x: number, y: number, cx: number, cy: number, r: number) => sq(x - cx) + sq(y - cy) < r * r

/**
 * Each rule says if a point belongs to the board. Both axes run from -1 to 1.
 * Only plain arithmetic is used, because every browser has to agree on the daily board
 * and functions such as `sin`, or even `**`, may differ in the last digit.
 */
const RULES: [string, () => Rule][] = [
  ['Heart', () => (x, y) => {
    const u = Math.abs(x) * 1.18, v = -y * 1.12 + 0.12
    const a = u * u + v * v - 0.86
    return a * a * a - u * u * v * v * v < 0
  }],
  ['Ring', () => (x, y) => disc(x, y, 0, 0, 1.06) && !disc(x, y, 0, 0, 0.41)],
  ['Moon', () => (x, y) => disc(x, y, 0, 0, 1.06) && !disc(x, y, 0.56, -0.3, 0.66)],
  ['Cat', () => (x, y) => {
    const u = Math.abs(x)
    return sq(u / 0.98) + sq((y - 0.22) / 0.8) < 1 || (y < 0.1 && y > -1.05 && u > 0.3 - (y + 1) * 0.3 && u < 0.72 + (y + 1) * 0.3 && u > 0.18)
  }],
  ['Hourglass', () => (x, y) => Math.abs(x) < 0.3 + 0.78 * Math.abs(y)],
  ['Diamond', () => (x, y) => Math.abs(x) + Math.abs(y) < 1.22],
  ['Clover', () => (x, y) => disc(Math.abs(x), Math.abs(y), 0.5, 0.5, 0.56) || (Math.abs(x) < 0.3 && Math.abs(y) < 0.3)],
  ['Cross', () => (x, y) => Math.abs(x) < 0.44 || Math.abs(y) < 0.4],
  ['Bow', () => (x, y) => Math.abs(y) < 0.32 + 0.74 * Math.abs(x)],
  ['Lakes', () => {
    const lakes: [number, number, number][] = []
    return (x, y, rand) => {
      if (!lakes.length) for (let k = 0; k < 4; k++) lakes.push([(k % 2 ? 0.5 : -0.5) + (rand() - 0.5) * 0.5, (k < 2 ? -0.5 : 0.5) + (rand() - 0.5) * 0.4, 0.2 + rand() * 0.14])
      return !lakes.some(([cx, cy, r]) => disc(x, y, cx, cy, r))
    }
  }],
  ['Island', () => {
    let bumps: [number, number, number][] = []
    return (x, y, rand) => {
      if (!bumps.length) bumps = Array.from({ length: 6 }, () => [(rand() - 0.5) * 1.3, (rand() - 0.5) * 1.3, 0.34 + rand() * 0.24])
      return disc(x, y, 0, 0, 0.5) || bumps.some(([cx, cy, r]) => disc(x, y, cx, cy, r))
    }
  }],
]
export const SHAPES = RULES.map(([name]) => name)

/** Builds one shape from a seed. The same seed and size always give the same shape. */
export function makeShape(seed: number, w: number, h: number, name?: string): Shape {
  const rand = rng(seed)
  const pick = Math.floor(rand() * RULES.length)
  const [title, make] = RULES[name ? Math.max(0, SHAPES.indexOf(name)) : pick]
  const inside = make()
  const on = new Uint8Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) on[y * w + x] = inside((2 * x + 1) / w - 1, (2 * y + 1) / h - 1, rand) ? 1 : 0
  trim(on, w, h)
  let cells = 0
  for (const v of on) cells += v
  return { name: title, hole: on.map((v) => 1 - v), cells }
}

const sides = (i: number, w: number, h: number) => {
  const x = i % w
  return [x > 0 ? i - 1 : -1, x < w - 1 ? i + 1 : -1, i >= w ? i - w : -1, i < w * (h - 1) ? i + w : -1].filter((j) => j >= 0)
}

/** Removes single-cell spikes and keeps only the largest connected piece. */
function trim(on: Uint8Array, w: number, h: number) {
  for (let again = true; again; ) {
    again = false
    for (let i = 0; i < on.length; i++)
      if (on[i] && sides(i, w, h).filter((j) => on[j]).length < 2) {
        on[i] = 0
        again = true
      }
  }
  const part = new Int32Array(on.length)
  let best = 0, most = 0, id = 0
  for (let i = 0; i < on.length; i++) {
    if (!on[i] || part[i]) continue
    part[i] = ++id
    const queue = [i]
    for (let q = 0; q < queue.length; q++)
      for (const j of sides(queue[q], w, h))
        if (on[j] && !part[j]) {
          part[j] = id
          queue.push(j)
        }
    if (queue.length > most) [best, most] = [id, queue.length]
  }
  for (let i = 0; i < on.length; i++) if (part[i] !== best) on[i] = 0
}

/** The cell closest to the middle that has all eight neighbours, for a first dig that is made for the player. */
export function centre({ hole }: Pick<Shape, 'hole'>, w: number, h: number): number {
  let best = -1, near = Infinity
  for (let y = 1; y < h - 1; y++)
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x
      let full = true
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (hole[i + dy * w + dx]) full = false
      const d = sq(2 * x + 1 - w) + sq(2 * y + 1 - h)
      if (full && d < near) [best, near] = [i, d]
    }
  return best
}

/** Turns a shape on its side, for wide screens. */
export function turn(hole: Uint8Array, w: number, h: number): Uint8Array {
  const out = new Uint8Array(w * h)
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[x * h + y] = hole[y * w + x]
  return out
}
