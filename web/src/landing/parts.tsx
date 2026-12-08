import { useEffect, useState, type ReactNode } from 'react'

/** Animated yellow/black caution band. */
export function HazardTape({ reverse = false, height = 24, className = '' }: { reverse?: boolean; height?: number; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`${reverse ? 'hazard-tape-rev animate-stripes-rev border-t-[3px]' : 'hazard-tape animate-stripes border-b-[3px]'} border-ink ${className}`}
      style={{ height }}
    />
  )
}

/** Page-width column with the landing's side padding. */
export function Wrap({ className = '', children }: { className?: string; children: ReactNode }) {
  return <div className={`mx-auto w-full max-w-[1280px] px-5 md:px-10 ${className}`}>{children}</div>
}

/** Small mono label block, e.g. "WHAT IT IS". */
export function Tag({ tone = 'ink', children, className = '' }: { tone?: 'ink' | 'hazard'; children: ReactNode; className?: string }) {
  const c = tone === 'ink' ? 'bg-ink text-hazard' : 'bg-hazard text-ink'
  return <span className={`self-start px-3 py-1.5 font-mono text-sm font-bold ${c} ${className}`}>{children}</span>
}

export function WarnSign() {
  return (
    <svg width="56" height="50" viewBox="0 0 56 50" aria-hidden="true">
      <path d="M28 3 L53 47 L3 47 Z" fill="#FFC400" stroke="#111" strokeWidth="4" strokeLinejoin="round" />
      <path d="M28 18 V32 M28 38 V40" stroke="#111" strokeWidth="5" strokeLinecap="round" />
    </svg>
  )
}

export function useReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() => window.matchMedia('(prefers-reduced-motion: reduce)').matches)
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    const on = () => setReduced(mq.matches)
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return reduced
}
