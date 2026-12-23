import { useSyncExternalStore, type AnchorHTMLAttributes } from 'react'

const watchers = new Set<() => void>()
const tell = () => {
  for (const w of watchers) w()
}
if (typeof window !== 'undefined') window.addEventListener('popstate', tell)

export const usePath = () =>
  useSyncExternalStore(
    (f) => {
      watchers.add(f)
      return () => watchers.delete(f)
    },
    () => location.pathname,
  )

export function go(to: string) {
  history.pushState(null, '', to)
  tell()
  scrollTo(0, 0)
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
