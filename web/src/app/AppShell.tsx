// Must run before any Solana code in this chunk (web3.js / anchor use Buffer).
import '../polyfills'
import { lazy, Suspense } from 'react'
import { RqWalletProvider } from '../wallet'
import { Link } from '../router'
import { RageQuitProvider } from './rq/RageQuitProvider'
import AppLayout from './ui/AppLayout'
import { ToastProvider } from './ui/toast'
import MarketPage from './market/MarketPage'
import UnderwritePage from './underwrite/UnderwritePage'

// Throwaway plumbing check, only loaded with ?debug in the URL.
const WalletDebug = lazy(() => import('../debug/WalletDebug'))

export default function AppShell({ path }: { path: string }) {
  const debug = new URLSearchParams(window.location.search).has('debug')
  return (
    <RqWalletProvider>
      <ToastProvider>
        <RageQuitProvider>
          <AppLayout>
            {path.startsWith('/market') ? <MarketPage /> : path.startsWith('/underwrite') ? <UnderwritePage /> : <NotFound />}
            {debug && (
              <Suspense fallback={null}>
                <WalletDebug />
              </Suspense>
            )}
          </AppLayout>
        </RageQuitProvider>
      </ToastProvider>
    </RqWalletProvider>
  )
}

function NotFound() {
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-start gap-6 px-5 py-24 md:px-10">
      <span className="bg-hazard px-3 py-1.5 font-mono text-sm font-bold text-ink">AREA CLOSED</span>
      <h1 className="stencil-h2">Nothing here.</h1>
      <Link href="/market" className="btn-alarm px-5 py-3 font-black">
        Go to the demo market
      </Link>
    </div>
  )
}
