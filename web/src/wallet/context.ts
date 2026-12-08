import { createContext, useContext } from 'react'
import type { AnchorProvider } from '@anchor-lang/core'
import type { Connection, PublicKey } from '@solana/web3.js'
import type { PmAmmClient } from '@pm-amm/sdk'
import type { Balances, FundResult } from './burner/burner'

/** 'burner' = local keypair in localStorage (no popups). 'adapter' = Phantom / Solflare. */
export type WalletKind = 'burner' | 'adapter'

export type AdapterName = 'Phantom' | 'Solflare'

export type RqStatus =
  | 'loading' // burner: reading localStorage
  | 'funding' // burner: asking the faucet / reading balances
  | 'connecting' // adapter: connect() in flight
  | 'ready' // publicKey + provider + client are usable
  | 'disconnected' // adapter kind selected but not connected
  | 'error' // see `error`

export interface RqWallet {
  kind: WalletKind
  status: RqStatus
  error: string | null
  /** Stable identity (only changes when the wallet actually changes). null until ready. */
  publicKey: PublicKey | null
  /** The one shared Connection (devnet, RPC from VITE_RPC_URL or core's DEVNET_RPC). */
  connection: Connection
  /**
   * Signing AnchorProvider, for both kinds. Burner: signs with the local keypair, no popups.
   * Adapter: wallet's signTransaction / signAllTransactions (popup per tx). null until ready.
   * The future rage_quit client should be built on this: `new Program(idl, provider)`.
   */
  provider: AnchorProvider | null
  /** Signing pm-AMM client (`PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, COLLATERAL_MINT)`). null until ready. */
  client: PmAmmClient | null
  /** Read-only pm-AMM client: always available, even with no wallet. */
  readClient: PmAmmClient
  /** SOL and mUSDC in UI units (1.5 = 1.5 USDC). null until first read. */
  balances: Balances | null
  /** Bumps on every refresh(); per-market balance hooks depend on it. */
  refreshNonce: number
  /** Re-read balances (call after every tx). */
  refresh: () => Promise<void>
  /** Back to the burner (does NOT disconnect the adapter, so switching back is popup-free). */
  switchToBurner: () => void
  /** Select + connect Phantom / Solflare and make it the active wallet. Errors land in `error`. */
  connectAdapter: (name?: AdapterName) => Promise<void>
  /** Disconnect the adapter wallet (if any) and fall back to the burner. No-op for the burner (see burner.reset). */
  disconnect: () => Promise<void>
  /** Ask the configured faucet (pm-AMM: 1000 mUSDC + a little SOL, 1 claim/hour/wallet; or our own /api/faucet) for the active wallet. */
  fund: () => Promise<FundResult>
  /** Which adapter wallets exist and whether the extension is detected. */
  adapters: { name: AdapterName; installed: boolean }[]
  /** Burner key management (DEVNET ONLY: the secret lives in localStorage). */
  burner: {
    publicKey: PublicKey | null
    exportKey: () => string | null
    importKey: (secretBase58: string) => void
    /** Drop this burner, make a new one and fund it. */
    reset: () => void
  }
}

export const RqWalletContext = createContext<RqWallet | null>(null)

export function useRqWallet(): RqWallet {
  const ctx = useContext(RqWalletContext)
  if (!ctx) throw new Error('useRqWallet must be used inside <RqWalletProvider>')
  return ctx
}
