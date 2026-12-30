import type { Config } from '../core/game'
import type { Challenge } from '../core/generate'
import { makeShape } from '../core/shape'

export type LevelId = 'easy' | 'medium' | 'hard' | 'extreme' | 'irregular' | 'hex' | 'torus' | 'mobius' | 'daily' | 'custom' | 'shared'
export interface Level extends Config { id: LevelId; name: string; challenge: Challenge }

/** Sizes are given for a tall screen. Wide screens get them turned. */
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', w: 9, h: 9, mines: 10, challenge: 'gentle' },
  { id: 'medium', name: 'Medium', w: 16, h: 16, mines: 40, challenge: 'any' },
  { id: 'hard', name: 'Hard', w: 16, h: 30, mines: 99, challenge: 'tricky' },
  { id: 'extreme', name: 'Extreme', w: 24, h: 40, mines: 200, challenge: 'tricky' },
  // The mines of these two depend on the shape. They are narrow, so a phone shows the whole shape at once.
  { id: 'irregular', name: 'Irregular', w: 11, h: 15, mines: 0, challenge: 'any' },
  { id: 'hex', name: 'Hexagons', w: 10, h: 14, mines: 28, challenge: 'any', grid: 'hex' },
  { id: 'torus', name: 'Endless', w: 9, h: 13, mines: 22, challenge: 'any', grid: 'torus' },
  { id: 'mobius', name: 'Möbius', w: 9, h: 13, mines: 22, challenge: 'any', grid: 'mobius' },
  { id: 'daily', name: 'Daily', w: 11, h: 15, mines: 0, challenge: 'any' },
  { id: 'custom', name: 'Custom', w: 12, h: 20, mines: 40, challenge: 'any' },
]

/** These share one card on the menu. */
export const UNUSUAL: LevelId[] = ['irregular', 'hex', 'torus', 'mobius']

export const maxMines = (w: number, h: number) => Math.floor(w * h * 0.3)

const DENSITY = 0.165
/** Gives a level the shape that belongs to a seed. Shapes always stand upright: a cat on its side is no cat. */
export function shaped(l: Level, seed: number): Level {
  const s = makeShape(seed, l.w, l.h)
  return { ...l, hole: s.hole, shape: s.name, mines: Math.round(s.cells * DENSITY) }
}

/** The local date, such as 2026-12-30. Everyone with the same date gets the same daily board. */
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
export const daySeed = (day: string) => Math.imul(Number(day.replaceAll('-', '')), 0x9e3779b1) >>> 0
export const dayBefore = (day: string) => {
  const [y, m, d] = day.split('-').map(Number)
  return today(new Date(y, m - 1, d - 1))
}
