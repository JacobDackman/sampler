/**
 * Sealing a gift: strips are locked in the maker's browser and unlocked in the
 * stitcher's. The key only ever travels after the '#' of a link.
 */
import { MELODY_ROWS, MELODY_THREAD, STRIP, VOICE_ROWS } from '../engine/layout.ts'
import type { VoiceGrid } from '../engine/voice.ts'
import { fromBase64, fromUrl64, toBase64 } from './bytes.ts'

/** Every strip packs to the same size, so its length says nothing. */
const STRIP_BYTES = STRIP * (VOICE_ROWS + 1)

export function packStrip(g: VoiceGrid, n: number): Uint8Array<ArrayBuffer> {
  const out = new Uint8Array(STRIP_BYTES)
  const x0 = n * STRIP
  for (let y = 0; y < VOICE_ROWS; y++) for (let x = 0; x < STRIP; x++) out[y * STRIP + x] = g.cells[y * g.cols + x0 + x]
  for (let x = 0; x < STRIP; x++) out[VOICE_ROWS * STRIP + x] = g.melody[x0 + x] + 1
  return out
}

export function unpackStrip(b: Uint8Array, g: VoiceGrid, n: number): void {
  if (b.length !== STRIP_BYTES) throw new Error('strip has the wrong size')
  const x0 = n * STRIP
  for (let y = 0; y < VOICE_ROWS; y++)
    for (let x = 0; x < STRIP; x++) g.cells[y * g.cols + x0 + x] = Math.min(MELODY_THREAD - 1, b[y * STRIP + x])
  for (let x = 0; x < STRIP; x++) g.melody[x0 + x] = Math.min(MELODY_ROWS, b[VOICE_ROWS * STRIP + x]) - 1
}

export const blankGrid = (cols: number): VoiceGrid => ({
  cols,
  cells: new Uint8Array(VOICE_ROWS * cols),
  melody: new Int8Array(cols).fill(-1),
})

const imported = (key: string) =>
  crypto.subtle.importKey('raw', fromUrl64(key), 'AES-GCM', false, ['encrypt', 'decrypt'])

/** `place` ties each box to its spot, so strips cannot be swapped around. */
export async function lock(key: string, place: string, data: Uint8Array<ArrayBuffer>): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const box = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: new TextEncoder().encode(place) },
    await imported(key),
    data,
  )
  const out = new Uint8Array(12 + box.byteLength)
  out.set(iv)
  out.set(new Uint8Array(box), 12)
  return toBase64(out)
}

export async function unlock(key: string, place: string, text: string): Promise<Uint8Array<ArrayBuffer>> {
  const b = fromBase64(text)
  const open = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b.subarray(0, 12), additionalData: new TextEncoder().encode(place) },
    await imported(key),
    b.subarray(12),
  )
  return new Uint8Array(open)
}

export const placeOf = (n: number, strips: number) => `strip ${n} of ${strips}`
