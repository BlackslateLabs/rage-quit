import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { useRqWallet } from '../../wallet'
import { RAGE_QUIT_PROGRAM_ID } from '@rage-quit/core'
import { ChainRageQuitClient } from './chainClient'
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

type Forced = 'mock' | 'chain' | null

/** VITE_RQ_MODE=mock|chain, or `?mock` / `?chain` in the URL (demos, screenshots), forces a client. */
function forcedMode(): Forced {
  if (typeof window !== 'undefined') {
    const q = new URLSearchParams(window.location.search)
    if (q.has('mock')) return 'mock'
    if (q.has('chain')) return 'chain'
  }
  const env = (import.meta.env.VITE_RQ_MODE as string | undefined)?.trim().toLowerCase()
  return env === 'mock' || env === 'chain' ? env : null
}

/**
 * Owns the rage_quit client. Chain client (the deployed program on devnet) when the demo market is
 * a real devnet market (`demo.source === 'devnet'`, i.e. VITE_DEMO_MARKET) and the program account
 * is executable; otherwise the in-browser mock on the synthetic market. Overrides: VITE_RQ_MODE or
 * `?mock` / `?chain` in the URL.
 */
export function RageQuitProvider({ children }: { children: ReactNode }) {
  const wallet = useRqWallet()
  const walletRef = useRef(wallet)
  walletRef.current = wallet
  const signer = useRef<string | null>(null)
  signer.current = wallet.publicKey?.toBase58() ?? null
  const demo = useDemoMarket()
  const resolved = useRef(false)
  resolved.current = demo.view?.resolved ?? false

  // null = not checked yet (treated as live, so a deployed program never flashes the mock banner).
  const [programLive, setProgramLive] = useState<boolean | null>(null)
  const forced = useMemo(() => forcedMode(), [])
  const { connection } = wallet
  useEffect(() => {
    if (forced) return
    let stop = false
    connection
      .getAccountInfo(RAGE_QUIT_PROGRAM_ID, 'confirmed')
      .then((info) => !stop && setProgramLive(!!info?.executable))
      .catch(() => {})
    return () => {
      stop = true
    }
  }, [connection, forced])

  const useChain = forced ? forced === 'chain' : demo.source === 'devnet' && programLive !== false

  const mock = useMemo(
    () => new MockRageQuitClient({ getSigner: () => signer.current, isResolved: () => resolved.current }),
    [],
  )
  const chain = useMemo(() => new ChainRageQuitClient({ getWallet: () => walletRef.current }), [])
  const client: RageQuitClient = useChain ? chain : mock

  const [version, setVersion] = useState(0)
  useEffect(() => {
    setVersion((v) => v + 1)
    return client.subscribe(() => setVersion((v) => v + 1))
  }, [client])

  const market = demo.view?.pda.toBase58()
  const endTs = demo.view?.endTs
  useEffect(() => {
    if (!useChain && market && endTs) {
      mock.seedDemo(market, endTs)
      setVersion((v) => v + 1)
    }
  }, [mock, useChain, market, endTs])

  const value = useMemo(() => ({ client, version, demo }), [client, version, demo])
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>
}

export function useRageQuit(): RqContext {
  const v = useContext(Ctx)
  if (!v) throw new Error('useRageQuit outside RageQuitProvider')
  return v
}
