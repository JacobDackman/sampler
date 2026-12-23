import { useEffect } from 'react'
import { run, useShare } from '../lib/engine.ts'

/** Fetches the player in the background, once, and says so while it does. */
export function Fetching() {
  const share = useShare()
  useEffect(() => {
    const link = (navigator as { connection?: { saveData?: boolean } }).connection
    if (link?.saveData) return
    const t = setTimeout(() => void run('warm', null).catch(() => {}), 1200)
    return () => clearTimeout(t)
  }, [])
  if (share === null || share >= 1) return null
  return (
    <p className="fetching" role="status">
      <span>Fetching the voice player, {Math.floor(share * 100)}%. Only once.</span>
      <i style={{ width: `${share * 100}%` }} />
    </p>
  )
}
