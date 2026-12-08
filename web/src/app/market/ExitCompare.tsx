import type { ExitComparison, MarketView } from '@rage-quit/core'
import type { OfferView, Side } from '../rq/types'
import { premiumCost } from '@rage-quit/core'
import { fmtCents, fmtCountdown, fmtTokens, fmtUsd } from '../ui/units'
import { Panel, Row } from './ui'

interface Props {
  view: MarketView
  now: number
  side: Side
  amountRaw: bigint | null
  cmp: ExitComparison | null
  offer: OfferView | null
  source: 'devnet' | 'synthetic'
}

const pct = (n: number) => `${n.toFixed(1)}%`

export default function ExitCompare({ view, now, side, amountRaw, cmp, offer, source }: Props) {
  const strike = offer ? (side === 'yes' ? offer.kYes : offer.kNo) : null
  const premium = offer ? (side === 'yes' ? offer.premiumYes : offer.premiumNo) : null
  const offerLive = !!offer && now < offer.expiryTs && !view.resolved
  const closed = view.resolved || view.secondsLeft <= 0
  const amm = cmp?.amm
  const wins = !!cmp && strike !== null && offerLive && cmp.rageQuitWins
  const cost = amountRaw && premium !== null ? premiumCost(amountRaw, premium) : null

  let verdict: string
  let sub: string | null = null
  if (!amountRaw || !cmp) verdict = 'ENTER AN AMOUNT TO COMPARE'
  else if (closed) verdict = view.resolved ? 'MARKET RESOLVED: NOTHING TO SELL INTO' : 'MARKET ENDED: THE POOL IS CLOSED'
  else if (!offer) verdict = 'NO RAGE QUIT OFFER YET. THE AMM IS YOUR ONLY EXIT.'
  else if (!offerLive) verdict = 'THAT OFFER HAS EXPIRED. NO FLOOR ANY MORE.'
  else if (wins) {
    verdict = `RAGE QUIT PAYS ${fmtUsd(cmp.advantageRaw)} MORE${cmp.advantagePct !== null ? ` (+${cmp.advantagePct.toFixed(0)}%)` : ''}`
    sub = cost !== null ? `Even after the ${fmtUsd(cost)} premium you'd be ${fmtUsd(cmp.advantageRaw - cost)} ahead.` : null
  } else {
    verdict = 'AMM STILL PAYS MORE. SELL THERE.'
    sub = 'The floor is insurance: the pool thins out as expiry nears.'
  }
  // Announced politely, but only when the *state* flips, not for every changing dollar.
  const state = !amountRaw || !cmp ? 'no amount' : closed ? 'closed' : !offer ? 'no offer' : !offerLive ? 'offer expired' : wins ? 'Rage Quit pays more than the AMM' : 'the AMM pays more than Rage Quit'

  return (
    <Panel id="compare-h" label="2 · SELL ON THE AMM, OR RAGE QUIT?" aside={`recomputed every second · ${fmtTokens(amountRaw ?? 0n)} ${side.toUpperCase()}`}>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="flex min-w-0 flex-col gap-1 border-2 border-rust bg-pit p-4">
          <span className="font-mono text-[12px] font-bold tracking-[1px] text-ash">SELL ON THE AMM NOW</span>
          <span className="font-mono text-[clamp(38px,6vw,56px)] font-bold leading-none text-ember tabular-nums">
            {amm?.tradable ? fmtUsd(amm.usdcOutRaw) : '$0.00'}
          </span>
          <span className={`font-mono text-[15px] font-bold tabular-nums ${amm?.tradable && amm.slippagePct > 5 ? 'text-alarm' : 'text-ash'}`}>
            {amm?.tradable ? `−${pct(amm.slippagePct)} slippage vs mid` : closed ? 'pool closed' : '—'}
          </span>
          <div className="mt-3">
            <Row label="Mid-price value" value={amm?.tradable ? fmtUsd(amm.midValueRaw) : '—'} hint="amount × current pool price" />
            <Row label="Price impact" value={amm?.tradable ? `−${pct(amm.priceImpactPct)}` : '—'} hint="what your own trade does to the curve" />
            <Row label="pm-AMM fee (2%)" value={amm?.tradable ? `−${fmtUsd(amm.feeRaw)}` : '—'} hint="skimmed off the output" />
          </div>
        </div>

        <div className="flex min-w-0 flex-col gap-1 border-[3px] border-hazard bg-pit p-4 shadow-[5px_5px_0_#FFC400]">
          <span className="font-mono text-[12px] font-bold tracking-[1px] text-hazard">RAGE QUIT FLOOR · GUARANTEED</span>
          <span className="font-mono text-[clamp(38px,6vw,56px)] font-bold leading-none text-hazard tabular-nums">
            {cmp && strike !== null ? fmtUsd(cmp.floorRaw) : '—'}
          </span>
          <span className="font-mono text-[15px] font-bold text-ash">
            {strike !== null ? `${fmtCents(strike)} per token, paid from escrow` : 'no offer on this market yet'}
          </span>
          <div className="mt-3">
            <Row label="Right costs upfront" value={cost !== null && premium !== null ? `${fmtUsd(cost)} (${fmtCents(premium)}/token)` : '—'} hint="premium, paid to the underwriter when you buy" />
            <Row label="Floor minus premium" value={cmp && cost !== null ? fmtUsd(cmp.floorRaw - cost) : '—'} />
            <Row
              label="Backed by escrow"
              value={offer ? `${fmtUsd(offer.escrowUsdc, 0)} USDC` : '—'}
              hint="cash in the offer's escrow, not pool liquidity"
            />
            <Row label="Good until" value={offer ? (offerLive ? `T−${fmtCountdown(offer.expiryTs - now)}` : 'expired') : '—'} />
          </div>
        </div>
      </div>

      <div
        className={`flex items-center gap-3 border-2 px-4 py-3.5 font-mono ${wins ? 'border-alarm bg-[#2A0D0A] text-white' : 'border-rust bg-soot text-ash'}`}
      >
        <span
          aria-hidden="true"
          className={`h-[18px] w-[18px] flex-none rounded-full ${wins ? 'animate-blink bg-[#FF3B2F] shadow-[0_0_14px_#FF3B2F]' : cmp && !closed && offerLive ? 'bg-[#3BD16F] shadow-[0_0_14px_#3BD16F]' : 'bg-rust'}`}
        />
        <div className="flex min-w-0 flex-col gap-1">
          <span className="text-[15px] font-bold leading-snug tabular-nums">{verdict}</span>
          {sub && <span className="font-sans text-[13px] leading-snug text-ash">{sub}</span>}
        </div>
      </div>
      <p className="sr-only" aria-live="polite">
        Right now: {state}.
      </p>
      <p className="m-0 font-mono text-[12px] leading-snug text-dust">
        AMM numbers are the pm-AMM curve quoted on {source === 'devnet' ? 'the live devnet pool' : 'a synthetic pool (demo numbers)'}, accrued to this second, net of its 2% fee.
        The floor is only yours once you hold the right (buy it below).
      </p>
    </Panel>
  )
}
