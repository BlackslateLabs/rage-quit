import { useEffect, useRef, useState, type ReactNode } from 'react'
import { WarnSign } from '../../landing/parts'
import { useRageQuit } from '../rq/RageQuitProvider'
import type { OfferView } from '../rq/types'
import { useToast } from '../ui/toast'
import { fmtUsd, USDC } from '../ui/units'
import { ERROR_MEANING, errInfo, hex, type ErrInfo } from './lib'
import { Btn, Stamp } from './ui'

const OVERSHOOT = 25n * USDC

interface Attempt {
  amount: bigint
  escrow: bigint
  required: bigint
  info: ErrInfo
  simulated: boolean
  n: number
}

/**
 * The scripted safety moment (SPEC §6, 1:40-2:10): ask the program to release more USDC than the
 * reserve allows and show it refusing. Uses the real client call, so whatever the client rejects
 * with is what is shown. Never fakes a rejection.
 */
export default function SafetyDemo({ o, isOwner, expired, hasKey }: { o: OfferView; isOwner: boolean; expired: boolean; hasKey: boolean }) {
  const { client } = useRageQuit()
  const toast = useToast()
  const [busy, setBusy] = useState(false)
  const [attempt, setAttempt] = useState<Attempt | null>(null)
  const [shaking, setShaking] = useState(false)
  const count = useRef(0)
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])

  const amount = o.withdrawable + OVERSHOOT
  const disabledWhy = !hasKey
    ? 'Connect a wallet first.'
    : !isOwner
      ? 'Only the offer’s underwriter can send a withdraw, so the program would stop this for the wrong reason (Unauthorized). Create your own offer and fund it to run the demo.'
      : expired
        ? 'This offer has expired: the reserve is released and everything can be withdrawn. Run the demo on a live offer.'
        : null

  async function go() {
    if (disabledWhy || busy) return
    setBusy(true)
    const snap = { escrow: o.escrowUsdc, required: o.required }
    try {
      await client.withdraw(o.address, amount)
      // Should be impossible before expiry. If it happens, say so loudly instead of staging a rejection.
      toast({ tone: 'info', title: 'Withdraw went through', body: `${fmtUsd(amount)} was above the reserve line but the offer had just expired.` })
    } catch (e) {
      const info = errInfo(e)
      count.current += 1
      setAttempt({ amount, ...snap, info, simulated: client.mode === 'mock', n: count.current })
      setShaking(true)
      clearTimeout(timer.current)
      timer.current = setTimeout(() => setShaking(false), 450)
      toast({ tone: 'error', title: `Rejected: ${info.code}`, body: ERROR_MEANING[info.code] ?? info.message })
    } finally {
      setBusy(false)
    }
  }

  const a = attempt
  const unchanged = a ? o.escrowUsdc === a.escrow : true

  return (
    <section
      aria-label="Safety demo"
      className={`relative overflow-hidden border-4 border-ink bg-pit text-concrete shadow-[8px_8px_0_#111] ${shaking ? 'animate-shake' : ''}`}
    >
      {a && <div key={a.n} aria-hidden="true" className="pointer-events-none absolute inset-0 animate-alarm bg-alarm" />}
      <div className="hazard-tape h-3.5 border-b-[3px] border-ink" aria-hidden="true" />
      <div className="relative flex flex-col gap-5 p-4 md:p-6">
        <div className="flex flex-wrap items-center gap-4">
          <WarnSign />
          <div className="min-w-0 flex-1 basis-64">
            <div className="font-mono text-xs font-bold text-hazard">SAFETY DEMO · PROP FOR THE VIDEO</div>
            <h2 className="m-0 font-stencil text-[28px] leading-none md:text-[34px]">Try to withdraw below the reserve</h2>
          </div>
        </div>
        <p className="m-0 max-w-[68ch] text-[15px] leading-snug text-ash">
          Asks the program to release <b className="font-mono text-concrete">{fmtUsd(amount)}</b>: the {fmtUsd(o.withdrawable)} you can really withdraw plus{' '}
          {fmtUsd(OVERSHOOT)} more than the reserve allows. The escrow must always cover every exit it has sold, so this has to fail and your funds must
          not move.
        </p>

        {!disabledWhy && o.required === 0n && (
          <p className="m-0 border-2 border-hazard p-2 font-mono text-xs leading-snug text-hazard">
            Heads up for the video: no rights are outstanding yet, so the reserve is $0 and this only trips on “more than the escrow holds”. Let a holder buy a
            right on the Market page first and the rejection is about the reserve itself.
          </p>
        )}
        <div className="flex flex-wrap items-center gap-4">
          <Btn tone="alarm" onClick={() => void go()} disabled={!!disabledWhy || busy} aria-describedby={disabledWhy ? 'uw-safety-why' : undefined}>
            {busy ? 'Sending withdraw…' : 'Try to withdraw below the reserve'}
          </Btn>
          {disabledWhy && (
            <p id="uw-safety-why" className="m-0 min-w-0 flex-1 basis-64 font-mono text-xs leading-snug text-dust">
              {disabledWhy}
            </p>
          )}
        </div>

        {a && (
          <div aria-live="assertive" className="relative border-[3px] border-alarm bg-char p-4 pt-10 font-mono md:pt-4 text-[14px] leading-relaxed">
            <div className="absolute -top-5 right-3 md:right-8" key={a.n}>
              <Stamp size="text-[34px]" className="!bg-pit/80">
                REJECTED
              </Stamp>
            </div>
            <Line d={0}>
              <span className="text-dust">&gt;</span> withdraw(amount = <b>{fmtUsd(a.amount)}</b>)
            </Line>
            <Line d={1}>
              <span className="text-dust">&nbsp;&nbsp;</span>escrow now {fmtUsd(a.escrow)} · required reserve {fmtUsd(a.required)}
            </Line>
            <Line d={2}>
              <span className="text-dust">&nbsp;&nbsp;</span>escrow after = {fmtUsd(a.escrow)} − {fmtUsd(a.amount)} = <b className="text-alarm">{fmtUsd(a.escrow - a.amount)}</b>{' '}
              {a.required > 0n ? `< ${fmtUsd(a.required)} required` : '(more than the escrow holds)'}
            </Line>
            <Line d={3}>
              <span className="font-bold text-alarm">
                ✕ {a.info.code}
                {a.info.number !== null && ` · Anchor error ${a.info.number} (${hex(a.info.number)})`}
              </span>
            </Line>
            <Line d={4}>
              <span className="text-ash">{ERROR_MEANING[a.info.code] ?? a.info.message}.</span>
            </Line>
            <Line d={5}>
              <span className={unchanged ? 'text-hazard' : 'text-ember'}>
                {unchanged ? `✓ nothing moved: escrow still ${fmtUsd(o.escrowUsdc)}` : `escrow is now ${fmtUsd(o.escrowUsdc)} (changed since the attempt)`}
              </span>
            </Line>
            <p className="m-0 mt-3 border-t border-rust pt-2 text-xs text-dust">
              {a.simulated
                ? 'SIMULATED · the program’s exact InsufficientReserve check, run in your browser. No transaction was sent.'
                : 'Rejected by the program during simulation. No transaction landed and no funds moved.'}
            </p>
          </div>
        )}
      </div>
    </section>
  )
}

function Line({ d, children }: { d: number; children: ReactNode }) {
  return (
    <div className="animate-line-in" style={{ animationDelay: `${d * 140}ms` }}>
      {children}
    </div>
  )
}
