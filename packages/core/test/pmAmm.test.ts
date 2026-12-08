import { describe, expect, it } from "vitest";
import BN from "bn.js";
import { PublicKey } from "@solana/web3.js";
import { estimateSwapOutput } from "@pm-amm/sdk/math";
import type { MarketAccount } from "@pm-amm/sdk";
import {
  compareExit,
  curveBuy,
  curveSell,
  findCrossover,
  floorPayout,
  lEffAt,
  lEffCurve,
  normCdf,
  normInv,
  pmAmmFee,
  priceFromReservesAcc,
  quoteBuy,
  quoteSell,
  reservesAt,
  reservesFromPrice,
  simulateSellOverTime,
  syntheticMarketView,
  toMarketView,
  viewAt,
} from "../src";

const START = 1_800_000_000;
const DURATION = 3600; // 1h market
const END = START + DURATION;
// L_0 chosen so the pool is "worth" ~ $1000 at P = 0.5 at launch: V = L_eff * phi(0).
const L_ZERO = (1_000 * 1e6) / (0.3989422804014327 * Math.sqrt(DURATION));
const TOK = 1_000_000n; // 1 token

const mk = (over: Partial<Parameters<typeof syntheticMarketView>[0]> = {}) =>
  syntheticMarketView({ lZero: L_ZERO, startTs: START, endTs: END, nowSec: START, ...over });

describe("normal helpers", () => {
  it("cdf is accurate and inverts", () => {
    expect(normCdf(0)).toBeCloseTo(0.5, 14);
    expect(normCdf(1.96)).toBeCloseTo(0.9750021048517795, 12);
    expect(normCdf(-4)).toBeCloseTo(3.167124183311992e-5, 14);
    expect(normCdf(3.5) + normCdf(-3.5)).toBeCloseTo(1, 14);
    for (const p of [0.01, 0.2, 0.5, 0.83, 0.995]) expect(normCdf(normInv(p))).toBeCloseTo(p, 12);
  });
  it("reserves/price round trip and the pm-AMM invariant holds", () => {
    for (const p of [0.1, 0.4, 0.5, 0.77]) {
      const L = 5e8;
      const { reserveYes: x, reserveNo: y } = reservesFromPrice(p, L);
      expect(priceFromReservesAcc(x, y, L)).toBeCloseTo(p, 10);
      const d = y - x;
      const z = d / L;
      const pdf = Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI);
      expect((d * normCdf(z) + L * pdf - y) / L).toBeCloseTo(0, 10);
    }
  });
});

describe("fee", () => {
  it("is floor(x * 200 / 10_000), like swap.rs fee_of", () => {
    expect(pmAmmFee(1_000_000n)).toBe(20_000n);
    expect(pmAmmFee(49n)).toBe(0n);
    expect(pmAmmFee(50n)).toBe(1n);
    expect(pmAmmFee(123_456_789n)).toBe(2_469_135n);
  });
  it("sell: fee comes off the curve OUTPUT; buy: fee comes off the INPUT", () => {
    const v = mk();
    const sell = quoteSell(v, "yes", 100n * TOK, START);
    expect(sell.feeRaw).toBe(pmAmmFee(sell.grossOutRaw));
    expect(sell.usdcOutRaw).toBe(sell.grossOutRaw - sell.feeRaw);
    expect(sell.priceImpactPct).toBeLessThan(sell.slippagePct); // fee adds ~2 points
    expect(sell.slippagePct - sell.priceImpactPct).toBeCloseTo(2 * (sell.grossOutRaw === 0n ? 0 : Number(sell.grossOutRaw) / Number(sell.midValueRaw)), 1);

    const usdcIn = 50n * TOK;
    const buy = quoteBuy(v, "yes", usdcIn, START);
    expect(buy.feeRaw).toBe(pmAmmFee(usdcIn));
    expect(buy.netInRaw).toBe(usdcIn - buy.feeRaw);
    // Buying with net input on the curve equals the SDK's fee-unaware estimate on 0.98 x in.
    const sdk = estimateSwapOutput(v.reserveYes, v.reserveNo, v.lEff, Number(buy.netInRaw), "yes");
    expect(Number(buy.tokensOutRaw)).toBeCloseTo(Math.floor(sdk.output), -2); // within ~100 raw (SDK Phi is ~1e-7)
    expect(Math.abs(Number(buy.tokensOutRaw) - sdk.output) / sdk.output).toBeLessThan(1e-5);
  });
  it("buy matches the SDK estimateSwapOutput for both sides and several sizes", () => {
    for (const price of [0.2, 0.5, 0.8]) {
      const v = mk({ priceYes: price });
      for (const side of ["yes", "no"] as const) {
        for (const usdc of [1n, 20n, 400n]) {
          const q = quoteBuy(v, side, usdc * TOK, START);
          const sdk = estimateSwapOutput(v.reserveYes, v.reserveNo, v.lEff, Number(q.netInRaw), side);
          // SDK capitalPhi has ~1.5e-7 abs error, which scales with L_eff; ours is ~1e-13.
          expect(Math.abs(Number(q.tokensOutRaw) - sdk.output)).toBeLessThan(5e-7 * v.lEff + 2);
        }
      }
    }
  });
});

describe("curve", () => {
  it("sell is the exact inverse of buy (path independence of the pm-AMM invariant)", () => {
    for (const side of ["yes", "no"] as const) {
      const L = 4e8;
      const { reserveYes: x, reserveNo: y } = reservesFromPrice(0.6, L);
      const buy = curveBuy(x, y, L, 25e6, side);
      // After buying `output` tokens of `side` for 25 USDC, selling them back returns the 25 USDC.
      const back = curveSell(buy.xNew, buy.yNew, L, buy.output, side);
      expect(back.output).toBeCloseTo(25e6, 0);
      expect(back.xNew).toBeCloseTo(x, 0);
      expect(back.yNew).toBeCloseTo(y, 0);
    }
  });
});

describe("market view and price", () => {
  it("price is in (0,1), priceYes + priceNo = 1, and tracks the seeded price", () => {
    for (const p of [0.05, 0.3, 0.5, 0.9]) {
      const v = mk({ priceYes: p });
      expect(v.priceYes).toBeGreaterThan(0);
      expect(v.priceYes).toBeLessThan(1);
      expect(v.priceYes).toBeCloseTo(p, 8);
      expect(v.priceYes + v.priceNo).toBeCloseTo(1, 12);
    }
  });
  it("accrual keeps price constant while reserves shrink with L_eff", () => {
    const v = mk({ priceYes: 0.65 });
    for (const dt of [60, 1800, 3500]) {
      const r = reservesAt(v, START + dt);
      expect(priceFromReservesAcc(r.reserveYes, r.reserveNo, r.lEff)).toBeCloseTo(0.65, 8);
      expect(r.reserveYes).toBeLessThan(v.reserveYes);
      expect(r.lEff).toBeCloseTo(lEffAt(L_ZERO, END, START + dt), 6);
    }
    expect(viewAt(v, START + 1800).priceYes).toBeCloseTo(0.65, 8);
  });
  it("resolved markets report price 1/0 and are not tradable; expired too", () => {
    const won = mk({ resolved: true, winningSide: "yes", nowSec: END + 5 });
    expect(won.priceYes).toBe(1);
    expect(won.winningSide).toBe("yes");
    expect(quoteSell(won, "yes", 10n * TOK, END + 5).tradable).toBe(false);
    const expired = mk({ nowSec: END + 5 });
    expect(expired.secondsLeft).toBe(0);
    expect(expired.lEff).toBe(0);
    expect(expired.priceYes).toBeGreaterThan(0);
    const q = quoteSell(expired, "yes", 10n * TOK, END + 5);
    expect(q.tradable).toBe(false);
    expect(q.usdcOutRaw).toBe(0n);
    expect(quoteBuy(expired, "no", 10n * TOK, END + 5).tokensOutRaw).toBe(0n);
  });
  it("decodes an on-chain account (I80F48 fixed point, zero-trimmed name)", () => {
    const fx = (n: number) => new BN((BigInt(Math.round(n * 2 ** 20)) << 28n).toString()); // n * 2^48
    const name = Array(64).fill(0);
    [..."Will it rain?"].forEach((c, i) => (name[i] = c.charCodeAt(0)));
    const ref = mk({ priceYes: 0.4 });
    const pk = PublicKey.default;
    const account = {
      authority: pk, marketId: new BN(7), collateralMint: pk, yesMint: pk, noMint: pk, vault: pk,
      startTs: new BN(START), endTs: new BN(END), lZero: fx(L_ZERO), reserveYes: fx(ref.reserveYes), reserveNo: fx(ref.reserveNo),
      lastAccrualTs: new BN(START), totalLpShares: new BN(5), resolved: false, winningSide: 0, name,
    } as unknown as MarketAccount;
    const v = toMarketView(pk, account, START + 10);
    expect(v.name).toBe("Will it rain?");
    expect(v.marketId).toBe(7n);
    expect(v.secondsLeft).toBe(DURATION - 10);
    expect(v.priceYes).toBeCloseTo(0.4, 6);
    expect(v.winningSide).toBeNull();
    expect(v.lZero / L_ZERO).toBeCloseTo(1, 9);
    const done = toMarketView(pk, { ...account, resolved: true, winningSide: 2 } as MarketAccount, END + 1);
    expect(done.winningSide).toBe("no");
    expect(done.priceYes).toBe(0);
  });
});

describe("quoteSell", () => {
  it("is symmetric: YES at P equals NO at 1 - P", () => {
    const a = quoteSell(mk({ priceYes: 0.3 }), "yes", 200n * TOK, START);
    const b = quoteSell(mk({ priceYes: 0.7 }), "no", 200n * TOK, START);
    expect(Math.abs(Number(a.usdcOutRaw - b.usdcOutRaw))).toBeLessThanOrEqual(2);
    const c = quoteSell(mk({ priceYes: 0.5 }), "yes", 200n * TOK, START);
    const d = quoteSell(mk({ priceYes: 0.5 }), "no", 200n * TOK, START);
    expect(Math.abs(Number(c.usdcOutRaw - d.usdcOutRaw))).toBeLessThanOrEqual(2);
  });
  it("tiny size ~ mid price less 2% fee; avgPrice <= mid", () => {
    const v = mk({ priceYes: 0.5 });
    const q = quoteSell(v, "yes", 1n * TOK, START);
    expect(q.avgPrice).toBeCloseTo(0.5 * 0.98, 3);
    expect(q.priceImpactPct).toBeLessThan(0.2);
    expect(q.slippagePct).toBeGreaterThan(1.9);
  });
  it("slippage grows with size", () => {
    const v = mk({ priceYes: 0.5 });
    const s = [10n, 100n, 400n, 1500n].map((n) => quoteSell(v, "yes", n * TOK, START).slippagePct);
    for (let i = 1; i < s.length; i++) expect(s[i]).toBeGreaterThan(s[i - 1]);
    // and output is increasing but below mid value, bounded by the token amount at $1
    const big = quoteSell(v, "yes", 1500n * TOK, START);
    expect(big.usdcOutRaw).toBeLessThan(big.midValueRaw);
    expect(big.usdcOutRaw).toBeLessThan(1500n * TOK);
  });
  it("slippage grows as L_eff shrinks (same position, later)", () => {
    const v = mk({ priceYes: 0.5 });
    const ts = [0, 1800, 3000, 3500, 3590].map((d) => START + d);
    const sl = ts.map((t) => quoteSell(v, "yes", 300n * TOK, t).slippagePct);
    for (let i = 1; i < sl.length; i++) expect(sl[i]).toBeGreaterThan(sl[i - 1]);
    const outs = ts.map((t) => quoteSell(v, "yes", 300n * TOK, t).usdcOutRaw);
    for (let i = 1; i < outs.length; i++) expect(outs[i]).toBeLessThan(outs[i - 1]);
    // the very last second the AMM is nearly worthless for a large position
    expect(sl[sl.length - 1]).toBeGreaterThan(60);
  });
  it("selling moves the price against the seller", () => {
    const v = mk({ priceYes: 0.5 });
    const y = quoteSell(v, "yes", 300n * TOK, START);
    expect(y.priceAfter).toBeLessThan(y.priceBefore);
    const n = quoteSell(v, "no", 300n * TOK, START);
    expect(n.priceAfter).toBeLessThan(n.priceBefore);
  });
  it("buy then sell round trip loses about the two fees plus impact, never gains", () => {
    const v = mk({ priceYes: 0.5 });
    const buy = quoteBuy(v, "yes", 20n * TOK, START);
    const sell = quoteSell(v, "yes", buy.tokensOutRaw, START);
    expect(sell.usdcOutRaw).toBeLessThan(20n * TOK);
    expect(Number(sell.usdcOutRaw) / Number(20n * TOK)).toBeGreaterThan(0.94);
  });
  it("accepts number amounts and rejects zero", () => {
    const v = mk();
    expect(quoteSell(v, "yes", 5_000_000, START).usdcOutRaw).toBe(quoteSell(v, "yes", 5n * TOK, START).usdcOutRaw);
    expect(quoteSell(v, "yes", 0n, START).tradable).toBe(false);
  });
});

describe("lEffCurve", () => {
  it("decreases monotonically from L_eff(start) to exactly 0 at endTs", () => {
    const v = mk();
    const c = lEffCurve(v, 60);
    expect(c).toHaveLength(60);
    expect(c[0].t).toBe(START);
    expect(c[59].t).toBe(END);
    expect(c[0].fraction).toBeCloseTo(1, 12);
    expect(c[59].lEff).toBe(0);
    expect(c[59].fraction).toBe(0);
    for (let i = 1; i < c.length; i++) expect(c[i].lEff).toBeLessThan(c[i - 1].lEff);
    // sqrt shape: halfway through the time, L_eff is sqrt(1/2) of launch
    const mid = lEffCurve(v, 3);
    expect(mid[1].fraction).toBeCloseTo(Math.SQRT1_2, 9);
  });
  it("can start from now", () => {
    const c = lEffCurve(mk(), 10, START + 1800);
    expect(c[0].t).toBe(START + 1800);
    expect(c[0].fraction).toBeCloseTo(Math.SQRT1_2, 9);
  });
});

describe("compareExit / simulateSellOverTime", () => {
  const STRIKE = 400_000n; // 40c

  it("floor = floor(amount * strike / 1e6) and advantage = floor - amm", () => {
    expect(floorPayout(1_000n * TOK, STRIKE)).toBe(400n * TOK);
    expect(floorPayout(3n, 400_000n)).toBe(1n); // floors 1.2
    const v = mk({ priceYes: 0.5 });
    const c = compareExit(v, "yes", 1_000n * TOK, STRIKE, START);
    expect(c.floorRaw).toBe(400n * TOK);
    expect(c.advantageRaw).toBe(c.floorRaw - c.amm.usdcOutRaw);
    expect(c.rageQuitWins).toBe(c.advantageRaw > 0n);
  });
  it("AMM wins early with a small position at a mid price; floor wins when depth melts", () => {
    const v = mk({ priceYes: 0.5 });
    expect(compareExit(v, "yes", 10n * TOK, STRIKE, START).rageQuitWins).toBe(false); // 0.49 > 0.40
    expect(compareExit(v, "yes", 1_000n * TOK, STRIKE, END - 5).rageQuitWins).toBe(true);
  });
  it("the floor wins on a one-sided market where the AMM price is below the strike", () => {
    const v = mk({ priceYes: 0.2 });
    expect(compareExit(v, "yes", 100n * TOK, STRIKE, START).rageQuitWins).toBe(true);
  });
  it("simulation: flat floor, AMM falls, lines cross once", () => {
    const v = mk({ priceYes: 0.5 });
    const sim = simulateSellOverTime(v, "yes", 300n * TOK, STRIKE, 80);
    expect(sim).toHaveLength(80);
    expect(sim[0].t).toBe(v.asOf);
    expect(sim[79].t).toBe(END - 1);
    for (const p of sim) expect(p.floorRaw).toBe(120n * TOK);
    for (let i = 1; i < sim.length; i++) expect(sim[i].ammOutRaw).toBeLessThanOrEqual(sim[i - 1].ammOutRaw);
    expect(sim[0].rageQuitWins).toBe(false);
    expect(sim[79].rageQuitWins).toBe(true);
    const x = findCrossover(sim);
    expect(x).not.toBeNull();
    // once crossed, stays crossed
    const idx = sim.indexOf(x!);
    for (const p of sim.slice(idx)) expect(p.rageQuitWins).toBe(true);
    expect(findCrossover(simulateSellOverTime(mk({ priceYes: 0.9 }), "yes", 1n * TOK, STRIKE, 20))).toBeNull();
  });
});
