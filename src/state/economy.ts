import type { Config } from '../core/game'
import { LEVELS, type LevelId } from './levels'

/** All amounts are whole tenths of a hint, so sums never pick up rounding errors. */
export const STARTING_HINTS = 30
const PAY: Record<Exclude<LevelId, 'custom' | 'shared'>, number> = { easy: 1, medium: 10, hard: 30, extreme: 60, irregular: 5, hex: 5, torus: 8, mobius: 10, daily: 10 }
/** Price of each step: where to look, why, the answer. */
const PRICES = [0, 2, 3, 5]

export function reward(level: LevelId, size: Config): number {
  if (level === 'shared') return 0
  if (level !== 'custom') return PAY[level]
  const cells = size.w * size.h
  let pay = 0
  for (const l of LEVELS)
    if (l.id !== 'custom' && l.id !== 'shared' && !l.grid && l.mines && cells >= l.w * l.h && size.mines / cells >= l.mines / (l.w * l.h)) pay = Math.max(pay, PAY[l.id])
  return pay
}

/** Cost of going from one hint step to a later one. */
export const price = (from: number, to: number) => PRICES.slice(from + 1, to + 1).reduce((a, b) => a + b, 0)

export const amount = (tenths: number) => String(Math.round(tenths) / 10)
export const hints = (tenths: number) => `${amount(tenths)} ${tenths === 10 ? 'hint' : 'hints'}`

/** Where to earn when you run out: one step easier than what you are stuck on. */
export function earnAt(level: LevelId): LevelId | null {
  if (level === 'easy') return null
  return level === 'medium' ? 'easy' : 'medium'
}
