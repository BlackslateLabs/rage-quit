/**
 * pm-AMM read + quote layer (browser-safe: no node-only imports, no wallet).
 *
 * Powers the market page's money shot: "Sell on the AMM now: $X (-Y% slippage)" vs
 * "Rage Quit floor: $Z, guaranteed", plus the "liquidity melting" chart L_eff ~ sqrt(T - t).
 *
 * ## Units (verified against @pm-amm/sdk 0.2.0 source + upstream program, do not guess)
 * - On-chain `l_zero`, `reserve_yes`, `reserve_no` are **I80F48** fixed point (48 fractional bits,
 *   NOT Q64.64, despite the SDK doc comment). `i80f48ToNumber` turns them into plain JS numbers.
 * - Those numbers are in **raw token units** (6 dp, i.e. 1 token = 1_000_000), the same unit as
 *   the `amount_in` of a swap. So `estimateSwapOutput(reserveYes, reserveNo, lEff, amountIn, side)`
 *   takes raw numbers and returns raw numbers; no human/raw conversion anywhere.
 * - `estimateSwapOutput(.., side)` in the SDK is the **USDC -> side** (buy) curve only. It has no
 *   sell direction, so sells are implemented here from the upstream formula (pm_math.rs
 *   `compute_swap_output`, `YesToUsdc` / `NoToUsdc`). Buys use the same curve as the SDK, solved
 *   with an accurate normal CDF (the SDK's Phi has ~1e-7 error; tests cross-check against it).
 *
 * ## Fee semantics (read from anchor/programs/pm_amm/src/instructions/swap.rs @ d5b407b)
 * `SWAP_FEE_BPS = 200`; `fee_of(x) = floor(x * 200 / 10_000)` (u128 math, floored).
 * - BUY  (UsdcToYes/UsdcToNo): fee is taken off the INPUT. `fee_in = fee_of(amount_in)`,
 *   `swap_in = amount_in - fee_in` is what trades on the curve (and backs the vault).
 *   Tokens out = `floor(curve(swap_in))`. The user pays `amount_in` total.
 * - SELL (YesToUsdc/NoToUsdc): the full token amount is burned and traded on the curve with NO
 *   fee on the input. Gross USDC `out = floor(curve(amount))`; `fee_out = fee_of(out)` is skimmed
 *   OFF THE OUTPUT; user receives `out - fee_out` (and `min_output` is checked against that net).
 *   => SPEC section 1's "quote on 0.98 x amountIn" is right for buys but WRONG for sells: for a sell
 *   the fee is 2% of the curve output, not of the token amount.
 * - Fee split is 50/50 DAO / market creator. If the swapper IS the creator and omits
 *   `creator_usdc`, the creator half is folded back into their payout (net = out - fee/2). We
 *   quote the normal (non-creator) case.
 * - Before every swap the program runs `accrue_first`: reserves move to the current L_eff at
 *   constant price (reserves scale linearly with L_eff), see `reservesAt`. The stored account
 *   reserves are as of `last_accrual_ts`, so quoting from them directly would be stale.
 * - The program's solver uses a LUT + Newton in I80F48; we use float64 + an accurate CDF. Expect
 *   agreement to a few raw units on small trades, not bit-for-bit.
 */
import { PublicKey } from "@solana/web3.js";
import type { Connection } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import type { MarketAccount } from "@pm-amm/sdk";
import { i80f48ToNumber } from "@pm-amm/sdk/math";
import { DEVNET_USDC_MINT, PM_AMM_PROGRAM_ID, STRIKE_SCALE } from "./constants";

export type MarketSide = "yes" | "no";

/** On-chain `SWAP_FEE_BPS` (2%). */
export const PM_AMM_FEE_BPS = 200n;
const BPS_DENOM = 10_000n;
/** Program clamps z to this range in the direct (sell) formulas. */
const Z_CLAMP = 5.9;

/** `floor(amount * 200 / 10_000)`, exactly `fee_of` in swap.rs. */
export const pmAmmFee = (amountRaw: bigint): bigint => (amountRaw * PM_AMM_FEE_BPS) / BPS_DENOM;

// ---------------------------------------------------------------------------
// Normal distribution helpers (float64, ~1e-13 accurate; the SDK's capitalPhi is ~1e-7)
// ---------------------------------------------------------------------------

const SQRT2 = Math.SQRT2;
const SQRT_PI = Math.sqrt(Math.PI);

/** erfc for x >= 0: Taylor series for x < 3, continued fraction beyond. */
function erfcPos(x: number): number {
  if (x < 3) {
    // erf(x) = 2/sqrt(pi) * sum_{n>=0} (-1)^n x^(2n+1) / (n! (2n+1))
    let sum = 0;
    let term = x; // x^(2n+1)/n! with sign
    for (let n = 0; n < 80; n++) {
      sum += term / (2 * n + 1);
      term = (-term * x * x) / (n + 1);
      if (Math.abs(term) < 1e-18) break;
    }
    return 1 - (2 / SQRT_PI) * sum;
  }
  // erfc(x) = exp(-x^2)/sqrt(pi) * 1/(x + (1/2)/(x + 1/(x + (3/2)/(x + 2/(x + ...)))))
  let f = x;
  for (let k = 60; k >= 1; k--) f = x + k / 2 / f;
  return Math.exp(-x * x) / SQRT_PI / f;
}

/** Standard normal CDF. */
export function normCdf(z: number): number {
  if (z < -9) return 0;
  if (z > 9) return 1;
  const x = Math.abs(z) / SQRT2;
  const tail = 0.5 * erfcPos(x); // P(Z > |z|)
  return z >= 0 ? 1 - tail : tail;
}

/** Standard normal PDF. */
export const normPdf = (z: number): number => Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);

/** Inverse CDF by bisection (only used off the hot path: synthetic markets / tests). */
export function normInv(p: number): number {
  let lo = -9;
  let hi = 9;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (normCdf(mid) < p) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Reserves for u = Phi^-1(P): x = L(u Phi(u) + phi(u) - u), y = L(u Phi(u) + phi(u)). */
function xyFromU(u: number, lEff: number): { x: number; y: number } {
  const base = u * normCdf(u) + normPdf(u);
  return { x: lEff * (base - u), y: lEff * base };
}

/** Pool reserves at a given YES price and L_eff (paper eq. 5, 6). */
export function reservesFromPrice(priceYes: number, lEff: number): { reserveYes: number; reserveNo: number } {
  const { x, y } = xyFromU(normInv(priceYes), lEff);
  return { reserveYes: x, reserveNo: y };
}

/** P(YES) = Phi((y - x) / L_eff). */
export function priceFromReservesAcc(reserveYes: number, reserveNo: number, lEff: number): number {
  return lEff > 0 ? normCdf((reserveNo - reserveYes) / lEff) : 0.5;
}

// ---------------------------------------------------------------------------
// Curve: float swap outputs in RAW units, gross of fee
// ---------------------------------------------------------------------------

/** Solve y(u) = yTarget on u in [-6, 6] (y is increasing in u). Returns x at that u. */
function findXFromY(yTarget: number, lEff: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    if (xyFromU(mid, lEff).y < yTarget) lo = mid;
    else hi = mid;
  }
  return xyFromU((lo + hi) / 2, lEff).x;
}

/** Solve x(u) = xTarget on u in [-6, 6] (x is decreasing in u). Returns y at that u. */
function findYFromX(xTarget: number, lEff: number): number {
  let lo = -6;
  let hi = 6;
  for (let i = 0; i < 70; i++) {
    const mid = (lo + hi) / 2;
    if (xyFromU(mid, lEff).x > xTarget) lo = mid;
    else hi = mid;
  }
  return xyFromU((lo + hi) / 2, lEff).y;
}

export interface CurveResult {
  /** Gross output in raw units (USDC for a sell, tokens for a buy), before flooring and fees. */
  output: number;
  xNew: number;
  yNew: number;
}

/** Sell `delta` raw tokens of `side` into the curve (YesToUsdc / NoToUsdc). pm_math.rs. */
export function curveSell(x: number, y: number, lEff: number, delta: number, side: MarketSide): CurveResult {
  const dir = side === "yes" ? -delta : delta;
  const z = Math.max(-Z_CLAMP, Math.min(Z_CLAMP, (y - x + dir) / lEff));
  const { x: xn, y: yn } = xyFromU(z, lEff);
  return { output: side === "yes" ? y - yn : x - xn, xNew: xn, yNew: yn };
}

/** Buy `side` tokens with `delta` raw USDC (already net of the fee). Same curve as the SDK's estimateSwapOutput. */
export function curveBuy(x: number, y: number, lEff: number, delta: number, side: MarketSide): CurveResult {
  if (side === "yes") {
    const yn = y + delta;
    const xn = findXFromY(yn, lEff);
    return { output: delta + (x - xn), xNew: xn, yNew: yn };
  }
  const xn = x + delta;
  const yn = findYFromX(xn, lEff);
  return { output: delta + (y - yn), xNew: xn, yNew: yn };
}

// ---------------------------------------------------------------------------
// Market view
// ---------------------------------------------------------------------------

/** Plain, typed snapshot of a pm-AMM market as of `asOf` (unix seconds). */
export interface MarketView {
  pda: PublicKey;
  name: string;
  marketId: bigint;
  authority: PublicKey;
  collateralMint: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
  vault: PublicKey;
  startTs: number;
  endTs: number;
  /** The `nowSec` this view was computed for. */
  asOf: number;
  /** max(0, endTs - asOf). */
  secondsLeft: number;
  resolved: boolean;
  winningSide: MarketSide | null;
  /** L_0 as a number (raw units / sqrt(second)). */
  lZero: number;
  /** Stored reserves (raw units) as of `lastAccrualTs`. Use `reservesAt` for a given time. */
  reserveYes: number;
  reserveNo: number;
  lastAccrualTs: number;
  /** True if total_lp_shares > 0, i.e. the program accrues (rescales reserves) on each swap. */
  hasLp: boolean;
  /** L_eff = lZero * sqrt(endTs - asOf), 0 at/after expiry. */
  lEff: number;
  /** YES price in (0,1) at `asOf` (1/0 when resolved). */
  priceYes: number;
  priceNo: number;
}

/** L_eff = L_0 * sqrt(T - t); 0 at and after expiry. */
export const lEffAt = (lZero: number, endTs: number, t: number): number => lZero * Math.sqrt(Math.max(0, endTs - t));

const decodeName = (bytes: ArrayLike<number> | undefined): string => {
  if (!bytes) return "";
  let n = 0;
  while (n < bytes.length && bytes[n] !== 0) n++;
  return new TextDecoder().decode(Uint8Array.from(Array.prototype.slice.call(bytes, 0, n)));
};

const bnToNumber = (v: { toString(): string }): number => Number(v.toString());
const bnToBigint = (v: { toString(): string }): bigint => BigInt(v.toString());

type ReserveFields = Pick<MarketView, "lZero" | "endTs" | "lastAccrualTs" | "hasLp" | "reserveYes" | "reserveNo">;

/**
 * Reserves and L_eff as the program would see them if a swap landed at time `t`: it runs
 * `accrue_first` before swapping, which rescales the stored reserves to the new L_eff at constant
 * price (reserves = L_eff * f(P), so they scale by sqrt((T - t)/(T - last_accrual_ts))).
 * Not modelled: the program clamps price to [0.0001, 0.9999] when accruing.
 */
export function reservesAt(view: ReserveFields, t: number): { reserveYes: number; reserveNo: number; lEff: number } {
  const lEff = lEffAt(view.lZero, view.endTs, t);
  const tOld = view.endTs - view.lastAccrualTs;
  if (!view.hasLp || view.lZero <= 0 || t <= view.lastAccrualTs || tOld <= 0) {
    return { reserveYes: view.reserveYes, reserveNo: view.reserveNo, lEff };
  }
  const f = lEff > 0 ? Math.sqrt(Math.max(0, view.endTs - t) / tOld) : 0;
  return { reserveYes: view.reserveYes * f, reserveNo: view.reserveNo * f, lEff };
}

function priceAt(view: ReserveFields, t: number): number {
  // Swaps are impossible from endTs; report the price of the last live second.
  const tt = Math.min(t, view.endTs - 1);
  const { reserveYes, reserveNo, lEff } = reservesAt(view, tt);
  return priceFromReservesAcc(reserveYes, reserveNo, lEff);
}

/** Decode an on-chain Market account into a plain view as of `nowSec`. */
export function toMarketView(pda: PublicKey, account: MarketAccount, nowSec: number): MarketView {
  const endTs = bnToNumber(account.endTs);
  const base: Omit<MarketView, "secondsLeft" | "lEff" | "priceYes" | "priceNo" | "asOf" | "winningSide"> = {
    pda,
    name: decodeName(account.name),
    marketId: bnToBigint(account.marketId),
    authority: account.authority,
    collateralMint: account.collateralMint,
    yesMint: account.yesMint,
    noMint: account.noMint,
    vault: account.vault,
    startTs: bnToNumber(account.startTs),
    endTs,
    resolved: account.resolved,
    lZero: i80f48ToNumber(account.lZero),
    reserveYes: i80f48ToNumber(account.reserveYes),
    reserveNo: i80f48ToNumber(account.reserveNo),
    lastAccrualTs: bnToNumber(account.lastAccrualTs),
    hasLp: !account.totalLpShares.isZero(),
  };
  const winningSide: MarketSide | null = account.winningSide === 1 ? "yes" : account.winningSide === 2 ? "no" : null;
  return finishView(base, winningSide, nowSec);
}

function finishView(
  base: Omit<MarketView, "secondsLeft" | "lEff" | "priceYes" | "priceNo" | "asOf" | "winningSide">,
  winningSide: MarketSide | null,
  nowSec: number,
): MarketView {
  let priceYes = priceAt(base, nowSec);
  if (base.resolved && winningSide) priceYes = winningSide === "yes" ? 1 : 0;
  return {
    ...base,
    winningSide,
    asOf: nowSec,
    secondsLeft: Math.max(0, base.endTs - nowSec),
    lEff: lEffAt(base.lZero, base.endTs, nowSec),
    priceYes,
    priceNo: 1 - priceYes,
  };
}

/** Re-evaluate a view at a new time (cheap; no RPC). Use it for the 1 Hz recompute loop. */
export function viewAt(view: MarketView, nowSec: number): MarketView {
  return finishView(view, view.winningSide, nowSec);
}

export interface SyntheticMarketParams {
  lZero: number;
  /** YES price at `lastAccrualTs` (default 0.5). */
  priceYes?: number;
  startTs: number;
  endTs: number;
  nowSec: number;
  name?: string;
  /** Defaults to startTs: reserves are stored as of this time and accrue forward. */
  lastAccrualTs?: number;
  hasLp?: boolean;
  resolved?: boolean;
  winningSide?: MarketSide | null;
  pda?: PublicKey;
}

/** Build a self-consistent MarketView without a chain (tests, demo mode, storybook). */
export function syntheticMarketView(p: SyntheticMarketParams): MarketView {
  const zero = PublicKey.default;
  const last = p.lastAccrualTs ?? p.startTs;
  const { reserveYes, reserveNo } = reservesFromPrice(p.priceYes ?? 0.5, lEffAt(p.lZero, p.endTs, last));
  const base = {
    pda: p.pda ?? zero,
    name: p.name ?? "synthetic",
    marketId: 0n,
    authority: zero,
    collateralMint: zero,
    yesMint: zero,
    noMint: zero,
    vault: zero,
    startTs: p.startTs,
    endTs: p.endTs,
    resolved: p.resolved ?? false,
    lZero: p.lZero,
    reserveYes,
    reserveNo,
    lastAccrualTs: last,
    hasLp: p.hasLp ?? true,
  };
  return finishView(base, p.winningSide ?? null, p.nowSec);
}

// ---------------------------------------------------------------------------
// Client + reads
// ---------------------------------------------------------------------------

/** Read-only pm-AMM client (no wallet) pointed at the deployed program + devnet mock USDC. */
export const readOnlyPmAmm = (connection: Connection): PmAmmClient =>
  PmAmmClient.readOnly(connection, PM_AMM_PROGRAM_ID, DEVNET_USDC_MINT);

const nowSecs = () => Math.floor(Date.now() / 1000);

export async function fetchMarketView(client: PmAmmClient, pda: PublicKey, now: number = nowSecs()): Promise<MarketView | null> {
  const account = await client.fetchMarket(pda);
  return account ? toMarketView(pda, account, now) : null;
}

/** Unresolved, unexpired markets, soonest-ending first. `fetchAllMarkets(443)` = current Market layout. */
export async function listActiveMarkets(client: PmAmmClient, now: number = nowSecs()): Promise<MarketView[]> {
  const all = await client.fetchAllMarkets(443);
  return all
    .map(({ publicKey, account }) => toMarketView(publicKey, account, now))
    .filter((m) => m.endTs > now && !m.resolved)
    .sort((a, b) => a.endTs - b.endTs);
}

// ---------------------------------------------------------------------------
// L_eff curve (the "liquidity melting" chart)
// ---------------------------------------------------------------------------

export interface LEffPoint {
  /** Unix seconds. */
  t: number;
  lEff: number;
  /** lEff / L_eff at launch (lZero * sqrt(endTs - startTs)): 1 at startTs, 0 at endTs. */
  fraction: number;
}

/** `points` evenly spaced samples (both ends included) from `fromTs` (default startTs) to endTs. */
export function lEffCurve(view: Pick<MarketView, "lZero" | "startTs" | "endTs">, points = 60, fromTs: number = view.startTs): LEffPoint[] {
  const n = Math.max(2, Math.floor(points));
  const launch = lEffAt(view.lZero, view.endTs, view.startTs);
  const out: LEffPoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = fromTs + ((view.endTs - fromTs) * i) / (n - 1);
    const lEff = lEffAt(view.lZero, view.endTs, t);
    out.push({ t, lEff, fraction: launch > 0 ? lEff / launch : 0 });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Quotes
// ---------------------------------------------------------------------------

const toBig = (v: bigint | number): bigint => (typeof v === "bigint" ? v : BigInt(Math.floor(v)));

export interface SellQuote {
  side: MarketSide;
  amountRaw: bigint;
  /** False if the market is resolved/expired/empty or the amount is 0: all outputs are 0. */
  tradable: boolean;
  /** floor(curve output), before the 2% fee. */
  grossOutRaw: bigint;
  /** floor(gross * 200 / 10_000), skimmed off the output. */
  feeRaw: bigint;
  /** What the seller receives on-chain: gross - fee (raw USDC, 6 dp). */
  usdcOutRaw: bigint;
  /** floor(amount * mid price of `side`). */
  midValueRaw: bigint;
  /** (mid value - net out) / mid value * 100, INCLUDING the 2% fee. */
  slippagePct: number;
  /** Same but gross of fee: pure curve price impact. */
  priceImpactPct: number;
  /** usdcOut / amount: net USDC per token (0..1). */
  avgPrice: number;
  priceBefore: number;
  priceAfter: number;
  lEff: number;
}

const emptySell = (side: MarketSide, amountRaw: bigint, priceBefore: number, lEff: number): SellQuote => ({
  side,
  amountRaw,
  tradable: false,
  grossOutRaw: 0n,
  feeRaw: 0n,
  usdcOutRaw: 0n,
  midValueRaw: 0n,
  slippagePct: 0,
  priceImpactPct: 0,
  avgPrice: 0,
  priceBefore,
  priceAfter: priceBefore,
  lEff,
});

const sidePrice = (priceYes: number, side: MarketSide) => (side === "yes" ? priceYes : 1 - priceYes);

/**
 * What a swap of `amountRaw` tokens of `side` into USDC would return if it landed at `nowSec`,
 * using the view's stored reserves accrued to that time. See the file header for fee semantics.
 */
export function quoteSell(view: MarketView, side: MarketSide, amountRaw: bigint | number, nowSec: number): SellQuote {
  const amount = toBig(amountRaw);
  const { reserveYes: x, reserveNo: y, lEff } = reservesAt(view, nowSec);
  const priceYes = view.endTs - nowSec > 0 ? priceFromReservesAcc(x, y, lEff) : view.priceYes;
  const live = !view.resolved && view.endTs > nowSec && view.lZero > 0 && lEff > 0 && amount > 0n;
  if (!live) return emptySell(side, amount, sidePrice(priceYes, side), lEff);

  const res = curveSell(x, y, lEff, Number(amount), side);
  const grossOutRaw = BigInt(Math.max(0, Math.floor(res.output)));
  const feeRaw = pmAmmFee(grossOutRaw);
  const usdcOutRaw = grossOutRaw - feeRaw;
  const mid = sidePrice(priceYes, side);
  const midValue = Number(amount) * mid;
  const pct = (v: bigint) => (midValue > 0 ? ((midValue - Number(v)) / midValue) * 100 : 0);
  return {
    side,
    amountRaw: amount,
    tradable: grossOutRaw > 0n,
    grossOutRaw,
    feeRaw,
    usdcOutRaw,
    midValueRaw: BigInt(Math.floor(midValue)),
    slippagePct: pct(usdcOutRaw),
    priceImpactPct: pct(grossOutRaw),
    avgPrice: Number(usdcOutRaw) / Number(amount),
    priceBefore: mid,
    priceAfter: sidePrice(priceFromReservesAcc(res.xNew, res.yNew, lEff), side),
    lEff,
  };
}

export interface BuyQuote {
  side: MarketSide;
  usdcInRaw: bigint;
  tradable: boolean;
  /** floor(usdcIn * 200 / 10_000), taken off the input. */
  feeRaw: bigint;
  /** usdcIn - fee: what actually trades on the curve. */
  netInRaw: bigint;
  /** floor(curve output): tokens minted to the buyer. */
  tokensOutRaw: bigint;
  /** usdcIn / tokensOut: USDC per token paid, fee included (0..1). */
  avgPrice: number;
  /** (avgPrice - mid) / mid * 100: how much worse than mid, fee included. */
  slippagePct: number;
  priceBefore: number;
  priceAfter: number;
  lEff: number;
}

/** Buy `side` tokens with `usdcInRaw` raw USDC at `nowSec`. The 2% fee comes off the input. */
export function quoteBuy(view: MarketView, side: MarketSide, usdcInRaw: bigint | number, nowSec: number): BuyQuote {
  const usdcIn = toBig(usdcInRaw);
  const { reserveYes: x, reserveNo: y, lEff } = reservesAt(view, nowSec);
  const priceYes = view.endTs - nowSec > 0 ? priceFromReservesAcc(x, y, lEff) : view.priceYes;
  const mid = sidePrice(priceYes, side);
  const feeRaw = pmAmmFee(usdcIn);
  const netInRaw = usdcIn - feeRaw;
  const live = !view.resolved && view.endTs > nowSec && view.lZero > 0 && lEff > 0 && netInRaw > 0n;
  if (!live) {
    return { side, usdcInRaw: usdcIn, tradable: false, feeRaw, netInRaw, tokensOutRaw: 0n, avgPrice: 0, slippagePct: 0, priceBefore: mid, priceAfter: mid, lEff };
  }
  const res = curveBuy(x, y, lEff, Number(netInRaw), side);
  const tokensOutRaw = BigInt(Math.max(0, Math.floor(res.output)));
  const avgPrice = tokensOutRaw > 0n ? Number(usdcIn) / Number(tokensOutRaw) : 0;
  return {
    side,
    usdcInRaw: usdcIn,
    tradable: tokensOutRaw > 0n,
    feeRaw,
    netInRaw,
    tokensOutRaw,
    avgPrice,
    slippagePct: avgPrice > 0 && mid > 0 ? ((avgPrice - mid) / mid) * 100 : 0,
    priceBefore: mid,
    priceAfter: sidePrice(priceFromReservesAcc(res.xNew, res.yNew, lEff), side),
    lEff,
  };
}

// ---------------------------------------------------------------------------
// AMM vs Rage Quit floor
// ---------------------------------------------------------------------------

export interface ExitComparison {
  amm: SellQuote;
  /** floor(amount * strike / 1e6): raw USDC the Rage Quit right pays. */
  floorRaw: bigint;
  /** floorRaw - amm.usdcOutRaw. Positive = Rage Quit pays more. */
  advantageRaw: bigint;
  /** advantage / amm out * 100 (null if the AMM would pay nothing). */
  advantagePct: number | null;
  rageQuitWins: boolean;
}

/** `strikeMicro` = micro-USDC per whole token (STRIKE_SCALE = $1.00), as in the offer. */
export function floorPayout(amountRaw: bigint | number, strikeMicro: bigint | number): bigint {
  return (toBig(amountRaw) * toBig(strikeMicro)) / STRIKE_SCALE;
}

export function compareExit(
  view: MarketView,
  side: MarketSide,
  amountRaw: bigint | number,
  strikeMicro: bigint | number,
  nowSec: number,
): ExitComparison {
  const amm = quoteSell(view, side, amountRaw, nowSec);
  const floorRaw = floorPayout(amountRaw, strikeMicro);
  const advantageRaw = floorRaw - amm.usdcOutRaw;
  return {
    amm,
    floorRaw,
    advantageRaw,
    advantagePct: amm.usdcOutRaw > 0n ? (Number(advantageRaw) / Number(amm.usdcOutRaw)) * 100 : null,
    rageQuitWins: advantageRaw > 0n,
  };
}

export interface SellSimPoint {
  t: number;
  secondsLeft: number;
  lEff: number;
  /** Net AMM proceeds (after the 2% fee), raw USDC / human USDC. */
  ammOutRaw: bigint;
  ammUsdc: number;
  /** Flat Rage Quit floor. */
  floorRaw: bigint;
  floorUsdc: number;
  slippagePct: number;
  advantageRaw: bigint;
  rageQuitWins: boolean;
}

export interface SimulateOptions {
  /** Default: view.asOf. */
  fromTs?: number;
  /** Default: endTs - 1 (the last second a swap can land). */
  toTs?: number;
}

/**
 * AMM proceeds vs the flat floor as expiry approaches. Assumes no other trades: the stored
 * reserves accrue forward to each `t` (constant price, reserves shrinking with L_eff), so depth
 * melts while the price stays put. Same position, recomputed at `points` evenly spaced times.
 */
export function simulateSellOverTime(
  view: MarketView,
  side: MarketSide,
  amountRaw: bigint | number,
  strikeMicro: bigint | number,
  points = 60,
  opts: SimulateOptions = {},
): SellSimPoint[] {
  const n = Math.max(2, Math.floor(points));
  const from = opts.fromTs ?? view.asOf;
  const to = opts.toTs ?? view.endTs - 1;
  const out: SellSimPoint[] = [];
  for (let i = 0; i < n; i++) {
    const t = from + ((to - from) * i) / (n - 1);
    const cmp = compareExit(view, side, amountRaw, strikeMicro, t);
    out.push({
      t,
      secondsLeft: Math.max(0, view.endTs - t),
      lEff: cmp.amm.lEff,
      ammOutRaw: cmp.amm.usdcOutRaw,
      ammUsdc: Number(cmp.amm.usdcOutRaw) / 1e6,
      floorRaw: cmp.floorRaw,
      floorUsdc: Number(cmp.floorRaw) / 1e6,
      slippagePct: cmp.amm.slippagePct,
      advantageRaw: cmp.advantageRaw,
      rageQuitWins: cmp.rageQuitWins,
    });
  }
  return out;
}

/** First simulated point where the floor beats the AMM (null if never). The "lines cross" marker. */
export const findCrossover = (sim: SellSimPoint[]): SellSimPoint | null => sim.find((p) => p.rageQuitWins) ?? null;
