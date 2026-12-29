const cache = new Map<string, number[][]>()

/** Neighbour lists for a w by h board. Cached, because every module needs them. */
export function neighbours(w: number, h: number): number[][] {
  const key = `${w}x${h}`
  const hit = cache.get(key)
  if (hit) return hit
  const out: number[][] = []
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const list: number[] = []
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue
          const nx = x + dx
          const ny = y + dy
          if (nx >= 0 && ny >= 0 && nx < w && ny < h) list.push(ny * w + nx)
        }
      out.push(list)
    }
  cache.set(key, out)
  return out
}
