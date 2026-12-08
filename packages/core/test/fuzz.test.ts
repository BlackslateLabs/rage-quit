/**
 * SPEC §3 test 7: random deposit / withdraw / buy / exercise sequences against the
 * OfferModel. After every successful op: escrow_usdc >= required, and USDC + token
 * conservation. Failed ops must leave state unchanged. Deterministic (seeded mulberry32).
 */
import { describe, expect, it } from "vitest";
import { OfferModel, RageQuitModelError, createOffer, requiredReserve, type RageQuitErrorCode, type Side } from "../src";

const T = 1_000_000n;
const NOW = 1_000n;
const EXPIRY = 50_000n;

/** mulberry32: tiny seeded PRNG, returns floats in [0, 1). */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class Rng {
  private next: () => number;
  constructor(seed: number) {
    this.next = mulberry32(seed);
  }
  float() {
    return this.next();
  }
  /** integer in [lo, hi] */
  int(lo: number, hi: number) {
    return lo + Math.floor(this.next() * (hi - lo + 1));
  }
  big(lo: bigint, hi: bigint): bigint {
    if (hi <= lo) return lo;
    const span = hi - lo + 1n;
    // 53 bits of entropy twice is plenty for these ranges
    const r = (BigInt(Math.floor(this.next() * 2 ** 26)) << 26n) | BigInt(Math.floor(this.next() * 2 ** 26));
    return lo + ((r * span) >> 52n);
  }
  pick<X>(xs: readonly X[]): X {
    return xs[this.int(0, xs.length - 1)];
  }
  chance(p: number) {
    return this.next() < p;
  }
  /** Amount with a deliberately nasty mix: tiny raw units, odd mid-sizes, whole tokens. */
  amount(max: bigint): bigint {
    if (max <= 0n) return 0n;
    const roll = this.float();
    let v: bigint;
    if (roll < 0.25) v = this.big(0n, 20n);
    else if (roll < 0.5) v = this.big(0n, 50_000_000n);
    else if (roll < 0.8) v = this.big(0n, 1_000n) * T;
    else v = this.big(0n, max);
    return v > max ? max : v;
  }
}

const ALLOWED: Record<string, RageQuitErrorCode[]> = {
  // ZeroAmount: random draws can be 0, which the program rejects (INTERFACE.md 6011).
  deposit: ["ZeroAmount"],
  withdraw: ["InsufficientReserve", "ZeroAmount"],
  buy: ["CapExceeded", "InsufficientReserve", "Expired", "MarketResolved", "ZeroAmount"],
  // Exercise must NEVER fail for reserve reasons if the invariant held before it.
  exercise: ["InsufficientRight", "Expired", "MarketResolved", "ZeroAmount"],
};

function randomOffer(rng: Rng): OfferModel {
  let kYes: bigint;
  let kNo: bigint;
  const style = rng.int(0, 5);
  if (style === 0) {
    kYes = 400_000n;
    kNo = 400_000n;
  } else if (style === 1) {
    kYes = 500_000n;
    kNo = 500_000n; // sum exactly 1.00
  } else if (style === 2) {
    kYes = 333_333n;
    kNo = 333_333n;
  } else if (style === 3) {
    kYes = rng.big(1n, 999_999n);
    kNo = 1_000_000n - kYes; // sum exactly 1.00, odd split
  } else if (style === 4) {
    kYes = rng.big(1n, 20n);
    kNo = rng.big(1n, 999_990n); // extreme small strike
  } else {
    kYes = rng.big(1n, 999_999n);
    kNo = rng.big(1n, 1_000_000n - kYes);
  }
  const cap = () => (rng.chance(0.3) ? rng.big(1n, 100n) * T : rng.big(1n, 5_000n) * T);
  return createOffer(
    {
      underwriter: "uw",
      kYes,
      kNo,
      premiumYes: rng.big(0n, 900_000n),
      premiumNo: rng.big(0n, 900_000n),
      capYes: cap(),
      capNo: cap(),
      expiryTs: EXPIRY,
      marketEndTs: EXPIRY + 100n,
    },
    { now: NOW },
  );
}

interface Stats {
  ok: Record<string, number>;
  fail: Record<string, number>;
  pairs: number;
  sequencesWithPairs: number;
}

function runSequence(seed: number, nOps: number, stats: Stats) {
  const rng = new Rng(seed);
  const m = randomOffer(rng);
  const holders = ["h0", "h1", "h2", "h3", "h4"];
  const count = (bucket: Record<string, number>, k: string) => (bucket[k] = (bucket[k] ?? 0) + 1);

  for (let i = 0; i < nOps; i++) {
    const ctx = `seed=${seed} op=${i}`;
    const before = m.clone();
    const s0 = m.state;
    const roll = rng.float();
    let kind: keyof typeof ALLOWED;
    let run: () => unknown;

    if (roll < 0.15) {
      kind = "deposit";
      const amt = rng.amount(10_000n * T);
      run = () => m.deposit(amt);
    } else if (roll < 0.3) {
      kind = "withdraw";
      // mix: random, exactly the withdrawable amount, one past it
      const w = m.withdrawable;
      const amt = rng.pick([rng.amount(s0.escrowUsdc), w, w + 1n, rng.amount(w)]);
      run = () => m.withdraw(amt, NOW + BigInt(i));
    } else if (roll < 0.62) {
      kind = "buy";
      const side: Side = rng.chance(0.5) ? "yes" : "no";
      const room = m.capacityLeft(side);
      const amt = rng.pick([rng.amount(room), rng.amount(room + 5n * T)]);
      const h = rng.pick(holders);
      const late = rng.chance(0.02);
      const resolved = rng.chance(0.02);
      run = () => m.buyRight(h, side, amt, late ? EXPIRY + BigInt(i) : NOW + BigInt(i), resolved);
    } else {
      kind = "exercise";
      const side: Side = rng.chance(0.5) ? "yes" : "no";
      const h = rng.pick(holders);
      const held = m.rightOf(h)[side];
      const amt = rng.pick([rng.amount(held), held, rng.amount(held + 5n * T)]);
      const late = rng.chance(0.02);
      const resolved = rng.chance(0.02);
      run = () => m.exercise(h, side, amt, late ? EXPIRY + BigInt(i) : NOW + BigInt(i), resolved);
    }

    try {
      run();
      count(stats.ok, kind);
    } catch (e) {
      expect(e, ctx).toBeInstanceOf(RageQuitModelError);
      const code = (e as RageQuitModelError).code;
      expect(ALLOWED[kind], `${ctx} ${kind} threw ${code}: ${(e as Error).message}`).toContain(code);
      count(stats.fail, `${kind}:${code}`);
      // failed ops leave state unchanged
      expect(m.state, ctx).toEqual(before.state);
      expect(m.flows, ctx).toEqual(before.flows);
      expect(m.holders, ctx).toEqual(before.holders);
      for (const h of holders) expect(m.rightOf(h), ctx).toEqual(before.rightOf(h));
    }

    // invariants after EVERY op (successful or not)
    const s = m.state;
    expect(s.escrowUsdc >= m.required, `${ctx} escrow < required`).toBe(true);
    expect(s.escrowUsdc >= requiredReserve({ ...s, invYes: s.escrowYes, invNo: s.escrowNo }), ctx).toBe(true);
    const c = m.conservation();
    expect(c.ok, `${ctx} conservation ${JSON.stringify(c, (_, v) => (typeof v === "bigint" ? v.toString() : v))}`).toBe(true);
    // rights bookkeeping: sum of per-holder rights == outstanding; sold >= out; sold <= cap
    let sy = 0n;
    let sn = 0n;
    for (const h of holders) {
      sy += m.rightOf(h).yes;
      sn += m.rightOf(h).no;
    }
    expect(sy, ctx).toBe(s.outYes);
    expect(sn, ctx).toBe(s.outNo);
    expect(s.soldYes >= s.outYes && s.soldYes <= s.capYes, ctx).toBe(true);
    expect(s.soldNo >= s.outNo && s.soldNo <= s.capNo, ctx).toBe(true);
    // at most one inventory side is non-zero (pairs are redeemed eagerly)
    expect(s.escrowYes === 0n || s.escrowNo === 0n, ctx).toBe(true);
    // redeemed pairs counter agrees with the flow counter
    expect(s.pairsRedeemed, ctx).toBe(m.flows.pairsRedeemed);
  }

  if (m.state.pairsRedeemed > 0n) stats.sequencesWithPairs++;
  stats.pairs += Number(m.state.pairsRedeemed > 0n);

  // wind down: after expiry the underwriter reclaims everything and conservation still holds
  m.reclaim(EXPIRY);
  expect(m.state.escrowUsdc).toBe(0n);
  expect(m.state.escrowYes).toBe(0n);
  expect(m.state.escrowNo).toBe(0n);
  expect(m.conservation().ok).toBe(true);
}

describe("fuzz: random op sequences (SPEC §3 test 7)", () => {
  const SEEDS = [1, 7, 42, 1337, 20261208];
  for (const baseSeed of SEEDS) {
    it(`seed family ${baseSeed}: 400 sequences x 60 ops`, () => {
      const stats: Stats = { ok: {}, fail: {}, pairs: 0, sequencesWithPairs: 0 };
      for (let q = 0; q < 400; q++) runSequence(baseSeed * 100_000 + q, 60, stats);
      // the fuzzer must actually reach the interesting paths
      expect(stats.ok.deposit).toBeGreaterThan(1_000);
      expect(stats.ok.buy).toBeGreaterThan(1_000);
      expect(stats.ok.exercise).toBeGreaterThan(1_000);
      expect(stats.ok.withdraw).toBeGreaterThan(100);
      expect(stats.fail["buy:InsufficientReserve"]).toBeGreaterThan(10);
      expect(stats.fail["withdraw:InsufficientReserve"]).toBeGreaterThan(10);
      expect(stats.sequencesWithPairs).toBeGreaterThan(50); // pair redemption actually exercised
    });
  }

  it("exercise never fails for reserve reasons, even right at the capacity edge", () => {
    // deterministic stress: fill capacity exactly to the reserve, then everybody quits in random order
    for (let seed = 1; seed <= 300; seed++) {
      const rng = new Rng(seed);
      const m = randomOffer(rng);
      m.deposit(rng.big(1n, 2_000n) * T);
      const holders = ["a", "b", "c"];
      // greedily sell until the reserve says stop
      for (let i = 0; i < 40; i++) {
        const side: Side = rng.chance(0.5) ? "yes" : "no";
        const amt = rng.amount(m.capacityLeft(side));
        try {
          m.buyRight(rng.pick(holders), side, amt, NOW);
        } catch (e) {
          expect((e as RageQuitModelError).code).toMatch(/CapExceeded|InsufficientReserve|ZeroAmount/);
        }
      }
      // now everyone exercises everything, random order and chunking
      const jobs: [string, Side][] = holders.flatMap((h) => (["yes", "no"] as Side[]).map((s) => [h, s] as [string, Side]));
      while (jobs.length) {
        const [h, s] = jobs[rng.int(0, jobs.length - 1)];
        const held = m.rightOf(h)[s];
        if (held === 0n) {
          jobs.splice(jobs.findIndex((j) => j[0] === h && j[1] === s), 1);
          continue;
        }
        const amt = rng.chance(0.5) ? held : rng.amount(held) || 1n;
        m.exercise(h, s, amt > held ? held : amt, NOW + 1n); // must not throw
        expect(m.invariantHolds).toBe(true);
        expect(m.conservation().ok).toBe(true);
      }
      expect(m.state.outYes).toBe(0n);
      expect(m.state.outNo).toBe(0n);
    }
  });
});
