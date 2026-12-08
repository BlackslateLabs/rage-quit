// Pure helpers for the underwriter dashboard (no React).
import { payCeil, RAGE_QUIT_ERROR_NAMES, rageQuitErrorNumber, requiredReserve, type RageQuitErrorCode } from '@rage-quit/core'
import { humanError } from '../market/errors'
import { RageQuitClientError, type OfferView, type TxResult } from '../rq/types'

const min = (a: bigint, b: bigint) => (a < b ? a : b)

export interface Corner {
  label: string
  /** true when this corner exercises that side's whole outstanding amount */
  yes: boolean
  no: boolean
  cash: bigint
  pairs: bigint
  /** cash out − pairs redeemed (may be negative: the pair redemption more than pays for it) */
  net: bigint
}

export interface CornerInputs {
  outYes: bigint
  outNo: bigint
  invYes: bigint
  invNo: bigint
  kYes: bigint
  kNo: bigint
}

/**
 * The four exercise corners of SPEC §2: for each of "this side quits fully / nobody on this side
 * quits", cash paid out (ceil) minus the pairs redeemed. Display only: the reserve itself always
 * comes from core's `requiredReserve`.
 */
export function corners(i: CornerInputs): Corner[] {
  const mk = (label: string, yes: boolean, no: boolean): Corner => {
    const y = yes ? i.outYes : 0n
    const n = no ? i.outNo : 0n
    const cash = payCeil(y, i.kYes) + payCeil(n, i.kNo)
    const pairs = min(i.invYes + y, i.invNo + n)
    return { label, yes, no, cash, pairs, net: cash - pairs }
  }
  return [mk('nobody quits', false, false), mk('only YES quits', true, false), mk('only NO quits', false, true), mk('both quit', true, true)]
}

export function reserveAtCaps(o: Pick<OfferView, 'capYes' | 'capNo' | 'kYes' | 'kNo' | 'escrowYes' | 'escrowNo'>): bigint {
  return requiredReserve({ outYes: o.capYes, outNo: o.capNo, invYes: o.escrowYes, invNo: o.escrowNo, kYes: o.kYes, kNo: o.kNo })
}

/** Premiums the underwriter has collected: sold × premium (each buy rounds up by < 1 micro-USDC). */
export function premiumsEarned(o: OfferView): bigint {
  return payCeil(o.soldYes, o.premiumYes) + payCeil(o.soldNo, o.premiumNo)
}

export interface ErrInfo {
  code: string
  /** Anchor error number (6000 + index) when the code is a program error. */
  number: number | null
  message: string
}

export function errInfo(e: unknown): ErrInfo {
  if (e instanceof RageQuitClientError) {
    const isProgram = (RAGE_QUIT_ERROR_NAMES as readonly string[]).includes(e.code)
    return { code: e.code, number: isProgram ? rageQuitErrorNumber(e.code as RageQuitErrorCode) : null, message: e.message }
  }
  return { code: 'Unknown', number: null, message: e instanceof Error ? e.message : String(e) }
}

/** What each program error means, in plain words (shown next to rejections). */
export const ERROR_MEANING: Partial<Record<string, string>> = {
  InsufficientReserve: 'escrow USDC would drop below the reserve that backs every right still outstanding',
  StrikesExceedOne: 'YES strike + NO strike must be ≤ $1.00, or pairing the two sides could not pay both',
  InvalidExpiry: 'expiry must be in the future and no later than the market end',
  ZeroAmount: 'the amount must be greater than zero',
  Unauthorized: 'only the offer’s underwriter can do this',
  NotExpired: 'the escrow can only be reclaimed after expiry',
  Expired: 'the offer has expired',
  MarketResolved: 'the market already resolved',
  MathOverflow: 'the amount exceeds what the escrow holds',
}

/** Toast text for a failed action: program rejections keep the on-chain name, wallet/RPC problems get plain words. */
export function errToast(e: unknown): { title: string; body: string } {
  const i = errInfo(e)
  if (i.number !== null) return { title: `Rejected: ${i.code}`, body: ERROR_MEANING[i.code] ?? i.message }
  return humanError(e)
}

export const hex = (n: number) => '0x' + n.toString(16)

export interface LogEntry {
  id: number
  at: number
  offer: string
  label: string
  tx: TxResult
}

/** Raw 6-dp amount → text for an input box ("1000", "12.5"). */
export function fmtInput(raw: bigint): string {
  const w = raw / 1_000_000n
  const f = (raw % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, '')
  return f ? `${w}.${f}` : `${w}`
}
