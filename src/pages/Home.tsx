import { useEffect, useMemo, useRef, useState } from 'react'
import { GUTTER, STRIP, layPiece } from '../engine/layout.ts'
import { run } from '../lib/engine.ts'
import { markSpan, stitchedVoice, stripSpan } from '../lib/progress.ts'
import { SAMPLES, sample } from '../lib/samples.ts'
import { gridOf, useShelf } from '../lib/store.ts'
import { STRIP_SECONDS } from '../lib/trim.ts'
import { usePlayLabel, useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Link } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

export function Home() {
  const [id, setId] = useState('paris')
  const s = sample(id)
  useTheme(s.set)
  const grid = useMemo(() => gridOf(s), [s])
  const head = useRef<HTMLDivElement>(null)
  const speaker = useSpeaker()
  const label = usePlayLabel(speaker)
  const { pieces } = useShelf()
  const say = (g = grid) => (speaker.playing ? speaker.hush() : void speaker.say(g, (c) => moveHead(head.current, c, g.cols)))

  return (
    <>
      <section className="hero">
        <Cloth
          grid={grid}
          set={s.set}
          headRef={head}
          maxHeight="min(46vh, 30rem)"
          label={`Cross-stitch of a voice saying “${s.text}”`}
        />
        <div className="hero-bar">
          <button type="button" className="patch" onClick={() => say()}>
            <Icon name={speaker.playing ? 'stop' : 'play'} size={28} />
            {label('Hear these stitches')}
          </button>
          <div className="hero-pick" role="group" aria-label="Other pieces">
            {SAMPLES.map((o) => (
              <button
                key={o.id}
                type="button"
                aria-pressed={o.id === id}
                onClick={() => {
                  speaker.hush()
                  setId(o.id)
                }}
              >
                {o.text}
              </button>
            ))}
          </div>
        </div>
      </section>
      <section className="field pitch">
        <h1>Stitch a voice. Then hear it again.</h1>
        <div>
          <p className="lead">
            Open the voicemail you can’t delete, or say something new, and it turns into cross-stitch. Print it to frame
            tonight, or sew it by hand. Photograph the page and it speaks. No recording is kept anywhere. The voice comes
            out of the stitches.
          </p>
          <div className="row">
            <Link to="/make" className="big">
              <Icon name="mic" /> Start with a voice
            </Link>
            <Link to="/hear" className="big ghost">
              <Icon name="photo" /> Hear a finished piece
            </Link>
          </div>
        </div>
      </section>

      {pieces.length > 0 && (
        <section className="page shelf">
          <h2>On your table</h2>
          <ul>
            {pieces.map((p) => (
              <li key={p.id}>
                <Link to={`/piece/${p.id}`}>
                  <Cloth grid={gridOf(p)} set={p.set} margin={2} label="" />
                  <span>{p.title}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="page tale">
        <section>
          <img
            className="sheet"
            src="/photos/page.jpg"
            alt="A printed page: a cross-stitched voice with the title “For Anna”"
            loading="lazy"
            width="1320"
            height="1020"
          />
          <div>
            <h2>On the wall tonight</h2>
            <p>
              A page to frame or mail. It gives the title and keeps the words to itself. Whoever gets it photographs it,
              and hears you.
            </p>
            <Link to="/make" className="big ghost">
              Make a page
            </Link>
          </div>
        </section>
        <section>
          <figure>
            <img src="/stranger/back.jpg" alt="Computer-made picture of the back of a page: lines for a name and a date, and the rules for hearing the front" loading="lazy" width="1200" height="900" />
            <figcaption>A computer-made picture of the back of a page.</figcaption>
          </figure>
          <div>
            <h2>It will not need us</h2>
            <p>
              Phone companies have erased voicemails, and websites close. So every finished page has a back: a line for whose voice it is,
              and the rules for hearing it. An AI agent that got pictures of one page, front and back, and nothing else had
              the voice playing in two minutes.
            </p>
            <Link to="/how#back" className="big ghost">
              Hear what it heard
            </Link>
          </div>
        </section>
        <section>
          <SewDemo />
          <div>
            <h2>Or sew it, and it fills in</h2>
            <p>
              Slide to sew. Every column is a fortieth of a second, so the voice arrives with the thread: first a breath,
              then a word, then the sentence. Miss a few stitches and it still talks.
            </p>
          </div>
        </section>
        <section>
          <Locks />
          <div>
            <h2>Send words nobody has heard</h2>
            <p>
              Seal a piece as a gift and the chart opens one strip at a time, each after they mark the last one sewn. The
              person sewing finds out what you said by making it.
            </p>
          </div>
        </section>
        <section>
          <figure>
            <img src="/photos/print.jpg" alt="Photo of a printed page on a wooden table: a voice in black and gray cross-stitch, with the shadow of a head and a phone on the paper" loading="lazy" width="2000" height="1500" />
            <figcaption>A real page, printed at home in black ink and photographed with a phone.</figcaption>
          </figure>
          <div>
            <h2>Read by eye, not by lookup</h2>
            <p>
              The app finds the border, counts its teeth, straightens the paper or cloth and turns each stitch back into sound.
              Nothing is matched against a database, so no service has to outlive the page or the cloth.
            </p>
            <Link to="/hear#print" className="big ghost">
              Try it with this picture
            </Link>
          </div>
        </section>
      </div>
    </>
  )
}

/** Sew a piece with a slider and hear how far it has got. */
function SewDemo() {
  const s = sample('paris')
  const grid = useMemo(() => gridOf(s), [s])
  const piece = useMemo(() => layPiece(grid), [grid])
  const strips = grid.cols / STRIP
  const [sewn, setSewn] = useState(6)
  const done = useMemo(() => {
    let d: Uint8Array = new Uint8Array(piece.threads.length)
    for (let n = 0; n < sewn; n++) d = markSpan(piece, d, stripSpan(n, strips), 1)
    return d
  }, [piece, sewn, strips])
  const head = useRef<HTMLDivElement>(null)
  const speaker = useSpeaker()
  const label = usePlayLabel(speaker)
  const hear = () => {
    if (speaker.playing) return speaker.hush()
    void speaker.say(stitchedVoice(grid, done), (c) => moveHead(head.current, c > sewn * STRIP ? -1 : c, grid.cols))
  }
  return (
    <div className="sew">
      <Cloth grid={grid} set={s.set} done={done} margin={2} headRef={head} label={`A piece sewn ${sewn} strips of ${strips}`} />
      <input
        type="range"
        className="sew-range"
        style={{
          // The thumb sits under the last column sewn.
          marginLeft: `calc(${(100 * (GUTTER + 2)) / (piece.width + 4)}% - 0.85rem)`,
          width: `calc(${(100 * grid.cols) / (piece.width + 4)}% + 1.7rem)`,
        }}
        min={0}
        max={strips}
        value={sewn}
        aria-label="How much is sewn"
        aria-valuetext={`${sewn} of ${strips} strips`}
        onChange={(e) => {
          speaker.hush()
          setSewn(Number(e.target.value))
        }}
      />
      <button type="button" className="big" onClick={hear} disabled={!sewn}>
        <Icon name={speaker.playing ? 'stop' : 'play'} />
        {label(sewn ? `Hear ${(sewn * STRIP_SECONDS).toFixed(2)} seconds of it` : 'Nothing to hear yet')}
      </button>
    </div>
  )
}

/** A gift part-way open. */
function Locks() {
  const s = sample('love')
  const grid = useMemo(() => gridOf(s), [s])
  const box = useRef<HTMLDivElement>(null)
  const open = 5
  useEffect(() => {
    let live = true
    void run('cloth', { piece: layPiece(grid), set: s.set, cell: 12, margin: 0 }).then((p) => {
      if (!live) return
      const pic = new ImageData(p.data as Uint8ClampedArray<ArrayBuffer>, p.width, p.height)
      box.current?.querySelectorAll('canvas').forEach((c, n) => {
        c.width = STRIP * 12
        c.height = p.height
        c.getContext('2d')!.putImageData(pic, -(GUTTER + n * STRIP) * 12, 0)
      })
    })
    return () => {
      live = false
    }
  }, [grid, s.set])
  return (
    <div className="locks" ref={box} role="img" aria-label="A gift with five strips open and five still locked">
      {Array.from({ length: grid.cols / STRIP }, (_, n) =>
        n < open ? (
          <span key={n}>
            <canvas />
          </span>
        ) : (
          <i key={n}>
            <Icon name="lock" size={21} />
          </i>
        ),
      )}
    </div>
  )
}
