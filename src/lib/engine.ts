/** Promise front for the worker. */
import type { Jobs } from './worker.ts'

export class JobError extends Error {
  readonly reason: string
  constructor(reason: string, message: string) {
    super(message)
    this.reason = reason
  }
}

type Waiting = { yes: (v: never) => void; no: (e: Error) => void }
let worker: Worker | null = null
let next = 1
const waiting = new Map<number, Waiting>()

function start(): Worker {
  const w = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
  w.onmessage = (e) => {
    const { id, ok, value, reason, message } = e.data
    const job = waiting.get(id)
    waiting.delete(id)
    if (ok) job?.yes(value as never)
    else job?.no(new JobError(reason, message))
  }
  w.onerror = (e) => {
    for (const job of waiting.values()) job.no(new JobError('broken', e.message))
    waiting.clear()
    w.terminate()
    worker = null
  }
  return w
}

export function run<K extends keyof Jobs>(job: K, arg: Parameters<Jobs[K]>[0]): Promise<ReturnType<Jobs[K]>> {
  worker ??= start()
  const id = next++
  return new Promise((yes, no) => {
    waiting.set(id, { yes: yes as Waiting['yes'], no })
    worker!.postMessage({ id, job, arg })
  })
}
