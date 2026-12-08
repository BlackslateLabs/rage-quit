import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react'

export interface ToastInput {
  tone: 'success' | 'error' | 'info'
  title: string
  body?: string
  /** Explorer link for a confirmed tx. */
  txUrl?: string | null
  /** Shown instead of a link for simulated (mock) txs. */
  simulated?: boolean
}

interface Toast extends ToastInput {
  id: number
}

const Ctx = createContext<((t: ToastInput) => void) | null>(null)

let nextId = 1

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])
  const dismiss = useCallback((id: number) => setToasts((ts) => ts.filter((t) => t.id !== id)), [])
  const push = useCallback(
    (t: ToastInput) => {
      const id = nextId++
      setToasts((ts) => [...ts.slice(-3), { ...t, id }])
      setTimeout(() => dismiss(id), t.tone === 'error' ? 9000 : 6500)
    },
    [dismiss],
  )
  const value = useMemo(() => push, [push])
  return (
    <Ctx.Provider value={value}>
      {children}
      <div aria-live="polite" className="pointer-events-none fixed right-4 bottom-4 left-4 z-50 flex flex-col items-end gap-3 sm:left-auto">
        {toasts.map((t) => (
          <div
            key={t.id}
            role={t.tone === 'error' ? 'alert' : 'status'}
            className={`pointer-events-auto w-full max-w-sm animate-line-in border-4 border-ink p-4 font-mono text-sm shadow-[6px_6px_0_#111] ${
              t.tone === 'success' ? 'bg-hazard text-ink' : t.tone === 'error' ? 'bg-alarm text-white' : 'bg-concrete text-ink'
            }`}
          >
            <div className="flex items-start justify-between gap-3">
              <strong className="font-sans text-base font-black">{t.title}</strong>
              <button type="button" onClick={() => dismiss(t.id)} aria-label="Dismiss" className="cursor-pointer border-0 bg-transparent px-1 text-lg leading-none text-current">
                ×
              </button>
            </div>
            {t.body && <p className="m-0 mt-1 leading-snug">{t.body}</p>}
            {t.txUrl ? (
              <a href={t.txUrl} target="_blank" rel="noreferrer" className="mt-2 inline-block font-bold text-current underline">
                View transaction ↗
              </a>
            ) : t.simulated ? (
              <span className="mt-2 inline-block text-xs font-semibold opacity-80">SIMULATED · no devnet tx</span>
            ) : null}
          </div>
        ))}
      </div>
    </Ctx.Provider>
  )
}

export function useToast(): (t: ToastInput) => void {
  const v = useContext(Ctx)
  if (!v) throw new Error('useToast outside ToastProvider')
  return v
}
