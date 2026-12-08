import { useEffect, useRef, useState } from 'react'
import { floorPayout, type MarketView } from '@rage-quit/core'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { ExerciseTxResult, OfferView, RightView, Side } from '../rq/types'
import { useReducedMotion } from '../../landing/parts'
import { useToast } from '../ui/toast'
import { fmtCents, fmtTokens, fmtUsd } from '../ui/units'
import { humanError } from './errors'

interface Props {
  view: MarketView
  now: number
  offer: OfferView | null
  side: Side
  amountRaw: bigint | null
  rights: RightView | null
  /** Chain mode: the wallet's real token balance on `side` (raw); null = not modelled (mock). */
  tokenBalance?: bigint | null
  walletReady: boolean
  /** Called on a successful exercise: the page shakes and flashes. */
  onFire: () => void
}

interface Fired {
  side: Side
  amount: bigint
  strike: bigint
  tx: ExerciseTxResult
}

export default function QuitPanel({ view, now, offer, side, amountRaw, rights, tokenBalance = null, walletReady, onFire }: Props) {
  const { client } = useRageQuit()
  const toast = useToast()
  const reduced = useReducedMotion()
  const [pending, setPending] = useState(false)
  const [fired, setFired] = useState<Fired | null>(null)
  const [step, setStep] = useState(0) // log lines shown; 5 = confirmed
  const [tally, setTally] = useState(0) // micro-USDC
  const raf = useRef(0)
  const alive = useRef(true)
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      cancelAnimationFrame(raf.current)
    }
  }, [])

  const have = rights ? rights[side] : null
  const cap = have !== null && tokenBalance !== null && tokenBalance < have ? tokenBalance : have
  const quitAmount = amountRaw !== null && cap !== null ? (amountRaw < cap ? amountRaw : cap) : 0n
  const strike = offer ? (side === 'yes' ? offer.kYes : offer.kNo) : null
  const payout = strike !== null ? floorPayout(quitAmount, strike) : 0n

  let reason: string | null = null
  if (!walletReady) reason = 'Wallet not ready yet.'
  else if (!offer) reason = 'There is no offer on this market.'
  else if (view.resolved) reason = 'Market resolved: rights can no longer be exercised.'
  else if (now >= offer.expiryTs) reason = 'This offer has expired.'
  else if (!amountRaw || amountRaw === 0n) reason = 'Enter an amount in step 1.'
  else if (have === null) reason = 'Reading your rights…'
  else if (have === 0n) reason = `You hold no ${side.toUpperCase()} rights on this offer. Buy protection first.`
  else if (tokenBalance !== null && tokenBalance === 0n) reason = `Your wallet holds no ${side.toUpperCase()} tokens: buy some in step 1 first.`
  const disabled = reason !== null || pending

  async function pull() {
    if (!offer || reason || pending || strike === null) return
    cancelAnimationFrame(raf.current)
    setPending(true)
    setFired(null)
    setStep(0)
    setTally(0)
    try {
      const tx = await client.exercise(offer.address, side, quitAmount)
      if (!alive.current) return
      onFire()
      setFired({ side, amount: quitAmount, strike, tx })
      toast({
        tone: 'success',
        title: `Rage quit: ${fmtUsd(tx.paid)} paid`,
        body: `${fmtTokens(quitAmount)} ${side.toUpperCase()} handed over at the ${fmtCents(strike)} floor.${tx.pairsRedeemed > 0n ? ` ${fmtTokens(tx.pairsRedeemed)} pairs netted through redeem_pair.` : ''}`,
        txUrl: tx.explorerUrl,
        simulated: tx.simulated,
      })
      animate(tx.paid)
    } catch (e) {
      const h = humanError(e)
      toast({ tone: 'error', title: h.title, body: h.body })
    } finally {
      if (alive.current) setPending(false)
    }
  }

  function animate(paid: bigint) {
    if (reduced) {
      setStep(5)
      setTally(Number(paid))
      return
    }
    const t0 = performance.now()
    const target = Number(paid)
    const tick = (t: number) => {
      const e = (t - t0) / 1000
      setStep(e < 0.3 ? 1 : e < 0.75 ? 2 : e < 1.25 ? 3 : 4)
      const p = Math.min(1, Math.max(0, (e - 0.4) / 0.9))
      setTally(target * (1 - Math.pow(1 - p, 3)))
      if (e > 1.7) {
        setTally(target)
        setStep(5)
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }

  const logLines = fired
    ? [
        { label: `${fmtTokens(fired.amount)} ${fired.side.toUpperCase()} → escrow`, value: 'OK', color: 'text-concrete' },
        fired.tx.pairsRedeemed > 0n
          ? { label: `redeem_pair(${fmtTokens(fired.tx.pairsRedeemed)}) via pm-AMM`, value: `+${fmtUsd(fired.tx.pairsRedeemed)}`, color: 'text-hazard' }
          : { label: 'redeem_pair: no opposite tokens to net yet', value: '—', color: 'text-dust' },
        { label: `paid to you at ${fmtCents(fired.strike)}`, value: fmtUsd(fired.tx.paid), color: 'text-ember' },
        { label: 'escrow left', value: fmtUsd(fired.tx.escrowUsdcAfter), color: 'text-concrete' },
      ].slice(0, Math.min(4, step))
    : []
  const status = pending ? 'SENDING…' : !fired ? 'READY' : step >= 5 ? (fired.tx.simulated ? 'CONFIRMED · SIMULATED' : 'CONFIRMED') : 'SENDING…'
  const on = pending || !!fired

  return (
    <section aria-labelledby="quit-h" className="flex flex-col gap-5">
      <div className="relative flex flex-col gap-4 border-4 border-ink bg-alarm p-4 shadow-[10px_10px_0_#FFC400] md:p-[22px]">
        <h2 id="quit-h" className="m-0 border-[3px] border-ink bg-white p-2.5 text-center font-stencil text-[22px] font-normal leading-[1.1] text-ink md:text-2xl">
          6 · IN CASE OF RAGE
          <br />
          PULL TO EXERCISE
        </h2>
        <div className="relative grid min-h-[280px] place-items-center border-[3px] border-ink bg-[#3A0C09] py-6 shadow-[inset_0_10px_30px_rgba(0,0,0,.6)]">
          <div
            aria-hidden="true"
            className="absolute top-3 left-1/2 h-3 w-16 -translate-x-1/2 rounded-t-full border-2 border-ink transition-[background,box-shadow] duration-300"
            style={{ background: on ? '#FFC400' : '#7A5A00', boxShadow: on ? '0 0 30px 8px rgba(255,196,0,.7)' : 'none' }}
          />
          <button
            type="button"
            onClick={pull}
            disabled={disabled}
            aria-describedby="quit-note"
            className="pull-btn mt-3 h-[min(200px,56vw)] w-[min(200px,56vw)] cursor-pointer rounded-full border-[6px] border-ink font-stencil text-[38px] leading-[.95] text-white disabled:cursor-not-allowed disabled:opacity-45 disabled:saturate-50"
          >
            {pending ? (
              'SENDING…'
            ) : (
              <>
                RAGE
                <br />
                QUIT
              </>
            )}
          </button>
        </div>
        <p id="quit-note" aria-live="polite" className="m-0 border-[3px] border-ink bg-ink px-3 py-2.5 font-mono text-[13px] font-bold leading-snug text-white">
          {reason ? (
            <>
              <span className="text-hazard">DISABLED · </span>
              {reason}
            </>
          ) : (
            <>
              <span className="text-hazard">READY · </span>exercise({side.toUpperCase()}, {fmtTokens(quitAmount)}) → {fmtUsd(payout)} at {strike !== null ? fmtCents(strike) : '—'}
              {amountRaw !== null && quitAmount < amountRaw ? ` (you only hold ${fmtTokens(quitAmount)} ${tokenBalance !== null && have !== null && tokenBalance < have ? 'tokens' : 'rights'})` : ''}
            </>
          )}
        </p>
      </div>

      <div className="flex flex-col gap-2.5 border-2 border-rust bg-char p-4 font-mono md:p-[22px]" aria-live="polite" aria-label="Exercise result">
        <div className="flex flex-wrap justify-between gap-x-3 text-[13px] font-semibold text-ash">
          <span>{fired ? `exercise(${fired.side.toUpperCase()}, ${fmtTokens(fired.amount)}) at ${fmtCents(fired.strike)}` : 'last exercise'}</span>
          <span className={fired ? 'text-hazard' : 'text-dust'}>{status}</span>
        </div>
        <div className={`text-[clamp(44px,12vw,64px)] leading-none font-bold tabular-nums ${tally > 0 ? 'text-hazard' : 'text-[#4A423A]'}`}>
          {fmtUsd(BigInt(Math.round(tally)))}
        </div>
        {logLines.map((l) => (
          <div key={l.label} className="flex animate-line-in justify-between gap-4 border-t border-rust py-[9px] text-[14px]">
            <span className="text-ash">{l.label}</span>
            <span className={`font-bold tabular-nums ${l.color}`}>{l.value}</span>
          </div>
        ))}
        {fired && step >= 5 && (
          <div className="border-t border-rust pt-3 text-[13px]">
            {fired.tx.explorerUrl ? (
              <a href={fired.tx.explorerUrl} target="_blank" rel="noreferrer" className="font-bold text-hazard underline underline-offset-4">
                View transaction ↗
              </a>
            ) : (
              <span className="text-dust">SIMULATED: the program isn't deployed yet, so no devnet transaction exists. The rules are the program's exact ones.</span>
            )}
          </div>
        )}
        {!fired && <span className="text-[13px] text-dust">Pull the button to see the transaction log here.</span>}
      </div>
    </section>
  )
}
