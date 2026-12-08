import type { OfferView, RightView } from '../rq/types'
import { fmtCents, fmtTokens, fmtUsd } from '../ui/units'
import { Panel } from './ui'

export default function RightsPanel({ offer, rights, walletReady }: { offer: OfferView | null; rights: RightView | null; walletReady: boolean }) {
  return (
    <Panel id="rights-h" label="5 · YOUR RIGHTS" aside={offer ? 'on the selected offer' : undefined}>
      {!offer ? (
        <p className="m-0 font-mono text-[13px] text-dust">Pick an offer first.</p>
      ) : !walletReady ? (
        <p className="m-0 font-mono text-[13px] text-dust">Wallet not ready yet.</p>
      ) : (
        <div className="grid grid-cols-2 gap-3 font-mono">
          {(['yes', 'no'] as const).map((s) => {
            const amount = rights ? rights[s] : null
            const k = s === 'yes' ? offer.kYes : offer.kNo
            return (
              <div key={s} className={`flex flex-col gap-1 border-2 p-3 ${amount && amount > 0n ? 'border-hazard bg-pit' : 'border-rust bg-pit'}`}>
                <span className="text-[12px] font-semibold text-ash">{s.toUpperCase()} RIGHTS</span>
                <span className={`text-[28px] font-bold leading-none tabular-nums ${amount && amount > 0n ? 'text-hazard' : 'text-dust'}`}>
                  {amount === null ? '…' : fmtTokens(amount)}
                </span>
                <span className="text-[12px] text-dust tabular-nums">
                  {amount === null ? ' ' : `worth ${fmtUsd((amount * k) / 1_000_000n)} at ${fmtCents(k)}`}
                </span>
              </div>
            )
          })}
        </div>
      )}
    </Panel>
  )
}
