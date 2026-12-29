/**
 * Reads a stitched piece back out of a photograph.
 *
 *  1. find the border line and its four corners
 *  2. count the teeth to learn how many stitches wide the piece is
 *  3. slide along the teeth to follow cloth that is bent or stretched
 *  4. divide out the light, using bare cloth all over the piece
 *  5. learn each thread's color from the key, then name every stitch
 */
import type { Picture } from './cloth.ts'
import {
  DARKEST,
  EDGE,
  GUTTER,
  HEIGHT,
  HORIZON,
  MAX_STRIPS,
  MELODY_ROWS,
  MELODY_THREAD,
  MELODY_TOP,
  MIN_STRIPS,
  SHADES,
  STRIP,
  VOICE_ROWS,
  VOICE_TOP,
  isTooth,
  keyBlocks,
  widthOf,
  type Piece,
} from './layout.ts'

export type Point = [number, number]
/** Corners of the border line in photo pixels, clockwise from the piece's top left. */
export type Quad = [Point, Point, Point, Point]

export interface Reading {
  piece: Piece
  quad: Quad
  /** How well the border's teeth matched, 0 to 1. */
  border: number
  /** Share of stitches whose color was clear. */
  clarity: number
}

export type PhotoTrouble = 'no-border' | 'no-teeth' | 'cut-off' | 'unclear'

/** Good photos score above 0.9 even when the cloth is badly bent. Below this, it is a misreading. */
const LEAST_CLEAR = 0.85
/** Real sides score above 1. Accidental ones score below 0.5. */
const LEAST_TEETH = 0.75

export class PhotoError extends Error {
  reason: PhotoTrouble
  constructor(reason: PhotoTrouble, message: string) {
    super(message)
    this.reason = reason
  }
}

/* --------------------------------------------------------------- geometry */

type H = Float64Array

/** Projective map taking the four `from` points to the four `to` points. */
export function homography(from: Point[], to: Point[]): H {
  const a: number[][] = []
  for (let i = 0; i < 4; i++) {
    const [x, y] = from[i]
    const [u, v] = to[i]
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y, u])
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y, v])
  }
  for (let c = 0; c < 8; c++) {
    let p = c
    for (let r = c + 1; r < 8; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r
    ;[a[c], a[p]] = [a[p], a[c]]
    const d = a[c][c] || 1e-12
    for (let k = c; k < 9; k++) a[c][k] /= d
    for (let r = 0; r < 8; r++) {
      if (r === c) continue
      const f = a[r][c]
      if (f) for (let k = c; k < 9; k++) a[r][k] -= f * a[c][k]
    }
  }
  const h = new Float64Array(9)
  for (let i = 0; i < 8; i++) h[i] = a[i][8]
  h[8] = 1
  return h
}

export const project = (h: H, x: number, y: number): Point => {
  const w = h[6] * x + h[7] * y + h[8]
  return [(h[0] * x + h[1] * y + h[2]) / w, (h[3] * x + h[4] * y + h[5]) / w]
}

/** Border-line corner centres of a piece `w` stitches wide, in stitch units. */
export const cornersOf = (w: number): Point[] => [
  [0.5, 0.5],
  [w - 0.5, 0.5],
  [w - 0.5, HEIGHT - 0.5],
  [0.5, HEIGHT - 0.5],
]

/* ----------------------------------------------------------------- images */

/** Linear-light color planes with summed-area tables for fast box averages. */
class Light {
  readonly w: number
  readonly h: number
  private sums: Float64Array[]
  constructor(p: Picture) {
    this.w = p.width
    this.h = p.height
    const lut = new Float64Array(256)
    for (let i = 0; i < 256; i++) lut[i] = Math.pow(i / 255, 2.2)
    const W = this.w + 1
    this.sums = [0, 1, 2].map((c) => {
      const s = new Float64Array(W * (this.h + 1))
      for (let y = 0; y < this.h; y++) {
        let row = 0
        for (let x = 0; x < this.w; x++) {
          row += lut[p.data[(y * this.w + x) * 4 + c]]
          s[(y + 1) * W + x + 1] = s[y * W + x + 1] + row
        }
      }
      return s
    })
  }
  /** Mean color of a square of half-size r around (x, y). */
  box(x: number, y: number, r: number, out: Float64Array): boolean {
    const x0 = Math.max(0, Math.round(x - r))
    const y0 = Math.max(0, Math.round(y - r))
    const x1 = Math.min(this.w, Math.max(x0 + 1, Math.round(x + r)))
    const y1 = Math.min(this.h, Math.max(y0 + 1, Math.round(y + r)))
    if (x1 <= x0 || y1 <= y0) return false
    const W = this.w + 1
    const n = (x1 - x0) * (y1 - y0)
    for (let c = 0; c < 3; c++) {
      const s = this.sums[c]
      out[c] = (s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0]) / n
    }
    return true
  }
  grey(x: number, y: number, r: number): number {
    if (!this.box(x, y, r, TMP)) return 1
    return 0.25 * TMP[0] + 0.6 * TMP[1] + 0.15 * TMP[2]
  }
}
const TMP = new Float64Array(3)

/* ------------------------------------------------------------ find border */

/** Candidate borders in the photo, best first. */
export function findBorders(photo: Picture): Quad[] {
  const light = new Light(photo)
  return findIn(light)
}

function findIn(light: Light): Quad[] {
  const out: { q: Quad; area: number }[] = []
  for (const target of [900, 560]) {
    const scale = Math.max(1, Math.max(light.w, light.h) / target)
    const w = Math.floor(light.w / scale)
    const h = Math.floor(light.h / scale)
    const g = new Float64Array(w * h)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) g[y * w + x] = Math.sqrt(light.grey((x + 0.5) * scale, (y + 0.5) * scale, scale / 2))
    const around = boxMean(g, w, h, Math.round(Math.max(w, h) * 0.045))
    for (const k of [0.8, 0.68, 0.9]) {
      let mask: Uint8Array = new Uint8Array(w * h)
      for (let i = 0; i < mask.length; i++) mask[i] = g[i] < around[i] * k ? 1 : 0
      mask = close(mask, w, h, target > 600 ? 2 : 1)
      for (const comp of components(mask, w, h)) {
        const bw = comp.x1 - comp.x0
        const bh = comp.y1 - comp.y0
        if (Math.max(bw, bh) < 0.25 * Math.max(w, h) || Math.min(bw, bh) < 0.08 * Math.max(w, h)) continue
        const q = biggestQuad(convexHull(comp.edge))
        if (!q) continue
        const area = quadArea(q)
        if (area < 0.03 * w * h) continue
        out.push({ q: q.map(([x, y]) => [(x + 0.5) * scale, (y + 0.5) * scale]) as Quad, area: area * scale * scale })
      }
    }
  }
  out.sort((a, b) => b.area - a.area)
  const uniq: Quad[] = []
  const tol = 0.012 * Math.max(light.w, light.h)
  for (const { q } of out)
    if (!uniq.some((u) => u.every((p, i) => Math.hypot(p[0] - q[i][0], p[1] - q[i][1]) < tol))) uniq.push(q)
  return uniq.slice(0, 14)
}

function boxMean(g: Float64Array, w: number, h: number, r: number): Float64Array {
  const s = new Float64Array((w + 1) * (h + 1))
  for (let y = 0; y < h; y++) {
    let row = 0
    for (let x = 0; x < w; x++) {
      row += g[y * w + x]
      s[(y + 1) * (w + 1) + x + 1] = s[y * (w + 1) + x + 1] + row
    }
  }
  const out = new Float64Array(w * h)
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.max(0, x - r)
      const x1 = Math.min(w, x + r + 1)
      const y0 = Math.max(0, y - r)
      const y1 = Math.min(h, y + r + 1)
      const W = w + 1
      out[y * w + x] = (s[y1 * W + x1] - s[y0 * W + x1] - s[y1 * W + x0] + s[y0 * W + x0]) / ((x1 - x0) * (y1 - y0))
    }
  return out
}

function close(m: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const pass = (src: Uint8Array, want: number) => {
    const mid = new Uint8Array(src.length)
    const dst = new Uint8Array(src.length)
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 1 - want
        for (let d = -r; d <= r; d++) {
          const k = x + d
          if (k >= 0 && k < w && src[y * w + k] === want) v = want
        }
        mid[y * w + x] = v
      }
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 1 - want
        for (let d = -r; d <= r; d++) {
          const k = y + d
          if (k >= 0 && k < h && mid[k * w + x] === want) v = want
        }
        dst[y * w + x] = v
      }
    return dst
  }
  return pass(pass(m, 1), 0)
}

interface Comp {
  x0: number
  y0: number
  x1: number
  y1: number
  edge: Point[]
}

function components(m: Uint8Array, w: number, h: number): Comp[] {
  const seen = new Uint8Array(m.length)
  const out: Comp[] = []
  const stack: number[] = []
  for (let i = 0; i < m.length; i++) {
    if (!m[i] || seen[i]) continue
    const lo = new Int32Array(h).fill(w)
    const hi = new Int32Array(h).fill(-1)
    const c: Comp = { x0: w, y0: h, x1: 0, y1: 0, edge: [] }
    let n = 0
    stack.push(i)
    seen[i] = 1
    while (stack.length) {
      const p = stack.pop()!
      const x = p % w
      const y = (p / w) | 0
      n++
      if (x < lo[y]) lo[y] = x
      if (x > hi[y]) hi[y] = x
      if (x < c.x0) c.x0 = x
      if (x > c.x1) c.x1 = x
      if (y < c.y0) c.y0 = y
      if (y > c.y1) c.y1 = y
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          const X = x + dx
          const Y = y + dy
          if (X < 0 || Y < 0 || X >= w || Y >= h) continue
          const q = Y * w + X
          if (m[q] && !seen[q]) {
            seen[q] = 1
            stack.push(q)
          }
        }
    }
    if (n < 60) continue
    for (let y = c.y0; y <= c.y1; y++)
      if (hi[y] >= 0) {
        c.edge.push([lo[y], y])
        if (hi[y] !== lo[y]) c.edge.push([hi[y], y])
      }
    out.push(c)
  }
  return out
}

function convexHull(pts: Point[]): Point[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (p.length < 4) return p
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const half = (list: Point[]) => {
    const s: Point[] = []
    for (const q of list) {
      while (s.length >= 2 && cross(s[s.length - 2], s[s.length - 1], q) <= 0) s.pop()
      s.push(q)
    }
    s.pop()
    return s
  }
  return [...half(p), ...half(p.reverse())]
}

const quadArea = (q: Point[]) => {
  let a = 0
  for (let i = 0; i < q.length; i++) {
    const [x0, y0] = q[i]
    const [x1, y1] = q[(i + 1) % q.length]
    a += x0 * y1 - x1 * y0
  }
  return Math.abs(a) / 2
}

/** Largest four-cornered shape inside a hull, clockwise on screen. */
function biggestQuad(hull: Point[]): Quad | null {
  let h = hull
  if (h.length < 4) return null
  if (h.length > 60) h = h.filter((_, i) => i % Math.ceil(hull.length / 60) === 0)
  const n = h.length
  const tri = (a: Point, b: Point, c: Point) =>
    Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1])) / 2
  let best = 0
  let bq: Quad | null = null
  for (let i = 0; i < n; i++)
    for (let k = i + 2; k < n; k++) {
      let l = 0
      let lj = -1
      for (let j = i + 1; j < k; j++) {
        const a = tri(h[i], h[j], h[k])
        if (a > l) {
          l = a
          lj = j
        }
      }
      let r = 0
      let rj = -1
      for (let j = k + 1; j < n + i; j++) {
        const a = tri(h[i], h[k], h[j % n])
        if (a > r) {
          r = a
          rj = j % n
        }
      }
      if (lj >= 0 && rj >= 0 && l + r > best) {
        best = l + r
        bq = [h[i], h[lj], h[k], h[rj]]
      }
    }
  return bq
}

/* ----------------------------------------------------------- refine + read */

/** Pull each side onto the centre of the dark border line. */
function snapSides(light: Light, q: Quad): Quad {
  const cx = (q[0][0] + q[1][0] + q[2][0] + q[3][0]) / 4
  const cy = (q[0][1] + q[1][1] + q[2][1] + q[3][1]) / 4
  const lines = q.map((a, i) => {
    const b = q[(i + 1) % 4]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    const ux = (b[0] - a[0]) / len
    const uy = (b[1] - a[1]) / len
    let nx = -uy
    let ny = ux
    if ((cx - a[0]) * nx + (cy - a[1]) * ny < 0) {
      nx = -nx
      ny = -ny
    }
    // A stitch is between 1/170 and 1/50 of a side.
    const reach = len / 45
    const step = Math.max(0.5, len / 900)
    const pts: { t: number; d: number; w: number }[] = []
    const n = 48
    for (let s = 1; s < n; s++) {
      const t = s / n
      const px = a[0] + (b[0] - a[0]) * t
      const py = a[1] + (b[1] - a[1]) * t
      const prof: number[] = []
      for (let d = -reach; d <= reach; d += step) {
        // Average along the side so gaps between stitches wash out.
        let g = 0
        for (let e = -3; e <= 3; e++) g += Math.sqrt(light.grey(px + nx * d + ux * e * step * 1.5, py + ny * d + uy * e * step * 1.5, step))
        prof.push(g / 7)
      }
      const hi = Math.max(...prof)
      const lo = Math.min(...prof)
      if (hi - lo < 0.08) continue
      // First dark run met when coming from outside.
      const thr = lo + (hi - lo) * 0.45
      let i0 = prof.findIndex((v) => v < thr)
      if (i0 < 0) continue
      let i1 = i0
      while (i1 + 1 < prof.length && prof[i1 + 1] < thr) i1++
      // Weighted centre of that run.
      let sw = 0
      let sd = 0
      for (let i = i0; i <= i1; i++) {
        const ww = thr - prof[i]
        sw += ww
        sd += ww * (-reach + i * step)
      }
      if (sw > 0) pts.push({ t: t * len, d: sd / sw, w: 1 })
    }
    if (pts.length < 10) return { a, ux, uy, nx, ny, m: 0, c: 0 }
    let m = 0
    let c = 0
    for (let it = 0; it < 12; it++) {
      let S = 0
      let St = 0
      let Sd = 0
      let Stt = 0
      let Std = 0
      for (const p of pts) {
        S += p.w
        St += p.w * p.t
        Sd += p.w * p.d
        Stt += p.w * p.t * p.t
        Std += p.w * p.t * p.d
      }
      const det = S * Stt - St * St || 1
      m = (S * Std - St * Sd) / det
      c = (Sd - m * St) / S
      const res = pts.map((p) => Math.abs(p.d - m * p.t - c)).sort((x, y) => x - y)
      const mad = Math.max(res[res.length >> 1] * 1.5, step * 0.7)
      for (const p of pts) p.w = 1 / (1 + ((p.d - m * p.t - c) / mad) ** 2)
    }
    return { a, ux, uy, nx, ny, m, c }
  })
  const meet = (i: number, j: number): Point => {
    const pt = (l: (typeof lines)[0], t: number): Point => [
      l.a[0] + l.ux * t + l.nx * (l.m * t + l.c),
      l.a[1] + l.uy * t + l.ny * (l.m * t + l.c),
    ]
    const p = pt(lines[i], 0)
    const p2 = pt(lines[i], 1)
    const r = pt(lines[j], 0)
    const r2 = pt(lines[j], 1)
    const d1: Point = [p2[0] - p[0], p2[1] - p[1]]
    const d2: Point = [r2[0] - r[0], r2[1] - r[1]]
    const det = d1[0] * d2[1] - d1[1] * d2[0]
    if (Math.abs(det) < 1e-9) return p
    const s = ((r[0] - p[0]) * d2[1] - (r[1] - p[1]) * d2[0]) / det
    return [p[0] + d1[0] * s, p[1] + d1[1] * s]
  }
  return [meet(3, 0), meet(0, 1), meet(1, 2), meet(2, 3)]
}

/** A map from stitch coordinates to photo pixels that can bend. */
class Mesh {
  readonly h: H
  readonly w: number
  /** Offsets along each side, in stitches: top, bottom (by x), left, right (by y). */
  top: Point[]
  bottom: Point[]
  left: Point[]
  right: Point[]
  /** Offsets inside the piece, one per stitch, once `level` has run. */
  inner: { dx: Float32Array; dy: Float32Array } | null = null
  constructor(q: Quad, w: number) {
    this.w = w
    this.h = homography(cornersOf(w), q)
    const zero = (n: number) => Array.from({ length: n }, () => [0, 0] as Point)
    this.top = zero(w + 1)
    this.bottom = zero(w + 1)
    this.left = zero(HEIGHT + 1)
    this.right = zero(HEIGHT + 1)
  }
  at(x: number, y: number): Point {
    const u = Math.max(0, Math.min(1, (x - 0.5) / (this.w - 1)))
    const v = Math.max(0, Math.min(1, (y - 0.5) / (HEIGHT - 1)))
    const pick = (a: Point[], t: number, k: 0 | 1) => {
      const i = Math.max(0, Math.min(a.length - 1.001, t))
      const f = Math.floor(i)
      return a[f][k] * (1 - (i - f)) + a[f + 1][k] * (i - f)
    }
    const off = [0, 0]
    for (const k of [0, 1] as const) {
      const T = pick(this.top, x, k)
      const B = pick(this.bottom, x, k)
      const Lf = pick(this.left, y, k)
      const R = pick(this.right, y, k)
      const tl = (this.top[0][k] + this.left[0][k]) / 2
      const tr = (this.top[this.w][k] + this.right[0][k]) / 2
      const bl = (this.bottom[0][k] + this.left[HEIGHT][k]) / 2
      const br = (this.bottom[this.w][k] + this.right[HEIGHT][k]) / 2
      off[k] =
        T * (1 - v) + B * v + Lf * (1 - u) + R * u - (tl * (1 - u) * (1 - v) + tr * u * (1 - v) + bl * (1 - u) * v + br * u * v)
    }
    if (this.inner) {
      const gx = Math.max(0, Math.min(this.w - 1.001, x - 0.5))
      const gy = Math.max(0, Math.min(HEIGHT - 1.001, y - 0.5))
      const i = Math.floor(gx)
      const j = Math.floor(gy)
      const fx = gx - i
      const fy = gy - j
      const k = j * this.w + i
      const mix = (a: Float32Array) =>
        (a[k] * (1 - fx) + a[k + 1] * fx) * (1 - fy) + (a[k + this.w] * (1 - fx) + a[k + this.w + 1] * fx) * fy
      off[0] += mix(this.inner.dx)
      off[1] += mix(this.inner.dy)
    }
    return project(this.h, x + off[0], y + off[1])
  }
  /** Photo pixels per stitch near a point. */
  size(x: number, y: number): number {
    const a = project(this.h, x - 0.5, y - 0.5)
    const b = project(this.h, x + 0.5, y + 0.5)
    const c = project(this.h, x + 0.5, y - 0.5)
    const d = project(this.h, x - 0.5, y + 0.5)
    return Math.min(Math.hypot(b[0] - a[0], b[1] - a[1]), Math.hypot(d[0] - c[0], d[1] - c[1])) / Math.SQRT2
  }
}

type Side = 'top' | 'bottom' | 'left' | 'right'
const SIDES: Side[] = ['top', 'bottom', 'left', 'right']

/** Stitch coordinates of the point `along` a side, `deep` stitches in from its outer edge. */
const onSide = (s: Side, along: number, deep: number, w: number): Point =>
  s === 'top' ? [along, deep] : s === 'bottom' ? [along, HEIGHT - deep] : s === 'left' ? [deep, along] : [w - deep, along]

const lengthOf = (s: Side, w: number) => (s === 'top' || s === 'bottom' ? w : HEIGHT)

/** Best path through a table of scores[step][choice], paying for jumps. */
function bestPath(scores: number[][], jump: number): number[] {
  const n = scores.length
  const k = scores[0].length
  let cost = scores[0].slice()
  const from: Int16Array[] = []
  for (let i = 1; i < n; i++) {
    const next = new Array<number>(k)
    const f = new Int16Array(k)
    for (let c = 0; c < k; c++) {
      let bv = -Infinity
      for (let p = Math.max(0, c - 6); p <= Math.min(k - 1, c + 6); p++) {
        const v = cost[p] - jump * (p - c) * (p - c)
        if (v > bv) {
          bv = v
          f[c] = p
        }
      }
      next[c] = bv + scores[i][c]
    }
    from.push(f)
    cost = next
  }
  const path = new Array<number>(n)
  path[n - 1] = cost.indexOf(Math.max(...cost))
  for (let i = n - 1; i > 0; i--) path[i - 1] = from[i - 1][path[i]]
  return path
}

const lerpAt = (xs: number[], ys: number[], x: number) => {
  if (x <= xs[0]) return ys[0]
  for (let i = 1; i < xs.length; i++)
    if (x <= xs[i]) return ys[i - 1] + ((ys[i] - ys[i - 1]) * (x - xs[i - 1])) / (xs[i] - xs[i - 1])
  return ys[ys.length - 1]
}

/** Follow the solid border line along every side, however it curves. */
function trace(light: Light, m: Mesh): boolean {
  let seen = 0
  for (const s of SIDES) {
    const n = lengthOf(s, m.w)
    const steps = 30
    const reach = 3.2
    const st = 0.2
    const ds: number[] = []
    for (let d = -reach; d <= reach + 1e-9; d += st) ds.push(d)
    const at: number[] = []
    const table: number[][] = []
    for (let k = 0; k < steps; k++) {
      const c = 1.5 + ((n - 3) * k) / (steps - 1)
      at.push(c)
      const r = m.size(...onSide(s, c, 0.5, m.w)) * 0.32
      const line = (d: number) => {
        let g = 0
        for (let e = -1.5; e <= 1.51; e += 0.5) {
          const a = Math.max(0.5, Math.min(n - 0.5, c + e))
          const [px, py] = m.at(...onSide(s, a, d, m.w))
          g += Math.sqrt(light.grey(px, py, r))
        }
        return g / 7
      }
      // Dark on the line, light one and a half stitches outside it.
      table.push(ds.map((d) => (line(d - 1.1) - line(d + 0.5)) * 2 - Math.abs(d) * 0.012))
    }
    const path = bestPath(table, 0.006)
    let good = 0
    path.forEach((p, i) => (good += table[i][p] > 0.25 ? 1 : 0))
    if (good / steps > 0.6) seen++
    const deep = path.map((p) => ds[p])
    const arr = m[s]
    for (let i = 0; i <= n; i++) {
      const d = lerpAt(at, deep, i)
      if (s === 'top') arr[i][1] = d
      else if (s === 'bottom') arr[i][1] = -d
      else if (s === 'left') arr[i][0] = d
      else arr[i][0] = -d
    }
  }
  return seen >= 3
}

/** The same traced border, assuming a different number of stitches across. */
function rewidth(m: Mesh, w: number): Mesh {
  const q = cornersOf(m.w).map(([x, y]) => project(m.h, x, y)) as Quad
  const out = new Mesh(q, w)
  const k = (w - 1) / (m.w - 1)
  for (const s of ['top', 'bottom'] as const)
    for (let i = 0; i <= w; i++) {
      const j = Math.max(0, Math.min(m.w, 0.5 + (i - 0.5) / k))
      const f = Math.min(m.w - 1, Math.floor(j))
      out[s][i][1] = m[s][f][1] * (1 - (j - f)) + m[s][f + 1][1] * (j - f)
    }
  for (const s of ['left', 'right'] as const)
    for (let i = 0; i <= HEIGHT; i++) out[s][i][0] = m[s][i][0] * k
  return out
}

/**
 * Walk along one side and match every stitch to a tooth or a gap.
 *
 * Each step may be up to a third longer or shorter than the last guess, so the
 * walk follows stretched cloth, but it can't invent or skip a tooth without
 * paying for it. That is what makes the stitch count trustworthy.
 */
function teeth(light: Light, m: Mesh, s: Side): { score: number; at: number[]; along: number[] } {
  const n = lengthOf(s, m.w)
  const sub = 8
  // The two sides it meets already say where this side starts and ends.
  const [e0, e1] = endGaps(m, s)
  const base = (a: number) => e0 + ((e1 - e0) * a) / n
  const len = n * sub
  const raw = new Float64Array(len)
  for (let i = 0; i < len; i++) {
    const a = (i + 0.5) / sub
    const p = onSide(s, a + base(a), 1.5, m.w)
    raw[i] = -Math.sqrt(light.grey(...m.at(...p), m.size(...p) * 0.24))
  }
  // Even out light and contrast over a few teeth.
  const sum = new Float64Array(len + 1)
  const sq = new Float64Array(len + 1)
  for (let i = 0; i < len; i++) {
    sum[i + 1] = sum[i] + raw[i]
    sq[i + 1] = sq[i] + raw[i] * raw[i]
  }
  const prof = new Float64Array(len)
  for (let i = 0; i < len; i++) {
    const lo = Math.max(2 * sub, Math.min(len - 7 * sub, i - 2.5 * sub))
    const hi = lo + 5 * sub
    const mean = (sum[hi] - sum[lo]) / (hi - lo)
    const sd = Math.sqrt(Math.max(0, (sq[hi] - sq[lo]) / (hi - lo) - mean * mean))
    prof[i] = Math.max(-1.3, Math.min(1.3, (raw[i] - mean) / (sd + 0.012)))
  }
  const first = 2
  const last = n - 3
  const steps: number[] = []
  for (let d = Math.ceil(sub * 0.67); d <= Math.floor(sub * 1.34); d++) steps.push(d)
  let cost = new Float64Array(len).fill(-Infinity)
  const from: Int8Array[] = []
  const emit = (i: number, x: number) => (isTooth(i, n) ? prof[x] : -prof[x])
  const mid = (i: number) => Math.round((i + 0.5) * sub - 0.5)
  for (let x = mid(first) - sub; x <= mid(first) + sub; x++)
    if (x >= 0) cost[x] = emit(first, x) - 1.5 * ((x - mid(first)) / sub) ** 2
  const room = Math.round(sub * 4)
  for (let i = first + 1; i <= last; i++) {
    const next = new Float64Array(len).fill(-Infinity)
    const f = new Int8Array(len)
    for (let x = Math.max(0, mid(i) - room); x <= Math.min(len - 1, mid(i) + room); x++) {
      let bv = -Infinity
      for (const d of steps) {
        const p = x - d
        if (p < 0 || cost[p] === -Infinity) continue
        const v = cost[p] - 1.2 * (d / sub - 1) ** 2
        if (v > bv) {
          bv = v
          f[x] = d
        }
      }
      if (bv > -Infinity) next[x] = bv + emit(i, x)
    }
    from.push(f)
    cost = next
  }
  let bx = mid(last)
  let bv = -Infinity
  for (let x = mid(last) - sub; x <= Math.min(len - 1, mid(last) + sub); x++) {
    const v = cost[x] - 1.5 * ((x - mid(last)) / sub) ** 2
    if (v > bv) {
      bv = v
      bx = x
    }
  }
  const at: number[] = [n - 0.5]
  const along: number[] = [e1]
  for (let i = last, x = bx; i >= first; i--) {
    const a = i + 0.5
    at.push(a)
    along.push((x - mid(i)) / sub + base(a))
    if (i > first) x -= from[i - first - 1][x]
  }
  at.push(0.5)
  along.push(e0)
  at.reverse()
  along.reverse()
  // Includes what the walk paid for uneven steps, so a wrong count scores lower.
  return { score: bv / (last - first + 1), at, along }
}

/** How far each end of a side is from the corner its neighbors agree on. */
function endGaps(m: Mesh, s: Side): [number, number] {
  if (s === 'top') return [m.left[0][0] - m.top[0][0], m.right[0][0] - m.top[m.w][0]]
  if (s === 'bottom') return [m.left[HEIGHT][0] - m.bottom[0][0], m.right[HEIGHT][0] - m.bottom[m.w][0]]
  if (s === 'left') return [m.top[0][1] - m.left[0][1], m.bottom[0][1] - m.left[HEIGHT][1]]
  return [m.top[m.w][1] - m.right[0][1], m.bottom[m.w][1] - m.right[HEIGHT][1]]
}

/** Make neighboring sides meet at one point, so the mesh passes through both. */
function joinCorners(m: Mesh) {
  const gaps = SIDES.map((s) => endGaps(m, s))
  SIDES.forEach((s, j) => {
    const n = lengthOf(s, m.w)
    const k = s === 'top' || s === 'bottom' ? 0 : 1
    for (let i = 0; i <= n; i++) {
      const a = Math.max(0, 1 - i / 12)
      const b = Math.max(0, 1 - (n - i) / 12)
      m[s][i][k] += gaps[j][0] * a + gaps[j][1] * b
    }
  })
}

function applyDrift(m: Mesh, s: Side, t: { at: number[]; along: number[] }) {
  const n = lengthOf(s, m.w)
  const k = s === 'top' || s === 'bottom' ? 0 : 1
  for (let i = 0; i <= n; i++) m[s][i][k] += lerpAt(t.at, t.along, i)
}

/** Follow the border line and teeth and record how far each spot has moved. */
function bend(light: Light, m: Mesh) {
  for (let round = 0; round < 3; round++) {
    const found: Record<Side, { i: number; along: number; deep: number; w: number }[]> = {
      top: [],
      bottom: [],
      left: [],
      right: [],
    }
    for (const s of SIDES) {
      const n = s === 'top' || s === 'bottom' ? m.w : HEIGHT
      const span = 4
      for (let i = 4; i < n - 4; i += 3) {
        // Across the line: darkest offset of the solid border stitch.
        let bd = 0
        let bv = Infinity
        const vals: number[] = []
        const reach = round === 0 ? 1.4 : 0.6
        const st = reach / 7
        for (let d = -reach; d <= reach + 1e-9; d += st) {
          let g = 0
          for (let e = -span; e <= span; e++) {
            const [px, py] = m.at(...onSide(s, i + 0.5 + e, 0.5 + d, m.w))
            g += Math.sqrt(light.grey(px, py, m.size(...onSide(s, i + 0.5, 0.5, m.w)) * 0.3))
            // Outside the line there must be cloth: tells the line from the teeth.
            const [ox, oy] = m.at(...onSide(s, i + 0.5 + e, -0.6 + d, m.w))
            g -= 0.6 * Math.sqrt(light.grey(ox, oy, m.size(...onSide(s, i + 0.5, 0.5, m.w)) * 0.3))
          }
          vals.push(g)
          if (g < bv) {
            bv = g
            bd = vals.length - 1
          }
        }
        const deep = -reach + (bd + parabola(vals, bd)) * st
        // Along the line: best phase of the teeth.
        let ba = 0
        let bc = -Infinity
        const cs: number[] = []
        const ra = 0.9
        const sa = ra / 7
        for (let d = -ra; d <= ra + 1e-9; d += sa) {
          let c = 0
          for (let e = -span; e <= span; e++) {
            const k = i + e
            if (k < 2 || k > n - 3) continue
            const [px, py] = m.at(...onSide(s, k + 0.5 + d, 1.5 + deep, m.w))
            const g = Math.sqrt(light.grey(px, py, m.size(...onSide(s, i + 0.5, 1.5, m.w)) * 0.26))
            c += isTooth(k, n) ? -g : g
          }
          cs.push(c)
          if (c > bc) {
            bc = c
            ba = cs.length - 1
          }
        }
        const along = -ra + (ba + parabola(cs.map((v) => -v), ba)) * sa
        const strong = bc > 0.15 ? 1 : 0.02
        const edge = ba === 0 || ba === cs.length - 1 ? 0.05 : 1
        found[s].push({ i, along, deep, w: strong * edge })
      }
    }
    for (const s of SIDES) {
      const n = s === 'top' || s === 'bottom' ? m.w : HEIGHT
      const sm = (k: 'along' | 'deep', at: number) => {
        // Locally weighted line fit with outliers turned down.
        const pts = found[s]
        let w = pts.map((p) => p.w * Math.exp(-(((p.i - at) / 9) ** 2)))
        let v = 0
        for (let it = 0; it < 4; it++) {
          let S = 1e-9
          let Sx = 0
          let Sy = 0
          let Sxx = 1e-6
          let Sxy = 0
          pts.forEach((p, j) => {
            const x = p.i - at
            S += w[j]
            Sx += w[j] * x
            Sy += w[j] * p[k]
            Sxx += w[j] * x * x
            Sxy += w[j] * x * p[k]
          })
          const det = S * Sxx - Sx * Sx
          const slope = Math.abs(det) > 1e-9 ? (S * Sxy - Sx * Sy) / det : 0
          v = (Sy - slope * Sx) / S
          w = pts.map((p) => (p.w * Math.exp(-(((p.i - at) / 9) ** 2))) / (1 + ((p[k] - v - slope * (p.i - at)) / 0.12) ** 2))
        }
        return v
      }
      const arr = m[s]
      for (let i = 0; i <= n; i++) {
        const along = sm('along', i - 0.5)
        const deep = sm('deep', i - 0.5)
        if (s === 'top') {
          arr[i][0] += along
          arr[i][1] += deep
        } else if (s === 'bottom') {
          arr[i][0] += along
          arr[i][1] -= deep
        } else if (s === 'left') {
          arr[i][1] += along
          arr[i][0] += deep
        } else {
          arr[i][1] += along
          arr[i][0] -= deep
        }
      }
    }
    joinCorners(m)
  }
}

/**
 * Cloth that lies flat at its border can still be pushed about in the middle.
 * Find the dashed horizon, and carry the middle of the mesh along with it.
 * Returns how well the dashes matched, per stitch.
 */
function level(light: Light, m: Mesh): number {
  const w = m.w
  const from = GUTTER
  const to = w - GUTTER
  const RX = 6
  const RY = 14
  const sub = 6 // steps per stitch
  const nx = 2 * RX + 1
  const ny = 2 * RY + 1
  // How much darker each spot around the horizon is than the cloth beside it.
  const across = (to - from + 2) * sub
  const down = 2 * (RY + sub) + 1
  const dark = new Float64Array(across * down)
  for (let j = 0; j < down; j++)
    for (let i = 0; i < across; i++) {
      const x = from - 1 + (i + 0.5) / sub
      const y = HORIZON + 0.5 + (j - RY - sub) / sub
      const [px, py] = m.at(x, y)
      dark[j * across + i] = -Math.sqrt(light.grey(px, py, m.size(x, y) * 0.26))
    }
  const spot = (x: number, dx: number, j: number) =>
    dark[j * across + Math.max(0, Math.min(across - 1, Math.round((x - from + 1.5) * sub - 0.5) + dx))]
  // A dash is darker than the gaps on either side of it and the cloth above and below.
  const one: Float64Array[] = []
  for (let x = from; x < to; x++) {
    const s = new Float64Array(nx * ny)
    const sign = isTooth(x, w) ? 1 : -1
    for (let dy = 0; dy < ny; dy++)
      for (let dx = -RX; dx <= RX; dx++) {
        const j = dy + sub
        const here = spot(x, dx, j)
        s[dy * nx + dx + RX] = sign > 0 ? 2 * here - spot(x, dx, j - sub) - spot(x, dx, j + sub) : -Math.abs(2 * here - spot(x, dx, j - sub) - spot(x, dx, j + sub))
      }
    one.push(s)
  }
  const peak = one.map((s) => Math.max(...s)).sort((a, b) => a - b)[Math.floor(one.length * 0.75)] || 1e-6
  const n = to - from
  let cost = new Float64Array(nx * ny)
  const back: Int16Array[] = []
  const home = (k: number) => 0.0012 * (((k % nx) - RX) ** 2 * 2 + (Math.floor(k / nx) - RY) ** 2)
  for (let i = 0; i < n; i++) {
    const next = new Float64Array(nx * ny)
    const f = new Int16Array(nx * ny)
    for (let k = 0; k < nx * ny; k++) {
      const kx = k % nx
      const ky = Math.floor(k / nx)
      let bv = -Infinity
      for (let ey = -1; ey <= 1; ey++)
        for (let ex = -1; ex <= 1; ex++) {
          const x = kx + ex
          const y = ky + ey
          if (x < 0 || y < 0 || x >= nx || y >= ny) continue
          const v = cost[y * nx + x] - 0.35 * (ex * ex + ey * ey)
          if (v > bv) {
            bv = v
            f[k] = y * nx + x
          }
        }
      next[k] = bv + Math.max(-1.2, Math.min(1.2, one[i][k] / peak)) - home(k)
    }
    back.push(f)
    cost = next
  }
  let k = 0
  for (let q = 1; q < cost.length; q++) if (cost[q] > cost[k]) k = q
  const found = cost[k] / n
  const xs = new Float64Array(n)
  const ys = new Float64Array(n)
  for (let i = n - 1; i >= 0; i--) {
    xs[i] = ((k % nx) - RX) / sub
    ys[i] = (Math.floor(k / nx) - RY) / sub
    k = back[i][k]
  }
  const smooth = (a: Float64Array, i: number) => {
    let s = 0
    let t = 0
    for (let e = -8; e <= 8; e++) {
      if (i + e < 0 || i + e >= n) continue
      const g = Math.exp(-((e / 4) ** 2))
      s += g * a[i + e]
      t += g
    }
    return s / t
  }
  const inner = { dx: new Float32Array(w * HEIGHT), dy: new Float32Array(w * HEIGHT) }
  for (let x = 0; x < w; x++) {
    // Fade to nothing at the sides, which are already right.
    const i = Math.max(0, Math.min(n - 1, x - from))
    const side = Math.min(1, Math.min(x, w - 1 - x) / from)
    const ox = smooth(xs, i) * side
    const oy = smooth(ys, i) * side
    for (let y = 0; y < HEIGHT; y++) {
      const t = sag(y)
      inner.dx[y * w + x] = ox * t
      inner.dy[y * w + x] = oy * t
    }
  }
  m.inner = inner
  return found
}

/** 0 at top and bottom, 1 at the horizon, and as smooth as cloth in between. */
function sag(y: number): number {
  const L = HEIGHT - 1
  const a = HORIZON
  const x = Math.max(0, Math.min(L, y))
  const [p, q, u] = x <= a ? [L - a, x, x] : [a, L - x, L - x]
  const v = p * q * (L * L - p * p - u * u)
  return v / (2 * a * a * (L - a) * (L - a))
}

function parabola(v: number[], i: number): number {
  if (i <= 0 || i >= v.length - 1) return 0
  const d = v[i - 1] - 2 * v[i] + v[i + 1]
  return Math.abs(d) < 1e-12 ? 0 : Math.max(-0.5, Math.min(0.5, (v[i - 1] - v[i + 1]) / (2 * d)))
}

const inKey = (cols: number, x: number, y: number) =>
  keyBlocks(cols).some((k) => x >= k.x && x < k.x + k.w && y >= k.y && y < k.y + k.h)

/** Stitches that are always bare cloth. */
function bareSpots(cols: number): Point[] {
  const w = widthOf(cols)
  const out: Point[] = []
  for (let x = -1; x <= w; x++) {
    out.push([x, -1], [x, HEIGHT])
    if (x >= EDGE && x < w - EDGE) out.push([x, 2], [x, HEIGHT - 3])
    if (x >= GUTTER && x < w - GUTTER) out.push([x, HORIZON - 1], [x, HORIZON + 1])
  }
  for (let y = 0; y < HEIGHT; y++) {
    out.push([-1, y], [w, y])
    if (y >= 2 && y < HEIGHT - 2)
      for (const x of [2, 3, 4, 5, w - 3, w - 4, w - 5, w - 6]) if (!inKey(cols, x, y)) out.push([x, y])
  }
  return out
}

/** How much the two keys count against the stitches in between. */
const HOLD = 300

/**
 * Light that ink or thread throws back at the camera lies over dark stitches like a veil: black turns gray, and bare
 * cloth hardly changes. Under a lamp one side can have much more of it than the other. The key stands at both ends,
 * so it shows by how much, and the stitches in between show the rest.
 */
class Veil {
  private k = [0, 0, 0, 0, 0, 0]
  private w: number
  constructor(plain: (x: number, y: number) => number[], cols: number) {
    const w = (this.w = widthOf(cols))
    const mid = (v: number[]) => v.sort((p, q) => p - q)[v.length >> 1]
    const ends = [0, 1].map((end) =>
      Array.from({ length: MELODY_THREAD }, (_, t) => {
        const s: number[][] = []
        for (const k of keyBlocks(cols))
          if (k.thread === t + 1 && k.x > w / 2 === (end === 1))
            for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) s.push(plain(k.x + x, k.y + y))
        return [0, 1, 2].map((ch) => mid(s.map((v) => v[ch])))
      }),
    )
    // What is seen is r + u * (1 - r), where r is the thread and u the veil. Only differences in u can be told.
    const u = [0, 0]
    let r = ends[0].map((v) => [...v])
    for (let it = 0; it < 20; it++) {
      r = r.map((v, t) => v.map((_, ch) => (ends[0][t][ch] - u[0]) / (1 - u[0]) / 2 + (ends[1][t][ch] - u[1]) / (1 - u[1]) / 2))
      for (const e of [0, 1]) {
        let a = 0
        let b = 0
        r.forEach((v, t) =>
          v.forEach((q, ch) => {
            a += (ends[e][t][ch] - q) * (1 - q)
            b += (1 - q) ** 2
          }),
        )
        u[e] = a / b
      }
      const low = Math.min(u[0], u[1])
      u[0] -= low
      u[1] -= low
    }
    const first = [(u[0] + u[1]) / 2, (u[1] - u[0]) / 2, 0, 0, 0, 0]
    this.k = first
    if (Math.abs(u[1] - u[0]) > 0.6) return
    const spots: { f: number[]; c: number[]; t: number; g: number }[] = []
    for (let y = 0; y < VOICE_ROWS; y++)
      for (let x = 0; x < cols; x++) spots.push({ f: this.basis(GUTTER + x, VOICE_TOP + y), c: plain(GUTTER + x, VOICE_TOP + y), t: 0, g: 1 })
    for (const k of keyBlocks(cols))
      for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) spots.push({ f: this.basis(k.x + x, k.y + y), c: plain(k.x + x, k.y + y), t: k.thread, g: 3 })
    const root = r.map((v) => v.map((q) => Math.cbrt(Math.max(0, q))))
    for (let it = 0; it < 4; it++) {
      const A = Array.from({ length: 6 }, () => new Float64Array(7))
      for (const s of spots) {
        const v = s.f.reduce((a, q, i) => a + q * this.k[i], 0)
        let t = s.t
        if (!t) {
          const seen = s.c.map((q) => Math.cbrt(Math.max(0, (q - v) / (1 - v))))
          const far = (c: number[]) => c.reduce((a, q, ch) => a + (q - seen[ch]) ** 2, 0)
          let best = far([1, 1, 1])
          for (let i = 1; i <= SHADES; i++) {
            const d = far(root[i - 1])
            if (d < best) {
              best = d
              t = i
            }
          }
          if (!t || best > 0.02) continue
        }
        const q = r[t - 1]
        for (let ch = 0; ch < 3; ch++) {
          const lit = 1 - q[ch]
          const off = s.c[ch] - q[ch]
          for (let i = 0; i < 6; i++) {
            for (let j = 0; j < 6; j++) A[i][j] += s.g * s.f[i] * s.f[j] * lit * lit
            A[i][6] += s.g * s.f[i] * lit * off
          }
        }
      }
      for (let i = 0; i < 6; i++) {
        A[i][i] += HOLD
        A[i][6] += HOLD * first[i]
      }
      this.k = [...solve(A)]
    }
  }
  private basis(x: number, y: number): number[] {
    const u = (x / this.w) * 2 - 1
    const v = (y / HEIGHT) * 2 - 1
    return [1, u, v, u * u, u * v, v * v]
  }
  lift(c: number[], x: number, y: number): number[] {
    const u = Math.max(-0.5, Math.min(0.7, this.basis(x, y).reduce((a, q, i) => a + q * this.k[i], 0)))
    return c.map((q) => (q - u) / (1 - u))
  }
}

/** Smooth brightness of the bare cloth over the whole piece, per color. */
class Lamp {
  private k: Float64Array[]
  private w: number
  constructor(spots: { x: number; y: number; c: Float64Array }[], w: number) {
    this.w = w
    this.k = [0, 1, 2].map((ch) => {
      let ws = spots.map(() => 1)
      let sol: Float64Array = new Float64Array(6)
      for (let it = 0; it < 8; it++) {
        const A = Array.from({ length: 6 }, () => new Float64Array(7))
        spots.forEach((s, i) => {
          const f = this.basis(s.x, s.y)
          const v = Math.log(Math.max(1e-4, s.c[ch]))
          for (let r = 0; r < 6; r++) {
            for (let c = 0; c < 6; c++) A[r][c] += ws[i] * f[r] * f[c]
            A[r][6] += ws[i] * f[r] * v
          }
        })
        for (let r = 0; r < 6; r++) A[r][r] += 1e-6
        sol = solve(A)
        ws = spots.map((s) => {
          const f = this.basis(s.x, s.y)
          let p = 0
          for (let r = 0; r < 6; r++) p += sol[r] * f[r]
          const e = Math.log(Math.max(1e-4, s.c[ch])) - p
          // Stray stitches and shadows are darker than cloth, rarely brighter.
          return 1 / (1 + (e / (e < 0 ? 0.06 : 0.1)) ** 2)
        })
      }
      return sol
    })
  }
  private basis(x: number, y: number): number[] {
    const u = (x / this.w) * 2 - 1
    const v = (y / HEIGHT) * 2 - 1
    return [1, u, v, u * u, u * v, v * v]
  }
  at(x: number, y: number, ch: number): number {
    const f = this.basis(x, y)
    let p = 0
    for (let r = 0; r < 6; r++) p += this.k[ch][r] * f[r]
    return Math.exp(p)
  }
}

function solve(A: Float64Array[]): Float64Array {
  const n = A.length
  for (let c = 0; c < n; c++) {
    let p = c
    for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r
    ;[A[c], A[p]] = [A[p], A[c]]
    const d = A[c][c] || 1e-12
    for (let r = 0; r < n; r++) {
      if (r === c) continue
      const f = A[r][c] / d
      for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]
    }
  }
  return Float64Array.from({ length: n }, (_, i) => A[i][n] / (A[i][i] || 1e-12))
}

/** Read the piece. Pass `corners` when a person has placed them by hand. */
export function readPhoto(photo: Picture, corners?: Quad): Reading {
  const light = new Light(photo)
  const guesses = corners ? [corners] : findIn(light)
  if (!guesses.length) throw new PhotoError('no-border', 'No stitched border found in this photo.')

  type Found = { score: number; m: Mesh; side: number }
  let ways: Found[] = []
  for (const g of guesses) {
    const q = snapSides(light, g)
    const here: Found[] = []
    for (let turn = 0; turn < 2; turn++) {
      const counts: Found[] = []
      for (const c of corners ? [q, corners] : [q]) {
        const r = [0, 1, 2, 3].map((i) => c[(i + turn) % 4]) as Quad
        if (signedArea(r) < 0) r.reverse()
        const len = (i: number) => Math.hypot(r[i][0] - r[(i + 1) % 4][0], r[i][1] - r[(i + 1) % 4][1])
        const guess = Math.round(((len(0) + len(2)) / (len(1) + len(3))) * (HEIGHT - 1)) + 1
        if (guess < widthOf(STRIP) * 0.75 || guess > widthOf(MAX_STRIPS * STRIP) * 1.4) continue
        const base = new Mesh(r, guess)
        if (!trace(light, base)) continue
        const side = (teeth(light, base, 'left').score + teeth(light, base, 'right').score) / 2
        if (side < 0.25) continue
        for (let n = MIN_STRIPS; n <= MAX_STRIPS; n++) {
          const w = widthOf(n * STRIP)
          if (w < guess * 0.6 || w > guess * 1.65) continue
          const m = rewidth(base, w)
          const score = (teeth(light, m, 'top').score + teeth(light, m, 'bottom').score + side) / 3
          counts.push({ score, m, side: turn })
        }
      }
      // Bent cloth can make two widths look nearly as good. Keep both for now.
      const best = Math.max(...counts.map((f) => f.score))
      here.push(...counts.filter((f) => f.score > best - 0.07).sort((a, b) => b.score - a.score).slice(0, 3))
    }
    if (here.length && (!ways.length || Math.max(...here.map((f) => f.score)) > Math.max(...ways.map((f) => f.score))))
      ways = here
    // A border found with one corner in the wrong place still scores 0.8. The real one scores near 1.1.
    if (ways.some((f) => f.score > 1)) break
  }
  const top = Math.max(0, ...ways.map((f) => f.score))
  if (top < 0.4)
    throw new PhotoError('no-teeth', 'Found a shape, but could not count the stitches along its border.')

  // The border looks the same upside down, and a nearly square piece looks the
  // same on its side. The thread key only makes sense one way up. After that,
  // the right width is the one where the horizon and the stitches fall into place.
  const tries: Try[] = []
  const wayUp: (boolean | undefined)[] = []
  for (const { m, score, side } of ways) {
    if (score < top - 0.15) continue
    // A walk that starts from corners a little off can settle one tooth out along
    // the middle. Walking again from where it ended finds and undoes that.
    for (let round = 0; round < 3; round++) {
      const drift = SIDES.map((k) => teeth(light, m, k))
      SIDES.forEach((k, i) => applyDrift(m, k, drift[i]))
      joinCorners(m)
      if (Math.max(...drift.flatMap((d) => d.along.map(Math.abs))) < 0.75) break
    }
    const up = wayUp[side]
    const a = up === false ? null : readWith(light, m)
    const b = up === true ? null : readWith(light, turned(m))
    if (a) tries.push(a)
    if (b) tries.push(b)
    if (a && b) wayUp[side] = a.keyOrder > b.keyOrder
  }
  const upright = Math.max(...tries.map((t) => t.keyOrder))
  // A piece with one side cut off still leaves something border-shaped, and any
  // voice read from it would be nonsense. A side that is there has clear teeth.
  const whole = tries.filter((t) => t.keyOrder > upright - 1 && t.weakest > LEAST_TEETH)
  if (!whole.length) throw new PhotoError('cut-off', 'At least one side of the border is missing or covered.')
  const { reading } = whole.reduce((a, b) => (b.fit > a.fit ? b : a))
  if (reading.clarity < LEAST_CLEAR) throw new PhotoError('unclear', 'Most stitches do not match any thread in the key.')
  return reading
}

/** The same mesh with the piece turned upside down. */
function turned(m: Mesh): Mesh {
  const q = cornersOf(m.w).map(([x, y]) => project(m.h, x, y)) as Quad
  const f = new Mesh([q[2], q[3], q[0], q[1]], m.w)
  const turn = (a: Point[]) => a.map(([x, y]) => [-x, -y] as Point).reverse()
  f.top = turn(m.bottom)
  f.bottom = turn(m.top)
  f.left = turn(m.right)
  f.right = turn(m.left)
  return f
}

const signedArea = (q: Point[]) =>
  q.reduce((s, [x, y], i) => s + x * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * y, 0) / 2

interface Try {
  reading: Reading
  /** Highest when the thread key runs light to dark. */
  keyOrder: number
  /** Teeth score of the worst side. */
  weakest: number
  /** How well the inside of the piece agrees with this width. */
  fit: number
}

function readWith(light: Light, m: Mesh): Try {
  bend(light, m)
  const horizon = level(light, m)
  const w = m.w
  const cols = w - 2 * GUTTER
  const sample = (x: number, y: number) => {
    const [px, py] = m.at(x + 0.5, y + 0.5)
    const c = new Float64Array(3)
    light.box(px, py, m.size(x + 0.5, y + 0.5) * 0.34, c)
    return c
  }
  const lamp = new Lamp(
    bareSpots(cols)
      .map(([x, y]) => ({ x, y, c: sample(x, y) }))
      .filter((s) => {
        const [px, py] = m.at(s.x + 0.5, s.y + 0.5)
        return px > 2 && py > 2 && px < light.w - 2 && py < light.h - 2
      }),
    w,
  )
  /** Color of a stitch relative to the cloth next to it. */
  const plain = (x: number, y: number): number[] => {
    const c = sample(x, y)
    return [0, 1, 2].map((ch) => Math.max(0, c[ch]) / lamp.at(x, y, ch))
  }
  const veil = new Veil(plain, cols)
  // The cube root spreads dark threads apart about as much as light ones.
  const tint = (x: number, y: number): number[] => veil.lift(plain(x, y), x, y).map((v) => Math.cbrt(Math.max(0, v)))
  const key: number[][] = [[1, 1, 1]]
  for (let t = 1; t <= MELODY_THREAD; t++) {
    const s: number[][] = []
    for (const k of keyBlocks(cols))
      if (k.thread === t) for (let y = 0; y < k.h; y++) for (let x = 0; x < k.w; x++) s.push(tint(k.x + x, k.y + y))
    key.push([0, 1, 2].map((ch) => s.map((v) => v[ch]).sort((p, q) => p - q)[s.length >> 1]))
  }
  const gray = (v: number[]) => 0.25 * v[0] + 0.6 * v[1] + 0.15 * v[2]
  const dist = (p: number[], q: number[]) => (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2

  const tints: number[][] = []
  for (let y = 0; y < VOICE_ROWS; y++) for (let x = 0; x < cols; x++) tints.push(tint(GUTTER + x, VOICE_TOP + y))
  // Let the stitches themselves nudge the key: thread fades and photos tint.
  let centre = key.slice(0, SHADES + 1).map((c) => [...c])
  for (let it = 0; it < 3; it++) {
    const acc = centre.map((_, i) => ({ n: 40, s: key[i].map((v) => v * 40) }))
    for (const t of tints) {
      let bi = 0
      for (let i = 1; i < centre.length; i++) if (dist(t, centre[i]) < dist(t, centre[bi])) bi = i
      if (dist(t, centre[bi]) > 0.02) continue
      acc[bi].n++
      for (let ch = 0; ch < 3; ch++) acc[bi].s[ch] += t[ch]
    }
    centre = acc.map((a) => a.s.map((v) => v / a.n))
  }
  let clear = 0
  const cells = new Uint8Array(VOICE_ROWS * cols)
  tints.forEach((t, i) => {
    const d = centre.map((c) => Math.sqrt(dist(t, c)))
    let b = 0
    for (let k = 1; k < d.length; k++) if (d[k] < d[b]) b = k
    const second = Math.min(...d.filter((_, k) => k !== b))
    if (d[b] < 0.6 * second) clear++
    cells[i] = b
  })

  // Melody: in each column, the spot most like the melody thread.
  const melody = new Int8Array(cols).fill(-1)
  const mk = key[MELODY_THREAD]
  const axis = mk.map((v, ch) => v - key[0][ch])
  const len2 = axis.reduce((s, v) => s + v * v, 0) || 1
  for (let x = 0; x < cols; x++) {
    let bv = 0.5
    for (let y = 0; y < MELODY_ROWS; y++) {
      const t = tint(GUTTER + x, MELODY_TOP + y)
      const v = axis.reduce((s, a, ch) => s + a * (t[ch] - key[0][ch]), 0) / len2
      if (v > bv) {
        bv = v
        melody[x] = MELODY_ROWS - 1 - y
      }
    }
  }

  const threads = new Uint8Array(w * HEIGHT)
  for (let y = 0; y < VOICE_ROWS; y++)
    for (let x = 0; x < cols; x++) threads[(VOICE_TOP + y) * w + GUTTER + x] = cells[y * cols + x]
  for (let x = 0; x < cols; x++)
    if (melody[x] >= 0) threads[(MELODY_TOP + MELODY_ROWS - 1 - melody[x]) * w + GUTTER + x] = MELODY_THREAD
  // Shades must get darker down the key; upside down they get lighter.
  let keyOrder = 0
  for (let t = 1; t <= SHADES; t++) keyOrder += Math.sign(gray(key[t - 1]) - gray(key[t]) - 0.02)
  keyOrder += 1 - gray(key[DARKEST])
  const sides = SIDES.map((k) => teeth(light, m, k).score)
  const border = Math.min(1, sides.reduce((s, v) => s + v, 0) / 4)
  const quad = cornersOf(w).map(([x, y]) => m.at(x, y)) as Quad
  const clarity = clear / tints.length
  return {
    reading: { piece: { width: w, height: HEIGHT, cols, threads }, quad, border, clarity },
    keyOrder,
    weakest: Math.min(...sides),
    fit: horizon + clarity,
  }
}
