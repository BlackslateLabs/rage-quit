import { Link } from '../router'
import { Wrap } from './parts'

const REPO = 'https://github.com/BlackslateLabs/rage-quit'

export default function Footer() {
  return (
    <footer
      className="relative"
      style={{ background: 'radial-gradient(ellipse 80% 90% at 50% 125%, rgba(255,90,31,.4), rgba(14,12,10,0) 70%), #0E0C0A' }}
    >
      <div
        aria-hidden="true"
        className="h-10 animate-[stripes_3s_linear_infinite]"
        style={{ background: 'repeating-linear-gradient(-45deg,#FFC400 0 28px,#111 28px 56px)' }}
      />
      <Wrap className="flex flex-col items-center gap-8 pt-20 pb-14 text-center md:pt-26">
        <h2 className="m-0 font-stencil text-[clamp(48px,8vw,120px)] font-normal leading-[.92]">
          Don't sell into
          <br />
          <span className="text-hazard">the melt.</span>
        </h2>
        <Link href="/market" className="btn-alarm px-[34px] py-5 text-xl font-black">
          Open the demo market
        </Link>
        <div className="flex flex-wrap justify-center gap-x-6 gap-y-2 font-mono text-xs text-ash">
          <span>Solana devnet · built on pm-AMM · unaudited hackathon build</span>
          <a href={REPO} className="text-hazard hover:text-hazard-light" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
        </div>
      </Wrap>
    </footer>
  )
}
