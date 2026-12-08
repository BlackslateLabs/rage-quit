import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { AnchorProvider, type Wallet } from '@anchor-lang/core'
import { PmAmmClient } from '@pm-amm/sdk'
import {
  ConnectionProvider,
  WalletProvider,
  useAnchorWallet,
  useConnection,
  useWallet,
} from '@solana/wallet-adapter-react'
import { WalletReadyState, type WalletName } from '@solana/wallet-adapter-base'
import { PhantomWalletAdapter, SolflareWalletAdapter } from '@solana/wallet-adapter-wallets'
import { DEVNET_USDC_MINT, PM_AMM_PROGRAM_ID } from '@rage-quit/core'
import { fundBurner, getBalances, type Balances } from './burner/burner'
import { useBurnerWallet } from './burner/useBurnerWallet'
import { COMMITMENT, RPC_URL } from './config'
import {
  RqWalletContext,
  type AdapterName,
  type RqStatus,
  type RqWallet,
  type WalletKind,
} from './context'

const errMsg = (e: unknown) => (e instanceof Error ? e.message || e.name : String(e))

/** ConnectionProvider (devnet) + wallet-adapter (Phantom, Solflare) + our unified wallet context. */
export function RqWalletProvider({ children }: { children: ReactNode }) {
  const [adapterError, setAdapterError] = useState<string | null>(null)
  const wallets = useMemo(() => [new PhantomWalletAdapter(), new SolflareWalletAdapter()], [])
  return (
    <ConnectionProvider endpoint={RPC_URL} config={{ commitment: COMMITMENT }}>
      <WalletProvider wallets={wallets} autoConnect={false} onError={(e) => setAdapterError(errMsg(e))}>
        <Inner adapterError={adapterError} setAdapterError={setAdapterError}>
          {children}
        </Inner>
      </WalletProvider>
    </ConnectionProvider>
  )
}

function Inner({
  children,
  adapterError,
  setAdapterError,
}: {
  children: ReactNode
  adapterError: string | null
  setAdapterError: (e: string | null) => void
}) {
  const { connection } = useConnection()
  const adapter = useWallet()
  const anchorWallet = useAnchorWallet()
  const burner = useBurnerWallet({ connection })

  // Default to the burner: judges get a funded wallet with nothing installed.
  const [kind, setKind] = useState<WalletKind>('burner')
  const [pendingConnect, setPendingConnect] = useState<WalletName | null>(null)

  // ---- identity -----------------------------------------------------------
  const adapterKey = adapter.connected ? (adapter.publicKey?.toBase58() ?? null) : null
  const burnerKey = burner.publicKey?.toBase58() ?? null
  const activeKey = kind === 'burner' ? burnerKey : adapterKey
  // Memoize on the base58 string so consumers get a referentially stable PublicKey.
  const publicKey = useMemo(
    () => (kind === 'burner' ? burner.publicKey : adapter.publicKey),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [activeKey],
  )

  // ---- provider + clients -------------------------------------------------
  const readClient = useMemo(
    () => PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, DEVNET_USDC_MINT),
    [connection],
  )
  const adapterProvider = useMemo(
    () =>
      anchorWallet
        ? new AnchorProvider(connection, anchorWallet as unknown as Wallet, {
            commitment: COMMITMENT,
            preflightCommitment: COMMITMENT,
          })
        : null,
    [connection, anchorWallet],
  )
  const adapterClient = useMemo(
    () =>
      adapterProvider
        ? PmAmmClient.fromProvider(adapterProvider, PM_AMM_PROGRAM_ID, DEVNET_USDC_MINT)
        : null,
    [adapterProvider],
  )
  const burnerClient = burner.client
  const burnerProvider = useMemo(() => burnerClient?.requireProvider() ?? null, [burnerClient])

  const provider = kind === 'burner' ? burnerProvider : adapterProvider
  const client = kind === 'burner' ? burnerClient : adapterClient

  // ---- adapter connect flow ------------------------------------------------
  const { select, connect, disconnect: adapterDisconnect } = adapter
  const selectedName = adapter.wallet?.adapter.name
  useEffect(() => {
    if (!pendingConnect || selectedName !== pendingConnect) return
    if (adapter.connected) {
      setPendingConnect(null)
    } else if (!adapter.connecting) {
      setPendingConnect(null)
      connect().catch((e) => setAdapterError(errMsg(e)))
    }
  }, [pendingConnect, selectedName, adapter.connected, adapter.connecting, connect, setAdapterError])

  const connectAdapter = useCallback(
    async (name?: AdapterName) => {
      const target = (name ?? selectedName ?? 'Phantom') as WalletName
      setAdapterError(null)
      setKind('adapter')
      select(target)
      setPendingConnect(target)
    },
    [select, selectedName, setAdapterError],
  )
  const switchToBurner = useCallback(() => {
    setPendingConnect(null)
    setKind('burner')
  }, [])
  const disconnect = useCallback(async () => {
    setPendingConnect(null)
    setKind('burner')
    if (adapter.connected) await adapterDisconnect().catch((e) => setAdapterError(errMsg(e)))
  }, [adapter.connected, adapterDisconnect, setAdapterError])

  // ---- balances -------------------------------------------------------------
  const [balances, setBalances] = useState<Balances | null>(null)
  const [balanceError, setBalanceError] = useState<string | null>(null)
  const [refreshNonce, setRefreshNonce] = useState(0)

  const readBalances = useCallback(async () => {
    if (!publicKey) return null
    return getBalances(connection, publicKey)
  }, [connection, publicKey])

  // Initial read, on wallet change, and when the burner finishes funding.
  const burnerStatus = burner.status
  useEffect(() => {
    let cancelled = false
    setBalances(null)
    readBalances()
      .then((b) => {
        if (cancelled) return
        setBalances(b)
        setBalanceError(null)
      })
      .catch((e) => !cancelled && setBalanceError(`balances: ${errMsg(e)}`))
    return () => {
      cancelled = true
    }
  }, [readBalances, burnerStatus])

  const refresh = useCallback(async () => {
    try {
      setBalances(await readBalances())
      setBalanceError(null)
    } catch (e) {
      setBalanceError(`balances: ${errMsg(e)}`)
    }
    setRefreshNonce((n) => n + 1)
  }, [readBalances])

  const fund = useCallback(async () => {
    if (!publicKey) return { funded: false, reason: 'no wallet connected' } as const
    const res = await fundBurner(connection, publicKey)
    await refresh()
    return res
  }, [connection, publicKey, refresh])

  // ---- status ---------------------------------------------------------------
  let status: RqStatus
  let error: string | null
  if (kind === 'burner') {
    status = burner.status
    error = burner.error ?? balanceError
  } else {
    status = adapter.connecting || pendingConnect ? 'connecting' : adapter.connected ? 'ready' : 'disconnected'
    error = adapterError ?? balanceError
    if (adapterError && !adapter.connected) status = 'error'
  }

  const adapters = useMemo(
    () =>
      adapter.wallets
        .filter((w) => w.adapter.name === 'Phantom' || w.adapter.name === 'Solflare')
        .map((w) => ({
          name: w.adapter.name as AdapterName,
          installed:
            w.readyState === WalletReadyState.Installed || w.readyState === WalletReadyState.Loadable,
        })),
    [adapter.wallets],
  )

  const { exportKey, importKey, reset } = burner
  const value: RqWallet = useMemo(
    () => ({
      kind,
      status,
      error,
      publicKey,
      connection,
      provider,
      client,
      readClient,
      balances,
      refreshNonce,
      refresh,
      switchToBurner,
      connectAdapter,
      disconnect,
      fund,
      adapters,
      burner: { publicKey: burner.publicKey, exportKey, importKey, reset },
    }),
    // exportKey/importKey/reset are fresh closures each render but only close over a stable storageKey/setKeypair.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [kind, status, error, publicKey, connection, provider, client, readClient, balances, refreshNonce,
      refresh, switchToBurner, connectAdapter, disconnect, fund, adapters, burner.publicKey],
  )

  return <RqWalletContext.Provider value={value}>{children}</RqWalletContext.Provider>
}
