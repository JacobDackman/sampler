import { useEffect } from 'react'
import { run, useShare } from '../lib/engine.ts'
import { usePlainly } from '../lib/voice.ts'

/** What a person does and a passing robot does not. */
const SIGNS = ['pointermove', 'pointerdown', 'touchstart', 'keydown', 'wheel', 'scroll'] as const

/** Fetches the player in the background, once, as soon as somebody is there, and says so while it does. */
export function Fetching() {
  const share = useShare()
  const plainly = usePlainly()
  useEffect(() => {
    const link = (navigator as { connection?: { saveData?: boolean } }).connection
    if (link?.saveData) return
    const stop = () => SIGNS.forEach((s) => window.removeEventListener(s, go))
    const go = () => {
      stop()
      void run('warm', null).catch(() => {})
    }
    SIGNS.forEach((s) => window.addEventListener(s, go, { passive: true }))
    return stop
  }, [])
  if (share === 'failed')
    return (
      <p className="fetching" role="status">
        <span>The full voice player did not arrive, so voices sound plainer. The next play tries again.</span>
      </p>
    )
  const coming = share !== null && share < 1
  if (!coming && !plainly) return null
  return (
    <p className="fetching" role="status">
      <span>
        {coming ? `Fetching the voice player, ${Math.floor(share * 100)}%. Only once.` : 'Getting the voice ready.'}
        {plainly && (
          <button type="button" className="quiet" onClick={plainly}>
            Hear a plainer voice now
          </button>
        )}
      </span>
      <i style={{ width: `${(share ?? 0) * 100}%` }} />
    </p>
  )
}
