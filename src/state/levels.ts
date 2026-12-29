import type { Config } from '../core/game'
import type { Challenge } from '../core/generate'

export type LevelId = 'easy' | 'medium' | 'hard' | 'extreme' | 'custom' | 'shared'
export interface Level extends Config { id: LevelId; name: string; challenge: Challenge }

/** Sizes are given for a tall screen. Wide screens get them turned. */
export const LEVELS: Level[] = [
  { id: 'easy', name: 'Easy', w: 9, h: 9, mines: 10, challenge: 'gentle' },
  { id: 'medium', name: 'Medium', w: 16, h: 16, mines: 40, challenge: 'any' },
  { id: 'hard', name: 'Hard', w: 16, h: 30, mines: 99, challenge: 'tricky' },
  { id: 'extreme', name: 'Extreme', w: 24, h: 40, mines: 200, challenge: 'tricky' },
  { id: 'custom', name: 'Custom', w: 12, h: 20, mines: 40, challenge: 'any' },
]

export const maxMines = (w: number, h: number) => Math.floor(w * h * 0.3)
