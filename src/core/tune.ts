import type { Change } from './game'

/** One sound at one moment, in milliseconds from now. `rate` changes its pitch: 2 is an octave higher. */
export interface Cue { voice: Voice; at: number; rate: number; gain: number }
export type Voice = keyof typeof VOICES

/** How long the opening wave takes to reach a cell. The board and the notes both follow it. */
export const ripple = (dist: number) => 32 * dist ** 0.92

// Five notes that sound good in any order and on top of each other, because every game plays its own tune.
const SCALE = [0, 2, 4, 7, 9]
const rate = (degree: number) => 2 ** (Math.floor(degree / 5) + SCALE[degree % 5] / 12)
const note = (degree: number, at: number, gain: number, voice: Voice = 'wood'): Cue => ({ voice, at, rate: rate(degree), gain })

/** Notes closer together than this sound like one blur, and higher or more notes than these like a toy. */
const GAP = 50, MOST = 8

/** What a move sounds like. `start` is when the flags of a won board begin to rise. */
export function tune(c: Change, adj: ArrayLike<number>, won: boolean, start = 420): Cue[] {
  if (c.exploded !== null) return [{ voice: 'boom', at: 0, rate: 1, gain: 0.74 }]
  const out: Cue[] = []
  // A single cell plays its number: the higher the number, the higher the note.
  if (c.opened.length === 1) {
    const n = adj[c.opened[0].i]
    out.push(note(n, 0, n < 4 ? 0.6 : 0.52))
  } else {
    // An open area climbs. The notes cover the whole wave: quick at first, then slower and slower.
    const times = c.opened.map((o) => ripple(o.dist)).sort((a, b) => a - b)
    const all = times[times.length - 1]
    let next = 0, k = 0
    for (const at of times) {
      if (at < next || k === MOST) continue
      out.push(note(++k, at, 0.6 * 0.88 ** k))
      next = at + Math.max(GAP, all * (0.06 + 0.02 * k))
    }
  }
  c.flagged.slice(0, 6).forEach((_, k) => out.push({ voice: 'flag', at: k * GAP, rate: 1 + k * 0.05, gain: 0.45 }))
  if (c.unflagged.length) out.push({ voice: 'lift', at: 0, rate: 1, gain: 0.42 })
  if (won) {
    ;[3, 5, 7].forEach((d, k) => out.push(note(d, start + k * 105, 0.44)))
    ;[0, 3, 5, 7].forEach((d, k) => out.push(note(d, start + 330 + k * 24, 0.34, 'bell')))
  }
  return out
}

export const RIGHT: Cue[] = [note(5, 150, 0.35, 'bell'), note(8, 260, 0.35, 'bell')]
export const HINT: Cue[] = [note(5, 0, 0.28, 'bell'), note(7, 120, 0.28, 'bell')]
export const NO: Cue[] = [{ voice: 'no', at: 0, rate: 1, gain: 0.55 }, { voice: 'no', at: 85, rate: 0.89, gain: 0.44 }]
/** Played when the sound is switched on. */
export const HELLO: Cue[] = [1, 3, 5].map((d, k) => note(d, k * 70, 0.46 - k * 0.04))

// ---------- how each voice is made ----------

export const RATE = 44100
/** The lowest note of the scale, a D. Small phone speakers play little below it. */
const BASE = 293.66

const TAU = Math.PI * 2
/** Fills a sound, sample by sample, with a soft start and a soft end so it never clicks. */
function render(seconds: number, attack: number, smooth: number, wave: (t: number, noise: number) => number) {
  const out = new Float32Array(Math.round(seconds * RATE))
  let seed = 1, soft = 0, top = 0
  for (let i = 0; i < out.length; i++) {
    const t = i / RATE
    seed = Math.imul(seed, 1664525) + 1013904223 | 0
    // Bare noise hisses. Smoothed, it sounds like touching something.
    soft += (seed / 2 ** 31 - soft) * smooth
    out[i] = wave(t, soft) * Math.min(1, t / attack) * Math.min(1, (seconds - t) / 0.04)
    top = Math.max(top, Math.abs(out[i]))
  }
  return out.map((v) => v / top)
}
const ring = (t: number, f: number, parts: [times: number, gain: number, fade: number][]) =>
  parts.reduce((sum, [times, gain, fade]) => sum + gain * Math.exp(-t / fade) * Math.sin(TAU * f * times * t), 0)
/** A tone that slides from one pitch to another. */
const slide = (t: number, from: number, to: number, fade: number) => Math.sin(TAU * (to * t + (from - to) * fade * (1 - Math.exp(-t / fade))))

export const VOICES = {
  /** A felt mallet on a wooden bar. Dry, because it is heard hundreds of times. */
  wood: () => render(0.7, 0.002, 0.18, (t, n) => ring(t, BASE, [[1, 1, 0.115], [2, 0.16, 0.06], [3.93, 0.17, 0.04], [9.2, 0.03, 0.012]]) + n * 0.65 * Math.exp(-t / 0.004)),
  bell: () => render(2, 0.012, 0.2, (t) => ring(t, BASE, [[1, 1, 0.5], [2, 0.34, 0.36], [3.01, 0.08, 0.22], [4.1, 0.03, 0.1]])),
  /** A pin pushed into wood, and the same pin coming out. */
  flag: () => render(0.2, 0.002, 0.3, (t, n) => slide(t, 520, 585, 0.01) * Math.exp(-t / 0.024) + 0.16 * slide(t, 1300, 1460, 0.01) * Math.exp(-t / 0.009) + n * 0.85 * Math.exp(-t / 0.004)),
  lift: () => render(0.2, 0.002, 0.25, (t, n) => slide(t, 520, 430, 0.012) * Math.exp(-t / 0.02) + n * 0.5 * Math.exp(-t / 0.004)),
  /** A knock on something that stays shut. */
  no: () => render(0.25, 0.002, 0.18, (t, n) => (slide(t, 255, 220, 0.018) + 0.25 * slide(t, 510, 440, 0.018)) * Math.exp(-t / 0.036) + n * 0.4 * Math.exp(-t / 0.006)),
  /** A muffled drum. The upper tones are what a phone can play of it. */
  boom: () => render(1, 0.003, 0.12, (t, n) => Math.tanh(0.9 * (slide(t, 175, 104, 0.05) * Math.exp(-t / 0.18) + 0.75 * slide(t, 350, 208, 0.05) * Math.exp(-t / 0.16) + 0.5 * slide(t, 495, 293, 0.05) * Math.exp(-t / 0.1))) + n * 0.6 * Math.exp(-t / 0.032)),
}
