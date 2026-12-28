import { useEffect, useMemo, useRef, useState } from 'react'
import { layPiece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import { chartOf } from '../engine/mend.ts'
import { RATE, SPEC, bandEdges } from '../engine/voice.ts'
import { record, toSamples, type Recording } from '../lib/audio.ts'
import { token } from '../lib/bytes.ts'
import { mendWeights } from '../lib/mend.ts'
import { hoursFor, sizeOn, threadCounts } from '../lib/progress.ts'
import { sample } from '../lib/samples.ts'
import { UNTITLED, gridOf, packGrid, putPiece } from '../lib/store.ts'
import { cut, findSpeech, hasWords, type Window } from '../lib/trim.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Icon } from '../ui/Icon.tsx'
import { SetPicker } from '../ui/Threads.tsx'
import { Trim } from '../ui/Trim.tsx'
import { cameBack, go } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

/** A voicemail to try the page with. */
const SAMPLE = '/voices/voicemail.mp3'

interface Taken {
  take: Float32Array
  /** It came from a file, so it may be anybody's voice. */
  found: boolean
  /** It is the sample, so nobody mistakes it for a person. */
  made?: boolean
  weights: ArrayBuffer | null
}

/** Longest take. The piece itself holds four seconds of it. */
const TAKE = 8
/** Samples in the shortest take worth a piece. */
const SHORTEST = RATE / 4

/** The last recording and how it was cut, so that the Back button returns to it. Gone when the tab closes. */
let last: { take: Taken; set: string; win: Window; title: string } | null = null

export function Make() {
  const [was] = useState(() => (cameBack() ? last : null))
  const [set, setSet] = useState(was?.set ?? 'harbour')
  useTheme(set)
  const [take, setTake] = useState<Taken | null>(was?.take ?? null)
  return take ? (
    <Cut
      {...take}
      set={set}
      was={take === was?.take ? was : null}
      onSet={setSet}
      onAgain={() => setTake(null)}
      onLeave={(win, title) => (last = { take, set, win, title })}
    />
  ) : (
    <Take set={set} onTake={setTake} />
  )
}

function Take({ set, onTake }: { set: string; onTake: (take: Taken) => void }) {
  const [live, setLive] = useState<Recording | null>(null)
  const [trouble, setTrouble] = useState('')
  const [opening, setOpening] = useState(false)
  const canvas = useRef<HTMLCanvasElement>(null)
  const recording = useRef<Recording | null>(null)
  useEffect(() => {
    void mendWeights()
    // The link /make#sample opens the sample at once.
    if (location.hash === '#sample') {
      history.replaceState(null, '', '/make')
      void trySample()
    }
    return () => recording.current?.cancel()
  }, [])

  const accept = async (x: Float32Array, found: boolean, made = false) => {
    let top = 0
    for (const v of x) top = Math.max(top, Math.abs(v))
    if (top < 0.004) {
      return setTrouble(
        found ? 'There is no sound in that file.' : 'That came out silent. Check that the right microphone is on, then try again.',
      )
    }
    if (x.length < SHORTEST) return setTrouble('That is too short to hold a word. A piece needs half a second or more.')
    onTake({ take: x, found, made, weights: await mendWeights() })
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
      await accept(await r.finish(), false)
    } catch {
      setTrouble('That recording could not be read. Please try again.')
    }
  }
  const pick = async (f: File | undefined) => {
    if (!f) return
    setTrouble('')
    setOpening(true)
    try {
      await accept(await toSamples(f), true)
    } catch {
      setTrouble(`${f.name} is not a sound this browser can open. MP3, M4A and WAV usually work.`)
    }
    setOpening(false)
  }
  const trySample = async () => {
    setTrouble('')
    setOpening(true)
    try {
      const r = await fetch(SAMPLE)
      if (!r.ok) throw new Error(SAMPLE)
      await accept(await toSamples(await r.blob()), true, true)
    } catch {
      setTrouble('The sample did not load. Check your connection.')
    }
    setOpening(false)
  }
  useLive(canvas, live, set, finish)

  return (
    <div className="page take">
      <h1>{live ? 'Go on, say it' : 'Start with a voice'}</h1>
      <p className="lead">
        Open a voicemail you have kept, or say something new. A piece holds up to four seconds, about ten words, and you
        choose which four.
      </p>
      <canvas ref={canvas} className="live" aria-hidden="true" />
      <div className="row">
        {!live && (
          <label className="big file" aria-busy={opening}>
            {opening ? 'Opening it…' : 'Open a voicemail'}
            <input type="file" accept="audio/*" disabled={opening} onChange={(e) => pick(e.target.files?.[0])} />
          </label>
        )}
        <button type="button" className={live ? 'big' : 'big ghost'} onClick={live ? finish : begin} disabled={opening}>
          <Icon name={live ? 'stop' : 'mic'} /> {live ? 'Done' : 'Record'}
        </button>
      </div>
      <p role="alert" className="trouble">
        {trouble}
      </p>
      {!live && (
        <p>
          Nothing at hand?{' '}
          <button type="button" className="quiet" onClick={trySample} disabled={opening}>
            Try a sample voicemail
          </button>
          , spoken by a computer-made voice.
        </p>
      )}
      {!live && (
        <p className="small">
          MP3, M4A and WAV files work. On an iPhone, open the voicemail, tap Share and save it to Files. Most Android voicemail
          apps have Save or Send to. If you record, sit close to the microphone in a quiet room. The sound never leaves
          this device. It is turned into stitches here, and never saved.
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

interface CutProps extends Taken {
  set: string
  onSet: (id: string) => void
  onAgain: () => void
  /** How it was cut last time, when the Back button led here. */
  was: { win: Window; title: string } | null
  onLeave: (win: Window, title: string) => void
}

type Which = 'stitches' | 'voice'

function Cut({ take, found, made, weights, set, onSet, onAgain, was, onLeave }: CutProps) {
  const [win, setWin] = useState<Window>(() => was?.win ?? findSpeech(take))
  const [title, setTitle] = useState(was?.title ?? '')
  const [full, setFull] = useState(false)
  const speaker = useSpeaker()
  const head = useRef<HTMLDivElement>(null)
  const top = useRef<HTMLHeadingElement>(null)
  // The button that led here is gone, so the keyboard and screen readers continue from the new heading.
  useEffect(() => top.current?.focus({ preventScroll: true }), [])
  const voice = useMemo(() => cut(take, win), [take, win])
  const words = useMemo(() => hasWords(take, win), [take, win])
  const { grid, mended } = useMemo(
    // The hiss between words would fill the cloth, because a chart is drawn at a steady level.
    () => (words ? chartOf(voice, weights) : chartOf(new Float32Array(voice.length), null)),
    [voice, words, weights],
  )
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
      title: title.trim() || UNTITLED,
      set,
      ...packGrid(grid),
      done: '',
      made: new Date().toISOString(),
    })
    if (ok) {
      onLeave(win, title)
      go(`/piece/${id}`)
    } else setFull(true)
  }
  return (
    <>
      <Cloth grid={grid} set={set} headRef={head} maxHeight="min(46vh, 26rem)" label="Your voice as cross-stitch" />
      <div className="page cut">
        <div className="cut-main">
          <h1 ref={top} tabIndex={-1}>
            {found ? 'Here they are in thread' : 'Here you are in thread'}
          </h1>
          {made && <p className="small">This is the sample. The voice on it is computer-made.</p>}
          <Trim take={take} win={win} onWin={setWin} />
          <div className="row">
            <button type="button" className="big" aria-pressed={on('stitches')} onClick={() => say('stitches')}>
              <Icon name={on('stitches') ? 'stop' : 'play'} /> Hear the stitches
            </button>
            <button type="button" className="big ghost" aria-pressed={on('voice')} onClick={() => say('voice')}>
              <Icon name={on('voice') ? 'stop' : 'play'} /> {found ? 'Hear the original' : 'Hear yourself'}
            </button>
            <button type="button" className="big ghost" onClick={onAgain}>
              {found ? 'Open another' : 'Say it again'}
            </button>
          </div>
          {!words && (
            <p role="status" className="small">
              Nobody speaks in this part, so the cloth stays bare. Move the box to the words.
            </p>
          )}
          {words && mended && (
            <p className="small">
              This voice came through a phone, which cuts off its top. The app worked out what is missing and stitched that
              too. If a word sounds wrong, move the box a little and listen again.
            </p>
          )}
          <p className="small">
            {found
              ? 'Stitches sound grainier than the original, and a noisy call can lose a word.'
              : 'Stitches sound grainier than you do. If a word is lost, try again slower and closer, with less noise around you.'}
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
          <button type="button" className="big wide" onClick={keep} disabled={!words}>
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
