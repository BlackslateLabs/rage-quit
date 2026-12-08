import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRqWallet } from '../../wallet'
import { FAUCET_NAME } from '../../wallet/config'
import { useToast } from './toast'
import { shortAddr } from './units'

/** Header wallet control: burner by default (no install), Phantom/Solflare optional. */
export default function WalletButton() {
  const w = useRqWallet()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const box = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false)
    }
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', esc)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', esc)
    }
  }, [open])

  const addr = w.publicKey?.toBase58() ?? null
  const label =
    addr && w.status !== 'connecting' ? shortAddr(addr) : w.status === 'connecting' ? 'Connecting…' : w.status === 'funding' ? 'Funding…' : w.status === 'loading' ? 'Loading…' : 'Connect'

  async function fund() {
    const r = await w.fund()
    if (r.funded) toast({ tone: 'success', title: 'Wallet funded', body: `+${r.usdc} mUSDC, +${r.sol} SOL from the ${FAUCET_NAME}` })
    else toast({ tone: 'error', title: 'Faucet said no', body: r.reason + (r.retryAfterSecs ? ` (retry in ${Math.ceil(r.retryAfterSecs / 60)} min)` : '') })
    await w.refresh()
  }

  return (
    <div ref={box} className="relative">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex min-h-11 cursor-pointer items-center gap-2.5 border-2 border-hazard bg-char px-3.5 font-mono text-sm font-bold tabular-nums text-concrete hover:bg-soot"
      >
        <span aria-hidden="true" className={`h-2.5 w-2.5 rounded-full ${w.status === 'ready' ? 'bg-[#3BD16F]' : w.status === 'error' ? 'bg-alarm' : 'bg-hazard'}`} />
        {label}
        {w.balances && <span className="text-hazard">${w.balances.usdc.toFixed(2)}</span>}
      </button>
      {open && (
        <div role="menu" className="absolute right-0 z-40 mt-2 flex w-72 flex-col gap-3 border-4 border-ink bg-concrete p-4 font-mono text-sm text-ink shadow-[6px_6px_0_#FFC400]">
          <div className="flex justify-between font-bold">
            <span>{w.kind === 'burner' ? 'BURNER WALLET' : 'BROWSER WALLET'}</span>
            <span className="text-exit">DEVNET</span>
          </div>
          {addr && (
            <button
              type="button"
              onClick={() => void navigator.clipboard.writeText(addr).then(() => toast({ tone: 'info', title: 'Address copied' }))}
              className="cursor-pointer break-all border-2 border-ink bg-white p-2 text-left text-xs"
              title="Copy address"
            >
              {addr}
            </button>
          )}
          {w.balances && (
            <div className="flex justify-between">
              <span>{w.balances.sol.toFixed(3)} SOL</span>
              <span className="font-bold">{w.balances.usdc.toFixed(2)} mUSDC</span>
            </div>
          )}
          {w.error && <p className="m-0 bg-alarm p-2 text-xs text-white">{w.error}</p>}
          <MenuButton onClick={() => void fund()} disabled={w.status !== 'ready'}>
            Get test funds (faucet)
          </MenuButton>
          {w.kind === 'burner' ? (
            w.adapters.map((a) => (
              <MenuButton key={a.name} onClick={() => void w.connectAdapter(a.name)}>
                Use {a.name}
                {a.installed ? '' : ' (not installed)'}
              </MenuButton>
            ))
          ) : (
            <>
              <MenuButton onClick={w.switchToBurner}>Switch to burner wallet</MenuButton>
              <MenuButton onClick={() => void w.disconnect()}>Disconnect</MenuButton>
            </>
          )}
          <p className="m-0 text-xs leading-snug text-[#555]">
            The burner wallet lives in this browser (devnet only). No install, no popups.
          </p>
        </div>
      )}
    </div>
  )
}

function MenuButton({ children, onClick, disabled }: { children: ReactNode; onClick: () => void; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      disabled={disabled}
      className="min-h-10 cursor-pointer border-2 border-ink bg-hazard px-3 text-left font-bold text-ink hover:bg-hazard-light disabled:cursor-not-allowed disabled:opacity-50"
    >
      {children}
    </button>
  )
}
