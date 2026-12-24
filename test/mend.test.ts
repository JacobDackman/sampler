import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'
import { chartOf } from '../src/engine/mend.ts'
import { RATE, decodeVoice, encodeVoice } from '../src/engine/voice.ts'
import { sample } from '../src/lib/samples.ts'
import { gridOf } from '../src/lib/store.ts'

const file = readFileSync(new URL('../src/engine/mend.bin', import.meta.url))
const weights = file.buffer.slice(file.byteOffset, file.byteOffset + file.length) as ArrayBuffer

/** A sample voice after a phone line: 8 kHz mu-law, 280 to 3400 Hz, brought back to 16 kHz as a browser would. */
function call(id: string): Float32Array {
  const u = readFileSync(new URL(`./fixtures/${id}.ulaw`, import.meta.url))
  const y = Float32Array.from(u, (b) => {
    const v = ~b & 255
    const m = (((v & 15) << 3) + 132) << ((v >> 4) & 7)
    return ((v & 128 ? 132 - m : m - 132) / 32768)
  })
  const x = new Float32Array(y.length * 2)
  for (let t = 0; t < x.length; t++) {
    if (t % 2 === 0) x[t] = y[t / 2]
    else
      for (let k = -15; k <= 16; k++) {
        const d = k - 0.5
        const at = (t - 1) / 2 + k
        x[t] += (y[at] ?? 0) * (Math.sin(Math.PI * d) / (Math.PI * d)) * (0.5 + 0.5 * Math.cos((Math.PI * d) / 16))
      }
  }
  return x
}

test.each(['love', 'rest'])('works out what a phone cut from “%s”', (id) => {
  const whole = gridOf(sample(id))
  const x = call(id)
  const plain = encodeVoice(x)
  const { grid, mended } = chartOf(x, weights)
  expect(mended).toBe(true)
  expect(grid.melody).toEqual(plain.melody)
  const off = (cells: Uint8Array) => {
    // The nine highest rows, which a phone does not carry.
    let sum = 0
    for (let r = 0; r < 9; r++)
      for (let c = 0; c < Math.min(grid.cols, whole.cols); c++) sum += Math.abs(cells[r * grid.cols + c] - whole.cells[r * whole.cols + c])
    return sum
  }
  expect(off(grid.cells)).toBeLessThan(0.65 * off(plain.cells))
})

test('leaves a full voice alone', () => {
  const x = decodeVoice(gridOf(sample('paris')))
  const { grid, mended } = chartOf(x, weights)
  expect(mended).toBe(false)
  expect(grid).toEqual(encodeVoice(x))
  expect(x.length).toBeGreaterThan(RATE)
})

test('still makes a chart when the weights did not arrive', () => {
  const x = call('love')
  expect(chartOf(x, null)).toEqual({ grid: encodeVoice(x), mended: false })
})
