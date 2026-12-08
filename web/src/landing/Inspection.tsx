import type { ReactNode } from 'react'
import { Wrap } from './parts'

// The SPEC §2 example: 1,000 YES + 1,000 NO rights at 40¢ each, empty inventory.
// Required reserve = max over the four exercise corners of (cash out − pairs redeemed).

export default function Inspection() {
  return (
    <section className="border-b-4 border-ink bg-hazard text-ink">
      <Wrap className="flex flex-wrap items-center gap-14 py-20 md:py-26">
        <div className="flex min-w-0 flex-[1_1_380px] flex-col gap-6">
          <h2 className="stencil-h2">Half the collateral. Fully covered.</h2>
          <p className="m-0 text-lg font-medium leading-[1.55]">
            The program reserves for the worst exercise path, not the sum of both sides. It checks the four corners on every buy
            and every exercise. Unsold capacity needs nothing.
          </p>
          <div className="flex flex-wrap items-baseline gap-4">
            <span className="font-stencil text-[96px] leading-none">50%</span>
            <span className="text-[17px] font-bold">less collateral than two separate puts</span>
          </div>
        </div>

        <div className="relative flex min-w-0 flex-[1_1_520px] flex-col gap-3 border-4 border-ink bg-white p-6 font-mono text-[15px] shadow-[12px_12px_0_#111] md:p-8">
          <div className="flex justify-between gap-4 border-b-[3px] border-ink pb-3 font-bold">
            <span>RESERVE INSPECTION REPORT</span>
            <span>OFFER · DEMO</span>
          </div>
          <Row k="Rights sold" v="1,000 YES · 1,000 NO" bold />
          <Row k="Strikes" v="40¢ · 40¢" bold />
          <div className="border-t-2 border-dashed border-ink pt-3 font-bold">Corner check (cash out − pairs redeemed)</div>
          <Row k="nobody quits" v="$0" />
          <Row k="only YES quits" v="$400" bold />
          <Row k="only NO quits" v="$400" bold />
          <Row k="both quit" v="$800 − $1,000 = −$200" />
          <div className="flex justify-between gap-4 border-t-[3px] border-ink pt-3">
            <span>Without netting</span>
            <s>$800</s>
          </div>
          <div className="flex justify-between gap-4 text-[22px] font-bold">
            <span>Required reserve</span>
            <span className="text-alarm">$400</span>
          </div>
          <div
            aria-hidden="true"
            style={{ transform: 'rotate(-12deg)' }}
            className="absolute right-7 bottom-[76px] animate-stamp border-[6px] border-alarm bg-white/70 px-[18px] py-1.5 font-stencil text-[44px] tracking-[2px] text-alarm"
          >
            PASSED
          </div>
        </div>
      </Wrap>
    </section>
  )
}

function Row({ k, v, bold = false }: { k: ReactNode; v: ReactNode; bold?: boolean }) {
  return (
    <div className="flex justify-between gap-4">
      <span>{k}</span>
      <span className={bold ? 'font-bold' : ''}>{v}</span>
    </div>
  )
}
