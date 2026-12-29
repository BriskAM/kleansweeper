import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Config, Snapshot } from '../core/game'
import type { LevelId } from './levels'

export type Mode = 'fair' | 'classic'

export interface Settings {
  theme: string
  level: LevelId
  mode: Mode
  custom: Config
  autoFlag: boolean
  dimDone: boolean
  haptics: boolean
  calm: boolean
}

export interface SavedGame {
  board: Snapshot
  level: LevelId
  mode: Mode
  seconds: number
  hints: number
  /** Replaying a known board does not count towards stats. */
  replay: boolean
  /** The first dig. A replay starts from it again. */
  first: number
}

export interface Record_ {
  played: number
  won: number
  streak: number
  bestStreak: number
  best: number | null
  total: number
}

export const emptyRecord = (): Record_ => ({ played: 0, won: 0, streak: 0, bestStreak: 0, best: null, total: 0 })
export type Records = Record<string, Record_>

const DEFAULTS: Settings = {
  theme: 'ember', level: 'easy', mode: 'fair', custom: { w: 12, h: 20, mines: 40 },
  autoFlag: true, dimDone: true, haptics: true, calm: false,
}
const KEY = 'kleansweeper.settings'

/** Settings are small and needed before the first frame, so they live in localStorage. */
export function loadSettings(): Settings {
  try {
    return { ...DEFAULTS, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') }
  } catch {
    return { ...DEFAULTS }
  }
}
export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(KEY, JSON.stringify(s))
  } catch {
    // Private windows can refuse storage. The game still works.
  }
}

interface Schema extends DBSchema {
  kv: { key: string; value: SavedGame | Records }
}
let db: Promise<IDBPDatabase<Schema>> | null = null
const open = () => (db ??= openDB<Schema>('kleansweeper', 1, { upgrade: (d) => void d.createObjectStore('kv') }))

async function quietly<T>(run: (d: IDBPDatabase<Schema>) => Promise<T>): Promise<T | undefined> {
  try {
    return await run(await open())
  } catch (e) {
    console.warn('Could not use saved progress', e)
    return undefined
  }
}

export const loadGame = () => quietly((d) => d.get('kv', 'game') as Promise<SavedGame | undefined>)
export const saveGame = (g: SavedGame) => quietly((d) => d.put('kv', g, 'game'))
export const dropGame = () => quietly((d) => d.delete('kv', 'game'))
export const loadRecords = async () => ((await quietly((d) => d.get('kv', 'records'))) as Records | undefined) ?? {}
export const saveRecords = (r: Records) => quietly((d) => d.put('kv', r, 'records'))

export function exportProgress(settings: Settings, records: Records) {
  const file = new Blob([JSON.stringify({ app: 'kleansweeper', version: 1, settings, records }, null, 2)], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'kleansweeper-progress.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** Reads an exported file. Throws when it is not one of ours, so bad data never replaces good data. */
export function parseProgress(text: string): Records {
  const data = JSON.parse(text)
  if (data?.app !== 'kleansweeper' || typeof data.records !== 'object' || !data.records) throw new Error('Not a progress file')
  const out: Records = {}
  for (const [key, r] of Object.entries(data.records as Records)) {
    if (![r.played, r.won, r.streak, r.bestStreak, r.total].every(count) || !(r.best === null || count(r.best)))
      throw new Error('Damaged progress file')
    out[key] = { played: r.played, won: r.won, streak: r.streak, bestStreak: r.bestStreak, best: r.best, total: r.total }
  }
  return out
}
