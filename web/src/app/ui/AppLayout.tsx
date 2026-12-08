import type { ReactNode } from 'react'
import { explorerAccount, RAGE_QUIT_PROGRAM_ID } from '@rage-quit/core'
import { Link, usePath } from '../../router'
import { HazardTape, Wrap } from '../../landing/parts'
import { useRageQuit } from '../rq/RageQuitProvider'
import WalletButton from './WalletButton'

const NAV = [
  { href: '/market', label: 'Market' },
  { href: '/underwrite', label: 'Underwrite' },
]

/** Chrome for every app page: header with nav + wallet, mode banner, footer tape. */
export default function AppLayout({ children }: { children: ReactNode }) {
  const path = usePath()
  const { client, demo } = useRageQuit()
  return (
    <div className="flex min-h-screen flex-col bg-pit text-concrete">
      <header>
        {/* Equal 1fr side columns keep the nav centred and still while the wallet button changes width. */}
        <Wrap className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-3 py-4 md:grid-cols-[1fr_auto_1fr]">
          <Link href="/" className="flex items-center gap-3 justify-self-start no-underline">
            <span aria-hidden="true" className="h-[30px] w-[30px] border-2 border-hazard" style={{ background: 'repeating-linear-gradient(-45deg,#FFC400 0 6px,#111 6px 12px)' }} />
            <span className="font-stencil text-[22px] tracking-[1px] text-hazard">RAGE QUIT</span>
          </Link>
          <nav aria-label="App" className="order-3 col-span-2 flex items-center gap-1 justify-self-center md:order-0 md:col-span-1">
            {NAV.map((n) => {
              const on = path.startsWith(n.href)
              return (
                <Link
                  key={n.href}
                  href={n.href}
                  aria-current={on ? 'page' : undefined}
                  className={`px-3.5 py-2 text-[15px] font-bold no-underline ${on ? 'bg-hazard text-ink' : 'text-concrete hover:text-hazard'}`}
                >
                  {n.label}
                </Link>
              )
            })}
          </nav>
          <div className="justify-self-end">
            <WalletButton />
          </div>
        </Wrap>
        <HazardTape height={14} />
        {(client.mode === 'mock' || client.mode === 'chain' || demo.source === 'synthetic') && (
          <div className="border-b-2 border-rust bg-char">
            <Wrap className="flex flex-wrap gap-x-6 gap-y-1 py-2 font-mono text-xs font-semibold text-ash">
              {client.mode === 'chain' && (
                <span>
                  <span className="text-hazard">● LIVE ON DEVNET</span> · rage_quit program{' '}
                  <a href={explorerAccount(RAGE_QUIT_PROGRAM_ID.toBase58())} target="_blank" rel="noreferrer" className="text-concrete underline underline-offset-2">
                    {RAGE_QUIT_PROGRAM_ID.toBase58().slice(0, 4)}…{RAGE_QUIT_PROGRAM_ID.toBase58().slice(-4)} ↗
                  </a>
                  , every action is a real transaction
                </span>
              )}
              {client.mode === 'mock' && <span><span className="text-hazard">● SIMULATED PROGRAM</span> · rage_quit isn't deployed yet, offers and exits run in-browser with the program's exact rules</span>}
              {demo.source === 'synthetic' && <span><span className="text-ember">● SYNTHETIC MARKET</span> · {demo.error ? demo.error : 'no devnet market configured (VITE_DEMO_MARKET)'}</span>}
            </Wrap>
          </div>
        )}
      </header>
      <main className="flex-1">{children}</main>
      <footer className="mt-16">
        <HazardTape reverse height={14} />
        <Wrap className="flex flex-wrap justify-between gap-3 py-5 font-mono text-xs text-ash">
          <span>Solana devnet · built on pm-AMM · unaudited hackathon build</span>
          <a href="https://github.com/BlackslateLabs/rage-quit" target="_blank" rel="noreferrer" className="text-hazard">
            Source on GitHub
          </a>
        </Wrap>
      </footer>
    </div>
  )
}
