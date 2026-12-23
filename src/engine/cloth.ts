/** Draws a finished piece as stitched cloth, pixel by pixel. No canvas needed. */
import type { Piece } from './layout.ts'
import type { ThreadSet } from './threads.ts'

export interface Picture {
  width: number
  height: number
  data: Uint8ClampedArray
}

export interface ClothOptions {
  /** Pixels per stitch. */
  cell: number
  /** Bare cloth around the piece, in stitches. */
  margin: number
  cloth?: [number, number, number]
  seed?: number
  /** Only draw stitches this accepts (for half-finished pieces). */
  done?: (x: number, y: number) => boolean
  /** Perfectly even cloth, so a piece can sit on a tiled background. */
  plain?: boolean
  /** Mark the stitches still to come with a faint printed cross. */
  printed?: boolean
}

export const CLOTH: [number, number, number] = [252, 248, 238]

function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0 || 1
  return () => {
    s ^= s << 13
    s >>>= 0
    s ^= s >>> 17
    s ^= s << 5
    s >>>= 0
    return s / 4294967296
  }
}

const VARIANTS = 8

/** Coverage and shading of one cross stitch: a leg under, a leg over. */
function stitchSprites(cell: number, seed: number) {
  const pad = Math.ceil(cell * 0.12)
  const size = cell + 2 * pad
  const rand = rng(seed)
  const out: { alpha: Float32Array; shade: Float32Array }[] = []
  for (let v = 0; v < VARIANTS; v++) {
    const alpha = new Float32Array(size * size)
    const shade = new Float32Array(size * size)
    const jit = () => (rand() - 0.5) * cell * 0.09
    const legs = [
      [cell + jit(), jit(), jit(), cell + jit()], // under: / drawn first
      [jit(), jit(), cell + jit(), cell + jit()], // over: \
    ]
    const half = cell * (0.235 + rand() * 0.03)
    for (let L = 0; L < 2; L++) {
      const [x0, y0, x1, y1] = legs[L]
      const dx = x1 - x0
      const dy = y1 - y0
      const len = Math.hypot(dx, dy)
      const ux = dx / len
      const uy = dy / len
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          const px = x + 0.5 - pad - x0
          const py = y + 0.5 - pad - y0
          const along = px * ux + py * uy
          const across = px * -uy + py * ux
          const over = Math.max(0, -along, along - len)
          // The thread narrows where it dives into the hole.
          const w = half * (1 - 0.35 * Math.pow(Math.abs(along / len - 0.5) * 2, 3))
          const d = Math.hypot(over, Math.abs(across)) - w
          const a = Math.max(0, Math.min(1, 0.5 - d))
          if (a <= 0) continue
          const r = Math.max(-1, Math.min(1, across / w))
          // Round thread, lit from the upper left, with two plies of twist.
          const lit = 0.76 + 0.24 * Math.sqrt(1 - r * r) - 0.12 * r * (uy > 0 ? 1 : -1)
          const twist = 0.055 * Math.sin((along * 2 * Math.PI) / (cell * 0.3) + r * 2.4)
          const sheen = 0.1 * Math.exp(-(((along / len - 0.5) * 3.2) ** 2))
          const i = y * size + x
          const drop = L === 1 ? 1 : 0.88
          shade[i] = shade[i] * (1 - a) + (lit + twist + sheen) * drop * a
          alpha[i] = alpha[i] + a * (1 - alpha[i])
        }
    }
    out.push({ alpha, shade })
  }
  return { size, pad, out }
}

/** One cell of evenweave: a basket of threads with a hole at each corner. */
function weaveOf(cell: number): Float32Array {
  const weave = new Float32Array(cell * cell)
  for (let y = 0; y < cell; y++)
    for (let x = 0; x < cell; x++) {
      const u = (x + 0.5) / cell
      const v = (y + 0.5) / cell
      const hole = Math.exp(-((Math.min(u, 1 - u) ** 2 + Math.min(v, 1 - v) ** 2) / 0.0095))
      const over = Math.floor(u * 4) + (Math.floor(v * 4) % 2 ? 1 : 0)
      const strand = over % 2 ? Math.sin(((v * 4) % 1) * Math.PI) : Math.sin(((u * 4) % 1) * Math.PI)
      weave[y * cell + x] = 0.955 + 0.045 * strand - 0.42 * hole
    }
  return weave
}

/** A single bare cell, for tiling cloth past the edge of a piece. */
export function drawWeave(cell: number, cloth: [number, number, number] = CLOTH): Picture {
  const weave = weaveOf(cell)
  const data = new Uint8ClampedArray(cell * cell * 4)
  for (let i = 0; i < weave.length; i++) {
    for (let c = 0; c < 3; c++) data[i * 4 + c] = cloth[c] * weave[i]
    data[i * 4 + 3] = 255
  }
  return { width: cell, height: cell, data }
}

export function drawCloth(piece: Piece, set: ThreadSet, o: ClothOptions): Picture {
  const { cell, margin } = o
  const cloth = o.cloth ?? CLOTH
  const W = Math.round((piece.width + 2 * margin) * cell)
  const H = Math.round((piece.height + 2 * margin) * cell)
  const data = new Uint8ClampedArray(W * H * 4)
  const rand = rng(o.seed ?? 11)

  const weave = weaveOf(cell)
  const slub = new Float32Array(Math.ceil(H / cell) + Math.ceil(W / cell) + 2)
  for (let i = 0; i < slub.length; i++) slub[i] = o.plain ? 0 : (rand() - 0.5) * 0.02
  for (let y = 0; y < H; y++) {
    const cy = Math.floor(y / cell)
    for (let x = 0; x < W; x++) {
      const cx = Math.floor(x / cell)
      const m = weave[(y % cell) * cell + (x % cell)] + slub[cy] + slub[slub.length - 1 - cx]
      const i = (y * W + x) * 4
      data[i] = cloth[0] * m
      data[i + 1] = cloth[1] * m
      data[i + 2] = cloth[2] * m
      data[i + 3] = 255
    }
  }

  const sp = stitchSprites(cell, (o.seed ?? 11) + 5)
  for (let sy = 0; sy < piece.height; sy++)
    for (let sx = 0; sx < piece.width; sx++) {
      const th = piece.threads[sy * piece.width + sx]
      const pick = Math.floor(rand() * VARIANTS)
      const tone = 0.975 + rand() * 0.05
      if (!th) continue
      const [r, g, b] = set.threads[th - 1].rgb
      if (o.done && !o.done(sx, sy)) {
        if (o.printed) printMark(data, W, Math.round((sx + margin) * cell), Math.round((sy + margin) * cell), cell, [r, g, b])
        continue
      }
      const s = sp.out[pick]
      const ox = Math.round((sx + margin) * cell) - sp.pad
      const oy = Math.round((sy + margin) * cell) - sp.pad
      for (let y = 0; y < sp.size; y++)
        for (let x = 0; x < sp.size; x++) {
          const k = y * sp.size + x
          const a = s.alpha[k]
          if (a <= 0) continue
          const i = ((oy + y) * W + ox + x) * 4
          const m = s.shade[k] * tone
          // Dark thread still catches a little light.
          const lift = 7 * m
          data[i] = data[i] * (1 - a) + (r * m + lift) * a
          data[i + 1] = data[i + 1] * (1 - a) + (g * m + lift) * a
          data[i + 2] = data[i + 2] * (1 - a) + (b * m + lift) * a
        }
    }
  return { width: W, height: H, data }
}

/** The faint cross a printed kit shows where a stitch still has to go. */
function printMark(data: Uint8ClampedArray, W: number, x0: number, y0: number, cell: number, rgb: number[]) {
  const c = (cell - 1) / 2
  const arm = cell * 0.27
  const half = Math.max(0.55, cell * 0.05)
  for (let y = 0; y < cell; y++)
    for (let x = 0; x < cell; x++) {
      const dx = Math.abs(x - c)
      const dy = Math.abs(y - c)
      if (dx > arm || dy > arm) continue
      const a = 0.5 * Math.max(0, Math.min(1, half + 0.5 - Math.abs(dx - dy) / Math.SQRT2))
      if (a <= 0) continue
      const i = ((y0 + y) * W + x0 + x) * 4
      for (let k = 0; k < 3; k++) data[i + k] = data[i + k] * (1 - a) + rgb[k] * a
    }
}
