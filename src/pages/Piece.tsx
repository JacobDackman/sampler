import { useEffect, useMemo, useRef, useState } from 'react'
import { STRIP, layPiece } from '../engine/layout.ts'
import { GiftError, leaveGift, linkOf, watchGift, withdrawGift, type GiftKeys, type Progress } from '../lib/gifts.ts'
import { threadCounts } from '../lib/progress.ts'
import { saveFrame, savePdf } from '../lib/save.ts'
import { UNTITLED, doneOf, dropPiece, editPiece, gridOf, packDone, useShelf, type SavedPiece } from '../lib/store.ts'
import { useSpeaker } from '../lib/voice.ts'
import { Cloth, moveHead } from '../ui/Cloth.tsx'
import { Desk } from '../ui/Desk.tsx'
import { Icon } from '../ui/Icon.tsx'
import { Shopping } from '../ui/Threads.tsx'
import { Link, go } from '../ui/route.tsx'
import { useTheme } from '../ui/theme.ts'

export function PiecePage({ id }: { id: string }) {
  const p = useShelf().pieces.find((q) => q.id === id)
  if (!p)
    return (
      <div className="page">
        <h1>This piece is not in this browser</h1>
        <p>Pieces are kept where they were made. To pass one on, send it as a gift from there.</p>
        <p>
          <Link to="/make">Make a new one</Link>
        </p>
      </div>
    )
  return <Kept p={p} />
}

function Kept({ p }: { p: SavedPiece }) {
  useTheme(p.set)
  const grid = useMemo(() => gridOf(p), [p.cells, p.melody, p.cols])
  const piece = useMemo(() => layPiece(grid), [grid])
  const done = useMemo(() => doneOf(p.done, p.cols), [p.done, p.cols])
  const counts = useMemo(() => threadCounts(piece), [piece])
  const [view, setView] = useState<'finished' | 'so far'>(p.done ? 'so far' : 'finished')
  const [trouble, setTrouble] = useState('')
  const head = useRef<HTMLDivElement>(null)
  const speaker = useSpeaker()
  const onHead = (c: number) => moveHead(head.current, c, grid.cols)

  const print = (what: typeof saveFrame) => () => {
    setTrouble('')
    what(what === saveFrame && p.title === UNTITLED ? '' : p.title, piece, p.set).catch(() => setTrouble('The chart could not be made into a PDF. Please try again.'))
  }
  return (
    <>
      <Cloth
        grid={grid}
        set={p.set}
        done={view === 'so far' ? done : undefined}
        headRef={head}
        maxHeight="min(46vh, 26rem)"
        label={`${p.title}, ${view === 'so far' ? 'as stitched so far' : 'finished'}`}
      />
      <div className="page kept">
        <div className="kept-head">
          <Title p={p} />
          <div className="switch" role="group" aria-label="Show the cloth">
            {(['finished', 'so far'] as const).map((v) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>
                {v === 'finished' ? 'Finished' : 'So far'}
              </button>
            ))}
          </div>
        </div>
        <div className="row">
          <button
            type="button"
            className="big"
            aria-pressed={speaker.playing}
            onClick={() => (speaker.playing ? speaker.hush() : void speaker.say(grid, onHead))}
          >
            <Icon name={speaker.playing ? 'stop' : 'play'} /> Hear it finished
          </button>
          <button type="button" className="big ghost" onClick={print(saveFrame)}>
            <Icon name="print" /> Print it to frame
          </button>
          <button type="button" className="big ghost" onClick={print(savePdf)}>
            <Icon name="needle" /> Get the sewing chart
          </button>
          <Link to="/hear" className="big ghost">
            <Icon name="photo" /> Hear it from a photo
          </Link>
          <button type="button" className="big ghost" onClick={() => document.getElementById('send')?.scrollIntoView()}>
            <Icon name="gift" /> {p.gift ? 'See the gift' : 'Send it as a gift'}
          </button>
        </div>
        <p className="small">
          The print has a front and a back. Print it on both sides, flipped on the short edge, or tuck the second sheet
          behind the frame: it tells whoever finds it how to hear the voice without this app.
        </p>
        <p role="alert" className="trouble">
          {trouble}
        </p>
      </div>
      <Desk
        grid={grid}
        set={p.set}
        done={done}
        open={grid.cols / STRIP}
        onHead={onHead}
        onDone={(d) => {
          setView('so far')
          if (!editPiece(p.id, { done: packDone(d) })) setTrouble('This browser is out of storage, so progress is not being kept.')
        }}
      />
      <div className="page pair">
        <section>
          <h2>What to buy</h2>
          <Shopping set={p.set} counts={counts} />
          <p className="small">
            One skein of each is plenty. Sew with two strands on 14-count cloth, full crosses, top legs all leaning the
            same way.
          </p>
        </section>
        <Send p={p} counts={counts} />
      </div>
      <div className="page">
        <button
          type="button"
          className="quiet"
          onClick={(e) => {
            const b = e.currentTarget
            if (b.dataset.sure) {
              dropPiece(p.id)
              go('/')
            } else {
              b.dataset.sure = 'yes'
              b.lastChild!.textContent = p.gift ? 'Sure? The gift link will keep working' : 'Sure? This cannot be undone'
            }
          }}
        >
          <Icon name="bin" size={14} /> <span>Throw this piece away</span>
        </button>
      </div>
    </>
  )
}

/** The name, which goes on the page to frame. It can be changed at any time. */
function Title({ p }: { p: SavedPiece }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null)
    return (
      <div className="title">
        <h1>{p.title}</h1>
        <button type="button" className="quiet" onClick={() => setDraft(p.title === UNTITLED ? '' : p.title)}>
          {p.title === UNTITLED ? 'Name it' : 'Rename'}
        </button>
      </div>
    )
  return (
    <form
      className="title"
      onSubmit={(e) => {
        e.preventDefault()
        editPiece(p.id, { title: draft.trim() || UNTITLED })
        setDraft(null)
      }}
    >
      <label className="text">
        Name
        <input value={draft} maxLength={60} autoFocus onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setDraft(null)} />
      </label>
      <button type="submit" className="big">
        Save
      </button>
    </form>
  )
}

function Send({ p, counts }: { p: SavedPiece; counts: number[] }) {
  const [to, setTo] = useState('')
  const [from, setFrom] = useState('')
  const [busy, setBusy] = useState(false)
  const [trouble, setTrouble] = useState('')
  const send = async () => {
    setBusy(true)
    setTrouble('')
    try {
      const gift = await leaveGift(gridOf(p), { to: to.trim(), from: from.trim(), set: p.set, counts })
      if (!editPiece(p.id, { gift }))
        setTrouble('The link works, but this browser could not store it. Copy it now.')
    } catch (e) {
      setTrouble(
        e instanceof GiftError && e.why === 'busy'
          ? 'Too many gifts are being sealed right now. Please try again in an hour.'
          : 'The gift could not be left. Check your connection and try again.',
      )
    }
    setBusy(false)
  }
  return (
    <section className="send" id="send">
      <h2>Send it sealed</h2>
      {p.gift ? (
        <Sent p={p} gift={p.gift} />
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault()
            void send()
          }}
        >
          <p>
            They get a link with a locked chart. Each strip opens when they mark the one before it sewn, so they find
            out what you said by making it.
          </p>
          <div className="two">
            <label className="text">
              For
              <input value={to} maxLength={40} required onChange={(e) => setTo(e.target.value)} />
            </label>
            <label className="text">
              From
              <input value={from} maxLength={40} required onChange={(e) => setFrom(e.target.value)} />
            </label>
          </div>
          <button type="submit" className="big" disabled={busy}>
            <Icon name="lock" /> {busy ? 'Sealing' : 'Seal it and get a link'}
          </button>
          <p className="small">
            It is locked in your browser before it is sent, and the key is only in the link, so the site cannot open it.
            You will see how many strips they have opened.
          </p>
        </form>
      )}
      <p role="alert" className="trouble">
        {trouble}
      </p>
    </section>
  )
}

function Sent({ p, gift }: { p: SavedPiece; gift: GiftKeys }) {
  const link = linkOf(gift)
  const [copied, setCopied] = useState(false)
  const [refused, setRefused] = useState(false)
  const box = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<Progress | null | 'gone' | 'offline'>(null)
  const [sure, setSure] = useState(false)
  useEffect(() => {
    let live = true
    watchGift(gift.maker).then(
      (r) => live && setProgress(r ?? 'gone'),
      () => live && setProgress('offline'),
    )
    return () => {
      live = false
    }
  }, [gift.maker])
  const takeBack = async () => {
    if (!sure) return setSure(true)
    try {
      await withdrawGift(gift.maker)
      editPiece(p.id, { gift: undefined })
    } catch {
      setProgress('offline')
    }
  }
  return (
    <>
      <p>
        {progress === null
          ? 'Looking in on it…'
          : progress === 'offline'
            ? 'Could not check on it just now.'
            : progress === 'gone'
              ? 'This gift is no longer there.'
              : progress.opened === 0
                ? `Waiting for ${gift.to}. No strips opened yet.`
                : `${gift.to} has opened ${progress.opened} of ${progress.strips} strips, the last on ${new Date(progress.lastOpened!).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}.`}
      </p>
      <label className="text">
        The link for {gift.to}
        <input ref={box} readOnly value={link} onFocus={(e) => e.target.select()} />
      </label>
      <div className="row">
        <button
          type="button"
          className="big"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(link)
              setRefused(false)
              setCopied(true)
              setTimeout(() => setCopied(false), 2500)
            } catch {
              setRefused(true)
              box.current?.select()
            }
          }}
        >
          <Icon name={copied ? 'done' : 'gift'} /> {copied ? 'Copied' : 'Copy the link'}
        </button>
        <button type="button" className="quiet" onClick={takeBack}>
          {!sure
            ? 'Take it back'
            : typeof progress === 'object' && progress?.opened
              ? progress.opened === progress.strips
                ? `Sure? ${gift.to} has opened every strip and keeps them, but the link will stop working`
                : `Sure? ${gift.to} keeps ${progress.opened} of ${progress.strips} strips and can never open the rest`
              : 'Sure? The link will stop working'}
        </button>
      </div>
      <p role="alert" className="trouble">
        {refused && 'This browser does not let a button copy. The link above is selected: hold it, or press Ctrl or ⌘ and C, to copy it.'}
      </p>
    </>
  )
}
