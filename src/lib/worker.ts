/** The heavy work, off the main thread. It fetches the player's own files and sends nothing. */
import { drawCloth } from '../engine/cloth.ts'
import type { Piece } from '../engine/layout.ts'
import type { Share } from './engine.ts'
import { PhotoError, readPhoto, type Quad } from '../engine/photo.ts'
import { threadSet } from '../engine/threads.ts'
import { encodeVoice, type VoiceGrid } from '../engine/voice.ts'
import { ready, speak, speakPlain } from './natural.ts'

export interface ClothJob {
  piece: Piece
  set: string
  cell: number
  margin: number
  /** One flag per stitch. Unstitched ones show as a faint printed mark. */
  done?: Uint8Array
}

const onShare = (share: Share) => postMessage({ share })

const jobs = {
  encode: (x: Float32Array) => encodeVoice(x),
  warm: (_: null) => ready(onShare).then(
    () => true,
    () => false,
  ),
  speak: (g: VoiceGrid) => speak(g, onShare),
  plain: (g: VoiceGrid) => speakPlain(g),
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

self.onmessage = async (e: MessageEvent<{ id: number; job: keyof Jobs; arg: never }>) => {
  const { id, job, arg } = e.data
  try {
    postMessage({ id, ok: true, value: await jobs[job](arg) })
  } catch (err) {
    postMessage({ id, ok: false, reason: err instanceof PhotoError ? err.reason : 'broken', message: String(err) })
  }
}
