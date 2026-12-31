import { readFileSync } from 'node:fs'
import { gunzipSync } from 'node:zlib'
import { describe, expect, test } from 'vitest'
import { drawCloth, type Picture } from '../src/engine/cloth.ts'
import { layPiece, readPiece } from '../src/engine/layout.ts'
import { PhotoError, readPhoto, type Quad } from '../src/engine/photo.ts'
import { threadSet } from '../src/engine/threads.ts'
import { SAMPLES } from '../src/lib/samples.ts'
import { gridOf } from '../src/lib/store.ts'

const cloth = (i: number, margin = 6): Picture => {
  const s = SAMPLES[i]
  return drawCloth(layPiece(gridOf(s)), threadSet(s.set), { cell: 10, margin, seed: i + 3 })
}
const turn = (p: Picture): Picture => {
  const data = new Uint8ClampedArray(p.data.length)
  const n = p.width * p.height
  for (let i = 0; i < n; i++) data.set(p.data.subarray(i * 4, i * 4 + 4), (n - 1 - i) * 4)
  return { ...p, data }
}
const wrong = (i: number, p: Picture, corners?: Quad) => {
  const want = gridOf(SAMPLES[i])
  const got = readPiece(readPhoto(p, corners).piece)
  expect(got.cols).toBe(want.cols)
  return got.cells.reduce((n, v, k) => n + (v !== want.cells[k] ? 1 : 0), 0) / want.cells.length
}

describe('reading a picture of cloth', () => {
  test.each(SAMPLES.map((s, i) => [s.text, i] as const))('“%s”', (_, i) => {
    expect(wrong(i, cloth(i))).toBeLessThan(0.01)
  })
  test('upside down', () => {
    expect(wrong(0, turn(cloth(0)))).toBeLessThan(0.01)
  })
  test('in warm light that falls off to one side', () => {
    const p = cloth(2)
    for (let i = 0; i < p.data.length; i += 4) {
      const k = 0.55 + (0.45 * ((i / 4) % p.width)) / p.width
      p.data[i] *= k
      p.data[i + 1] *= k * 0.92
      p.data[i + 2] *= k * 0.72
    }
    expect(wrong(2, p)).toBeLessThan(0.02)
  })
  // As in the first photo of a real page, printed in black and lying under a lamp: the ink on one side shone back.
  test.each([0.12, -0.12])('with a lamp that shines back from the ink on one side (%f)', (most) => {
    const p = cloth(0)
    for (let i = 0; i < p.data.length; i += 4) {
      const x = ((i / 4) % p.width) / p.width
      const u = Math.abs(most) * (most > 0 ? x : 1 - x)
      const gray = 0.25 * p.data[i] + 0.6 * p.data[i + 1] + 0.15 * p.data[i + 2]
      const lit = u + (1 - u) * (gray / 255) ** 2.2
      p.data.fill(255 * lit ** (1 / 2.2), i, i + 3)
    }
    expect(wrong(0, p)).toBeLessThan(0.02)
  })
  test('with corners placed by hand, roughly', () => {
    const p = cloth(1)
    const [l, t, r, b] = [66, 58, p.width - 62, p.height - 67]
    expect(wrong(1, p, [[l, t], [r, t + 4], [r - 3, b], [l + 5, b]])).toBeLessThan(0.02)
  })
  // A small screenshot of a printed page, 792 by 398, four bits a color. The first border found
  // in it has one corner in the wrong place, and the reader used to stop there and refuse it.
  test('a small screenshot of a printed page', () => {
    const packed = gunzipSync(readFileSync(new URL('./fixtures/screenshot.gz', import.meta.url)))
    const data = new Uint8ClampedArray(792 * 398 * 4).fill(255)
    for (let i = 0; i < 792 * 398 * 3; i++) data[((i / 3) | 0) * 4 + (i % 3)] = (i % 2 ? packed[i >> 1] & 15 : packed[i >> 1] >> 4) * 17
    expect(wrong(SAMPLES.findIndex((s) => s.id === 'paris'), { width: 792, height: 398, data })).toBeLessThan(0.02)
  })
  // The first page on paper: printed at home in black ink, taken with a phone under a lamp. 1200 by 900, 16 grays.
  test('a real printed page', () => {
    const at = (f: string) => gunzipSync(readFileSync(new URL(`./fixtures/${f}.gz`, import.meta.url)))
    const [packed, want] = [at('print'), at('print-cells')]
    const data = new Uint8ClampedArray(1200 * 900 * 4).fill(255)
    for (let i = 0; i < 1200 * 900; i++) data.fill((i % 2 ? packed[i >> 1] >> 4 : packed[i >> 1] & 15) * 17, i * 4, i * 4 + 3)
    const got = readPiece(readPhoto({ width: 1200, height: 900, data }).piece)
    expect(got.cols).toBe(120)
    // It was 28% before the reader took off the shine of the lamp. The whole photo gives 10%, this small one 11%.
    expect(got.cells.reduce((n, v, k) => n + (v !== want[k] ? 1 : 0), 0) / want.length).toBeLessThan(0.13)
  })
  test('says so when there is no piece in the picture', () => {
    const blank: Picture = { width: 400, height: 300, data: new Uint8ClampedArray(400 * 300 * 4).fill(200) }
    expect(() => readPhoto(blank)).toThrow(PhotoError)
    const noise = blank.data.map((_, i) => (i % 4 === 3 ? 255 : (Math.sin(i * 78.233) * 43758.5453) & 255))
    expect(() => readPhoto({ ...blank, data: noise })).toThrow(PhotoError)
  })
})
