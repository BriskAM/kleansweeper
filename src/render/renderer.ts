import { FLAG, HIDDEN, OPEN, type Change, type Game } from '../core/game'
import type { Hint } from '../core/hint'
import { Camera } from './camera'
import { clamp, inCubic, inOut, lerp, outBack, outCubic, Springs } from './motion'
import { FLAGS, MINES, pick } from './marks'
import { blend, css, mix, numberColors, palette, type Colours, type Palette } from './themes'

const TAU = Math.PI * 2
const DIGITS = '012345678'
const OPEN_MS = 380
const RIPPLE_MS = 32
/** Flag inset, as a share of one cell. */
const INSET = 0.07

const FONT = '"Figtree Variable", system-ui, sans-serif'

/** A rounded rectangle on screen that the board can grow out of. */
export interface Frame { x: number; y: number; w: number; h: number; r: number }

export class Renderer {
  readonly camera = new Camera(1, 1)
  game: Game | null = null
  calm = false
  dimDone = true
  colourNumbers = false
  gridLines = true
  /** Corner radius as a share of one cell. `round` moves to `roundTo`, so a change is smooth. */
  roundTo = 0.22
  private round = 0.22
  private marks = { mine: new Path2D(MINES[0].path), flag: new Path2D(FLAGS[0].path) }
  cursor: number | null = null
  /** Called on every frame of a theme change, so the page fades in step with the board. */
  onPalette: (p: Palette) => void = () => {}
  /** Called once with the final colours. */
  onTheme: (p: Palette) => void = () => {}
  /** Called once when a finished board is about to move into view, to make room for the result. */
  onEnd: () => void = () => {}
  /** Called when the board starts or stops being larger than the screen shows. */
  onZoom: (zoomed: boolean) => void = () => {}
  private zoomed = false
  /** Frames drawn so far. Tests use it to check that the loop goes to sleep. */
  frames = 0

  private readonly ctx: CanvasRenderingContext2D
  private dpr = 1
  private raf = 0
  private last = 0
  private pal: Palette
  private theme: { from: Palette; to: Palette; t0: number } | null = null
  /** `v` runs from 0 (the card) to 1 (the board) on a spring. `at` drifts to `goal` if the card changes midway. */
  private iris: { at: Frame; goal: Frame; v: number; speed: number; to: number; near: number; done: () => void } | null = null

  private openAt = new Float64Array(0)
  private mineAt = new Float64Array(0)
  private flag = new Springs(0, 1, 1)
  private press = new Springs(0, 1, 1)
  private hover = new Springs(0, 1, 1)
  private dim = new Springs(0, 1, 1)
  private away = new Float32Array(0)
  private busyUntil = 0
  private later: { at: number; run: () => void }[] = []
  private still = true
  /** Exact centre of each digit in font units, measured once the font is there. */
  private digits: { dx: number; dy: number }[] | null = null
  private pressed: number[] = []
  private hovered: number | null = null
  /** Tiles the game flags by itself on a win. They keep the tile colour, so the win never looks greyed out. */
  private late = new Uint8Array(0)
  private win: { at: number; origin: number } | null = null
  private blast: { at: number; origin: number } | null = null
  private hint: { data: Hint; stage: number; at: number } | null = null
  private prompt = 0

  constructor(private readonly canvas: HTMLCanvasElement, theme: Colours) {
    this.ctx = canvas.getContext('2d', { alpha: false })!
    this.pal = palette(theme)
  }

  /** Radius inside the inset: parallel to the outer corner, but never sharper than a small corner needs. */
  private get inner() {
    return Math.max(this.round - INSET, Math.min(this.round, 0.1))
  }

  // ---------- setup ----------

  resize() {
    const { clientWidth: w, clientHeight: h } = this.canvas
    this.dpr = Math.min(window.devicePixelRatio || 1, 3)
    this.canvas.width = Math.round(w * this.dpr)
    this.canvas.height = Math.round(h * this.dpr)
    this.camera.vw = w
    this.camera.vh = h
    // Resizing clears the canvas, so draw at once instead of flashing blank.
    this.draw(performance.now())
    this.wake()
  }

  load(game: Game, prompt = true) {
    this.game = game
    const n = game.size
    this.openAt = new Float64Array(n)
    this.mineAt = new Float64Array(n)
    this.away = new Float32Array(n)
    this.late = new Uint8Array(n)
    this.flag = new Springs(n, 420, 25)
    this.press = new Springs(n, 700, 40)
    this.hover = new Springs(n, 500, 40)
    this.dim = new Springs(n, 90, 19)
    this.later = []
    this.pressed = []
    this.hovered = null
    this.win = this.blast = this.hint = null
    this.busyUntil = 0
    this.prompt = prompt && game.status === 'ready' ? 1 : 0
    for (let i = 0; i < n; i++) {
      if (game.state[i] === OPEN) this.openAt[i] = -1e9
      if (game.state[i] === FLAG) this.flag.jump(i, 1)
      if (game.status === 'lost' && game.isMine(i)) this.mineAt[i] = -1e9
      if (this.satisfied(i)) this.dim.jump(i, 1)
    }
    if (game.status === 'won') this.win = { at: -1e9, origin: 0 }
    if (game.status === 'lost') this.blast = { at: -1e9, origin: game.exploded ?? 0 }
    this.camera.w = game.w
    this.camera.h = game.h
    this.camera.fit()
    this.wake()
  }

  /** Send the current colours to the page right away. */
  announce() {
    this.onPalette(this.pal)
    this.onTheme(this.pal)
  }

  /** Measure the digits again, once the real font has replaced the fallback. */
  fontReady() {
    this.digits = null
    this.wake()
  }

  setMarks(mine: string, flag: string) {
    this.marks = { mine: new Path2D(pick(MINES, mine).path), flag: new Path2D(pick(FLAGS, flag).path) }
    this.wake()
  }

  setTheme(t: Colours) {
    this.theme = { from: this.pal, to: palette(t), t0: performance.now() }
    this.onTheme(this.theme.to)
    this.wake()
  }

  /**
   * Grow the board out of a menu card, or shrink it back into one. It can be reversed midway
   * and keeps its speed. The promise resolves once it is within `near` of the end.
   */
  setIris(goal: Frame, open: boolean, near = 0.002): Promise<void> {
    const old = this.iris
    old?.done()
    return new Promise((done) => {
      this.iris = { at: old?.at ?? goal, goal, v: old?.v ?? (open ? 0 : 1), speed: old?.speed ?? 0, to: open ? 1 : 0, near, done }
      this.wake()
    })
  }

  /** True while the board is still far from its place, so a tap could hit the wrong cell. */
  get unfolding() {
    return this.iris !== null && this.iris.v < 0.93
  }

  clear() {
    this.game = null
    this.iris = null
    this.wake()
  }

  // ---------- moves ----------

  apply(c: Change) {
    const g = this.game!
    const now = performance.now()
    for (const { i, dist } of c.opened) {
      const at = now + (this.calm ? 0 : RIPPLE_MS * dist ** 0.92)
      this.openAt[i] = at
      this.keepBusy(at + OPEN_MS)
    }
    this.spread(c.flagged, c.origin, (i) => this.flag.go(i, 1))
    this.spread(c.unflagged, c.origin, (i) => this.flag.go(i, 0))

    const touched = new Set<number>()
    for (const i of [...c.opened.map((o) => o.i), ...c.flagged, ...c.unflagged]) {
      touched.add(i)
      for (const j of g.near[i]) touched.add(j)
    }
    this.after(this.calm ? 0 : 260, () => {
      for (const i of touched) this.dim.go(i, this.satisfied(i) ? 1 : 0)
    })

    if (c.exploded !== null) this.explode(c.exploded, now)
    else if (g.status === 'won') this.celebrate(c.origin, now)
    this.wake()
  }

  private spread(cells: number[], origin: number, run: (i: number) => void) {
    for (const i of cells) this.after(this.calm ? 0 : cells.length > 1 ? this.gap(i, origin) * 24 : 0, () => run(i))
  }

  private satisfied(i: number) {
    const g = this.game!
    if (g.state[i] !== OPEN || !g.adj[i]) return false
    let flags = 0
    for (const j of g.near[i]) {
      if (g.state[j] === HIDDEN) return false
      if (g.state[j] === FLAG) flags++
    }
    return flags === g.adj[i]
  }

  private explode(origin: number, now: number) {
    const g = this.game!
    this.blast = { at: now, origin }
    for (let i = 0; i < g.size; i++) {
      if (!g.isMine(i) && g.state[i] !== FLAG) continue
      this.mineAt[i] = now + (this.calm || i === origin ? 0 : 220 + this.gap(i, origin) * 42)
      this.keepBusy(this.mineAt[i] + 420)
    }
    this.finale(160, 1350)
  }

  private celebrate(origin: number, now: number) {
    const g = this.game!
    const start = now + (this.calm ? 0 : 420)
    this.win = { at: start, origin }
    let far = 0
    for (let i = 0; i < g.size; i++) {
      const d = this.gap(i, origin)
      far = Math.max(far, d)
      if (g.state[i] === HIDDEN) this.late[i] = 1
      if (g.state[i] !== OPEN) this.after(this.calm ? 0 : 420 + d * 34, () => this.flag.go(i, 1))
    }
    this.keepBusy(start + far * 34 + 700)
    this.finale(320, 1300)
  }

  /** Show the whole board in one long move that overlaps the mines or flags appearing. */
  private finale(wait: number, ms: number) {
    this.after(this.calm ? 0 : wait, () => {
      this.onEnd()
      this.camera.glideFit(performance.now(), this.calm ? 0 : ms)
      this.wake()
    })
  }

  // ---------- feedback ----------

  /** Tiles that sink under the finger. */
  hold(cells: number[], depth = 1) {
    for (const i of this.pressed) if (!cells.includes(i)) this.press.go(i, 0)
    for (const i of cells) this.press.go(i, depth)
    this.pressed = cells
    this.wake()
  }

  point(i: number | null) {
    if (i === this.hovered) return
    if (this.hovered !== null) this.hover.go(this.hovered, 0)
    this.hovered = i
    if (i !== null) this.hover.go(i, 1)
    this.wake()
  }

  /** A short refusal, for example when digging a flag. */
  nudge(i: number) {
    this.press.go(i, 1.3)
    this.after(90, () => this.press.go(i, 0))
    this.wake()
  }

  showHint(data: Hint | null, stage = 1) {
    this.hint = data && { data, stage, at: performance.now() }
    if (data) {
      const { w, h } = this.camera
      const all = [...data.wrong, ...data.safe, ...data.mines, ...data.sources]
      const xs = all.map((i) => i % w), ys = all.map((i) => Math.floor(i / w))
      this.camera.revealBox(performance.now(), this.calm ? 0 : 420, Math.max(0, Math.min(...xs) - 1), Math.max(0, Math.min(...ys) - 1),
        Math.min(w, Math.max(...xs) + 2), Math.min(h, Math.max(...ys) + 2))
    }
    this.wake()
  }

  cellAt(px: number, py: number): number | null {
    const g = this.game
    if (!g) return null
    const x = Math.floor((px - this.camera.x) / this.camera.s)
    const y = Math.floor((py - this.camera.y) / this.camera.s)
    return x >= 0 && y >= 0 && x < g.w && y < g.h ? y * g.w + x : null
  }

  // ---------- loop ----------

  wake() {
    if (this.raf) return
    this.last = 0
    this.raf = requestAnimationFrame(this.tick)
  }

  private keepBusy(t: number) {
    if (t > this.busyUntil) this.busyUntil = t
  }

  private after(ms: number, run: () => void) {
    if (ms <= 0) run()
    else this.later.push({ at: performance.now() + ms, run })
  }

  private gap(a: number, b: number) {
    const w = this.game!.w
    return Math.hypot((a % w) - (b % w), Math.floor(a / w) - Math.floor(b / w))
  }

  private tick = (now: number) => {
    const passed = this.last ? (now - this.last) / 1000 : 1 / 60
    const dt = Math.min(passed, 0.034)
    this.last = now
    if (this.later.length) {
      const due = this.later.filter((l) => l.at <= now)
      this.later = this.later.filter((l) => l.at > now)
      for (const l of due) l.run()
    }
    const springs = [this.flag, this.press, this.hover, this.dim]
    for (const s of springs) s.step(dt)
    let busy = this.camera.step(now, dt)
    this.still = !busy && !this.camera.held && !this.iris

    if (this.game && this.game.status !== 'ready' && this.prompt > 0) this.prompt = Math.max(0, this.prompt - dt * 6)
    if (this.round !== this.roundTo) {
      const left = this.roundTo - this.round
      this.round = this.calm || !this.game || Math.abs(left) < 0.002 ? this.roundTo : this.round + left * (1 - Math.exp(-dt * 14))
      busy = true
    }
    if (this.theme) {
      const t = clamp((now - this.theme.t0) / (this.calm ? 1 : 420), 0, 1)
      this.pal = blend(this.theme.from, this.theme.to, inOut(t))
      this.onPalette(this.pal)
      if (t >= 1) this.theme = null
      busy = true
    }
    const iris = this.iris
    if (iris) {
      // A critically damped spring, solved exactly: quick to answer, soft to land, no overshoot.
      const w = iris.to ? 12.5 : 15
      const off = iris.v - iris.to
      const push = iris.speed + w * off
      // Exact for any step, so on a slow phone it still ends on time.
      const step = Math.min(passed, 0.2)
      const fall = Math.exp(-w * step)
      const end = this.calm || (Math.abs(off) < 0.002 && Math.abs(iris.speed) < 0.05)
      iris.v = end ? iris.to : iris.to + (off + push * step) * fall
      iris.speed = end ? 0 : (iris.speed - w * push * step) * fall
      const pull = end ? 1 : 1 - Math.exp(-step * 18)
      const { at, goal } = iris
      const go = (k: keyof Frame) => lerp(at[k], goal[k], pull)
      iris.at = { x: go('x'), y: go('y'), w: go('w'), h: go('h'), r: go('r') }
      if (end && iris.to === 1) this.iris = null
      if (end || Math.abs(iris.v - iris.to) <= iris.near) iris.done()
      // The open board needs one more frame, to settle on whole pixels.
      busy ||= !end || iris.to === 1
    }
    const zoomed = this.game !== null && this.camera.s > this.camera.fitSize() * 1.08
    if (zoomed !== this.zoomed) this.onZoom((this.zoomed = zoomed))
    this.draw(now)
    busy ||= now < this.busyUntil || this.later.length > 0 || springs.some((s) => s.moving) ||
      (this.prompt > 0 && this.prompt < 1) || (this.hint !== null && (!this.calm || now - this.hint.at < 400))
    this.raf = busy ? requestAnimationFrame(this.tick) : 0
  }

  // ---------- drawing ----------

  private draw(now: number) {
    this.frames++
    const { ctx, pal, camera: cam, game: g } = this
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.globalAlpha = 1
    ctx.fillStyle = css(pal.bg)
    ctx.fillRect(0, 0, cam.vw, cam.vh)
    if (!g) return

    ctx.save()
    const { x, y, s } = cam
    let veil = 0
    if (this.iris) {
      const { at, v } = this.iris
      // The part of the board that is on screen. A zoomed board reaches far outside,
      // and moving those edges would look like nothing happens. The margin hides the corners.
      const l = Math.max(x, -40), t = Math.max(y, -40)
      const w = Math.min(x + g.w * s, cam.vw + 40) - l, h = Math.min(y + g.h * s, cam.vh + 40) - t
      const fx = lerp(at.x, l, v), fy = lerp(at.y, t, v), fw = lerp(at.w, w, v), fh = lerp(at.h, h, v)
      ctx.beginPath()
      ctx.roundRect(fx, fy, fw, fh, lerp(at.r, s * this.round, v))
      ctx.clip()
      // The board itself grows and shrinks with its frame.
      const k = Math.max(fw / w, fh / h)
      cam.s = s * k
      cam.x = fx + fw / 2 + (x - l - w / 2) * k
      cam.y = fy + fh / 2 + (y - t - h / 2) * k
      veil = 1 - clamp((v - 0.15) / 0.55, 0, 1)
      if (veil > 0) {
        ctx.fillStyle = css(pal.tile)
        ctx.fillRect(0, 0, cam.vw, cam.vh)
      }
    }
    if (veil < 1) {
      if (veil > 0) {
        ctx.fillStyle = css(pal.bg)
        ctx.fillRect(0, 0, cam.vw, cam.vh)
      }
      this.board(now, g)
      if (veil > 0) {
        ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
        ctx.globalAlpha = veil
        ctx.fillStyle = css(pal.tile)
        ctx.fillRect(0, 0, cam.vw, cam.vh)
        ctx.globalAlpha = 1
      }
    }
    cam.x = x
    cam.y = y
    cam.s = s
    ctx.restore()
  }

  private board(now: number, g: Game) {
    const { ctx, pal, camera: cam, away } = this
    const s = cam.s
    // At rest every tile edge sits on a whole device pixel, so edges are crisp and even.
    // While moving, exact positions are smoother.
    const snap = this.still ? (v: number) => Math.round(v * this.dpr) / this.dpr : (v: number) => v
    let ox = cam.x
    let oy = cam.y
    if (this.blast && !this.calm) {
      const t = (now - this.blast.at) / 420
      if (t >= 0 && t < 1) {
        const a = (1 - t) ** 2 * 7
        ox += Math.sin(t * 38) * a
        oy += Math.cos(t * 31) * a * 0.6
      }
    }
    const X = (x: number) => snap(ox + x * s)
    const Y = (y: number) => snap(oy + y * s)
    const { w, h } = g
    const x0 = Math.max(0, Math.floor(-ox / s))
    const y0 = Math.max(0, Math.floor(-oy / s))
    const x1 = Math.min(w - 1, Math.floor((cam.vw - ox) / s))
    const y1 = Math.min(h - 1, Math.floor((cam.vh - oy) / s))
    if (x1 < x0 || y1 < y0) return

    // How far each tile has left the slab. One extra ring, because corners look at neighbours.
    for (let y = Math.max(0, y0 - 1); y <= Math.min(h - 1, y1 + 1); y++)
      for (let x = Math.max(0, x0 - 1); x <= Math.min(w - 1, x1 + 1); x++) {
        const i = y * w + x
        const at = this.openAt[i]
        away[i] = i === this.blast?.origin ? 1 : at ? clamp((now - at) / OPEN_MS, 0, 1) : clamp(this.flag.x[i], 0, 1)
      }
    // A pressed tile leaves a gap too, so its neighbours round their corners around it.
    const gone = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h ? 1 : Math.max(away[y * w + x], clamp(this.press.x[y * w + x], 0, 1)))
    const loose = (i: number) => away[i] > 0 || this.press.x[i] > 0.004
    const slab = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && !loose(y * w + x)

    if (g.hole) this.floor(g, X, Y, this.round * s)

    // 1. The slab: every untouched tile, drawn as one path so there are no seams.
    const R = this.round * s
    const lap = 0.6
    ctx.beginPath()
    for (let y = y0; y <= y1; y++) {
      let run = -1
      const flush = (end: number) => {
        if (run < 0) return
        ctx.rect(X(run), Y(y), X(end) - X(run) + (slab(end, y) ? lap : 0), Y(y + 1) - Y(y) + (this.solidRow(run, end, y + 1, slab) ? lap : 0))
        run = -1
      }
      for (let x = x0; x <= x1 + 1; x++) {
        const inside = x <= x1 && !loose(y * w + x)
        if (!inside) {
          flush(x)
          if (x <= x1) this.fillets(X(x), Y(y), X(x + 1), Y(y + 1), R, x, y, gone)
          continue
        }
        const up = gone(x, y - 1), dn = gone(x, y + 1), lf = gone(x - 1, y), rt = gone(x + 1, y)
        const tl = Math.min(up, lf), tr = Math.min(up, rt), br = Math.min(dn, rt), bl = Math.min(dn, lf)
        if (tl + tr + br + bl === 0) {
          // A run may only continue while the row below is the same, or its overlap would show.
          if (run >= 0 && slab(run, y + 1) !== slab(x, y + 1)) flush(x)
          if (run < 0) run = x
          continue
        }
        flush(x)
        ctx.roundRect(X(x), Y(y), X(x + 1) - X(x) + (slab(x + 1, y) ? lap : 0), Y(y + 1) - Y(y) + (slab(x, y + 1) ? lap : 0), [tl * R, tr * R, br * R, bl * R])
      }
    }
    // 2. Loose tiles: pressed, or on their way out.
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x
        if (this.flag.x[i] > 0.004 && !this.openAt[i]) continue
        const t = away[i]
        if (t >= 1 || !loose(i)) continue
        const sink = clamp(1 - 2 * INSET * this.press.x[i], 0.4, 1)
        const k = sink * (t < 0.28 ? 1 - 0.12 * outCubic(t / 0.28) : 0.88 * (1 - inCubic(clamp((t - 0.28) / 0.5, 0, 1))))
        if (k < 0.02) continue
        const size = s * k
        const lift = clamp((1 - k) * 8, 0, 1)
        // The gap has the full radius, so the tile inside it needs that radius minus the gap.
        const round = Math.min(this.inner, Math.max(0, this.round * lift - (1 - k) / 2) + (this.inner - Math.max(0, this.round - INSET)) * lift) * s
        ctx.roundRect(ox + (x + 0.5) * s - size / 2, oy + (y + 0.5) * s - size / 2, size, size, lerp(round, size / 2, clamp((t - 0.3) / 0.45, 0, 1)))
      }
    ctx.fillStyle = css(pal.tile)
    ctx.fill()

    this.flags(now, g, ox, oy, x0, y0, x1, y1, X, Y)
    this.glow(g, x0, y0, x1, y1, X, Y)
    this.numbers(now, g, ox, oy, x0, y0, x1, y1, X, Y)
    if (this.blast) this.mines(now, g, ox, oy, x0, y0, x1, y1)
    if (this.prompt > 0) this.tapPrompt(g, ox, oy)
    if (this.hint) this.hintMarks(now, g, ox, oy)
    if (this.cursor !== null) {
      ctx.strokeStyle = css(pal.fg)
      ctx.lineWidth = Math.max(2, s * 0.07)
      ctx.beginPath()
      ctx.roundRect(ox + (this.cursor % w) * s + 1, oy + Math.floor(this.cursor / w) * s + 1, s - 2, s - 2, R)
      ctx.stroke()
    }
  }

  /** The tile under the mouse: a soft tint in the shape of a flag tile. The slab stays whole. */
  private glow(g: Game, x0: number, y0: number, x1: number, y1: number, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, camera: { s } } = this
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * g.w + x
        const v = clamp(this.hover.x[i], 0, 1)
        if (v < 0.01 || this.openAt[i]) continue
        const p = s * INSET * Math.max(1, this.press.x[i])
        ctx.fillStyle = css(mix(pal.onTile, pal.fg, clamp(this.flag.x[i], 0, 1)), 0.14 * v)
        ctx.beginPath()
        ctx.roundRect(X(x) + p, Y(y) + p, X(x + 1) - X(x) - 2 * p, Y(y + 1) - Y(y) - 2 * p, s * this.inner)
        ctx.fill()
      }
  }

  /** A faint ground under an irregular board, so its outline stays clear after the tiles are gone. */
  private floor(g: Game, X: (x: number) => number, Y: (y: number) => number, R: number) {
    const { ctx, pal } = this
    const { w, h } = g
    const none = (x: number, y: number) => x < 0 || y < 0 || x >= w || y >= h || g.hole![y * w + x] === 1
    ctx.beginPath()
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        if (none(x, y)) continue
        const u = none(x, y - 1), d = none(x, y + 1), l = none(x - 1, y), r = none(x + 1, y)
        ctx.roundRect(X(x), Y(y), X(x + 1) - X(x) + (r ? 0 : 0.6), Y(y + 1) - Y(y) + (d ? 0 : 0.6), [u && l ? R : 0, u && r ? R : 0, d && r ? R : 0, d && l ? R : 0])
      }
    ctx.fillStyle = css(mix(pal.bg, pal.fg, 0.07))
    ctx.fill()
  }

  private solidRow(from: number, to: number, y: number, slab: (x: number, y: number) => boolean) {
    for (let x = from; x < to; x++) if (!slab(x, y)) return false
    return true
  }

  /** Rounds the inner corners of holes, so an opening looks carved out. */
  private fillets(left: number, top: number, right: number, bottom: number, R: number, x: number, y: number, gone: (x: number, y: number) => number) {
    const { ctx } = this
    const mine = gone(x, y)
    if (mine <= 0) return
    for (const sx of [-1, 1])
      for (const sy of [-1, 1]) {
        const r = R * mine * (1 - Math.max(gone(x + sx, y), gone(x, y + sy), gone(x + sx, y + sy)))
        if (r < 0.3) continue
        const cx = sx < 0 ? left : right
        const cy = sy < 0 ? top : bottom
        const o = 0.5
        // Both windings must match the other shapes, or the overlap would cut a hole.
        const pts: [number, number][] = [[cx - sx * r, cy], [cx, cy - sy * r]]
        if (sx * sy < 0) pts.reverse()
        ctx.moveTo(cx + sx * o, cy + sy * o)
        ctx.lineTo(pts[0][0] + (pts[0][0] === cx ? sx * o : 0), pts[0][1] + (pts[0][1] === cy ? sy * o : 0))
        ctx.lineTo(pts[0][0], pts[0][1])
        ctx.arcTo(cx, cy, pts[1][0], pts[1][1], r)
        ctx.lineTo(pts[1][0] + (pts[1][0] === cx ? sx * o : 0), pts[1][1] + (pts[1][1] === cy ? sy * o : 0))
        ctx.closePath()
      }
  }

  private wave(now: number, i: number): number {
    if (!this.win) return 0
    return clamp((now - this.win.at - this.gap(i, this.win.origin) * 34) / 520, 0, 1)
  }

  private flags(now: number, g: Game, ox: number, oy: number, x0: number, y0: number, x1: number, y1: number, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, camera: { s } } = this
    const { w, h } = g
    const f = (x: number, y: number) => (x < 0 || y < 0 || x >= w || y >= h || this.openAt[y * w + x] ? 0 : clamp(this.flag.x[y * w + x], 0, 1))
    const icons: number[] = []
    // Settled flags share one path, so neighbours merge into one shape.
    const settled = new Path2D()
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x
        const raw = this.flag.x[i]
        if (raw <= 0.004 || this.openAt[i]) continue
        icons.push(i)
        const t = clamp(raw, 0, 1)
        const joinL = Math.min(t, f(x - 1, y)), joinR = Math.min(t, f(x + 1, y))
        const joinU = Math.min(t, f(x, y - 1)), joinD = Math.min(t, f(x, y + 1))
        const sink = s * 0.09 * Math.max(0, this.press.x[i])
        const p = s * INSET * raw + sink
        const side = (j: number) => p * (1 - j) - (j >= 1 && !sink ? 0.4 : 0)
        const l = side(joinL), r = side(joinR), u = side(joinU), d = side(joinD)
        const R = s * this.inner
        const bare = (cx: number, cy: number) => cx < 0 || cy < 0 || cx >= w || cy >= h || this.openAt[cy * w + cx] !== 0
        const bL = bare(x - 1, y), bR = bare(x + 1, y), bU = bare(x, y - 1), bD = bare(x, y + 1)
        // A corner that is already free is round from the first frame. Others round off as the flag lifts.
        const corner = (a: number, b: number, free: boolean) => R * (free ? 1 : Math.min(1, t * 3)) * (1 - Math.max(a, b))
        const path = t >= 1 && !this.win ? settled : new Path2D()
        path.roundRect(X(x) + l, Y(y) + u, X(x + 1) - X(x) - l - r, Y(y + 1) - Y(y) - u - d,
          [corner(joinU, joinL, bU && bL), corner(joinU, joinR, bU && bR), corner(joinD, joinR, bD && bR), corner(joinD, joinL, bD && bL)])
        if (path === settled) continue
        const won = this.wave(now, i)
        ctx.fillStyle = css(this.late[i] ? pal.tile : mix(mix(pal.tile, pal.flag, t), pal.tile, won))
        ctx.fill(path)
      }
    ctx.fillStyle = css(pal.flag)
    ctx.fill(settled)

    for (const i of icons) {
      const t = this.flag.x[i]
      const won = this.wave(now, i)
      let k = Math.max(0, t) * (1 + 0.18 * Math.sin(Math.PI * won))
      if (this.mineAt[i]) k *= 1 - clamp((now - this.mineAt[i]) / 160, 0, 1)
      if (k < 0.02) continue
      ctx.save()
      ctx.translate(ox + ((i % w) + 0.5) * s, oy + (Math.floor(i / w) + 0.5) * s)
      ctx.scale(k * s, k * s)
      ctx.rotate((1 - t) * -0.7)
      ctx.globalAlpha = clamp(t * 1.6, 0, 1)
      ctx.fillStyle = css(this.late[i] ? pal.onTile : mix(pal.fg, pal.onTile, won))
      this.mark(this.marks.flag, 30)
      ctx.restore()
    }
  }

  /** Short lines between cleared cells. They stop before the corners, and joined flags have none. */
  private grid(g: Game, x0: number, y0: number, x1: number, y1: number, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, away, dpr, camera: { s } } = this
    if (s <= 14) return
    const { w } = g
    // A whole number of device pixels, so every line has the same weight.
    const thick = Math.max(1, Math.round(s * 0.028 * dpr)) / dpr
    const back = Math.floor((thick * dpr) / 2) / dpr
    const cut = s * 0.2
    // Fade out before the lines get too dense, instead of vanishing during a zoom.
    const strength = 0.24 * clamp((s - 14) / 6, 0, 1)
    // Settled lines share one path. Only lines that are fading in are drawn alone.
    const settled = new Path2D()
    ctx.fillStyle = css(pal.fg)
    const line = (i: number, j: number, l: number, t: number, wide: number, high: number) => {
      const a = clamp((Math.min(away[i], away[j]) - 0.6) / 0.4, 0, 1)
      if (a <= 0 || (!this.openAt[i] && !this.openAt[j]) || g.hole?.[i] || g.hole?.[j]) return
      if (a >= 1) return settled.rect(l, t, wide, high)
      ctx.globalAlpha = strength * a
      ctx.fillRect(l, t, wide, high)
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x
        if (x > 0) line(i - 1, i, X(x) - back, Y(y) + cut, thick, Y(y + 1) - Y(y) - 2 * cut)
        if (y > 0) line(i - w, i, X(x) + cut, Y(y) - back, X(x + 1) - X(x) - 2 * cut, thick)
      }
    ctx.globalAlpha = strength
    ctx.fill(settled)
    ctx.globalAlpha = 1
  }

  private numbers(now: number, g: Game, ox: number, oy: number, x0: number, y0: number, x1: number, y1: number, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, away, camera: { s } } = this
    const { w } = g
    // Small dots where four open cells meet: enough to count by, without a grid.
    if (this.gridLines) this.grid(g, x0, y0, x1, y1, X, Y)
    else if (s > 14) {
      ctx.fillStyle = css(pal.fg)
      const r = Math.max(0.7, s * 0.022)
      for (let y = Math.max(1, y0); y <= y1; y++)
        for (let x = Math.max(1, x0); x <= x1; x++) {
          const i = y * w + x
          if (!this.openAt[i] || !this.openAt[i - 1] || !this.openAt[i - w] || !this.openAt[i - w - 1]) continue
          if (g.hole && (g.hole[i] || g.hole[i - 1] || g.hole[i - w] || g.hole[i - w - 1])) continue
          const a = Math.min(away[i], away[i - 1], away[i - w], away[i - w - 1])
          if (a < 0.6) continue
          ctx.globalAlpha = (a - 0.6) * 0.5
          ctx.fillRect(ox + x * s - r, oy + y * s - r, r * 2, r * 2)
        }
    }
    // One font size for every number, scaled by the canvas. A new font size for each
    // cell and frame would make the browser set up the font again every time.
    const unit = 64
    const base = (s * 0.54) / unit
    ctx.save()
    ctx.font = `650 ${unit}px ${FONT}`
    const m = ctx.getTransform()
    // Centre the ink of each digit, not its box: a 1 has uneven space around it.
    ctx.textAlign = 'center'
    const digits = (this.digits ??= [...DIGITS].map((d) => {
      const b = ctx.measureText(d)
      return { dx: (b.actualBoundingBoxLeft - b.actualBoundingBoxRight) / 2, dy: (b.actualBoundingBoxAscent - b.actualBoundingBoxDescent) / 2 }
    }))
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'
    const colours = this.colourNumbers ? numberColors(pal.dark) : null
    const inks = Array.from({ length: 8 }, (_, k) => colours?.[k] ?? pal.fg)
    const inkCss = inks.map((c) => css(c))
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * w + x
        const n = g.adj[i]
        const t = away[i]
        if (!n || !this.openAt[i] || t < 0.5) continue
        const e = clamp((t - 0.5) / 0.5, 0, 1)
        const won = this.wave(now, i)
        const hop = Math.sin(Math.PI * won)
        const k = (e < 1 ? lerp(0.35, 1, outBack(e)) : 1) * (1 + 0.32 * hop)
        ctx.globalAlpha = clamp(e * 1.5, 0, 1) * (this.dimDone ? lerp(1, 0.36, clamp(this.dim.x[i], 0, 1) * (1 - hop)) : 1)
        ctx.fillStyle = hop > 0 ? css(mix(inks[n - 1], pal.tile, hop)) : inkCss[n - 1]
        ctx.setTransform(m.a * base * k, 0, 0, m.d * base * k, m.e + m.a * (ox + (x + 0.5) * s), m.f + m.d * (oy + (y + 0.5) * s))
        ctx.fillText(DIGITS[n], digits[n].dx, digits[n].dy)
      }
    ctx.restore()
    ctx.globalAlpha = 1
  }

  private mines(now: number, g: Game, ox: number, oy: number, x0: number, y0: number, x1: number, y1: number) {
    const { ctx, pal, camera: { s } } = this
    const { at, origin } = this.blast!
    const px = ox + ((origin % g.w) + 0.5) * s
    const py = oy + (Math.floor(origin / g.w) + 0.5) * s
    const ring = clamp((now - at) / 800, 0, 1)
    if (ring < 1 && !this.calm) {
      ctx.strokeStyle = css(pal.danger, (1 - ring) * 0.8)
      ctx.lineWidth = s * 0.5 * (1 - ring)
      ctx.beginPath()
      ctx.arc(px, py, s * (0.4 + outCubic(ring) * 6), 0, TAU)
      ctx.stroke()
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = y * g.w + x
        const t = this.mineAt[i] ? clamp((now - this.mineAt[i]) / 380, 0, 1) : 0
        if (t <= 0) continue
        const flagged = g.state[i] === FLAG
        const k = outBack(t)
        const cx = ox + (x + 0.5) * s
        const cy = oy + (y + 0.5) * s
        if (i === origin) {
          const size = s * (1 - 2 * INSET) * lerp(0.7, 1, k)
          ctx.fillStyle = css(pal.danger)
          ctx.beginPath()
          ctx.roundRect(cx - size / 2, cy - size / 2, size, size, s * this.inner)
          ctx.fill()
        }
        ctx.save()
        ctx.translate(cx, cy)
        ctx.scale(s * k, s * k)
        ctx.rotate((1 - t) * -1.2)
        if (flagged && !g.isMine(i)) {
          // A flag that was wrong.
          ctx.strokeStyle = css(pal.danger)
          ctx.lineWidth = 0.13
          ctx.lineCap = 'round'
          ctx.beginPath()
          ctx.moveTo(-0.17, -0.17); ctx.lineTo(0.17, 0.17)
          ctx.moveTo(0.17, -0.17); ctx.lineTo(-0.17, 0.17)
          ctx.stroke()
        } else {
          ctx.fillStyle = css(flagged ? pal.fg : i === origin ? (pal.dark ? pal.bg : [255, 255, 255]) : pal.onTile)
          this.mark(this.marks.mine, 27)
        }
        ctx.restore()
      }
  }

  /** Fills a 24 by 24 shape centred on the origin. `size` is how many of its units fit in one cell. */
  private mark(path: Path2D, size: number) {
    this.ctx.scale(1 / size, 1 / size)
    this.ctx.translate(-12, -12)
    this.ctx.fill(path)
  }

  private tapPrompt(g: Game, ox: number, oy: number) {
    const { ctx, pal, camera: { s } } = this
    ctx.globalAlpha = this.prompt * (this.iris ? clamp((this.iris.v - 0.8) * 5, 0, 1) : 1)
    ctx.fillStyle = css(pal.onTile)
    ctx.font = `650 20px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    const { x, y } = this.widest(g)
    ctx.fillText('Dig anywhere', ox + x * s, oy + y * s)
    ctx.globalAlpha = 1
  }

  /** The middle of a row that is wide enough for the prompt, as close to the centre of the board as possible. */
  private widest(g: Game) {
    const mid = { x: g.w / 2, y: g.h / 2 }
    if (!g.hole) return mid
    let best = mid, score = -Infinity
    for (let y = 0; y < g.h; y++)
      for (let x = 0; x < g.w; x++) {
        if (g.hole[y * g.w + x]) continue
        const from = x
        while (x < g.w && !g.hole[y * g.w + x]) x++
        const at = { x: (from + x) / 2, y: y + 0.5 }
        const v = Math.min(x - from, 8) * 3 - Math.hypot(at.x - mid.x, at.y - mid.y)
        if (v > score) [best, score] = [at, v]
      }
    return best
  }

  private hintMarks(now: number, g: Game, ox: number, oy: number) {
    const { ctx, pal, camera: { s } } = this
    const { data, stage, at } = this.hint!
    const age = now - at
    const show = outCubic(clamp(age / 320, 0, 1))
    const beat = this.calm ? 0.5 : 0.5 + 0.5 * Math.sin(age / 260)
    const box = (i: number, grow: number) => {
      const size = s * grow
      ctx.beginPath()
      ctx.roundRect(ox + ((i % g.w) + 0.5) * s - size / 2, oy + (Math.floor(i / g.w) + 0.5) * s - size / 2, size, size, s * this.round)
    }
    const around = data.sources.length && stage < 3 ? data.sources : [...data.wrong, ...data.safe, ...data.mines, ...data.sources]
    if (stage === 1) {
      // The frame follows cell edges and stays on the board, so it never cuts through a number.
      const xs = around.map((i) => i % g.w)
      const ys = around.map((i) => Math.floor(i / g.w))
      const l = Math.max(0, Math.min(...xs) - 1), r = Math.min(g.w, Math.max(...xs) + 2)
      const t = Math.max(0, Math.min(...ys) - 1), b = Math.min(g.h, Math.max(...ys) + 2)
      ctx.globalAlpha = show
      ctx.beginPath()
      ctx.roundRect(ox + l * s, oy + t * s, (r - l) * s, (b - t) * s, s * this.round)
      ctx.lineWidth = Math.max(5, s * 0.14)
      ctx.strokeStyle = css(pal.bg)
      ctx.stroke()
      ctx.lineWidth = Math.max(2.5, s * 0.07)
      ctx.globalAlpha = show * (0.65 + 0.35 * beat)
      ctx.strokeStyle = css(pal.fg)
      ctx.stroke()
      ctx.globalAlpha = 1
      return
    }
    ctx.globalAlpha = show
    ctx.lineWidth = Math.max(2, s * 0.06)
    ctx.strokeStyle = css(pal.fg)
    for (const i of data.sources) {
      box(i, lerp(1.3, 0.84, show))
      ctx.fillStyle = css(pal.fg, 0.14)
      ctx.fill()
      ctx.stroke()
    }
    if (stage >= 3) {
      const mark = (cells: number[], safe: boolean) => {
        for (const i of cells) {
          const cx = ox + ((i % g.w) + 0.5) * s
          const cy = oy + (Math.floor(i / g.w) + 0.5) * s
          box(i, lerp(1.4, 0.8 + beat * 0.08, show))
          ctx.fillStyle = css(safe ? pal.fg : pal.bg)
          ctx.fill()
          ctx.lineWidth = s * 0.09
          ctx.lineCap = 'round'
          ctx.strokeStyle = css(safe ? pal.bg : pal.danger)
          ctx.beginPath()
          if (safe) ctx.arc(cx, cy, s * 0.17, 0, TAU)
          else {
            const q = s * 0.14
            ctx.moveTo(cx - q, cy - q); ctx.lineTo(cx + q, cy + q)
            ctx.moveTo(cx + q, cy - q); ctx.lineTo(cx - q, cy + q)
          }
          ctx.stroke()
        }
      }
      mark(data.safe, true)
      mark([...data.mines, ...data.wrong], false)
    }
    ctx.globalAlpha = 1
  }
}
