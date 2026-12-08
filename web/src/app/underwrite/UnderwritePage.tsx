// Underwriter dashboard (SPEC §4): create offers, watch the reserve, deposit / withdraw / reclaim,
// and the "try to withdraw below the reserve" safety demo. Talks only to the RageQuitClient
// interface, so it works unchanged on the mock and on the real program.
import { useEffect, useMemo, useRef, useState } from 'react'
import { HazardTape, Tag, Wrap } from '../../landing/parts'
import { useRqWallet } from '../../wallet'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView, TxResult } from '../rq/types'
import { fmtCountdown } from '../ui/units'
import CreateOffer, { type Terms } from './CreateOffer'
import OfferPanel from './OfferPanel'
import OffersList from './OffersList'
import type { LogEntry } from './lib'

const STYLES = `
@keyframes uw-stamp-in {
  0% { opacity: 0; transform: scale(2.8) rotate(-4deg); }
  55% { opacity: 1; transform: scale(0.92) rotate(-12deg); }
  100% { opacity: 1; transform: scale(1) rotate(-12deg); }
}
.uw-stamp { animation: uw-stamp-in 0.45s cubic-bezier(.2,.8,.3,1) both; }
@keyframes uw-flash { 0% { background-color: #ffc400; } 100% { background-color: transparent; } }
.uw-flash { animation: uw-flash 1.4s ease-out; }
@media (prefers-reduced-motion: reduce) { .uw-stamp, .uw-flash { animation: none !important; transform: rotate(-12deg) !important; } }
`

let logId = 1

export default function UnderwritePage() {
  const { client, version, demo } = useRageQuit()
  const wallet = useRqWallet()
  // Gate on the key, not on wallet.status: the burner can show 'error' (faucet capped) and still sign.
  const me = wallet.publicKey?.toBase58() ?? null
  const view = demo.view
  const market = view?.pda.toBase58() ?? null

  const [offers, setOffers] = useState<OfferView[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [log, setLog] = useState<LogEntry[]>([])
  const [prefill, setPrefill] = useState<Terms | null>(null)

  // Re-read on every state change, and once more whenever an offer crosses its expiry
  // (withdrawable flips to "everything" at that moment).
  const expiredCount = offers ? offers.filter((o) => demo.now >= o.expiryTs).length : 0
  useEffect(() => {
    if (!market) return
    let stop = false
    client.listOffers(market).then((o) => !stop && setOffers(o), () => !stop && setOffers([]))
    return () => {
      stop = true
    }
  }, [client, market, version, expiredCount])

  // Default selection: your newest offer, else the newest offer, else the form.
  const fallback = useMemo(() => {
    if (!offers) return 'new'
    return offers.find((o) => me && o.underwriter === me)?.address ?? offers[0]?.address ?? 'new'
  }, [offers, me])
  const selected = sel === 'new' ? 'new' : sel && offers?.some((o) => o.address === sel) ? sel : fallback
  const offer = offers?.find((o) => o.address === selected) ?? null

  const addLog = (offerAddr: string, label: string, tx: TxResult) =>
    setLog((l) => [{ id: logId++, at: Date.now(), offer: offerAddr, label, tx }, ...l].slice(0, 40))

  const formTop = useRef<HTMLDivElement>(null)
  const pick = (id: string) => {
    setSel(id)
    // On phones the panel sits below the list: bring it into view.
    if (window.matchMedia('(max-width: 1023px)').matches) setTimeout(() => formTop.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 30)
  }

  const secondsLeft = view ? view.endTs - demo.now : 0

  return (
    <>
      <style>{STYLES}</style>
      <section className="bg-pit">
        <Wrap className="flex flex-col gap-5 py-10 md:py-14">
          <Tag tone="hazard">UNDERWRITER DESK</Tag>
          <h1 className="stencil-h2 max-w-[18ch]">
            Sell the exit.
            <br />
            <span className="text-hazard">Lock half the cash.</span>
          </h1>
          <p className="m-0 max-w-[62ch] text-lg leading-[1.55] text-ash">
            You escrow USDC and sell holders a guaranteed exit price. When a YES holder and a NO holder both quit, the escrow melts their tokens into
            $1 pairs through pm-AMM and pays them out of that, so you only reserve for the worse side. Two wrongs make a right.
          </p>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-[3px] border-rust bg-char px-4 py-3 font-mono text-sm">
            <span className="text-ash">MARKET</span>
            <b className="min-w-0 text-concrete">{view ? view.name : 'Loading market…'}</b>
            {view && (
              <>
                <span className={secondsLeft > 0 && !view.resolved ? 'text-hazard' : 'text-ember'}>
                  {view.resolved ? '● RESOLVED' : secondsLeft > 0 ? `● ENDS IN ${fmtCountdown(secondsLeft)}` : '● ENDED'}
                </span>
                <span className="text-ash">YES {(view.priceYes * 100).toFixed(0)}¢</span>
              </>
            )}
            <span className="ml-auto text-ash">{me ? 'wallet ready' : 'no wallet yet'}</span>
          </div>
        </Wrap>
        <HazardTape reverse height={14} />
      </section>

      <section className="border-b-4 border-ink bg-concrete text-ink [&_*:focus-visible]:outline-ink">
        <Wrap className="py-10 md:py-14">
          {!view || !market ? (
            <p className="m-0 font-mono text-sm">Reading the market…</p>
          ) : (
            <div className="grid grid-cols-1 items-start gap-x-10 gap-y-8 lg:grid-cols-[340px_minmax(0,1fr)]">
              <OffersList offers={offers} me={me} now={demo.now} selected={selected} onSelect={pick} />
              <div ref={formTop} className="flex min-w-0 scroll-mt-4 flex-col gap-8">
                {selected === 'new' || !offer ? (
                  <CreateOffer
                    key={prefill ? JSON.stringify(prefill) : 'blank'}
                    market={market}
                    marketName={view.name}
                    endTs={view.endTs}
                    now={demo.now}
                    resolved={view.resolved}
                    me={me}
                    initial={prefill}
                    onCreated={(addr, tx, label) => {
                      addLog(addr, label, tx)
                      setPrefill(null)
                      setSel(addr)
                    }}
                  />
                ) : (
                  <OfferPanel
                    key={offer.address}
                    offer={offer}
                    me={me}
                    now={demo.now}
                    log={log.filter((l) => l.offer === offer.address)}
                    onLog={(label, tx) => addLog(offer.address, label, tx)}
                    onCloneTerms={(terms) => {
                      setPrefill(terms)
                      pick('new')
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </Wrap>
      </section>
    </>
  )
}
