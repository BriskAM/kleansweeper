export type RGB = [number, number, number]

export interface Theme {
  id: string
  name: string
  bg: string
  tile: string
  fg: string
}

export const THEMES: Theme[] = [
  { id: 'ember', name: 'Ember', bg: '#17161a', tile: '#f0714f', fg: '#f7e6d6' },
  { id: 'tide', name: 'Tide', bg: '#0e1820', tile: '#2f9fc4', fg: '#d8eef4' },
  { id: 'moss', name: 'Moss', bg: '#141a15', tile: '#5f9f54', fg: '#e8f0d8' },
  { id: 'iris', name: 'Iris', bg: '#15131f', tile: '#8576ee', fg: '#e9e4ff' },
  { id: 'gold', name: 'Gold', bg: '#000000', tile: '#e5a823', fg: '#f7e8c4' },
  { id: 'ash', name: 'Ash', bg: '#121212', tile: '#8d9096', fg: '#eeeeee' },
  { id: 'clay', name: 'Clay', bg: '#faf6f0', tile: '#cf8460', fg: '#4a3329' },
  { id: 'mint', name: 'Mint', bg: '#f1f8f5', tile: '#46a98c', fg: '#1d4238' },
  { id: 'sky', name: 'Sky', bg: '#f4f7fc', tile: '#5486e8', fg: '#203150' },
  { id: 'rose', name: 'Rose', bg: '#fdf5f6', tile: '#de7f98', fg: '#582b39' },
]

export const hex = (h: string): RGB => [1, 3, 5].map((k) => parseInt(h.slice(k, k + 2), 16)) as RGB
export const mix = (a: RGB, b: RGB, t: number): RGB => [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t) as RGB
export const css = (c: RGB, a = 1) => `rgb(${c.map(Math.round).join(' ')} / ${a})`
const light = ([r, g, b]: RGB) => (r * 299 + g * 587 + b * 114) / 1000

export interface Palette { bg: RGB; tile: RGB; fg: RGB; flag: RGB; danger: RGB; onTile: RGB }

export function palette(t: Theme): Palette {
  const bg = hex(t.bg)
  const tile = hex(t.tile)
  const fg = hex(t.fg)
  const dark = light(bg) < 128
  return {
    bg, tile, fg,
    flag: mix(bg, fg, dark ? 0.27 : 0.2),
    danger: hex(dark ? '#ff3b4e' : '#d9203a'),
    // Text and mines on the coloured surface.
    onTile: dark ? bg : hex('#ffffff'),
  }
}

export const blend = (a: Palette, b: Palette, t: number): Palette => ({
  bg: mix(a.bg, b.bg, t), tile: mix(a.tile, b.tile, t), fg: mix(a.fg, b.fg, t),
  flag: mix(a.flag, b.flag, t), danger: mix(a.danger, b.danger, t), onTile: mix(a.onTile, b.onTile, t),
})
