import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { STRIP, layPiece } from '../engine/layout.ts'
import { threadSet } from '../engine/threads.ts'
import type { VoiceGrid } from '../engine/voice.ts'
import { countSpan, heardUntil, markSpan, stitchedVoice, stripSpan } from '../lib/progress.ts'
import { STRIP_SECONDS } from '../lib/trim.ts'
import { usePlayLabel, useSpeaker } from '../lib/voice.ts'
import { Chart } from './Chart.tsx'
import { Icon } from './Icon.tsx'
import { Symbol } from './Threads.tsx'

interface Props {
  grid: VoiceGrid
  set: string
  done: Uint8Array
  onDone: (d: Uint8Array) => void
  /** Strips whose stitches are known. The rest are sealed. */
  open: number
  onHead: (col: number) => void
  /** Shown in place of the chart for the next sealed strip. */
  sealed?: ReactNode
}

/** Where the stitching happens: one strip at a time, with the voice so far. */
export function Desk({ grid, set, done, onDone, open, onHead, sealed }: Props) {
  const piece = useMemo(() => layPiece(grid), [grid])
  const strips = grid.cols / STRIP
  const counts = useMemo(
    () => Array.from({ length: open }, (_, n) => countSpan(piece, done, stripSpan(n, strips))),
    [piece, done, open, strips],
  )
  // Start at the first unfinished strip, then stay put until asked to move.
  const [at, setPicked] = useState(() => {
    const left = counts.findIndex((c) => c.done < c.all)
    return left < 0 ? Math.min(open, strips - 1) : left
  })
  const work = useRef<HTMLElement>(null)
  const here0 = useRef({ at, open })
  useEffect(() => {
    if (here0.current.at === at && here0.current.open === open) return
    here0.current = { at, open }
    work.current?.focus({ preventScroll: true })
    if (work.current && work.current.getBoundingClientRect().top < 0) work.current.scrollIntoView({ block: 'start' })
  }, [at, open])
  const speaker = useSpeaker()
  const label = usePlayLabel(speaker)
  const soFar = useMemo(() => stitchedVoice(grid, done), [grid, done])
  const until = heardUntil(soFar)
  const span = useMemo(() => stripSpan(at, strips), [at, strips])
  const here = counts[at]
  const finished = here && here.done === here.all

  const hear = () => {
    if (speaker.playing) return speaker.hush()
    const cols = Math.ceil(until / STRIP) * STRIP
    const cells = new Uint8Array((grid.cells.length / grid.cols) * cols)
    for (let y = 0; y * cols < cells.length; y++)
      cells.set(soFar.cells.subarray(y * grid.cols, y * grid.cols + cols), y * cols)
    void speaker.say({ cols, cells, melody: soFar.melody.slice(0, cols) }, onHead)
  }

  const playing = label(until ? 'Hear it so far' : 'Nothing to hear yet')
  return (
    <section className="desk" aria-label={`Strip ${at + 1} of ${strips}`} ref={work} tabIndex={-1}>
      <ol className="strips">
        {Array.from({ length: strips }, (_, n) => {
          const c = counts[n]
          const full = c && c.done === c.all
          return (
            <li key={n}>
              <button
                type="button"
                className="strip"
                aria-current={n === at}
                disabled={n > open}
                onClick={() => setPicked(n)}
                aria-label={`Strip ${n + 1}: ${!c ? 'sealed' : full ? 'done' : `${c.done} of ${c.all} stitches`}`}
              >
                <span className="strip-fill" style={{ height: c ? `${(100 * c.done) / c.all}%` : 0 }} />
                <span className="strip-n">{c ? full ? <Icon name="done" size={14} /> : n + 1 : <Icon name="lock" size={14} />}</span>
              </button>
            </li>
          )
        })}
      </ol>
      {here && (
        /* Phones only: the key and the voice stay in reach while the chart scrolls. */
        <div className="desk-bar">
          <ul>
            {threadSet(set).threads.map((t, i) => (
              <li key={t.code} title={t.name}>
                <Symbol thread={i + 1} rgb={t.rgb} />
                {t.code}
              </li>
            ))}
          </ul>
          <button type="button" className="big" onClick={hear} disabled={!until} aria-label={playing}>
            <Icon name={speaker.playing ? 'stop' : 'play'} />
          </button>
        </div>
      )}
      <div className="desk-work">
        {here ? (
          <Chart piece={piece} set={set} done={done} span={span} onDone={onDone} />
        ) : (
          <div className="desk-sealed">{sealed}</div>
        )}
        <div className="desk-side">
          <h2>
            Strip {at + 1} of {strips}
          </h2>
          {here && (
            <>
              <p>
                {(at * STRIP_SECONDS).toFixed(2)} to {((at + 1) * STRIP_SECONDS).toFixed(2)} seconds of the voice.{' '}
                <span className="nowrap">
                  {here.done.toLocaleString()} of {here.all.toLocaleString()} stitches done.
                </span>
              </p>
              <ul className="legend">
                {threadSet(set).threads.map((t, i) => (
                  <li key={t.code}>
                    <Symbol thread={i + 1} rgb={t.rgb} />
                    {t.name}
                  </li>
                ))}
              </ul>
              <div className="row">
                <button type="button" className="quiet" onClick={() => onDone(markSpan(piece, done, span, finished ? 0 : 1))}>
                  {finished ? 'Unpick this strip' : 'Tick the whole strip'}
                </button>
                {finished && at + 1 < strips && (
                  <button type="button" className="quiet" onClick={() => setPicked(at + 1)}>
                    Next strip <Icon name="next" size={14} />
                  </button>
                )}
              </div>
            </>
          )}
          <button type="button" className="big desk-hear" onClick={hear} disabled={!until}>
            <Icon name={speaker.playing ? 'stop' : 'play'} />
            {playing}
          </button>
          <p className="small">It says only what is stitched. Leave a stitch out and it goes quiet there.</p>
        </div>
      </div>
    </section>
  )
}
