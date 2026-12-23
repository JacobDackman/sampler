/** Microphone, files and speakers. Everything becomes 16 kHz mono samples. */
import { RATE } from '../engine/voice.ts'

let ctx: AudioContext | null = null
export function audio(): AudioContext {
  ctx ??= new AudioContext()
  if (ctx.state !== 'running') void ctx.resume()
  return ctx
}

/** Decode any audio file the browser knows into 16 kHz mono. */
export async function toSamples(file: Blob): Promise<Float32Array> {
  const buf = await audio().decodeAudioData(await file.arrayBuffer())
  const length = Math.max(1, Math.ceil(buf.duration * RATE))
  const off = new OfflineAudioContext(1, length, RATE)
  const src = off.createBufferSource()
  src.buffer = buf
  src.connect(off.destination)
  src.start()
  return (await off.startRendering()).getChannelData(0).slice()
}

export interface Playing {
  stop: () => void
  /** Settles when the sound ends or is stopped. */
  ended: Promise<void>
}

/** Play samples. `onTime` runs every frame with seconds since the start. */
export function play(x: Float32Array, rate: number, onTime?: (t: number) => void): Playing {
  const c = audio()
  const buf = c.createBuffer(1, Math.max(1, x.length), rate)
  buf.copyToChannel(x as Float32Array<ArrayBuffer>, 0)
  const src = c.createBufferSource()
  src.buffer = buf
  src.connect(c.destination)
  const lag = c.outputLatency || c.baseLatency || 0
  const t0 = c.currentTime + 0.05
  let frame = 0
  let live = true
  const tick = () => {
    if (!live) return
    onTime?.(Math.max(0, c.currentTime - t0 - lag))
    frame = requestAnimationFrame(tick)
  }
  const ended = new Promise<void>((done) => {
    src.onended = () => {
      live = false
      cancelAnimationFrame(frame)
      done()
    }
  })
  src.start(t0)
  tick()
  return { stop: () => live && src.stop(), ended }
}

export interface Recording {
  analyser: AnalyserNode
  /** Stop the microphone and return what it heard. */
  finish: () => Promise<Float32Array>
  cancel: () => void
}

export async function record(): Promise<Recording> {
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { channelCount: 1, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
  })
  const c = audio()
  const analyser = c.createAnalyser()
  analyser.fftSize = 2048
  analyser.smoothingTimeConstant = 0
  const mic = c.createMediaStreamSource(stream)
  mic.connect(analyser)
  const rec = new MediaRecorder(stream)
  const parts: Blob[] = []
  rec.ondataavailable = (e) => parts.push(e.data)
  rec.start()
  const off = () => {
    mic.disconnect()
    for (const t of stream.getTracks()) t.stop()
  }
  return {
    analyser,
    finish: () =>
      new Promise((yes, no) => {
        rec.onstop = () => {
          off()
          toSamples(new Blob(parts, { type: rec.mimeType })).then(yes, no)
        }
        rec.stop()
      }),
    cancel: () => {
      rec.ondataavailable = null
      if (rec.state !== 'inactive') rec.stop()
      off()
    },
  }
}
