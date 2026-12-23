/** The printed chart: one page to shop and plan from, then the chart itself. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { GUTTER, HEIGHT, type Piece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import { SHAPES } from '../ui/symbols.ts'
import { run } from './engine.ts'
import { hoursFor, sizeOn, threadCounts } from './progress.ts'

// US Letter on its side; also fits A4 with a little more margin.
const W = 792
const H = 612
const M = 36
const CELL = 9
const COLS = 70
const INK = rgb(0.06, 0.08, 0.11)
const GREY = rgb(0.72, 0.74, 0.78)
const tone = (c: number[], k = 0) => rgb(...(c.map((v) => (v / 255) * (1 - k) + k) as [number, number, number]))

/** The standard PDF fonts only know Latin letters. */
const plain = (s: string, f: PDFFont) => {
  const known = new Set(f.getCharacterSet())
  return [...s].map((c) => (known.has(c.codePointAt(0)!) ? c : '?')).join('')
}

function symbol(p: PDFPage, thread: number, c: number[], x: number, y: number, s: number) {
  p.drawRectangle({ x, y: y - s, width: s, height: s, color: tone(c, 0.68) })
  const at = ([u, v]: [number, number]) => ({ x: x + u * s, y: y - v * s })
  for (const m of SHAPES[thread - 1]) {
    if ('ring' in m) p.drawCircle({ x: x + s / 2, y: y - s / 2, size: m.ring * s, borderColor: INK, borderWidth: s * 0.1 })
    else if ('line' in m) p.drawLine({ start: at(m.line[0]), end: at(m.line[1]), thickness: s * 0.11, color: INK })
    else {
      const [a, , b] = m.fill
      p.drawRectangle({ x: x + a[0] * s, y: y - b[1] * s, width: (b[0] - a[0]) * s, height: (b[1] - a[1]) * s, color: INK })
    }
  }
}

async function clothPng(piece: Piece, set: string): Promise<ArrayBuffer> {
  const pic = await run('cloth', { piece, set, cell: 10, margin: 3 })
  const c = document.createElement('canvas')
  c.width = pic.width
  c.height = pic.height
  c.getContext('2d')!.putImageData(new ImageData(pic.data as Uint8ClampedArray<ArrayBuffer>, pic.width, pic.height), 0, 0)
  const blob = await new Promise<Blob | null>((yes) => c.toBlob(yes, 'image/jpeg', 0.9))
  if (!blob) throw new Error('no picture')
  return blob.arrayBuffer()
}

export async function chartPdf(title: string, piece: Piece, set: string): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setCreator('Sampler')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const { threads, name } = threadSet(set)
  const counts = threadCounts(piece)
  const total = counts.reduce((a, b) => a + b)

  /* Page 1: the plan. */
  const p = doc.addPage([W, H])
  p.drawText(plain(title, bold), { x: M, y: H - M - 22, size: 24, font: bold, color: INK, maxWidth: W - 2 * M })
  const pic = await doc.embedJpg(await clothPng(piece, set))
  const fit = pic.scaleToFit(W - 2 * M, 320)
  const picTop = H - M - 40
  p.drawImage(pic, { x: M, y: picTop - fit.height, ...fit })
  const y0 = picTop - fit.height - 28
  let y = y0
  p.drawText(`Threads: ${name}`, { x: M, y, size: 12, font: bold, color: INK })
  y -= 22
  threads.forEach((t, i) => {
    symbol(p, i + 1, t.rgb, M, y + 11, 14)
    p.drawText(`DMC ${t.code}  ${t.name}`, { x: M + 22, y, size: 10.5, font, color: INK })
    const n = counts[i].toLocaleString('en-US')
    p.drawText(n, { x: M + 270 - font.widthOfTextAtSize(n, 10.5), y, size: 10.5, font, color: INK })
    y -= 19
  })
  const [h0, h1] = hoursFor(total)
  const lines = [
    `${total.toLocaleString('en-US')} stitches, ${piece.width} wide by ${piece.height} high. About ${h0} to ${h1} hours.`,
    ...[14, 16, 18].map((c) => {
      const s = sizeOn(piece, c)
      return `On ${c}-count: ${s.w.toFixed(1)} x ${s.h.toFixed(1)} in (${(s.w * 2.54).toFixed(0)} x ${(s.h * 2.54).toFixed(0)} cm). Cut the cloth 3 in bigger each way.`
    }),
    'White or cream cloth. Full crosses, two strands on 14-count, one or two on finer.',
    'Keep the border, its teeth, the dashed line and the colour blocks: a phone needs them.',
    'To hear it, lay it flat and photograph the whole border at the Hear page of Sampler.',
  ]
  y = y0
  for (const l of lines) {
    p.drawText(l, { x: M + 310, y, size: 10, font, color: INK, maxWidth: W - 2 * M - 310, lineHeight: 13 })
    y -= font.widthOfTextAtSize(l, 10) > W - 2 * M - 310 ? 31 : 18
  }

  /* The chart, cut at strip lines, with two columns repeated across each join. */
  const pages: [number, number][] = []
  for (let a = 0; a < piece.width; ) {
    let b = Math.min(piece.width, a + COLS)
    if (b < piece.width) {
      b = GUTTER + Math.floor((b - GUTTER) / 10) * 10
      if (piece.width - b < 16) b -= 10
    }
    pages.push([a, b])
    a = b
  }
  pages.forEach(([a, b], n) => {
    const q = doc.addPage([W, H])
    const from = Math.max(0, a - (n ? 2 : 0))
    const cols = b - from
    const x0 = Math.round((W - cols * CELL) / 2)
    const top = H - 60
    q.drawText(plain(title, bold), { x: M, y: H - 30, size: 11, font: bold, color: INK })
    const tag = `Chart ${n + 1} of ${pages.length}, columns ${a + 1} to ${b}`
    q.drawText(tag, { x: W - M - font.widthOfTextAtSize(tag, 10), y: H - 30, size: 10, font, color: INK })
    for (let r = 0; r < HEIGHT; r++)
      for (let c = from; c < b; c++) {
        const t = piece.threads[r * piece.width + c]
        if (t) symbol(q, t, threads[t - 1].rgb, x0 + (c - from) * CELL, top - r * CELL, CELL)
      }
    const rule = (heavy: boolean) => ({ thickness: heavy ? 1 : 0.35, color: heavy ? INK : GREY })
    const lines: [boolean, () => void][] = []
    for (let c = from; c <= b; c++) {
      const heavy = (c - GUTTER) % 10 === 0
      const x = x0 + (c - from) * CELL
      lines.push([heavy, () => q.drawLine({ start: { x, y: top }, end: { x, y: top - HEIGHT * CELL }, ...rule(heavy) })])
      if (heavy) q.drawText(String(c), { x: x - font.widthOfTextAtSize(String(c), 7) / 2, y: top + 4, size: 7, font, color: INK })
    }
    for (let r = 0; r <= HEIGHT; r++) {
      const heavy = r % 10 === 0
      const y = top - r * CELL
      lines.push([heavy, () => q.drawLine({ start: { x: x0, y }, end: { x: x0 + cols * CELL, y }, ...rule(heavy) })])
      if (heavy && r) q.drawText(String(r), { x: x0 - 5 - font.widthOfTextAtSize(String(r), 7), y: y - 2.5, size: 7, font, color: INK })
    }
    for (const [heavy, draw] of lines) if (!heavy) draw()
    for (const [heavy, draw] of lines) if (heavy) draw()
    if (n)
      q.drawRectangle({ x: x0, y: top - HEIGHT * CELL, width: 2 * CELL, height: HEIGHT * CELL, color: rgb(1, 1, 1), opacity: 0.6 })
    let x = M
    threads.forEach((t, i) => {
      symbol(q, i + 1, t.rgb, x, 36, 10)
      const s = `${t.code} ${t.name}`
      q.drawText(s, { x: x + 14, y: 28, size: 8.5, font, color: INK })
      x += 30 + font.widthOfTextAtSize(s, 8.5)
    })
  })
  return (await doc.save()) as Uint8Array<ArrayBuffer>
}
