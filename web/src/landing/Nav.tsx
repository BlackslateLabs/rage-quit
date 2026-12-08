import { Link } from '../router'
import { Wrap } from './parts'

export default function Nav() {
  return (
    <nav aria-label="Main">
      <Wrap className="flex flex-wrap items-center justify-between gap-4 py-5">
        <Link href="/" className="flex items-center gap-3 no-underline">
          <span aria-hidden="true" className="h-[34px] w-[34px] border-2 border-hazard" style={{ background: 'repeating-linear-gradient(-45deg,#FFC400 0 7px,#111 7px 14px)' }} />
          <span className="font-stencil text-2xl tracking-[1px] text-hazard">RAGE QUIT</span>
        </Link>
        <div className="flex flex-wrap items-center gap-x-7 gap-y-3 text-[15px] font-bold">
          <a href="#melt" className="hidden text-concrete no-underline hover:text-hazard sm:inline">The melt</a>
          <a href="#plan" className="hidden text-concrete no-underline hover:text-hazard sm:inline">Two wrongs</a>
          <a href="#button" className="hidden text-concrete no-underline hover:text-hazard sm:inline">The button</a>
          <Link href="/underwrite" className="text-concrete no-underline hover:text-hazard">Underwrite</Link>
          <Link href="/market" className="btn-alarm px-[18px] py-[11px]">Open demo market</Link>
        </div>
      </Wrap>
    </nav>
  )
}
