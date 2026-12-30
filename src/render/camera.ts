import { clamp, glide, lerp } from './motion'

export interface Insets { top: number; right: number; bottom: number; left: number }

export interface View { x: number; y: number; s: number }

export const MAX_CELL = 96

/** Board position on screen: `x`, `y` is its corner and `s` is the size of one cell. */
export class Camera {
  x = 0
  y = 0
  s = 40
  vx = 0
  vy = 0
  held = false
  /** Smallest cell that is still easy to hit. Fingers need more than a mouse. */
  comfort = 38
  insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 }
  private move: { t0: number; ms: number; s0: number; s1: number; cx0: number; cy0: number; cx1: number; cy1: number } | null = null
  private zoomTo: { s: number; px: number; py: number } | null = null

  constructor(public w: number, public h: number, public vw = 1, public vh = 1) {}

  private get area() {
    const { top, right, bottom, left } = this.insets
    return { x: left, y: top, w: Math.max(1, this.vw - left - right), h: Math.max(1, this.vh - top - bottom) }
  }

  get middle() {
    const a = this.area
    return { x: a.x + a.w / 2, y: a.y + a.h / 2 }
  }

  fitSize() {
    const a = this.area
    return Math.min(a.w / this.w, a.h / this.h, 68)
  }

  /** As far out as you can go: the whole board at half its size, with space around it. */
  minSize() {
    return this.fitSize() * 0.5
  }

  /** Zoomed out so far that a tap could easily hit the wrong tile. */
  get tiny() {
    return this.s < this.fitSize() * 0.95 && this.s < this.comfort * 0.6
  }

  playSize() {
    return Math.max(this.fitSize(), this.comfort)
  }

  /** Where the board has to be so that it is not lost off screen. */
  private rest(x: number, y: number, s: number) {
    const a = this.area
    const axis = (p: number, start: number, room: number, len: number) => {
      if (len <= room) return start + (room - len) / 2
      return clamp(p, start + room - len - s * 0.5, start + s * 0.5)
    }
    return { x: axis(x, a.x, a.w, this.w * s), y: axis(y, a.y, a.h, this.h * s) }
  }

  fit() {
    this.stop()
    this.s = this.fitSize()
    const r = this.rest(0, 0, this.s)
    this.x = r.x
    this.y = r.y
  }

  /** What the player is looking at, in cells, so it can be found again on any screen size. */
  view(): View {
    const a = this.area
    return { x: (a.x + a.w / 2 - this.x) / this.s, y: (a.y + a.h / 2 - this.y) / this.s, s: this.s }
  }

  show(v: View) {
    const a = this.area
    this.glide(0, 0, clamp(v.s, this.minSize(), MAX_CELL), v, { x: a.x + a.w / 2, y: a.y + a.h / 2 })
  }

  stop() {
    this.move = null
    this.zoomTo = null
    this.vx = this.vy = 0
  }

  /** Glide so that a board point ends up under a screen point. */
  glide(now: number, ms: number, s1: number, cell: { x: number; y: number }, at: { x: number; y: number }) {
    this.stop()
    const r = this.rest(at.x - cell.x * s1, at.y - cell.y * s1, s1)
    if (ms <= 0) {
      this.s = s1
      this.x = r.x
      this.y = r.y
      return
    }
    const mx = this.vw / 2
    const my = this.vh / 2
    this.move = {
      t0: now, ms, s0: this.s, s1,
      cx0: (mx - this.x) / this.s, cy0: (my - this.y) / this.s,
      cx1: (mx - r.x) / s1, cy1: (my - r.y) / s1,
    }
  }

  glideFit(now: number, ms: number) {
    this.glide(now, ms, this.fitSize(), { x: 0, y: 0 }, { x: 0, y: 0 })
  }

  /** Bring a cell into view if it is off screen or under the controls. */
  reveal(now: number, ms: number, cx: number, cy: number) {
    const a = this.area
    const px = this.x + (cx + 0.5) * this.s
    const py = this.y + (cy + 0.5) * this.s
    const m = this.s
    const tx = clamp(px, a.x + Math.min(m, a.w / 2), a.x + a.w - Math.min(m, a.w / 2))
    const ty = clamp(py, a.y + Math.min(m, a.h / 2), a.y + a.h - Math.min(m, a.h / 2))
    if (Math.abs(tx - px) < 1 && Math.abs(ty - py) < 1) return
    this.glide(now, ms, this.s, { x: cx + 0.5, y: cy + 0.5 }, { x: tx, y: ty })
  }

  /** Bring a block of cells into the free area, zooming out if it is too big to fit. */
  revealBox(now: number, ms: number, l: number, t: number, r: number, b: number) {
    const a = this.area
    const s = Math.min(Math.max(this.s, Math.min(this.fitSize(), this.comfort)), a.w / (r - l), a.h / (b - t))
    // Zoom around the middle of the free area, then move only as far as needed.
    const mx = a.x + a.w / 2, my = a.y + a.h / 2
    const x = mx - ((mx - this.x) / this.s) * s, y = my - ((my - this.y) / this.s) * s
    const push = (lo: number, hi: number, start: number, room: number) => (lo < start ? start - lo : hi > start + room ? start + room - hi : 0)
    const dx = push(x + l * s, x + r * s, a.x, a.w), dy = push(y + t * s, y + b * s, a.y, a.h)
    if (s === this.s && Math.abs(dx) < 1 && Math.abs(dy) < 1) return
    this.glide(now, ms, s, { x: l, y: t }, { x: x + l * s + dx, y: y + t * s + dy })
  }

  zoomAt(px: number, py: number, s: number) {
    const n = clamp(s, this.minSize() * 0.8, MAX_CELL)
    this.x = px - ((px - this.x) / this.s) * n
    this.y = py - ((py - this.y) / this.s) * n
    this.s = n
  }

  /** Zoom that eases towards its goal, for wheels and keys. */
  smoothZoom(px: number, py: number, factor: number) {
    this.move = null
    const from = this.zoomTo?.s ?? this.s
    this.zoomTo = { px, py, s: clamp(from * factor, this.minSize(), MAX_CELL) }
  }

  /** Drag with a finger. Past the edge the board follows less and less. */
  drag(dx: number, dy: number) {
    const r = this.rest(this.x, this.y, this.s)
    const give = (over: number, d: number) => (over * d > 0 ? 1 / (1 + Math.abs(over) / 40) : 1)
    this.x += dx * give(this.x - r.x, dx)
    this.y += dy * give(this.y - r.y, dy)
  }

  scroll(dx: number, dy: number) {
    this.stop()
    const r = this.rest(this.x - dx, this.y - dy, this.s)
    this.x = r.x
    this.y = r.y
  }

  /** Returns true while still moving. */
  step(now: number, dt: number): boolean {
    if (this.move) {
      const m = this.move
      const t = clamp((now - m.t0) / m.ms, 0, 1)
      const e = glide(t)
      const s = m.s0 * (m.s1 / m.s0) ** e
      // Zooming around the one point that stays still gives a straight, calm path.
      const k = Math.abs(m.s1 / m.s0 - 1) > 0.01 ? (m.s0 / s - 1) / (m.s0 / m.s1 - 1) : e
      this.s = s
      this.x = this.vw / 2 - lerp(m.cx0, m.cx1, k) * s
      this.y = this.vh / 2 - lerp(m.cy0, m.cy1, k) * s
      if (t >= 1) this.move = null
      return true
    }
    if (this.held) return false
    let busy = false
    if (this.zoomTo) {
      const z = this.zoomTo
      this.zoomAt(z.px, z.py, this.s * (z.s / this.s) ** (1 - Math.exp(-dt * 16)))
      if (Math.abs(z.s / this.s - 1) < 0.002) this.zoomTo = null
      busy = true
    } else if (this.s < this.minSize() * 0.995) {
      this.smoothZoom(this.vw / 2, this.vh / 2, 1)
      return true
    }
    const r = this.rest(this.x, this.y, this.s)
    const axis = (p: number, v: number, to: number): [number, number] => {
      if (Math.abs(p - to) > 0.3) {
        v += (-(p - to) * 170 - v * 26) * dt
        busy = true
      } else {
        if (p !== to && Math.abs(v) < 20) return [to, 0]
        v *= Math.exp(-dt * 3.4)
        if (Math.abs(v) < 6) v = 0
        else busy = true
      }
      return [p + v * dt, v]
    }
    ;[this.x, this.vx] = axis(this.x, this.vx, r.x)
    ;[this.y, this.vy] = axis(this.y, this.vy, r.y)
    return busy
  }
}
