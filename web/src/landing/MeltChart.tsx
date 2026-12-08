import { useMemo, useState } from 'react'
import { ammPays, CROSSOVER_T, FLOOR_USD, fmtClock, T_MAX, T_MIN } from './melt'
import { Wrap } from './parts'

// Chart space: x 40..960 maps 15:00 → 0:10 left; y 340..40 maps $0 → $500.
const X = (t: number) => 40 + ((T_MAX - t) / (T_MAX - T_MIN)) * 920
const Y = (v: number) => 340 - (v / 500) * 300
const pt = (t: number) => `${X(t).toFixed(1)} ${Y(ammPays(t)).toFixed(1)}`

export default function MeltChart() {
  const [t, setT] = useState(230)
  const { line, loss } = useMemo(() => {
    const pts = Array.from({ length: 81 }, (_, j) => pt(T_MAX - ((T_MAX - T_MIN) * j) / 80))
    const lp = Array.from({ length: 61 }, (_, j) => pt(CROSSOVER_T - ((CROSSOVER_T - T_MIN) * j) / 60))
    const yFloor = Y(FLOOR_USD)
    return {
      line: 'M' + pts.join(' L'),
      loss: `M${X(CROSSOVER_T).toFixed(1)} ${yFloor} L${lp.join(' L')} L${X(T_MIN).toFixed(1)} ${yFloor} Z`,
    }
  }, [])
  const amm = ammPays(t)
  const wins = amm < FLOOR_USD

  return (
    <section id="melt" className="scroll-mt-4">
      <Wrap className="flex flex-col gap-12 py-20 md:py-28">
        <div className="flex flex-wrap items-end justify-between gap-8">
          <h2 className="stencil-h2 max-w-[780px]">The pool drains exactly when you want out.</h2>
          <p className="m-0 max-w-[400px] text-lg leading-[1.55] text-ash">
            pm-AMM shrinks its depth with √(time left), by design. Drag the clock on a real devnet market and watch the exit
            price sink under the floor.
          </p>
        </div>

        <div className="flex flex-wrap items-stretch gap-10">
          <div className="min-w-0 flex-[999_1_640px] border-2 border-rust bg-char p-4 md:p-6">
            <svg
              viewBox="0 0 1000 380"
              className="block h-auto w-full"
              role="img"
              aria-label={`AMM payout for 1,000 YES falls from $457 at 15 minutes left to $53 at 10 seconds left, crossing the $${FLOOR_USD} floor at about ${fmtClock(CROSSOVER_T)} left`}
            >
              <line x1="40" y1="340" x2="960" y2="340" stroke="#3A332C" strokeWidth="1" />
              <path d={loss} fill="rgba(255,90,31,.18)" />
              <rect x="40" y={Y(FLOOR_USD) - 6} width="920" height="12" fill="#FFC400" />
              <text x="956" y={Y(FLOOR_USD) - 16} textAnchor="end" fill="#FFC400" fontFamily="IBM Plex Mono, monospace" fontSize="15" fontWeight="700">
                RAGE QUIT FLOOR ${FLOOR_USD}
              </text>
              <path d={line} fill="none" stroke="#FF5A1F" strokeWidth="5" strokeLinejoin="round" />
              <text x="44" y="28" fill="#FF8A4C" fontFamily="IBM Plex Mono, monospace" fontSize="15" fontWeight="700">
                AMM PAYOUT
              </text>
              <line x1={X(t)} y1="20" x2={X(t)} y2="340" stroke="#EFECE4" strokeWidth="2" strokeDasharray="4 6" />
              <circle cx={X(t)} cy={Y(amm)} r="11" fill="#EFECE4" stroke="#0E0C0A" strokeWidth="4" />
              <text x="40" y="368" fill="#CFCABE" fontFamily="IBM Plex Mono, monospace" fontSize="14">15:00 LEFT</text>
              <text x="960" y="368" fill="#CFCABE" fontFamily="IBM Plex Mono, monospace" fontSize="14" textAnchor="end">0:10 LEFT</text>
            </svg>
            <label className="mt-4 flex flex-col gap-2.5 font-mono text-[13px] font-semibold text-ash">
              DRAG THE CLOCK
              <input
                type="range"
                min={0}
                max={T_MAX - T_MIN}
                step={1}
                value={T_MAX - t}
                onChange={(e) => setT(T_MAX - Number(e.target.value))}
                aria-valuetext={`${fmtClock(t)} left, AMM pays $${Math.round(amm)}`}
                className="h-7 w-full cursor-grab active:cursor-grabbing"
              />
            </label>
          </div>

          <div className="flex flex-[1_1_300px] flex-col gap-[18px] font-mono" aria-live="polite">
            <div className="text-sm font-semibold text-ash">
              WITH <span className="text-hazard">{fmtClock(t)}</span> LEFT, SELLING 1,000 YES
            </div>
            <Readout label="AMM PAYS" value={`$${Math.round(amm)}`} color="text-ember" />
            <Readout label="RAGE QUIT PAYS" value={`$${FLOOR_USD}`} color="text-hazard" />
            <div className={`px-4 py-3.5 text-[15px] font-bold ${wins ? 'bg-alarm text-white' : 'bg-soot text-ash'}`}>
              {wins ? `RAGE QUIT PAYS $${Math.round(FLOOR_USD - amm)} MORE` : 'AMM STILL PAYS MORE. SELL THERE.'}
            </div>
            <p className="m-0 font-sans text-[13px] leading-normal text-dust">
              Projected from a live devnet market's reserves (79% YES), price held constant, net of pm-AMM's 2% fee.
            </p>
          </div>
        </div>
      </Wrap>
    </section>
  )
}

function Readout({ label, value, color }: { label: string; value: string; color: string }) {
  return (
    <div className="flex flex-col gap-1.5 border-t-2 border-rust pt-[18px]">
      <span className="text-[13px] text-ash">{label}</span>
      <span className={`text-[60px] font-bold leading-none tabular-nums ${color}`}>{value}</span>
    </div>
  )
}
