import { clamp } from './motion'

export type RGB = [number, number, number]

export interface Colours { bg: string; tile: string; fg: string }
export interface Theme { id: string; name: string; dark: Colours; light: Colours }
export type Appearance = 'auto' | 'light' | 'dark'

/** Muted on purpose: a board fills the whole screen, often late at night. */
export const THEMES: Theme[] = [
  { id: 'pool', name: 'Pool', dark: { bg: '#16292e', tile: '#d9b76a', fg: '#dfeae6' }, light: { bg: '#edf1ec', tile: '#37747b', fg: '#24393c' } },
  { id: 'plum', name: 'Plum', dark: { bg: '#241d2e', tile: '#c995b4', fg: '#ece3ef' }, light: { bg: '#f3eef3', tile: '#81567a', fg: '#3a2a3d' } },
  { id: 'fern', name: 'Fern', dark: { bg: '#1b2621', tile: '#93b98a', fg: '#e4ebdf' }, light: { bg: '#eef2e8', tile: '#4c7450', fg: '#28382b' } },
  { id: 'night', name: 'Night', dark: { bg: '#171c26', tile: '#8aa5d6', fg: '#dfe5f0' }, light: { bg: '#edf0f6', tile: '#4b6aa2', fg: '#243046' } },
  { id: 'clay', name: 'Clay', dark: { bg: '#29211d', tile: '#d39a7b', fg: '#efe5dc' }, light: { bg: '#f5efe8', tile: '#9f5c43', fg: '#40302a' } },
  { id: 'honey', name: 'Honey', dark: { bg: '#25221a', tile: '#d8b460', fg: '#ece6d6' }, light: { bg: '#f7f2e2', tile: '#85631b', fg: '#3b331f' } },
  { id: 'rose', name: 'Rose', dark: { bg: '#2a1e22', tile: '#d895a0', fg: '#f0e4e6' }, light: { bg: '#f7eef0', tile: '#a05062', fg: '#40282f' } },
  { id: 'mist', name: 'Mist', dark: { bg: '#1e2326', tile: '#8fb3b5', fg: '#e2e8e8' }, light: { bg: '#eceff0', tile: '#48706f', fg: '#263234' } },
  { id: 'stone', name: 'Stone', dark: { bg: '#202021', tile: '#a9aaae', fg: '#e6e6e4' }, light: { bg: '#efefed', tile: '#5c6066', fg: '#2c2e31' } },
  { id: 'ink', name: 'Ink', dark: { bg: '#000000', tile: '#c98d63', fg: '#dcd7d0' }, light: { bg: '#ffffff', tile: '#3f434b', fg: '#1d1f23' } },
]

export const hex = (h: string): RGB => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as RGB
export const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as RGB
export const css = (c: RGB, a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`
const linear = (v: number) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
const luminance = ([r, g, b]: RGB) => 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b)
/** WCAG contrast, from 1 (the same colour) to 21 (black on white). */
export function contrast(a: RGB, b: RGB) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

const NUMBERS = {
  dark: ['#8fd0ff', '#9be89a', '#ffaaa2', '#d3b8ff', '#ffd07d', '#7fe9e0', '#ffffff', '#c6ced8'],
  light: ['#1b57bd', '#1a6b2f', '#b32828', '#6330ab', '#8a4a00', '#08696a', '#222222', '#575e68'],
}

export interface Palette { bg: RGB; tile: RGB; fg: RGB; flag: RGB; danger: RGB; onTile: RGB; dark: boolean }

/** The most readable of the theme's own colours on the tiles, or white or near-black if both are weak. */
function ink(tile: RGB, bg: RGB, fg: RGB): RGB {
  const best = [bg, fg].sort((a, b) => contrast(b, tile) - contrast(a, tile))[0]
  if (contrast(best, tile) >= 4.5) return best
  return [hex('#ffffff'), hex('#101214')].sort((a, b) => contrast(b, tile) - contrast(a, tile))[0]
}

export const numberColors = (dark: boolean) => NUMBERS[dark ? 'dark' : 'light'].map(hex)

export function palette(t: Colours): Palette {
  const bg = hex(t.bg)
  const tile = hex(t.tile)
  const fg = hex(t.fg)
  const dark = luminance(bg) < 0.2
  return {
    bg, tile, fg,
    flag: mix(bg, fg, dark ? 0.27 : 0.2),
    danger: hex(dark ? '#ff4d5a' : '#c9152f'),
    // Text and mines on the coloured surface.
    onTile: ink(tile, bg, fg),
    dark,
  }
}

export function blend(a: Palette, b: Palette, t: number): Palette {
  // From dark to light, text and background would meet at the same grey. Text swaps quickly at that moment.
  const flip = a.dark !== b.dark
  const u = flip ? clamp((t - 0.4) / 0.2, 0, 1) : t
  return {
  bg: mix(a.bg, b.bg, t), tile: mix(a.tile, b.tile, t), fg: mix(a.fg, b.fg, u),
  flag: mix(a.flag, b.flag, t), danger: mix(a.danger, b.danger, t), onTile: mix(a.onTile, b.onTile, u), dark: t < 0.5 ? a.dark : b.dark,
  }
}
