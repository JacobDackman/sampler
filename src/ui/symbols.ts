/**
 * Chart symbols. Each thread has a shape as well as a colour, so a chart works
 * in black and white and for people who do not see the colours apart.
 */
type RGB = [number, number, number]

/** Strokes and fills in a unit square. */
export const SHAPES: ({ line: [number, number][] } | { fill: [number, number][] } | { ring: number })[][] = [
  [{ fill: [[0.42, 0.42], [0.58, 0.42], [0.58, 0.58], [0.42, 0.58]] }],
  [{ line: [[0.28, 0.72], [0.72, 0.28]] }],
  [{ line: [[0.26, 0.26], [0.74, 0.74]] }, { line: [[0.26, 0.74], [0.74, 0.26]] }],
  [{ fill: [[0.27, 0.27], [0.73, 0.27], [0.73, 0.73], [0.27, 0.73]] }],
  [{ ring: 0.23 }],
]

export const luma = ([r, g, b]: RGB) => (0.299 * r + 0.587 * g + 0.114 * b) / 255

export function drawSymbol(
  g: CanvasRenderingContext2D,
  thread: number,
  rgb: RGB,
  x: number,
  y: number,
  s: number,
  done: boolean,
) {
  const css = `rgb(${rgb.join()})`
  if (done) {
    // Done stitches turn into thread: a solid, crossed square.
    g.fillStyle = css
    g.fillRect(x, y, s, s)
    g.strokeStyle = luma(rgb) > 0.55 ? 'rgba(0,0,0,.22)' : 'rgba(255,255,255,.28)'
    g.lineWidth = Math.max(1, s * 0.09)
    g.beginPath()
    g.moveTo(x + s * 0.12, y + s * 0.88)
    g.lineTo(x + s * 0.88, y + s * 0.12)
    g.moveTo(x + s * 0.12, y + s * 0.12)
    g.lineTo(x + s * 0.88, y + s * 0.88)
    g.stroke()
    return
  }
  g.fillStyle = `rgba(${rgb.join()},.3)`
  g.fillRect(x, y, s, s)
  g.fillStyle = g.strokeStyle = '#10141c'
  g.lineWidth = Math.max(1.2, s * 0.1)
  for (const m of SHAPES[thread - 1]) {
    g.beginPath()
    if ('ring' in m) {
      g.arc(x + s / 2, y + s / 2, m.ring * s, 0, 7)
      g.stroke()
      continue
    }
    const pts = 'line' in m ? m.line : m.fill
    pts.forEach(([u, v], i) => (i ? g.lineTo(x + u * s, y + v * s) : g.moveTo(x + u * s, y + v * s)))
    if ('fill' in m) g.fill()
    else g.stroke()
  }
}
