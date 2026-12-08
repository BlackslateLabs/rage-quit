import type { ReactNode } from 'react'
import { USDC } from '../ui/units'

/** Raw 6-dp amount → plain text for an <input> (no thousands separators). */
export function toInput(raw: bigint): string {
  const whole = raw / USDC
  const frac = (raw % USDC).toString().padStart(6, '0').replace(/0+$/, '')
  return frac ? `${whole}.${frac}` : `${whole}`
}

/** Bordered dark card with a mono caption, the market page's basic block. */
export function Panel({
  id,
  label,
  aside,
  tone = 'plain',
  className = '',
  children,
}: {
  id: string
  label: string
  aside?: ReactNode
  tone?: 'plain' | 'hazard'
  className?: string
  children: ReactNode
}) {
  return (
    <section
      aria-labelledby={id}
      className={`flex min-w-0 flex-col gap-4 border-2 bg-char p-4 md:p-6 ${tone === 'hazard' ? 'border-hazard shadow-[6px_6px_0_#FFC400]' : 'border-rust'} ${className}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 id={id} className="m-0 font-mono text-[13px] font-bold tracking-[1.5px] text-hazard">
          {label}
        </h2>
        {aside && <div className="font-mono text-xs font-semibold text-ash">{aside}</div>}
      </div>
      {children}
    </section>
  )
}

export function Row({ label, value, tone = 'text-concrete', hint }: { label: ReactNode; value: ReactNode; tone?: string; hint?: string }) {
  return (
    <div className="flex items-baseline justify-between gap-4 border-t border-rust py-2 font-mono text-[14px]" title={hint}>
      <span className="text-ash">{label}</span>
      <span className={`text-right font-bold tabular-nums ${tone}`}>{value}</span>
    </div>
  )
}

export const sideLabel = (s: 'yes' | 'no') => s.toUpperCase()
