/**
 * The back of a printed page: everything a stranger needs to hear the front.
 * The same rules as docs/FORMAT.md, with the numbers of this very piece filled in.
 */
import { rgb, type PDFDocument, type PDFFont, type PDFImage, type PDFPage } from 'pdf-lib'
import { EDGE, GUTTER, HEIGHT, HORIZON, keyBlocks, MELODY_ROWS, MELODY_TOP, VOICE_ROWS, VOICE_TOP, type Piece } from '../engine/layout.ts'
import { SPEC } from '../engine/voice.ts'

const W = 792
const H = 612
const M = 36
const INK = rgb(0.06, 0.08, 0.11)
const SOFT = rgb(0.5, 0.53, 0.58)
const WHITE = rgb(1, 1, 1)

/** Text in a column. Returns the height of the line after it. */
function flow(p: PDFPage, s: string, x: number, y: number, width: number, font: PDFFont, size: number, lead = size * 1.36) {
  let line = ''
  const put = () => {
    p.drawText(line, { x, y, size, font, color: INK })
    y -= lead
  }
  for (const word of s.split(' ')) {
    const next = line ? `${line} ${word}` : word
    if (line && font.widthOfTextAtSize(next, size) > width) {
      put()
      line = word
    } else line = next
  }
  put()
  return y
}

function badge(p: PDFPage, n: number, x: number, y: number, font: PDFFont) {
  p.drawCircle({ x, y, size: 7.5, color: INK, borderColor: WHITE, borderWidth: 1.2 })
  const s = String(n)
  p.drawText(s, { x: x - font.widthOfTextAtSize(s, 9) / 2, y: y - 3.2, size: 9, font, color: WHITE })
}

/** `pic` is the piece alone with `margin` stitches of cloth around it, `what` the thing this page belongs to. */
export function backPage(doc: PDFDocument, piece: Piece, pic: PDFImage, margin: number, what: string, font: PDFFont, bold: PDFFont) {
  const p = doc.addPage([W, H])
  const key = keyBlocks(piece.cols).slice(0, 5)
  const seconds = (piece.cols * SPEC.columnMs) / 1000

  let y = flow(
    p,
    `${what} is somebody speaking, and the sound is in the stitches. If Sampler is gone, this page is enough: give it to anyone who can write a short computer program, or to a computer that can, and they can hear it.`,
    M, H - M - 46, 400, font, 11,
  )

  // Lines for a pen, as on the back of any old photograph.
  const penX = 478
  ;['Whose voice', 'Kept by', 'When'].forEach((s, i) => {
    const at = H - M - 20 - i * 27
    p.drawText(s, { x: penX, y: at, size: 10, font, color: INK })
    p.drawLine({ start: { x: penX + 66, y: at - 2 }, end: { x: W - M, y: at - 2 }, thickness: 0.7, color: SOFT })
  })

  /* The piece, with a number on each part. */
  const top = y - 6
  const fit = pic.scaleToFit(400, 180)
  const px = M + (400 - fit.width) / 2
  p.drawImage(pic, { x: px, y: top - fit.height, ...fit })
  const cell = fit.width / (piece.width + 2 * margin)
  const at = (c: number, r: number) => [px + (c + margin) * cell, top - (r + margin) * cell] as const
  const mid = GUTTER + piece.cols / 2
  badge(p, 1, ...at(mid, 0.5), bold)
  const [kx, kyMid] = at(EDGE + 1, VOICE_TOP + 13.5)
  p.drawLine({ start: { x: px - 6, y: kyMid }, end: { x: kx, y: kyMid }, thickness: 1.2, color: INK })
  badge(p, 2, px - 6, kyMid, bold)
  badge(p, 3, ...at(mid, VOICE_TOP + VOICE_ROWS / 2), bold)
  badge(p, 4, ...at(mid, HORIZON + 0.5), bold)
  badge(p, 5, ...at(mid, MELODY_TOP + MELODY_ROWS - 2), bold)

  let ky = top - 9
  const parts = [
    ['Border.', 'It has teeth on every second stitch, counted from both ends, so a bent picture can still be measured.'],
    ['Key.', 'What each thread looks like in this light: shades 1, 2, 3 and 4 from the top, then the melody thread.'],
    ['Voice.', '32 rows, low sounds at the bottom and high ones at the top. Darker is louder. Bare is quiet.'],
    ['Dashed line.', `Row ${HORIZON}. Only for measuring. It makes no sound.`],
    ['Melody.', '14 rows. One stitch in a column, higher for a higher voice. None means a breath or a hiss.'],
  ]
  parts.forEach(([name, what], i) => {
    badge(p, i + 1, penX - 14, ky + 3.4, bold)
    p.drawText(name, { x: penX, y: ky, size: 10, font: bold, color: INK })
    ky = flow(p, what, penX, ky - 13, W - M - penX, font, 10, 13) - 5
  })

  /* The rules, in three columns. */
  y = Math.min(top - 180, ky) - 16
  p.drawLine({ start: { x: M, y: y + 14 }, end: { x: W - M, y: y + 14 }, thickness: 0.7, color: SOFT })
  const last = GUTTER + piece.cols - 1
  const rules: [string, string[]][] = [
    [
      'Read the stitches',
      [
        `The picture is ${piece.width} stitches wide and ${HEIGHT} high. Count from 0 at the top left corner of the border.`,
        `Voice: rows ${VOICE_TOP} to ${VOICE_TOP + VOICE_ROWS - 1}. Melody: rows ${MELODY_TOP} to ${MELODY_TOP + MELODY_ROWS - 1}. Both run from column ${GUTTER} to column ${last}, and time runs from left to right.`,
        `Key: columns ${EDGE} and ${EDGE + 1}, and again in ${piece.width - EDGE - 2} and ${piece.width - EDGE - 1}. Its five blocks are ${key[0].h} high and start at rows ${key.map((k) => k.y).join(', ')}. Name every stitch by the block it looks most like, or bare.`,
        `One column lasts ${SPEC.columnMs} milliseconds, so this voice lasts ${seconds} seconds.`,
      ],
    ],
    [
      'Turn shades into loudness',
      [
        'Give the voice rows a number b, from 0 at the bottom to 31 at the top. Each is a band of pitch.',
        'With mel(f) = 1127 x ln(1 + f / 700), band b is centered on the frequency whose mel is mel(80) + (b + 1) / 33 x (mel(7000) - mel(80)).',
        'Its level in decibels: 0 for shade 4, -11.25 for shade 3, -22.5 for shade 2, -33.75 for shade 1, -59 for bare cloth. Then subtract 12 x b / 31.',
      ],
    ],
    [
      'Make the sound',
      [
        'Give the melody rows a number r, from 0 at the bottom to 13 at the top. The pitch is 75 x (400 / 75) ^ (r / 13) hertz.',
        'Where a column has a melody stitch, make a buzz: add waves at that pitch and at 2, 3, 4 times that pitch and so on, up to 7,600 hertz, all equally strong. Where it has none, make noise of the same total strength.',
        'Filter it so that the center of each band has its level in the middle of each column, sliding in decibels from band to band and column to column. That is the voice.',
      ],
    ],
  ]
  const col = (W - 2 * M - 2 * 22) / 3
  let low = y
  rules.forEach(([name, lines], i) => {
    const x = M + i * (col + 22)
    p.drawText(name, { x, y: y - 6, size: 11.5, font: bold, color: INK })
    let ry = y - 23
    for (const l of lines) ry = flow(p, l, x, ry, col, font, 10, 13.2) - 4
    low = Math.min(low, ry)
  })

  // What room is left belongs to the pen as well.
  const ask = 'Something to remember about them'
  const first = Math.max(M - 4, Math.min(low - 20, M + 34))
  p.drawText(ask, { x: M, y: first, size: 10, font, color: INK })
  for (let at = first; at >= M - 4; at -= 25)
    p.drawLine({
      start: { x: at === first ? M + font.widthOfTextAtSize(ask, 10) + 8 : M, y: at - 2 },
      end: { x: W - M, y: at - 2 },
      thickness: 0.7,
      color: SOFT,
    })
  return p
}
