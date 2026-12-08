import { useState } from 'react'
import { premiumCost, type MarketView } from '@rage-quit/core'
import { Link } from '../../router'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView, Side } from '../rq/types'
import { useToast } from '../ui/toast'
import { fmtCents, fmtCountdown, fmtTokens, fmtUsd, shortAddr } from '../ui/units'
import { humanError } from './errors'
import { Panel, Row } from './ui'

interface Props {
  view: MarketView
  now: number
  offers: OfferView[]
  loaded: boolean
  offer: OfferView | null
  onOffer: (address: string) => void
  side: Side
  amountRaw: bigint | null
  walletReady: boolean
}

export default function BuyPanel({ view, now, offers, loaded, offer, onOffer, side, amountRaw, walletReady }: Props) {
  const { client } = useRageQuit()
  const toast = useToast()
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<{ title: string; body: string } | null>(null)

  const premium = offer ? (side === 'yes' ? offer.premiumYes : offer.premiumNo) : null
  const strike = offer ? (side === 'yes' ? offer.kYes : offer.kNo) : null
  const cap = offer ? (side === 'yes' ? offer.capYes - offer.soldYes : offer.capNo - offer.soldNo) : null
  const cost = amountRaw && premium !== null ? premiumCost(amountRaw, premium) : null
  const expired = !!offer && now >= offer.expiryTs

  let blocked: string | null = null
  if (!offer) blocked = loaded ? 'No offer to buy from.' : 'Loading offers…'
  else if (view.resolved) blocked = 'Market resolved: rights are no longer sold.'
  else if (expired) blocked = 'This offer has expired.'
  else if (!amountRaw || amountRaw === 0n) blocked = 'Enter an amount in step 1.'
  else if (cap !== null && cap === 0n) blocked = `Sold out on ${side.toUpperCase()}: pick another offer or the other side.`
  else if (cap !== null && amountRaw > cap) blocked = `Only ${fmtTokens(cap)} ${side.toUpperCase()} rights left on this offer.`
  else if (!walletReady) blocked = 'Wallet not ready yet.'

  async function buy() {
    if (!offer || !amountRaw || cost === null || strike === null || pending || blocked) return
    setPending(true)
    setError(null)
    try {
      const tx = await client.buyRight(offer.address, side, amountRaw)
      toast({
        tone: 'success',
        title: 'Protection bought',
        body: `${fmtTokens(amountRaw)} ${side.toUpperCase()} rights with a ${fmtCents(strike)} floor. Premium ${fmtUsd(cost)} goes to the underwriter.`,
        txUrl: tx.explorerUrl,
        simulated: tx.simulated,
      })
    } catch (e) {
      const h = humanError(e)
      setError(h)
      toast({ tone: 'error', title: h.title, body: h.body })
    } finally {
      setPending(false)
    }
  }

  return (
    <Panel id="buy-h" label="4 · BUY PROTECTION" aside={offers.length ? `${offers.length} offer${offers.length > 1 ? 's' : ''} on this market` : undefined}>
      {offers.length === 0 ? (
        <div className="flex flex-col items-start gap-3 border-2 border-dashed border-rust p-4 font-mono text-[14px] text-ash">
          <span>{loaded ? 'No underwriter has offered an exit on this market yet.' : 'Loading offers…'}</span>
          {loaded && (
            <Link href="/underwrite" className="font-bold text-hazard underline underline-offset-4">
              Create an offer as the underwriter →
            </Link>
          )}
        </div>
      ) : (
        <div role="group" aria-label="Offers" className="flex flex-col gap-2.5">
          {offers.map((o) => {
            const on = offer?.address === o.address
            const left = (cap: bigint, sold: bigint) => fmtTokens(cap - sold)
            const exp = now >= o.expiryTs
            return (
              <button
                key={o.address}
                type="button"
                aria-pressed={on}
                onClick={() => onOffer(o.address)}
                className={`flex min-h-12 w-full cursor-pointer flex-col gap-1.5 border-[3px] p-3 text-left font-mono text-[13px] ${
                  on ? 'border-hazard bg-pit shadow-[4px_4px_0_#FFC400]' : 'border-rust bg-pit hover:border-dust'
                }`}
              >
                <span className="flex flex-wrap justify-between gap-x-3 text-[12px] font-semibold text-ash">
                  <span>
                    {on ? '● ' : '○ '}UNDERWRITER {shortAddr(o.underwriter)}
                  </span>
                  <span className={exp ? 'text-alarm' : ''}>{exp ? 'EXPIRED' : `ends T−${fmtCountdown(o.expiryTs - now)}`}</span>
                </span>
                <span className="grid grid-cols-2 gap-x-4 text-concrete tabular-nums">
                  <span>
                    <b className="text-hazard">YES</b> floor {fmtCents(o.kYes)} · prem {fmtCents(o.premiumYes)}
                    <br />
                    <span className="text-dust">{left(o.capYes, o.soldYes)} left</span>
                  </span>
                  <span>
                    <b className="text-hazard">NO</b> floor {fmtCents(o.kNo)} · prem {fmtCents(o.premiumNo)}
                    <br />
                    <span className="text-dust">{left(o.capNo, o.soldNo)} left</span>
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {offer && (
        <div>
          <Row label="You protect" value={`${fmtTokens(amountRaw ?? 0n)} ${side.toUpperCase()}`} />
          <Row label="Floor if you quit" value={strike !== null && amountRaw ? `${fmtUsd((amountRaw * strike) / 1_000_000n)} (${fmtCents(strike)}/token)` : '—'} tone="text-hazard" />
          <Row label="Premium, paid now" value={cost !== null && premium !== null ? `${fmtUsd(cost)} (${fmtCents(premium)}/token)` : '—'} hint="ceil(amount × premium); goes straight to the underwriter, never into escrow" />
          <Row label="Rights left on this side" value={cap !== null ? fmtTokens(cap) : '—'} />
          <Row label="Escrow behind them" value={`${fmtUsd(offer.escrowUsdc, 0)} of ${fmtUsd(offer.required, 0)} required`} hint="the underwriter's USDC held by the program" />
        </div>
      )}

      <button
        type="button"
        onClick={buy}
        disabled={!!blocked || pending}
        aria-describedby="buy-note"
        className="btn-alarm min-h-14 cursor-pointer px-5 py-3 font-sans text-lg font-black disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending ? 'SENDING…' : cost !== null && !blocked ? `BUY PROTECTION · ${fmtUsd(cost)}` : 'BUY PROTECTION'}
      </button>
      <p id="buy-note" className="m-0 font-mono text-[12px] leading-snug text-dust" role={error ? 'alert' : undefined}>
        {error ? <span className="font-bold text-alarm">{error.title}: {error.body}</span> : (blocked ?? 'You pay the premium once. The right lets you hand over tokens for the floor price any time before the offer ends.')}
      </p>
    </Panel>
  )
}
