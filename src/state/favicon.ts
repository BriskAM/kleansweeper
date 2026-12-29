import { css, type Palette } from '../render/themes'
import { MINES, pick } from '../render/marks'

/** Draws the tab icon again in the current colours and with the chosen mine. */
export function setFavicon(p: Palette, mine: string) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><rect width="24" height="24" rx="6.5" fill="${css(p.tile)}"/><path transform="translate(12 12) scale(.92) translate(-12 -12)" fill="${css(p.onTile)}" d="${pick(MINES, mine).path}"/></svg>`
  const link = document.querySelector<HTMLLinkElement>('link[rel=icon]')
  if (link) link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`
}
