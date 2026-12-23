import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import * as ort from 'onnxruntime-web/wasm'
import { beforeAll, describe as group, expect, test } from 'vitest'
import { FEATURES, NATURAL_RATE, NOISE, describe, framesOf, holdTo, noiseFor, toSound } from '../src/engine/natural.ts'
import { RATE, decodeVoice, encodeVoice, type VoiceGrid } from '../src/engine/voice.ts'
import { sample } from '../src/lib/samples.ts'
import { gridOf } from '../src/lib/store.ts'

let shape: ort.InferenceSession
let vocos: ort.InferenceSession
beforeAll(async () => {
  ort.env.wasm.numThreads = 1
  shape = await ort.InferenceSession.create(gunzipSync(readFileSync('public/player/shape.gz')))
  vocos = await ort.InferenceSession.create(gunzipSync(readFileSync('public/player/vocos.gz')))
})

async function speak(g: VoiceGrid): Promise<Float32Array> {
  const n = framesOf(g.cols)
  const { mels } = await shape.run({
    cond: new ort.Tensor('float32', describe(g), [1, n, FEATURES]),
    z: new ort.Tensor('float32', noiseFor(n), [1, n, NOISE]),
  })
  const p = (mels.data as Float32Array).slice()
  holdTo(p, decodeVoice(g), n)
  const r = await vocos.run({ mels: new ort.Tensor('float32', p, mels.dims) })
  return toSound(g, r.mag.data as Float32Array, r.x.data as Float32Array, r.y.data as Float32Array)
}
const power = (x: Float32Array, a: number, b: number) => {
  const s = x.subarray(Math.round(a * NATURAL_RATE), Math.round(b * NATURAL_RATE))
  return Math.sqrt(s.reduce((t, v) => t + v * v, 0) / s.length)
}

group('the natural player', () => {
  const g = gridOf(sample('mother'))
  test('says a piece for as long as the cloth is wide, the same way every time', async () => {
    const [a, b] = [await speak(g), await speak(g)]
    expect(a.length).toBe(Math.round(g.cols * 0.025 * NATURAL_RATE))
    expect(Math.max(...a.map(Math.abs))).toBeCloseTo(0.9, 3)
    expect(a).toEqual(b)
  })
  test('blank cloth is silent', async () => {
    const y = await speak({ cols: 40, cells: new Uint8Array(32 * 40), melody: new Int8Array(40).fill(-1) })
    expect(Math.max(...y.map(Math.abs))).toBe(0)
  })
  test('adds nothing where the cloth is bare', async () => {
    const cells = g.cells.map((v, i) => (i % g.cols < 40 ? v : 0))
    const y = await speak({ cols: g.cols, cells, melody: g.melody.map((v, c) => (c < 40 ? v : -1)) })
    expect(power(y, 0.4, 0.9)).toBeGreaterThan(0.05)
    expect(power(y, 1.1, 2.2)).toBe(0)
  })
  test('keeps the tune and the outline: stitched again, its sound gives nearly the same piece', async () => {
    const y = await speak(g)
    const step = NATURAL_RATE / RATE
    const x = Float32Array.from({ length: g.cols * 400 }, (_, i) => {
      const k = Math.floor(i * step)
      return (y[k] ?? 0) * (1 - (i * step - k)) + (y[k + 1] ?? 0) * (i * step - k)
    })
    const again = encodeVoice(x)
    let tune = 0
    let sung = 0
    g.melody.forEach((v, c) => {
      if (v < 0 || again.melody[c] < 0) return
      sung++
      if (Math.abs(v - again.melody[c]) <= 1) tune++
    })
    expect(sung).toBeGreaterThan(30)
    expect(tune / sung).toBeGreaterThan(0.85)
    const off = g.cells.reduce((t, v, i) => t + Math.abs(v - again.cells[i]), 0) / g.cells.length
    expect(off).toBeLessThan(0.45)
    console.log(`tune ${(tune / sung).toFixed(2)}, shades off by ${off.toFixed(2)} on average`)
  })
})
