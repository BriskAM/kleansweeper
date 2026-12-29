import type { Config } from './game'
import { generate, type Challenge } from './generate'

export interface Request extends Config {
  id: number
  first: number
  seed: number
  noGuess: boolean
  challenge: Challenge
}

self.onmessage = ({ data: q }: MessageEvent<Request>) => {
  self.postMessage({ id: q.id, ...generate(q, q.first, q.seed, q.noGuess, q.challenge) })
}
