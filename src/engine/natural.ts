/**
 * The two ends of the natural player, either side of its two small networks.
 *
 * `describe` turns a chart into numbers: for each hundredth of a second, how
 * loud each band is and where the harmonics of the melody fall. It adds
 * nothing that is not on the cloth. The first network turns that into a finer
 * picture of speech, the second (Vocos) into waves, and `toSound` adds those up.
 */
import { fft } from './fft.ts'
import { RATE, SPEC, rowToPitch, type VoiceGrid } from './voice.ts'

/** Sound the networks speak, in samples a second. */
export const NATURAL_RATE = 22050
const HOP = 256
const WINDOW = 1024
const BINS = 80
/** Numbers for each frame: outline, harmonics, the shades themselves, voicing, pitch. */
export const FEATURES = BINS * 2 + SPEC.bands + 2
/** Random numbers for each frame, for the hiss in an “s”. */
export const NOISE = 16

const samplesPerColumn = (NATURAL_RATE * SPEC.columnMs) / 1000

/** The Slaney mel scale: straight to 1 kHz, then logarithmic. */
const fromMel = (m: number) => (m < 15 ? (m * 200) / 3 : 1000 * Math.exp(((m - 15) * Math.log(6.4)) / 27))
const MEL_TOP = 15 + (Math.log(8) / Math.log(6.4)) * 27
const edges = Array.from({ length: BINS + 2 }, (_, i) => fromMel((MEL_TOP * i) / (BINS + 1)))

/** Where each fine bin falls among the rows of the chart. */
const place = (() => {
  const mel = (f: number) => 1127 * Math.log(1 + f / 700)
  const lo = mel(SPEC.fMin)
  const hi = mel(SPEC.fMax)
  return Array.from({ length: BINS }, (_, k) => {
    const p = ((mel(edges[k + 1]) - lo) / (hi - lo)) * (SPEC.bands + 1) - 1
    return Math.max(0, Math.min(SPEC.bands - 1.0001, p))
  })
})()

/** The melody, held across gaps and with its steps rounded off. */
function melodyOf(g: VoiceGrid): Float64Array {
  const { cols, melody } = g
  const held = new Float64Array(cols)
  let first = 0
  while (first < cols && melody[first] < 0) first++
  let last = first < cols ? Math.log(rowToPitch(melody[first], SPEC)) : Math.log(140)
  for (let c = 0; c < cols; c++) {
    if (melody[c] >= 0) last = Math.log(rowToPitch(melody[c], SPEC))
    held[c] = last
  }
  const out = new Float64Array(cols)
  for (let c = 0; c < cols; c++) {
    let sum = 0
    let weight = 0
    for (let d = -2; d <= 2; d++) {
      const k = c + d
      if (k < 0 || k >= cols || (melody[c] >= 0 && melody[k] < 0)) continue
      const w = [1, 0.7, 0.25][Math.abs(d)]
      sum += w * held[k]
      weight += w
    }
    out[c] = sum / weight
  }
  return out
}

export const framesOf = (cols: number) => Math.ceil((cols * samplesPerColumn) / HOP)

export function describe(g: VoiceGrid): Float32Array {
  const { cols, cells, melody } = g
  const { bands, levels, rangeDb, tiltDb } = SPEC
  const frames = framesOf(cols)
  const out = new Float32Array(frames * FEATURES)
  const pitch = melodyOf(g)
  const shade = (b: number, c: number) => cells[(bands - 1 - b) * cols + c]
  const db = (b: number, c: number) => {
    const q = shade(b, c)
    return (q ? (q / (levels - 1) - 1) * rangeDb : -rangeDb - 14) - (tiltDb * b) / (bands - 1)
  }
  for (let t = 0; t < frames; t++) {
    const p = Math.max(0, Math.min(cols - 1, (t * HOP + HOP / 2) / samplesPerColumn - 0.5))
    const c0 = Math.floor(p)
    const c1 = Math.min(cols - 1, c0 + 1)
    const u = p - c0
    const mix = (a: number, b: number) => a * (1 - u) + b * u
    const voiced = mix(melody[c0] >= 0 ? 1 : 0, melody[c1] >= 0 ? 1 : 0)
    const hz = Math.exp(mix(pitch[c0], pitch[c1]))
    const o = t * FEATURES
    for (let k = 0; k < BINS; k++) {
      const b = Math.floor(place[k])
      const w = place[k] - b
      out[o + k] = (mix(db(b, c0), db(b, c1)) * (1 - w) + mix(db(b + 1, c0), db(b + 1, c1)) * w) / 20 + 1.5
      const width = (edges[k + 2] - edges[k]) / 2
      out[o + BINS + k] =
        Math.cos((2 * Math.PI * edges[k + 1]) / hz) * Math.exp(-0.5 * ((width / hz) * 1.2) ** 2) * voiced
    }
    // Halves round to even, as they did in training.
    let n = Math.round(p)
    if (p - c0 === 0.5 && n % 2) n--
    for (let b = 0; b < bands; b++) out[o + 2 * BINS + b] = shade(b, n) / (levels - 1)
    out[o + 2 * BINS + bands] = voiced
    out[o + 2 * BINS + bands + 1] = Math.log(hz) - 5
  }
  return out
}

/** Repeatable noise, so a piece says it the same way every time. */
export function noiseFor(frames: number): Float32Array {
  let s = 12345
  const uniform = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0
    return (s + 0.5) / 4294967296
  }
  return Float32Array.from(
    { length: frames * NOISE },
    () => Math.sqrt(-2 * Math.log(uniform())) * Math.cos(2 * Math.PI * uniform()),
  )
}

/**
 * How far the first network's picture is pulled back towards the plain one.
 * Left alone it sounds natural but strays from the outline on the cloth and
 * blurs some words. This much keeps the words and loses none of the smoothness.
 */
const HOLD = 0.3

/** The plain player's sound, as the same kind of picture the network draws. */
function pictureOf(x: Float32Array, frames: number): Float32Array {
  const size = Math.round((WINDOW * RATE) / NATURAL_RATE)
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  const out = new Float32Array(BINS * frames)
  for (let t = 0; t < frames; t++) {
    const from = Math.round(((t * HOP + HOP / 2) * RATE) / NATURAL_RATE - size / 2)
    re.fill(0)
    im.fill(0)
    for (let i = 0; i < size; i++) re[i] = (x[from + i] ?? 0) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / size))
    fft(re, im)
    for (let b = 0; b < BINS; b++) {
      const [lo, mid, hi] = [edges[b], edges[b + 1], edges[b + 2]]
      let sum = 0
      for (let k = Math.ceil((lo * WINDOW) / RATE); k <= Math.min(WINDOW / 2, (hi * WINDOW) / RATE); k++) {
        const f = (k * RATE) / WINDOW
        const w = f < mid ? (f - lo) / (mid - lo) : (hi - f) / (hi - mid)
        sum += w * Math.hypot(re[k], im[k])
      }
      out[b * frames + t] = Math.log(Math.max((2 * sum) / (hi - lo), 1e-5))
    }
  }
  return out
}

/** Hold the network's picture to the outline of the plain sound, in place. */
export function holdTo(mels: Float32Array, plain: Float32Array, frames: number): void {
  const p = pictureOf(plain, frames)
  let top = -Infinity
  for (const v of mels) top = Math.max(top, v)
  const gaps: number[] = []
  for (let i = 0; i < mels.length; i++) if (mels[i] > top - 4) gaps.push(mels[i] - p[i])
  gaps.sort((a, b) => a - b)
  const louder = gaps[gaps.length >> 1] ?? 0
  for (let i = 0; i < mels.length; i++) mels[i] += HOLD * (p[i] + louder - mels[i])
}

/** Inverse short-time Fourier transform of the second network's answer. */
export function toSound(g: VoiceGrid, size: Float32Array, cos: Float32Array, sin: Float32Array): Float32Array {
  const frames = framesOf(g.cols)
  const half = WINDOW / 2
  const long = new Float64Array(frames * HOP + WINDOW)
  const norm = new Float64Array(long.length)
  const hann = Float64Array.from({ length: WINDOW }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / WINDOW))
  const re = new Float64Array(WINDOW)
  const im = new Float64Array(WINDOW)
  for (let t = 0; t < frames; t++) {
    for (let k = 0; k <= half; k++) {
      const i = k * frames + t
      re[k] = size[i] * cos[i]
      im[k] = k % half ? size[i] * sin[i] : 0
      if (k % half) {
        re[WINDOW - k] = re[k]
        im[WINDOW - k] = -im[k]
      }
    }
    fft(re, im, true)
    for (let i = 0; i < WINDOW; i++) {
      long[t * HOP + i] += re[i] * hann[i]
      norm[t * HOP + i] += hann[i] * hann[i]
    }
  }
  const lead = (WINDOW - HOP) / 2
  const out = new Float32Array(Math.round(g.cols * samplesPerColumn))
  const open = gate(g)
  let top = 0
  for (let i = 0; i < out.length; i++) {
    out[i] = (long[i + lead] / Math.max(norm[i + lead], 1e-3)) * open(i / samplesPerColumn - 0.5)
    top = Math.max(top, Math.abs(out[i]))
  }
  // A blank cloth is silent, not very quiet and turned all the way up.
  if (top > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.9 / top
  return out
}

/** Bare cloth says nothing, whatever a network thinks belongs there. */
function gate(g: VoiceGrid): (p: number) => number {
  const sewn = Uint8Array.from({ length: g.cols }, (_, c) => {
    for (let b = 0; b < SPEC.bands; b++) if (g.cells[b * g.cols + c]) return 1
    return 0
  })
  const near = sewn.map((_, c) => (sewn[c] || sewn[c - 1] || sewn[c + 1] ? 1 : 0))
  return (p) => {
    const c = Math.max(0, Math.min(g.cols - 1, p))
    const c0 = Math.floor(c)
    const u = c - c0
    return near[c0] * (1 - u) + near[Math.min(g.cols - 1, c0 + 1)] * u
  }
}
