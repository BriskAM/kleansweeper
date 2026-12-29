import { Game } from '../core/game'
import type { Mode, SavedGame } from './store'

const VERSION = 1
/** Version 2 adds a second set of bits for the holes of a board that is not a rectangle. */
const SHAPED = 2

/** Packs a board into a short text: size, first dig, mode, then one bit per cell. */
export function encodeBoard(g: Game, first: number, mode: Mode): string {
  const map = g.mineMap!
  const row = Math.ceil(g.size / 8)
  const bytes = new Uint8Array(6 + row * (g.hole ? 2 : 1))
  bytes.set([g.hole ? SHAPED : VERSION, g.w, g.h, first & 255, first >> 8, mode === 'fair' ? 1 : 0])
  map.forEach((m, i) => { if (m) bytes[6 + (i >> 3)] |= 1 << (i & 7) })
  g.hole?.forEach((v, i) => { if (v) bytes[6 + row + (i >> 3)] |= 1 << (i & 7) })
  return btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}

/** Reads a shared board, with its first dig already made. Links can be cut or edited, so everything is checked. */
export function decodeBoard(code: string): SavedGame | null {
  try {
    const bytes = Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))
    const [version, w, h, lo, hi, fair] = bytes
    const size = w * h
    const first = lo + hi * 256
    const row = Math.ceil(size / 8)
    if ((version !== VERSION && version !== SHAPED) || w < 2 || h < 2 || w > 60 || h > 60 || first >= size || bytes.length !== 6 + row * version) return null
    const bits = (from: number) => Uint8Array.from({ length: size }, (_, i) => (bytes[from + (i >> 3)] >> (i & 7)) & 1)
    const map = bits(6)
    const hole = version === SHAPED ? bits(6 + row) : undefined
    let mines = 0
    for (const m of map) mines += m
    if (!mines || map[first] || hole?.[first] || hole?.some((v, i) => v && map[i])) return null
    const g = new Game({ w, h, mines, hole })
    g.setMines(map)
    g.dig(first)
    if (g.status !== 'playing') return null
    return { board: g.snapshot(), level: 'shared', mode: fair ? 'fair' : 'classic', seconds: 0, hints: 0, replay: true, first }
  } catch {
    return null
  }
}

export const shareUrl = (code: string) => `${location.origin}${location.pathname}#b=${code}`
