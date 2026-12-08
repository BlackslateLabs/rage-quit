import type { ReactNode } from 'react'
import { useReducedMotion, Wrap } from './parts'

const MONO = 'IBM Plex Mono, monospace'
const STENCIL = 'Saira Stencil One, Impact, sans-serif'
const LEFT = 'M300 160 L390 160 L390 320 L480 320'
const RIGHT = 'M900 160 L810 160 L810 320 L720 320'
const DUR = '6s'

export default function EvacuationPlan() {
  return (
    <section id="plan" className="scroll-mt-4 border-y-4 border-ink bg-concrete text-ink">
      <Wrap className="flex flex-col gap-10 py-20 md:py-26">
        <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-6">
          <h2 className="stencil-h2">
            Evacuation plan:
            <br />
            <span className="text-alarm">two wrongs make a right.</span>
          </h2>
          <p className="m-0 max-w-[420px] text-lg leading-[1.55]">
            A YES holder and a NO holder both quit into one escrow. pm-AMM's <code className="font-mono font-semibold">redeem_pair</code>{' '}
            melts 1 YES + 1 NO into $1 inside the exercise transaction, so the underwriter only reserves for the larger side.
          </p>
        </div>

        <div className="flex flex-wrap items-stretch gap-8">
          <div
            className="min-w-0 flex-[999_1_640px] border-4 border-ink bg-paper p-2 md:p-4"
            style={{
              backgroundImage:
                'linear-gradient(rgba(17,17,17,.06) 1px, rgba(0,0,0,0) 1px), linear-gradient(90deg, rgba(17,17,17,.06) 1px, rgba(0,0,0,0) 1px)',
              backgroundSize: '24px 24px',
            }}
          >
            <FloorPlan />
          </div>
          <ol className="m-0 flex flex-[1_1_300px] list-none flex-col border-4 border-ink bg-white p-0">
            <Step n={1} tone="bg-exit text-white">
              <strong>YES holder quits</strong> at 40¢. Escrow pays $400 and now holds 1,000 YES.
            </Step>
            <Step n={2} tone="bg-exit text-white">
              <strong>NO holder quits</strong> with the escrow at $0 cash. Not a problem.
            </Step>
            <Step n={3} tone="bg-[#FF7A1F] text-ink">
              <strong>redeem_pair fires first:</strong> 1,000 YES + 1,000 NO melt into $1,000.
            </Step>
            <Step n={4} tone="bg-alarm text-white" last>
              <strong>NO holder gets $400.</strong> Escrow ends at $600: the $400 deposit plus $200.
            </Step>
          </ol>
        </div>
      </Wrap>
    </section>
  )
}

function Step({ n, tone, last = false, children }: { n: number; tone: string; last?: boolean; children: ReactNode }) {
  return (
    <li className={`flex gap-4 p-[22px] ${last ? '' : 'border-b-[3px] border-ink'}`}>
      <span className={`grid h-9 w-9 flex-none place-items-center font-mono font-bold ${tone}`}>{n}</span>
      <span className="text-base leading-normal">{children}</span>
    </li>
  )
}

function FloorPlan() {
  const still = useReducedMotion()
  return (
    <svg
      viewBox="0 0 1200 640"
      className="block h-auto w-full"
      role="img"
      aria-label="Floor plan: a YES holder and a NO holder run down separate exit corridors into the molten escrow, merge, and a one-dollar ingot moves into the vault"
    >
      <defs>
        <linearGradient id="rqLava" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#FFC24B" />
          <stop offset=".5" stopColor="#FF7A1F" />
          <stop offset="1" stopColor="#C42800" />
        </linearGradient>
      </defs>
      <g fill="none" strokeLinecap="square">
        <path d={LEFT} stroke="#111" strokeWidth="62" />
        <path d={LEFT} stroke="#F7F5EF" strokeWidth="52" />
        <path d={RIGHT} stroke="#111" strokeWidth="62" />
        <path d={RIGHT} stroke="#F7F5EF" strokeWidth="52" />
        <path d="M600 420 L600 500" stroke="#111" strokeWidth="62" />
        <path d="M600 410 L600 510" stroke="#F7F5EF" strokeWidth="52" />
        <path d={`${LEFT} ${RIGHT} M600 420 L600 500`} stroke="#0E7A3D" strokeWidth="3" strokeDasharray="10 12" />
      </g>
      <rect x="60" y="60" width="240" height="200" fill="#FFFFFF" stroke="#111" strokeWidth="5" />
      <rect x="900" y="60" width="240" height="200" fill="#FFFFFF" stroke="#111" strokeWidth="5" />
      <rect x="480" y="220" width="240" height="200" fill="url(#rqLava)" stroke="#111" strokeWidth="5" />
      <rect x="470" y="500" width="260" height="110" fill="#111" stroke="#111" strokeWidth="5" />
      <text x="180" y="100" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="18" fill="#111">YES HOLDER</text>
      <text x="1020" y="100" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="18" fill="#111">NO HOLDER</text>
      <text x="600" y="258" textAnchor="middle" fontFamily={STENCIL} fontSize="26" fill="#111">ESCROW</text>
      <text x="600" y="404" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="15" fill="#111">redeem_pair</text>
      <text x="600" y="548" textAnchor="middle" fontFamily={STENCIL} fontSize="30" fill="#FFC400">VAULT</text>
      <text x="600" y="584" textAnchor="middle" fontFamily={MONO} fontSize="15" fill="#EFECE4">$1.00 PER PAIR</text>
      <rect x="196" y="186" width="96" height="34" fill="#0E7A3D" />
      <text x="244" y="209" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="15" fill="#FFFFFF">EXIT →</text>
      <rect x="908" y="186" width="96" height="34" fill="#0E7A3D" />
      <text x="956" y="209" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="15" fill="#FFFFFF">← EXIT</text>
      <circle cx="120" cy="190" r="14" fill="#D7261E" />
      <circle cx="120" cy="190" r="14" fill="none" stroke="#D7261E" strokeWidth="3" className="animate-ping-ring" style={{ transformOrigin: '120px 190px' }} />
      <text x="120" y="236" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="13" fill="#D7261E">YOU ARE HERE</text>

      {still ? (
        <>
          <Runner side="YES" transform="translate(430 320)" />
          <Runner side="NO" transform="translate(770 320)" />
          <Ingot transform="translate(600 552)" />
        </>
      ) : (
        <>
          <circle cx="600" cy="320" r="10" fill="#FFF3C4" opacity="0">
            <animate attributeName="r" values="10;10;90;90" keyTimes="0;0.44;0.56;1" dur={DUR} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0;0;.95;0;0" keyTimes="0;0.44;0.48;0.6;1" dur={DUR} repeatCount="indefinite" />
          </circle>
          <g>
            <animateMotion path={`${LEFT} L600 320`} keyPoints="0;1;1" keyTimes="0;0.46;1" calcMode="linear" dur={DUR} repeatCount="indefinite" />
            <animate attributeName="opacity" values="1;1;0;0" keyTimes="0;0.46;0.5;1" dur={DUR} repeatCount="indefinite" />
            <Runner side="YES" />
          </g>
          <g>
            <animateMotion path={`${RIGHT} L600 320`} keyPoints="0;1;1" keyTimes="0;0.46;1" calcMode="linear" dur={DUR} repeatCount="indefinite" />
            <animate attributeName="opacity" values="1;1;0;0" keyTimes="0;0.46;0.5;1" dur={DUR} repeatCount="indefinite" />
            <Runner side="NO" />
          </g>
          <g opacity="0">
            <animateMotion path="M600 320 L600 552" keyPoints="0;0;1;1" keyTimes="0;0.55;0.82;1" calcMode="linear" dur={DUR} repeatCount="indefinite" />
            <animate attributeName="opacity" values="0;0;1;1;0" keyTimes="0;0.52;0.56;0.94;1" dur={DUR} repeatCount="indefinite" />
            <Ingot />
          </g>
        </>
      )}
    </svg>
  )
}

/** Running stick figure with a token tag. YES runs right, NO is mirrored. */
function Runner({ side, transform }: { side: 'YES' | 'NO'; transform?: string }) {
  const body =
    side === 'YES'
      ? 'M-2 -20 L-6 0 L-16 14 M-6 0 L6 8 L4 22 M-2 -16 L10 -8 L18 -14 M-2 -16 L-14 -8'
      : 'M2 -20 L6 0 L16 14 M6 0 L-6 8 L-4 22 M2 -16 L-10 -8 L-18 -14 M2 -16 L14 -8'
  return (
    <g transform={transform}>
      <circle cx="0" cy="-30" r="9" fill="#0E7A3D" />
      <path d={body} stroke="#0E7A3D" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" fill="none" />
      <rect x="-24" y="-66" width="48" height="22" fill="#111" />
      <text x="0" y="-50" textAnchor="middle" fontFamily={MONO} fontWeight="700" fontSize="13" fill="#FFC400">{side}</text>
    </g>
  )
}

function Ingot({ transform }: { transform?: string }) {
  return (
    <g transform={transform}>
      <path d="M-40 -18 L40 -18 L52 18 L-52 18 Z" fill="#F5B83A" stroke="#111" strokeWidth="4" />
      <text x="0" y="9" textAnchor="middle" fontFamily={STENCIL} fontSize="24" fill="#111">$1</text>
    </g>
  )
}
