/** The heavy work, off the main thread. Nothing here talks to the network. */
import { drawCloth } from '../engine/cloth.ts'
import type { Piece } from '../engine/layout.ts'
import { PhotoError, readPhoto, type Quad } from '../engine/photo.ts'
import { threadSet } from '../engine/threads.ts'
import { decodeVoice, encodeVoice, type VoiceGrid } from '../engine/voice.ts'

export interface ClothJob {
  piece: Piece
  set: string
  cell: number
  margin: number
  /** One flag per stitch. Unstitched ones show as a faint printed mark. */
  done?: Uint8Array
}

const jobs = {
  encode: (x: Float32Array) => encodeVoice(x),
  decode: (g: VoiceGrid) => decodeVoice(g),
  cloth: (j: ClothJob) => {
    const { piece, done } = j
    return drawCloth(piece, threadSet(j.set), {
      cell: j.cell,
      margin: j.margin,
      done: done && ((x, y) => done[y * piece.width + x] === 1),
      printed: true,
      plain: true,
    })
  },
  read: (photo: { width: number; height: number; data: Uint8ClampedArray; corners?: Quad }) =>
    readPhoto(photo, photo.corners),
}
export type Jobs = typeof jobs

self.onmessage = (e: MessageEvent<{ id: number; job: keyof Jobs; arg: never }>) => {
  const { id, job, arg } = e.data
  try {
    postMessage({ id, ok: true, value: jobs[job](arg) })
  } catch (err) {
    postMessage({ id, ok: false, reason: err instanceof PhotoError ? err.reason : 'broken', message: String(err) })
  }
}
