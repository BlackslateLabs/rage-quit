import { capitalSavedPct } from '@rage-quit/core'
import type { OfferView } from '../rq/types'
import { fmtCents, fmtCountdown, fmtUsd, shortAddr } from '../ui/units'

/** Left column: every offer on this market, yours highlighted, plus the "new offer" entry. */
export default function OffersList({
  offers,
  me,
  now,
  selected,
  onSelect,
}: {
  offers: OfferView[] | null
  me: string | null
  now: number
  /** offer address, or 'new' */
  selected: string
  onSelect: (id: string) => void
}) {
  return (
    <nav aria-label="Offers on this market" className="flex flex-col gap-4">
      <button
        type="button"
        onClick={() => onSelect('new')}
        aria-pressed={selected === 'new'}
        className={`flex cursor-pointer items-center justify-between gap-3 border-4 border-ink px-4 py-3.5 text-left font-sans text-lg font-black shadow-[6px_6px_0_#111] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 ${
          selected === 'new' ? 'bg-hazard text-ink' : 'bg-white text-ink'
        }`}
      >
        <span>+ New offer</span>
        <span className="font-mono text-xs font-bold">{selected === 'new' ? 'EDITING' : 'SELL RIGHTS'}</span>
      </button>

      <div className="flex items-baseline justify-between border-b-[3px] border-ink pb-1.5 font-mono text-xs font-bold tracking-wide uppercase">
        <span>Offers on this market</span>
        <span>{offers ? offers.length : '…'}</span>
      </div>

      {offers === null && <p className="m-0 font-mono text-sm text-rust">Loading offers…</p>}
      {offers?.length === 0 && (
        <p className="m-0 border-[3px] border-dashed border-ink p-4 font-mono text-sm leading-snug text-rust">
          Nobody has underwritten this market yet. Create the first offer on the right.
        </p>
      )}

      <ul className="m-0 flex list-none flex-col gap-4 p-0">
        {offers?.map((o) => {
          const mine = !!me && o.underwriter === me
          const on = selected === o.address
          const left = o.expiryTs - now
          const expired = left <= 0
          return (
            <li key={o.address}>
              <button
                type="button"
                onClick={() => onSelect(o.address)}
                aria-pressed={on}
                className={`flex w-full cursor-pointer flex-col gap-2 border-4 p-3.5 text-left font-mono text-sm text-ink shadow-[5px_5px_0_#111] transition-transform hover:-translate-x-0.5 hover:-translate-y-0.5 ${
                  on ? 'border-ink bg-hazard' : mine ? 'border-ink bg-hazard-light' : 'border-ink bg-white'
                }`}
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="font-bold">OFFER {shortAddr(o.address)}</span>
                  <span
                    className={`px-2 py-0.5 text-[11px] font-bold ${
                      mine ? 'bg-ink text-hazard' : 'border-2 border-ink bg-transparent text-ink'
                    }`}
                  >
                    {mine ? 'YOURS' : `BY ${shortAddr(o.underwriter)}`}
                  </span>
                </span>
                <span className="flex justify-between gap-2">
                  <span>Floors</span>
                  <b>
                    YES {fmtCents(o.kYes)} · NO {fmtCents(o.kNo)}
                  </b>
                </span>
                <span className="flex justify-between gap-2">
                  <span>Reserve / naive</span>
                  <b>
                    {fmtUsd(o.required, 0)} / {fmtUsd(o.naive, 0)}
                    {o.naive > o.required && <span className="text-exit" title="capital saved vs two separate puts"> −{capitalSavedPct(o.required, o.naive).toFixed(0)}%</span>}
                  </b>
                </span>
                <span className="flex justify-between gap-2">
                  <span>{expired ? 'Status' : 'Expires in'}</span>
                  <b className={expired ? 'text-alarm' : ''}>{expired ? 'EXPIRED' : fmtCountdown(left)}</b>
                </span>
              </button>
            </li>
          )
        })}
      </ul>
    </nav>
  )
}
