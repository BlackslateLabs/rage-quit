import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRqWallet } from '../../wallet'
import { MockRageQuitClient } from './mockClient'
import type { RageQuitClient } from './types'
import { useDemoMarket, type DemoMarket } from './useDemoMarket'

interface RqContext {
  client: RageQuitClient
  /** Bumps after every rage_quit state change: put it in effect deps to re-read offers. */
  version: number
  /** The market the app is about (VITE_DEMO_MARKET on devnet, else a synthetic one). */
  demo: DemoMarket
}

const Ctx = createContext<RqContext | null>(null)

/**
 * Owns the rage_quit client. Today that is always the mock (program not deployed yet);
 * when idls/rage_quit.json lands, construct the Anchor client here instead and nothing
 * else changes.
 */
export function RageQuitProvider({ children }: { children: ReactNode }) {
  const wallet = useRqWallet()
  const signer = useRef<string | null>(null)
  signer.current = wallet.publicKey?.toBase58() ?? null
  const demo = useDemoMarket()
  const resolved = useRef(false)
  resolved.current = demo.view?.resolved ?? false

  const client = useMemo(
    () => new MockRageQuitClient({ getSigner: () => signer.current, isResolved: () => resolved.current }),
    [],
  )
  const [version, setVersion] = useState(0)
  useEffect(() => client.subscribe(() => setVersion((v) => v + 1)), [client])

  const market = demo.view?.pda.toBase58()
  const endTs = demo.view?.endTs
  useEffect(() => {
    if (market && endTs) {
      client.seedDemo(market, endTs)
      setVersion((v) => v + 1)
    }
  }, [client, market, endTs])

  const value = useMemo(() => ({ client, version, demo }), [client, version, demo])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useRageQuit(): RqContext {
  const v = useContext(Ctx)
  if (!v) throw new Error('useRageQuit outside RageQuitProvider')
  return v
}
