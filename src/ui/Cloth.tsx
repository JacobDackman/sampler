import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type Ref } from 'react'
import { drawWeave } from '../engine/cloth.ts'
import { GUTTER, HEIGHT, layPiece } from '../engine/layout.ts'
import type { VoiceGrid } from '../engine/voice.ts'
import { run } from '../lib/engine.ts'

const tiles = new Map<number, string>()
function weaveTile(cell: number): string {
  let url = tiles.get(cell)
  if (!url) {
    const p = drawWeave(cell)
    const c = document.createElement('canvas')
    c.width = c.height = cell
    c.getContext('2d')!.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, cell, cell), 0, 0)
    url = `url(${c.toDataURL()})`
    tiles.set(cell, url)
  }
  return url
}

export interface ClothProps {
  grid: VoiceGrid
  set: string
  /** One flag per stitch; leave out for a finished piece. */
  done?: Uint8Array
  /** Bare stitches around the piece. */
  margin?: number
  label: string
  /** Set `--head` on this element (0 to 1) and `data-speaking` to sweep the needle. */
  headRef?: Ref<HTMLDivElement>
  /** Tallest the picture may be, as a CSS length. */
  maxHeight?: string
  children?: React.ReactNode
}

/** A piece, on cloth that carries on to the edges of its container. */
export function Cloth({ grid, set, done, margin = 3, label, headRef, maxHeight, children }: ClothProps) {
  const band = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const piece = useMemo(() => layPiece(grid), [grid])
  const wide = piece.width + 2 * margin
  const high = HEIGHT + 2 * margin
  const [box, setBox] = useState({ cell: 0, x: 0, y: 0 })
  const [drawn, setDrawn] = useState(false)

  useLayoutEffect(() => {
    const measure = () => {
      const b = band.current!.getBoundingClientRect()
      const c = canvas.current!.getBoundingClientRect()
      setBox((o) => {
        const n = { cell: c.width / wide, x: c.left - b.left, y: c.top - b.top }
        return Math.abs(o.cell - n.cell) + Math.abs(o.x - n.x) + Math.abs(o.y - n.y) < 0.01 ? o : n
      })
    }
    const seen = new ResizeObserver(measure)
    seen.observe(band.current!)
    seen.observe(canvas.current!)
    measure()
    return () => seen.disconnect()
  }, [wide])

  const cell = box.cell ? Math.max(4, Math.min(16, Math.round(box.cell * Math.min(2, devicePixelRatio || 1)))) : 0
  useEffect(() => {
    if (!cell) return
    let live = true
    run('cloth', { piece, set, cell, margin, done }).then((p) => {
      const c = canvas.current
      if (!live || !c) return
      c.width = p.width
      c.height = p.height
      c.getContext('2d')!.putImageData(new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height), 0, 0)
      setDrawn(true)
    })
    return () => {
      live = false
    }
  }, [piece, set, cell, margin, done])

  const style: CSSProperties = cell
    ? {
        backgroundImage: weaveTile(cell),
        backgroundSize: `${box.cell}px ${box.cell}px`,
        backgroundPosition: `${box.x}px ${box.y}px`,
      }
    : {}
  const pc = (n: number, of: number) => `${(100 * n) / of}%`
  return (
    <div className="cloth" ref={band} style={style}>
      <div
        className={maxHeight ? 'cloth-piece capped' : 'cloth-piece'}
        ref={headRef}
        style={{ aspectRatio: `${wide} / ${high}`, '--tall': maxHeight, '--wide': wide, '--high': high } as CSSProperties}
      >
        <canvas ref={canvas} role="img" aria-label={label} data-drawn={drawn} />
        <div
          className="sweep"
          aria-hidden="true"
          style={{
            left: pc(margin + GUTTER, wide),
            width: pc(grid.cols, wide),
            top: pc(margin + 2, high),
            height: pc(HEIGHT - 4, high),
          }}
        >
          <i className="veil" />
          <svg className="needle" viewBox="0 0 10 200" preserveAspectRatio="none">
            <path d="M5 200 L2.2 60 Q1.6 0 5 0 Q8.4 0 7.8 60 Z" />
            <path className="eye" d="M5 8 Q3.7 24 5 40 Q6.3 24 5 8 Z" />
          </svg>
        </div>
        {children}
      </div>
    </div>
  )
}

/** Moves the needle on a cloth without re-rendering it. */
export function moveHead(el: HTMLElement | null, col: number, cols: number) {
  if (!el) return
  if (col < 0) {
    delete el.dataset.speaking
    return
  }
  el.dataset.speaking = 'yes'
  el.style.setProperty('--head', String(Math.min(1, col / cols)))
}
