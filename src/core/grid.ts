const cache = new Map<string, number[][]>()
const shaped = new WeakMap<Uint8Array, number[][]>()

/** Neighbour lists for a w by h board. Cached, because every module needs them. Cells marked in `hole` do not exist. */
export function neighbours(w: number, h: number, hole?: Uint8Array): number[][] {
  const key = `${w}x${h}`
  const hit = hole ? shaped.get(hole) : cache.get(key)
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
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && !hole?.[ny * w + nx]) list.push(ny * w + nx)
        }
      out.push(hole?.[y * w + x] ? [] : list)
    }
  if (hole) shaped.set(hole, out)
  else cache.set(key, out)
  return out
}
