export const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v)
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t
export const outCubic = (t: number) => 1 - (1 - t) ** 3
export const inCubic = (t: number) => t * t * t
export const inOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2)
/** For the camera: a soft start, the most speed early, and a long landing. No sudden change of force at either end. */
export const glide = (t: number) => {
  const u = 1 - (1 - t) ** 1.7
  return u * u * u * (u * (u * 6 - 15) + 10)
}
export const outBack = (t: number) => 1 + 2.4 * (t - 1) ** 3 + 1.4 * (t - 1) ** 2

/** One spring per cell. Only the moving ones cost anything. */
export class Springs {
  readonly x: Float32Array
  private readonly v: Float32Array
  private readonly to: Float32Array
  private readonly live = new Set<number>()

  constructor(size: number, private readonly k: number, private readonly c: number) {
    this.x = new Float32Array(size)
    this.v = new Float32Array(size)
    this.to = new Float32Array(size)
  }

  get moving() {
    return this.live.size > 0
  }

  go(i: number, to: number) {
    if (this.to[i] === to && !this.live.has(i) && this.x[i] === to) return
    this.to[i] = to
    this.live.add(i)
  }

  jump(i: number, to: number) {
    this.x[i] = this.to[i] = to
    this.v[i] = 0
    this.live.delete(i)
  }

  step(dt: number) {
    const n = Math.max(1, Math.ceil(dt / 0.008))
    const h = dt / n
    for (const i of this.live) {
      let x = this.x[i]
      let v = this.v[i]
      const to = this.to[i]
      for (let s = 0; s < n; s++) {
        v += (-this.k * (x - to) - this.c * v) * h
        x += v * h
      }
      if (Math.abs(x - to) < 0.002 && Math.abs(v) < 0.02) this.jump(i, to)
      else {
        this.x[i] = x
        this.v[i] = v
      }
    }
  }
}
