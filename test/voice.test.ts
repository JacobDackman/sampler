import { readFileSync } from 'node:fs'
import { describe, expect, test } from 'vitest'
import { MELODY_ROWS, SHADES, VOICE_ROWS, layPiece, readPiece } from '../src/engine/layout.ts'
import { RATE, decodeVoice, encodeVoice, trackPitch, SPEC } from '../src/engine/voice.ts'
import { SAMPLES } from '../src/lib/samples.ts'
import { gridOf, packGrid } from '../src/lib/store.ts'

/** A vowel-like buzz: harmonics of `hz` with one strong band. */
function buzz(hz: number, seconds: number, formant = 700): Float32Array {
  const x = new Float32Array(seconds * RATE)
  for (let h = 1; h * hz < 5000; h++) {
    const g = 0.3 * Math.exp(-(((h * hz - formant) / 400) ** 2)) + 0.01
    for (let i = 0; i < x.length; i++) x[i] += g * Math.sin((2 * Math.PI * h * hz * i) / RATE + h)
  }
  return x
}
const middle = (f: Float64Array) => {
  const v = [...f].filter((p) => p > 0).sort((a, b) => a - b)
  return v[v.length >> 1]
}

describe('voice to stitches and back', () => {
  test.each([95, 140, 220, 310])('keeps the pitch of a %i Hz voice', (hz) => {
    const back = decodeVoice(encodeVoice(buzz(hz, 1)))
    // One melody row is about 13 percent, so half a row either way.
    expect(Math.abs(Math.log(middle(trackPitch(back, SPEC)) / hz))).toBeLessThan(0.075)
  })
  test('puts loud bands low for a low vowel and high for a hiss', () => {
    const centre = (x: Float32Array) => {
      const g = encodeVoice(x)
      let s = 0
      let n = 0
      g.cells.forEach((v, i) => {
        s += v * Math.floor(i / g.cols)
        n += v
      })
      return s / n
    }
    const hiss = Float32Array.from({ length: RATE }, (_, i) => Math.sin(i * i * 12.9898) * 0.2)
    const sharp = hiss.map((v, i) => (i ? v - hiss[i - 1] : v))
    expect(centre(sharp)).toBeLessThan(centre(buzz(120, 1, 500)))
  })
  test('gives the same stitches every time, within range', () => {
    const x = buzz(150, 1)
    const [a, b] = [encodeVoice(x), encodeVoice(x)]
    expect(a).toEqual(b)
    expect(a.cols).toBe(40)
    expect(Math.max(...a.cells)).toBe(SHADES)
    expect(a.cells.length).toBe(40 * VOICE_ROWS)
    expect(Math.max(...a.melody)).toBeLessThan(MELODY_ROWS)
  })
  test('silence is bare and decodes to silence, not to noise or NaN', () => {
    const y = decodeVoice({ cols: 40, cells: new Uint8Array(40 * VOICE_ROWS), melody: new Int8Array(40).fill(-1) })
    expect(y.length).toBe(RATE)
    expect(Math.max(...y.map(Math.abs))).toBeLessThan(0.005)
    expect(encodeVoice(new Float32Array(RATE)).cells.every((v) => v === 0)).toBe(true)
  })
  test('a piece holds exactly the grid it was made from', () => {
    for (const s of SAMPLES) {
      const g = gridOf(s)
      expect(readPiece(layPiece(g))).toEqual(g)
      expect(gridOf(packGrid(g))).toEqual(g)
    }
  })
  test('the originals of the samples are there to compare', () => {
    for (const s of SAMPLES) expect(readFileSync(`public/voices/${s.id}.mp3`).length).toBeGreaterThan(4000)
  })
})
