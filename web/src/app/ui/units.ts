// Raw 6-dp bigints ↔ what people read and type.

export const USDC = 1_000_000n

/** $1,234.56 from raw micro-USDC. `digits` 0 or 2. */
export function fmtUsd(raw: bigint, digits: 0 | 2 = 2): string {
  const neg = raw < 0n
  const abs = neg ? -raw : raw
  const cents = digits === 2 ? (abs + 5_000n) / 10_000n : ((abs + 500_000n) / USDC) * 100n
  const whole = cents / 100n
  const frac = (cents % 100n).toString().padStart(2, '0')
  const s = '$' + whole.toLocaleString('en-US') + (digits === 2 ? '.' + frac : '')
  return neg ? '−' + s : s
}

/** 1,234.5 tokens from raw (max 2 decimals, trailing zeros dropped). */
export function fmtTokens(raw: bigint): string {
  const hundredths = (raw + 5_000n) / 10_000n
  const whole = hundredths / 100n
  const frac = hundredths % 100n
  return whole.toLocaleString('en-US') + (frac ? '.' + frac.toString().padStart(2, '0').replace(/0$/, '') : '')
}

/** 40¢ from a micro-USDC strike/premium. */
export function fmtCents(micro: bigint): string {
  const tenths = (micro + 500n) / 1_000n // 0.1¢ units
  const whole = tenths / 10n
  const frac = tenths % 10n
  return `${whole}${frac ? '.' + frac : ''}¢`
}

/** Parse "12.5" (UI units, ≤6 decimals) to raw; null if not a valid non-negative number. */
export function parseUnits(input: string): bigint | null {
  const s = input.trim().replace(/,/g, '')
  if (!/^\d*\.?\d*$/.test(s) || s === '' || s === '.') return null
  const [w, f = ''] = s.split('.')
  if (f.length > 6) return null
  return BigInt(w || '0') * USDC + BigInt((f + '000000').slice(0, 6))
}

/** Cents (e.g. "40" or "4.5") to micro-USDC per token. */
export function parseCents(input: string): bigint | null {
  const raw = parseUnits(input)
  return raw === null ? null : raw / 100n
}

export const shortAddr = (a: string) => (a.length > 10 ? `${a.slice(0, 4)}…${a.slice(-4)}` : a)

export function fmtCountdown(secondsLeft: number): string {
  const s = Math.max(0, Math.floor(secondsLeft))
  // A day or more: "11d 08:56" (long-lived judge market); seconds would only overflow the countdown card.
  if (s >= 86_400) {
    const d = Math.floor(s / 86_400)
    const hh = String(Math.floor((s % 86_400) / 3600)).padStart(2, '0')
    return `${d}d ${hh}:${String(Math.floor((s % 3600) / 60)).padStart(2, '0')}`
  }
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const ss = s % 60
  const mm = h ? String(m).padStart(2, '0') : String(m)
  return (h ? `${h}:` : '') + `${mm}:${String(ss).padStart(2, '0')}`
}
