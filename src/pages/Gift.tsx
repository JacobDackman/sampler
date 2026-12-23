import { useEffect, useMemo, useRef, useState } from 'react'
import { layPiece } from '../engine/layout.ts'
import { GiftError, seeGift, takeStrip, type GiftTrouble, type OpenGift } from '../lib/gifts.ts'
import { countSpan, hoursFor, stripSpan } from '../lib/progress.ts'
import { doneOf, findGift, packDone, putGift } from '../lib/store.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Desk } from '../ui/Desk.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Shopping } from '../ui/Threads.tsx'
import { useTheme } from '../ui/theme.ts'

const TROUBLE: Record<GiftTrouble, [string, string]> = {
  offline: ['The gift is out of reach', 'Check your connection, then load this page again. Nothing is lost.'],
  gone: ['There is no gift here', 'The link may be cut short, or the person who sent it has taken it back.'],
  busy: ['Too much at once', 'Please try again in a little while.'],
  'wrong-key': ['This link is missing its key', 'The part after the # is what opens the gift. Ask for the whole link again.'],
}

export function Gift({ open }: { open: string }) {
  const [key] = useState(() => location.hash.slice(1) || findGift(open)?.key || '')
  const [gift, setGift] = useState<OpenGift | null>(null)
  const [why, setWhy] = useState<GiftTrouble | null>(null)
  useEffect(() => {
    if (!key) return setWhy('wrong-key')
    seeGift(open, key).then(setGift, (e) => setWhy(e instanceof GiftError ? e.why : 'offline'))
  }, [open, key])
  if (why)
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
  return <Opened open={open} secret={key} gift={gift} onGift={setGift} />
}

interface OpenedProps {
  open: string
  secret: string
  gift: OpenGift
  onGift: (g: OpenGift) => void
}

function Opened({ open, secret, gift, onGift }: OpenedProps) {
  const { label, grid, strips, opened } = gift
  useTheme(label.set)
  const [done, setDone] = useState<Uint8Array>(() => doneOf(findGift(open)?.done ?? '', grid.cols))
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState('')
  const head = useRef<HTMLDivElement>(null)
  const speaker = useSpeaker()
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

  const keep = (d: Uint8Array) => {
    setDone(d)
    if (!putGift(open, { key: secret, done: packDone(d), from: label.from }))
      setTrouble('This browser will not store your progress. Keep the link safe, and expect to tick stitches off again.')
  }
  const next = async () => {
    setBusy(true)
    setTrouble('')
    try {
      onGift(await takeStrip(open, secret, gift))
      keep(done)
    } catch (e) {
      setTrouble(TROUBLE[e instanceof GiftError ? e.why : 'offline'][1])
    }
    setBusy(false)
  }
  const openButton = (
    <button type="button" className="big" onClick={next} disabled={busy || !ready}>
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
        <h1>{finished ? `That is ${label.from}, in thread` : `${label.to}, this is ${label.from}’s voice`}</h1>
        {opened === 0 ? (
          <>
            <p className="lead">
              {label.from} said something and sealed it in this chart. It opens one strip at a time. Sew a strip, open the
              next, and listen as the words arrive.
            </p>
            <div className="row">{openButton}</div>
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
              <Icon name={speaker.playing ? 'stop' : 'play'} /> {speaker.playing ? 'Stop' : `Hear ${label.from}`}
            </button>
          </div>
        ) : null}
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
                {ready ? `Strip ${opened + 1} is ready to open.` : `Finish strip ${opened} and this one opens.`}
              </p>
              {openButton}
            </>
          }
        />
      )}
      <div className="page">
        <h2>What to buy</h2>
        <Shopping set={label.set} counts={label.counts} />
        <p className="small">
          One skein of each is plenty. Sew with two strands on 14-count cloth. The border and the little colour key at the
          sides matter: they are how a phone finds its way around the finished piece.
        </p>
      </div>
    </>
  )
}
