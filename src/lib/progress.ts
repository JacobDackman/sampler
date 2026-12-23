/** Which stitches are done, and what the cloth can say so far. */
import {
  GUTTER,
  HEIGHT,
  MELODY_ROWS,
  MELODY_THREAD,
  MELODY_TOP,
  STRIP,
  VOICE_ROWS,
  VOICE_TOP,
  type Piece,
} from '../engine/layout.ts'
import type { VoiceGrid } from '../engine/voice.ts'

/** Columns of cloth that belong to strip n (from 0). The first and last take the border too. */
export function stripSpan(n: number, strips: number): [number, number] {
  const a = n === 0 ? 0 : GUTTER + n * STRIP
  const b = n === strips - 1 ? GUTTER * 2 + strips * STRIP : GUTTER + (n + 1) * STRIP
  return [a, b]
}

export function countSpan(p: Piece, done: Uint8Array, [a, b]: [number, number]): { all: number; done: number } {
  let all = 0
  let d = 0
  for (let y = 0; y < p.height; y++)
    for (let x = a; x < b; x++) {
      const i = y * p.width + x
      if (!p.threads[i]) continue
      all++
      d += done[i]
    }
  return { all, done: d }
}

export function markSpan(p: Piece, done: Uint8Array, [a, b]: [number, number], value: 0 | 1): Uint8Array {
  const out = done.slice()
  for (let y = 0; y < p.height; y++)
    for (let x = a; x < b; x++) if (p.threads[y * p.width + x]) out[y * p.width + x] = value
  return out
}

/** The voice in the stitches that are actually there. */
export function stitchedVoice(g: VoiceGrid, done: Uint8Array): VoiceGrid {
  const w = g.cols + 2 * GUTTER
  const cells = g.cells.slice()
  const melody = g.melody.slice()
  for (let x = 0; x < g.cols; x++) {
    for (let y = 0; y < VOICE_ROWS; y++) if (!done[(VOICE_TOP + y) * w + GUTTER + x]) cells[y * g.cols + x] = 0
    if (melody[x] >= 0 && !done[(MELODY_TOP + MELODY_ROWS - 1 - melody[x]) * w + GUTTER + x]) melody[x] = -1
  }
  return { cols: g.cols, cells, melody }
}

/** How many leading columns have anything stitched in them. */
export function heardUntil(g: VoiceGrid): number {
  for (let x = g.cols - 1; x >= 0; x--) {
    if (g.melody[x] >= 0) return x + 1
    for (let y = 0; y < VOICE_ROWS; y++) if (g.cells[y * g.cols + x]) return x + 1
  }
  return 0
}

/** Stitches of each thread, 1 to 5. */
export function threadCounts(p: Piece): number[] {
  const n = new Array<number>(MELODY_THREAD).fill(0)
  for (const t of p.threads) if (t) n[t - 1]++
  return n
}

/** Finished size in inches on cloth with `count` stitches to the inch. */
export const sizeOn = (p: { width: number }, count: number) => ({ w: p.width / count, h: HEIGHT / count })

/** Hours at 150 and at 100 stitches an hour, a common range for hobby stitchers. */
export const hoursFor = (stitches: number): [number, number] => [
  Math.max(1, Math.round(stitches / 150)),
  Math.max(2, Math.round(stitches / 100)),
]
