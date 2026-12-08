import { Tag, Wrap } from './parts'

export default function WhatItIs() {
  return (
    <section className="border-b-4 border-ink bg-hazard text-ink">
      <Wrap className="flex flex-wrap items-center gap-x-12 gap-y-6 py-11">
        <Tag>WHAT IT IS</Tag>
        <p className="m-0 flex-[1_1_560px] text-[clamp(20px,2vw,26px)] font-bold leading-[1.4] text-pretty">
          A guaranteed, cash-backed exit price for any pm-AMM position. Underwriters escrow USDC and sell exit rights. You
          sell your YES or NO at the strike, however thin the pool gets.
        </p>
      </Wrap>
    </section>
  )
}
