import type { Renderer } from './renderer'

const HOLD_MS = 260
const SLOP = 10

export interface InputHandlers {
  tap(i: number): void
  /** Long press or right click. */
  alt(i: number): void
  /** Cells that should sink while this one is held. */
  sinks(i: number): number[]
  active(): boolean
}

/** Turns touch, pen, mouse and wheel into taps, long presses, pans and zooms. */
export function attachInput(canvas: HTMLCanvasElement, r: Renderer, on: InputHandlers): () => void {
  const points = new Map<number, { x: number; y: number }>()
  let press: { i: number; x: number; y: number; timer: number } | null = null
  let start: { x: number; y: number } | null = null
  let panning = false
  let pinch: { d: number; x: number; y: number } | null = null
  let trail: { t: number; x: number; y: number }[] = []
  const cam = r.camera

  const cancelPress = () => {
    if (press) clearTimeout(press.timer)
    press = null
    r.hold([])
  }
  const measure = () => {
    const [a, b] = [...points.values()]
    return { d: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)), x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
  }

  const down = (e: PointerEvent) => {
    if (!on.active()) return
    e.preventDefault()
    const p = { x: e.clientX, y: e.clientY }
    if (e.pointerType === 'mouse' && e.button === 2) {
      const i = r.cellAt(p.x, p.y)
      if (i !== null) on.alt(i)
      return
    }
    if (e.button > 1) return
    canvas.setPointerCapture(e.pointerId)
    points.set(e.pointerId, p)
    r.cursor = null
    cam.stop()
    cam.held = true
    if (points.size === 2) {
      cancelPress()
      panning = true
      pinch = measure()
      return
    }
    if (points.size > 2) return
    start = p
    panning = e.button === 1
    trail = []
    const i = r.cellAt(p.x, p.y)
    if (i === null || panning) return
    r.hold(on.sinks(i))
    press = {
      i, ...p,
      timer: window.setTimeout(() => {
        press = null
        start = null
        r.hold([])
        on.alt(i)
      }, HOLD_MS),
    }
  }

  const move = (e: PointerEvent) => {
    const p = points.get(e.pointerId)
    if (!p) {
      if (e.pointerType === 'mouse') r.point(on.active() ? r.cellAt(e.clientX, e.clientY) : null)
      return
    }
    const dx = e.clientX - p.x
    const dy = e.clientY - p.y
    if (pinch && points.size >= 2) {
      points.set(e.pointerId, { x: e.clientX, y: e.clientY })
      const m = measure()
      cam.drag(m.x - pinch.x, m.y - pinch.y)
      cam.zoomAt(m.x, m.y, cam.s * (m.d / pinch.d))
      pinch = m
      r.wake()
      return
    }
    if (!panning) {
      if (!start || Math.hypot(e.clientX - start.x, e.clientY - start.y) < SLOP) return
      panning = true
      cancelPress()
      r.point(null)
      // Start from here, so the board does not jump by the slop distance.
      points.set(e.pointerId, { x: e.clientX, y: e.clientY })
      return
    }
    points.set(e.pointerId, { x: e.clientX, y: e.clientY })
    cam.drag(dx, dy)
    trail.push({ t: e.timeStamp, x: e.clientX, y: e.clientY })
    if (trail.length > 12) trail.shift()
    r.wake()
  }

  const up = (e: PointerEvent) => {
    if (!points.delete(e.pointerId)) return
    if (points.size) {
      // One finger left after a pinch: carry on panning with it.
      pinch = points.size >= 2 ? measure() : null
      trail = []
      return
    }
    cam.held = false
    pinch = null
    const recent = trail.filter((t) => e.timeStamp - t.t < 90)
    if (panning && recent.length > 1) {
      const a = recent[0]
      const b = recent[recent.length - 1]
      const dt = Math.max(8, b.t - a.t) / 1000
      cam.vx = (b.x - a.x) / dt
      cam.vy = (b.y - a.y) / dt
    }
    const tapped = press
    cancelPress()
    panning = false
    start = null
    r.wake()
    if (tapped && e.type === 'pointerup' && on.active()) on.tap(tapped.i)
  }

  const leave = () => r.point(null)
  // A wheel with notches zooms, like a map. A trackpad pans, and pinching it zooms.
  let notched = false
  let lastWheel = 0
  const wheel = (e: WheelEvent) => {
    e.preventDefault()
    if (!on.active()) return
    const unit = e.deltaMode === 1 ? 32 : 1
    if (e.timeStamp - lastWheel > 250) {
      const raw = Math.abs((e as WheelEvent & { wheelDeltaY?: number }).wheelDeltaY ?? 0)
      notched = !e.deltaX && (e.deltaMode === 1 || (raw >= 120 && raw % 120 === 0))
    }
    lastWheel = e.timeStamp
    if (e.ctrlKey || e.metaKey) cam.smoothZoom(e.clientX, e.clientY, Math.exp(-e.deltaY * unit * 0.008))
    else if (notched && !e.shiftKey) cam.smoothZoom(e.clientX, e.clientY, e.deltaY > 0 ? 1 / 1.18 : 1.18)
    else if (e.shiftKey && !e.deltaX) cam.scroll(e.deltaY * unit, 0)
    else cam.scroll(e.deltaX * unit, e.deltaY * unit)
    r.wake()
  }
  const stop = (e: Event) => e.preventDefault()

  const events: [string, (e: never) => void][] = [
    ['pointerdown', down], ['pointermove', move], ['pointerup', up], ['pointercancel', up],
    ['pointerleave', leave], ['wheel', wheel], ['contextmenu', stop], ['gesturestart', stop],
    ['touchstart', stop],
  ]
  for (const [name, fn] of events) canvas.addEventListener(name, fn as EventListener, { passive: false })
  return () => {
    cancelPress()
    for (const [name, fn] of events) canvas.removeEventListener(name, fn as EventListener)
  }
}
