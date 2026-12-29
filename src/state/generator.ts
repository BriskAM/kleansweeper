import type { Board } from '../core/generate'
import type { Request } from '../core/generate.worker'

let worker: Worker | null = null
let nextId = 0
const waiting = new Map<number, (b: Board) => void>()

/** Start the worker early, so the first dig does not wait for it to load. */
export function warmUp() {
  if (worker) return
  worker = new Worker(new URL('../core/generate.worker.ts', import.meta.url), { type: 'module' })
  worker.onmessage = ({ data }: MessageEvent<Board & { id: number }>) => {
    waiting.get(data.id)?.(data)
    waiting.delete(data.id)
  }
}

export function makeBoard(q: Omit<Request, 'id'>): Promise<Board> {
  warmUp()
  return new Promise((done) => {
    const id = nextId++
    waiting.set(id, done)
    worker!.postMessage({ id, ...q })
  })
}
