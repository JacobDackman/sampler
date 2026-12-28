/** Everything you make stays in this browser. */
import { useSyncExternalStore } from 'react'
import { HEIGHT, MELODY_ROWS, SHADES, VOICE_ROWS, widthOf } from '../engine/layout.ts'
import type { VoiceGrid } from '../engine/voice.ts'
import { fromBase64, packBits, toBase64, unpackBits } from './bytes.ts'
import type { GiftKeys, Label } from './gifts.ts'

export interface SavedPiece {
  id: string
  title: string
  set: string
  cols: number
  cells: string
  melody: string
  /** Which stitches are done, one bit each. */
  done: string
  made: string
  gift?: GiftKeys
}
/** A gift someone sent here, with every strip opened so far, so sewing never depends on the network. */
export interface SavedGift {
  key: string
  done: string
  label: Label
  strips: number
  opened: number
  cells: string
  melody: string
}
interface Shelf {
  pieces: SavedPiece[]
  gifts: Record<string, SavedGift>
}

const KEY = 'sampler'
/** Shown for a piece nobody named, and left off the page to frame. */
export const UNTITLED = 'Untitled voice'
let shelf: Shelf = { pieces: [], gifts: {} }
/** The stored text that `shelf` stands for. */
let known: string | null = null
const watchers = new Set<() => void>()

const stored = () => {
  try {
    return localStorage.getItem(KEY)
  } catch {
    return known
  }
}

/** What is stored now, also when another tab wrote it. The same object for as long as nothing changes. */
function load(): Shelf {
  const text = stored()
  if (text === known) return shelf
  known = text
  try {
    const s = JSON.parse(text ?? '') as Partial<Shelf>
    shelf = { pieces: Array.isArray(s.pieces) ? s.pieces : [], gifts: s.gifts ?? {} }
  } catch {
    shelf = { pieces: [], gifts: {} }
  }
  return shelf
}

/** False when the browser refused to keep it (private mode, or full). */
function save(next: Shelf): boolean {
  const text = JSON.stringify(next)
  let kept = true
  try {
    localStorage.setItem(KEY, text)
  } catch {
    kept = false
  }
  shelf = next
  known = stored()
  tell()
  return kept
}

const tell = () => {
  for (const w of watchers) w()
}
// A phone puts tabs to sleep, and a sleeping tab is not told what another one stored.
if (typeof window !== 'undefined') {
  for (const e of ['storage', 'pageshow', 'focus']) window.addEventListener(e, tell)
}

const watch = (f: () => void) => {
  watchers.add(f)
  return () => watchers.delete(f)
}
export const useShelf = () => useSyncExternalStore(watch, load)

export const findPiece = (id: string) => load().pieces.find((p) => p.id === id)
export function putPiece(p: SavedPiece): boolean {
  const s = load()
  const known = s.pieces.some((q) => q.id === p.id)
  return save({ ...s, pieces: known ? s.pieces.map((q) => (q.id === p.id ? p : q)) : [p, ...s.pieces] })
}
export const editPiece = (id: string, change: Partial<SavedPiece>) => {
  const p = findPiece(id)
  return p ? putPiece({ ...p, ...change }) : false
}
export const dropPiece = (id: string) => save({ ...load(), pieces: load().pieces.filter((p) => p.id !== id) })
export const findGift = (open: string) => load().gifts[open]
/** Keep a gift's progress. A tab that is behind never takes back a strip another tab opened. */
export function putGift(open: string, g: SavedGift): boolean {
  const s = load()
  const was = s.gifts[open]
  const ahead = was?.key === g.key && was.opened > g.opened
  return save({ ...s, gifts: { ...s.gifts, [open]: ahead ? { ...was, done: g.done } : g } })
}

export function gridOf(p: Pick<SavedPiece, 'cols' | 'cells' | 'melody'>): VoiceGrid {
  const cells = fromBase64(p.cells).map((v) => Math.min(SHADES, v))
  const melody = Int8Array.from(fromBase64(p.melody), (v) => Math.min(MELODY_ROWS, v) - 1)
  if (cells.length !== p.cols * VOICE_ROWS || melody.length !== p.cols) throw new Error('piece is damaged')
  return { cols: p.cols, cells, melody }
}
export const packGrid = (g: VoiceGrid) => ({
  cols: g.cols,
  cells: toBase64(g.cells),
  melody: toBase64(Uint8Array.from(g.melody, (v) => v + 1)),
})

const flags = (cols: number) => widthOf(cols) * HEIGHT
export const doneOf = (text: string, cols: number) =>
  text ? unpackBits(fromBase64(text), flags(cols)) : new Uint8Array(flags(cols))
export const packDone = (d: Uint8Array) => toBase64(packBits(d))
