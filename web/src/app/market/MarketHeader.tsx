import type { MarketView } from '@rage-quit/core'
import { Tag } from '../../landing/parts'
import { fmtCountdown, shortAddr } from '../ui/units'

const cents = (p: number) => `${Math.round(p * 100)}¢`

export default function MarketHeader({ view, source }: { view: MarketView; source: 'devnet' | 'synthetic' }) {
  const secs = view.secondsLeft
  const state = view.resolved ? 'resolved' : secs <= 0 ? 'ended' : 'live'
  const urgent = state === 'live' && secs < 60
  const yes = Math.round(view.priceYes * 100)
  const pda = view.pda.toBase58()

  return (
    <header className="flex flex-wrap items-stretch justify-between gap-x-10 gap-y-6">
      <div className="flex min-w-0 flex-[1_1_420px] flex-col gap-4">
        <div className="flex flex-wrap items-center gap-3">
          {source === 'devnet' ? (
            <Tag tone="hazard">● DEVNET MARKET</Tag>
          ) : (
            <Tag tone="ink" className="border-2 border-ember !text-ember">● SYNTHETIC MARKET</Tag>
          )}
          {source === 'devnet' ? (
            <a
              href={`https://solscan.io/account/${pda}?cluster=devnet`}
              target="_blank"
              rel="noreferrer"
              className="font-mono text-xs font-semibold text-ash underline decoration-rust underline-offset-4 hover:text-hazard"
            >
              pm-AMM {shortAddr(pda)} ↗
            </a>
          ) : (
            <span className="font-mono text-xs font-semibold text-dust">local stand-in, not a real pm-AMM account</span>
          )}
        </div>
        <h1 className="m-0 font-stencil text-[clamp(30px,4.6vw,60px)] font-normal leading-[1] text-concrete">{view.name || 'Untitled market'}</h1>

        <div className="flex max-w-[520px] flex-col gap-2 font-mono" aria-label={`YES ${yes} cents, NO ${100 - yes} cents`} role="group">
          <div className="flex items-end justify-between gap-4">
            <span className="flex flex-col">
              <span className="text-[12px] font-semibold text-ash">YES</span>
              <span className="text-[44px] font-bold leading-none text-hazard tabular-nums">{cents(view.priceYes)}</span>
            </span>
            <span className="flex flex-col items-end">
              <span className="text-[12px] font-semibold text-ash">NO</span>
              <span className="text-[44px] font-bold leading-none text-concrete tabular-nums">{cents(view.priceNo)}</span>
            </span>
          </div>
          <div aria-hidden="true" className="flex h-3.5 border-2 border-ink bg-soot">
            <div className="bg-hazard" style={{ width: `${yes}%` }} />
          </div>
          <span className="text-[12px] text-dust">pm-AMM mid price. Depth L_eff = L₀ × √(time left): {Math.round(view.lEff).toLocaleString('en-US')}</span>
        </div>
      </div>

      <div
        role="timer"
        aria-label={state === 'live' ? `${fmtCountdown(secs)} until the market ends` : state === 'resolved' ? 'Market resolved' : 'Market ended'}
        className={`flex min-w-[min(100%,300px)] flex-[0_1_380px] flex-col justify-between gap-3 border-4 border-ink p-5 font-mono shadow-[8px_8px_0_#3a332c] ${
          state === 'resolved' ? 'bg-concrete text-ink' : urgent || state === 'ended' ? 'bg-alarm text-white' : 'bg-hazard text-ink'
        }`}
      >
        <span className="flex items-center gap-2 text-[13px] font-bold tracking-[1.5px]">
          <span
            aria-hidden="true"
            className={`h-3 w-3 rounded-full border-2 border-ink ${state === 'live' ? 'animate-blink bg-alarm' : 'bg-ink'}`}
          />
          {state === 'live' ? 'TIME TO EXPIRY' : state === 'resolved' ? 'RESOLVED' : 'MARKET ENDED'}
        </span>
        <span className="text-[clamp(46px,12vw,72px)] md:text-[clamp(44px,5vw,72px)] font-bold leading-none tabular-nums">
          {state === 'resolved' ? (view.winningSide ? `${view.winningSide.toUpperCase()} WON` : 'DONE') : `T−${fmtCountdown(secs)}`}
        </span>
        <span className="text-[12px] font-semibold leading-snug">
          {state === 'live'
            ? urgent
              ? 'LAST MINUTE: THE POOL IS ALMOST EMPTY'
              : 'pm-AMM depth shrinks with √(time left)'
            : state === 'resolved'
              ? 'Rights can no longer be exercised. Redeem tokens on pm-AMM.'
              : 'Swaps are closed, waiting for the market to resolve.'}
        </span>
      </div>
    </header>
  )
}
