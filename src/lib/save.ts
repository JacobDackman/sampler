/** Make a PDF and hand it to the person. */
import type { Piece } from '../engine/layout.ts'

export async function savePdf(title: string, piece: Piece, set: string, open?: number) {
  const { chartPdf } = await import('./pdf.ts')
  hand(await chartPdf(title, piece, set, open), `${title} chart`)
}

/** A page to print and frame, with its back. */
export async function saveFrame(title: string, piece: Piece, set: string) {
  const { framePdf } = await import('./pdf.ts')
  hand(await framePdf(title, piece, set, location.host), title)
}

function hand(pdf: Uint8Array<ArrayBuffer>, title: string) {
  const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }))
  const a = document.createElement('a')
  a.href = url
  // Letters outside ASCII make some browsers drop the name altogether.
  const name = title.normalize('NFKD').replace(/\p{M}/gu, '')
  a.download = /^[\x20-\x7e]+$/.test(name) ? `${name.replace(/[^A-Za-z0-9 -]/g, '').trim() || 'sampler'}.pdf` : 'sampler.pdf'
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}
