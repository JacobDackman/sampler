/** Loads and runs the natural player's two networks, inside the worker. */
import * as ort from 'onnxruntime-web/wasm'
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url'
import { FEATURES, NATURAL_RATE, NOISE, describe, framesOf, holdTo, noiseFor, toSound } from '../engine/natural.ts'
import { RATE, decodeVoice, type VoiceGrid } from '../engine/voice.ts'

export interface Sound {
  samples: Float32Array
  rate: number
}

/** Bump this when a file in public/player changes. */
const VERSION = '1'
const FILES = [`/player/shape.onnx?${VERSION}`, `/player/vocos.onnx?${VERSION}`, wasm]
const BYTES = __PLAYER_BYTES__

type Nets = { shape: ort.InferenceSession; vocos: ort.InferenceSession }
let nets: Promise<Nets> | null = null

async function load(onShare: (share: number) => void): Promise<Nets> {
  const shelf = await caches.open('player').catch(() => null)
  const got = FILES.map(() => 0)
  const parts = await Promise.all(
    FILES.map(async (url, i) => {
      const kept = await shelf?.match(url)
      if (kept) {
        got[i] = BYTES[i]
        return kept.arrayBuffer()
      }
      const r = await fetch(url)
      if (!r.ok || !r.body) throw new Error(`${url} did not load`)
      const chunks: Uint8Array<ArrayBuffer>[] = []
      const reader = r.body.getReader()
      for (;;) {
        const { done, value } = await reader.read()
        if (done) break
        chunks.push(value)
        got[i] += value.length
        onShare(Math.min(1, got.reduce((a, b) => a + b) / BYTES.reduce((a, b) => a + b)))
      }
      const blob = new Blob(chunks)
      await shelf?.put(url, new Response(blob)).catch(() => {})
      return blob.arrayBuffer()
    }),
  )
  // Drop files of earlier versions.
  const names = new Set(FILES.map((f) => new URL(f, location.origin).href))
  for (const k of (await shelf?.keys()) ?? []) if (!names.has(k.url)) await shelf?.delete(k)

  ort.env.wasm.numThreads = 1
  ort.env.wasm.wasmBinary = parts[2]
  const [shape, vocos] = [await ort.InferenceSession.create(parts[0]), await ort.InferenceSession.create(parts[1])]
  onShare(1)
  return { shape, vocos }
}

/** Fetch the player ahead of time. Failing is fine: the plain one still works. */
export function ready(onShare: (share: number) => void): Promise<Nets> {
  nets ??= load(onShare).catch((e) => {
    nets = null
    throw e
  })
  return nets
}

export const speakPlain = (g: VoiceGrid): Sound => ({ samples: decodeVoice(g), rate: RATE })

export async function speak(g: VoiceGrid, onShare: (share: number) => void): Promise<Sound> {
  let n: Nets
  try {
    n = await ready(onShare)
  } catch {
    return speakPlain(g)
  }
  const frames = framesOf(g.cols)
  const { mels } = await n.shape.run({
    cond: new ort.Tensor('float32', describe(g), [1, frames, FEATURES]),
    z: new ort.Tensor('float32', noiseFor(frames), [1, frames, NOISE]),
  })
  const data = (t: ort.Tensor) => t.data as Float32Array
  const picture = data(mels).slice()
  holdTo(picture, decodeVoice(g), frames)
  const { mag, x, y } = await n.vocos.run({ mels: new ort.Tensor('float32', picture, mels.dims) })
  return { samples: toSound(g, data(mag), data(x), data(y)), rate: NATURAL_RATE }
}
