import { expect, test } from 'vitest'
import { layPiece } from '../src/engine/layout.ts'
import { RATE } from '../src/engine/voice.ts'
import { packBits, unpackBits } from '../src/lib/bytes.ts'
import { countSpan, heardUntil, markSpan, stitchedVoice, stripSpan } from '../src/lib/progress.ts'
import { SAMPLES } from '../src/lib/samples.ts'
import { gridOf } from '../src/lib/store.ts'
import { STRIP_SAMPLES, cut, findSpeech, hasWords, justHeard } from '../src/lib/trim.ts'

const tone = (from: number, to: number, total: number) =>
  Float32Array.from({ length: total * RATE }, (_, i) => (i > from * RATE && i < to * RATE ? Math.sin(i / 9) * 0.4 : Math.sin(i * 7.7) * 0.001))

test('finds the words and leaves the silence', () => {
  const w = findSpeech(tone(2, 3.1, 6))
  expect(w.from / RATE).toBeLessThanOrEqual(2)
  expect((w.from + w.strips * STRIP_SAMPLES) / RATE).toBeGreaterThanOrEqual(3.1)
  expect(w.strips).toBeLessThanOrEqual(7)
})
test('of a long recording, takes the sentences that fit whole', () => {
  const x = tone(1, 3.2, 12)
  tone(3.7, 7, 12).forEach((v, i) => (x[i] = Math.abs(v) > 0.01 ? v : x[i]))
  const w = findSpeech(x)
  expect(w.from / RATE).toBeLessThanOrEqual(1)
  const end = (w.from + w.strips * STRIP_SAMPLES) / RATE
  expect(end).toBeGreaterThanOrEqual(3.2)
  expect(end).toBeLessThan(3.7)
})
test('never asks for more or less than a piece can hold', () => {
  expect(findSpeech(tone(0, 7, 7)).strips).toBe(16)
  expect(findSpeech(tone(1, 1.05, 2)).strips).toBeGreaterThanOrEqual(2)
  expect(findSpeech(new Float32Array(100)).strips).toBe(2)
  expect(cut(new Float32Array(100), { from: 0, strips: 3 }).length).toBe(3 * STRIP_SAMPLES)
})
test('keeps the words that were just heard, however long the recording', () => {
  const w = justHeard(tone(150, 152, 180), 152.4 * RATE)
  expect(w.from / RATE).toBeGreaterThan(149.5)
  expect(w.from / RATE).toBeLessThanOrEqual(150)
  expect((w.from + w.strips * STRIP_SAMPLES) / RATE).toBeGreaterThanOrEqual(152)
  expect(justHeard(tone(0.2, 0.9, 10), 0.5 * RATE).from).toBeLessThanOrEqual(0.2 * RATE)
})
test('stops at the pause before the last sentence', () => {
  const x = tone(1, 3, 12)
  tone(4, 5.5, 12).forEach((v, i) => (x[i] = Math.abs(v) > 0.01 ? v : x[i]))
  const w = justHeard(x, 5.9 * RATE)
  expect(w.from / RATE).toBeGreaterThan(3)
  expect(w.from / RATE).toBeLessThanOrEqual(4)
  expect((w.from + w.strips * STRIP_SAMPLES) / RATE).toBeGreaterThanOrEqual(5.5)
})
test('tells words from the hiss between them', () => {
  const x = tone(2, 3, 20)
  expect(hasWords(x, { from: 2.5 * RATE, strips: 4 })).toBe(true)
  expect(hasWords(x, { from: 8 * RATE, strips: 16 })).toBe(false)
})
test('strips cover the cloth exactly once', () => {
  const p = layPiece(gridOf(SAMPLES[0]))
  const n = p.cols / 10
  const all = p.threads.filter(Boolean).length
  let done: Uint8Array = new Uint8Array(p.threads.length)
  let sum = 0
  for (let i = 0; i < n; i++) {
    sum += countSpan(p, done, stripSpan(i, n)).all
    done = markSpan(p, done, stripSpan(i, n), 1)
  }
  expect(sum).toBe(all)
  expect(done.filter(Boolean).length).toBe(all)
  expect(unpackBits(packBits(done), done.length)).toEqual(done)
})
test('the voice reaches as far as the thread does', () => {
  const g = gridOf(SAMPLES[0])
  const p = layPiece(g)
  const none: Uint8Array = new Uint8Array(p.threads.length)
  expect(heardUntil(stitchedVoice(g, none))).toBe(0)
  const two = markSpan(p, markSpan(p, none, stripSpan(0, 11), 1), stripSpan(1, 11), 1)
  expect(heardUntil(stitchedVoice(g, two))).toBeLessThanOrEqual(20)
  expect(stitchedVoice(g, none.map(() => 1))).toEqual(g)
})
