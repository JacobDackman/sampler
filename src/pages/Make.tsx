import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import { layPiece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import { RATE, bandEdges, encodeVoice, SPEC } from '../engine/voice.ts'
import { record, toSamples, type Recording } from '../lib/audio.ts'
import { token } from '../lib/bytes.ts'
import { hoursFor, sizeOn, threadCounts } from '../lib/progress.ts'
import { sample } from '../lib/samples.ts'
import { gridOf, packGrid, putPiece } from '../lib/store.ts'
import { STRIP_SAMPLES, STRIP_SECONDS, clampStrips, cut, findSpeech, loudness, type Window } from '../lib/trim.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Icon } from '../ui/Icon.tsx'
import { SetPicker } from '../ui/Threads.tsx'
import { go } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

/** Longest take. The piece itself holds four seconds of it. */
const TAKE = 8

export function Make() {
  const [set, setSet] = useState('harbour')
  useTheme(set)
  const [take, setTake] = useState<Float32Array | null>(null)
  return take ? (
    <Cut take={take} set={set} onSet={setSet} onAgain={() => setTake(null)} />
  ) : (
    <Take set={set} onTake={setTake} />
  )
}

function Take({ set, onTake }: { set: string; onTake: (x: Float32Array) => void }) {
  const [live, setLive] = useState<Recording | null>(null)
  const [trouble, setTrouble] = useState('')
  const canvas = useRef<HTMLCanvasElement>(null)
  const recording = useRef<Recording | null>(null)
  useEffect(() => () => recording.current?.cancel(), [])

  const accept = (x: Float32Array) => {
    let top = 0
    for (const v of x) top = Math.max(top, Math.abs(v))
    if (top < 0.004) return setTrouble('That came out silent. Check that the right microphone is on, then try again.')
    onTake(x)
  }
  const begin = async () => {
    setTrouble('')
    try {
      recording.current = await record()
      setLive(recording.current)
    } catch (e) {
      const name = (e as Error).name
      setTrouble(
        name === 'NotAllowedError'
          ? 'The browser is not allowed to use the microphone. Allow it in the address bar, or open a sound file instead.'
          : 'No microphone was found. You can open a sound file instead.',
      )
    }
  }
  const finish = async () => {
    const r = recording.current
    if (!r) return
    recording.current = null
    setLive(null)
    try {
      accept(await r.finish())
    } catch {
      setTrouble('That recording could not be read. Please try again.')
    }
  }
  const pick = async (f: File | undefined) => {
    if (!f) return
    setTrouble('')
    try {
      accept((await toSamples(f)).slice(0, RATE * 60))
    } catch {
      setTrouble(`${f.name} is not a sound this browser can open. MP3, M4A and WAV usually work.`)
    }
  }
  useLive(canvas, live, set, finish)

  return (
    <div className="page take">
      <h1>{live ? 'Go on, say it' : 'Say something short'}</h1>
      <p className="lead">
        A piece holds up to four seconds, about ten words. Speak close to the microphone in a quiet room, a little slower
        than usual.
      </p>
      <canvas ref={canvas} className="live" aria-hidden="true" />
      <div className="row">
        <button type="button" className="big" onClick={live ? finish : begin}>
          <Icon name={live ? 'stop' : 'mic'} /> {live ? 'Done' : 'Record'}
        </button>
        {!live && (
          <label className="big ghost file">
            Open a sound file
            <input type="file" accept="audio/*" onChange={(e) => pick(e.target.files?.[0])} />
          </label>
        )}
      </div>
      <p role="alert" className="trouble">
        {trouble}
      </p>
      {!live && (
        <p className="small">
          The sound never leaves this device. It is turned into stitches here, and then forgotten.
        </p>
      )}
    </div>
  )
}

/** Draw stitches as the microphone hears them, and stop after TAKE seconds. */
function useLive(
  ref: React.RefObject<HTMLCanvasElement | null>,
  live: Recording | null,
  set: string,
  finish: () => void,
) {
  const end = useRef(finish)
  end.current = finish
  useEffect(() => {
    const c = ref.current!
    const g = c.getContext('2d')!
    const cols = (TAKE * 1000) / SPEC.columnMs / 2
    const rows = SPEC.bands
    const threads = threadSet(set).threads
    const s = 8
    c.width = cols * s
    c.height = rows * s
    g.fillStyle = '#e9e3d3'
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) g.fillRect(x * s + 3, y * s + 3, 2, 2)
    if (!live) {
      // A faint voice where theirs will go.
      const eg = gridOf(sample('mother'))
      g.globalAlpha = 0.3
      eg.cells.forEach((v, i) => {
        if (!v) return
        g.fillStyle = `rgb(${threads[v - 1].rgb.join()})`
        g.fillRect((((cols - eg.cols) >> 1) + (i % eg.cols)) * s + 1, Math.floor(i / eg.cols) * s + 1, s - 1, s - 1)
      })
      g.globalAlpha = 1
      return
    }
    const bins = new Float32Array(live.analyser.frequencyBinCount)
    const hz = live.analyser.context.sampleRate / live.analyser.fftSize
    const edges = bandEdges(SPEC)
    const t0 = performance.now()
    let col = 0
    let top = -55
    let frame = 0
    const tick = () => {
      const t = (performance.now() - t0) / 1000
      if (t > TAKE) return end.current()
      const want = Math.floor((t * cols) / TAKE)
      if (want >= col) {
        live.analyser.getFloatFrequencyData(bins)
        const db = Array.from({ length: rows }, (_, b) => {
          let m = -200
          for (let i = Math.floor(edges[b] / hz); i <= Math.ceil(edges[b + 2] / hz) && i < bins.length; i++) m = Math.max(m, bins[i])
          return m + (SPEC.tiltDb * b) / rows
        })
        top = Math.max(top - 0.1, ...db)
        for (; col <= want && col < cols; col++)
          db.forEach((v, b) => {
            const level = Math.max(0, Math.min(4, Math.round(((v - top + SPEC.rangeDb) / SPEC.rangeDb) * 4)))
            if (!level) return
            g.fillStyle = `rgb(${threads[level - 1].rgb.join()})`
            g.fillRect(col * s + 1, (rows - 1 - b) * s + 1, s - 1, s - 1)
          })
      }
      frame = requestAnimationFrame(tick)
    }
    tick()
    return () => cancelAnimationFrame(frame)
  }, [ref, live, set])
}

interface CutProps {
  take: Float32Array
  set: string
  onSet: (id: string) => void
  onAgain: () => void
}

type Which = 'stitches' | 'voice'

function Cut({ take, set, onSet, onAgain }: CutProps) {
  const [win, setWin] = useState<Window>(() => findSpeech(take))
  const [title, setTitle] = useState('')
  const [full, setFull] = useState(false)
  const speaker = useSpeaker()
  const head = useRef<HTMLDivElement>(null)
  const voice = useMemo(() => cut(take, win), [take, win])
  const grid = useMemo(() => encodeVoice(voice), [voice])
  const piece = useMemo(() => layPiece(grid), [grid])
  const total = useMemo(() => threadCounts(piece).reduce((a, b) => a + b), [piece])
  const size = sizeOn(piece, 14)
  const [h0, h1] = hoursFor(total)
  const [which, setWhich] = useState<Which>('stitches')
  const on = (w: Which) => speaker.playing && which === w
  const say = (w: Which) => {
    if (on(w)) return speaker.hush()
    setWhich(w)
    void speaker.say(w === 'voice' ? voice : grid, (c) => moveHead(head.current, c, grid.cols))
  }

  const keep = () => {
    const id = token().slice(0, 10).replace(/[-_]/g, 'x')
    const ok = putPiece({
      id,
      title: title.trim() || 'Untitled voice',
      set,
      ...packGrid(grid),
      done: '',
      made: new Date().toISOString(),
    })
    if (ok) go(`/piece/${id}`)
    else setFull(true)
  }
  return (
    <>
      <Cloth grid={grid} set={set} headRef={head} maxHeight="min(46vh, 26rem)" label="Your voice as cross-stitch" />
      <div className="page cut">
        <div className="cut-main">
          <h1>Here you are in thread</h1>
          <Trim take={take} win={win} onWin={setWin} />
          <div className="row">
            <button type="button" className="big" aria-pressed={on('stitches')} onClick={() => say('stitches')}>
              <Icon name={on('stitches') ? 'stop' : 'play'} /> Hear the stitches
            </button>
            <button type="button" className="big ghost" aria-pressed={on('voice')} onClick={() => say('voice')}>
              <Icon name={on('voice') ? 'stop' : 'play'} /> Hear yourself
            </button>
            <button type="button" className="big ghost" onClick={onAgain}>
              Say it again
            </button>
          </div>
          <p className="small">
            Stitches sound grainier than you do. If a word is lost, try again slower and closer, with less noise around
            you.
          </p>
        </div>
        <div className="cut-side">
          <SetPicker value={set} onPick={onSet} />
          <dl className="facts">
            <div>
              <dt>Stitches</dt>
              <dd>{total.toLocaleString()}</dd>
            </div>
            <div>
              <dt>On 14-count cloth</dt>
              <dd>
                {size.w.toFixed(1)} × {size.h.toFixed(1)} in
              </dd>
            </div>
            <div>
              <dt>Time to sew</dt>
              <dd>
                {h0} to {h1} hours
              </dd>
            </div>
          </dl>
          <label className="text">
            Name it
            <input value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="Goodnight from Dad" />
          </label>
          <button type="button" className="big wide" onClick={keep}>
            Keep this piece <Icon name="next" />
          </button>
          {full && (
            <p role="alert" className="trouble">
              This browser will not store the piece. Private windows and full storage both cause this.
            </p>
          )}
        </div>
      </div>
    </>
  )
}

/** The take as bars, with a window you can slide, stretch and shrink in quarter seconds. */
function Trim({ take, win, onWin }: { take: Float32Array; win: Window; onWin: (w: Window) => void }) {
  const box = useRef<HTMLDivElement>(null)
  const grip = useRef<{ x: number; from: number } | null>(null)
  const length = Math.max(take.length, win.from + win.strips * STRIP_SAMPLES)
  const bars = useMemo(() => {
    const n = 120
    const x = new Float32Array(length)
    x.set(take)
    return [...loudness(x, Math.ceil(length / n))]
  }, [take, length])
  const last = Math.max(0, take.length - STRIP_SAMPLES)
  const slide = (from: number) => onWin({ ...win, from: Math.round(Math.max(0, Math.min(last, from))) })
  const down = (e: Press<HTMLDivElement>) => {
    grip.current = { x: e.clientX, from: win.from }
    e.currentTarget.setPointerCapture(e.pointerId)
  }
  const move = (e: Press<HTMLDivElement>) => {
    if (grip.current) slide(grip.current.from + ((e.clientX - grip.current.x) / box.current!.clientWidth) * length)
  }
  const seconds = (win.from / RATE).toFixed(2)
  return (
    <div className="trim">
      <div className="trim-bars" ref={box}>
        {bars.map((v, i) => (
          <i key={i} style={{ height: `${Math.max(3, Math.sqrt(v) * 100)}%` }} />
        ))}
        <div
          className="trim-window"
          role="slider"
          tabIndex={0}
          aria-label="Where the piece starts, in seconds"
          aria-valuemin={0}
          aria-valuemax={Number((last / RATE).toFixed(2))}
          aria-valuenow={Number(seconds)}
          style={{ left: `${(100 * win.from) / length}%`, width: `${(100 * win.strips * STRIP_SAMPLES) / length}%` }}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={() => (grip.current = null)}
          onPointerCancel={() => (grip.current = null)}
          onKeyDown={(e) => {
            const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]
            if (!d) return
            e.preventDefault()
            slide(win.from + d * RATE * 0.05)
          }}
        />
      </div>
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
