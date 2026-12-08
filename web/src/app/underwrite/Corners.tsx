import { Fragment } from 'react'
import { fmtUsd } from '../ui/units'
import { corners, type CornerInputs } from './lib'

/**
 * The four exercise corners from SPEC §2 (cash out − pairs redeemed), the same table the landing's
 * reserve inspection report shows, but computed from real offer numbers. The binding corner is
 * flagged; the reserve itself always comes from core's `requiredReserve`, not from this table.
 */
export default function Corners({ inputs }: { inputs: CornerInputs }) {
  const rows = corners(inputs)
  let max = 0n
  for (const r of rows) if (r.net > max) max = r.net
  return (
    <div className="flex flex-col gap-1.5 font-mono text-[15px]">
      <div className="border-t-2 border-dashed border-ink pt-3 font-bold">Corner check (cash out − pairs redeemed)</div>
      {rows.map((r) => {
        const binding = max > 0n && r.net === max
        return (
          <Fragment key={r.label}>
            <div className={`flex flex-wrap justify-between gap-x-4 ${binding ? '-mx-2 bg-hazard px-2 font-bold' : ''}`}>
              <span>
                {r.label}
                {binding && <span className="ml-2 text-xs">◄ binding</span>}
              </span>
              <span className={r.net > 0n ? 'font-bold' : ''}>
                {r.pairs > 0n && r.cash > 0n ? `${fmtUsd(r.cash)} − ${fmtUsd(r.pairs)} = ` : ''}
                {r.cash === 0n && r.pairs === 0n ? '$0' : fmtUsd(r.net)}
              </span>
            </div>
          </Fragment>
        )
      })}
    </div>
  )
}
