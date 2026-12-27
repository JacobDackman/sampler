import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react'

const watchers = new Set<() => void>()
const tell = () => {
  for (const w of watchers) w()
}
let back = false
if (typeof window !== 'undefined')
  window.addEventListener('popstate', () => {
    back = true
    tell()
  })

/** Whether this page was reached with the browser's Back or Forward button. */
export const cameBack = () => back

export const usePath = () =>
  useSyncExternalStore(
    (f) => {
      watchers.add(f)
      return () => watchers.delete(f)
    },
    () => location.pathname,
  )

/** Scroll to the part of the page that the address names after its #, if there is one. */
export const toAnchor = () => document.getElementById(location.hash.slice(1))?.scrollIntoView()

export function go(to: string) {
  back = false
  history.pushState(null, '', to)
  tell()
  scrollTo(0, 0)
  requestAnimationFrame(toAnchor)
}

export function Link({ to, ...rest }: { to: string } & AnchorHTMLAttributes<HTMLAnchorElement>) {
  return (
    <a
      {...rest}
      href={to}
      aria-current={location.pathname === to ? 'page' : undefined}
      onClick={(e) => {
        if (e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
        e.preventDefault()
        go(to)
      }}
    />
  )
}
