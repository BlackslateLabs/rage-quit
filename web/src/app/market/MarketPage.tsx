import { useEffect, useMemo, useRef, useState } from 'react'
import { compareExit, type MarketView } from '@rage-quit/core'
import { Wrap, useReducedMotion } from '../../landing/parts'
import { useRqWallet, useMarketBalances } from '../../wallet'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { Side } from '../rq/types'
import { parseUnits } from '../ui/units'
import BuyPanel from './BuyPanel'
import ExitCompare from './ExitCompare'
import { useOffers, useRights } from './hooks'
import MarketHeader from './MarketHeader'
import MeltPanel from './MeltPanel'
import PositionPanel from './PositionPanel'
import QuitPanel from './QuitPanel'
import RightsPanel from './RightsPanel'
import { toInput } from './ui'

/** The demo market: price + countdown, the draining pool, AMM-vs-floor, buy protection, RAGE QUIT. */
export default function MarketPage() {
  const { demo } = useRageQuit()
  if (!demo.view) {
    return (
      <Wrap className="py-20">
        <p className="font-mono text-ash" role="status">
          Reading the market from devnet…
        </p>
      </Wrap>
    )
  }
  return <MarketBody view={demo.view} now={demo.now} source={demo.source} />
}

function MarketBody({ view, now, source }: { view: MarketView; now: number; source: 'devnet' | 'synthetic' }) {
  const wallet = useRqWallet()
  const { client } = useRageQuit()
  const chain = client.mode === 'chain'
  const reduced = useReducedMotion()
  const marketId = view.pda.toBase58()
  const walletKey = wallet.publicKey?.toBase58() ?? null
  const walletReady = walletKey !== null // the faucet may be capped: a publicKey is all rage_quit needs
  const balances = useMarketBalances(source === 'devnet' ? view.pda : null)

  // Position: side + amount, shared by the chart, the comparison, the buy form and the button.
  const [side, setSide] = useState<Side>('yes')
  const [amountStr, setAmountStr] = useState('1000')
  const [edited, setEdited] = useState(false)
  const sideTouched = useRef(false)
  const walletBal = balances ? (side === 'yes' ? balances.yesRaw : balances.noRaw) : 0n
  useEffect(() => {
    if (edited) return
    setAmountStr(walletBal > 0n ? toInput(walletBal) : chain ? '100' : '1000')
  }, [edited, walletBal, side, chain])
  const amountRaw = parseUnits(amountStr)
  const amountValid = amountRaw !== null && amountRaw > 0n

  const { offers, loaded } = useOffers(marketId)
  const [offerId, setOfferId] = useState<string | null>(null)
  const offer = offers.find((o) => o.address === offerId) ?? offers[0] ?? null
  // If the offer is sold out on YES but has NO left, start on NO so the demo flow works.
  useEffect(() => {
    if (sideTouched.current || !offer) return
    if (offer.capYes - offer.soldYes === 0n && offer.capNo - offer.soldNo > 0n) setSide('no')
  }, [offer])
  const rights = useRights(offer?.address ?? null, walletKey)
  const strike = offer ? (side === 'yes' ? offer.kYes : offer.kNo) : null

  const cmp = useMemo(
    () => (amountValid && amountRaw !== null ? compareExit(view, side, amountRaw, strike ?? 0n, view.asOf) : null),
    [view, side, amountRaw, amountValid, strike],
  )

  // Page-wide drama when RAGE QUIT lands.
  const [shake, setShake] = useState(false)
  const [flash, setFlash] = useState(false)
  const timers = useRef<number[]>([])
  useEffect(() => () => timers.current.forEach(clearTimeout), [])
  function fire() {
    if (reduced) return
    setShake(false)
    requestAnimationFrame(() => setShake(true))
    setFlash(true)
    timers.current.push(window.setTimeout(() => setShake(false), 420), window.setTimeout(() => setFlash(false), 2100))
  }

  return (
    <>
      {flash && <div aria-hidden="true" className="pointer-events-none fixed inset-0 z-40 animate-alarm bg-alarm opacity-0" />}
      <div className={shake ? 'animate-shake' : ''}>
        <Wrap className="flex flex-col gap-8 py-8 md:gap-10 md:py-12">
          <MarketHeader view={view} source={source} />

          <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-8">
            <div className="flex min-w-0 flex-col gap-6 lg:gap-8">
              <PositionPanel
                view={view}
                side={side}
                onSide={(s) => {
                  sideTouched.current = true
                  setSide(s)
                }}
                amountStr={amountStr}
                onAmount={(v) => {
                  setEdited(true)
                  setAmountStr(v)
                }}
                amountValid={amountStr.trim() === '' || amountValid}
                balances={balances}
                onUseBalance={() => {
                  setEdited(false)
                }}
                source={source}
                chain={chain}
                amountRaw={amountValid ? amountRaw : null}
              />
              <ExitCompare view={view} now={now} side={side} amountRaw={amountValid ? amountRaw : null} cmp={cmp} offer={offer} source={source} />
              <MeltPanel view={view} side={side} amountRaw={amountValid ? amountRaw : null} strikeMicro={strike} expiryTs={offer?.expiryTs ?? null} />
            </div>

            <div className="flex min-w-0 flex-col gap-6 lg:gap-8">
              <BuyPanel
                view={view}
                now={now}
                offers={offers}
                loaded={loaded}
                offer={offer}
                onOffer={setOfferId}
                side={side}
                amountRaw={amountValid ? amountRaw : null}
                walletReady={walletReady}
              />
              <RightsPanel offer={offer} rights={rights} walletReady={walletReady} />
              <QuitPanel
                view={view}
                now={now}
                offer={offer}
                side={side}
                amountRaw={amountValid ? amountRaw : null}
                rights={rights}
                tokenBalance={chain && balances ? walletBal : null}
                walletReady={walletReady}
                onFire={fire}
              />
            </div>
          </div>
        </Wrap>
      </div>
    </>
  )
}
