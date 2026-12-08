import { useEffect, useRef, useState } from 'react'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView, TxResult } from '../rq/types'
import { fmtCents, fmtCountdown, fmtTokens, fmtUsd, shortAddr } from '../ui/units'
import Actions from './Actions'
import type { Terms } from './CreateOffer'
import { fmtInput, premiumsEarned, reserveAtCaps, type LogEntry } from './lib'
import ReservePanel from './ReservePanel'
import SafetyDemo from './SafetyDemo'
import { Btn, CapBar, Panel } from './ui'

/** Everything about one offer: status, reserve report, rights, escrow, the pairs counter, actions. */
export default function OfferPanel({
  offer: o,
  me,
  now,
  log,
  onLog,
  onCloneTerms,
}: {
  offer: OfferView
  me: string | null
  now: number
  log: LogEntry[]
  onLog: (label: string, tx: TxResult) => void
  onCloneTerms: (t: Terms) => void
}) {
  const isOwner = !!me && o.underwriter === me
  const left = o.expiryTs - now
  const expired = left <= 0

  return (
    <div className="flex min-w-0 flex-col gap-8">
      {/* status strip */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-4 border-ink bg-hazard px-4 py-3 shadow-[8px_8px_0_#111] md:px-6">
        <div className="min-w-0">
          <div className="font-mono text-xs font-bold">{isOwner ? 'YOUR OFFER' : 'READ-ONLY · NOT YOUR OFFER'}</div>
          <h2 className="m-0 font-stencil text-[28px] leading-tight break-all md:text-[34px]">OFFER {shortAddr(o.address)}</h2>
          <div className="font-mono text-xs font-semibold">
            underwriter {shortAddr(o.underwriter)} · floors YES {fmtCents(o.kYes)} / NO {fmtCents(o.kNo)} · premiums {fmtCents(o.premiumYes)} / {fmtCents(o.premiumNo)}
          </div>
        </div>
        <div className="sm:text-right">
          <div className="font-mono text-xs font-bold">{expired ? 'EXPIRED' : 'EXPIRES IN'}</div>
          <div className={`font-mono text-[34px] leading-none font-bold ${expired ? 'text-alarm' : ''}`} aria-live="off">
            {expired ? '0:00' : fmtCountdown(left)}
          </div>
        </div>
      </div>

      {!isOwner && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-[3px] border-dashed border-ink bg-paper p-4 font-mono text-xs leading-snug">
          <span className="min-w-0 flex-1 basis-72">
            This is the seeded demo offer (or someone else’s). You can inspect everything, but only its underwriter can fund or withdraw. Copy its terms
            into the form to run your own.
          </span>
          <Btn
            tone="ghost"
            className="!px-3 !py-1.5 !text-sm"
            onClick={() =>
              onCloneTerms({
                kYes: fmtInput(o.kYes * 100n),
                kNo: fmtInput(o.kNo * 100n),
                premYes: fmtInput(o.premiumYes * 100n),
                premNo: fmtInput(o.premiumNo * 100n),
                capYes: fmtInput(o.capYes),
                capNo: fmtInput(o.capNo),
                minBefore: '1',
                deposit: fmtInput(reserveAtCaps(o)),
              })
            }
          >
            Use these terms for my offer
          </Btn>
        </div>
      )}

      <ReservePanel o={o} expired={expired} />

      <div className="grid grid-cols-1 gap-8 xl:grid-cols-2">
        <Panel title="RIGHTS SOLD">
          <div className="flex flex-col gap-5 font-mono text-sm">
            <Side name="YES" k={o.kYes} sold={o.soldYes} out={o.outYes} cap={o.capYes} />
            <Side name="NO" k={o.kNo} sold={o.soldNo} out={o.outNo} cap={o.capNo} />
            <p className="m-0 text-xs leading-snug text-rust">
              <i className="mr-1 inline-block h-2.5 w-2.5 border-2 border-ink bg-hazard align-middle" />
              outstanding (holders can still quit)
              <i className="mr-1 ml-3 inline-block h-2.5 w-2.5 border-2 border-ink bg-hazard-light align-middle" />
              sold in total, the rest were exercised
            </p>
          </div>
        </Panel>

        <Panel title="ESCROW INVENTORY" aside="the offer’s three token accounts">
          <dl className="m-0 grid grid-cols-2 gap-3 font-mono">
            <Stat label="USDC" value={fmtUsd(o.escrowUsdc)} className="col-span-2" />
            <Stat label="YES" value={fmtTokens(o.escrowYes)} />
            <Stat label="NO" value={fmtTokens(o.escrowNo)} />
          </dl>
          <p className="m-0 mt-4 font-mono text-xs leading-snug text-rust">
            Quitters’ tokens land here. Whenever the escrow holds both a YES and a NO it redeems the pair for $1 right away, so these two stay close to
            zero and the USDC grows.
          </p>
        </Panel>
      </div>

      <PairsCounter o={o} />

      <Actions o={o} isOwner={isOwner} expired={expired} hasKey={!!me} onLog={onLog} />
      <SafetyDemo o={o} isOwner={isOwner} expired={expired} hasKey={!!me} />
      <Activity log={log} />
    </div>
  )
}

function Side({ name, k, sold, out, cap }: { name: string; k: bigint; sold: bigint; out: bigint; cap: bigint }) {
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <b className="text-base">
          {name} <span className="font-semibold">at {fmtCents(k)}</span>
        </b>
        <span>
          <b>{fmtTokens(out)}</b> out · {fmtTokens(sold)} sold · cap {fmtTokens(cap)}
        </span>
      </div>
      <CapBar out={out} sold={sold} cap={cap} label={`${name}: ${fmtTokens(out)} outstanding, ${fmtTokens(sold)} sold, cap ${fmtTokens(cap)}`} />
    </div>
  )
}

function Stat({ label, value, className = '' }: { label: string; value: string; className?: string }) {
  return (
    <div className={`min-w-0 border-[3px] border-ink bg-paper p-3 ${className}`}>
      <dt className="text-xs font-bold text-rust">{label}</dt>
      <dd className="m-0 text-[clamp(15px,1.5vw,20px)] font-bold whitespace-nowrap">{value}</dd>
    </div>
  )
}

/** "Two wrongs made a right": pairs the escrow redeemed through pm-AMM, and the premiums earned. */
function PairsCounter({ o }: { o: OfferView }) {
  const { client } = useRageQuit()
  const prev = useRef(o.pairsRedeemed)
  const [flash, setFlash] = useState(0)
  useEffect(() => {
    if (o.pairsRedeemed > prev.current) setFlash((n) => n + 1)
    prev.current = o.pairsRedeemed
  }, [o.pairsRedeemed])
  const earned = premiumsEarned(o)
  return (
    <section aria-label="Two wrongs made a right" className="grid grid-cols-1 items-start gap-8 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="relative flex flex-col gap-3 border-4 border-ink bg-ink p-4 text-concrete shadow-[8px_8px_0_#FFC400] md:p-6">
        <div className="font-mono text-xs font-bold text-hazard">TWO WRONGS MADE A RIGHT · PAIRS REDEEMED</div>
        <div key={flash} className={`${flash ? 'uw-flash' : ''} -mx-2 flex flex-wrap items-baseline gap-x-4 px-2`}>
          <span className="font-stencil text-[72px] leading-none text-hazard md:text-[96px]">{fmtTokens(o.pairsRedeemed)}</span>
          <span className="font-mono text-base font-bold">pairs = {fmtUsd(o.pairsRedeemed)} credited to your escrow</span>
        </div>
        <p className="m-0 max-w-[60ch] text-[15px] leading-snug text-ash">
          Each time a YES holder and a NO holder both quit, the escrow ends up holding 1 YES + 1 NO and pm-AMM’s <code className="font-mono">redeem_pair</code>{' '}
          turns them into $1, inside the quitter’s exercise transaction. That cash is what pays the second quitter, which is why you reserve for one side
          and not both.
        </p>
        <p className="m-0 font-mono text-xs leading-snug text-dust">
          {o.pairsRedeemed === 0n
            ? 'No pairs yet: it takes a quit on both sides. '
            : 'The count is read from the offer account. '}
          {client.mode === 'mock'
            ? 'Simulated program: holders’ exits are replayed in your browser, so there is no on-chain redeem_pair tx to link yet.'
            : 'Each redeem_pair sits in the exercising holder’s transaction.'}
        </p>
      </div>
      <div className="flex flex-col gap-3 border-4 border-ink bg-white p-4 text-ink shadow-[8px_8px_0_#111] md:p-6">
        <div>
          <div className="font-mono text-xs font-bold text-rust">PREMIUMS EARNED</div>
          <div className="font-stencil text-[56px] leading-none">{fmtUsd(earned)}</div>
        </div>
        <p className="m-0 font-mono text-xs leading-snug text-rust">
          {fmtTokens(o.soldYes)} YES × {fmtCents(o.premiumYes)} + {fmtTokens(o.soldNo)} NO × {fmtCents(o.premiumNo)}. Paid straight to your wallet when
          each right is bought: it never sits in escrow and is not part of the reserve.
        </p>
      </div>
    </section>
  )
}

function Activity({ log }: { log: LogEntry[] }) {
  return (
    <Panel title="THIS SESSION" aside="transactions you sent from this page">
      {log.length === 0 ? (
        <p className="m-0 font-mono text-sm text-rust">Nothing yet. Deposits, withdrawals and reclaims you make here are listed with their tx.</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0 font-mono text-sm">
          {log.map((l) => (
            <li key={l.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-b-2 border-dashed border-ink pb-2 last:border-0 last:pb-0">
              <span>
                <span className="text-rust">{new Date(l.at).toLocaleTimeString([], { hour12: false })}</span> <b>{l.label}</b>
              </span>
              {l.tx.explorerUrl ? (
                <a href={l.tx.explorerUrl} target="_blank" rel="noreferrer" className="font-bold text-ink underline hover:text-alarm">
                  {shortAddr(l.tx.signature)} ↗ Solscan
                </a>
              ) : (
                <span className="font-bold">
                  <span className="bg-ink px-1.5 py-0.5 text-xs text-hazard">SIMULATED</span> <span className="text-rust">{shortAddr(l.tx.signature)}</span>
                </span>
              )}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  )
}
