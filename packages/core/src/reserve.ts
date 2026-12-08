/**
 * Reserve math (docs/SPEC.md §2). Bit-for-bit mirror of programs/rage_quit/src/reserve.rs
 * and checked against test-vectors/reserve.json.
 *
 * Units: token amounts are raw 6-dp bigints; strikes and premiums are micro-USDC
 * per whole token (STRIKE_SCALE = 1_000_000n is $1.00). Where Rust returns `None`
 * (u64 overflow) these functions throw RageQuitModelError("MathOverflow").
 */
import { STRIKE_SCALE } from "./constants";
import { RageQuitModelError } from "./modelError";

export const U64_MAX = (1n << 64n) - 1n;

/** Inputs to `requiredReserve`: the on-chain Offer's outstanding rights + escrow inventory. */
export interface ReserveInputs {
  outYes: bigint;
  outNo: bigint;
  invYes: bigint;
  invNo: bigint;
  kYes: bigint;
  kNo: bigint;
}

function assertU64(v: bigint): bigint {
  if (typeof v !== "bigint" || v < 0n || v > U64_MAX) {
    throw new RageQuitModelError("MathOverflow", `${String(v)} is not a u64`);
  }
  return v;
}

function toU64(v: bigint): bigint {
  if (v < 0n || v > U64_MAX) throw new RageQuitModelError("MathOverflow", `${v} does not fit in u64`);
  return v;
}

/** floor(a * k / 1e6): what we PAY a holder. */
export function payFloor(a: bigint, k: bigint): bigint {
  return toU64((assertU64(a) * assertU64(k)) / STRIKE_SCALE);
}

/** ceil(a * k / 1e6): what we RESERVE for a holder (and the premium charged). */
export function payCeil(a: bigint, k: bigint): bigint {
  return toU64((assertU64(a) * assertU64(k) + (STRIKE_SCALE - 1n)) / STRIKE_SCALE);
}

const min = (a: bigint, b: bigint) => (a < b ? a : b);

/**
 * Worst-case future USDC outflow over every exercise path:
 *
 *   required = max over y in {0, outYes}, n in {0, outNo} of
 *              ceilPay(y, kYes) + ceilPay(n, kNo) - min(invYes + y, invNo + n)
 *   clamped at 0. Convex in (y, n), so the 4 corners are exact.
 */
export function requiredReserve(i: ReserveInputs): bigint {
  const { outYes, outNo, invYes, invNo, kYes, kNo } = i;
  assertU64(invYes);
  assertU64(invNo);
  let best = 0n;
  for (const y of [0n, outYes]) {
    for (const n of [0n, outNo]) {
      const cash = payCeil(y, kYes) + payCeil(n, kNo);
      const pairs = min(invYes + y, invNo + n);
      const v = cash - pairs;
      if (v > best) best = v;
    }
  }
  return toU64(best);
}

/** What two independent puts would lock (dashboard comparison only). */
export function naiveReserve(i: Pick<ReserveInputs, "outYes" | "outNo" | "kYes" | "kNo">): bigint {
  return toU64(payCeil(i.outYes, i.kYes) + payCeil(i.outNo, i.kNo));
}

/** Premium the buyer pays for `amount` rights: ceil(amount * premium / 1e6). */
export function premiumCost(amount: bigint, premium: bigint): bigint {
  return payCeil(amount, premium);
}

/** `create_offer` strike check: each strike > 0 and kYes + kNo <= 1_000_000. Throws StrikesExceedOne. */
export function validateStrikes(kYes: bigint, kNo: bigint): void {
  assertU64(kYes);
  assertU64(kNo);
  if (kYes === 0n || kNo === 0n || kYes + kNo > STRIKE_SCALE) {
    throw new RageQuitModelError("StrikesExceedOne", `kYes=${kYes} kNo=${kNo}`);
  }
}

/** Non-throwing variant of `validateStrikes`. */
export function strikesValid(kYes: bigint, kNo: bigint): boolean {
  try {
    validateStrikes(kYes, kNo);
    return true;
  } catch {
    return false;
  }
}

/**
 * "Capital saved" vs two separate puts, as a percentage 0..100 (two decimals of
 * precision, computed in integer math). 0 when `naive` is 0.
 */
export function capitalSavedPct(required: bigint, naive: bigint): number {
  if (naive <= 0n) return 0;
  const saved = naive > required ? naive - required : 0n;
  return Number((saved * 10_000n) / naive) / 100;
}

/**
 * UI hint (SPEC §2): a right held to expiry on side `s` is worth at least
 * k * P(s loses). Returns USDC (not micro) as a plain number; `pLose` in [0, 1].
 */
export function premiumFloorReference(kMicro: bigint, pLose: number): number {
  if (!(pLose >= 0 && pLose <= 1)) throw new RangeError("pLose must be in [0, 1]");
  return (Number(kMicro) / Number(STRIKE_SCALE)) * pLose;
}
