// Small presentational pieces shared by the dashboard sections (landing visual language:
// thick ink borders, hard offset shadows, mono numbers, stencil headings).
import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'

/** White concrete-panel card with a hard shadow. */
export function Panel({
  title,
  aside,
  children,
  className = '',
  tone = 'white',
}: {
  title?: ReactNode
  aside?: ReactNode
  children: ReactNode
  className?: string
  tone?: 'white' | 'paper' | 'dark'
}) {
  const bg = tone === 'dark' ? 'bg-pit text-concrete' : tone === 'paper' ? 'bg-paper text-ink' : 'bg-white text-ink'
  return (
    <section className={`relative border-4 border-ink ${bg} shadow-[8px_8px_0_#111] ${className}`}>
      {title && (
        <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-[3px] border-ink bg-ink px-4 py-2 font-mono text-sm font-bold text-hazard">
          <h2 className="m-0 text-sm font-bold">{title}</h2>
          {aside && <span className="text-xs font-semibold text-ash">{aside}</span>}
        </header>
      )}
      <div className="p-4 md:p-6">{children}</div>
    </section>
  )
}

/** Label + input + hint/error block. */
export function Field({
  id,
  label,
  hint,
  error,
  suffix,
  className = '',
  ...input
}: {
  id: string
  label: ReactNode
  hint?: ReactNode
  error?: ReactNode
  suffix?: ReactNode
  className?: string
} & InputHTMLAttributes<HTMLInputElement>) {
  const describedBy = [hint ? `${id}-hint` : '', error ? `${id}-err` : ''].filter(Boolean).join(' ') || undefined
  return (
    <div className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <label htmlFor={id} className="font-mono text-[13px] font-bold tracking-wide uppercase">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy}
          {...input}
          className={`w-full border-[3px] bg-white py-2.5 pl-3 font-mono text-base font-semibold text-ink placeholder:text-dust disabled:bg-concrete disabled:text-dust ${
            suffix ? 'pr-14' : 'pr-3'
          } ${error ? 'border-alarm' : 'border-ink'}`}
        />
        {suffix && <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 font-mono text-sm font-bold text-rust">{suffix}</span>}
      </div>
      {error ? (
        <p id={`${id}-err`} role="alert" className="m-0 font-mono text-xs leading-snug font-semibold text-alarm">
          {error}
        </p>
      ) : hint ? (
        <p id={`${id}-hint`} className="m-0 font-mono text-xs leading-snug text-rust">
          {hint}
        </p>
      ) : null}
    </div>
  )
}

type BtnTone = 'alarm' | 'ink' | 'hazard' | 'ghost'

/** Button in the landing language. `alarm` is the red/yellow-shadow CTA; others are flat ink blocks. */
export function Btn({
  tone = 'ink',
  className = '',
  ...rest
}: { tone?: BtnTone } & ButtonHTMLAttributes<HTMLButtonElement>) {
  const base = 'cursor-pointer px-5 py-3 font-sans text-base font-black disabled:cursor-not-allowed disabled:opacity-45'
  const t: Record<BtnTone, string> = {
    alarm: 'btn-alarm disabled:!transform-none disabled:!shadow-[4px_4px_0_var(--color-hazard)]',
    ink: 'border-[3px] border-ink bg-ink text-hazard hover:bg-soot',
    hazard: 'border-[3px] border-ink bg-hazard text-ink shadow-[4px_4px_0_#111] hover:-translate-x-0.5 hover:-translate-y-0.5 hover:shadow-[6px_6px_0_#111] active:translate-x-0.5 active:translate-y-0.5 active:shadow-[1px_1px_0_#111]',
    ghost: 'border-[3px] border-ink bg-transparent text-ink hover:bg-hazard',
  }
  return <button type="button" {...rest} className={`${base} ${t[tone]} ${className}`} />
}

/** Rotated stamp like the landing's PASSED. `once` plays the slam-in a single time. */
export function Stamp({
  children,
  tone = 'alarm',
  className = '',
  size = 'text-[40px]',
}: {
  children: ReactNode
  tone?: 'alarm' | 'exit' | 'ink'
  className?: string
  size?: string
}) {
  const c = tone === 'alarm' ? 'border-alarm text-alarm' : tone === 'exit' ? 'border-exit text-exit' : 'border-ink text-ink'
  return (
    <div
      aria-hidden="true"
      style={{ transform: 'rotate(-12deg)' }}
      className={`uw-stamp pointer-events-none border-[6px] bg-white/75 px-4 py-1 font-stencil tracking-[2px] ${size} ${c} ${className}`}
    >
      {children}
    </div>
  )
}

/** Mono "KEY ........ value" row. */
export function Row({ k, v, bold = false, className = '' }: { k: ReactNode; v: ReactNode; bold?: boolean; className?: string }) {
  return (
    <div className={`flex flex-wrap justify-between gap-x-4 gap-y-0.5 ${className}`}>
      <span>{k}</span>
      <span className={bold ? 'font-bold' : ''}>{v}</span>
    </div>
  )
}

/** Thin stacked progress bar: `out` (solid) inside `sold` (hatched) inside `cap`. */
export function CapBar({ out, sold, cap, label }: { out: bigint; sold: bigint; cap: bigint; label: string }) {
  const pct = (v: bigint) => (cap > 0n ? Number((v * 10_000n) / cap) / 100 : 0)
  return (
    <div
      role="img"
      aria-label={label}
      className="relative h-5 w-full border-[3px] border-ink bg-concrete"
    >
      <div
        className="absolute inset-y-0 left-0 bg-hazard-light"
        style={{ width: `${pct(sold)}%`, backgroundImage: 'repeating-linear-gradient(-45deg, transparent 0 5px, rgba(17,17,17,.28) 5px 7px)' }}
      />
      <div className="absolute inset-y-0 left-0 bg-hazard" style={{ width: `${pct(out)}%` }} />
    </div>
  )
}
