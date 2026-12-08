import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import { compareExit, floorPayout, lEffAt, simulateSellOverTime, type MarketView } from '@rage-quit/core'
import type { Side } from '../rq/types'
import { fmtCountdown, fmtTokens, fmtUsd } from '../ui/units'
import { Panel } from './ui'

interface Props {
  view: MarketView
  side: Side
  amountRaw: bigint | null
  /** Strike of the selected offer for `side` (micro-USDC per token); null = no offer. */
  strikeMicro: bigint | null
  /** The selected offer's expiry (unix s): the floor does not exist after it. */
  expiryTs: number | null
}

const MONO = 'IBM Plex Mono, ui-monospace, monospace'
const clampWindow = (secs: number) => Math.min(3600, Math.max(120, secs))

function useWidth() {
  const ref = useRef<HTMLDivElement>(null)
  const [w, setW] = useState(720)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return
    const ro = new ResizeObserver(() => setW(Math.max(240, el.clientWidth)))
    ro.observe(el)
    setW(Math.max(240, el.clientWidth))
    return () => ro.disconnect()
  }, [])
  return [ref, w] as const
}

function niceMax(v: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(v)))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * pow >= v) return m * pow
  return 10 * pow
}

const money = (v: number) => (v >= 1000 ? `$${(v / 1000).toFixed(v % 1000 === 0 ? 0 : 1)}k` : `$${v % 1 === 0 ? v : v.toFixed(1)}`)

export default function MeltPanel({ view, side, amountRaw, strikeMicro, expiryTs }: Props) {
  const [boxRef, w] = useWidth()
  const [scrubLeft, setScrubLeft] = useState<number | null>(null)

  // The chart's x-range is fixed per market (last hour at most) so the curve doesn't rescale every second.
  const winRef = useRef<{ pda: string; W: number } | null>(null)
  const pda = view.pda.toBase58()
  if (!winRef.current || winRef.current.pda !== pda) winRef.current = { pda, W: clampWindow(view.secondsLeft) }
  const W = winRef.current.W

  const small = w < 520
  const H = small ? 330 : 410
  const m = { l: small ? 50 : 60, r: small ? 42 : 54, t: 44, b: 44 }
  const pw = w - m.l - m.r
  const ph = H - m.t - m.b
  const xOf = (left: number) => m.l + (1 - left / W) * pw

  const live = !view.resolved && view.secondsLeft >= 2
  const startLeft = Math.min(W, view.secondsLeft)
  const hasFloor = strikeMicro !== null && !!amountRaw
  const floorRaw = hasFloor ? floorPayout(amountRaw!, strikeMicro!) : 0n
  const floorUsd = Number(floorRaw) / 1e6
  const expLeft = expiryTs !== null ? Math.max(0, view.endTs - expiryTs) : 0 // seconds-left when the floor stops existing

  const sim = useMemo(() => {
    if (!amountRaw || amountRaw <= 0n || !live) return null
    const from = Math.max(view.asOf, view.endTs - W)
    return simulateSellOverTime(view, side, amountRaw, strikeMicro ?? 0n, 90, { fromTs: from, toTs: view.endTs - 1 })
  }, [view, side, amountRaw, strikeMicro, W, live])

  const midUsd = amountRaw ? (Number(amountRaw) * (side === 'yes' ? view.priceYes : view.priceNo)) / 1e6 : 0
  const yMax = niceMax(Math.max(floorUsd, midUsd, 1) * 1.12)
  const yOf = (usd: number) => m.t + ph * (1 - Math.min(usd, yMax) / yMax)

  // Depth L_eff as a fraction of launch depth (axis on the right).
  const launchL = lEffAt(view.lZero, view.endTs, view.startTs)
  const depthAt = (left: number) => (launchL > 0 ? lEffAt(view.lZero, view.endTs, view.endTs - left) / launchL : Math.sqrt(left / Math.max(1, view.endTs - view.startTs)))
  const depthTop = Math.max(0.0001, depthAt(W))
  const depthPath = useMemo(() => {
    const pts: string[] = []
    for (let i = 0; i <= 60; i++) {
      const left = W - (W * i) / 60
      pts.push(`${xOf(left).toFixed(1)} ${(m.t + ph * (1 - depthAt(left) / depthTop)).toFixed(1)}`)
    }
    return 'M' + pts.join(' L')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [W, w, H, view.lZero, view.endTs, view.startTs])

  // AMM line + the crossover with the floor (only while the floor exists).
  let ammPath = ''
  let lossPath = ''
  let cross: { left: number; already: boolean } | null = null
  if (sim) {
    const pts = sim.map((p) => [xOf(p.secondsLeft), yOf(p.ammUsdc)] as const)
    ammPath = 'M' + pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')
    if (hasFloor) {
      const valid = sim.map((p) => p.t < (expiryTs ?? 0))
      const idx = sim.findIndex((p, i) => valid[i] && p.rageQuitWins)
      if (idx >= 0) {
        let left = sim[idx].secondsLeft
        if (idx > 0) {
          const a0 = sim[idx - 1].ammUsdc - floorUsd
          const a1 = sim[idx].ammUsdc - floorUsd
          const f = a0 / (a0 - a1)
          left = sim[idx - 1].secondsLeft + (sim[idx].secondsLeft - sim[idx - 1].secondsLeft) * (Number.isFinite(f) ? f : 1)
        }
        cross = { left, already: idx === 0 }
        let last = idx
        while (last + 1 < sim.length && valid[last + 1]) last++
        const yF = yOf(floorUsd)
        const seg = pts.slice(idx, last + 1).map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`)
        lossPath = `M${xOf(left).toFixed(1)} ${yF.toFixed(1)} L${seg.join(' L')} L${pts[last][0].toFixed(1)} ${yF.toFixed(1)} Z`
      }
    }
  }

  const nowX = xOf(startLeft)
  const nowAmm = sim ? sim[0].ammUsdc : null
  const floorEndX = xOf(Math.min(W, expLeft))
  const floorNearLeft = floorEndX < m.l + 190
  const floorShown = hasFloor && expiryTs !== null && expiryTs > view.asOf
  const progress = scrubLeft === null ? 0 : Math.max(0, startLeft - Math.min(scrubLeft, startLeft))
  const scrubAt = progress > 0 ? startLeft - progress : null
  const preview =
    scrubAt !== null && amountRaw && strikeMicro !== null
      ? compareExit(view, side, amountRaw, strikeMicro, view.endTs - scrubAt)
      : scrubAt !== null && amountRaw
        ? compareExit(view, side, amountRaw, 0n, view.endTs - scrubAt)
        : null
  const previewFloorGone = scrubAt !== null && expiryTs !== null && view.endTs - scrubAt >= expiryTs

  const depthNow = depthAt(view.secondsLeft)
  const yTicks = [0, 1, 2, 3, 4].map((i) => (yMax * i) / 4)
  const xTicks = small ? [W, W / 2, 0] : [W, (2 * W) / 3, W / 3, 0]
  const nowOnRight = nowX > w - 110

  const label = !sim
    ? 'Chart unavailable: enter an amount while the market is live.'
    : `Projected AMM payout for ${fmtTokens(amountRaw ?? 0n)} ${side.toUpperCase()} falls from ${fmtUsd(BigInt(Math.round(sim[0].ammUsdc * 1e6)))} now to ${fmtUsd(BigInt(Math.round(sim[sim.length - 1].ammUsdc * 1e6)))} at expiry${hasFloor ? `, against a flat floor of ${fmtUsd(floorRaw)}` : ''}${cross ? (cross.already ? '. The AMM already pays less than the floor.' : `. It drops under the floor with ${fmtCountdown(cross.left)} left.`) : ''}`

  return (
    <Panel id="melt-h" label="3 · THE POOL DRAINS WHEN YOU WANT OUT" aside={`last ${fmtCountdown(W)} before expiry`}>
      <div className="min-w-0 border-2 border-rust bg-pit p-2 md:p-3">
        <div ref={boxRef} className="w-full">
        <svg width={w} height={H} viewBox={`0 0 ${w} ${H}`} className="block max-w-full" role="img" aria-label={label}>
          <g>
            {/* grid + left axis ($) */}
            {yTicks.map((v, i) => (
              <g key={i}>
                <line x1={m.l} x2={m.l + pw} y1={yOf(v)} y2={yOf(v)} stroke="#2A2520" strokeWidth="1" />
                <text x={m.l - 8} y={yOf(v) + 4} textAnchor="end" fill="#A9A397" fontFamily={MONO} fontSize="12">
                  {money(v)}
                </text>
              </g>
            ))}
            {/* right axis: depth vs launch */}
            {[1, 0.5, 0].map((f) => (
              <text key={f} x={m.l + pw + 8} y={m.t + ph * (1 - f) + 4} fill="#A9A397" fontFamily={MONO} fontSize="12">
                {Math.round(depthTop * f * 100)}%
              </text>
            ))}
            {/* x axis: time left */}
            {xTicks.map((t, i) => (
              <text key={i} x={xOf(t)} y={H - m.b + 22} textAnchor={i === 0 ? 'start' : i === xTicks.length - 1 ? 'end' : 'middle'} fill="#CFCABE" fontFamily={MONO} fontSize="12">
                {i === 0 ? `T−${fmtCountdown(t)}` : i === xTicks.length - 1 ? 'EXPIRY' : fmtCountdown(t)}
              </text>
            ))}

            {/* elapsed time, greyed */}
            {nowX > m.l && <rect x={m.l} y={m.t} width={nowX - m.l} height={ph} fill="rgba(0,0,0,.38)" />}

            {/* loss area: what you give up by selling into the thin pool instead of quitting */}
            {lossPath && <path d={lossPath} fill="rgba(255,90,31,.2)" />}

            {/* floor (labels flip to the right of the offer-end line when it sits near the left edge) */}
            {hasFloor && (
              <>
                {floorShown && <rect x={nowX} y={yOf(floorUsd) - 5} width={Math.max(0, floorEndX - nowX)} height="10" fill="#FFC400" />}
                {floorShown && floorEndX < m.l + pw - 2 && (
                  <line x1={floorEndX} x2={m.l + pw} y1={yOf(floorUsd)} y2={yOf(floorUsd)} stroke="#FFC400" strokeWidth="2" strokeDasharray="3 6" opacity=".55" />
                )}
                <text x={floorNearLeft ? Math.max(floorEndX, m.l) + 6 : Math.min(floorEndX, m.l + pw) - 4} y={yOf(floorUsd) - 14} textAnchor={floorNearLeft ? 'start' : 'end'} fill="#FFC400" fontFamily={MONO} fontSize={small ? 12 : 14} fontWeight="700">
                  RAGE QUIT FLOOR {fmtUsd(floorRaw, 0)}
                </text>
                {floorShown && floorEndX < m.l + pw - 2 && (
                  <>
                    <line x1={floorEndX} x2={floorEndX} y1={m.t} y2={m.t + ph} stroke="#FFC400" strokeWidth="1.5" strokeDasharray="2 5" opacity=".7" />
                    <text x={floorNearLeft ? floorEndX + 6 : floorEndX - 4} y={m.t + 16} textAnchor={floorNearLeft ? 'start' : 'end'} fill="#FFC400" fontFamily={MONO} fontSize="11" opacity=".9">
                      OFFER ENDS
                    </text>
                  </>
                )}
              </>
            )}

            <path d={depthPath} fill="none" stroke="#A9A397" strokeWidth="2" strokeDasharray="5 5" opacity=".75" />
            {ammPath && <path d={ammPath} fill="none" stroke="#FF5A1F" strokeWidth="5" strokeLinejoin="round" />}

            {/* crossover */}
            {cross && !cross.already && (
              <g>
                <line x1={xOf(cross.left)} x2={xOf(cross.left)} y1={m.t} y2={m.t + ph} stroke="#EFECE4" strokeWidth="1.5" strokeDasharray="2 5" />
                <circle cx={xOf(cross.left)} cy={yOf(floorUsd)} r="7" fill="#D7261E" stroke="#111" strokeWidth="3" />
                <text x={xOf(cross.left) + (xOf(cross.left) > w - 150 ? -10 : 10)} y={m.t + ph - 26} textAnchor={xOf(cross.left) > w - 150 ? 'end' : 'start'} fill="#EFECE4" fontFamily={MONO} fontSize="12" fontWeight="700" stroke="#0E0C0A" strokeWidth="4" paintOrder="stroke">
                  CROSSOVER
                </text>
                <text x={xOf(cross.left) + (xOf(cross.left) > w - 150 ? -10 : 10)} y={m.t + ph - 10} textAnchor={xOf(cross.left) > w - 150 ? 'end' : 'start'} fill="#EFECE4" fontFamily={MONO} fontSize="12" stroke="#0E0C0A" strokeWidth="4" paintOrder="stroke">
                  T−{fmtCountdown(cross.left)}
                </text>
              </g>
            )}

            {/* preview marker */}
            {scrubAt !== null && preview && (
              <g>
                <line x1={xOf(scrubAt)} x2={xOf(scrubAt)} y1={m.t} y2={m.t + ph} stroke="#FFC400" strokeWidth="2" />
                <circle cx={xOf(scrubAt)} cy={yOf(Number(preview.amm.usdcOutRaw) / 1e6)} r="9" fill="#FFC400" stroke="#0E0C0A" strokeWidth="4" />
              </g>
            )}

            {/* now */}
            {live && (
              <g>
                <line x1={nowX} x2={nowX} y1={m.t - 6} y2={m.t + ph} stroke="#EFECE4" strokeWidth="2" strokeDasharray="4 6" />
                {nowAmm !== null && <circle cx={nowX} cy={yOf(nowAmm)} r="11" fill="#EFECE4" stroke="#0E0C0A" strokeWidth="4" />}
                <rect x={nowOnRight ? nowX - 64 : nowX} y={m.t - 30} width="64" height="22" fill="#EFECE4" />
                <text x={nowOnRight ? nowX - 32 : nowX + 32} y={m.t - 14} textAnchor="middle" fill="#111" fontFamily={MONO} fontSize="13" fontWeight="700">
                  {view.secondsLeft > W ? 'START' : 'NOW'}
                </text>
              </g>
            )}
            {!sim && (
              <text x={m.l + pw / 2} y={m.t + ph / 2} textAnchor="middle" fill="#A9A397" fontFamily={MONO} fontSize="14">
                {view.resolved ? 'Market resolved' : view.secondsLeft < 2 ? 'Market ended' : 'Enter an amount'}
              </text>
            )}
          </g>
        </svg>
        </div>

        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 px-1 font-mono text-[12px] font-semibold text-ash">
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-1 w-6 bg-lava" />AMM payout (net 2% fee)</span>
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-2.5 w-6 bg-hazard" />Rage Quit floor</span>
          <span className="flex items-center gap-2"><span aria-hidden="true" className="h-0 w-6 border-t-2 border-dashed border-dust" />Pool depth L_eff (right axis, % of launch)</span>
        </div>
      </div>

      <label className="flex flex-col gap-2 font-mono text-[12px] font-semibold text-ash">
        DRAG TO PREVIEW A LATER MOMENT
        <input
          type="range"
          min={0}
          max={Math.max(1, Math.floor(startLeft) - 1)}
          step={1}
          value={Math.min(progress, Math.max(1, Math.floor(startLeft) - 1))}
          disabled={!sim}
          onChange={(e) => {
            const v = Number(e.target.value)
            setScrubLeft(v === 0 ? null : startLeft - v)
          }}
          aria-valuetext={scrubAt === null ? 'now' : `${fmtCountdown(scrubAt)} before expiry`}
          className="h-7 w-full cursor-grab active:cursor-grabbing"
        />
      </label>

      <div className="grid gap-3 font-mono text-[14px] md:grid-cols-[1fr_auto]">
        <div className={`min-w-0 border-2 px-4 py-3 ${scrubAt !== null ? 'border-hazard bg-pit' : 'border-rust bg-pit'}`}>
          {scrubAt !== null && preview ? (
            <span className="tabular-nums">
              <span className="text-hazard">T−{fmtCountdown(scrubAt)}</span>: the AMM would pay <b className="text-ember">{fmtUsd(preview.amm.usdcOutRaw)}</b>{' '}
              (−{preview.amm.slippagePct.toFixed(1)}%)
              {strikeMicro === null ? (
                '.'
              ) : previewFloorGone ? (
                <>, but this offer has ended by then (no floor).</>
              ) : preview.rageQuitWins ? (
                <>
                  ; Rage Quit still pays <b className="text-hazard">{fmtUsd(preview.floorRaw)}</b>, <b className="text-alarm">{fmtUsd(preview.advantageRaw)} more</b>.
                </>
              ) : (
                <>
                  ; the floor is <b className="text-hazard">{fmtUsd(preview.floorRaw)}</b>, still lower.
                </>
              )}
            </span>
          ) : cross ? (
            <span className="tabular-nums text-ash">
              {cross.already ? (
                <b className="text-alarm">The AMM already pays less than the floor.</b>
              ) : (
                <>
                  The AMM drops under the floor at <b className="text-concrete">T−{fmtCountdown(cross.left)}</b>, in{' '}
                  <b className="text-concrete">{fmtCountdown(Math.max(0, view.secondsLeft - cross.left))}</b>, if the price holds.
                </>
              )}
            </span>
          ) : sim && hasFloor ? (
            <span className="text-ash">For this size the AMM pays more than the floor until the offer ends.</span>
          ) : (
            <span className="text-ash">Drag the slider to see what waiting costs.</span>
          )}
        </div>
        <div className="flex flex-col justify-center border-2 border-rust bg-pit px-4 py-3">
          <span className="text-[11px] font-semibold text-ash">POOL DEPTH NOW</span>
          <span className="text-[26px] font-bold leading-none text-ember tabular-nums">{view.resolved ? '0' : (depthNow * 100).toFixed(depthNow < 0.1 ? 1 : 0)}%</span>
          <span className="text-[11px] text-dust">of launch depth</span>
        </div>
      </div>
      <p className="m-0 font-mono text-[12px] leading-snug text-dust">
        Projection: the price holds and nobody else trades, so pool reserves shrink with √(time left) at a constant price. Real quotes, not a replay.
      </p>
    </Panel>
  )
}
