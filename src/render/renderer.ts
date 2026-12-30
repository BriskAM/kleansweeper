import { ripple } from '../core/tune'
import { FLAG, HIDDEN, OPEN, type Change, type Game } from '../core/game'
import type { Hint } from '../core/hint'
import { HEX_ROW, HEX_TALL } from '../core/grid'
import { Camera } from './camera'
import { across, fillet, hexagon, side } from './hex'
import { clamp, easeInOut, inCubic, lerp, outBack, outCubic, Springs } from './motion'
import { FLAGS, MINES, pick } from './marks'
import { blend, css, mix, numberColors, palette, type Colours, type Palette } from './themes'

const TAU = Math.PI * 2
/** A place on the plane: column and row. On boards that repeat, many places show the same cell. */
export interface Place { u: number; v: number }
/** The places that are on screen, and `at` to look up the cell there (-1 for none). */
interface Seen { x0: number; y0: number; x1: number; y1: number; at: (u: number, v: number) => number }
const DIGITS = '012345678'
const OPEN_MS = 380
/** Flag inset, as a share of one cell. */
const INSET = 0.07

const FONT = '"Figtree Variable", system-ui, sans-serif'

/** The board fades and grows in once the menu is nearly gone, and fades out before it returns. */
const SHOW_MS = 520
const HIDE_MS = 220
/** One board turning into the next. */
const TURN_MS = 360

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
  cursor: Place | null = null
  /** Called on every frame of a theme change, so the page fades in step with the board. */
  onPalette: (p: Palette) => void = () => {}
  /** Called once with the final colours. */
  onTheme: (p: Palette) => void = () => {}
  /** Called once when a finished board is about to move into view, to make room for the result. */
  onEnd: () => void = () => {}
  /** Called once when the last mines or flags are appearing, so the result can be shown. */
  onResult: () => void = () => {}
  /** Called when a theme change starts and ends. */
  onTint: (on: boolean) => void = () => {}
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
  /** The board arriving or leaving. `a` is how visible it is, `k` its scale. It can turn around midway. */
  private stage: { open: boolean; time: number; a: number; k: number; a0: number; k0: number; done: () => void } | null = null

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
  /** Time of the frame that is being drawn. */
  private now = 0
  /** Exact centre of each digit in font units, measured once the font is there. */
  private digits: { dx: number; dy: number }[] | null = null
  private pressed: number[] = []
  private hovered: number | null = null
  /** Tiles the game flags by itself on a win. They keep the tile colour, so the win never looks greyed out. */
  private late = new Uint8Array(0)
  private win: { at: number; origin: number; step: number } | null = null
  private blast: { at: number; origin: number; from: Place; undo?: number } | null = null
  private hint: { data: Hint; stage: number; at: number; box: [number, number, number, number]; gone?: number; next: boolean } | null = null
  /** A picture of the last board, which fades out over the new one. */
  private ghost: { image: HTMLCanvasElement; x: number; y: number; s: number; follows: boolean; slides: boolean; t: number } | null = null
  /** How far the numbers step back that have nothing to do with an explanation. */
  private hush = { x: 0, to: 0 }
  /** A tap in a game that is being watched, and a tap that a puzzle did not accept. */
  private ping: { i: number; at: number } | null = null
  private refusal: { i: number; at: number } | null = null
  private hex = false
  private table = new Int32Array(0)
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
    this.ghost = null
    // Resizing clears the canvas, so draw at once instead of flashing blank.
    this.draw(performance.now())
    this.wake()
  }

  load(game: Game, prompt = true) {
    this.game = game
    this.hex = game.grid.kind === 'hex'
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
    this.win = this.blast = this.hint = this.ping = this.refusal = null
    this.hush = { x: 0, to: 0 }
    this.busyUntil = 0
    this.prompt = prompt && game.status === 'ready' ? 1 : 0
    for (let i = 0; i < n; i++) {
      if (game.state[i] === OPEN) this.openAt[i] = -1e9
      if (game.state[i] === FLAG) this.flag.jump(i, 1)
      if (game.status === 'lost' && game.isMine(i)) this.mineAt[i] = -1e9
      if (this.satisfied(i)) this.dim.jump(i, 1)
    }
    if (game.status === 'won') this.win = { at: -1e9, origin: 0, step: 0 }
    const { camera } = this
    const { kind } = game.grid
    camera.w = game.w + (this.hex ? 0.5 : 0)
    camera.h = this.hex ? (game.h - 1) * HEX_ROW + HEX_TALL : game.h
    camera.wrap = { x: kind === 'torus' || kind === 'mobius', y: kind === 'torus' }
    camera.fit()
    if (game.status === 'lost') this.blast = { at: -1e9, origin: game.exploded ?? 0, from: this.spot(game.exploded ?? 0) }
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
    this.onTint(true)
    this.wake()
  }

  /**
   * Bring the board in after `wait` ms, or take it away. The promise resolves once an arriving
   * board is close to its place, or a leaving one is gone.
   */
  show(open: boolean, wait = 0): Promise<void> {
    const old = this.stage
    old?.done()
    return new Promise((done) => {
      const a = old?.a ?? (open ? 0 : 1), k = old?.k ?? (open ? 0.9 : 1)
      this.stage = { open, time: -wait, a, k, a0: a, k0: k, done }
      this.wake()
    })
  }

  /**
   * Go from this board straight to the next one. The board as it is now fades out over whatever is
   * loaded after this call. When both have the same size the view stays, so tiles turn in place.
   * With `slides` the old board leaves to the left before the next one comes, like a page.
   */
  turn(run: () => void, slides = false) {
    const { camera: cam, canvas, game } = this
    const { x, y, s } = cam
    if (!this.calm && game) {
      const image = document.createElement('canvas')
      image.width = canvas.width
      image.height = canvas.height
      image.getContext('2d')!.drawImage(canvas, 0, 0)
      this.ghost = { image, x, y, s, follows: false, slides, t: 0 }
    }
    run()
    const next = this.game
    if (slides || !game || !next || next.w !== game.w || next.h !== game.h || next.grid.kind !== game.grid.kind) return
    if (this.ghost) this.ghost.follows = true
    Object.assign(cam, { x, y, s })
    cam.glideFit(performance.now(), this.calm ? 0 : 420)
  }

  /** True while the board is still far from its place, so a tap could hit the wrong cell. */
  get unfolding() {
    return this.stage !== null && (!this.stage.open || this.stage.k < 0.985)
  }

  clear() {
    this.game = null
    this.stage = this.ghost = this.hint = null
    this.hush = { x: 0, to: 0 }
    this.later = []
    this.wake()
  }

  // ---------- places ----------

  /** The middle of a place, in cells from the corner of the board. */
  centre({ u, v }: Place) {
    return this.hex ? { x: u + (v & 1 ? 1 : 0.5), y: v * HEX_ROW + HEX_TALL / 2 } : { x: u + 0.5, y: v + 0.5 }
  }

  /** Where to find a cell. On a board that repeats, this is the copy closest to `to`, or to the middle of the screen. */
  spot(i: number, to: { x: number; y: number } = this.camera.view()): Place {
    const { w, h, grid: { kind } } = this.game!
    const u = i % w, v = Math.floor(i / w)
    if (kind === 'torus') return { u: u + w * Math.round((to.x - 0.5 - u) / w), v: v + h * Math.round((to.y - 0.5 - v) / h) }
    if (kind !== 'mobius') return { u, v }
    const lap = Math.round((to.x - 0.5 - u) / w)
    return [lap - 1, lap, lap + 1]
      .map((k) => ({ u: u + k * w, v: k & 1 ? h - 1 - v : v }))
      .sort((a, b) => Math.hypot(a.u + 0.5 - to.x, a.v + 0.5 - to.y) - Math.hypot(b.u + 0.5 - to.x, b.v + 0.5 - to.y))[0]
  }

  /** The middle of a cell, in cells from the corner of the board. */
  find(i: number) {
    return this.centre(this.spot(i))
  }

  // ---------- moves ----------

  apply(c: Change) {
    const g = this.game!
    const now = performance.now()
    for (const { i, dist } of c.opened) {
      const at = now + (this.calm ? 0 : ripple(dist))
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

  /** Time between neighbours in a wave that crosses the whole board, so big boards do not take longer. */
  private pace(origin: number, step: number, longest: number) {
    let far = 1
    for (let i = 0; i < this.game!.size; i++) far = Math.max(far, this.gap(i, origin))
    return { step: Math.min(step, longest / far), far }
  }

  private explode(origin: number, now: number) {
    const g = this.game!
    this.blast = { at: now, origin, from: this.spot(origin) }
    const { step, far } = this.pace(origin, 42, 800)
    for (let i = 0; i < g.size; i++) {
      if (!g.isMine(i) && g.state[i] !== FLAG) continue
      this.mineAt[i] = now + (this.calm || i === origin ? 0 : 240 + this.gap(i, origin) * step)
      this.keepBusy(this.mineAt[i] + 420)
    }
    this.finale(220, 1000, Math.max(1000, 240 + far * step + 200))
  }

  private celebrate(origin: number, now: number) {
    const g = this.game!
    const start = this.calm ? 0 : 420
    const { step, far } = this.pace(origin, 34, 700)
    this.win = { at: now + start, origin, step }
    for (let i = 0; i < g.size; i++) {
      if (g.state[i] === HIDDEN) this.late[i] = 1
      if (g.state[i] !== OPEN) this.after(this.calm ? 0 : start + this.gap(i, origin) * step, () => this.flag.go(i, 1))
    }
    this.keepBusy(now + start + far * step + 700)
    this.finale(280, 1000, Math.max(900, start + far * step + 160))
  }

  /** Take the mines away again, to look at the position just before a losing move. */
  rewind() {
    if (this.blast) this.blast.undo = performance.now()
    this.later = []
    this.keepBusy(performance.now() + 260)
    this.wake()
  }

  /** Show the mines of a lost board again. */
  relive() {
    const g = this.game!
    const now = performance.now()
    if (g.exploded === null) return
    this.blast = { at: -1e9, origin: g.exploded, from: this.spot(g.exploded) }
    for (let i = 0; i < g.size; i++) if (g.isMine(i) || g.state[i] === FLAG) this.mineAt[i] = now
    this.keepBusy(now + 420)
    this.wake()
  }

  /** Show the whole board in one long move while the mines or flags appear. The result waits for both. */
  private finale(wait: number, ms: number, result: number) {
    this.after(this.calm ? 0 : wait, () => {
      this.onEnd()
      this.camera.glideFit(performance.now(), this.calm ? 0 : ms)
      this.wake()
    })
    this.after(this.calm ? 0 : result, () => this.onResult())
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

  /** Shows where a move was made while a game is being watched. */
  tapped(i: number) {
    this.ping = { i, at: performance.now() }
    this.keepBusy(performance.now() + 480)
    this.wake()
  }

  /** A tile that shakes its head, because the answer was wrong. */
  refuse(i: number) {
    if (this.game!.state[i] !== HIDDEN) return this.nudge(i)
    this.refusal = { i, at: performance.now() }
    this.press.go(i, 1.3)
    this.after(140, () => this.press.go(i, 0))
    this.keepBusy(performance.now() + 400)
    this.wake()
  }

  /** `least` is the smallest cell size at which the marks are still easy to read. An explanation sets it. */
  showHint(data: Hint | null, stage = 1, least = 0) {
    if (data) {
      const all = [...data.sources, ...data.wrong, ...data.safe, ...data.mines]
      // Everything is placed around the same copy, or the frame and the view could end up a lap apart.
      const from = this.find(all[0])
      this.hint = { data, stage, at: performance.now(), next: !!this.hint && !this.hint.gone && this.hint.stage === stage, box: this.around(data.sources.length && stage < 3 ? data.sources : all, from) }
      this.camera.revealBox(performance.now(), this.calm ? 0 : 420, least, ...this.around(all, from))
    } else if (this.calm) this.hint = null
    else if (this.hint) this.hint.gone ??= performance.now()
    this.hush.to = data && least ? 1 : 0
    this.wake()
  }

  cellAt(px: number, py: number): number | null {
    const g = this.game
    if (!g) return null
    // On a board that repeats, a copy counts only while it can still be seen.
    const { wrap, w, h, s, middle } = this.camera
    if (wrap.x && Math.abs(px - middle.x) > (w / 2 + 1) * s) return null
    if (wrap.y && Math.abs(py - middle.y) > (h / 2 + 1) * s) return null
    const x = (px - this.camera.x) / this.camera.s
    const y = (py - this.camera.y) / this.camera.s
    if (!this.hex) {
      const i = g.grid.at(Math.floor(x), Math.floor(y))
      return i < 0 ? null : i
    }
    // The closest middle wins, because that is what the sides of a hexagon mean.
    const row = Math.round((y - HEX_TALL / 2) / HEX_ROW)
    let best = -1, near = HEX_TALL / 2
    for (let v = row - 1; v <= row + 1; v++) {
      const u = Math.round(x - (v & 1 ? 1 : 0.5))
      const c = this.centre({ u, v })
      const d = Math.hypot(c.x - x, c.y - y)
      if (d < near) [best, near] = [g.grid.at(u, v), d]
    }
    return best < 0 ? null : best
  }

  /** A box around some cells with one cell of space, as left, top, right and bottom. */
  private around(cells: number[], from: { x: number; y: number }): [number, number, number, number] {
    const { camera } = this
    const all = cells.map((i) => this.centre(this.spot(i, from)))
    const xs = all.map((c) => c.x), ys = all.map((c) => c.y)
    const l = Math.min(...xs) - 1.5, t = Math.min(...ys) - 1.5, r = Math.max(...xs) + 1.5, b = Math.max(...ys) + 1.5
    return [camera.wrap.x ? l : Math.max(0, l), camera.wrap.y ? t : Math.max(0, t), camera.wrap.x ? r : Math.min(camera.w, r), camera.wrap.y ? b : Math.min(camera.h, b)]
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
    return this.game!.grid.gap(a, b)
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
    this.still = !busy && !this.camera.held && !this.stage

    if (this.game && this.game.status !== 'ready' && this.prompt > 0) this.prompt = Math.max(0, this.prompt - dt * 6)
    if (this.round !== this.roundTo) {
      const left = this.roundTo - this.round
      this.round = this.calm || !this.game || Math.abs(left) < 0.002 ? this.roundTo : this.round + left * (1 - Math.exp(-dt * 14))
      busy = true
    }
    if (this.theme) {
      const t = clamp((now - this.theme.t0) / (this.calm ? 1 : 400), 0, 1)
      this.pal = blend(this.theme.from, this.theme.to, 1 - (1 - t) ** 2)
      this.onPalette(this.pal)
      if (t >= 1) {
        this.theme = null
        this.onTint(false)
      }
      busy = true
    }
    const { hush, ghost } = this
    if (hush.x !== hush.to) {
      const left = hush.to - hush.x
      hush.x = this.calm || Math.abs(left) < 0.01 ? hush.to : hush.x + left * (1 - Math.exp(-dt * 11))
      busy = true
    }
    if (ghost) {
      ghost.t += Math.min(passed, 0.1) * 1000
      if (ghost.t >= TURN_MS) this.ghost = null
      busy = true
    }
    if (this.hint?.gone && now - this.hint.gone > 150) this.hint = null
    const stage = this.stage
    if (stage) {
      // Real time, so on a slow phone it still ends on schedule.
      stage.time += Math.min(passed, 0.2) * 1000
      const ms = stage.open ? SHOW_MS : HIDE_MS
      const t = this.calm ? 1 : clamp(stage.time / ms, 0, 1)
      // The colours are full after a quarter of the way, or the tiles would look muddy for a moment.
      stage.a = lerp(stage.a0, stage.open ? 1 : 0, outCubic(stage.open ? clamp(t * 3.4, 0, 1) : t))
      stage.k = lerp(stage.k0, stage.open ? 1 : 0.97, stage.open ? 1 - (1 - t) ** 4 : t * t)
      if (t >= (stage.open ? 0.7 : 1)) stage.done()
      if (t >= 1 && stage.open) this.stage = null
      // The open board needs one more frame, to settle on whole pixels.
      busy ||= t < 1 || stage.open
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

    const { x, y, s } = cam
    const { a, k } = this.stage ?? { a: 1, k: 1 }
    if (a <= 0) return
    const m = cam.middle
    cam.s = s * k
    cam.x = m.x + (x - m.x) * k
    cam.y = m.y + (y - m.y) * k
    const { ghost } = this
    const turned = ghost ? clamp(ghost.t / TURN_MS, 0, 1) : 1
    const arrived = ghost?.slides ? outCubic(clamp((turned - 0.3) / 0.7, 0, 1)) : 1
    cam.x += (1 - arrived) * 36
    this.board(now, g)
    cam.x = x
    cam.y = y
    cam.s = s
    if (ghost) {
      const f = ghost.follows ? s / ghost.s : 1
      const out = ghost.slides ? clamp(turned / 0.42, 0, 1) : 0
      ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
      if (ghost.slides) {
        ctx.globalAlpha = 1 - arrived
        ctx.fillStyle = css(pal.bg)
        ctx.fillRect(0, 0, cam.vw, cam.vh)
      }
      ctx.globalAlpha = 1 - (ghost.slides ? out : easeInOut(turned))
      ctx.drawImage(ghost.image, ghost.follows ? x - ghost.x * f : -36 * out * out, ghost.follows ? y - ghost.y * f : 0, cam.vw * f, cam.vh * f)
      ctx.globalAlpha = 1
    }
    if (a >= 1) return
    // Covering the board with the background costs less than drawing it see-through.
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0)
    ctx.globalAlpha = 1 - a
    ctx.fillStyle = css(pal.bg)
    ctx.fillRect(0, 0, cam.vw, cam.vh)
    ctx.globalAlpha = 1
  }

  private board(now: number, g: Game) {
    this.now = now
    const { ctx, pal, camera: cam, away } = this
    const s = cam.s
    // At rest every tile edge sits on a whole device pixel, so edges are crisp and even.
    // While moving, exact positions are smoother.
    const snap = this.still ? (v: number) => Math.round(v * this.dpr) / this.dpr : (v: number) => v
    const ox = cam.x
    const oy = cam.y
    const X = (x: number) => snap(ox + x * s)
    const Y = (y: number) => snap(oy + y * s)
    const seen = this.look(g)
    if (!seen) return
    const { x0, y0, x1, y1, at } = seen

    // How far each tile has left the slab. One extra ring, because corners look at neighbours.
    for (let y = y0 - 1; y <= y1 + 1; y++)
      for (let x = x0 - 1; x <= x1 + 1; x++) {
        const i = at(x, y)
        if (i < 0) continue
        const from = this.openAt[i]
        away[i] = i === this.blast?.origin && !this.blast.undo ? 1 : from ? clamp((now - from) / OPEN_MS, 0, 1) : clamp(this.flag.x[i], 0, 1)
      }
    // A pressed tile leaves a gap too, so its neighbours round their corners around it.
    const gone = (x: number, y: number) => {
      const i = at(x, y)
      return i < 0 ? 1 : Math.max(away[i], clamp(this.press.x[i], 0, 1))
    }
    const loose = (i: number) => away[i] > 0 || this.press.x[i] > 0.004
    if (this.hex) this.honeycomb(seen, gone, loose)
    else this.squares(g, seen, X, Y, gone, loose)

    this.numbers(now, g, seen, X, Y)
    if (this.blast) this.mines(now, g, seen)
    if (this.hint) this.hintMarks(now, seen)
    this.answers(now, seen)
    if (this.cursor) {
      ctx.strokeStyle = css(pal.fg)
      ctx.lineWidth = Math.max(2, s * 0.07)
      const mine = g.grid.at(this.cursor.u, this.cursor.v)
      for (const p of this.copies(seen, [mine])) {
        ctx.beginPath()
        this.tile(ctx, p, s - 2, this.round * s)
        ctx.stroke()
      }
    }
    if (cam.wrap.x) this.seams(g, seen)
    this.veil()
    if (this.prompt > 0) this.tapPrompt(g, ox, oy)
  }

  /** Works out which places are on screen, with one more all around, and looks up their cells once. */
  private look(g: Game): Seen | null {
    const { x, y, s, vw, vh, w, h, wrap, middle } = this.camera
    const axis = (from: number, size: number, mid: number, cells: number, wraps: boolean) => {
      const lo = -from / s, hi = (size - from) / s
      if (!wraps) return [Math.max(0, lo), Math.min(cells - 0.001, hi)]
      const at = (mid - from) / s
      return [Math.max(lo, at - cells / 2 - 2), Math.min(hi, at + cells / 2 + 2)]
    }
    const [l, r] = axis(x, vw, middle.x, w, wrap.x)
    const [t, b] = axis(y, vh, middle.y, h, wrap.y)
    if (l > r || t > b) return null
    const x0 = this.hex ? Math.max(0, Math.floor(l - 0.5)) : Math.floor(l), x1 = this.hex ? Math.min(g.w - 1, Math.floor(r)) : Math.floor(r)
    const y0 = this.hex ? Math.max(0, Math.floor((t - HEX_TALL) / HEX_ROW)) : Math.floor(t), y1 = this.hex ? Math.min(g.h - 1, Math.floor(b / HEX_ROW)) : Math.floor(b)
    const wide = x1 - x0 + 5
    const { table: old } = this
    const table = old.length >= wide * (y1 - y0 + 5) ? old : (this.table = new Int32Array(wide * (y1 - y0 + 5) * 2))
    for (let v = y0 - 2; v <= y1 + 2; v++) for (let u = x0 - 2; u <= x1 + 2; u++) table[(v - y0 + 2) * wide + u - x0 + 2] = g.grid.at(u, v)
    return { x0, y0, x1, y1, at: (u, v) => table[(v - y0 + 2) * wide + u - x0 + 2] }
  }

  /** Every place on screen that shows one of these cells. */
  private copies({ x0, y0, x1, y1, at }: Seen, cells: number[]): (Place & { i: number })[] {
    const want = new Set(cells)
    const out: (Place & { i: number })[] = []
    for (let v = y0; v <= y1; v++)
      for (let u = x0; u <= x1; u++) {
        const i = at(u, v)
        if (i >= 0 && want.has(i)) out.push({ u, v, i })
      }
    return out
  }

  /** Middle of a place on the screen. */
  private screen(p: Place) {
    const { x, y, s } = this.camera
    const c = this.centre(p)
    return { x: x + c.x * s, y: y + c.y * s }
  }

  /** The shape of one cell around its middle. */
  private tile(path: CanvasRenderingContext2D | Path2D, p: Place, size: number, round: number) {
    const { x, y } = this.screen(p)
    if (this.hex) hexagon(path, x, y, size, round)
    else path.roundRect(x - size / 2, y - size / 2, size, size, round)
  }

  /** Dashes along the line where two edges of the board are joined, so you can tell when you are round. */
  private seams(g: Game, { x0, y0, x1, y1, at }: Seen) {
    const { ctx, pal, away, camera: { x, y, s, wrap } } = this
    const half = s * 0.2
    ctx.lineWidth = Math.max(1.5, s * 0.055)
    ctx.lineCap = 'round'
    for (const covered of [true, false]) {
      ctx.beginPath()
      for (let v = y0; v <= y1; v++)
        for (let u = x0; u <= x1; u++) {
          const i = at(u, v)
          if (i < 0) continue
          const is = (j: number) => (Math.max(away[i], away[j]) < 0.5) === covered
          const cx = x + u * s, cy = y + v * s
          if (u % g.w === 0 && is(at(u - 1, v))) {
            ctx.moveTo(cx, cy + s / 2 - half)
            ctx.lineTo(cx, cy + s / 2 + half)
          }
          if (wrap.y && v % g.h === 0 && is(at(u, v - 1))) {
            ctx.moveTo(cx + s / 2 - half, cy)
            ctx.lineTo(cx + s / 2 + half, cy)
          }
        }
      ctx.strokeStyle = css(covered ? pal.onTile : pal.fg, 0.4)
      ctx.stroke()
    }
    if (wrap.y) return
    // Only the twisted join has these: one arrow up and one down, above and below the board.
    ctx.strokeStyle = css(pal.fg, 0.7)
    ctx.lineJoin = 'round'
    ctx.beginPath()
    for (let u = Math.ceil(x0 / g.w) * g.w; u <= x1 + 1; u += g.w)
      for (const v of [-0.6, g.h + 0.6]) {
        // Half an arrow at the edge of the screen would only look broken.
        if (y + (v - 0.4) * s < 0 || y + (v + 0.4) * s > this.camera.vh) continue
        for (const d of [-1, 1]) {
          const cx = x + (u + d * 0.3) * s, cy = y + v * s, tip = cy + d * s * 0.27, wing = s * 0.13
          ctx.moveTo(cx, cy - d * s * 0.27)
          ctx.lineTo(cx, tip)
          ctx.moveTo(cx - wing, tip - d * wing)
          ctx.lineTo(cx, tip)
          ctx.lineTo(cx + wing, tip - d * wing)
        }
      }
    ctx.stroke()
  }

  /** Boards that repeat show each cell once at full strength. The copies around that fade away. */
  private veil() {
    const { ctx, pal, camera: { s, w, h, vw, vh, middle, wrap } } = this
    const fade = s * 1.35
    const soft = (g: CanvasGradient) => {
      g.addColorStop(0, css(pal.bg, 0))
      g.addColorStop(0.3, css(pal.bg, 0.5))
      g.addColorStop(1, css(pal.bg))
      return g
    }
    // On whole pixels, so the strips and the corners between them meet without a line.
    const px = (v: number) => Math.round(v * this.dpr) / this.dpr
    const l = wrap.x ? px(middle.x - (w * s) / 2) : 0, r = wrap.x ? px(middle.x + (w * s) / 2) : vw
    const t = wrap.y ? px(middle.y - (h * s) / 2) : 0, b = wrap.y ? px(middle.y + (h * s) / 2) : vh
    const fill = (style: CanvasGradient, x0: number, y0: number, x1: number, y1: number) => {
      if (x1 <= x0 || y1 <= y0) return
      ctx.fillStyle = style
      ctx.fillRect(x0, y0, x1 - x0, y1 - y0)
    }
    const top = Math.max(0, t), bottom = Math.min(vh, b), left = Math.max(0, l), right = Math.min(vw, r)
    if (wrap.x) {
      fill(soft(ctx.createLinearGradient(l, 0, l - fade, 0)), 0, top, l, bottom)
      fill(soft(ctx.createLinearGradient(r, 0, r + fade, 0)), r, top, vw, bottom)
    }
    if (!wrap.y) return
    fill(soft(ctx.createLinearGradient(0, t, 0, t - fade)), left, 0, right, t)
    fill(soft(ctx.createLinearGradient(0, b, 0, b + fade)), left, b, right, vh)
    const corner = (x: number, y: number) => soft(ctx.createRadialGradient(x, y, 0, x, y, fade))
    fill(corner(l, t), 0, 0, l, t)
    fill(corner(r, t), r, 0, vw, t)
    fill(corner(l, b), 0, b, l, vh)
    fill(corner(r, b), r, b, vw, vh)
  }

  /** The tiles and flags of a board of hexagons. */
  private honeycomb({ x0, y0, x1, y1, at }: Seen, gone: (x: number, y: number) => number, loose: (i: number) => boolean) {
    const { ctx, pal, away, camera: { s } } = this
    const R = this.round * s
    const lines = new Path2D()
    const flags: (Place & { i: number })[] = []
    ctx.beginPath()
    for (let v = y0; v <= y1; v++)
      for (let u = x0; u <= x1; u++) {
        const i = at(u, v)
        if (i < 0) continue
        const { x, y } = this.screen({ u, v })
        const near = across(u, v)
        const out = near.map(([a, b]) => gone(a, b))
        const pair = (k: number, f: (a: number, b: number) => number) => f(out[(k + 5) % 6], out[k])
        if (!loose(i)) {
          // Slightly larger than the cell, so no seam shows between tiles.
          hexagon(ctx, x, y, s + 0.7, out.map((_, k) => R * pair(k, Math.min)))
          for (const k of [1, 2, 3]) if (out[k] === 0) side(lines, x, y, s, k, 0.22)
          continue
        }
        const mine = gone(u, v)
        for (let k = 0; k < 6; k++) fillet(ctx, x, y, s, k, R * mine * (1 - pair(k, Math.max)))
        if (this.flag.x[i] > 0.004 && !this.openAt[i]) {
          flags.push({ u, v, i })
          continue
        }
        const t = away[i]
        if (t >= 1) continue
        const { size, round } = this.shrunk(i, t)
        if (size > s * 0.02) hexagon(ctx, x, y, size, round)
      }
    ctx.fillStyle = css(pal.tile)
    ctx.fill()
    // The slab of a square board needs no lines, but the zigzag of hexagons is hard to follow without.
    const strength = clamp((s - 12) / 8, 0, 1)
    if (strength > 0) {
      ctx.strokeStyle = css(pal.onTile, 0.2 * strength)
      ctx.lineWidth = Math.max(1, s * 0.03)
      ctx.lineCap = 'round'
      ctx.stroke(lines)
    }
    for (const p of flags) {
      const raw = this.flag.x[p.i]
      const t = clamp(raw, 0, 1)
      ctx.fillStyle = css(this.late[p.i] ? pal.tile : mix(mix(pal.tile, pal.flag, t), pal.tile, this.wave(this.now, p.i)))
      ctx.beginPath()
      this.tile(ctx, p, s * (1 - 2 * INSET * raw - 0.18 * Math.max(0, this.press.x[p.i])), s * this.inner)
      ctx.fill()
    }
    this.flagIcons(flags)
    this.glow({ x0, y0, x1, y1, at })
  }

  /** A tile that is pressed or on its way out: how large and how round it is. */
  private shrunk(i: number, t: number) {
    const { s } = this.camera
    const sink = clamp(1 - 2 * INSET * this.press.x[i], 0.4, 1)
    const k = sink * (t < 0.28 ? 1 - 0.12 * outCubic(t / 0.28) : 0.88 * (1 - inCubic(clamp((t - 0.28) / 0.5, 0, 1))))
    const size = s * k
    const lift = clamp((1 - k) * 8, 0, 1)
    // The gap has the full radius, so the tile inside it needs that radius minus the gap.
    const round = Math.min(this.inner, Math.max(0, this.round * lift - (1 - k) / 2) + (this.inner - Math.max(0, this.round - INSET)) * lift) * s
    return { size, round: lerp(round, size / 2, clamp((t - 0.3) / 0.45, 0, 1)) }
  }

  /** The tiles and flags of a board of squares. */
  private squares(g: Game, seen: Seen, X: (x: number) => number, Y: (y: number) => number, gone: (x: number, y: number) => number, loose: (i: number) => boolean) {
    const { ctx, pal, away, camera: { s } } = this
    const { x0, y0, x1, y1, at } = seen
    const slab = (x: number, y: number) => {
      const i = at(x, y)
      return i >= 0 && !loose(i)
    }
    if (g.hole) this.floor(g, X, Y, this.round * s)

    // 1. The slab: every untouched tile, drawn as one path so there are no seams.
    const R = this.round * s
    const lap = 0.6
    ctx.beginPath()
    for (let y = y0; y <= y1; y++) {
      // Columns can be negative on boards that repeat, so only `null` means that no run is open.
      let run: number | null = null
      const flush = (end: number) => {
        if (run === null) return
        ctx.rect(X(run), Y(y), X(end) - X(run) + (slab(end, y) ? lap : 0), Y(y + 1) - Y(y) + (this.solidRow(run, end, y + 1, slab) ? lap : 0))
        run = null
      }
      for (let x = x0; x <= x1 + 1; x++) {
        const inside = x <= x1 && slab(x, y)
        if (!inside) {
          flush(x)
          if (x <= x1) this.fillets(X(x), Y(y), X(x + 1), Y(y + 1), R, x, y, gone)
          continue
        }
        const up = gone(x, y - 1), dn = gone(x, y + 1), lf = gone(x - 1, y), rt = gone(x + 1, y)
        const tl = Math.min(up, lf), tr = Math.min(up, rt), br = Math.min(dn, rt), bl = Math.min(dn, lf)
        if (tl + tr + br + bl === 0) {
          // A run may only continue while the row below is the same, or its overlap would show.
          if (run !== null && slab(run, y + 1) !== slab(x, y + 1)) flush(x)
          run ??= x
          continue
        }
        flush(x)
        ctx.roundRect(X(x), Y(y), X(x + 1) - X(x) + (slab(x + 1, y) ? lap : 0), Y(y + 1) - Y(y) + (slab(x, y + 1) ? lap : 0), [tl * R, tr * R, br * R, bl * R])
      }
    }
    // 2. Loose tiles: pressed, or on their way out.
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y)
        if (i < 0 || (this.flag.x[i] > 0.004 && !this.openAt[i])) continue
        const t = away[i]
        if (t >= 1 || !loose(i)) continue
        const { size, round } = this.shrunk(i, t)
        if (size > s * 0.02) this.tile(ctx, { u: x, v: y }, size, round)
      }
    ctx.fillStyle = css(pal.tile)
    ctx.fill()
    this.flags(seen, X, Y)
    this.glow(seen, X, Y)
  }

  /** The tile under the mouse: a soft tint in the shape of a flag tile. The slab stays whole. */
  private glow({ x0, y0, x1, y1, at }: Seen, X?: (x: number) => number, Y?: (y: number) => number) {
    const { ctx, pal, camera: { s } } = this
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y)
        const v = i < 0 ? 0 : clamp(this.hover.x[i], 0, 1)
        if (v < 0.01 || this.openAt[i]) continue
        const p = s * INSET * Math.max(1, this.press.x[i])
        ctx.fillStyle = css(mix(pal.onTile, pal.fg, clamp(this.flag.x[i], 0, 1)), 0.14 * v)
        ctx.beginPath()
        if (X && Y) ctx.roundRect(X(x) + p, Y(y) + p, X(x + 1) - X(x) - 2 * p, Y(y + 1) - Y(y) - 2 * p, s * this.inner)
        else this.tile(ctx, { u: x, v: y }, s - 2 * p, s * this.inner)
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
    return clamp((now - this.win.at - this.gap(i, this.win.origin) * this.win.step) / 520, 0, 1)
  }

  private flags({ x0, y0, x1, y1, at }: Seen, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, camera: { s } } = this
    const f = (x: number, y: number) => {
      const i = at(x, y)
      return i < 0 || this.openAt[i] ? 0 : clamp(this.flag.x[i], 0, 1)
    }
    const icons: (Place & { i: number })[] = []
    // Settled flags share one path, so neighbours merge into one shape.
    const settled = new Path2D()
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y)
        const raw = i < 0 ? 0 : this.flag.x[i]
        if (raw <= 0.004 || this.openAt[i]) continue
        icons.push({ u: x, v: y, i })
        const t = clamp(raw, 0, 1)
        const joinL = Math.min(t, f(x - 1, y)), joinR = Math.min(t, f(x + 1, y))
        const joinU = Math.min(t, f(x, y - 1)), joinD = Math.min(t, f(x, y + 1))
        const sink = s * 0.09 * Math.max(0, this.press.x[i])
        const p = s * INSET * raw + sink
        const side = (j: number) => p * (1 - j) - (j >= 1 && !sink ? 0.4 : 0)
        const l = side(joinL), r = side(joinR), u = side(joinU), d = side(joinD)
        const R = s * this.inner
        const bare = (cx: number, cy: number) => {
          const j = at(cx, cy)
          return j < 0 || this.openAt[j] !== 0
        }
        const bL = bare(x - 1, y), bR = bare(x + 1, y), bU = bare(x, y - 1), bD = bare(x, y + 1)
        // A corner that is already free is round from the first frame. Others round off as the flag lifts.
        const corner = (a: number, b: number, free: boolean) => R * (free ? 1 : Math.min(1, t * 3)) * (1 - Math.max(a, b))
        const path = t >= 1 && !this.win ? settled : new Path2D()
        path.roundRect(X(x) + l, Y(y) + u, X(x + 1) - X(x) - l - r, Y(y + 1) - Y(y) - u - d,
          [corner(joinU, joinL, bU && bL), corner(joinU, joinR, bU && bR), corner(joinD, joinR, bD && bR), corner(joinD, joinL, bD && bL)])
        if (path === settled) continue
        const won = this.wave(this.now, i)
        ctx.fillStyle = css(this.late[i] ? pal.tile : mix(mix(pal.tile, pal.flag, t), pal.tile, won))
        ctx.fill(path)
      }
    ctx.fillStyle = css(pal.flag)
    ctx.fill(settled)
    this.flagIcons(icons)
  }

  private flagIcons(icons: (Place & { i: number })[]) {
    const { ctx, pal, now, camera: { s } } = this
    for (const { i, ...p } of icons) {
      const t = this.flag.x[i]
      const won = this.wave(now, i)
      let k = Math.max(0, t) * (1 + 0.18 * Math.sin(Math.PI * won))
      if (this.mineAt[i]) k *= 1 - clamp((now - this.mineAt[i]) / 160, 0, 1) * this.blastLeft()
      if (k < 0.02) continue
      const { x, y } = this.screen(p)
      ctx.save()
      ctx.translate(x, y)
      ctx.scale(k * s, k * s)
      ctx.rotate((1 - t) * -0.7)
      ctx.globalAlpha = clamp(t * 1.6, 0, 1)
      ctx.fillStyle = css(this.late[i] ? pal.onTile : mix(pal.fg, pal.onTile, won))
      this.mark(this.marks.flag, 30)
      ctx.restore()
    }
  }

  /** Short lines between cleared cells. They stop before the corners, and joined flags have none. */
  private grid(g: Game, { x0, y0, x1, y1, at }: Seen, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, away, dpr, camera: { s } } = this
    if (s <= 14) return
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
        const i = at(x, y), l = at(x - 1, y), u = at(x, y - 1)
        if (i < 0) continue
        if (l >= 0) line(l, i, X(x) - back, Y(y) + cut, thick, Y(y + 1) - Y(y) - 2 * cut)
        if (u >= 0) line(u, i, X(x) + cut, Y(y) - back, X(x + 1) - X(x) - 2 * cut, thick)
      }
    ctx.globalAlpha = strength
    ctx.fill(settled)
    ctx.globalAlpha = 1
  }

  /** The same short lines for hexagons: between two cleared cells, along the side they share. */
  private hexLines({ x0, y0, x1, y1, at }: Seen) {
    const { ctx, pal, away, camera: { s } } = this
    const strength = this.gridLines ? 0.24 * clamp((s - 14) / 6, 0, 1) : 0
    if (!strength) return
    const settled = new Path2D()
    ctx.strokeStyle = css(pal.fg)
    ctx.lineWidth = Math.max(1, s * 0.028)
    ctx.lineCap = 'butt'
    for (let v = y0; v <= y1; v++)
      for (let u = x0; u <= x1; u++) {
        const i = at(u, v)
        if (i < 0) continue
        const { x, y } = this.screen({ u, v })
        const near = across(u, v)
        for (const k of [1, 2, 3]) {
          const j = at(...near[k])
          if (j < 0 || (!this.openAt[i] && !this.openAt[j])) continue
          const a = clamp((Math.min(away[i], away[j]) - 0.6) / 0.4, 0, 1)
          if (a <= 0) continue
          const path = a >= 1 ? settled : new Path2D()
          side(path, x, y, s, k, 0.2)
          if (path === settled) continue
          ctx.globalAlpha = strength * a
          ctx.stroke(path)
        }
      }
    ctx.globalAlpha = strength
    ctx.stroke(settled)
    ctx.globalAlpha = 1
  }

  private numbers(now: number, g: Game, seen: Seen, X: (x: number) => number, Y: (y: number) => number) {
    const { ctx, pal, away, camera: { s } } = this
    const { x0, y0, x1, y1, at } = seen
    // Small dots where four open cells meet: enough to count by, without a grid.
    if (this.hex) this.hexLines(seen)
    else if (this.gridLines) this.grid(g, seen, X, Y)
    else if (s > 14) {
      ctx.fillStyle = css(pal.fg)
      const r = Math.max(0.7, s * 0.022)
      for (let y = y0; y <= y1; y++)
        for (let x = x0; x <= x1; x++) {
          const four = [at(x, y), at(x - 1, y), at(x, y - 1), at(x - 1, y - 1)]
          if (four.some((i) => i < 0 || !this.openAt[i] || g.hole?.[i])) continue
          const a = Math.min(...four.map((i) => away[i]))
          if (a < 0.6) continue
          ctx.globalAlpha = (a - 0.6) * 0.5
          ctx.fillRect(this.camera.x + x * s - r, this.camera.y + y * s - r, r * 2, r * 2)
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
    const speaks = new Set(this.hint?.data.sources)
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y)
        if (i < 0) continue
        const n = g.adj[i]
        const t = away[i]
        if (!n || !this.openAt[i] || t < 0.5) continue
        const e = clamp((t - 0.5) / 0.5, 0, 1)
        const won = this.wave(now, i)
        const hop = Math.sin(Math.PI * won)
        const k = (e < 1 ? lerp(0.35, 1, outBack(e)) : 1) * (1 + 0.32 * hop)
        ctx.globalAlpha = clamp(e * 1.5, 0, 1) * Math.min(this.dimDone ? lerp(1, 0.36, clamp(this.dim.x[i], 0, 1) * (1 - hop)) : 1, speaks.has(i) ? 1 : lerp(1, 0.4, this.hush.x))
        ctx.fillStyle = hop > 0 ? css(mix(inks[n - 1], pal.tile, hop)) : inkCss[n - 1]
        const c = this.screen({ u: x, v: y })
        ctx.setTransform(m.a * base * k, 0, 0, m.d * base * k, m.e + m.a * c.x, m.f + m.d * c.y)
        ctx.fillText(DIGITS[n], digits[n].dx, digits[n].dy)
      }
    ctx.restore()
    ctx.globalAlpha = 1
  }

  /** 1 while the mines of a lost board show, falling to 0 when they are taken away again. */
  private blastLeft() {
    return this.blast?.undo ? 1 - clamp((this.now - this.blast.undo) / 220, 0, 1) : 1
  }

  private mines(now: number, g: Game, { x0, y0, x1, y1, at }: Seen) {
    const { ctx, pal, camera: { s } } = this
    const { at: since, origin, from } = this.blast!
    const left = this.blastLeft()
    if (left <= 0) {
      this.blast = null
      this.mineAt.fill(0)
      return
    }
    const { x: px, y: py } = this.screen(from)
    const ring = clamp((now - since) / 800, 0, 1)
    if (ring < 1 && !this.calm) {
      ctx.strokeStyle = css(pal.danger, (1 - ring) * 0.6)
      ctx.lineWidth = s * 0.36 * (1 - ring)
      ctx.beginPath()
      ctx.arc(px, py, s * (0.4 + outCubic(ring) * 6), 0, TAU)
      ctx.stroke()
    }
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const i = at(x, y)
        const t = i >= 0 && this.mineAt[i] ? clamp((now - this.mineAt[i]) / 380, 0, 1) : 0
        if (t <= 0) continue
        const flagged = g.state[i] === FLAG
        const k = outBack(t) * left
        const { x: cx, y: cy } = this.screen({ u: x, v: y })
        if (i === origin) {
          ctx.fillStyle = css(pal.danger, left)
          ctx.beginPath()
          this.tile(ctx, { u: x, v: y }, s * (1 - 2 * INSET) * lerp(0.7, 1, k), s * this.inner)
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
    ctx.globalAlpha = this.prompt * (this.stage ? clamp((this.stage.time - 260) / 260, 0, 1) : 1)
    ctx.fillStyle = css(pal.onTile)
    ctx.font = `650 20px ${FONT}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    // On a board that repeats, the words stay in the middle of the bright area.
    const { x, y } = this.camera.wrap.x ? this.camera.view() : this.widest(g)
    ctx.fillText('Dig anywhere', ox + x * s, oy + y * s)
    ctx.globalAlpha = 1
  }

  /** The middle of a row that is wide enough for the prompt, as close to the centre of the board as possible. */
  private widest(g: Game) {
    const mid = { x: this.camera.w / 2, y: this.camera.h / 2 }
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

  /** Taps of a game that is being watched, and answers that a puzzle did not accept. */
  private answers(now: number, seen: Seen) {
    const { ctx, pal, camera: { s } } = this
    if (this.ping) {
      const t = clamp((now - this.ping.at) / 460, 0, 1)
      ctx.globalAlpha = (1 - t) * 0.9
      ctx.strokeStyle = css(pal.fg)
      ctx.lineWidth = Math.max(2, s * 0.08) * (1 - 0.5 * t)
      for (const p of this.copies(seen, [this.ping.i])) {
        ctx.beginPath()
        this.tile(ctx, p, s * (this.calm ? 1 : lerp(0.75, 1.5, outCubic(t))), s * lerp(this.round, 0.5, t))
        ctx.stroke()
      }
      if (t >= 1) this.ping = null
    }
    if (this.refusal) {
      const t = clamp((now - this.refusal.at) / 380, 0, 1)
      const shift = this.calm ? 0 : Math.sin(t * TAU * 2.5) * (1 - t) * 0.1
      ctx.globalAlpha = clamp((1 - t) * 5, 0, 1)
      ctx.fillStyle = css(mix(pal.tile, pal.danger, 0.75 * (1 - t * t)))
      for (const { u, v } of this.copies(seen, [this.refusal.i])) {
        const c = this.screen({ u, v })
        ctx.save()
        ctx.translate(shift * s, 0)
        ctx.beginPath()
        if (this.hex) hexagon(ctx, c.x, c.y, s * 0.84, s * this.inner)
        else this.tile(ctx, { u, v }, s * 0.84, s * this.inner)
        ctx.fill()
        ctx.restore()
      }
      if (t >= 1) this.refusal = null
    }
    ctx.globalAlpha = 1
  }

  private hintMarks(now: number, seen: Seen) {
    const { ctx, pal, camera: { x: ox, y: oy, s } } = this
    const { data, stage, at, gone, next, box: [l, t, r, b] } = this.hint!
    const age = now - at
    const show = outCubic(clamp(age / 320, 0, 1)) * (gone ? 1 - clamp((now - gone) / 150, 0, 1) : 1)
    const beat = this.calm ? 0.5 : 0.5 + 0.5 * Math.sin(age / 260)
    const box = (p: Place, grow: number) => {
      ctx.beginPath()
      this.tile(ctx, p, s * grow, s * this.round)
    }
    if (stage === 1) {
      // The frame stays on the board and leaves a cell of space, so it never cuts through a number that matters.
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
    for (const p of this.copies(seen, data.sources)) {
      box(p, lerp(1.3, 0.84, show))
      ctx.fillStyle = css(pal.fg, 0.14)
      ctx.fill()
      ctx.stroke()
    }
    if (stage >= 3) {
      const mark = (cells: number[], as: 'safe' | 'mine' | 'wrong', strength = 1) => {
        // Marks of the step before are already there, so they only step back.
        const stays = next && strength < 1
        const safe = as === 'safe'
        ctx.globalAlpha = stays ? lerp(1, strength, show) * (gone ? show : 1) : show * strength
        for (const p of this.copies(seen, cells)) {
          const { x: cx, y: cy } = this.screen(p)
          box(p, lerp(stays ? 0.84 : 1.4, 0.8 + beat * 0.08, show))
          ctx.fillStyle = css(safe ? pal.fg : as === 'mine' ? pal.danger : pal.bg)
          ctx.fill()
          if (as === 'mine') {
            // Red like a mine that went off, with the tile still around it: a covered cell.
            ctx.save()
            ctx.translate(cx, cy)
            ctx.scale(s * 0.86, s * 0.86)
            ctx.fillStyle = css(pal.dark ? pal.bg : [255, 255, 255])
            this.mark(this.marks.mine, 27)
            ctx.restore()
            if (p.i !== this.game!.exploded) continue
            // The one that was dug.
            box(p, lerp(1.4, 1.02, show))
            ctx.lineWidth = Math.max(2, s * 0.06)
            ctx.strokeStyle = css(pal.fg)
            ctx.stroke()
            continue
          }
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
      // What was settled before stays in sight, but steps back.
      mark(data.known?.safe ?? [], 'safe', 0.5)
      mark(data.known?.mines ?? [], 'mine', 0.6)
      mark(data.safe, 'safe')
      mark(data.mines, 'mine')
      mark(data.wrong, 'wrong')
      // Where the game was lost, also when this explanation is about another place.
      const { exploded } = this.game!
      if (exploded !== null && ![...data.mines, ...(data.known?.mines ?? [])].includes(exploded)) {
        ctx.globalAlpha = show
        ctx.lineWidth = Math.max(2, s * 0.07)
        ctx.strokeStyle = css(pal.danger)
        for (const p of this.copies(seen, [exploded])) {
          box(p, 0.8)
          ctx.stroke()
        }
      }
    }
    ctx.globalAlpha = 1
  }
}
