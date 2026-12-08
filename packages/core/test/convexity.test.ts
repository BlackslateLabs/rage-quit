/**
 * Brute-force check of the SPEC §2 claim "4 corners suffice".
 *
 * Two independent checks, on small grids (1 unit = u raw token units):
 *
 * A. Formula check. Over EVERY lattice state (y <= outYes, n <= outNo) compute
 *    g(y,n) = ceilPay(y u, kYes) + ceilPay(n u, kNo) - min(invYes + y u, invNo + n u)
 *    and assert max(0, max g) == requiredReserve (the 4 corners). Also with floor
 *    pay (what is actually paid): the true worst-case need is <= required and is
 *    within 2 raw units of it (one rounding unit per side); exactly equal when no rounding happens.
 *
 * B. Path check against the OfferModel. Sell rights, shrink the escrow to exactly
 *    `required`, then explore EVERY exercise sequence (any order, any chunking) and
 *    assert no payout ever fails and the escrow never dips below zero; for exact-rounding
 *    cases assert the bound is TIGHT (some path drives the escrow to exactly 0).
 */
import { describe, expect, it } from "vitest";
import { OfferModel, createOffer, naiveReserve, payCeil, payFloor, requiredReserve } from "../src";

const T = 1_000_000n;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

const STRIKE_PAIRS: [bigint, bigint][] = [
  [400_000n, 400_000n],
  [500_000n, 500_000n],
  [333_333n, 333_333n],
  [333_333n, 666_667n],
  [600_000n, 400_000n],
  [700_000n, 300_000n],
  [999_999n, 1n],
  [1n, 999_999n],
  [1n, 1n],
  [100_000n, 900_000n],
  [250_000n, 250_000n],
  [123_457n, 876_543n],
  [900_000n, 50_000n],
  [10n, 500_000n],
  [999_990n, 10n],
];
const UNITS = [1n, 3n, 7n, T]; // raw units per "unit token"; T = no rounding at all
const INVS = [0n, 1n, 2n, 3n, 6n];

describe("A. 4 corners == max over the whole lattice (formula level)", () => {
  it("ceil formula: required equals the lattice maximum exactly", () => {
    let cases = 0;
    for (const u of UNITS)
      for (const [kYes, kNo] of STRIKE_PAIRS)
        for (let oy = 0n; oy <= 6n; oy++)
          for (let on = 0n; on <= 6n; on++)
            for (const iy of INVS)
              for (const inn of INVS) {
                const inv = { yes: iy * u, no: inn * u };
                let best = 0n;
                for (let y = 0n; y <= oy; y++)
                  for (let n = 0n; n <= on; n++) {
                    const g = payCeil(y * u, kYes) + payCeil(n * u, kNo) - min(inv.yes + y * u, inv.no + n * u);
                    if (g > best) best = g;
                  }
                const req = requiredReserve({
                  outYes: oy * u,
                  outNo: on * u,
                  invYes: inv.yes,
                  invNo: inv.no,
                  kYes,
                  kNo,
                });
                expect(req, `u=${u} k=${kYes}/${kNo} out=${oy}/${on} inv=${iy}/${inn}`).toBe(best);
                cases++;
              }
    expect(cases).toBeGreaterThan(50_000);
  });

  it("floor (actual payout): true worst-case need <= required, slack <= 2 raw units, 0 when exact", () => {
    for (const u of UNITS)
      for (const [kYes, kNo] of STRIKE_PAIRS)
        for (let oy = 0n; oy <= 6n; oy++)
          for (let on = 0n; on <= 6n; on++)
            for (const iy of INVS)
              for (const inn of INVS) {
                const invYes = iy * u;
                const invNo = inn * u;
                let need = 0n;
                for (let y = 0n; y <= oy; y++)
                  for (let n = 0n; n <= on; n++) {
                    if (y === 0n && n === 0n) continue; // nothing exercised, nothing redeemed
                    // max cash out over paths to (y, n): one chunk per side maximises the floors
                    const paid = payFloor(y * u, kYes) + payFloor(n * u, kNo);
                    const g = paid - min(invYes + y * u, invNo + n * u);
                    if (g > need) need = g;
                  }
                const req = requiredReserve({ outYes: oy * u, outNo: on * u, invYes, invNo, kYes, kNo });
                const ctx = `u=${u} k=${kYes}/${kNo} out=${oy}/${on} inv=${iy}/${inn}`;
                expect(need <= req, ctx).toBe(true);
                expect(req - need <= 2n, ctx).toBe(true);
                if (u === T) expect(req, ctx).toBe(need);
              }
  });

  it("two-sided savings: required <= naive always, and < naive when k_yes + k_no <= 1 and both sides are sold", () => {
    for (const [kYes, kNo] of STRIKE_PAIRS)
      for (let oy = 0n; oy <= 6n; oy++)
        for (let on = 0n; on <= 6n; on++) {
          const q = { outYes: oy * T, outNo: on * T, invYes: 0n, invNo: 0n, kYes, kNo };
          const req = requiredReserve(q);
          const naive = naiveReserve(q);
          expect(req <= naive).toBe(true);
          if (oy > 0n && on > 0n) expect(req < naive).toBe(true);
        }
  });
});

describe("B. every exercise path against the OfferModel", () => {
  const NOW = 10n;
  const EXP = 1_000n;

  /** Build a model with `outYes/outNo` rights outstanding and `invYes/invNo` units of inventory (via real exercises), escrow == required. */
  function setup(u: bigint, kYes: bigint, kNo: bigint, outYes: bigint, outNo: bigint, preYes: bigint, preNo: bigint) {
    const m = createOffer(
      {
        underwriter: "uw",
        kYes,
        kNo,
        premiumYes: 0n,
        premiumNo: 0n,
        capYes: (outYes + preYes) * u,
        capNo: (outNo + preNo) * u,
        expiryTs: EXP,
        marketEndTs: EXP,
      },
      { now: 0n },
    );
    m.deposit(1_000_000n * T); // plenty for setup
    if (outYes + preYes > 0n) m.buyRight("y", "yes", (outYes + preYes) * u, NOW); // zero amounts are rejected (ZeroAmount)
    if (outNo + preNo > 0n) m.buyRight("n", "no", (outNo + preNo) * u, NOW);
    // build inventory: exercise only one side (so inventory is one-sided) or both (so pairs get redeemed)
    if (preYes > 0n) m.exercise("y", "yes", preYes * u, NOW);
    if (preNo > 0n) m.exercise("n", "no", preNo * u, NOW);
    m.withdraw(m.withdrawable, NOW); // shrink escrow to exactly required
    expect(m.state.escrowUsdc).toBe(m.required);
    return m;
  }

  /** DFS over all exercise sequences. Returns the minimum escrow USDC ever seen and the number of leaves. */
  function explore(m: OfferModel, u: bigint) {
    let minEscrow = m.state.escrowUsdc;
    let leaves = 0;
    const rec = (cur: OfferModel) => {
      const remY = cur.rightOf("y").yes / u;
      const remN = cur.rightOf("n").no / u;
      if (remY === 0n && remN === 0n) {
        leaves++;
        return;
      }
      for (const [holder, side, rem] of [
        ["y", "yes", remY],
        ["n", "no", remN],
      ] as const) {
        for (let c = 1n; c <= rem; c++) {
          const next = cur.clone();
          next.exercise(holder, side, c * u, NOW); // must not throw: the escrow always covers the payout
          expect(next.invariantHolds).toBe(true);
          expect(next.conservation().ok).toBe(true);
          if (next.state.escrowUsdc < minEscrow) minEscrow = next.state.escrowUsdc;
          rec(next);
        }
      }
    };
    rec(m);
    return { minEscrow, leaves };
  }

  const STRIKES_B: [bigint, bigint][] = [
    [400_000n, 400_000n],
    [333_333n, 666_667n],
    [700_000n, 300_000n],
    [999_999n, 1n],
    [500_000n, 500_000n],
    [250_000n, 100_000n],
  ];

  it("no exercise order or chunking can overdraw an escrow funded at exactly `required`", () => {
    let paths = 0;
    for (const u of [1n, 3n, T])
      for (const [kYes, kNo] of STRIKES_B)
        for (const [oy, on] of [
          [1n, 1n],
          [2n, 2n],
          [3n, 3n],
          [3n, 1n],
          [0n, 3n],
          [3n, 0n],
        ] as const)
          for (const [py, pn] of [
            [0n, 0n],
            [2n, 0n],
            [0n, 2n],
            [1n, 1n],
          ] as const) {
            const m = setup(u, kYes, kNo, oy, on, py, pn);
            const { minEscrow, leaves } = explore(m, u);
            paths += leaves;
            expect(minEscrow >= 0n).toBe(true);
            // tightness without rounding: the reserve is exactly the worst case
            if (u === T && m.required > 0n) {
              expect(minEscrow, `k=${kYes}/${kNo} out=${oy}/${on} pre=${py}/${pn}`).toBe(0n);
            }
          }
    expect(paths).toBeGreaterThan(1_000);
  });

  it("SPEC worked example is tight: exercising YES first drives the escrow to exactly $0", () => {
    const m = setup(T, 400_000n, 400_000n, 3n, 3n, 0n, 0n);
    expect(m.required).toBe(payCeil(3n * T, 400_000n)); // 1.2 USDC, vs naive 2.4
    expect(m.naive).toBe(2n * m.required);
    const { minEscrow } = explore(m, T);
    expect(minEscrow).toBe(0n);
  });
});
