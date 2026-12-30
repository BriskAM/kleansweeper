import { Game, type Change, type Config } from './game'

/** What was done: a dig, a flag, or a tap on a number without or with flagging from it. */
export const DIG = 0, MARK = 1, CHORD = 2, CHORD_FLAG = 3
/** What, where, and when in tenths of a second. */
export type Move = [what: number, cell: number, at: number]

export function perform(g: Game, [what, i]: Move): Change {
  return what === DIG ? g.dig(i) : what === MARK ? g.toggleFlag(i) : g.chord(i, what === CHORD_FLAG)
}

/** The finished game when every move is legal, or null. Used to check a replay that came from a link. */
export function playOut(cfg: Config, mineMap: Uint8Array, moves: Move[]): Game | null {
  const g = new Game(cfg)
  g.setMines(mineMap)
  for (const m of moves) {
    if (g.status !== 'playing' || !Number.isInteger(m[1]) || m[1] < 0 || m[1] >= g.size) return null
    const c = perform(g, m)
    if (!c.opened.length && !c.flagged.length && !c.unflagged.length && c.exploded === null) return null
  }
  return g
}

export interface Beat {
  /** Wait this many milliseconds before the move. */
  wait: number
  /** Set on the moments that took the longest: how many seconds the player thought. */
  thought?: number
}

/** Fits a game of any length into a few seconds. The rhythm stays, and the longest thoughts stand out. */
export function pace(moves: Move[]): Beat[] {
  const gaps = moves.map((m, k) => (k ? Math.max(0, m[2] - moves[k - 1][2]) : 0) / 10)
  const middle = gaps.slice().sort((a, b) => a - b)[gaps.length >> 1] ?? 0
  const slow = new Set([...gaps.keys()].filter((k) => gaps[k] >= Math.max(4, middle * 3)).sort((a, b) => gaps[b] - gaps[a]).slice(0, 3))
  // A square root keeps long gaps longer than short ones without letting them take over.
  const weight = gaps.map((g) => Math.sqrt(Math.min(g, 20)) + 0.4)
  const sum = weight.reduce((a, b) => a + b, 0) || 1
  const room = Math.min(9000, Math.max(1500, moves.length * 170))
  return gaps.map((g, k) => ({ wait: k ? (weight[k] / sum) * room + (slow.has(k) ? 1100 : 0) : 0, ...(slow.has(k) && { thought: Math.round(g) }) }))
}
