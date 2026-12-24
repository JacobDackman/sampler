/**
 * Voices that came through a phone.
 *
 * A phone line carries roughly 300 to 3400 Hz. The rest of the voice is gone
 * from a voicemail, so its chart would have bare rows at the top and bottom,
 * and an "s" would vanish completely. This network listens to what the phone
 * did let through, a second or so around every column, and works out which
 * threads belong in the missing rows. It learned that from people reading
 * aloud (LibriTTS-R), with and without a phone line.
 *
 * It runs once, when the chart is made. What it fills in is a guess, but it is
 * stitched: the chart still holds everything that will be heard.
 */
import { fft } from './fft.ts'
import { SPEC, bandEdges, encodeVoice, hann, type EncodeDebug, type VoiceGrid } from './voice.ts'

const BANDS = SPEC.bands
const LEVELS = SPEC.levels
const COLUMN = 400
/** Two looks per column, 64 bands of 62.5 Hz each. */
const HOP = COLUMN / 2
const FINE = 64
const INPUTS = 2 * FINE
const REACH = [1, 2, 4, 8, 16, 1, 2, 4]

/** Bands a phone does not carry: centred below 300 Hz or above 3400 Hz. */
const edges = bandEdges(SPEC)
const lost = (b: number) => edges[b + 1] < 300 || edges[b + 1] > 3400

export interface Charted {
  grid: VoiceGrid
  /** The voice came through a phone, and its missing rows were worked out. */
  mended: boolean
}

/** The chart of a voice, mended first if the voice came through a phone. */
export function chartOf(x: Float32Array, weights: ArrayBuffer | null): Charted {
  const heard: Partial<EncodeDebug> = {}
  const grid = encodeVoice(x, SPEC, heard)
  if (!weights || !throughPhone(heard.db!, heard.topDb!, grid.cols)) return { grid, mended: false }
  return { grid: { ...grid, cells: mend(x, grid, weights) }, mended: true }
}

/** True when there is next to nothing above 4.4 kHz, even in the loudest moments up there. */
function throughPhone(db: Float64Array, topDb: number, cols: number): boolean {
  const high = Float64Array.from(db.subarray(27 * cols, BANDS * cols)).sort()
  return high[Math.floor(high.length * 0.95)] < topDb - SPEC.rangeDb
}

/** The voiceprint with the rows a phone lost worked out from the sound. The rows it kept stay as they were heard. */
function mend(x: Float32Array, grid: VoiceGrid, weights: ArrayBuffer): Uint8Array {
  const n = grid.cols
  const read = reader(weights)
  const width = new Uint32Array(weights, 0, 1)[0]
  let h = relu(conv(look(x, n), INPUTS, width, n, 5, 1, read))
  for (const reach of REACH) {
    const y = relu(conv(h, width, width, n, 3, reach, read))
    for (let i = 0; i < h.length; i++) y[i] += h[i]
    h = y
  }
  const score = conv(h, width, BANDS * LEVELS, n, 1, 1, read)
  const cells = grid.cells.slice()
  for (let b = 0; b < BANDS; b++) {
    if (!lost(b)) continue
    for (let c = 0; c < n; c++) {
      let sum = 0
      let mean = 0
      for (let v = 0; v < LEVELS; v++) {
        const p = Math.exp(score[(b * LEVELS + v) * n + c])
        sum += p
        mean += p * v
      }
      cells[(BANDS - 1 - b) * n + c] = Math.round(mean / sum)
    }
  }
  return cells
}

/** What the network sees: loudness up to 4 kHz, 0 to 1 over 60 dB. */
function look(x: Float32Array, cols: number): Float32Array {
  const N = 512
  const w = hann(COLUMN)
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  const db = new Float64Array(2 * cols * FINE)
  for (let f = 0; f < 2 * cols; f++) {
    re.fill(0)
    im.fill(0)
    const start = f * HOP + HOP / 2 - COLUMN / 2
    for (let i = 0; i < COLUMN; i++) re[i] = (x[start + i] ?? 0) * w[i]
    fft(re, im)
    for (let k = 0; k < FINE; k++) {
      const p = re[2 * k] ** 2 + im[2 * k] ** 2 + re[2 * k + 1] ** 2 + im[2 * k + 1] ** 2
      db[f * FINE + k] = 10 * Math.log10(p + 1e-12)
    }
  }
  const top = Float64Array.from(db).sort()[Math.floor((db.length - 1) * 0.99)]
  const out = new Float32Array(INPUTS * cols)
  for (let c = 0; c < cols; c++)
    for (let k = 0; k < INPUTS; k++) out[k * cols + c] = Math.max(0, Math.min(1.15, (db[c * INPUTS + k] - top) / 60 + 1))
  return out
}

type Read = (count: number) => Float32Array

/** The file: width, then for every block of weights its scale and one signed byte per weight, padded to four. */
function reader(file: ArrayBuffer): Read {
  let at = 4
  return (count) => {
    const scale = new Float32Array(file, at, 1)[0]
    const bytes = new Int8Array(file, at + 4, count)
    at += 4 + 4 * Math.ceil(count / 4)
    return Float32Array.from(bytes, (v) => v * scale)
  }
}

function conv(x: Float32Array, from: number, to: number, n: number, size: number, step: number, read: Read) {
  const w = read(to * from * size)
  const bias = read(to)
  const y = new Float32Array(to * n)
  const half = (size - 1) / 2
  for (let o = 0; o < to; o++) {
    const row = y.subarray(o * n, (o + 1) * n).fill(bias[o])
    for (let i = 0; i < from; i++)
      for (let k = 0; k < size; k++) {
        const g = w[(o * from + i) * size + k]
        const shift = (k - half) * step
        const end = Math.min(n, n - shift)
        for (let t = Math.max(0, -shift); t < end; t++) row[t] += g * x[i * n + t + shift]
      }
  }
  return y
}

function relu(x: Float32Array): Float32Array {
  for (let i = 0; i < x.length; i++) if (x[i] < 0) x[i] = 0
  return x
}
