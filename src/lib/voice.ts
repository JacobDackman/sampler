/** One voice at a time, for the whole app. */
import { useCallback, useEffect, useRef, useState } from 'react'
import { SPEC, type VoiceGrid } from '../engine/voice.ts'
import { audio, play, toSamples, type Playing } from './audio.ts'
import { run } from './engine.ts'

let current: Playing | null = null
let turn = 0

export interface Speaker {
  playing: boolean
  /** Speak a grid, or play a recording. `onHead` gets the column being spoken. */
  say: (what: VoiceGrid | Float32Array | string, onHead?: (col: number) => void) => Promise<void>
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

export function useSpeaker(): Speaker {
  const [playing, setPlaying] = useState(false)
  const mine = useRef(0)
  const hush = useCallback(() => {
    if (mine.current === turn) current?.stop()
    mine.current = -1
    setPlaying(false)
  }, [])
  const say = useCallback<Speaker['say']>(async (what, onHead) => {
    // Browsers only allow sound that starts inside a tap, so wake it up first.
    audio()
    current?.stop()
    const id = ++turn
    mine.current = id
    setPlaying(true)
    try {
      const x =
        typeof what === 'string' ? await load(what) : what instanceof Float32Array ? what : await run('decode', what)
      if (id !== turn || mine.current !== id) return
      current = play(x, (t) => onHead?.((t * 1000) / SPEC.columnMs))
      await current.ended
    } finally {
      if (mine.current === id) setPlaying(false)
      onHead?.(-1)
    }
  }, [])
  useEffect(() => hush, [hush])
  return { playing, say, hush }
}
