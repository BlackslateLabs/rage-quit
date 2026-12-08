// Must run before any Solana code in this chunk (web3.js / anchor use Buffer).
import '../polyfills'
import { lazy, Suspense } from 'react'
import { RqWalletProvider } from '../wallet'
import { Link } from '../router'
import { HazardTape } from '../landing/parts'

// Throwaway plumbing check, only loaded with ?debug in the URL.
const WalletDebug = lazy(() => import('../debug/WalletDebug'))

export default function AppShell({ path }: { path: string }) {
  const debug = new URLSearchParams(window.location.search).has('debug')
  return (
    <RqWalletProvider>
      <div className="min-h-screen bg-pit text-concrete">
        <ComingNext path={path} />
        {debug && (
          <Suspense fallback={null}>
            <WalletDebug />
          </Suspense>
        )}
      </div>
    </RqWalletProvider>
  )
}

// Placeholder until the market page and underwriter dashboard are designed with Suparno.
function ComingNext({ path }: { path: string }) {
  const name = path.startsWith('/underwrite') ? 'Underwriter dashboard' : path.startsWith('/market') ? 'Demo market' : 'Nothing here'
  return (
    <main className="flex min-h-screen flex-col">
      <HazardTape />
      <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-start justify-center gap-6 px-5 py-20 md:px-10">
        <span className="bg-hazard px-3 py-1.5 font-mono text-sm font-bold text-ink">AREA CLOSED · UNDER CONSTRUCTION</span>
        <h1 className="stencil-h2">{name}</h1>
        <p className="text-lg text-ash">This part of the site is being built right now.</p>
        <Link href="/" className="btn-alarm px-5 py-3 font-black">
          Back to the landing
        </Link>
      </div>
      <HazardTape reverse />
    </main>
  )
}
