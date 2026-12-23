import { useLayoutEffect } from 'react'
import { threadSet } from '../engine/threads.ts'
import { luma } from './symbols.ts'

/** Dress the page in a thread set. */
export function useTheme(set: string) {
  useLayoutEffect(() => {
    const root = document.documentElement.style
    const { threads } = threadSet(set)
    threads.forEach((t, i) => root.setProperty(`--t${i + 1}`, `rgb(${t.rgb.join()})`))
    root.setProperty('--on-accent', luma(threads[4].rgb) > 0.52 ? 'var(--t4)' : '#fff')
  }, [set])
}
