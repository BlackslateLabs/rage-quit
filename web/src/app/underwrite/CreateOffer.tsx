import { useMemo, useState } from 'react'
import { capitalSavedPct, naiveReserve, payCeil, requiredReserve, strikesValid } from '@rage-quit/core'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { TxResult } from '../rq/types'
import { useToast } from '../ui/toast'
import { fmtCents, fmtCountdown, fmtUsd, fmtTokens, parseCents, parseUnits } from '../ui/units'
import Corners from './Corners'
import { ERROR_MEANING, errInfo, fmtInput, type ErrInfo } from './lib'
import { Btn, Field, Panel, Row } from './ui'

export interface Terms {
  kYes: string
  kNo: string
  premYes: string
  premNo: string
  capYes: string
  capNo: string
  minBefore: string
  deposit: string
}

/** The SPEC §5 demo offer: 40¢/40¢ floors, 4¢ premiums, 1,000 rights per side, $400 deposit. */
export const DEMO_TERMS: Terms = {
  kYes: '40',
  kNo: '40',
  premYes: '4',
  premNo: '4',
  capYes: '1000',
  capNo: '1000',
  minBefore: '1',
  deposit: '400',
}

export default function CreateOffer({
  market,
  marketName,
  endTs,
  now,
  resolved,
  me,
  initial,
  onCreated,
}: {
  market: string
  marketName: string
  endTs: number
  now: number
  resolved: boolean
  me: string | null
  initial?: Terms | null
  onCreated: (offer: string, tx: TxResult, label: string) => void
}) {
  const { client } = useRageQuit()
  const toast = useToast()
  const [t, setT] = useState<Terms>(initial ?? DEMO_TERMS)
  const [busy, setBusy] = useState(false)
  const [rejected, setRejected] = useState<ErrInfo | null>(null)
  const set = (k: keyof Terms) => (e: { target: { value: string } }) => setT((p) => ({ ...p, [k]: e.target.value }))

  const p = useMemo(() => {
    const kYes = parseCents(t.kYes)
    const kNo = parseCents(t.kNo)
    const premYes = parseCents(t.premYes)
    const premNo = parseCents(t.premNo)
    const capYes = parseUnits(t.capYes)
    const capNo = parseUnits(t.capNo)
    const deposit = t.deposit.trim() === '' ? 0n : parseUnits(t.deposit)
    const mins = t.minBefore.trim() === '' ? null : parseUnits(t.minBefore) // decimal parser reused: minutes × 1e6
    const expiryTs = mins === null ? null : endTs - Math.round(Number(mins) / 1e6 * 60)
    return { kYes, kNo, premYes, premNo, capYes, capNo, deposit, expiryTs }
  }, [t, endTs])

  // ---- validation (mirrors create_offer's checks, with the reasons spelled out) ----
  const strikeSum = p.kYes !== null && p.kNo !== null ? p.kYes + p.kNo : null
  const strikesOk = p.kYes !== null && p.kNo !== null && p.kYes > 0n && p.kNo > 0n && strikesValid(p.kYes, p.kNo)
  const err = {
    kYes: p.kYes === null ? 'Enter cents, e.g. 40' : p.kYes === 0n ? 'Must be above 0¢' : undefined,
    kNo: p.kNo === null ? 'Enter cents, e.g. 40' : p.kNo === 0n ? 'Must be above 0¢' : undefined,
    premYes: p.premYes === null ? 'Enter cents, e.g. 4' : undefined,
    premNo: p.premNo === null ? 'Enter cents, e.g. 4' : undefined,
    capYes: p.capYes === null ? 'Enter a token amount' : p.capYes === 0n ? 'Must be above 0' : undefined,
    capNo: p.capNo === null ? 'Enter a token amount' : p.capNo === 0n ? 'Must be above 0' : undefined,
    deposit: p.deposit === null ? 'Enter a USDC amount' : undefined,
    expiry:
      p.expiryTs === null
        ? 'Enter minutes, e.g. 1'
        : p.expiryTs > endTs
          ? 'Expiry cannot be after the market ends'
          : p.expiryTs <= now
            ? `Already in the past: the market ends in ${fmtCountdown(endTs - now)}. Use fewer minutes.`
            : undefined,
  }
  const premWarn =
    (p.premYes !== null && p.kYes !== null && p.premYes >= p.kYes) || (p.premNo !== null && p.kNo !== null && p.premNo >= p.kNo)
      ? 'A premium at or above the strike can never pay back for the buyer. Fine for a test, odd for a market.'
      : null

  const ready = strikesOk && !Object.values(err).some(Boolean) && !resolved && endTs > now
  const caps = p.capYes !== null && p.capNo !== null && p.kYes !== null && p.kNo !== null ? { capYes: p.capYes, capNo: p.capNo, kYes: p.kYes, kNo: p.kNo } : null

  const preview = useMemo(() => {
    if (!caps) return null
    try {
      const inputs = { outYes: caps.capYes, outNo: caps.capNo, invYes: 0n, invNo: 0n, kYes: caps.kYes, kNo: caps.kNo }
      const required = requiredReserve(inputs)
      const naive = naiveReserve(inputs)
      const premiums = p.premYes !== null && p.premNo !== null ? payCeil(caps.capYes, p.premYes) + payCeil(caps.capNo, p.premNo) : null
      return { inputs, required, naive, saved: capitalSavedPct(required, naive), premiums }
    } catch {
      return null
    }
  }, [caps, p.premYes, p.premNo])

  const underfunded = preview && p.deposit !== null && p.deposit < preview.required

  async function submit() {
    if (!ready || !caps || p.expiryTs === null || p.premYes === null || p.premNo === null || p.deposit === null) return
    setBusy(true)
    setRejected(null)
    try {
      const { offer, tx } = await client.createOffer({
        market,
        marketEndTs: endTs,
        kYes: caps.kYes,
        kNo: caps.kNo,
        premiumYes: p.premYes,
        premiumNo: p.premNo,
        capYes: caps.capYes,
        capNo: caps.capNo,
        expiryTs: p.expiryTs,
        initialDeposit: p.deposit > 0n ? p.deposit : undefined,
      })
      toast({
        tone: 'success',
        title: 'Offer created',
        body: `Floors ${fmtCents(caps.kYes)} / ${fmtCents(caps.kNo)}${p.deposit > 0n ? `, ${fmtUsd(p.deposit)} escrowed` : ''}.`,
        txUrl: tx.explorerUrl,
        simulated: tx.simulated,
      })
      onCreated(offer, tx, `create_offer${p.deposit > 0n ? ` + deposit ${fmtUsd(p.deposit)}` : ''}`)
    } catch (e) {
      const info = errInfo(e)
      setRejected(info)
      toast({ tone: 'error', title: `Rejected: ${info.code}`, body: ERROR_MEANING[info.code] ?? info.message })
    } finally {
      setBusy(false)
    }
  }

  const sum = strikeSum === null ? null : Number(strikeSum) / 10_000 // ¢
  const over = sum !== null && sum > 100

  return (
    <div className="flex flex-col gap-8">
      <Panel title="NEW OFFER" aside={marketName}>
        <form
          className="flex flex-col gap-6"
          onSubmit={(e) => {
            e.preventDefault()
            void submit()
          }}
          noValidate
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="m-0 max-w-[52ch] text-[15px] leading-snug">
              You sell holders the right to quit at a fixed floor. You escrow USDC and reserve only for the worst exercise path.
            </p>
            <Btn tone="ghost" className="!px-3 !py-1.5 !text-sm" onClick={() => setT(DEMO_TERMS)}>
              Load demo terms
            </Btn>
          </div>

          <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
            <legend className="mb-3 p-0 font-mono text-sm font-bold">1 · FLOORS (¢ per token you pay a quitter)</legend>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="uw-kyes" label="YES floor" suffix="¢" value={t.kYes} onChange={set('kYes')} error={err.kYes} />
              <Field id="uw-kno" label="NO floor" suffix="¢" value={t.kNo} onChange={set('kNo')} error={err.kNo} />
            </div>
            <StrikeMeter kYes={p.kYes} kNo={p.kNo} sum={sum} over={over} />
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
            <legend className="mb-3 p-0 font-mono text-sm font-bold">2 · PREMIUM (¢ per token, the buyer pays you upfront)</legend>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="uw-pyes" label="YES premium" suffix="¢" value={t.premYes} onChange={set('premYes')} error={err.premYes} />
              <Field id="uw-pno" label="NO premium" suffix="¢" value={t.premNo} onChange={set('premNo')} error={err.premNo} />
            </div>
            {premWarn && <p className="m-0 font-mono text-xs font-semibold text-rust">⚠ {premWarn}</p>}
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
            <legend className="mb-3 p-0 font-mono text-sm font-bold">3 · CAPACITY (max rights you will sell)</legend>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field id="uw-cyes" label="YES cap" suffix="tokens" value={t.capYes} onChange={set('capYes')} error={err.capYes} />
              <Field id="uw-cno" label="NO cap" suffix="tokens" value={t.capNo} onChange={set('capNo')} error={err.capNo} />
            </div>
          </fieldset>

          <fieldset className="m-0 flex flex-col gap-4 border-0 p-0">
            <legend className="mb-3 p-0 font-mono text-sm font-bold">4 · EXPIRY AND FUNDING</legend>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field
                id="uw-exp"
                label="Expires before market end"
                suffix="min"
                value={t.minBefore}
                onChange={set('minBefore')}
                error={err.expiry}
                hint={
                  p.expiryTs !== null && !err.expiry
                    ? `Rights expire in ${fmtCountdown(p.expiryTs - now)}; market ends in ${fmtCountdown(endTs - now)}.`
                    : `Market ends in ${fmtCountdown(endTs - now)}. Expiry must be in the future and ≤ market end.`
                }
              />
              <div className="flex flex-col gap-2">
                <Field
                  id="uw-dep"
                  label="Initial deposit"
                  suffix="USDC"
                  value={t.deposit}
                  onChange={set('deposit')}
                  error={err.deposit}
                  hint="Optional. You can deposit more any time before expiry."
                />
                {preview && preview.required > 0n && (
                  <button
                    type="button"
                    onClick={() => setT((x) => ({ ...x, deposit: fmtInput(preview.required) }))}
                    className="cursor-pointer self-start border-0 bg-transparent p-0 font-mono text-xs font-bold text-ink underline hover:text-alarm"
                  >
                    Fund the full reserve: {fmtUsd(preview.required)}
                  </button>
                )}
              </div>
            </div>
          </fieldset>

          {/* ---- live preview, styled like the landing's inspection report ---- */}
          <section
            aria-label="Reserve preview"
            className={`relative flex flex-col gap-3 border-4 border-ink bg-paper p-4 font-mono text-[15px] shadow-[6px_6px_0_#111] md:p-6 ${strikesOk ? '' : 'opacity-50'}`}
          >
            <div className="flex flex-wrap justify-between gap-x-4 border-b-[3px] border-ink pb-3 font-bold">
              <span>RESERVE PREVIEW</span>
              <span className="text-xs font-semibold text-rust">{strikesOk ? 'if every right is sold' : 'not valid until the floors fit in $1'}</span>
            </div>
            {preview && caps ? (
              <>
                <Row k="Rights" v={`${fmtTokens(caps.capYes)} YES · ${fmtTokens(caps.capNo)} NO`} bold />
                <Row k="Floors" v={`${fmtCents(caps.kYes)} · ${fmtCents(caps.kNo)}`} bold />
                <Corners inputs={preview.inputs} />
                <div className="flex flex-wrap justify-between gap-x-4 border-t-[3px] border-ink pt-3">
                  <span>Without netting (two separate puts)</span>
                  <s>{fmtUsd(preview.naive)}</s>
                </div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 text-[22px] font-bold">
                  <span>Reserve you need</span>
                  <span className={strikesOk ? 'text-alarm' : 'text-dust'}>{fmtUsd(preview.required)}</span>
                </div>
                <div className="flex flex-wrap justify-between gap-x-4 font-bold">
                  <span>Capital saved by netting</span>
                  <span className="text-exit">{preview.saved.toFixed(preview.saved % 1 ? 1 : 0)}%</span>
                </div>
                {preview.premiums !== null && <Row k="Premiums if all sold (paid to you)" v={fmtUsd(preview.premiums)} />}
                {strikesOk && underfunded && (
                  <p className="m-0 border-2 border-ink bg-hazard p-2 text-xs leading-snug font-semibold">
                    Deposit {fmtUsd(p.deposit ?? 0n)} is below the {fmtUsd(preview.required)} full reserve. You can create the offer, but each sale is
                    rejected (InsufficientReserve) once outstanding rights need more than your escrow. Deposit later to sell more.
                  </p>
                )}
              </>
            ) : (
              <p className="m-0 text-rust">Fill in floors and caps to see the reserve.</p>
            )}
          </section>

          {rejected && (
            <div role="alert" className="border-4 border-ink bg-alarm p-3 font-mono text-sm text-white">
              <b>{rejected.code}</b>
              {rejected.number !== null && ` (${rejected.number})`}: {ERROR_MEANING[rejected.code] ?? rejected.message}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-4">
            <Btn tone="alarm" type="submit" disabled={!ready || busy || !me} className="!px-7 !py-4 !text-lg">
              {busy ? 'Creating…' : 'Create offer'}
            </Btn>
            <span className="font-mono text-xs leading-snug text-rust">
              {!me
                ? 'Connect a wallet to create an offer.'
                : resolved
                  ? 'This market is resolved: no new offers.'
                  : endTs <= now
                    ? 'This market has ended: no new offers.'
                    : !ready
                      ? 'Fix the highlighted fields first.'
                      : `Signs create_offer${p.deposit ? ' + deposit' : ''} as you.`}
            </span>
          </div>
        </form>
      </Panel>
    </div>
  )
}

/** A 100¢ bar: the YES floor, the NO floor, and what is left of the $1 a YES+NO pair redeems for. */
function StrikeMeter({ kYes, kNo, sum, over }: { kYes: bigint | null; kNo: bigint | null; sum: number | null; over: boolean }) {
  const c = (v: bigint | null) => (v === null ? 0 : Number(v) / 10_000)
  const y = c(kYes)
  const n = c(kNo)
  const scale = Math.max(100, y + n)
  return (
    <div className="flex flex-col gap-2">
      <div
        role="img"
        aria-label={`YES floor ${y} cents plus NO floor ${n} cents`}
        className={`relative flex h-9 w-full overflow-hidden border-[3px] ${over ? 'border-alarm' : 'border-ink'} bg-concrete`}
      >
        <div className={`h-full ${over ? 'bg-alarm' : 'bg-hazard'} transition-[width]`} style={{ width: `${(y / scale) * 100}%` }} />
        <div className={`h-full border-l-[3px] border-ink ${over ? 'bg-alarm-deep' : 'bg-ink'} transition-[width]`} style={{ width: `${(n / scale) * 100}%` }} />
        {over && <div className="absolute inset-y-0 w-[3px] bg-white" style={{ left: `${(100 / scale) * 100}%` }} />}
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 font-mono text-xs font-bold">
        <span>
          {y}¢ YES + {n}¢ NO = <span className={over ? 'text-alarm' : ''}>{sum === null ? '?' : Number(sum.toFixed(2))}¢</span>
        </span>
        <span className={over ? 'text-alarm' : 'text-exit'}>{over ? '✕ over $1.00' : '✓ fits inside $1.00'}</span>
      </div>
      {over ? (
        <p role="alert" className="m-0 border-[3px] border-alarm bg-white p-3 font-mono text-xs leading-snug font-semibold text-alarm">
          StrikesExceedOne: the floors add up to {Number(sum?.toFixed(2))}¢, over 100¢. A YES + NO pair redeems for exactly $1, and the escrow pays
          both sides out of that pairing, so both floors together must fit inside $1. Lower one of them.
        </p>
      ) : (
        <p className="m-0 font-mono text-xs leading-snug text-rust">
          Rule: YES floor + NO floor ≤ 100¢. A pair redeems for $1, so if both sides quit the escrow can always cover the payouts. This is what lets
          you reserve for one side instead of both.
        </p>
      )}
    </div>
  )
}
