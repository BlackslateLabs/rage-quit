import { capitalSavedPct, naiveReserve } from '@rage-quit/core'
import type { OfferView } from '../rq/types'
import { fmtCents, fmtTokens, fmtUsd } from '../ui/units'
import Corners from './Corners'
import { reserveAtCaps } from './lib'
import { Stamp } from './ui'

const pct = (n: bigint, max: bigint) => (max > 0n ? Math.min(100, Number((n * 10_000n) / max) / 100) : 0)
const savedText = (p: number) => `${p.toFixed(p % 1 ? 1 : 0)}%`

/**
 * The live RESERVE INSPECTION REPORT: corner check, required vs naive vs escrow bars, capital saved,
 * and the invariant stamp (escrow USDC >= required).
 */
export default function ReservePanel({ o, expired }: { o: OfferView; expired: boolean }) {
  const holds = o.escrowUsdc >= o.required
  const savedNow = capitalSavedPct(o.required, o.naive)
  const atCaps = reserveAtCaps(o)
  const naiveAtCaps = naiveReserve({ outYes: o.capYes, outNo: o.capNo, kYes: o.kYes, kNo: o.kNo })
  const savedCaps = capitalSavedPct(atCaps, naiveAtCaps)
  const scale = [o.naive, o.required, o.escrowUsdc].reduce((a, b) => (b > a ? b : a), 1n)
  const requiredPct = pct(o.required, scale)

  return (
    <section
      aria-label="Reserve inspection report"
      className="relative flex flex-col gap-3 border-4 border-ink bg-white p-4 font-mono text-[15px] text-ink shadow-[8px_8px_0_#111] md:p-6"
    >
      <div className="flex flex-wrap justify-between gap-x-4 border-b-[3px] border-ink pb-3 font-bold">
        <span>RESERVE INSPECTION REPORT</span>
        <span>OFFER · LIVE</span>
      </div>

      <div className="flex flex-wrap justify-between gap-x-4 font-bold">
        <span>Rights outstanding</span>
        <span>
          {fmtTokens(o.outYes)} YES · {fmtTokens(o.outNo)} NO
        </span>
      </div>
      <div className="flex flex-wrap justify-between gap-x-4 font-bold">
        <span>Floors</span>
        <span>
          {fmtCents(o.kYes)} · {fmtCents(o.kNo)}
        </span>
      </div>
      <div className="flex flex-wrap justify-between gap-x-4">
        <span>Escrow inventory</span>
        <span>
          {fmtTokens(o.escrowYes)} YES · {fmtTokens(o.escrowNo)} NO
        </span>
      </div>

      <Corners inputs={{ outYes: o.outYes, outNo: o.outNo, invYes: o.escrowYes, invNo: o.escrowNo, kYes: o.kYes, kNo: o.kNo }} />

      {/* ---- required vs naive vs escrow ---- */}
      <div className="mt-2 flex flex-col gap-3 border-t-[3px] border-ink pt-4">
        <div className="relative flex flex-col gap-3">
          <Bar label="Without netting (two separate puts)" value={o.naive} width={pct(o.naive, scale)} kind="naive" />
          <Bar label="Required reserve (rage_quit)" value={o.required} width={requiredPct} kind="required" />
          <Bar label="Escrow USDC (what you hold)" value={o.escrowUsdc} width={pct(o.escrowUsdc, scale)} kind={holds || expired ? 'escrow' : 'short'} />
          {/* the reserve line, drawn across all three bars */}
          <div
            aria-hidden="true"
            hidden={o.required === 0n}
            className="pointer-events-none absolute top-5 -bottom-1 w-0 border-l-[3px] border-dashed border-alarm"
            style={{ left: `${requiredPct}%` }}
          />
        </div>

        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="border-[3px] border-ink bg-hazard p-3">
            <div className="text-xs font-bold">CAPITAL SAVED · RIGHT NOW</div>
            <div className="font-stencil text-[56px] leading-none">{o.naive > 0n ? savedText(savedNow) : '—'}</div>
            <div className="mt-1 text-xs leading-snug font-semibold">
              {o.naive === 0n
                ? 'No rights outstanding yet.'
                : savedNow === 0
                  ? 'Only one side is outstanding, so nothing nets yet.'
                  : `${fmtUsd(o.required)} reserved instead of ${fmtUsd(o.naive)}.`}
            </div>
          </div>
          <div className="border-[3px] border-ink bg-paper p-3">
            <div className="text-xs font-bold">AT FULL CAPS ({fmtTokens(o.capYes)} + {fmtTokens(o.capNo)})</div>
            <div className="font-stencil text-[56px] leading-none">{naiveAtCaps > 0n ? savedText(savedCaps) : '—'}</div>
            <div className="mt-1 text-xs leading-snug font-semibold">
              {fmtUsd(atCaps)} reserved instead of {fmtUsd(naiveAtCaps)} once both sides are sold and unredeemed.
            </div>
          </div>
        </div>
      </div>

      {/* ---- invariant ---- */}
      <div className="mt-2 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t-[3px] border-ink pt-4">
        <div className="min-w-0 flex-1 basis-60">
          <div className="text-xs font-bold">INVARIANT · escrow USDC ≥ required reserve</div>
          <div className="text-[20px] font-bold">
            {fmtUsd(o.escrowUsdc)} <span className={holds ? 'text-exit' : 'text-alarm'}>{holds ? '≥' : '<'}</span> {fmtUsd(o.required)}
          </div>
          <div className="mt-1 text-xs leading-snug text-rust">
            {expired
              ? 'Expired: exercise is closed, so nothing is owed. Reclaim the escrow below.'
              : holds
                ? `Checked by the program after every buy, exercise and withdraw. Headroom: ${fmtUsd(o.escrowUsdc - o.required)}.`
                : 'Escrow is below the reserve. Deposit to keep selling and exits covered.'}
          </div>
        </div>
        <div className="w-[210px] flex-none self-end pr-3 pb-2 pl-2" key={expired ? 'x' : holds ? 'p' : 'f'}>
          {expired ? (
            <Stamp tone="ink" size="text-[30px]">EXPIRED</Stamp>
          ) : holds ? (
            <Stamp>PASSED</Stamp>
          ) : (
            <Stamp size="text-[30px]">UNDER-FUNDED</Stamp>
          )}
        </div>
      </div>
    </section>
  )
}

function Bar({ label, value, width, kind }: { label: string; value: bigint; width: number; kind: 'naive' | 'required' | 'escrow' | 'short' }) {
  const fill =
    kind === 'naive'
      ? 'border-ink bg-white [background-image:repeating-linear-gradient(-45deg,transparent_0_6px,rgba(17,17,17,.35)_6px_8px)]'
      : kind === 'required'
        ? 'border-ink bg-hazard'
        : kind === 'escrow'
          ? 'border-ink bg-exit'
          : 'border-ink bg-alarm'
  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-wrap justify-between gap-x-3 text-[13px] font-bold">
        <span>{label}</span>
        <span className={kind === 'naive' ? 'line-through decoration-2' : ''}>{fmtUsd(value)}</span>
      </div>
      <div className="h-6 w-full border-[3px] border-ink bg-concrete">
        <div className={`h-full border-r-[3px] transition-[width] duration-500 ${fill}`} style={{ width: `${width}%`, borderRightWidth: width > 0 ? 3 : 0 }} />
      </div>
    </div>
  )
}
