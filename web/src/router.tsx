// Tiny pathname router: three routes don't need a dependency.
import { useEffect, useState, type AnchorHTMLAttributes, type MouseEvent } from 'react'

const EVENT = 'rq:navigate'

export function navigate(to: string) {
  if (to === window.location.pathname + window.location.search + window.location.hash) return
  window.history.pushState(null, '', to)
  window.dispatchEvent(new Event(EVENT))
  if (!to.includes('#')) window.scrollTo(0, 0)
}

export function usePath(): string {
  const [path, setPath] = useState(window.location.pathname)
  useEffect(() => {
    const sync = () => setPath(window.location.pathname)
    window.addEventListener('popstate', sync)
    window.addEventListener(EVENT, sync)
    return () => {
      window.removeEventListener('popstate', sync)
      window.removeEventListener(EVENT, sync)
    }
  }, [])
  return path
}

/** An <a> that routes client-side for same-origin paths and leaves #anchors and external links alone. */
export function Link({ href, onClick, ...rest }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string }) {
  const internal = href.startsWith('/')
  function handle(e: MouseEvent<HTMLAnchorElement>) {
    onClick?.(e)
    if (!internal || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    e.preventDefault()
    navigate(href)
  }
  return <a href={href} onClick={handle} {...rest} />
}
