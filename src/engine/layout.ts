/**
 * Where everything sits on the cloth, in stitches.
 *
 * The border does the job a border does on any sampler, and three more:
 * its line lets the reader find the piece in a photo, its teeth count the
 * stitches (so bent cloth can be straightened), and the thread key inside it
 * shows the reader what each colour looks like in that photo's light. The
 * dashed horizon does the same for the middle of the cloth.
 */
import { SPEC, type VoiceGrid } from './voice.ts'

export const VOICE_ROWS = SPEC.bands
export const MELODY_ROWS = SPEC.pitchRows
/** Line, teeth, blank. */
export const EDGE = 3
/** Edge + 2-wide key + blank. */
export const GUTTER = EDGE + 3
export const VOICE_TOP = EDGE
/** A dashed line between voice and melody: a landmark in the middle of the cloth. */
export const HORIZON = VOICE_TOP + VOICE_ROWS + 1
export const MELODY_TOP = HORIZON + 2
export const HEIGHT = MELODY_TOP + MELODY_ROWS + EDGE

/** Voices are cut to whole strips of ten columns: a quarter of a second each. */
export const STRIP = 10
export const MIN_STRIPS = 2
export const MAX_STRIPS = 16

/** Thread index of the melody line. Levels 1 to 4 are the shades. */
export const SHADES = SPEC.levels - 1
export const MELODY_THREAD = SHADES + 1
export const DARKEST = SHADES

export const widthOf = (cols: number) => cols + 2 * GUTTER

export interface KeyBlock {
  thread: number
  x: number
  y: number
  w: number
  h: number
}

const KEY_H = 5
const KEY_PITCH = 9
const KEY_TOP = VOICE_TOP + 2

export function keyBlocks(cols: number): KeyBlock[] {
  const w = widthOf(cols)
  const out: KeyBlock[] = []
  for (const x of [EDGE, w - EDGE - 2])
    for (let t = 1; t <= MELODY_THREAD; t++)
      out.push({ thread: t, x, y: KEY_TOP + (t - 1) * KEY_PITCH, w: 2, h: KEY_H })
  return out
}

/** Is there a tooth at position i along a side that is n stitches long? */
export function isTooth(i: number, n: number): boolean {
  if (i < 2 || i > n - 3) return false
  // Counted from both ends, so the middle of an even side is marked by two alike.
  return Math.min(i, n - 1 - i) % 2 === 0
}

export interface Piece {
  width: number
  height: number
  cols: number
  /** Thread per stitch, row-major. 0 = bare cloth. */
  threads: Uint8Array
}

export function layPiece(g: VoiceGrid): Piece {
  const { cols } = g
  const width = widthOf(cols)
  const height = HEIGHT
  const t = new Uint8Array(width * height)
  const set = (x: number, y: number, v: number) => {
    t[y * width + x] = v
  }
  for (let x = 0; x < width; x++) {
    set(x, 0, DARKEST)
    set(x, height - 1, DARKEST)
    if (isTooth(x, width)) {
      set(x, 1, DARKEST)
      set(x, height - 2, DARKEST)
    }
  }
  for (let y = 0; y < height; y++) {
    set(0, y, DARKEST)
    set(width - 1, y, DARKEST)
    if (isTooth(y, height)) {
      set(1, y, DARKEST)
      set(width - 2, y, DARKEST)
    }
  }
  for (let x = GUTTER; x < width - GUTTER; x++) if (isTooth(x, width)) set(x, HORIZON, DARKEST)
  for (const k of keyBlocks(cols))
    for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) set(k.x + x, k.y + y, k.thread)
  for (let y = 0; y < VOICE_ROWS; y++)
    for (let x = 0; x < cols; x++) set(GUTTER + x, VOICE_TOP + y, g.cells[y * cols + x])
  for (let x = 0; x < cols; x++)
    if (g.melody[x] >= 0) set(GUTTER + x, MELODY_TOP + MELODY_ROWS - 1 - g.melody[x], MELODY_THREAD)
  return { width, height, cols, threads: t }
}

export function readPiece(p: Piece): VoiceGrid {
  const { cols, width, threads } = p
  const cells = new Uint8Array(VOICE_ROWS * cols)
  const melody = new Int8Array(cols).fill(-1)
  for (let y = 0; y < VOICE_ROWS; y++)
    for (let x = 0; x < cols; x++) cells[y * cols + x] = threads[(VOICE_TOP + y) * width + GUTTER + x]
  for (let x = 0; x < cols; x++)
    for (let y = 0; y < MELODY_ROWS; y++)
      if (threads[(MELODY_TOP + y) * width + GUTTER + x]) melody[x] = MELODY_ROWS - 1 - y
  return { cols, cells, melody }
}
