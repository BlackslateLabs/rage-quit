import { describe, expect, it } from "vitest";
import {
  U64_MAX,
  RageQuitModelError,
  capitalSavedPct,
  naiveReserve,
  payCeil,
  payFloor,
  premiumCost,
  premiumFloorReference,
  requiredReserve,
  strikesValid,
  validateStrikes,
} from "../src";

const T = 1_000_000n; // 1 whole token
const K40 = 400_000n;

const reserve = (o: Partial<Parameters<typeof requiredReserve>[0]>) =>
  requiredReserve({ outYes: 0n, outNo: 0n, invYes: 0n, invNo: 0n, kYes: K40, kNo: K40, ...o });

describe("pay rounding", () => {
  it("floors for payouts, ceils for reserves", () => {
    expect(payFloor(1n, K40)).toBe(0n);
    expect(payCeil(1n, K40)).toBe(1n);
    expect(payFloor(3n, 333_333n)).toBe(0n);
    expect(payCeil(3n, 333_333n)).toBe(1n);
    expect(payFloor(1_000n * T, K40)).toBe(400n * T);
    expect(payCeil(1_000n * T, K40)).toBe(400n * T);
  });

  it("exact multiples agree; non-multiples differ by exactly 1", () => {
    expect(payFloor(5n, 200_000n)).toBe(1n);
    expect(payCeil(5n, 200_000n)).toBe(1n);
    expect(payCeil(7n, 333_333n) - payFloor(7n, 333_333n)).toBe(1n);
  });

  it("zero in, zero out", () => {
    expect(payFloor(0n, K40)).toBe(0n);
    expect(payCeil(0n, K40)).toBe(0n);
    expect(payCeil(5n, 0n)).toBe(0n);
  });

  it("handles u64-max inputs via bigint (no 2^53 loss) and rejects u64 overflow", () => {
    expect(payFloor(U64_MAX, 1_000_000n)).toBe(U64_MAX);
    expect(payCeil(U64_MAX, 1_000_000n)).toBe(U64_MAX);
    expect(() => payFloor(U64_MAX, 1_000_001n)).toThrow(RageQuitModelError);
    try {
      payCeil(U64_MAX, 2_000_000n);
      throw new Error("expected throw");
    } catch (e) {
      expect((e as RageQuitModelError).code).toBe("MathOverflow");
    }
    expect(() => payFloor(-1n, 5n)).toThrow(RageQuitModelError);
    expect(() => payFloor(U64_MAX + 1n, 5n)).toThrow(RageQuitModelError);
  });
});

describe("requiredReserve (SPEC §2)", () => {
  it("worked example: 1,000 YES + 1,000 NO rights at 0.40 -> $400 vs naive $800", () => {
    const out = 1_000n * T;
    expect(reserve({ outYes: out, outNo: out })).toBe(400n * T);
    expect(naiveReserve({ outYes: out, outNo: out, kYes: K40, kNo: K40 })).toBe(800n * T);
    expect(capitalSavedPct(400n * T, 800n * T)).toBe(50);
  });

  it("one-sided: only the sold side needs cover", () => {
    expect(reserve({ outYes: 1_000n * T })).toBe(400n * T);
    expect(reserve({ outNo: 1_000n * T })).toBe(400n * T);
    expect(naiveReserve({ outYes: 1_000n * T, outNo: 0n, kYes: K40, kNo: K40 })).toBe(400n * T);
  });

  it("nothing sold -> zero", () => {
    expect(reserve({})).toBe(0n);
    expect(reserve({ invYes: 5n * T })).toBe(0n);
  });

  it("after the YES side is fully exercised: out_yes=0, inv_yes=1000, out_no=1000 -> 0", () => {
    const out = 1_000n * T;
    expect(reserve({ outYes: 0n, outNo: out, invYes: out })).toBe(0n);
  });

  it("after a partial YES exercise (400 left, 600 YES in inventory, 1000 NO out)", () => {
    // corners: (0,0)=0, (400,0)=160-min(1000,0)=160, (0,1000)=400-600<0, (400,1000)=560-1000<0 -> 160
    expect(reserve({ outYes: 400n * T, outNo: 1_000n * T, invYes: 600n * T })).toBe(160n * T);
  });

  it("inventory that covers only part of the NO exposure", () => {
    // inv_yes=100, out_no=1000: corner n=1000 -> 400 - min(100, 1000) = 300
    expect(reserve({ outNo: 1_000n * T, invYes: 100n * T })).toBe(300n * T);
  });

  it("asymmetric strikes (0.70 / 0.30) with 1,000 each", () => {
    const out = 1_000n * T;
    // corners: 700, 300, 0 (clamped from 1000-1000), so 700
    expect(reserve({ outYes: out, outNo: out, kYes: 700_000n, kNo: 300_000n })).toBe(700n * T);
    expect(naiveReserve({ outYes: out, outNo: out, kYes: 700_000n, kNo: 300_000n })).toBe(1_000n * T);
  });

  it("k sum exactly 1.00 gives no saving on the diagonal", () => {
    const out = 1_000n * T;
    // k_yes + k_no = 1: both-quit corner is 1000 - 1000 = 0; max(700, 300) = 700
    expect(reserve({ outYes: out, outNo: out, kYes: 600_000n, kNo: 400_000n })).toBe(600n * T);
  });

  it("rounds the reserve up (ceil) per corner", () => {
    // 3 raw units at 333_333 -> ceil = 1; one-sided so required = 1
    expect(reserve({ outYes: 3n, kYes: 333_333n, kNo: 333_333n })).toBe(1n);
    // two-sided: corners 1, 1, and 2 - min(3, 3)... pairs=min(0+3,0+3)=3 -> clamp; best = 1
    expect(reserve({ outYes: 3n, outNo: 3n, kYes: 333_333n, kNo: 333_333n })).toBe(1n);
  });

  it("never negative, even with large inventories", () => {
    expect(reserve({ outYes: 10n, outNo: 10n, invYes: 1_000n * T, invNo: 1_000n * T })).toBe(0n);
  });

  it("handles values near u64 max without overflow in intermediates", () => {
    const big = 10n ** 15n;
    expect(reserve({ outYes: big, outNo: big })).toBe(payCeil(big, K40));
  });
});

describe("naive / premium / strikes / pct / floor reference", () => {
  it("naiveReserve is the sum of two ceil puts", () => {
    expect(naiveReserve({ outYes: 3n, outNo: 3n, kYes: 333_333n, kNo: 333_333n })).toBe(2n);
  });

  it("premiumCost rounds up", () => {
    expect(premiumCost(1_000n * T, 40_000n)).toBe(40n * T);
    expect(premiumCost(1n, 40_000n)).toBe(1n);
    expect(premiumCost(0n, 40_000n)).toBe(0n);
  });

  it("validateStrikes", () => {
    expect(() => validateStrikes(500_000n, 500_000n)).not.toThrow();
    expect(() => validateStrikes(1n, 1n)).not.toThrow();
    for (const [a, b] of [
      [500_001n, 500_000n],
      [0n, 400_000n],
      [400_000n, 0n],
      [1_000_000n, 1n],
    ] as const) {
      try {
        validateStrikes(a, b);
        throw new Error("expected throw");
      } catch (e) {
        expect((e as RageQuitModelError).code).toBe("StrikesExceedOne");
      }
    }
    expect(strikesValid(400_000n, 400_000n)).toBe(true);
    expect(strikesValid(600_000n, 600_000n)).toBe(false);
  });

  it("capitalSavedPct", () => {
    expect(capitalSavedPct(0n, 0n)).toBe(0);
    expect(capitalSavedPct(800n, 800n)).toBe(0);
    expect(capitalSavedPct(0n, 800n)).toBe(100);
    expect(capitalSavedPct(1n, 3n)).toBe(66.66);
    expect(capitalSavedPct(900n, 800n)).toBe(0);
  });

  it("premiumFloorReference = k * P(side loses), in USDC", () => {
    expect(premiumFloorReference(400_000n, 0.5)).toBeCloseTo(0.2, 12);
    expect(premiumFloorReference(400_000n, 0.7)).toBeCloseTo(0.28, 12);
    expect(premiumFloorReference(400_000n, 0)).toBe(0);
    expect(() => premiumFloorReference(400_000n, 1.2)).toThrow(RangeError);
  });
});
