import { useEffect, useMemo, useRef, useState, type PointerEvent as Press } from 'react'
import { GUTTER, HEIGHT, layPiece, readPiece } from '../engine/layout.ts'
import { cornersOf, homography, project, type Point, type Quad, type Reading } from '../engine/photo.ts'
import { SPEC } from '../engine/voice.ts'
import { JobError, run } from '../lib/engine.ts'
import { sample } from '../lib/samples.ts'
import { saveFrame } from '../lib/save.ts'
import { gridOf } from '../lib/store.ts'
import { usePlayLabel, useSpeaker } from '../lib/voice.ts'
import { Icon } from '../ui/Icon.tsx'
import { useTheme } from '../ui/theme.ts'

/** Bigger photos are shrunk to this: about ten pixels a stitch is enough. */
const LONG_SIDE = 2000

interface Photo {
  url: string
  width: number
  height: number
  data: Uint8ClampedArray
}

const TRY = [
  { src: '/photos/print.jpg', name: 'A real page, on paper' },
  { src: '/photos/flat.jpg', name: 'Lying flat' },
  { src: '/photos/rumpled.jpg', name: 'Rumpled, in poor light' },
  { src: '/photos/mistakes.jpg', name: 'Sewn with mistakes' },
]

async function openPhoto(file: Blob): Promise<Photo> {
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' })
  const k = Math.min(1, LONG_SIDE / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.round(bmp.width * k)
  c.height = Math.round(bmp.height * k)
  const g = c.getContext('2d', { willReadFrequently: true })!
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const { data } = g.getImageData(0, 0, c.width, c.height)
  const blob = await new Promise<Blob>((yes, no) => c.toBlob((b) => (b ? yes(b) : no(new Error('no picture'))), 'image/jpeg', 0.9))
  return { url: URL.createObjectURL(blob), width: c.width, height: c.height, data }
}

type State = { is: 'reading' } | { is: 'read'; r: Reading } | { is: 'lost'; why: string } | { is: 'corners'; q: Quad }

export function Hear() {
  useTheme('harbour')
  const [photo, setPhoto] = useState<Photo | null>(null)
  const [trouble, setTrouble] = useState('')
  useEffect(() => () => void (photo && URL.revokeObjectURL(photo.url)), [photo])
  const pick = async (file: Blob | undefined) => {
    if (!file) return
    setTrouble('')
    try {
      setPhoto(await openPhoto(file))
    } catch {
      setTrouble('This browser cannot open that picture. JPEG and PNG always work.')
    }
  }
  const fetchTry = (src: string) =>
    fetch(src)
      .then((r) => {
        if (!r.ok) throw new Error(src)
        return r.blob()
      })
      .then(pick)
      .catch(() => setTrouble('That picture did not load. Check your connection.'))
  // A link such as /hear#mistakes goes straight to that picture.
  useEffect(() => {
    const t = TRY.find((o) => o.src === `/photos/${location.hash.slice(1)}.jpg`)
    if (!t) return
    history.replaceState(null, '', '/hear')
    void fetchTry(t.src)
  }, [])
  const print = () => {
    setTrouble('')
    const s = sample('paris')
    saveFrame('For Anna', layPiece(gridOf(s)), s.set).catch(() =>
      setTrouble('The page could not be made into a PDF. Please try again.'),
    )
  }
  if (photo) return <Look key={photo.url} photo={photo} onAgain={() => setPhoto(null)} />
  return (
    <div className="page hear">
      <h1>Let it speak</h1>
      <p className="lead">
        Cloth or paper, lay it flat, get the whole border in the picture, and fill the frame with it. Daylight from the
        side is best. The photo is read on this device and goes nowhere.
      </p>
      <div className="row">
        <label className="big file">
          <Icon name="photo" /> Take or choose a photo
          <input type="file" accept="image/*" onChange={(e) => pick(e.target.files?.[0])} />
        </label>
      </div>
      <p role="alert" className="trouble">
        {trouble}
      </p>
      <h2>Nothing sewn yet? Use paper</h2>
      <p>Print this page, or one of your own, and photograph it. The words on it won’t tell you what it says.</p>
      <div className="row">
        <button type="button" className="big ghost" onClick={print}>
          <Icon name="print" /> Get a page to print
        </button>
      </div>
      <h2>Or try one of these</h2>
      <ul className="tries">
        {TRY.map((t) => (
          <li key={t.src}>
            <button
              type="button"
              onClick={() => fetchTry(t.src)}
            >
              <img src={t.src} alt="" loading="lazy" width="1600" height="1200" />
              <span>{t.name}</span>
            </button>
          </li>
        ))}
      </ul>
      <p className="small">
        The first is a real page, printed at home in black ink and photographed with a phone. The other three are
        computer-made pictures of cloth, bent, shaded and blurred to test the reader. No sound is attached to any of them.
        We have not seen a photo of real thread yet, so if your cloth will not read, try another light.
      </p>
    </div>
  )
}

const LOST: Record<string, string> = {
  'no-border': 'No stitched border could be found in this picture.',
  'no-teeth': 'There is a shape here, but the little teeth along its border could not be counted.',
  'cut-off': 'At least one side of the border is missing or covered.',
  unclear: 'There is a border here, but most of the stitches inside do not match its color key. If the page or cloth shines, tilt it away from the light.',
  broken: 'Something went wrong while reading this picture.',
}

function Look({ photo, onAgain }: { photo: Photo; onAgain: () => void }) {
  const [state, setState] = useState<State>({ is: 'reading' })
  const speaker = useSpeaker()
  const label = usePlayLabel(speaker)
  const needle = useRef<SVGLineElement>(null)
  const { width: W, height: H } = photo

  const read = (corners?: Quad) => {
    speaker.hush()
    setState({ is: 'reading' })
    run('read', { width: W, height: H, data: photo.data, corners }).then(
      (r) => setState({ is: 'read', r }),
      (e) => setState({ is: 'lost', why: LOST[e instanceof JobError ? e.reason : 'broken'] ?? LOST.broken }),
    )
  }
  useEffect(() => read(), [])

  const reading = state.is === 'read' ? state.r : null
  const grid = useMemo(() => reading && readPiece(reading.piece), [reading])
  const place = useMemo(() => reading && homography(cornersOf(reading.piece.width), reading.quad), [reading])
  const say = () => {
    if (!grid || !place) return
    if (speaker.playing) return speaker.hush()
    void speaker.say(grid, (c) => {
      const n = needle.current
      if (!n) return
      n.style.opacity = c < 0 ? '0' : '1'
      if (c < 0) return
      const x = GUTTER + Math.min(c, grid.cols)
      const [a, b] = [project(place, x, 0), project(place, x, HEIGHT)]
      n.setAttribute('x1', String(a[0]))
      n.setAttribute('y1', String(a[1]))
      n.setAttribute('x2', String(b[0]))
      n.setAttribute('y2', String(b[1]))
    })
  }
  const fix = () => {
    speaker.hush()
    const inset = (u: number, v: number): Point => [W * u, H * v]
    setState({
      is: 'corners',
      q: reading?.quad ?? [inset(0.15, 0.2), inset(0.85, 0.2), inset(0.85, 0.8), inset(0.15, 0.8)],
    })
  }
  const quad = state.is === 'corners' ? state.q : reading?.quad
  return (
    <div className="page look">
      <div className="look-photo" style={{ aspectRatio: `${W} / ${H}`, maxWidth: `calc(70vh * ${W / H})` }}>
        <img src={photo.url} alt="Your photo" />
        <svg viewBox={`0 0 ${W} ${H}`} aria-hidden={state.is !== 'corners'}>
          {quad && <polygon points={quad.map((p) => p.join()).join(' ')} />}
          <line ref={needle} style={{ opacity: 0 }} />
          {state.is === 'corners' && <Corners q={state.q} W={W} H={H} onMove={(q) => setState({ is: 'corners', q })} />}
        </svg>
        {state.is === 'reading' && <div className="scan" aria-hidden="true" />}
      </div>
      <div className="look-side" aria-live="polite">
        {state.is === 'reading' && <h1>Counting stitches</h1>}
        {reading && grid && (
          <>
            <h1>{speaker.playing ? 'Speaking' : reading.clarity < 0.92 ? 'Found it, roughly' : 'Found it'}</h1>
            <p>
              {reading.piece.width} by {reading.piece.height} stitches, {((grid.cols * SPEC.columnMs) / 1000).toFixed(2)}{' '}
              seconds of voice. {Math.round(reading.clarity * 100)}% of the stitches were easy to tell apart
              {reading.clarity < 0.92 ? ', so some words may be rough. A flatter, brighter photo would help.' : '.'}
            </p>
            <div className="row">
              <button type="button" className="big" onClick={say}>
                <Icon name={speaker.playing ? 'stop' : 'play'} /> {label('Hear it')}
              </button>
            </div>
          </>
        )}
        {state.is === 'lost' && (
          <>
            <h1>I lost the thread</h1>
            <p>{state.why} Try a flatter, closer photo, or show me where the corners are.</p>
          </>
        )}
        {state.is === 'corners' && (
          <>
            <h1>Show me the corners</h1>
            <p>Drag each square onto a corner of the stitched border.</p>
            <div className="row">
              <button type="button" className="big" onClick={() => read(state.q)}>
                Read it again
              </button>
            </div>
          </>
        )}
        {state.is !== 'reading' && (
          <div className="row">
            <button type="button" className="quiet" onClick={onAgain}>
              <Icon name="back" size={14} /> Another photo
            </button>
            {state.is !== 'corners' && (
              <button type="button" className="quiet" onClick={fix}>
                Set the corners by hand
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

const NAMES = ['Top left', 'Top right', 'Bottom right', 'Bottom left']

function Corners({ q, W, H, onMove }: { q: Quad; W: number; H: number; onMove: (q: Quad) => void }) {
  const held = useRef(-1)
  const first = useRef<SVGRectElement>(null)
  // The button that led here is gone, so the keyboard continues from the first corner.
  useEffect(() => first.current?.focus({ preventScroll: true }), [])
  const put = (i: number, p: Point) =>
    onMove(q.map((o, j) => (j === i ? [Math.max(0, Math.min(W, p[0])), Math.max(0, Math.min(H, p[1]))] : o)) as Quad)
  const move = (e: Press<SVGRectElement>, i: number) => {
    if (held.current !== i) return
    const r = e.currentTarget.ownerSVGElement!.getBoundingClientRect()
    put(i, [((e.clientX - r.left) / r.width) * W, ((e.clientY - r.top) / r.height) * H])
  }
  const s = W * 0.05
  return q.map(([x, y], i) => (
    <rect
      key={i}
      ref={i ? undefined : first}
      className="corner"
      x={x - s / 2}
      y={y - s / 2}
      width={s}
      height={s}
      tabIndex={0}
      role="button"
      aria-label={`${NAMES[i]} corner. Arrow keys move it.`}
      onPointerDown={(e) => {
        held.current = i
        e.currentTarget.setPointerCapture(e.pointerId)
      }}
      onPointerMove={(e) => move(e, i)}
      onPointerUp={() => (held.current = -1)}
      onPointerCancel={() => (held.current = -1)}
      onKeyDown={(e) => {
        const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key]
        if (!d) return
        e.preventDefault()
        const k = e.shiftKey ? 20 : 4
        put(i, [x + d[0] * k, y + d[1] * k])
      }}
    />
  ))
}
