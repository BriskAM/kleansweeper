import { Game, type Config } from '../core/game'
import { KINDS } from '../core/grid'
import { playOut, type Move } from '../core/replay'
import type { Mode, SavedGame } from './store'

const VERSION = 1
/** Version 2 adds a second set of bits for the holes of a board that is not a rectangle. */
const SHAPED = 2
/** Version 3 is for boards where cells touch in another way. The mode byte also holds which one. */
const JOINED = 3

const toText = (bytes: Uint8Array) => {
  let s = ''
  for (const b of bytes) s += String.fromCharCode(b)
  return btoa(s).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')
}
const toBytes = (code: string) => Uint8Array.from(atob(code.replaceAll('-', '+').replaceAll('_', '/')), (c) => c.charCodeAt(0))

/** Size, first dig, mode, then one bit per cell. */
function pack(g: Game, first: number, mode: Mode): Uint8Array {
  const row = Math.ceil(g.size / 8)
  const { kind } = g.grid
  const bytes = new Uint8Array(6 + row * (g.hole ? 2 : 1))
  bytes.set([kind !== 'square' ? JOINED : g.hole ? SHAPED : VERSION, g.w, g.h, first & 255, first >> 8, (mode === 'fair' ? 1 : 0) + KINDS.indexOf(kind) * 2])
  g.mineMap!.forEach((m, i) => { if (m) bytes[6 + (i >> 3)] |= 1 << (i & 7) })
  g.hole?.forEach((v, i) => { if (v) bytes[6 + row + (i >> 3)] |= 1 << (i & 7) })
  return bytes
}

interface Packed { cfg: Config; map: Uint8Array; first: number; mode: Mode; length: number }

/** Links can be cut or edited, so everything is checked. */
function unpack(bytes: Uint8Array): Packed | null {
  const [version, w, h, lo, hi, flags] = bytes
  const size = w * h
  const first = lo + hi * 256
  const row = Math.ceil(size / 8)
  const length = 6 + row * (version === SHAPED ? 2 : 1)
  const grid = version === JOINED ? KINDS[flags >> 1] : undefined
  if (![VERSION, SHAPED, JOINED].includes(version) || (version === JOINED && (!grid || grid === 'square'))) return null
  if (w < 2 || h < 2 || w > 60 || h > 60 || first >= size || bytes.length < length) return null
  const bits = (from: number) => Uint8Array.from({ length: size }, (_, i) => (bytes[from + (i >> 3)] >> (i & 7)) & 1)
  const map = bits(6)
  const hole = version === SHAPED ? bits(6 + row) : undefined
  let mines = 0
  for (const m of map) mines += m
  if (!mines || map[first] || hole?.[first] || hole?.some((v, i) => v && map[i])) return null
  return { cfg: { w, h, mines, ...(hole && { hole }), ...(grid && { grid }) }, map, first, mode: flags & 1 ? 'fair' : 'classic', length }
}

export const encodeBoard = (g: Game, first: number, mode: Mode) => toText(pack(g, first, mode))

/** Reads a shared board, with its first dig already made. */
export function decodeBoard(code: string): SavedGame | null {
  try {
    const bytes = toBytes(code)
    const p = unpack(bytes)
    return p && p.length === bytes.length ? waiting(p) : null
  } catch {
    return null
  }
}

function waiting({ cfg, map, first, mode }: Packed): SavedGame | null {
  const g = new Game(cfg)
  g.setMines(map)
  g.dig(first)
  if (g.status !== 'playing') return null
  return { board: g.snapshot(), level: 'shared', mode, seconds: 0, hints: 0, replay: true, first, moves: [[0, first, 0]] }
}

export interface Film {
  cfg: Config
  mineMap: Uint8Array
  moves: Move[]
  mode: Mode
  first: number
  seconds: number
  won: boolean
}

/** Numbers of any size: seven bits per byte, low bits first. */
function put(out: number[], n: number) {
  for (; n > 127; n = Math.floor(n / 128)) out.push((n % 128) + 128)
  out.push(n)
}

/** A whole game: the board, then every move with the time since the one before. */
export function encodeFilm(g: Game, first: number, mode: Mode, moves: Move[], seconds: number): string {
  const out: number[] = []
  put(out, Math.round(seconds * 10))
  let last = 0
  for (const [what, cell, at] of moves) {
    put(out, cell * 4 + what)
    put(out, Math.max(0, at - last))
    last = Math.max(last, at)
  }
  return toText(Uint8Array.from([...pack(g, first, mode), ...out]))
}

const MOST_MOVES = 6000
/** Every move is played once to check it, so a damaged link never gets as far as the screen. */
export function decodeFilm(code: string): Film | null {
  try {
    const bytes = toBytes(code)
    const p = unpack(bytes)
    if (!p) return null
    let at = p.length
    const take = () => {
      let n = 0
      for (let unit = 1; ; unit *= 128) {
        const b = bytes[at++]
        if (b === undefined || unit > 128 ** 4) throw new Error('Cut off')
        n += (b & 127) * unit
        if (b < 128) return n
      }
    }
    const seconds = take() / 10
    const moves: Move[] = []
    let time = 0
    while (at < bytes.length) {
      const v = take()
      time += take()
      // Not `v & 3` and `v >> 2`: those cut a large number down to 32 bits, and it would look valid.
      moves.push([v % 4, Math.floor(v / 4), time])
      if (moves.length > MOST_MOVES) return null
    }
    const end = playOut(p.cfg, p.map, moves)
    if (!end || (end.status !== 'won' && end.status !== 'lost')) return null
    return { cfg: p.cfg, mineMap: p.map, moves, mode: p.mode, first: p.first, seconds, won: end.status === 'won' }
  } catch {
    return null
  }
}

export const shareUrl = (code: string, what: 'b' | 'r' = 'b') => `${location.origin}${location.pathname}#${what}=${code}`
