import { useEffect } from 'react'
import { run, useShare } from '../lib/engine.ts'

/** Fetches the player in the background, once, and says so while it does. */
export function Fetching() {
  const share = useShare()
  useEffect(() => {
    const link = (navigator as { connection?: { saveData?: boolean } }).connection
    if (link?.saveData) return
    // After the page itself, so neither slows the other down.
    const go = () => void run('warm', null).catch(() => {})
    if (document.readyState === 'complete') return go()
    window.addEventListener('load', go, { once: true })
    return () => window.removeEventListener('load', go)
  }, [])
  if (share === 'failed')
    return (
      <p className="fetching" role="status">
        <span>The full voice player did not arrive, so voices sound plainer. The next play tries again.</span>
      </p>
    )
  if (share === null || share >= 1) return null
  return (
    <p className="fetching" role="status">
      <span>Fetching the voice player, {Math.floor(share * 100)}%. Only once.</span>
      <i style={{ width: `${share * 100}%` }} />
    </p>
  )
}
