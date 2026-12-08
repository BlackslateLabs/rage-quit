// The landing's worked example. Numbers come from scripts/slippage-probe.ts run against a real
// devnet market ("BTC > $47,000", 79% YES), projected to less time left at a constant price,
// net of pm-AMM's 2% sell fee (docs/PROGRESS-LOG.md, 2026-12-08 17:10). Selling 1,000 YES:
//   15:00 left → $457,  5:00 → $288,  1:00 → $129,  0:10 → $53.
// Depth scales with √(time left), so we interpolate linearly in √t between those points.

export const FLOOR_USD = 400
export const SELL_SIZE = 1000
export const STRIKE_CENTS = 40
export const T_MAX = 900
export const T_MIN = 10

const POINTS: ReadonlyArray<readonly [number, number]> = [
  [900, 457],
  [300, 288],
  [60, 129],
  [10, 53],
]

/** USD the AMM pays for 1,000 YES with `t` seconds left. */
export function ammPays(t: number): number {
  const s = Math.sqrt(Math.max(T_MIN, Math.min(T_MAX, t)))
  for (let i = 0; i < POINTS.length - 1; i++) {
    const a = Math.sqrt(POINTS[i][0])
    const b = Math.sqrt(POINTS[i + 1][0])
    if (s <= a && s >= b) return POINTS[i][1] + ((POINTS[i + 1][1] - POINTS[i][1]) * (a - s)) / (a - b)
  }
  return POINTS[POINTS.length - 1][1]
}

/** Seconds left at which the AMM payout drops under the floor (~661 s). */
export const CROSSOVER_T = (() => {
  let lo = T_MIN
  let hi = T_MAX
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2
    if (ammPays(mid) < FLOOR_USD) lo = mid
    else hi = mid
  }
  return (lo + hi) / 2
})()

export function fmtClock(t: number): string {
  const n = Math.max(0, Math.round(t))
  const m = Math.floor(n / 60)
  const s = n % 60
  return `${m}:${s < 10 ? '0' : ''}${s}`
}

export function usd(v: number, digits = 0): string {
  return '$' + v.toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
