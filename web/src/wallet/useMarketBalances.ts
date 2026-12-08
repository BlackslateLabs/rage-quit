import { useEffect, useState } from 'react'
import type { PublicKey } from '@solana/web3.js'
import { getAssociatedTokenAddressSync } from '@solana/spl-token'
import { useRqWallet } from './context'

export interface MarketBalances {
  /** UI units (1.5 = 1.5 tokens). */
  yes: number
  no: number
  /** Raw 6-dp units, what the on-chain programs take. */
  yesRaw: bigint
  noRaw: bigint
}

async function tokenBalance(conn: ReturnType<typeof useRqWallet>['connection'], ata: PublicKey) {
  try {
    const { value } = await conn.getTokenAccountBalance(ata)
    return { ui: Number(value.uiAmount ?? 0), raw: BigInt(value.amount) }
  } catch {
    return { ui: 0, raw: 0n } // no token account yet
  }
}

/** YES / NO balances of the active wallet for one pm-AMM market. Refetches on `refresh()` and wallet change. */
export function useMarketBalances(market: PublicKey | null): MarketBalances | null {
  const { connection, publicKey, readClient, refreshNonce } = useRqWallet()
  const [state, setState] = useState<MarketBalances | null>(null)
  const marketKey = market?.toBase58() ?? null

  useEffect(() => {
    if (!market || !publicKey) {
      setState(null)
      return
    }
    let cancelled = false
    const yesAta = getAssociatedTokenAddressSync(readClient.yesMint(market), publicKey)
    const noAta = getAssociatedTokenAddressSync(readClient.noMint(market), publicKey)
    Promise.all([tokenBalance(connection, yesAta), tokenBalance(connection, noAta)]).then(([y, n]) => {
      if (!cancelled) setState({ yes: y.ui, no: n.ui, yesRaw: y.raw, noRaw: n.raw })
    })
    return () => {
      cancelled = true
    }
    // market is identified by its base58 string
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marketKey, publicKey, connection, readClient, refreshNonce])

  return state
}
