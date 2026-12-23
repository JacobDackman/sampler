/** Sealed gifts, through the five functions the database offers. */
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { STRIP } from '../engine/layout.ts'
import type { VoiceGrid } from '../engine/voice.ts'
import { token } from './bytes.ts'
import { blankGrid, lock, packStrip, placeOf, unlock, unpackStrip } from './seal.ts'

/** What the stitcher may know before the first strip. */
export interface Label {
  to: string
  from: string
  set: string
  /** Stitches per thread, border included, so they can buy thread. */
  counts: number[]
}
/** Kept by the maker. `open` and `key` make the link; `maker` watches and withdraws. */
export interface GiftKeys {
  open: string
  key: string
  maker: string
  to: string
  sent: string
}
export interface OpenGift {
  label: Label
  strips: number
  opened: number
  grid: VoiceGrid
}
export interface Progress {
  strips: number
  opened: number
  lastOpened: string | null
}

export type GiftTrouble = 'offline' | 'gone' | 'busy' | 'wrong-key'
export class GiftError extends Error {
  readonly why: GiftTrouble
  constructor(why: GiftTrouble, message: string = why) {
    super(message)
    this.why = why
  }
}

let client: ReturnType<typeof createClient> | null = null
async function call<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  const url = import.meta.env.AMPLIFY_BACKEND_URL
  if (!url) throw new GiftError('offline', 'This copy of Sampler was built without a backend.')
  client ??= createClient(url, import.meta.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY)
  const { data, error } = await client.rpc(fn, args)
  if (error) throw new GiftError(error.code === '53400' || /too_many/.test(error.message) ? 'busy' : 'offline', error.message)
  return data as T
}

export const linkOf = (k: Pick<GiftKeys, 'open' | 'key'>) => `${location.origin}/g/${k.open}#${k.key}`

export async function leaveGift(g: VoiceGrid, label: Label): Promise<GiftKeys> {
  const strips = g.cols / STRIP
  const keys: GiftKeys = { open: token(), key: token(), maker: token(), to: label.to, sent: new Date().toISOString() }
  const locked = await Promise.all(
    Array.from({ length: strips }, (_, n) => lock(keys.key, placeOf(n + 1, strips), packStrip(g, n))),
  )
  const sealed = await lock(keys.key, 'label', new TextEncoder().encode(JSON.stringify(label)))
  await call('leave_gift', { p_open: keys.open, p_maker: keys.maker, p_label: sealed, p_strips: locked })
  return keys
}

export async function seeGift(open: string, key: string): Promise<OpenGift> {
  const rows = await call<{ label: string; strips: number; opened: number; locked: string[] }[]>('see_gift', { p_open: open })
  const row = rows?.[0]
  if (!row) throw new GiftError('gone')
  try {
    const label = JSON.parse(new TextDecoder().decode(await unlock(key, 'label', row.label))) as Label
    const grid = blankGrid(row.strips * STRIP)
    await Promise.all(
      row.locked.map(async (t, n) => unpackStrip(await unlock(key, placeOf(n + 1, row.strips), t), grid, n)),
    )
    return { label, strips: row.strips, opened: row.opened, grid }
  } catch {
    throw new GiftError('wrong-key')
  }
}

/** Open the next strip and return a grid that includes it. */
export async function takeStrip(open: string, key: string, gift: OpenGift): Promise<OpenGift> {
  const n = gift.opened + 1
  const text = await call<string | null>('take_strip', { p_open: open, p_n: n })
  if (!text) throw new GiftError('gone')
  const grid = { cols: gift.grid.cols, cells: gift.grid.cells.slice(), melody: gift.grid.melody.slice() }
  try {
    unpackStrip(await unlock(key, placeOf(n, gift.strips), text), grid, n - 1)
  } catch {
    throw new GiftError('wrong-key')
  }
  return { ...gift, opened: n, grid }
}

export async function watchGift(maker: string): Promise<Progress | null> {
  const rows = await call<{ strips: number; opened: number; last_opened: string | null }[]>('watch_gift', { p_maker: maker })
  const r = rows?.[0]
  return r ? { strips: r.strips, opened: r.opened, lastOpened: r.last_opened } : null
}

export const withdrawGift = (maker: string) => call<boolean>('withdraw_gift', { p_maker: maker })
