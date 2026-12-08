import { describe, expect, it } from "vitest";
import {
  OfferModel,
  RageQuitModelError,
  RAGE_QUIT_ERROR_NAMES,
  createOffer,
  rageQuitErrorNumber,
  type CreateOfferParams,
  type RageQuitErrorCode,
} from "../src";

const T = 1_000_000n;
const NOW = 100n;
const EXPIRY = 9_000n;
const END = 10_000n;
const UW = "underwriter";

const params = (o: Partial<CreateOfferParams> = {}): CreateOfferParams => ({
  underwriter: UW,
  kYes: 400_000n,
  kNo: 400_000n,
  premiumYes: 40_000n,
  premiumNo: 40_000n,
  capYes: 5_000n * T,
  capNo: 5_000n * T,
  expiryTs: EXPIRY,
  marketEndTs: END,
  ...o,
});

const fresh = (o: Partial<CreateOfferParams> = {}) => createOffer(params(o), { now: NOW });

/** Assert `fn` throws RageQuitModelError with the given code. */
function expectCode(fn: () => unknown, code: RageQuitErrorCode) {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(RageQuitModelError);
    expect((e as RageQuitModelError).code).toBe(code);
    return;
  }
  throw new Error(`expected ${code}, but nothing was thrown`);
}

/** SPEC test 1 setup: $400 deposited, 1,000 YES + 1,000 NO rights sold at 0.40. */
function twoSided() {
  const m = fresh();
  m.deposit(400n * T);
  m.buyRight("alice", "yes", 1_000n * T, NOW);
  m.buyRight("bob", "no", 1_000n * T, NOW);
  return m;
}

describe("error codes", () => {
  it("match the on-chain enum order (6000 + index)", () => {
    expect(RAGE_QUIT_ERROR_NAMES).toEqual([
      "StrikesExceedOne",
      "Expired",
      "MarketResolved",
      "NotExpired",
      "CapExceeded",
      "InsufficientRight",
      "InsufficientReserve",
      "WrongMarket",
      "Unauthorized",
      "MathOverflow",
      "InvalidExpiry",
      "ZeroAmount",
    ]);
    expect(rageQuitErrorNumber("ZeroAmount")).toBe(6011);
    expect(rageQuitErrorNumber("InsufficientReserve")).toBe(6006);
    expect(new RageQuitModelError("MathOverflow").number).toBe(6009);
  });
});

describe("SPEC §3 test 1: two-sided reserve", () => {
  it("1,000 YES + 1,000 NO rights at 0.40 with $400 -> OK; 1,001st right -> InsufficientReserve", () => {
    const m = twoSided();
    expect(m.state.escrowUsdc).toBe(400n * T);
    expect(m.required).toBe(400n * T);
    expect(m.naive).toBe(800n * T);
    expect(m.invariantHolds).toBe(true);
    expect(m.state.outYes).toBe(1_000n * T);
    expect(m.state.outNo).toBe(1_000n * T);

    const before = m.clone();
    // one more right (one raw unit) on either side pushes required above $400
    expectCode(() => m.buyRight("carol", "yes", 1n, NOW), "InsufficientReserve");
    expectCode(() => m.buyRight("carol", "no", 1n, NOW), "InsufficientReserve");
    // whole-token granularity too: the 1,001st right
    expectCode(() => m.buyRight("carol", "yes", 1n * T, NOW), "InsufficientReserve");
    // failed ops leave state untouched
    expect(m.state).toEqual(before.state);
    expect(m.flows).toEqual(before.flows);
    expect(m.holders).toEqual(before.holders);
  });

  it("premium goes straight to the underwriter, not into escrow", () => {
    const m = twoSided();
    // 1000 tokens * 0.04 = $40 per side
    expect(m.flows.premiumsToUnderwriter).toBe(80n * T);
    expect(m.state.escrowUsdc).toBe(400n * T);
  });

  it("one-sided capacity: with $400, only 1,000 YES rights can be sold alone... and 1,000 NO on top for free", () => {
    const m = fresh();
    m.deposit(400n * T);
    m.buyRight("alice", "yes", 1_000n * T, NOW);
    expect(m.required).toBe(400n * T);
    m.buyRight("bob", "no", 1_000n * T, NOW);
    expect(m.required).toBe(400n * T);
  });

  it("nothing can be sold without a deposit", () => {
    const m = fresh();
    expectCode(() => m.buyRight("alice", "yes", 1n, NOW), "InsufficientReserve");
  });

  it("cap is enforced before the reserve", () => {
    const m = fresh({ capYes: 10n * T });
    m.deposit(1_000n * T);
    expectCode(() => m.buyRight("alice", "yes", 10n * T + 1n, NOW), "CapExceeded");
    m.buyRight("alice", "yes", 10n * T, NOW);
    expectCode(() => m.buyRight("alice", "yes", 1n, NOW), "CapExceeded");
    // the NO side has its own cap
    m.buyRight("alice", "no", 1n * T, NOW);
  });
});

describe("SPEC §3 test 2: YES quitter", () => {
  it("exercises 1,000 -> gets $400; escrow holds 1,000 YES", () => {
    const m = twoSided();
    const r = m.exercise("alice", "yes", 1_000n * T, NOW + 1n);
    expect(r.paid).toBe(400n * T);
    expect(r.pairsRedeemed).toBe(0n);
    expect(m.state.escrowUsdc).toBe(0n);
    expect(m.state.escrowYes).toBe(1_000n * T);
    expect(m.state.escrowNo).toBe(0n);
    expect(m.state.outYes).toBe(0n);
    expect(m.state.outNo).toBe(1_000n * T);
    expect(m.rightOf("alice").yes).toBe(0n);
    // the NO right is now fully covered by the inventory
    expect(m.required).toBe(0n);
    expect(m.invariantHolds).toBe(true);
    expect(m.conservation().ok).toBe(true);
  });
});

describe("SPEC §3 test 3: NO quitter with escrow at $0", () => {
  it("redeems 1,000 pairs first, holder gets $400, escrow ends at $600 and 0 tokens", () => {
    const m = twoSided();
    m.exercise("alice", "yes", 1_000n * T, NOW + 1n);
    expect(m.state.escrowUsdc).toBe(0n);

    const r = m.exercise("bob", "no", 1_000n * T, NOW + 2n);
    expect(r.pairsRedeemed).toBe(1_000n * T);
    expect(r.paid).toBe(400n * T);
    expect(r.escrowUsdcAfter).toBe(600n * T);
    expect(m.state.escrowUsdc).toBe(600n * T); // $400 deposit + $200 gain
    expect(m.state.escrowYes).toBe(0n);
    expect(m.state.escrowNo).toBe(0n);
    expect(m.state.pairsRedeemed).toBe(1_000n * T);
    expect(m.state.outYes).toBe(0n);
    expect(m.state.outNo).toBe(0n);
    expect(m.required).toBe(0n);
    expect(m.conservation().ok).toBe(true);
    expect(m.flows.paidOut).toBe(800n * T);
  });

  it("order does not matter: NO quits first, then YES", () => {
    const m = twoSided();
    m.exercise("bob", "no", 1_000n * T, NOW + 1n);
    const r = m.exercise("alice", "yes", 1_000n * T, NOW + 2n);
    expect(r.pairsRedeemed).toBe(1_000n * T);
    expect(m.state.escrowUsdc).toBe(600n * T);
  });

  it("partial exercise interleaving ends in the same place", () => {
    const m = twoSided();
    for (let i = 0; i < 10; i++) {
      m.exercise("alice", "yes", 100n * T, NOW + 1n);
      m.exercise("bob", "no", 100n * T, NOW + 1n);
      expect(m.invariantHolds).toBe(true);
    }
    expect(m.state.escrowUsdc).toBe(600n * T);
    expect(m.state.pairsRedeemed).toBe(1_000n * T);
  });

  it("cannot exercise more than the Right holds", () => {
    const m = twoSided();
    expectCode(() => m.exercise("alice", "yes", 1_000n * T + 1n, NOW), "InsufficientRight");
    expectCode(() => m.exercise("alice", "no", 1n, NOW), "InsufficientRight");
    expectCode(() => m.exercise("nobody", "yes", 1n, NOW), "InsufficientRight");
  });
});

describe("SPEC §3 test 4: withdraw", () => {
  it("below required fails, at/above required OK", () => {
    const m = twoSided();
    m.deposit(100n * T); // escrow 500, required 400
    expect(m.withdrawable).toBe(100n * T);
    expectCode(() => m.withdraw(100n * T + 1n, NOW), "InsufficientReserve");
    const before = m.state;
    expectCode(() => m.withdraw(500n * T, NOW), "InsufficientReserve");
    expect(m.state).toEqual(before);
    m.withdraw(100n * T, NOW);
    expect(m.state.escrowUsdc).toBe(400n * T);
    expectCode(() => m.withdraw(1n, NOW), "InsufficientReserve");
    expect(m.conservation().ok).toBe(true);
  });

  it("only the underwriter may deposit or withdraw", () => {
    const m = twoSided();
    m.deposit(100n * T);
    expectCode(() => m.withdraw(1n, NOW, "mallory"), "Unauthorized");
    expectCode(() => m.deposit(1n, "mallory"), "Unauthorized");
  });

  it("with nothing outstanding the whole escrow is withdrawable", () => {
    const m = fresh();
    m.deposit(50n * T);
    m.withdraw(50n * T, NOW);
    expect(m.state.escrowUsdc).toBe(0n);
  });

  it("after expiry anything goes, even below required", () => {
    const m = twoSided();
    m.withdraw(400n * T, EXPIRY);
    expect(m.state.escrowUsdc).toBe(0n);
    expectCode(() => m.withdraw(1n, EXPIRY), "MathOverflow"); // more than the escrow holds
  });

  it("the exercise-then-withdraw profit: after both quit the $600 is all withdrawable", () => {
    const m = twoSided();
    m.exercise("alice", "yes", 1_000n * T, NOW);
    m.exercise("bob", "no", 1_000n * T, NOW);
    m.withdraw(600n * T, NOW);
    expect(m.state.escrowUsdc).toBe(0n);
  });
});

describe("SPEC §3 test 5: after expiry / after resolution", () => {
  it("exercise at/after expiry fails with Expired", () => {
    const m = twoSided();
    expectCode(() => m.exercise("alice", "yes", 1n * T, EXPIRY), "Expired");
    expectCode(() => m.exercise("alice", "yes", 1n * T, EXPIRY + 1n), "Expired");
    m.exercise("alice", "yes", 1n * T, EXPIRY - 1n);
  });

  it("exercise after the market resolved fails with MarketResolved", () => {
    const m = twoSided();
    const before = m.state;
    expectCode(() => m.exercise("alice", "yes", 1n * T, NOW, true), "MarketResolved");
    expect(m.state).toEqual(before);
  });

  it("buy_right at/after expiry or after resolution fails", () => {
    const m = twoSided();
    m.deposit(1_000n * T);
    expectCode(() => m.buyRight("carol", "yes", 1n, EXPIRY), "Expired");
    expectCode(() => m.buyRight("carol", "yes", 1n, NOW, true), "MarketResolved");
  });

  it("reclaim before expiry fails; after expiry sweeps everything to the underwriter", () => {
    const m = twoSided();
    m.exercise("alice", "yes", 1_000n * T, NOW); // escrow: $0 + 1000 YES
    expectCode(() => m.reclaim(EXPIRY - 1n), "NotExpired");
    expectCode(() => m.reclaim(EXPIRY, "mallory"), "Unauthorized");
    const out = m.reclaim(EXPIRY);
    expect(out).toEqual({ usdc: 0n, yes: 1_000n * T, no: 0n });
    expect(m.state.escrowYes).toBe(0n);
    expect(m.conservation().ok).toBe(true);
    // rights are dead after expiry
    expectCode(() => m.exercise("bob", "no", 1n, EXPIRY), "Expired");
  });
});

describe("SPEC §3 test 6: strikes", () => {
  it("k_yes + k_no > 1e6 fails with StrikesExceedOne", () => {
    expectCode(() => fresh({ kYes: 500_001n, kNo: 500_000n }), "StrikesExceedOne");
    expectCode(() => fresh({ kYes: 1_000_000n, kNo: 1n }), "StrikesExceedOne");
  });
  it("zero strike fails", () => {
    expectCode(() => fresh({ kYes: 0n }), "StrikesExceedOne");
    expectCode(() => fresh({ kNo: 0n }), "StrikesExceedOne");
  });
  it("sum exactly 1e6 is fine", () => {
    expect(fresh({ kYes: 500_000n, kNo: 500_000n }).state.kYes).toBe(500_000n);
    expect(fresh({ kYes: 999_999n, kNo: 1n }).state.kNo).toBe(1n);
  });
});

describe("create_offer validations", () => {
  it("expiry must be in the future and <= market end", () => {
    expectCode(() => createOffer(params({ expiryTs: NOW }), { now: NOW }), "InvalidExpiry");
    expectCode(() => createOffer(params({ expiryTs: END + 1n }), { now: NOW }), "InvalidExpiry");
    createOffer(params({ expiryTs: END }), { now: NOW });
  });
  it("zero amounts are rejected with ZeroAmount", () => {
    const m = createOffer(params(), { now: NOW });
    expectCode(() => m.deposit(0n), "ZeroAmount");
    expectCode(() => m.withdraw(0n, NOW), "ZeroAmount");
    expectCode(() => m.buyRight("alice", "yes", 0n, NOW), "ZeroAmount");
    expectCode(() => m.exercise("alice", "yes", 0n, NOW), "ZeroAmount");
  });
  it("rejects resolved markets", () => {
    expectCode(() => createOffer(params(), { now: NOW, marketResolved: true }), "MarketResolved");
  });
  it("OfferModel.create is the same as createOffer", () => {
    expect(OfferModel.create(params(), { now: NOW }).state).toEqual(createOffer(params(), { now: NOW }).state);
  });
});

describe("numerics", () => {
  it("sub-token rounding: reserve ceils, payout floors, premium ceils", () => {
    const m = fresh({ kYes: 333_333n, kNo: 333_333n, premiumYes: 1n, premiumNo: 1n });
    m.deposit(1n);
    const b = m.buyRight("alice", "yes", 3n, NOW);
    expect(b.premium).toBe(1n); // ceil(3 * 1 / 1e6)
    expect(m.required).toBe(1n); // ceil(3 * 333333 / 1e6) = 1
    const r = m.exercise("alice", "yes", 3n, NOW);
    expect(r.paid).toBe(0n); // floor
    expect(m.conservation().ok).toBe(true);
  });

  it("MathOverflow on u64 overflow", () => {
    const m = fresh({ capYes: (1n << 64n) - 1n });
    m.deposit((1n << 64n) - 1n);
    expectCode(() => m.deposit(1n), "MathOverflow");
    expectCode(() => m.buyRight("a", "yes", -1n, NOW), "MathOverflow");
    expectCode(() => m.buyRight("a", "yes", 1n << 64n, NOW), "MathOverflow");
  });

  it("clone is independent (previews don't leak)", () => {
    const m = twoSided();
    const preview = m.clone();
    preview.exercise("alice", "yes", 1_000n * T, NOW);
    expect(m.state.escrowUsdc).toBe(400n * T);
    expect(m.rightOf("alice").yes).toBe(1_000n * T);
    expect(preview.rightOf("alice").yes).toBe(0n);
  });
});
