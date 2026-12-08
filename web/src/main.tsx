import './polyfills'
import { StrictMode, lazy, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { RqWalletProvider } from './wallet'

// Throwaway plumbing check, only loaded with ?debug in the URL.
const WalletDebug = lazy(() => import('./debug/WalletDebug'))
const debug = new URLSearchParams(window.location.search).has('debug')

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <RqWalletProvider>
      <App />
      {debug && (
        <Suspense fallback={null}>
          <WalletDebug />
        </Suspense>
      )}
    </RqWalletProvider>
  </StrictMode>,
)
