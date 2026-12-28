import { useEffect, useMemo, useRef, useState } from 'react'
import { STRIP, layPiece } from '../engine/layout.ts'
import { GiftError, seeGift, takeStrip, type GiftTrouble, type OpenGift } from '../lib/gifts.ts'
import { countSpan, hoursFor, stripSpan } from '../lib/progress.ts'
import { doneOf, findGift, gridOf, packDone, packGrid, putGift, useShelf, type SavedGift } from '../lib/store.ts'
import { savePdf } from '../lib/save.ts'
import { usePlayLabel, useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Desk } from '../ui/Desk.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Shopping } from '../ui/Threads.tsx'
import { Link } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

const TROUBLE: Record<GiftTrouble, [string, string]> = {
  offline: ['The gift is out of reach', 'Either your connection or our gift store is down. Try again in a little while. Nothing is lost.'],
  gone: ['There is no gift here', 'The link may be cut short, or the person who sent it has taken it back.'],
  busy: ['Too much at once', 'Please try again in a little while.'],
  'wrong-key': ['This link does not open the gift', 'The part after the # is the key, and it is missing or was changed on the way. Ask for the whole link again.'],
}

const fromKept = (k: SavedGift): OpenGift => ({
  label: k.label,
  strips: k.strips,
  opened: k.opened,
  grid: gridOf({ ...k, cols: k.strips * STRIP }),
})

export function Gift({ open }: { open: string }) {
  const [key] = useState(() => location.hash.slice(1) || findGift(open)?.key || '')
  const [seen, setGift] = useState<OpenGift | null>(null)
  const [why, setWhy] = useState<GiftTrouble | null>(null)
  // Another tab may have opened more of it since.
  const kept = useShelf().gifts[open]
  const gift = useMemo(
    () => (seen && kept?.key === key && kept.opened > seen.opened ? fromKept(kept) : seen),
    [seen, kept, key],
  )
  useEffect(() => {
    if (!key) return setWhy('wrong-key')
    seeGift(open, key).then(setGift, (e) => {
      // Strips already opened are kept here, so they stay sewable whatever happens.
      const kept = findGift(open)
      if (kept?.key === key && kept.opened)
        setGift(fromKept(kept))
      setWhy(e instanceof GiftError ? e.why : 'offline')
    })
  }, [open, key])
  if (why && !gift)
    return (
      <div className="page">
        <h1>{TROUBLE[why][0]}</h1>
        <p className="lead">{TROUBLE[why][1]}</p>
      </div>
    )
  if (!gift)
    return (
      <div className="page" aria-busy="true">
        <p className="lead">Unfolding…</p>
      </div>
    )
  return (
    <Opened
      open={open}
      secret={key}
      gift={gift}
      onGift={(g) => {
        setGift(g)
        setWhy(null)
      }}
      onWhy={setWhy}
      why={why}
    />
  )
}

interface OpenedProps {
  open: string
  secret: string
  gift: OpenGift
  onGift: (g: OpenGift) => void
  onWhy: (why: GiftTrouble) => void
  /** Set when only the copy in this browser could be reached. */
  why: GiftTrouble | null
}

function Opened({ open, secret, gift, onGift, onWhy, why }: OpenedProps) {
  const { label, grid, strips, opened } = gift
  useTheme(label.set)
  const marks = useShelf().gifts[open]?.done ?? ''
  const done = useMemo(() => doneOf(marks, grid.cols), [marks, grid.cols])
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState('')
  // Shown beside the button that failed, which on a phone is far from the top.
  const [stuck, setStuck] = useState('')
  const head = useRef<HTMLDivElement>(null)
  const speaker = useSpeaker()
  const says = usePlayLabel(speaker)
  const piece = useMemo(() => layPiece(grid), [grid])
  const total = label.counts.reduce((a, b) => a + b, 0)
  const [h0, h1] = hoursFor(total)
  const ready = useMemo(() => {
    if (!opened) return true
    const c = countSpan(piece, done, stripSpan(opened - 1, strips))
    return c.done === c.all
  }, [piece, done, opened, strips])
  const onHead = (c: number) => moveHead(head.current, c, grid.cols)
  const finished = opened === strips && ready
  // The last strip is ticked far below. What it was all for is up here.
  const title = useRef<HTMLHeadingElement>(null)
  const was = useRef(finished)
  useEffect(() => {
    if (finished && !was.current) {
      title.current?.focus({ preventScroll: true })
      window.scrollTo({ top: 0, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' })
    }
    was.current = finished
  }, [finished])

  const keep = (d: Uint8Array, g = gift) => {
    const { cells, melody } = packGrid(g.grid)
    if (!putGift(open, { key: secret, done: packDone(d), label, strips, opened: g.opened, cells, melody }))
      setTrouble('This browser will not store your progress. Keep the link safe, and expect to tick stitches off again.')
  }
  const next = async () => {
    setBusy(true)
    setStuck('')
    try {
      const g = await takeStrip(open, secret, gift)
      onGift(g)
      keep(done, g)
    } catch (e) {
      const w = e instanceof GiftError ? e.why : 'offline'
      if (w === 'gone') onWhy(w)
      else setStuck(w === 'offline' ? 'The gift could not be reached. Check your connection, or try again in a little while.' : TROUBLE[w][1])
    }
    setBusy(false)
  }
  const print = () => {
    setTrouble('')
    savePdf(`${label.from} for ${label.to}`, piece, label.set, opened).catch(() =>
      setTrouble('The chart could not be made into a PDF. Please try again.'),
    )
  }
  const takenBack = `${label.from} has taken this gift back, so no more strips will open.`
  const openButton = (
    <button type="button" className="big" onClick={next} disabled={busy || !ready || why === 'gone'}>
      <Icon name="lock" /> {opened ? `Open strip ${opened + 1}` : 'Open the first strip'}
    </button>
  )
  return (
    <>
      <Cloth
        grid={grid}
        set={label.set}
        done={done}
        headRef={head}
        maxHeight="min(46vh, 26rem)"
        label={`The gift so far: ${opened} of ${strips} strips open`}
      />
      <div className="page gift-head">
        <h1 ref={title} tabIndex={-1}>
          {finished ? `That is ${label.from}, in thread` : `${label.to}, this is ${label.from}’s voice`}
        </h1>
        {opened === 0 ? (
          <>
            <p className="lead">
              {label.from} said something and sealed it in this chart. It opens one strip at a time. Sew a strip, mark it
              sewn, open the next, and listen as the words arrive.
            </p>
            <div className="row">{openButton}</div>
            <p role="alert" className="trouble">
              {why === 'gone' ? takenBack : stuck}
            </p>
            <p className="small">
              {total.toLocaleString()} stitches in {strips} strips, {h0} to {h1} hours of sewing. Opening strips early is
              between you and {label.from}, who can see how many are open.
            </p>
          </>
        ) : finished ? (
          <div className="row">
            <button
              type="button"
              className="big"
              onClick={() => (speaker.playing ? speaker.hush() : void speaker.say(grid, onHead))}
            >
              <Icon name={speaker.playing ? 'stop' : 'play'} /> {says(`Hear ${label.from}`)}
            </button>
          </div>
        ) : null}
        {opened > 0 && (
          <div className="row">
            <button type="button" className="big ghost" onClick={print}>
              <Icon name="print" /> {opened === strips ? 'Print the chart' : `Print ${opened === 1 ? 'strip 1' : `strips 1 to ${opened}`}`}
            </button>
            {finished && (
              <Link to="/hear" className="big ghost">
                <Icon name="photo" /> Hear it from a photo
              </Link>
            )}
          </div>
        )}
        {why && opened > 0 && opened < strips && (
          <p>
            {why === 'gone'
              ? `${takenBack} The ones you have are yours.`
              : 'The gift cannot be reached just now. You can keep sewing what is open.'}
          </p>
        )}
        <p role="alert" className="trouble">
          {trouble}
        </p>
      </div>
      {opened > 0 && (
        <Desk
          grid={grid}
          set={label.set}
          done={done}
          onDone={keep}
          open={opened}
          onHead={onHead}
          sealed={
            <>
              <p className="lead">
                {why === 'gone'
                  ? 'The rest stays sealed.'
                  : ready
                    ? `Strip ${opened + 1} is ready to open.`
                    : `Finish strip ${opened} and this one opens.`}
              </p>
              {why !== 'gone' && openButton}
              <p role="alert" className="trouble">
                {stuck}
              </p>
            </>
          }
        />
      )}
      <div className="page">
        <h2>What to buy</h2>
        <Shopping set={label.set} counts={label.counts} />
        <p className="small">
          One skein of each is plenty. Sew with two strands on 14-count cloth. The border and the little color key at the
          sides matter: they are how a phone finds its way around the finished piece.
        </p>
      </div>
    </>
  )
}
