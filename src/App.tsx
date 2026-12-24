import { useEffect, useRef } from 'react'
import { useShelf } from './lib/store.ts'
import { Gift } from './pages/Gift.tsx'
import { Hear } from './pages/Hear.tsx'
import { Home } from './pages/Home.tsx'
import { How } from './pages/How.tsx'
import { Make } from './pages/Make.tsx'
import { PiecePage } from './pages/Piece.tsx'
import { Fetching } from './ui/Fetching.tsx'
import { Link, usePath } from './ui/route.tsx'

const TITLES: Record<string, string> = {
  '/': 'Sampler: a voice you can stitch',
  '/make': 'Make a piece · Sampler',
  '/hear': 'Hear a piece · Sampler',
  '/how': 'How it works · Sampler',
}

export function App() {
  const path = usePath()
  const [, a, b] = path.split('/')
  const { pieces } = useShelf()
  const first = useRef(true)
  useEffect(() => {
    const piece = a === 'piece' && pieces.find((p) => p.id === b)
    document.title = TITLES[path] ?? (a === 'g' ? 'A sealed voice · Sampler' : piece ? `${piece.title} · Sampler` : 'Sampler')
  }, [path, a, b, pieces])
  // A new page should be read from its top, by screen readers too.
  useEffect(() => {
    if (first.current) first.current = false
    else document.getElementById('main')?.focus({ preventScroll: true })
  }, [path])
  const page =
    path === '/' ? (
      <Home />
    ) : a === 'make' ? (
      <Make />
    ) : a === 'hear' ? (
      <Hear />
    ) : a === 'how' ? (
      <How />
    ) : a === 'piece' && b ? (
      <PiecePage key={b} id={b} />
    ) : a === 'g' && b ? (
      <Gift key={b} open={b} />
    ) : (
      <div className="page">
        <h1>Nothing is stitched here</h1>
        <p>
          <Link to="/">Go to the start</Link>
        </p>
      </div>
    )
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <header className="top">
        <Link to="/" className="mark">
          Sampler
        </Link>
        <nav aria-label="Main">
          <Link to="/make">Make</Link>
          <Link to="/hear">Hear</Link>
          <Link to="/how">How it works</Link>
        </nav>
      </header>
      <main id="main" tabIndex={-1}>
        {page}
      </main>
      <Fetching />
      <footer className="foot">
        <p>
          {a === 'g'
            ? 'This gift was locked before it was sent. Only its link can open it.'
            : 'Your voice stays in your browser, unless you seal it as a gift, and then it is locked first.'}{' '}
          No accounts, no tracking.
        </p>
        <p>
          Sample voices from <a href="https://www.openslr.org/12/">LibriSpeech</a>, CC BY 4.0. <Link to="/how#credits">All credits</Link>
        </p>
      </footer>
    </>
  )
}
