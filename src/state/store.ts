import { openDB, type DBSchema, type IDBPDatabase } from 'idb'
import type { Config, Snapshot } from '../core/game'
import { KINDS } from '../core/grid'
import type { Move } from '../core/replay'
import type { View } from '../render/camera'
import type { Appearance } from '../render/themes'
import { STARTING_HINTS } from './economy'
import { LEVELS, UNUSUAL, type LevelId } from './levels'

export type Mode = 'fair' | 'classic'

export interface Settings {
  theme: string
  appearance: Appearance
  /** Your own colours, used when the theme is 'own'. */
  own: { bg: string; tile: string; fg: string }
  mine: string
  flag: string
  colourNumbers: boolean
  gridLines: boolean
  /** Corner radius of the board, as a share of one tile. */
  corners: number
  freeHints: boolean
  /** What is chosen on the menu. Practice is not a board, so it is not a level. */
  level: LevelId | 'practice'
  /** Which of the unusual boards was looked at last. */
  unusual: LevelId
  mode: Mode
  custom: Config
  autoFlag: boolean
  dimDone: boolean
  haptics: boolean
  sound: boolean
  calm: boolean
  /** Kinds of board that were explained once. */
  met: string[]
  /** Goes up when a default changes for people who already play. */
  rev: number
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
  /** Which daily board this is. */
  day?: string
  /** Every move so far, for watching the game again. Older saves do not have it. */
  moves?: Move[]
  /** Where the player was looking. Older saves do not have it. */
  view?: View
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
  theme: 'pool', appearance: 'auto', own: { bg: '#1c2433', tile: '#7be0c3', fg: '#f4f7fb' }, mine: 'naval', flag: 'pennant',
  colourNumbers: false, gridLines: true, corners: 0.22, freeHints: false, level: 'easy', unusual: 'irregular', mode: 'fair', custom: { w: 12, h: 20, mines: 40 },
  autoFlag: false, dimDone: true, haptics: true, sound: false, calm: false, met: [], rev: 1,
}
const KEY = 'kleansweeper.settings'

/** Settings are small and needed before the first frame, so they live in localStorage. */
export function loadSettings(): Settings {
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    // Flagging from numbers used to be on for everyone, so an old "on" was not a choice.
    if (!saved.rev) delete saved.autoFlag
    const s: Settings = { ...DEFAULTS, ...saved, rev: DEFAULTS.rev }
    if (UNUSUAL.includes(s.level as LevelId)) s.unusual = s.level as LevelId
    return s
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
  kv: { key: string; value: SavedGame | Records | number }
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

const SLOTS: LevelId[] = [...LEVELS.map((l) => l.id), 'shared']
/** One paused game per level, plus one that came from a link. */
export type Sessions = Partial<Record<LevelId, SavedGame>>
export async function loadSessions(): Promise<Sessions> {
  const out: Sessions = {}
  await quietly((d) => Promise.all(SLOTS.map(async (id) => {
    const g = (await d.get('kv', `game:${id}`)) as SavedGame | undefined
    if (g?.board) out[id] = g
  })))
  return out
}
export const saveGame = (g: SavedGame) => quietly((d) => d.put('kv', g, `game:${g.level}`))
export const dropGame = (level: LevelId) => quietly((d) => d.delete('kv', `game:${level}`))
export const replaceGames = (all: Sessions) =>
  Promise.all(SLOTS.map((id) => (all[id] ? saveGame(all[id]) : dropGame(id))))
/** The last daily board that was cleared. */
export interface Daily { day: string; seconds: number; streak: number }
const DAILY = 'kleansweeper.daily'
export function loadDaily(): Daily | null {
  try {
    const d = JSON.parse(localStorage.getItem(DAILY) ?? 'null')
    return d && typeof d.day === 'string' && count(d.seconds) && count(d.streak) ? d : null
  } catch {
    return null
  }
}
export function saveDaily(d: Daily) {
  try {
    localStorage.setItem(DAILY, JSON.stringify(d))
  } catch {
    // Private windows can refuse storage. The game still works.
  }
}
/** How many puzzles of each topic are solved, in order. */
export type Practice = Record<string, number>
const PRACTICE = 'kleansweeper.practice'
export function loadPractice(): Practice {
  try {
    const p = JSON.parse(localStorage.getItem(PRACTICE) ?? '{}')
    return p && typeof p === 'object' ? cleanPractice(p) : {}
  } catch {
    return {}
  }
}
const cleanPractice = (p: object): Practice => Object.fromEntries(Object.entries(p).filter(([, n]) => Number.isInteger(n) && n >= 0 && n <= 99))
export function savePractice(p: Practice) {
  try {
    localStorage.setItem(PRACTICE, JSON.stringify(p))
  } catch {
    // Private windows can refuse storage. The game still works.
  }
}
export const loadWallet = async () => ((await quietly((d) => d.get('kv', 'wallet'))) as number | undefined) ?? STARTING_HINTS
export const saveWallet = (tenths: number) => quietly((d) => d.put('kv', tenths, 'wallet'))
export const loadRecords = async () => ((await quietly((d) => d.get('kv', 'records'))) as Records | undefined) ?? {}
export const saveRecords = (r: Records) => quietly((d) => d.put('kv', r, 'records'))

export function exportProgress(settings: Settings, records: Records, wallet: number, sessions: Sessions, practice: Practice) {
  const games = Object.values(sessions).filter((s) => s).map((s) => ({
    ...s, board: { ...s.board, mineMap: [...(s.board.mineMap ?? [])], state: [...s.board.state], ...(s.board.hole && { hole: [...s.board.hole] }) },
  }))
  const file = new Blob([JSON.stringify({ app: 'kleansweeper', version: 1, settings, records, wallet, practice, games })], { type: 'application/json' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(file)
  a.download = 'kleansweeper-save.json'
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 1000)
}

const count = (v: unknown) => typeof v === 'number' && Number.isFinite(v) && v >= 0

/** Reads an exported file. Throws when it is not one of ours, so bad data never replaces good data. */
/** Checks one paused game from a file and rebuilds it. */
function parseGame(s: SavedGame): SavedGame {
  const { w, h, mines } = s.board
  const mineMap = Uint8Array.from(s.board.mineMap ?? [])
  const state = Uint8Array.from(s.board.state)
  const hole = s.board.hole && Uint8Array.from(s.board.hole)
  const { grid } = s.board
  const whole = !hole || (hole.length === w * h && hole.every((v, i) => v === 0 || (v === 1 && state[i] === 1 && !mineMap[i])))
  const ok = whole && (grid === undefined || (KINDS.includes(grid) && !hole)) && SLOTS.includes(s.level) && [w, h, mines, s.seconds, s.hints, s.first].every(count) && w <= 60 && h <= 60 &&
    mineMap.length === w * h && state.length === w * h && Number.isInteger(s.first) && s.first < w * h &&
    mineMap.every((m) => m <= 1) && state.every((v) => v <= 2) &&
    mineMap.reduce((a, b) => a + b, 0) === mines && !state.some((v, i) => v === 1 && mineMap[i])
  if (!ok) throw new Error('Damaged paused game')
  return {
    board: { w, h, mines, mineMap, state, status: 'playing', exploded: null, ...(grid && { grid }), ...(hole && { hole, shape: String(s.board.shape ?? '').slice(0, 20) || undefined }) },
    level: s.level, mode: s.mode === 'classic' ? 'classic' : 'fair', seconds: s.seconds, hints: s.hints, replay: !!s.replay, first: s.first,
    ...(typeof s.day === 'string' && { day: s.day }),
    ...(Array.isArray(s.moves) && s.moves.every((m) => Array.isArray(m) && m.length === 3 && m.every(count) && m.every(Number.isInteger) && m[0] < 4 && m[1] < w * h) && { moves: s.moves }),
  }
}

export function parseProgress(text: string): { records: Records; wallet: number; sessions: Sessions; practice: Practice } {
  const data = JSON.parse(text)
  if (data?.app !== 'kleansweeper' || typeof data.records !== 'object' || !data.records) throw new Error('Not a progress file')
  const out: Records = {}
  for (const [key, r] of Object.entries(data.records as Records)) {
    if (![r.played, r.won, r.streak, r.bestStreak, r.total].every(count) || !(r.best === null || count(r.best)))
      throw new Error('Damaged progress file')
    out[key] = { played: r.played, won: r.won, streak: r.streak, bestStreak: r.bestStreak, best: r.best, total: r.total }
  }
  if (!Number.isInteger(data.wallet) || data.wallet < 0) throw new Error('Damaged progress file')
  const sessions: Sessions = {}
  for (const g of (data.games ?? []) as SavedGame[]) sessions[g.level] = parseGame(g)
  return { records: out, wallet: data.wallet, sessions, practice: cleanPractice(data.practice ?? {}) }
}
