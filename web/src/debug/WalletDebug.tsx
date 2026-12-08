// THROWAWAY, unstyled. Proves the wallet plumbing works; shown only with ?debug in the URL. Not the real UI.
import { useState } from 'react'
import { PublicKey } from '@solana/web3.js'
import { explorerAccount } from '@rage-quit/core'
import { useMarketBalances, useRqWallet } from '../wallet'

export default function WalletDebug() {
  const w = useRqWallet()
  const [marketInput, setMarketInput] = useState('')
  let market: PublicKey | null = null
  try {
    market = marketInput ? new PublicKey(marketInput.trim()) : null
  } catch {
    market = null
  }
  const mb = useMarketBalances(market)
  const [log, setLog] = useState<string[]>([])
  const note = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()} ${s}`, ...l].slice(0, 20))

  async function countMarkets() {
    note('fetching markets...')
    try {
      const all = await w.readClient.fetchAllMarkets(443)
      const now = Math.floor(Date.now() / 1000)
      const active = all.filter((m) => !m.account.resolved && Number(m.account.endTs) > now)
      note(`markets: ${all.length} total, ${active.length} active (unresolved, not expired)`)
    } catch (e) {
      note(`fetchAllMarkets failed: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  return (
    <pre style={{ margin: 8, padding: 8, border: '1px solid gray', fontSize: 12, whiteSpace: 'pre-wrap' }}>
      <b>WalletDebug (?debug)</b>
      {'\n'}kind: {w.kind}
      {'\n'}status: {w.status}
      {w.error ? `\nerror: ${w.error}` : ''}
      {'\n'}publicKey: {w.publicKey?.toBase58() ?? '-'}
      {w.publicKey && (
        <>
          {' '}
          <a href={explorerAccount(w.publicKey.toBase58())} target="_blank" rel="noreferrer">
            explorer
          </a>
        </>
      )}
      {'\n'}SOL: {w.balances?.sol ?? '-'}
      {'\n'}mUSDC: {w.balances?.usdc ?? '-'}
      {'\n'}provider: {w.provider ? 'yes' : 'no'}, client: {w.client ? 'yes' : 'no'}
      {'\n'}adapters: {w.adapters.map((a) => `${a.name}${a.installed ? '' : ' (not installed)'}`).join(', ')}
      {'\n'}
      <button onClick={() => void w.refresh()}>refresh</button>{' '}
      <button onClick={w.switchToBurner}>use burner</button>{' '}
      <button onClick={() => void w.connectAdapter('Phantom')}>connect Phantom</button>{' '}
      <button onClick={() => void w.connectAdapter('Solflare')}>connect Solflare</button>{' '}
      <button onClick={() => void w.disconnect()}>disconnect</button>{' '}
      <button onClick={() => void w.fund().then((r) => note(`faucet: ${JSON.stringify(r)}`))}>faucet</button>{' '}
      <button onClick={() => void countMarkets()}>count active markets</button>
      {'\n'}market (optional, for YES/NO):{' '}
      <input size={48} value={marketInput} onChange={(e) => setMarketInput(e.target.value)} />
      {market ? `\nYES: ${mb?.yes ?? '-'}  NO: ${mb?.no ?? '-'}` : marketInput ? '\n(invalid pubkey)' : ''}
      {log.length ? '\n\n' + log.join('\n') : ''}
    </pre>
  )
}
