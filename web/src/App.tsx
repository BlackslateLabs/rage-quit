import { lazy, Suspense } from 'react'
import { usePath } from './router'
import Landing from './landing/Landing'

// Everything past the landing needs the wallet + Solana stack; load it only when someone goes there.
const AppShell = lazy(() => import('./app/AppShell'))

export default function App() {
  const path = usePath()
  if (path === '/' || path === '') return <Landing />
  return (
    <Suspense fallback={<Loading />}>
      <AppShell path={path} />
    </Suspense>
  )
}

function Loading() {
  return (
    <div className="grid min-h-screen place-items-center bg-pit font-mono text-sm font-semibold text-ash">
      OPENING THE VAT…
    </div>
  )
}
