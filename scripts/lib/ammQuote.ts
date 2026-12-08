/**
 * Self-contained pm-AMM sell quotes for the scripts (float64, display/estimation only).
 * (The reusable library lives in packages/core/src/pmAmm.ts on another branch; this is
 * deliberately independent so the probe/gate0 don't wait on it.)
 *
 * Curve, parametrised by z = (y - x) / L_eff   (price = Phi(z)):
 *   y(z) = L * (z*Phi(z) + phi(z))
 *   x(z) = L * (z*Phi(z) + phi(z) - z)
 * Same curve estimateSwapOutput (findXFromY/findYFromX) inverts.
 *
 * Selling s YES for USDC = trade s YES into the pool and take NO out, then redeem the pair:
 *   new state has x' = x + s - u, y' = y - u  =>  z' = z - s / L   (closed form)
 *   USDC out (gross) u = y - y(z')
 * Selling s NO: z' = z + s / L, u = x - x(z').
 * The 2% fee is taken off the USDC leg (net = 0.98 * gross).
 */
import { capitalPhi, phi, priceFromReserves, estimateSwapOutput } from "@pm-amm/sdk/math";

export const FEE = 0.02;

const yOf = (z: number, L: number) => L * (z * capitalPhi(z) + phi(z));
const xOf = (z: number, L: number) => L * (z * capitalPhi(z) + phi(z) - z);

export interface SellQuote {
  grossUsdc: number; // raw 6dp, before fee
  netUsdc: number; // raw 6dp, after 2% fee
  avgPrice: number; // netUsdc per token sold (0..1)
  priceBefore: number;
  priceAfter: number;
}

/** Quote selling `tokens` (raw 6dp) of `side` into the pool. */
export function quoteSell(
  x: number,
  y: number,
  lEff: number,
  tokens: number,
  side: "yes" | "no",
): SellQuote {
  const z = (y - x) / lEff;
  const priceBefore = capitalPhi(z);
  let gross: number;
  let zAfter: number;
  if (side === "yes") {
    zAfter = z - tokens / lEff;
    gross = y - yOf(zAfter, lEff);
  } else {
    zAfter = z + tokens / lEff;
    gross = x - xOf(zAfter, lEff);
  }
  gross = Math.max(0, Math.min(gross, tokens));
  const net = gross * (1 - FEE);
  return {
    grossUsdc: gross,
    netUsdc: net,
    avgPrice: tokens > 0 ? net / tokens : 0,
    priceBefore,
    priceAfter: capitalPhi(zAfter),
  };
}

/** Tokens received for spending `usdcIn` (raw) on `side`, fee-aware (quote on 98% of the input). */
export function quoteBuy(x: number, y: number, lEff: number, usdcIn: number, side: "yes" | "no") {
  const r = estimateSwapOutput(x, y, lEff, usdcIn * (1 - FEE), side);
  return { tokens: r.output, avgPrice: r.output > 0 ? usdcIn / r.output : 0, priceAfter: r.priceAfter };
}

export { priceFromReserves };

/**
 * Raw USDC input needed to end up with `tokens` (raw) of `side` from a pool in state (x, y, L_eff),
 * fee-aware (2% off the input). Bisection on quoteBuy. `ok` is false if the pool can't deliver that many.
 */
export function costToBuy(x: number, y: number, lEff: number, tokens: number, side: "yes" | "no") {
  let lo = 0;
  let hi = tokens * 20;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (quoteBuy(x, y, lEff, mid, side).tokens < tokens) lo = mid;
    else hi = mid;
  }
  return { usdc: hi, ok: quoteBuy(x, y, lEff, hi, side).tokens >= tokens * 0.999 };
}
