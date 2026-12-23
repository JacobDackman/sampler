/**
 * Seals, and the database's side of the bargain. The database half needs a
 * backend: `aws amplifygen3 local run`, then
 * AMPLIFY_BACKEND_URL=http://localhost:3001 AMPLIFY_BACKEND_PUBLISHABLE_KEY=hpk_v1.local npm test
 */
import { createClient } from '@aws-amplifygen3/backend-client-js'
import { describe, expect, test } from 'vitest'
import { STRIP } from '../src/engine/layout.ts'
import { token } from '../src/lib/bytes.ts'
import { GiftError, leaveGift, seeGift, takeStrip, watchGift, withdrawGift, type Label } from '../src/lib/gifts.ts'
import { SAMPLES } from '../src/lib/samples.ts'
import { blankGrid, lock, packStrip, placeOf, unlock, unpackStrip } from '../src/lib/seal.ts'
import { gridOf } from '../src/lib/store.ts'

const grid = gridOf(SAMPLES[3])
const strips = grid.cols / STRIP
const label: Label = { to: 'Zoë', from: 'Père Noël', set: 'hedgerow', counts: [1, 2, 3, 4, 5] }

describe('seals', () => {
  test('strips put back together make the piece', async () => {
    const key = token()
    const out = blankGrid(grid.cols)
    for (let n = 0; n < strips; n++) {
      const box = await lock(key, placeOf(n + 1, strips), packStrip(grid, n))
      unpackStrip(await unlock(key, placeOf(n + 1, strips), box), out, n)
    }
    expect(out).toEqual(grid)
  })
  test('every sealed strip is the same length', async () => {
    const key = token()
    const boxes = await Promise.all(Array.from({ length: strips }, (_, n) => lock(key, 'x', packStrip(grid, n))))
    expect(new Set(boxes.map((b) => b.length)).size).toBe(1)
    expect(new Set(boxes).size).toBe(strips)
  })
  test('the wrong key, the wrong place or a changed byte will not open', async () => {
    const key = token()
    const box = await lock(key, 'strip 1 of 6', packStrip(grid, 0))
    await expect(unlock(token(), 'strip 1 of 6', box)).rejects.toThrow()
    await expect(unlock(key, 'strip 2 of 6', box)).rejects.toThrow()
    const bent = box.slice(0, 40) + (box[40] === 'A' ? 'B' : 'A') + box.slice(41)
    await expect(unlock(key, 'strip 1 of 6', bent)).rejects.toThrow()
  })
})

const url = process.env.AMPLIFY_BACKEND_URL
describe.skipIf(!url)('the database', () => {
  const db = url ? createClient(url, process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY!) : null!
  test('hands strips out in order and keeps the rest back', async () => {
    const k = await leaveGift(grid, label)
    let g = await seeGift(k.open, k.key)
    expect(g.label).toEqual(label)
    expect([g.opened, g.strips]).toEqual([0, strips])
    expect(g.grid).toEqual(blankGrid(grid.cols))

    // Strip 1 only: 2 and up are refused, and so is 0.
    for (const n of [0, 2, 3, strips, 99, -1]) expect((await db.rpc('take_strip', { p_open: k.open, p_n: n })).data).toBeNull()
    g = await takeStrip(k.open, k.key, g)
    expect(g.opened).toBe(1)
    expect((await db.rpc('take_strip', { p_open: k.open, p_n: 1 })).data).toBeTruthy() // asking twice is fine
    expect((await watchGift(k.maker))?.opened).toBe(1)

    for (let n = 1; n < strips; n++) g = await takeStrip(k.open, k.key, g)
    expect(g.grid).toEqual(grid)
    expect((await seeGift(k.open, k.key)).grid).toEqual(grid)
    await expect(takeStrip(k.open, k.key, g)).rejects.toThrow(GiftError)
    expect(await withdrawGift(k.maker)).toBe(true)
    await expect(seeGift(k.open, k.key)).rejects.toMatchObject({ why: 'gone' })
    expect(await withdrawGift(k.maker)).toBe(false)
  })
  test('ten taps at once open one strip', async () => {
    const k = await leaveGift(grid, label)
    const all = await Promise.all(Array.from({ length: 10 }, () => db.rpc('take_strip', { p_open: k.open, p_n: 1 })))
    expect(new Set(all.map((r) => r.data)).size).toBe(1)
    expect((await watchGift(k.maker))?.opened).toBe(1)
    await withdrawGift(k.maker)
  })
  test('each link only does its own job', async () => {
    const k = await leaveGift(grid, label)
    expect(await watchGift(k.open)).toBeNull()
    expect(await withdrawGift(k.open)).toBe(false)
    await expect(seeGift(k.maker, k.key)).rejects.toMatchObject({ why: 'gone' })
    await expect(seeGift(k.open, token())).rejects.toMatchObject({ why: 'wrong-key' })
    await withdrawGift(k.maker)
  })
  test('nobody can read or write the tables directly', async () => {
    for (const t of ['gifts', 'gift_strips']) {
      expect((await db.from(t).select('*')).error?.code).toBe('42501')
      expect((await db.from(t).insert({ id: 1 })).error).toBeTruthy()
      expect((await db.from(t).delete().gte('id', 0)).error).toBeTruthy()
    }
  })
  test('refuses gifts that are not gifts', async () => {
    const ok = { p_open: token(), p_maker: token(), p_label: 'x', p_strips: ['a'.repeat(60), 'b'.repeat(60)] }
    const bad: object[] = [
      { p_open: 'short' },
      { p_open: ok.p_maker },
      { p_open: null },
      { p_label: 'x'.repeat(2001) },
      { p_label: null },
      { p_strips: [] },
      { p_strips: ['a'.repeat(60)] },
      { p_strips: Array(17).fill('a'.repeat(60)) },
      { p_strips: ['a'.repeat(60), 7] },
      { p_strips: ['a'.repeat(60), 'b'.repeat(1300)] },
      { p_strips: { a: 1 } },
      { p_strips: null },
    ]
    for (const b of bad) expect((await db.rpc('leave_gift', { ...ok, ...b })).error, JSON.stringify(b).slice(0, 50)).toBeTruthy()
  })
})
