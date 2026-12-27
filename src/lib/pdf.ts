/** Two things to print: a page to frame, and the chart to sew from. Each ends with the rules for hearing it. */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib'
import { drawWeave } from '../engine/cloth.ts'
import { GUTTER, HEIGHT, STRIP, type Piece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import { SHAPES } from '../ui/symbols.ts'
import { backPage } from './back.ts'
import { run } from './engine.ts'
import { hoursFor, sizeOn, stripSpan, threadCounts } from './progress.ts'

// US Letter on its side; also fits A4 with a little more margin.
const W = 792
const H = 612
const M = 36
const CELL = 9
const COLS = 70
/** Bare cloth around a drawn piece, in stitches. */
const MARGIN = 3
const INK = rgb(0.06, 0.08, 0.11)
const GREY = rgb(0.72, 0.74, 0.78)
const tone = (c: number[], k = 0) => rgb(...(c.map((v) => (v / 255) * (1 - k) + k) as [number, number, number]))

/** Write a title in any script: as text where the PDF font can, as a picture where it cannot. */
async function writeTitle(doc: PDFDocument, p: PDFPage, s: string, f: PDFFont, y: number, size: number) {
  const known = new Set(f.getCharacterSet())
  if ([...s].every((c) => known.has(c.codePointAt(0)!)))
    return p.drawText(s, { x: M, y, size: Math.min(size, (size * (W - 2 * M)) / f.widthOfTextAtSize(s, size)), font: f, color: INK })
  await drawnText(doc, p, s, y, size, W - 2 * M)
}

/** Text in the site's own typeface, as a picture. Knows every script the browser does. */
async function drawnText(doc: PDFDocument, p: PDFPage, s: string, y: number, size: number, room: number) {
  await document.fonts.load('700 96px "Familjen Grotesk Variable"', s)
  const c = document.createElement('canvas')
  const g = c.getContext('2d')!
  const type = '700 96px "Familjen Grotesk Variable", system-ui, sans-serif'
  g.font = type
  c.width = Math.ceil(g.measureText(s).width) + 8
  c.height = 136
  g.font = type
  g.fillStyle = '#0f141c'
  g.fillText(s, 0, 100)
  const png = await doc.embedPng(c.toDataURL('image/png'))
  const k = Math.min(size / 96, room / c.width)
  p.drawImage(png, { x: M, y: y - 36 * k, width: c.width * k, height: c.height * k })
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

/** The finished piece, on cloth that carries on until the picture is about `ratio` times as wide as it is high. */
async function clothJpg(piece: Piece, set: string, ratio: number, taller = false): Promise<ArrayBuffer> {
  const cell = 10
  const pic = await run('cloth', { piece, set, cell, margin: MARGIN })
  const weave = drawWeave(cell)
  const tile = document.createElement('canvas')
  tile.width = tile.height = cell
  tile.getContext('2d')!.putImageData(new ImageData(weave.data as Uint8ClampedArray<ArrayBuffer>, cell, cell), 0, 0)
  const more = (px: number) => Math.max(0, Math.round(px / cell / 2)) * cell
  const beside = more(pic.height * ratio - pic.width)
  const above = taller ? more(pic.width / ratio - pic.height) : 0
  const c = document.createElement('canvas')
  c.width = pic.width + 2 * beside
  c.height = pic.height + 2 * above
  const g = c.getContext('2d')!
  g.fillStyle = g.createPattern(tile, 'repeat')!
  g.fillRect(0, 0, c.width, c.height)
  g.putImageData(new ImageData(pic.data as Uint8ClampedArray<ArrayBuffer>, pic.width, pic.height), beside, above)
  const blob = await new Promise<Blob | null>((yes) => c.toBlob(yes, 'image/jpeg', 0.9))
  if (!blob) throw new Error('no picture')
  return blob.arrayBuffer()
}

/** The last page of everything printed: how to hear it without this site. */
async function addBack(doc: PDFDocument, piece: Piece, set: string, what: string, font: PDFFont) {
  const pic = await doc.embedJpg(await clothJpg(piece, set, 0))
  const p = backPage(doc, piece, pic, MARGIN, what, font, await doc.embedFont(StandardFonts.HelveticaBold))
  await drawnText(doc, p, 'The back of a voice', H - M - 20, 25, 400)
}

/** A page to put on a wall or in the post, and its back. It speaks as printed, and the caption does not give the words away. */
export async function framePdf(title: string, piece: Piece, set: string, site: string): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create()
  doc.setTitle(title || 'A voice')
  doc.setCreator('Sampler')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const p = doc.addPage([W, H])
  const tall = 468
  const pic = await doc.embedJpg(await clothJpg(piece, set, (W - 2 * M) / tall, true))
  p.drawImage(pic, { x: M, y: H - M - tall, width: W - 2 * M, height: tall })
  const y = M + 14
  if (title) await drawnText(doc, p, title, y, 26, 400)
  const lines = ['This is a voice. To hear it, photograph', `the whole picture at ${site}/hear`]
  lines.forEach((l, i) =>
    p.drawText(l, { x: W - M - font.widthOfTextAtSize(l, 10.5), y: y + 13 - i * 15, size: 10.5, font, color: INK }),
  )
  await addBack(doc, piece, set, 'The picture on the front', font)
  return (await doc.save()) as Uint8Array<ArrayBuffer>
}

/** `open` limits the chart to the first strips of a gift that is still partly sealed. */
export async function chartPdf(title: string, piece: Piece, set: string, open?: number): Promise<Uint8Array<ArrayBuffer>> {
  const doc = await PDFDocument.create()
  doc.setTitle(title)
  doc.setCreator('Sampler')
  const font = await doc.embedFont(StandardFonts.Helvetica)
  const bold = await doc.embedFont(StandardFonts.HelveticaBold)
  const { threads, name } = threadSet(set)
  const strips = piece.cols / STRIP
  const part = open !== undefined && open < strips
  const end = part ? stripSpan(open - 1, strips)[1] : piece.width
  const counts = threadCounts(piece)
  const total = counts.reduce((a, b) => a + b)

  /* Page 1: the plan. */
  const p = doc.addPage([W, H])
  await writeTitle(doc, p, title, bold, H - M - 22, 24)
  const pic = await doc.embedJpg(await clothJpg(piece, set, (W - 2 * M) / 320))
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
    const n = part ? '' : counts[i].toLocaleString('en-US')
    p.drawText(n, { x: M + 270 - font.widthOfTextAtSize(n, 10.5), y, size: 10.5, font, color: INK })
    y -= 19
  })
  const [h0, h1] = hoursFor(total)
  const lines = [
    part
      ? `Strips 1 to ${open} of ${strips}. The piece will be ${piece.width} wide by ${piece.height} high.`
      : `${total.toLocaleString('en-US')} stitches, ${piece.width} wide by ${piece.height} high. About ${h0} to ${h1} hours.`,
    ...[14, 16, 18].map((c) => {
      const s = sizeOn(piece, c)
      return `On ${c}-count: ${s.w.toFixed(1)} x ${s.h.toFixed(1)} in (${(s.w * 2.54).toFixed(0)} x ${(s.h * 2.54).toFixed(0)} cm). Cut the cloth 3 in bigger each way.`
    }),
    'White or cream cloth. Full crosses, two strands on 14-count, one or two on finer. Small arrows mark the middle.',
    'Keep the border, its teeth, the dashed line and the color blocks: a phone needs them.',
    ...(part ? [] : ['Try it before you sew: photograph the picture above at the Hear page of Sampler.']),
    'When it is sewn, photograph it the same way: flat, close, with the whole border in view.',
  ]
  y = y0
  for (const l of lines) {
    p.drawText(l, { x: M + 310, y, size: 10, font, color: INK, maxWidth: W - 2 * M - 310, lineHeight: 13 })
    y -= font.widthOfTextAtSize(l, 10) > W - 2 * M - 310 ? 31 : 18
  }

  /* The chart, cut at strip lines, with two columns repeated across each join. */
  const pages: [number, number][] = []
  for (let a = 0; a < end; ) {
    let b = Math.min(end, a + COLS)
    if (b < end) {
      b = GUTTER + Math.floor((b - GUTTER) / 10) * 10
      if (end - b < 16) b -= 10
    }
    pages.push([a, b])
    a = b
  }
  for (const [n, [a, b]] of pages.entries()) {
    const q = doc.addPage([W, H])
    const from = Math.max(0, a - (n ? 2 : 0))
    const cols = b - from
    const x0 = Math.round((W - cols * CELL) / 2)
    const top = H - 60
    await writeTitle(doc, q, title, bold, H - 30, 11)
    const tag = `Chart ${n + 1} of ${pages.length}`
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
      // Strips are numbered as on the screen.
      const strip = (c - GUTTER) / STRIP + 1
      if (heavy && c < b && strip <= strips) {
        const s = `Strip ${strip}`
        q.drawText(s, { x: x + (STRIP * CELL - font.widthOfTextAtSize(s, 7)) / 2, y: top + 4, size: 7, font, color: INK })
      }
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
    // The middle of the piece, where many people like to begin.
    const point = (px: number, py: number, dx: number, dy: number) =>
      q.drawSvgPath(`M 0 0 L ${-4 * dx - 4 * dy} ${-4 * dy - 4 * dx} L ${-4 * dx + 4 * dy} ${-4 * dy + 4 * dx} Z`, { x: px, y: py, color: INK })
    const mid = piece.width / 2
    if (mid >= from && mid <= b) {
      const mx = x0 + (mid - from) * CELL
      point(mx, top + 1, 0, 1)
      point(mx, top - HEIGHT * CELL - 1, 0, -1)
    }
    if (!n) point(x0 - 1, top - (HEIGHT / 2) * CELL, 1, 0)
    if (b === piece.width) point(x0 + cols * CELL + 1, top - (HEIGHT / 2) * CELL, -1, 0)
    let x = M
    threads.forEach((t, i) => {
      symbol(q, i + 1, t.rgb, x, 36, 10)
      const s = `${t.code} ${t.name}`
      q.drawText(s, { x: x + 14, y: 28, size: 8.5, font, color: INK })
      x += 30 + font.widthOfTextAtSize(s, 8.5)
    })
  }
  if (!part) await addBack(doc, piece, set, 'The finished piece', font)
  return (await doc.save()) as Uint8Array<ArrayBuffer>
}
