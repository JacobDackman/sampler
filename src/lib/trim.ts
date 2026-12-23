/** Finding the words in a recording, in whole strips. */
import { MAX_STRIPS, MIN_STRIPS, STRIP } from '../engine/layout.ts'
import { RATE, SPEC } from '../engine/voice.ts'

/** Samples in one strip: ten columns, a quarter of a second. */
export const STRIP_SAMPLES = (STRIP * SPEC.columnMs * RATE) / 1000
export const STRIP_SECONDS = STRIP_SAMPLES / RATE

export interface Window {
  /** First sample. */
  from: number
  strips: number
}

/** Loudness in 10 ms steps, 0 to 1. */
export function loudness(x: Float32Array, step = RATE / 100): Float32Array {
  const out = new Float32Array(Math.ceil(x.length / step))
  let top = 1e-6
  for (let i = 0; i < out.length; i++) {
    let s = 0
    const a = i * step
    const b = Math.min(x.length, a + step)
    for (let j = a; j < b; j++) s += x[j] * x[j]
    out[i] = Math.sqrt(s / Math.max(1, b - a))
    top = Math.max(top, out[i])
  }
  return out.map((v) => v / top)
}

/** The shortest run of strips that holds the speech, with a little air around it. */
export function findSpeech(x: Float32Array): Window {
  const l = loudness(x)
  const step = RATE / 100
  const quiet = [...l].sort((a, b) => a - b)[Math.floor(l.length * 0.15)] ?? 0
  const bar = Math.max(0.045, Math.min(0.25, quiet * 3))
  let a = l.findIndex((v) => v > bar)
  if (a < 0) return { from: 0, strips: clampStrips(Math.ceil(x.length / STRIP_SAMPLES)) }
  let b = l.length - 1
  while (b > a && l[b] <= bar) b--
  a = Math.max(0, a - 6)
  b = Math.min(l.length, b + 13)
  const strips = clampStrips(Math.ceil(((b - a) * step) / STRIP_SAMPLES))
  const spare = strips * STRIP_SAMPLES - (b - a) * step
  return { from: Math.max(0, Math.round(a * step - Math.max(0, spare) / 2)), strips }
}

export const clampStrips = (n: number) => Math.max(MIN_STRIPS, Math.min(MAX_STRIPS, n))

/** Cut a window out, padded with silence, at a steady level. */
export function cut(x: Float32Array, w: Window): Float32Array {
  const out = new Float32Array(w.strips * STRIP_SAMPLES)
  out.set(x.subarray(w.from, Math.min(x.length, w.from + out.length)))
  // Short fades, so a cut through a sound is not stitched as a click.
  const fade = RATE / 125
  for (let i = 0; i < fade; i++) {
    out[i] *= i / fade
    out[out.length - 1 - i] *= i / fade
  }
  return out
}
