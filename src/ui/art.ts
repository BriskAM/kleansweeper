import { HEX_ROW, HEX_TALL } from '../core/grid'
import type { Level } from '../state/levels'

/** A picture of a board as one path, in a square of 100 by 100. */
export interface Art { d: string; w: number; h: number }
type P3 = [number, number, number]

const n = (v: number) => v.toFixed(1)
const TAU = Math.PI * 2

/** Draws a curved surface out of small tiles, turned so that its hole can be seen. */
function surface(at: (u: number, v: number) => P3, across: number, along: number, cull: boolean): Art {
  const tilt = 0.62, c = Math.cos(tilt), s = Math.sin(tilt)
  const flat = ([x, y, z]: P3): [number, number] => [50 + x * 33, 50 + (y * s - z * c) * 33]
  let d = ''
  for (let i = 0; i < along; i++)
    for (let j = 0; j < across; j++) {
      const gap = 0.09
      const pts = ([[i + gap, j + gap], [i + 1 - gap, j + gap], [i + 1 - gap, j + 1 - gap], [i + gap, j + 1 - gap]] as const).map(([a, b]) => flat(at(a / along, b / across)))
      const area = pts.reduce((sum, [x, y], k) => { const [nx, ny] = pts[(k + 1) % 4]; return sum + x * ny - nx * y }, 0)
      if (cull && area >= 0) continue
      // All the same way round, so overlapping tiles never cut holes into each other.
      const ring = area < 0 ? pts : [...pts].reverse()
      d += `M${ring.map(([x, y]) => `${n(x)} ${n(y)}`).join('L')}z`
    }
  return { d, w: 100, h: 100 }
}

const torus = surface((u, v) => {
  const a = u * TAU, b = v * TAU, r = 0.98 + 0.46 * Math.cos(b)
  return [r * Math.cos(a), r * Math.sin(a), 0.46 * Math.sin(b)]
}, 12, 22, true)
const mobius = surface((u, v) => {
  const a = u * TAU, t = (v - 0.5) * 0.95, r = 1.05 + t * Math.cos(a / 2 + 0.6)
  return [r * Math.cos(a), r * Math.sin(a), t * Math.sin(a / 2 + 0.6)]
}, 4, 26, false)

const honeycomb = (() => {
  let d = ''
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < (y & 1 ? 4 : 5); x++) {
      if ((y === 0 || y === 4) && (x === 0 || x === 4)) continue
      const cx = 10 + (x + (y & 1 ? 1 : 0.5)) * 16, cy = 50 + (y - 2) * HEX_ROW * 16, s = 14.4
      d += `M${[[0, -HEX_TALL / 2], [0.5, -HEX_TALL / 4], [0.5, HEX_TALL / 4], [0, HEX_TALL / 2], [-0.5, HEX_TALL / 4], [-0.5, -HEX_TALL / 4]].map(([a, b]) => `${n(cx + a * s)} ${n(cy + b * s)}`).join('L')}z`
    }
  return { d, w: 100, h: 100 }
})()

/** The picture behind a level on the menu, or null for the plain ones. */
export function artOf({ grid, hole, w, h }: Level): Art | null {
  if (grid === 'hex') return honeycomb
  if (grid === 'torus') return torus
  if (grid === 'mobius') return mobius
  if (!hole) return null
  let d = ''
  hole.forEach((v, i) => { if (!v) d += `M${(i % w) + 0.28} ${Math.floor(i / w) + 0.08}h.44a.2.2 0 0 1 .2.2v.44a.2.2 0 0 1-.2.2h-.44a.2.2 0 0 1-.2-.2v-.44a.2.2 0 0 1 .2-.2z` })
  return { d, w, h }
}
