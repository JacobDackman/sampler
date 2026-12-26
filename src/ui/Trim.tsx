/** Choosing which seconds of a recording become the piece. */
import { useMemo, useRef, useState, type KeyboardEvent, type PointerEvent as Press, type RefObject } from 'react'
import { MAX_STRIPS } from '../engine/layout.ts'
import { SPEC, RATE } from '../engine/voice.ts'
import { STRIP_SAMPLES, STRIP_SECONDS, clampStrips, justHeard, loudness, type Window } from '../lib/trim.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Icon } from './Icon.tsx'

interface TrimProps {
  take: Float32Array
  win: Window
  onWin: (w: Window) => void
}

/** Samples shown at once. A longer recording gets a second row of bars that shows all of it. */
const VIEW = 12 * RATE
const BARS = 120

const clock = (samples: number) => {
  const s = Math.floor(samples / RATE)
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** The recording as bars, with a window you can slide, stretch and shrink in quarter seconds. */
export function Trim({ take, win, onWin }: TrimProps) {
  const width = win.strips * STRIP_SAMPLES
  const long = take.length > VIEW
  const span = long ? VIEW : Math.max(take.length, win.from + width)
  const [look, setLook] = useState(0)
  // Follow the window when it leaves the part on show.
  const step = Math.ceil(span / BARS)
  const inView = win.from >= look && win.from + width <= look + span
  const middle = between(0, win.from - (span - width) / 2, Math.max(0, take.length - span))
  const at = !long ? 0 : inView ? look : Math.floor(middle / step) * step
  if (at !== look) setLook(at)

  // Measured over the whole recording, so hiss between words looks like hiss.
  const all = useMemo(() => loudness(take, step), [take, step])
  const bars = Array.from({ length: BARS }, (_, i) => all[at / step + i] ?? 0)
  const last = Math.max(0, take.length - STRIP_SAMPLES)
  const slide = (from: number) => onWin({ ...win, from: Math.round(between(0, from, last)) })
  const box = useRef<HTMLDivElement>(null)
  const head = useRef<HTMLElement>(null)
  const grip = useRef<{ x: number; from: number } | null>(null)
  const down = (e: Press<HTMLDivElement>) => {
    grip.current = { x: e.clientX, from: win.from }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: Press<HTMLDivElement>) => {
    if (!grip.current) return
    const from = grip.current.from + ((e.clientX - grip.current.x) / box.current!.clientWidth) * span
    slide(long ? between(at, from, at + span - width) : from)
  }
  return (
    <div className="trim">
      {long && <Whole take={take} win={win} onWin={onWin} head={head} />}
      <div className="trim-bars" ref={box}>
        <Bars of={bars} />
        {!long && <em ref={head} hidden />}
        <div
          className="trim-window"
          role="slider"
          tabIndex={0}
          aria-label="Where the piece starts, in seconds"
          aria-valuemin={0}
          aria-valuemax={Number((last / RATE).toFixed(2))}
          aria-valuenow={Number((win.from / RATE).toFixed(2))}
          style={{ left: `${(100 * (win.from - at)) / span}%`, width: `${(100 * width) / span}%` }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => (grip.current = null)}
          onPointerCancel={() => (grip.current = null)}
          onKeyDown={(e) => arrows(e, 0.05 * RATE, (by) => slide(win.from + by))}
        />
      </div>
      {!long && take.length > MAX_STRIPS * STRIP_SAMPLES && <Listen take={take} win={win} onWin={onWin} head={head} span={span} />}
      <div className="trim-size">
        <button type="button" aria-label="A quarter second shorter" onClick={() => onWin({ ...win, strips: clampStrips(win.strips - 1) })}>
          −
        </button>
        <output>{(win.strips * STRIP_SECONDS).toFixed(2)} seconds</output>
        <button type="button" aria-label="A quarter second longer" onClick={() => onWin({ ...win, strips: clampStrips(win.strips + 1) })}>
          +
        </button>
        <span className="small">Drag the box to choose which words to keep.</span>
      </div>
    </div>
  )
}

/** All of a long recording: tap to look somewhere, or listen through and keep the words as they go by. */
function Whole({ take, win, onWin, head }: TrimProps & { head: RefObject<HTMLElement | null> }) {
  const bars = useMemo(() => [...loudness(take, Math.ceil(take.length / BARS))], [take])
  const width = win.strips * STRIP_SAMPLES
  const slide = (from: number) => onWin({ ...win, from: Math.round(between(0, from, take.length - width)) })
  const look = (e: Press<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect()
    slide(((e.clientX - r.left) / r.width) * take.length - width / 2)
  }
  return (
    <div className="whole">
      <p className="small">
        This recording is {clock(take.length)} long. Tap the bars to jump there, or listen and keep the words when you hear
        them.
      </p>
      <div
        className="whole-bars"
        role="slider"
        tabIndex={0}
        aria-label="Where to look in the whole recording"
        aria-valuemin={0}
        aria-valuemax={Math.floor((take.length - width) / RATE)}
        aria-valuenow={Math.floor(win.from / RATE)}
        aria-valuetext={`${clock(win.from)} of ${clock(take.length)}`}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId)
          look(e)
        }}
        onPointerMove={(e) => e.currentTarget.hasPointerCapture(e.pointerId) && look(e)}
        onKeyDown={(e) => arrows(e, RATE, (by) => slide(win.from + by))}
      >
        <Bars of={bars} />
        <b style={{ left: `${(100 * win.from) / take.length}%`, width: `${(100 * width) / take.length}%` }} />
        <em ref={head} hidden />
      </div>
      <Listen take={take} win={win} onWin={onWin} head={head} span={take.length} />
    </div>
  )
}

interface ListenProps extends TrimProps {
  /** The line that moves along the bars, and how many samples those bars show. */
  head: RefObject<HTMLElement | null>
  span: number
}

/** Play on from the window, and move it to the words that have just gone by. */
function Listen({ take, win, onWin, head, span }: ListenProps) {
  const speaker = useSpeaker()
  const heard = useRef(0)
  const listen = () => {
    if (speaker.playing) return speaker.hush()
    const from = win.from
    void speaker.say(take.subarray(from), (col) => {
      if (col >= 0) heard.current = Math.min(take.length, from + (col * SPEC.columnMs * RATE) / 1000)
      if (!head.current) return
      head.current.style.left = `${(100 * heard.current) / span}%`
      head.current.hidden = col < 0
    })
  }
  const keep = () => {
    onWin(justHeard(take, heard.current))
    speaker.hush()
  }
  return (
    <div className="row">
      <button type="button" className="big ghost" onClick={listen}>
        <Icon name={speaker.playing ? 'stop' : 'play'} /> {speaker.playing ? 'Stop' : `Listen from ${clock(win.from)}`}
      </button>
      {speaker.playing && (
        <button type="button" className="big" onClick={keep}>
          Keep what I just heard
        </button>
      )}
    </div>
  )
}

const Bars = ({ of }: { of: number[] }) => of.map((v, i) => <i key={i} style={{ height: `${Math.max(3, Math.sqrt(v) * 100)}%` }} />)

const between = (low: number, v: number, high: number) => Math.max(low, Math.min(high, v))

function arrows(e: KeyboardEvent, step: number, by: (samples: number) => void) {
  const d = { ArrowLeft: -1, ArrowRight: 1, PageUp: -10, PageDown: 10, Home: -Infinity, End: Infinity }[e.key]
  if (!d) return
  e.preventDefault()
  by(d * step)
}
