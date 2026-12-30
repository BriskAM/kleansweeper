import { HEX_TALL } from '../core/grid'

/** Corners of a hexagon that is 1 wide, clockwise from the top. */
const CORNERS: [number, number][] = [[0, -HEX_TALL / 2], [0.5, -HEX_TALL / 4], [0.5, HEX_TALL / 4], [0, HEX_TALL / 2], [-0.5, HEX_TALL / 4], [-0.5, -HEX_TALL / 4]]

/** The cell across each side, clockwise. Side `k` runs from corner `k` to the next one. */
export function across(u: number, v: number): [number, number][] {
  const o = v & 1
  return [[u + o, v - 1], [u + 1, v], [u + o, v + 1], [u - 1 + o, v + 1], [u - 1, v], [u - 1 + o, v - 1]]
}

type Path = Pick<Path2D, 'moveTo' | 'lineTo' | 'arcTo' | 'closePath'>

/** A hexagon `size` wide. Each corner can have its own radius. */
export function hexagon(p: Path, x: number, y: number, size: number, round: number | number[]) {
  const [ax, ay] = CORNERS[5], [bx, by] = CORNERS[0]
  p.moveTo(x + ((ax + bx) / 2) * size, y + ((ay + by) / 2) * size)
  for (let k = 0; k < 6; k++) {
    const [cx, cy] = CORNERS[k], [nx, ny] = CORNERS[(k + 1) % 6]
    const r = Math.min(typeof round === 'number' ? round : round[k], size / 2)
    if (r < 0.3) p.lineTo(x + cx * size, y + cy * size)
    else p.arcTo(x + cx * size, y + cy * size, x + ((cx + nx) / 2) * size, y + ((cy + ny) / 2) * size, r)
  }
  p.closePath()
}

/** Fills the corners of an empty cell where two tiles meet, so an opening looks carved out. */
export function fillet(p: Path, x: number, y: number, size: number, k: number, r: number) {
  if (r < 0.3) return
  const [cx, cy] = CORNERS[k], [px, py] = CORNERS[(k + 5) % 6], [nx, ny] = CORNERS[(k + 1) % 6]
  const side = size / Math.sqrt(3)
  const d = Math.min(r / Math.sqrt(3), side / 2) / side
  const vx = x + cx * size, vy = y + cy * size
  // A little past the corner, so no seam shows.
  const out = 1 + 1 / size
  p.moveTo(x + cx * size * out, y + cy * size * out)
  p.lineTo(vx + (nx - cx) * size * d, vy + (ny - cy) * size * d)
  p.arcTo(vx, vy, vx + (px - cx) * size * d, vy + (py - cy) * size * d, r)
  p.lineTo(vx + (px - cx) * size * d, vy + (py - cy) * size * d)
  p.closePath()
}

/** The middle part of side `k`, for a line between two cells. */
export function side(p: Path, x: number, y: number, size: number, k: number, cut: number) {
  const [ax, ay] = CORNERS[k], [bx, by] = CORNERS[(k + 1) % 6]
  const at = (t: number): [number, number] => [x + (ax + (bx - ax) * t) * size, y + (ay + (by - ay) * t) * size]
  p.moveTo(...at(cut))
  p.lineTo(...at(1 - cut))
}
