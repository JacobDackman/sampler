/** One voice at a time, for the whole app. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { RATE, SPEC, type VoiceGrid } from '../engine/voice.ts'
import { audio, play, toSamples, type Playing } from './audio.ts'
import { run, useShare } from './engine.ts'

let current: Playing | null = null
let turn = 0

export interface Speaker {
  playing: boolean
  /** Asked to speak, but still fetching the player or working. */
  waiting: boolean
  /** Speak a grid, or play a recording. `onHead` gets the column being spoken. */
  say: (what: VoiceGrid | Float32Array | string, onHead?: (col: number) => void, plain?: boolean) => Promise<void>
  hush: () => void
}

const files = new Map<string, Promise<Float32Array>>()
const load = (url: string) => {
  let f = files.get(url)
  if (!f) {
    f = fetch(url).then((r) => {
      if (!r.ok) throw new Error(`${url} did not load`)
      return r.blob().then(toSamples)
    })
    f.catch(() => files.delete(url))
    files.set(url, f)
  }
  return f
}

/** What a play button says: the wait for the player, if there is one, or the way to stop. */
export function usePlayLabel(s: Speaker): (idle: string) => string {
  const share = useShare()
  return (idle) =>
    s.waiting && typeof share === 'number' && share < 1 ? `Fetching the voice, ${Math.floor(share * 100)}%` : s.playing ? 'Stop' : idle
}

export function useSpeaker(): Speaker {
  const [playing, setPlaying] = useState(false)
  const [waiting, setWaiting] = useState(false)
  const mine = useRef(0)
  const hush = useCallback(() => {
    if (mine.current === turn) current?.stop()
    mine.current = -1
    setPlaying(false)
    setWaiting(false)
  }, [])
  const say = useCallback<Speaker['say']>(async (what, onHead, plain) => {
    // Browsers only allow sound that starts inside a tap, so wake it up first.
    audio()
    current?.stop()
    const id = ++turn
    mine.current = id
    setPlaying(true)
    setWaiting(true)
    try {
      const x =
        typeof what === 'string'
          ? { samples: await load(what), rate: RATE }
          : what instanceof Float32Array
            ? { samples: what, rate: RATE }
            : await run(plain ? 'plain' : 'speak', what)
      if (id !== turn || mine.current !== id) return
      setWaiting(false)
      current = play(x.samples, x.rate, (t) => onHead?.((t * 1000) / SPEC.columnMs))
      await current.ended
    } finally {
      if (mine.current === id) {
        setPlaying(false)
        setWaiting(false)
      }
      onHead?.(-1)
    }
  }, [])
  useEffect(() => hush, [hush])
  return { playing, waiting, say, hush }
}
