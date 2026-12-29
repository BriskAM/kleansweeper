import type { Config } from '../core/game'
import type { Challenge } from '../core/generate'
import { makeShape, turn } from '../core/shape'

export type LevelId = 'easy' | 'medium' | 'hard' | 'extreme' | 'irregular' | 'daily' | 'custom' | 'shared'
export interface Level extends Config { id: LevelId; name: string; challenge: Challenge }

/** Sizes are given for a tall screen. Wide screens get them turned. */
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', w: 9, h: 9, mines: 10, challenge: 'gentle' },
  { id: 'medium', name: 'Medium', w: 16, h: 16, mines: 40, challenge: 'any' },
  { id: 'hard', name: 'Hard', w: 16, h: 30, mines: 99, challenge: 'tricky' },
  { id: 'extreme', name: 'Extreme', w: 24, h: 40, mines: 200, challenge: 'tricky' },
  // The mines of these two depend on the shape. They are narrow, so a phone shows the whole shape at once.
  // The daily board never turns, so it is the same on every screen.
  { id: 'irregular', name: 'Irregular', w: 11, h: 15, mines: 0, challenge: 'any' },
  { id: 'daily', name: 'Daily', w: 11, h: 15, mines: 0, challenge: 'any' },
  { id: 'custom', name: 'Custom', w: 12, h: 20, mines: 40, challenge: 'any' },
]

export const maxMines = (w: number, h: number) => Math.floor(w * h * 0.3)

const DENSITY = 0.165
/** Gives a level the shape that belongs to a seed. */
export function shaped(l: Level, seed: number, wide = false): Level {
  const s = makeShape(seed, l.w, l.h)
  const size = wide ? { w: l.h, h: l.w, hole: turn(s.hole, l.w, l.h) } : { w: l.w, h: l.h, hole: s.hole }
  return { ...l, ...size, shape: s.name, mines: Math.round(s.cells * DENSITY) }
}

/** The local date, such as 2026-12-30. Everyone with the same date gets the same daily board. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const daySeed = (day: string) => Math.imul(Number(day.replaceAll('-', '')), 0x9e3779b1) >>> 0
export const dayBefore = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return today(new Date(y, m - 1, d - 1))
}
