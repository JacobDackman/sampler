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
let shelf: Shelf | null = null
const watchers = new Set<() => void>()

function load(): Shelf {
  if (shelf) return shelf
  try {
    const s = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Shelf>
    shelf = { pieces: Array.isArray(s.pieces) ? s.pieces : [], gifts: s.gifts ?? {} }
  } catch {
    shelf = { pieces: [], gifts: {} }
  }
  return shelf
}

/** False when the browser refused to keep it (private mode, or full). */
function save(next: Shelf): boolean {
  shelf = next
  for (const w of watchers) w()
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
    return true
  } catch {
    return false
  }
}

if (typeof window !== 'undefined')
  window.addEventListener('storage', (e) => {
    if (e.key !== KEY) return
    shelf = null
    for (const w of watchers) w()
  })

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
export const putGift = (open: string, g: SavedGift) => save({ ...load(), gifts: { ...load().gifts, [open]: g } })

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
