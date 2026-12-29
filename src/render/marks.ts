/** Mine and flag shapes on a 24 by 24 grid. The board and the menus draw the same paths. */
const n = (v: number) => +v.toFixed(2)
const dot = (x: number, y: number, r: number) => `M${n(x - r)} ${y}a${r} ${r} 0 1 1 ${2 * r} 0a${r} ${r} 0 1 1 ${-2 * r} 0z`
/** Drawn the other way round, so it cuts a hole. */
const hole = (x: number, y: number, r: number) => `M${n(x - r)} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0z`
const bar = (x1: number, y1: number, x2: number, y2: number, w: number) => {
  const len = Math.hypot(x2 - x1, y2 - y1)
  const px = ((y2 - y1) / len) * (w / 2)
  const py = (-(x2 - x1) / len) * (w / 2)
  const r = w / 2
  return `M${n(x1 + px)} ${n(y1 + py)}L${n(x2 + px)} ${n(y2 + py)}A${r} ${r} 0 0 1 ${n(x2 - px)} ${n(y2 - py)}L${n(x1 - px)} ${n(y1 - py)}A${r} ${r} 0 0 1 ${n(x1 + px)} ${n(y1 + py)}z`
}
const ring = (count: number, turn: number, f: (c: number, s: number) => string) =>
  Array.from({ length: count }, (_, k) => {
    const a = (k / count) * Math.PI * 2 + turn
    return f(Math.cos(a), Math.sin(a))
  }).join('')

export interface Mark { id: string; name: string; path: string }

export const MINES: Mark[] = [
  { id: 'naval', name: 'Sea mine', path: dot(12, 12, 6) + ring(8, 0, (c, s) => bar(12 + c * 6.2, 12 + s * 6.2, 12 + c * 8.2, 12 + s * 8.2, 2.3)) + hole(9.9, 9.9, 1.5) },
  { id: 'bomb', name: 'Bomb', path: dot(10.8, 13.4, 6.6) + bar(14.2, 10, 16, 8.2, 4) + bar(16.4, 7.8, 18.4, 5.8, 1.7) + dot(19.8, 4.4, 1.5) + hole(8.6, 11.2, 1.5) },
  { id: 'bloom', name: 'Bloom', path: ring(5, -Math.PI / 2, (c, s) => dot(n(12 + c * 4.7), n(12 + s * 4.7), 3.5)) + dot(12, 12, 3.6) + hole(12, 12, 2) },
  { id: 'spark', name: 'Spark', path: ring(6, Math.PI / 6, (c, s) => bar(12, 12, 12 + c * 7, 12 + s * 7, 3.3)) + dot(12, 12, 4.8) + hole(12, 12, 1.7) },
  { id: 'skull', name: 'Skull', path: dot(12, 10.4, 7) + bar(10, 16.2, 14, 16.2, 5.2) + hole(9.2, 10.8, 1.9) + hole(14.8, 10.8, 1.9) + hole(12, 14.4, 0.8) },
  { id: 'cat', name: 'Cat', path: `${dot(12, 13, 6.8)}M5.3 13L5.3 4.9Q5.3 3.7 6.3 4.3L12 8zM17.7 4.3Q18.7 3.7 18.7 4.9L18.7 13L12 8z${hole(9.3, 12.6, 1.2)}${hole(14.7, 12.6, 1.2)}${hole(12, 15.6, 0.8)}` },
]

const pole = bar(6.6, 4.6, 6.6, 19.6, 2.2)
export const FLAGS: Mark[] = [
  { id: 'pennant', name: 'Pennant', path: `${pole}M6.6 4.2L18 8.2Q19.6 9 18 9.8L6.6 13.8z` },
  { id: 'banner', name: 'Banner', path: `${pole}M6.6 4.6H18.4Q19.6 4.6 19 5.6L16.9 9.2L19 12.8Q19.6 13.8 18.4 13.8H6.6z` },
  { id: 'pin', name: 'Pin', path: `M12 3A6.7 6.7 0 0 1 18.7 9.7C18.7 14.2 14.2 17.4 12 21C9.8 17.4 5.3 14.2 5.3 9.7A6.7 6.7 0 0 1 12 3z${hole(12, 9.7, 2.4)}` },
  { id: 'cone', name: 'Cone', path: `M11 4.5Q12 3.2 13 4.5L17 16H7z${bar(6, 18.2, 18, 18.2, 3)}M9.7 9.2L8.9 11.5L15.1 11.5L14.3 9.2z` },
  { id: 'heart', name: 'Heart', path: 'M12 20C5 15 3.7 11.7 3.7 9.2A4.25 4.25 0 0 1 12 7.6A4.25 4.25 0 0 1 20.3 9.2C20.3 11.7 19 15 12 20z' },
  { id: 'cross', name: 'Cross', path: 'M7.2 5.2L12 10L16.8 5.2A1.4 1.4 0 0 1 18.8 7.2L14 12L18.8 16.8A1.4 1.4 0 0 1 16.8 18.8L12 14L7.2 18.8A1.4 1.4 0 0 1 5.2 16.8L10 12L5.2 7.2A1.4 1.4 0 0 1 7.2 5.2z' },
]

export const pick = (list: Mark[], id: string) => list.find((m) => m.id === id) ?? list[0]
