import { useEffect, useMemo, useState } from 'react'
import { PublicKey } from '@solana/web3.js'
import { fetchMarketView, syntheticMarketView, viewAt, type MarketView } from '@rage-quit/core'
import { useRqWallet } from '../../wallet'

export interface DemoMarket {
  /** Snapshot recomputed for `now` every second (reserves accrued, L_eff, price). null while loading. */
  view: MarketView | null
  /** 'devnet' = real pm-AMM market from VITE_DEMO_MARKET; 'synthetic' = local stand-in (no market configured or fetch failed). */
  source: 'devnet' | 'synthetic'
  error: string | null
  /** unix seconds the view is for */
  now: number
}

const ENV_MARKET = (import.meta.env.VITE_DEMO_MARKET as string | undefined)?.trim() || null
const REFETCH_MS = 5000
const nowSec = () => Math.floor(Date.now() / 1000)

// Stand-in when no devnet market is configured: 1 h market, 15 min left on first load, 79% YES,
// L0 sized so the pool is roughly the $500 demo pool from the progress log. Fixed for the page's life.
const SYNTH_LOAD = nowSec()
const synthetic = () =>
  syntheticMarketView({
    name: 'Synthetic demo: will SOL close above $250?',
    lZero: 20_000_000,
    priceYes: 0.79,
    startTs: SYNTH_LOAD - 2700,
    endTs: SYNTH_LOAD + 900,
    nowSec: nowSec(),
    pda: new PublicKey('11111111111111111111111111111112'),
  })

export function useDemoMarket(): DemoMarket {
  const { readClient } = useRqWallet()
  const [base, setBase] = useState<MarketView | null>(() => (ENV_MARKET ? null : synthetic()))
  const [error, setError] = useState<string | null>(null)
  const [source, setSource] = useState<'devnet' | 'synthetic'>(ENV_MARKET ? 'devnet' : 'synthetic')
  const [now, setNow] = useState(nowSec())

  useEffect(() => {
    const id = setInterval(() => setNow(nowSec()), 1000)
    return () => clearInterval(id)
  }, [])

  useEffect(() => {
    if (!ENV_MARKET) return
    let stop = false
    let hadDevnet = false
    let failures = 0
    let pda: PublicKey
    try {
      pda = new PublicKey(ENV_MARKET)
    } catch {
      setError(`VITE_DEMO_MARKET is not a valid address: ${ENV_MARKET}`)
      setSource('synthetic')
      setBase(synthetic())
      return
    }
    const load = async () => {
      try {
        const v = await fetchMarketView(readClient, pda)
        if (stop) return
        if (!v) throw new Error(`market ${ENV_MARKET} not found on devnet`)
        hadDevnet = true
        failures = 0
        setBase(v)
        setSource('devnet')
        setError(null)
      } catch (e) {
        if (stop) return
        failures += 1
        setError(e instanceof Error ? e.message : String(e))
        // Keep showing the last good devnet snapshot through a transient RPC error. Before the first
        // good read, a public-RPC 429 must not flip the app to the synthetic market (and the mock
        // client): retry, and only give up when the market is missing or the RPC keeps failing.
        const missing = e instanceof Error && /not found on devnet/.test(e.message)
        if (!hadDevnet && (missing || failures >= 8)) {
          setBase(synthetic())
          setSource('synthetic')
        }
      }
    }
    void load()
    const id = setInterval(load, REFETCH_MS)
    return () => {
      stop = true
      clearInterval(id)
    }
  }, [readClient])

  const view = useMemo(() => (base ? viewAt(base, now) : null), [base, now])
  return useMemo(() => ({ view, source, error, now }), [view, source, error, now])
}
