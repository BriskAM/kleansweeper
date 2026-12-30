import { RATE, VOICES, type Cue, type Voice } from '../core/tune'

/** The path every sound takes: a little room around it, and a brake for when many play at once. */
export function room(ctx: BaseAudioContext): AudioNode {
  const into = ctx.createGain()
  // Browsers add volume after the brake. This leaves space for the loudest moment, a win.
  into.gain.value = 0.7
  const brake = ctx.createDynamicsCompressor()
  brake.threshold.value = -14
  brake.ratio.value = 6
  const echo = ctx.createConvolver()
  const wet = ctx.createGain()
  wet.gain.value = 0.14
  const walls = ctx.createBuffer(2, ctx.sampleRate * 0.7, ctx.sampleRate)
  for (const side of [0, 1]) {
    const d = walls.getChannelData(side)
    let soft = 0
    for (let i = 0; i < d.length; i++) d[i] = (soft += (Math.random() * 2 - 1 - soft) * 0.3) * Math.exp(-i / ctx.sampleRate / 0.13)
  }
  echo.buffer = walls
  into.connect(brake)
  into.connect(echo).connect(wet).connect(brake)
  brake.connect(ctx.destination)
  return into
}

const made: Partial<Record<Voice, AudioBuffer>> = {}
function voice(ctx: BaseAudioContext, name: Voice) {
  if (made[name]) return made[name]
  const data = VOICES[name]()
  const b = ctx.createBuffer(1, data.length, RATE)
  b.copyToChannel(data, 0)
  return (made[name] = b)
}

export function put(ctx: BaseAudioContext, out: AudioNode, cues: Cue[]) {
  for (const c of cues) {
    const s = ctx.createBufferSource()
    const g = ctx.createGain()
    s.buffer = voice(ctx, c.voice)
    // No two taps on wood are quite the same.
    s.playbackRate.value = c.rate * (1 + (Math.random() - 0.5) * 0.008)
    g.gain.value = c.gain * (0.92 + Math.random() * 0.16)
    s.connect(g).connect(out)
    s.start(ctx.currentTime + c.at / 1000)
  }
}

let on = false
let ctx: AudioContext | null = null
let out: AudioNode
let idle = 0

/** Browsers only allow sound after a touch or a key, so this runs on each of them. It costs nothing when awake. */
function wake() {
  if (!on || document.hidden || navigator.userActivation?.hasBeenActive === false) return
  if (!ctx) {
    // On iPhone: play along with music that is already on, and follow the silent switch.
    const session = (navigator as { audioSession?: { type: string } }).audioSession
    if (session) session.type = 'ambient'
    ctx = new AudioContext({ latencyHint: 'interactive' })
    out = room(ctx)
    // One at a time, so making them never holds up a frame.
    Object.keys(VOICES).forEach((v, k) => setTimeout(() => voice(ctx!, v as Voice), 40 * k))
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {})
  // A sleeping sound system uses no battery. The next touch wakes it before the finger is up again.
  clearTimeout(idle)
  idle = window.setTimeout(rest, 20000)
}
const rest = () => void ctx?.suspend().catch(() => {})

/** `patience` is how late the sound may be, in milliseconds. After a move, a late sound is worse than none. */
export function play(cues: Cue[], patience = 180) {
  if (!on || !cues.length) return
  wake()
  if (!ctx) return
  if (ctx.state === 'running') return put(ctx, out, cues)
  const asked = performance.now()
  ctx.resume().then(() => performance.now() - asked < patience && put(ctx!, out, cues), () => {})
}

export function setSound(v: boolean) {
  on = v
  if (!v) rest()
}

export function listen() {
  const events = ['pointerdown', 'pointerup', 'touchend', 'keydown'] as const
  const hide = () => document.hidden && rest()
  for (const e of events) addEventListener(e, wake, { capture: true, passive: true })
  document.addEventListener('visibilitychange', hide)
  return () => {
    for (const e of events) removeEventListener(e, wake, { capture: true })
    document.removeEventListener('visibilitychange', hide)
    rest()
  }
}
