import type { Game } from '../core/game'
import { findPuzzle, makePuzzle, TOPICS } from '../core/puzzle'
import type { Practice } from './store'

/** Which puzzle: the topic and its number. New puzzles without a number come once all are solved. */
export interface Step { topic: number; n: number | null }

const total = TOPICS.reduce((a, t) => a + t.seeds.length, 0)
const bits = (n: number) => { let c = 0; for (; n; n >>= 1) c += n & 1; return c }

/** Solved puzzles are kept as one bit each, so skipping one never loses its place. */
export const isSolved = (p: Practice, { topic, n }: Step) => n !== null && (((p[TOPICS[topic].id] ?? 0) >> n) & 1) === 1
export const solve = (p: Practice, { topic, n }: Step): Practice =>
  n === null ? p : { ...p, [TOPICS[topic].id]: (p[TOPICS[topic].id] ?? 0) | (1 << n) }
export const score = (p: Practice) => ({ done: TOPICS.reduce((a, t) => a + bits((p[t.id] ?? 0) & ((1 << t.seeds.length) - 1)), 0), total })

/** The next puzzle that is not solved yet, after `from`. */
export function next(p: Practice, from: Step | null): Step {
  const all = TOPICS.flatMap((t, topic) => t.seeds.map((_, n) => ({ topic, n })))
  const at = from ? all.findIndex((s) => s.topic === from.topic && s.n === from.n) : -1
  for (let k = 1; k <= all.length; k++) {
    const s = all[(at + k) % all.length]
    if (!isSolved(p, s)) return s
  }
  return { topic: Math.floor(Math.random() * TOPICS.length), n: null }
}

export function open({ topic, n }: Step): Game {
  const t = TOPICS[topic]
  const g = n === null ? findPuzzle(t.id, crypto.getRandomValues(new Uint32Array(1))[0], 1500) : makePuzzle(t.id, t.seeds[n])
  return g ?? makePuzzle(TOPICS[0].id, TOPICS[0].seeds[0])!
}
