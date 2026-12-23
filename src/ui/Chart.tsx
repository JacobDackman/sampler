import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react'
import { HEIGHT, type Piece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import { drawSymbol } from './symbols.ts'

interface Props {
  piece: Piece
  set: string
  done: Uint8Array
  /** Columns of cloth to work on. */
  span: [number, number]
  onDone: (next: Uint8Array) => void
}


/** One strip of the chart, big enough to stitch from. Tap a stitch to tick it off. */
export function Chart({ piece, set, done, span, onDone }: Props) {
  const box = useRef<HTMLDivElement>(null)
  const canvas = useRef<HTMLCanvasElement>(null)
  const [wide, setWide] = useState(0)
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null)
  const drag = useRef<{ value: 0 | 1; next: Uint8Array; last: number } | null>(null)
  // Two columns either side show where you are. A phone has no room to spare for them.
  const small = wide > 0 && wide < 440
  const peek = small ? 0 : 2
  const from = Math.max(0, span[0] - peek)
  const to = Math.min(piece.width, span[1] + peek)
  const cols = to - from
  const left = small ? 22 : 34
  const cell = wide ? Math.floor(Math.min(30, (wide - left - 1) / cols)) : 0
  const top = 20
  const threads = useMemo(() => threadSet(set).threads, [set])

  useEffect(() => {
    const seen = new ResizeObserver((e) => setWide(e[0].contentRect.width))
    seen.observe(box.current!)
    return () => seen.disconnect()
  }, [])

  useEffect(() => {
    const c = canvas.current
    if (!c || !cell) return
    const dpr = Math.min(3, devicePixelRatio || 1)
    const W = left + cols * cell + 1
    const H = top + HEIGHT * cell + 1
    c.width = W * dpr
    c.height = H * dpr
    c.style.width = `${W}px`
    c.style.height = `${H}px`
    const g = c.getContext('2d')!
    g.scale(dpr, dpr)
    g.fillStyle = '#fff'
    g.fillRect(0, 0, W, H)
    for (let y = 0; y < HEIGHT; y++)
      for (let x = from; x < to; x++) {
        const i = y * piece.width + x
        const t = piece.threads[i]
        const mine = x >= span[0] && x < span[1]
        g.globalAlpha = mine ? 1 : 0.28
        if (t) drawSymbol(g, t, threads[t - 1].rgb, left + (x - from) * cell, top + y * cell, cell, done[i] === 1)
      }
    g.globalAlpha = 1
    // Fine lines for stitches, heavy ones every ten, the way charts are printed.
    for (let x = from; x <= to; x++) {
      const heavy = (x - 6) % 10 === 0
      g.fillStyle = heavy ? '#3c4454' : '#c9cdd6'
      g.fillRect(left + (x - from) * cell, top, 1, HEIGHT * cell + 1)
    }
    for (let y = 0; y <= HEIGHT; y++) {
      const heavy = y % 10 === 0
      g.fillStyle = heavy ? '#3c4454' : '#c9cdd6'
      g.fillRect(left, top + y * cell, cols * cell + 1, 1)
    }
    g.fillStyle = '#3c4454'
    g.font = '12px "Familjen Grotesk Variable", sans-serif'
    g.textAlign = 'right'
    g.textBaseline = 'middle'
    for (let y = 10; y <= HEIGHT; y += 10) g.fillText(String(y), left - 5, top + y * cell)
    for (let x = from; x <= to; x++) {
      if ((x - 6) % 10 !== 0) continue
      g.textAlign = x === to ? 'right' : 'center'
      g.fillText(String(x), left + (x - from) * cell, top - 9)
    }
    if (cursor) {
      g.strokeStyle = '#000'
      g.lineWidth = 3
      g.strokeRect(left + (cursor.x - from) * cell, top + cursor.y * cell, cell + 1, cell + 1)
    }
  }, [piece, done, span, cell, cols, from, to, left, threads, cursor])

  const at = (e: PointerEvent) => {
    const r = canvas.current!.getBoundingClientRect()
    const x = from + Math.floor((e.clientX - r.left - left) / cell)
    const y = Math.floor((e.clientY - r.top - top) / cell)
    if (x < span[0] || x >= span[1] || y < 0 || y >= HEIGHT) return -1
    const i = y * piece.width + x
    return piece.threads[i] ? i : -1
  }
  const down = (e: PointerEvent<HTMLCanvasElement>) => {
    const i = at(e)
    if (i < 0) return
    const next = done.slice()
    const value = done[i] ? 0 : 1
    if (e.pointerType === 'touch') return
    next[i] = value
    drag.current = { value, next, last: i }
    e.currentTarget.setPointerCapture(e.pointerId)
    onDone(next)
  }
  const move = (e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    const i = at(e)
    if (i < 0 || i === d.last) return
    d.last = i
    if (d.next[i] === d.value) return
    d.next = d.next.slice()
    d.next[i] = d.value
    onDone(d.next)
  }
  // On a phone a drag scrolls the chart, so only a clean tap ticks a stitch.
  const tap = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const p = e.nativeEvent as globalThis.PointerEvent
    if (p.pointerType !== 'touch') return
    const i = at(e as unknown as PointerEvent)
    if (i < 0) return
    const next = done.slice()
    next[i] = done[i] ? 0 : 1
    onDone(next)
  }
  const key = (e: KeyboardEvent) => {
    const c = cursor ?? { x: span[0], y: 0 }
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    }
    if (step[e.key]) {
      e.preventDefault()
      const [dx, dy] = step[e.key]
      setCursor({
        x: Math.max(span[0], Math.min(span[1] - 1, c.x + (cursor ? dx : 0))),
        y: Math.max(0, Math.min(HEIGHT - 1, c.y + (cursor ? dy : 0))),
      })
    } else if (e.key === ' ' || e.key === 'Enter') {
      e.preventDefault()
      const i = c.y * piece.width + c.x
      if (!piece.threads[i]) return
      const next = done.slice()
      next[i] = done[i] ? 0 : 1
      onDone(next)
    }
  }
  const spoken = () => {
    if (!cursor) return ''
    const i = cursor.y * piece.width + cursor.x
    const t = piece.threads[i]
    return `Row ${cursor.y + 1}, column ${cursor.x + 1}: ${t ? `${threads[t - 1].name}, ${done[i] ? 'done' : 'to do'}` : 'bare cloth'}`
  }
  return (
    <div className="chart" ref={box}>
      <canvas
        ref={canvas}
        tabIndex={0}
        role="application"
        aria-label="Chart of this strip. Arrow keys move, space ticks a stitch off."
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={() => (drag.current = null)}
        onPointerCancel={() => (drag.current = null)}
        onClick={tap}
        onKeyDown={key}
        onBlur={() => setCursor(null)}
      />
      <span className="unseen" aria-live="polite">
        {spoken()}
      </span>
    </div>
  )
}
