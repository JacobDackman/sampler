/**
 * The voice codec: a few seconds of speech <-> a small grid of thread levels.
 *
 * Every column is one moment in time. Every row of the voiceprint is one band
 * of pitch, low at the bottom. The color of a stitch is how loud that band is
 * at that moment. A separate band holds the melody line: at most one stitch per
 * column, whose height is the pitch of the voice.
 *
 * Nothing else is stored. Decoding uses only the grid: no recording, no lookup,
 * no model of what speech should sound like.
 */
import { fft } from './fft.ts'

export const RATE = 16000

export interface CodecSpec {
  /** Rows of the voiceprint. */
  bands: number
  /** Milliseconds of sound in one column. */
  columnMs: number
  /** Levels per stitch, bare cloth included. */
  levels: number
  /** Loudness range covered by the levels, in dB. */
  rangeDb: number
  /** Boost from the lowest to the highest band, in dB, so consonants survive. */
  tiltDb: number
  fMin: number
  fMax: number
  /** Rows of the melody line. */
  pitchRows: number
  pitchMin: number
  pitchMax: number
}

export const SPEC: CodecSpec = {
  bands: 32,
  columnMs: 25,
  levels: 5,
  rangeDb: 45,
  tiltDb: 12,
  fMin: 80,
  fMax: 7000,
  pitchRows: 14,
  pitchMin: 75,
  pitchMax: 400,
}

/** The whole message. `cells` is row-major, row 0 = highest band. */
export interface VoiceGrid {
  cols: number
  /** bands * cols values, 0 = bare cloth, levels-1 = darkest thread. */
  cells: Uint8Array
  /** One value per column: melody row counted from the bottom, or -1 for none. */
  melody: Int8Array
}

const hzToMel = (f: number) => 1127 * Math.log(1 + f / 700)
const melToHz = (m: number) => 700 * (Math.exp(m / 1127) - 1)

/** Band centres in Hz, lowest first, plus the two outer edges. */
export function bandEdges(spec: CodecSpec): Float64Array {
  const lo = hzToMel(spec.fMin)
  const hi = hzToMel(spec.fMax)
  const e = new Float64Array(spec.bands + 2)
  for (let i = 0; i < e.length; i++) e[i] = melToHz(lo + ((hi - lo) * i) / (spec.bands + 1))
  return e
}

export function hann(n: number): Float64Array {
  const w = new Float64Array(n)
  for (let i = 0; i < n; i++) w[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * (i + 0.5)) / n)
  return w
}

/* ------------------------------------------------------------------ pitch */

const PITCH_HOP = 160 // 10 ms

/** Pitch track in Hz every 10 ms, 0 where unvoiced. Normalised correlation + Viterbi. */
export function trackPitch(x: Float32Array, spec: CodecSpec): Float64Array {
  const minLag = Math.floor(RATE / spec.pitchMax)
  const maxLag = Math.ceil(RATE / spec.pitchMin)
  const win = 480 // 30 ms
  const frames = Math.max(1, Math.floor(x.length / PITCH_HOP))
  // Low-pass a little: pitch lives below 1 kHz.
  const y = new Float64Array(x.length)
  let a = 0
  let b = 0
  const k = 1 - Math.exp((-2 * Math.PI * 900) / RATE)
  for (let i = 0; i < x.length; i++) {
    a += k * (x[i] - a)
    b += k * (a - b)
    y[i] = b
  }
  let peak = 1e-9
  for (let i = 0; i < y.length; i++) peak = Math.max(peak, Math.abs(y[i]))

  const N = 12
  const cand: { f: number; s: number }[][] = []
  for (let t = 0; t < frames; t++) {
    const c = t * PITCH_HOP + PITCH_HOP / 2
    const s0 = Math.round(c - (win + maxLag) / 2)
    const at = (i: number) => (i >= 0 && i < y.length ? y[i] : 0)
    let e0 = 0
    for (let i = 0; i < win; i++) e0 += at(s0 + i) ** 2
    const r = new Float64Array(maxLag + 2)
    let e1 = 0
    for (let i = 0; i < win; i++) e1 += at(s0 + minLag - 1 + i) ** 2
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0
      for (let i = 0; i < win; i++) s += at(s0 + i) * at(s0 + lag + i)
      r[lag] = s / Math.sqrt(e0 * e1 + 1e-9 * peak * peak * win * win)
      e1 += at(s0 + lag + win) ** 2 - at(s0 + lag) ** 2
    }
    const loud = Math.sqrt(e0 / win) / peak
    const list: { f: number; s: number }[] = [{ f: 0, s: loud < 0.02 ? 1 : 0.42 }]
    for (let lag = minLag; lag <= maxLag; lag++) {
      if (r[lag] > 0.3 && r[lag] >= r[lag - 1] && r[lag] > r[lag + 1]) {
        const d = (r[lag - 1] - r[lag + 1]) / (2 * (r[lag - 1] - 2 * r[lag] + r[lag + 1]) || 1)
        // Small preference for the shorter period, against octave-down errors.
        list.push({ f: RATE / (lag + d), s: r[lag] - 0.0006 * (lag - minLag) })
      }
    }
    list.sort((p, q) => q.s - p.s)
    const top = list.slice(0, N)
    if (!top.some((p) => p.f === 0)) top.push(list.find((p) => p.f === 0)!)
    cand.push(top)
  }
  const cost: number[][] = [cand[0].map((c) => c.s)]
  const from: number[][] = [cand[0].map(() => 0)]
  for (let t = 1; t < frames; t++) {
    cost.push([])
    from.push([])
    for (const c of cand[t]) {
      let best = -Infinity
      let bi = 0
      cand[t - 1].forEach((p, i) => {
        let pen = 0
        if ((p.f === 0) !== (c.f === 0)) pen = 0.14
        else if (p.f && c.f) pen = 1.1 * Math.abs(Math.log2(p.f / c.f))
        const v = cost[t - 1][i] - pen
        if (v > best) {
          best = v
          bi = i
        }
      })
      cost[t].push(best + c.s)
      from[t].push(bi)
    }
  }
  const out = new Float64Array(frames)
  let j = cost[frames - 1].indexOf(Math.max(...cost[frames - 1]))
  for (let t = frames - 1; t >= 0; t--) {
    out[t] = cand[t][j].f
    j = from[t][j]
  }
  return out
}

/* ----------------------------------------------------------------- encode */

export interface EncodeDebug {
  topDb: number
  /** Loudness of every band at every moment, lowest band first, before rounding to threads. */
  db: Float64Array
  pitch: Float64Array
}

/** Far below the faintest recording the app accepts. */
const SILENT_DB = -50

export function encodeVoice(x: Float32Array, spec: CodecSpec = SPEC, debug?: Partial<EncodeDebug>): VoiceGrid {
  const hop = Math.round((RATE * spec.columnMs) / 1000)
  const cols = Math.max(1, Math.ceil(x.length / hop))
  const pitch = trackPitch(x, spec)
  const N = 1024
  const winLen = 400 // 25 ms
  const w = hann(winLen)
  const sub = 4 // analysis frames per column
  const edges = bandEdges(spec)
  const binHz = RATE / N
  const db = new Float64Array(spec.bands * cols)
  const re = new Float64Array(N)
  const im = new Float64Array(N)
  const melody = new Int8Array(cols).fill(-1)
  for (let c = 0; c < cols; c++) {
    // The column's pitch: median of its voiced 10 ms frames, if most are voiced.
    const t0 = Math.floor((c * hop) / PITCH_HOP)
    const t1 = Math.max(t0 + 1, Math.ceil(((c + 1) * hop) / PITCH_HOP))
    const fr = Array.from(pitch.slice(t0, t1))
    const v = fr.filter((f) => f > 0).sort((p, q) => p - q)
    const f0 = v.length * 2 >= Math.max(1, fr.length) && v.length ? v[v.length >> 1] : 0
    if (f0) melody[c] = pitchToRow(f0, spec)

    const pow = new Float64Array(N / 2 + 1)
    for (let s = 0; s < sub; s++) {
      const start = Math.round(c * hop + ((s + 0.5) * hop) / sub - winLen / 2)
      re.fill(0)
      im.fill(0)
      for (let i = 0; i < winLen; i++) {
        const k = start + i
        if (k >= 0 && k < x.length) re[i] = x[k] * w[i]
      }
      fft(re, im)
      for (let i = 0; i <= N / 2; i++) pow[i] += (re[i] ** 2 + im[i] ** 2) / sub
    }
    // Smooth over one harmonic spacing: the melody line carries the harmonics,
    // so the voiceprint only has to carry their outline.
    const env = f0 ? boxSmooth(pow, f0 / binHz) : pow
    for (let b = 0; b < spec.bands; b++) {
      let num = 0
      let den = 0
      const [l, m, h] = [edges[b], edges[b + 1], edges[b + 2]]
      for (let i = Math.max(0, Math.floor(l / binHz)); i <= Math.min(N / 2, Math.ceil(h / binHz)); i++) {
        const f = i * binHz
        const g = f < m ? (f - l) / (m - l) : (h - f) / (h - m)
        if (g > 0) {
          num += g * env[i]
          den += g
        }
      }
      if (!den) {
        num = env[Math.round(m / binHz)]
        den = 1
      }
      db[b * cols + c] = 10 * Math.log10(num / den + 1e-12) + (spec.tiltDb * b) / (spec.bands - 1)
    }
  }
  const sorted = Float64Array.from(db).sort()
  // The loudest thread goes to the loudest moments, unless there is no sound at all.
  const top = Math.max(SILENT_DB, sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * 0.993))])
  const cells = new Uint8Array(spec.bands * cols)
  const L = spec.levels - 1
  for (let b = 0; b < spec.bands; b++) {
    for (let c = 0; c < cols; c++) {
      const q = Math.round(((db[b * cols + c] - (top - spec.rangeDb)) / spec.rangeDb) * L)
      cells[(spec.bands - 1 - b) * cols + c] = Math.max(0, Math.min(L, q))
    }
  }
  if (debug) {
    debug.topDb = top
    debug.db = db
    debug.pitch = pitch
  }
  return { cols, cells, melody }
}

function boxSmooth(p: Float64Array, width: number): Float64Array {
  const n = p.length
  const cum = new Float64Array(n + 1)
  for (let i = 0; i < n; i++) cum[i + 1] = cum[i] + p[i]
  const at = (x: number) => {
    const c = Math.max(0, Math.min(n, x))
    const i = Math.floor(c)
    return i >= n ? cum[n] : cum[i] + (c - i) * p[i]
  }
  const out = new Float64Array(n)
  for (let i = 0; i < n; i++) {
    const a = Math.max(0, i + 0.5 - width / 2)
    const b = Math.min(n, i + 0.5 + width / 2)
    out[i] = (at(b) - at(a)) / (b - a)
  }
  return out
}

export function pitchToRow(f: number, spec: CodecSpec): number {
  const r = (Math.log(f / spec.pitchMin) / Math.log(spec.pitchMax / spec.pitchMin)) * (spec.pitchRows - 1)
  return Math.max(0, Math.min(spec.pitchRows - 1, Math.round(r)))
}

export function rowToPitch(r: number, spec: CodecSpec): number {
  return spec.pitchMin * Math.pow(spec.pitchMax / spec.pitchMin, r / (spec.pitchRows - 1))
}

/* ----------------------------------------------------------------- decode */

/** Small deterministic noise source, so a piece always sounds the same. */
function noiseSource(seed: number) {
  let s = seed >>> 0
  return () => {
    let u = 0
    for (let i = 0; i < 4; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0
      u += s / 4294967296
    }
    return (u - 2) * Math.sqrt(3)
  }
}

/**
 * How much of a vowel is breath, by pitch: pairs of Hz and share of the power.
 * Too much breath low down sounds scratchy; too little higher up, metallic.
 * Tuned on recordings of real readers, then checked for lost words.
 */
const BREATH = [
  [0, 0.002],
  [300, 0.003],
  [750, 0.03],
  [1500, 0.15],
  [2500, 0.28],
  [3500, 0.4],
  [4750, 0.75],
  [6250, 0.95],
  [8000, 1],
]

function breathAt(f: number): number {
  let j = 0
  while (j < BREATH.length - 2 && f > BREATH[j + 1][0]) j++
  const [[f0, a], [f1, b]] = [BREATH[j], BREATH[j + 1]]
  return a + ((b - a) * (f - f0)) / (f1 - f0)
}

/** In a vowel, this much of the breath comes in puffs, one per beat of the throat. */
const PUFF = 0.35

/**
 * A small, fixed smear in time that grows with pitch, up to about
 * half a millisecond. A throat never fires every harmonic at the same instant.
 */
function smear(half: number, binHz: number): Float64Array {
  const rnd = noiseSource(99)
  const out = new Float64Array(half + 1)
  let delay = 0
  for (let i = 1; i <= half; i++) {
    delay = 0.97 * delay + 0.24 * rnd()
    out[i] = out[i - 1] - 2 * Math.PI * binHz * delay * 0.0005 * Math.min(1, (i * binHz) / 2500)
  }
  return out
}

export function decodeVoice(g: VoiceGrid, spec: CodecSpec = SPEC): Float32Array {
  const hop = Math.round((RATE * spec.columnMs) / 1000)
  const len = g.cols * hop
  const L = spec.levels - 1
  const { bands } = spec

  /* 1. Melody per sample: smooth the staircase, and hold it across gaps. */
  const f0 = new Float64Array(g.cols)
  const voiced = new Float64Array(g.cols)
  for (let c = 0; c < g.cols; c++) {
    if (g.melody[c] >= 0) {
      f0[c] = Math.log(rowToPitch(g.melody[c], spec))
      voiced[c] = 1
    }
  }
  const held = holdAcrossGaps(f0, voiced)
  const smooth = new Float64Array(g.cols)
  for (let c = 0; c < g.cols; c++) {
    let s = 0
    let w = 0
    for (let d = -2; d <= 2; d++) {
      const k = c + d
      if (k < 0 || k >= g.cols) continue
      const ww = [1, 0.7, 0.25][Math.abs(d)] * (voiced[k] || !voiced[c] ? 1 : 0)
      s += ww * held[k]
      w += ww
    }
    smooth[c] = s / w
  }

  /* 2. Excitation: a flat-spectrum buzz at the melody's pitch, plus breath. */
  const buzz = new Float64Array(len)
  const breath = new Float64Array(len)
  const puffs = new Float64Array(len)
  const rnd = noiseSource(7)
  let phase = 0
  for (let i = 0; i < len; i++) {
    const p = i / hop - 0.5
    const c0 = Math.max(0, Math.min(g.cols - 1, Math.floor(p)))
    const c1 = Math.min(g.cols - 1, c0 + 1)
    const u = Math.max(0, Math.min(1, p - c0))
    const f = Math.exp(smooth[c0] * (1 - u) + smooth[c1] * u)
    phase += f / RATE
    if (phase >= 1) phase -= 1
    const K = Math.floor(Math.min(7600, spec.fMax * 1.05) / f)
    // Closed form of a sum of K equal cosines.
    const h = Math.PI * phase
    const sn = Math.sin(h)
    const sum = Math.abs(sn) < 1e-6 ? K : (Math.sin(h * (2 * K + 1)) / sn - 1) / 2
    buzz[i] = sum * Math.sqrt(2 * f)
    breath[i] = rnd() * Math.sqrt(RATE / 2)
    // The mean of cos⁴ is 3/8, so this keeps the breath as loud as it was.
    puffs[i] = breath[i] * Math.sqrt(1 - PUFF + (PUFF * Math.cos(h) ** 4 * 8) / 3)
  }

  /* 3. Shape both by the stitched outline. */
  const N = 1024
  const winLen = 480
  const step = 80
  const w = hann(winLen)
  const edges = bandEdges(spec)
  const melC = new Float64Array(bands)
  for (let b = 0; b < bands; b++) melC[b] = hzToMel(edges[b + 1])
  const half = N / 2
  const loB = new Int32Array(half + 1)
  const fr = new Float64Array(half + 1)
  for (let i = 0; i <= half; i++) {
    const m = hzToMel((i * RATE) / N)
    const b = ((m - melC[0]) / (melC[bands - 1] - melC[0])) * (bands - 1)
    const cl = Math.max(0, Math.min(bands - 1.0001, b))
    loB[i] = Math.floor(cl)
    fr[i] = cl - loB[i]
  }
  const levelDb = new Float64Array(spec.levels)
  for (let q = 0; q <= L; q++) levelDb[q] = q === 0 ? -spec.rangeDb - 14 : (q / L - 1) * spec.rangeDb
  const colDb = new Float64Array(bands * g.cols)
  for (let b = 0; b < bands; b++)
    for (let c = 0; c < g.cols; c++)
      colDb[b * g.cols + c] = levelDb[g.cells[(bands - 1 - b) * g.cols + c]] - (spec.tiltDb * b) / (bands - 1)

  const out = new Float64Array(len + winLen)
  const norm = new Float64Array(len + winLen)
  const ar = new Float64Array(N)
  const ai = new Float64Array(N)
  const cr = new Float64Array(N)
  const ci = new Float64Array(N)
  const band = new Float64Array(bands)
  const env = new Float64Array(half + 1)
  const airy = Float64Array.from({ length: half + 1 }, (_, i) => breathAt((i * RATE) / N))
  const late = smear(half, RATE / N)
  for (let s = -winLen / 2; s < len; s += step) {
    const p = (s + winLen / 2) / hop - 0.5
    const c0 = Math.max(0, Math.min(g.cols - 1, Math.floor(p)))
    const c1 = Math.min(g.cols - 1, c0 + 1)
    const u = Math.max(0, Math.min(1, p - c0))
    for (let b = 0; b < bands; b++) band[b] = colDb[b * g.cols + c0] * (1 - u) + colDb[b * g.cols + c1] * u
    const v = voiced[c0] * (1 - u) + voiced[c1] * u
    for (let i = 0; i <= half; i++) env[i] = band[loB[i]] * (1 - fr[i]) + band[loB[i] + 1] * fr[i]

    // Minimum-phase version of the outline: sounds like a throat, not a filter bank.
    for (let i = 0; i <= half; i++) {
      cr[i] = (env[i] * Math.LN10) / 20
      if (i > 0 && i < half) cr[N - i] = cr[i]
    }
    ci.fill(0)
    fft(cr, ci, true)
    for (let i = 1; i < half; i++) {
      cr[i] *= 2
      cr[N - i] = 0
      ci[N - i] = 0
      ci[i] = 0
    }
    ci[0] = 0
    ci[half] = 0
    fft(cr, ci)

    ar.fill(0)
    ai.fill(0)
    // Pack buzz in the real part and breath in the imaginary part: one FFT for both.
    for (let i = 0; i < winLen; i++) {
      const k = s + i
      if (k >= 0 && k < len) {
        ar[i] = buzz[k] * w[i]
        ai[i] = (v > 0.5 ? puffs[k] : breath[k]) * w[i]
      }
    }
    fft(ar, ai)
    const or = new Float64Array(N)
    const oi = new Float64Array(N)
    for (let i = 0; i <= half; i++) {
      const j = (N - i) % N
      const br = (ar[i] + ar[j]) / 2
      const bi = (ai[i] - ai[j]) / 2
      const nr = (ai[i] + ai[j]) / 2
      const ni = (ar[j] - ar[i]) / 2
      const hiss = v * airy[i] + (1 - v)
      const gb = Math.sqrt(Math.max(0, 1 - hiss)) * Math.sqrt(v)
      const gn = Math.sqrt(hiss)
      const [cs, sn] = [Math.cos(late[i]), Math.sin(late[i])]
      const xr = (br * cs - bi * sn) * gb + nr * gn
      const xi = (br * sn + bi * cs) * gb + ni * gn
      const m = Math.exp(cr[i])
      const hr = m * Math.cos(ci[i])
      const hi = m * Math.sin(ci[i])
      or[i] = xr * hr - xi * hi
      oi[i] = xr * hi + xi * hr
      if (i > 0 && i < half) {
        or[N - i] = or[i]
        oi[N - i] = -oi[i]
      }
    }
    fft(or, oi, true)
    for (let i = 0; i < winLen; i++) {
      const k = s + i
      if (k >= 0 && k < out.length) {
        out[k] += or[i] * w[i]
        norm[k] += w[i] * w[i]
      }
    }
  }
  const y = new Float32Array(len)
  // Pieces peak between about 45 and 135 on this scale. Anything quieter is a
  // barely started piece, and should sound like one instead of being turned up.
  let peak = 60
  for (let i = 0; i < len; i++) {
    out[i] /= Math.max(norm[i], 1e-3)
    peak = Math.max(peak, Math.abs(out[i]))
  }
  const fade = 160
  for (let i = 0; i < len; i++) {
    const e = Math.min(1, i / fade, (len - 1 - i) / fade)
    y[i] = (out[i] / peak) * 0.9 * e
  }
  return y
}

function holdAcrossGaps(v: Float64Array, on: Float64Array): Float64Array {
  const n = v.length
  const out = Float64Array.from(v)
  let last = -1
  for (let i = 0; i < n; i++) {
    if (!on[i]) continue
    if (last < 0) for (let k = 0; k < i; k++) out[k] = v[i]
    else for (let k = last + 1; k < i; k++) out[k] = v[last] + ((v[i] - v[last]) * (k - last)) / (i - last)
    last = i
  }
  if (last < 0) out.fill(Math.log(140))
  else for (let k = last + 1; k < n; k++) out[k] = v[last]
  return out
}
