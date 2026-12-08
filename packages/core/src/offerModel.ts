/**
 * Pure in-memory model of one rage_quit Offer. Mirrors the program semantics of
 * docs/SPEC.md §3 / docs/INTERFACE.md instruction by instruction, including the
 * order of checks and the error names. Used for tests, fuzzing and (later) for
 * frontend previews: `model.clone().exercise(...)` shows what a tx would do.
 *
 * Every mutating method is atomic: on any thrown RageQuitModelError the model is left
 * exactly as it was.
 *
 * Not modelled: SPL token plumbing of the holder (balances of holders), pm-AMM
 * itself (we only assume `redeem_pair(p)` turns p YES + p NO into p USDC), and
 * rent/ATA creation.
 */
import { RageQuitModelError } from "./modelError";
import { U64_MAX, naiveReserve, payCeil, payFloor, requiredReserve, validateStrikes } from "./reserve";

export type Side = "yes" | "no";

/** Whatever identifies a wallet (base58 string in the app, any string in tests). */
export type Party = string;

export interface CreateOfferParams {
  underwriter: Party;
  /** micro-USDC per whole token */
  kYes: bigint;
  kNo: bigint;
  /** micro-USDC per whole token, paid upfront by the buyer */
  premiumYes: bigint;
  premiumNo: bigint;
  /** max rights sellable per side (raw 6-dp) */
  capYes: bigint;
  capNo: bigint;
  /** unix seconds; now < expiryTs <= marketEndTs */
  expiryTs: bigint;
  /** market.end_ts, to enforce expiry <= end_ts */
  marketEndTs: bigint;
}

export interface CreateOfferContext {
  now: bigint;
  /** market.resolved */
  marketResolved?: boolean;
}

/** Cumulative flows, enough to check conservation at any time. */
export interface Flows {
  /** USDC deposited by the underwriter into escrow_usdc */
  deposited: bigint;
  /** USDC withdrawn by the underwriter from escrow_usdc */
  withdrawn: bigint;
  /** USDC paid from escrow to holders on exercise */
  paidOut: bigint;
  /** USDC premiums paid by buyers straight to the underwriter (never touches escrow) */
  premiumsToUnderwriter: bigint;
  /** USDC credited to escrow by redeem_pair (== total pairs redeemed, 1 pair = 1 USDC) */
  pairsRedeemed: bigint;
  /** YES / NO tokens received from quitters */
  tokensInYes: bigint;
  tokensInNo: bigint;
  /** everything swept out by reclaim */
  reclaimedUsdc: bigint;
  reclaimedYes: bigint;
  reclaimedNo: bigint;
}

export interface OfferState {
  underwriter: Party;
  kYes: bigint;
  kNo: bigint;
  premiumYes: bigint;
  premiumNo: bigint;
  capYes: bigint;
  capNo: bigint;
  soldYes: bigint;
  soldNo: bigint;
  outYes: bigint;
  outNo: bigint;
  pairsRedeemed: bigint;
  expiryTs: bigint;
  marketEndTs: bigint;
  /** balances of the three escrow ATAs */
  escrowUsdc: bigint;
  escrowYes: bigint;
  escrowNo: bigint;
}

export interface RightAmounts {
  yes: bigint;
  no: bigint;
}

export interface ExerciseResult {
  side: Side;
  amount: bigint;
  /** floor(amount * k / 1e6) */
  paid: bigint;
  /** pairs redeemed in this exercise */
  pairsRedeemed: bigint;
  escrowUsdcAfter: bigint;
}

export interface BuyResult {
  side: Side;
  amount: bigint;
  premium: bigint;
  required: bigint;
}

export interface Conservation {
  /** deposited + pairsRedeemed - withdrawn - paidOut - reclaimedUsdc */
  expectedUsdc: bigint;
  /** tokensIn - pairsRedeemed - reclaimed, per side */
  expectedYes: bigint;
  expectedNo: bigint;
  usdcOk: boolean;
  yesOk: boolean;
  noOk: boolean;
  ok: boolean;
}

const err = (code: ConstructorParameters<typeof RageQuitModelError>[0], detail?: string) =>
  new RageQuitModelError(code, detail);

function u64Add(a: bigint, b: bigint): bigint {
  const v = a + b;
  if (v > U64_MAX) throw err("MathOverflow", "u64 add");
  return v;
}
function u64Sub(a: bigint, b: bigint): bigint {
  if (b > a) throw err("MathOverflow", "u64 sub underflow");
  return a - b;
}
function checkAmount(a: bigint) {
  if (typeof a !== "bigint" || a < 0n || a > U64_MAX) throw err("MathOverflow", `bad amount ${String(a)}`);
}
/** deposit / withdraw / buy_right / exercise reject a zero amount (INTERFACE.md). */
function checkNonZeroAmount(a: bigint) {
  checkAmount(a);
  if (a === 0n) throw err("ZeroAmount");
}

const emptyFlows = (): Flows => ({
  deposited: 0n,
  withdrawn: 0n,
  paidOut: 0n,
  premiumsToUnderwriter: 0n,
  pairsRedeemed: 0n,
  tokensInYes: 0n,
  tokensInNo: 0n,
  reclaimedUsdc: 0n,
  reclaimedYes: 0n,
  reclaimedNo: 0n,
});

export class OfferModel {
  private s: OfferState;
  private f: Flows;
  private r: Map<Party, RightAmounts>;

  private constructor(s: OfferState, f: Flows, r: Map<Party, RightAmounts>) {
    this.s = s;
    this.f = f;
    this.r = r;
  }

  /** `create_offer`: validates like the program, returns the fresh model. */
  static create(p: CreateOfferParams, ctx: CreateOfferContext): OfferModel {
    for (const v of [p.kYes, p.kNo, p.premiumYes, p.premiumNo, p.capYes, p.capNo]) checkAmount(v);
    validateStrikes(p.kYes, p.kNo); // StrikesExceedOne
    if (ctx.marketResolved) throw err("MarketResolved");
    // SPEC: now < expiry_ts <= market.end_ts (INTERFACE.md: InvalidExpiry).
    if (!(ctx.now < p.expiryTs)) throw err("InvalidExpiry", "expiry_ts must be in the future");
    if (p.expiryTs > p.marketEndTs) throw err("InvalidExpiry", "expiry_ts must be <= market.end_ts");
    return new OfferModel(
      {
        underwriter: p.underwriter,
        kYes: p.kYes,
        kNo: p.kNo,
        premiumYes: p.premiumYes,
        premiumNo: p.premiumNo,
        capYes: p.capYes,
        capNo: p.capNo,
        soldYes: 0n,
        soldNo: 0n,
        outYes: 0n,
        outNo: 0n,
        pairsRedeemed: 0n,
        expiryTs: p.expiryTs,
        marketEndTs: p.marketEndTs,
        escrowUsdc: 0n,
        escrowYes: 0n,
        escrowNo: 0n,
      },
      emptyFlows(),
      new Map(),
    );
  }

  // ---- read-only views -------------------------------------------------

  /** Copy of the offer state (safe to keep; later mutations don't affect it). */
  get state(): Readonly<OfferState> {
    return { ...this.s };
  }
  get flows(): Readonly<Flows> {
    return { ...this.f };
  }
  /** Exercisable rights of `holder` (zeros if none). */
  rightOf(holder: Party): RightAmounts {
    const r = this.r.get(holder);
    return r ? { ...r } : { yes: 0n, no: 0n };
  }
  get holders(): Party[] {
    return [...this.r.keys()];
  }

  /** Reserve the program would demand right now (SPEC §2 4-corner max). */
  get required(): bigint {
    return requiredReserve({
      outYes: this.s.outYes,
      outNo: this.s.outNo,
      invYes: this.s.escrowYes,
      invNo: this.s.escrowNo,
      kYes: this.s.kYes,
      kNo: this.s.kNo,
    });
  }
  /** Two independent puts, for the dashboard comparison. */
  get naive(): bigint {
    return naiveReserve(this.s);
  }
  /** escrow_usdc >= required */
  get invariantHolds(): boolean {
    return this.s.escrowUsdc >= this.required;
  }
  /** USDC the underwriter could withdraw right now (before expiry). */
  get withdrawable(): bigint {
    const req = this.required;
    return this.s.escrowUsdc > req ? this.s.escrowUsdc - req : 0n;
  }
  /** Rights still sellable on a side (cap - sold), ignoring the reserve limit. */
  capacityLeft(side: Side): bigint {
    return side === "yes" ? this.s.capYes - this.s.soldYes : this.s.capNo - this.s.soldNo;
  }

  conservation(): Conservation {
    const { f, s } = this;
    const expectedUsdc = f.deposited + f.pairsRedeemed - f.withdrawn - f.paidOut - f.reclaimedUsdc;
    const expectedYes = f.tokensInYes - f.pairsRedeemed - f.reclaimedYes;
    const expectedNo = f.tokensInNo - f.pairsRedeemed - f.reclaimedNo;
    const usdcOk = expectedUsdc === s.escrowUsdc;
    const yesOk = expectedYes === s.escrowYes;
    const noOk = expectedNo === s.escrowNo;
    return { expectedUsdc, expectedYes, expectedNo, usdcOk, yesOk, noOk, ok: usdcOk && yesOk && noOk };
  }

  /** Deep copy, for previews ("what would happen if...") and for atomic rollback. */
  clone(): OfferModel {
    const r = new Map<Party, RightAmounts>();
    for (const [k, v] of this.r) r.set(k, { ...v });
    return new OfferModel({ ...this.s }, { ...this.f }, r);
  }

  // ---- instructions ----------------------------------------------------

  /** `deposit(amount)`: underwriter USDC -> escrow_usdc. */
  deposit(amount: bigint, caller: Party = this.s.underwriter): void {
    this.atomic(() => {
      // has_one = underwriter is an account constraint: it fails before the handler's checks.
      if (caller !== this.s.underwriter) throw err("Unauthorized");
      checkNonZeroAmount(amount);
      this.s.escrowUsdc = u64Add(this.s.escrowUsdc, amount);
      this.f.deposited += amount;
    });
  }

  /**
   * `withdraw(amount)`: underwriter only. Before expiry the escrow must stay >=
   * required; after expiry anything the escrow holds may go.
   */
  withdraw(amount: bigint, now: bigint, caller: Party = this.s.underwriter): void {
    this.atomic(() => {
      // has_one = underwriter is an account constraint: it fails before the handler's checks.
      if (caller !== this.s.underwriter) throw err("Unauthorized");
      checkNonZeroAmount(amount);
      if (now < this.s.expiryTs) {
        if (amount > this.s.escrowUsdc) throw err("InsufficientReserve", "withdraw exceeds escrow");
        if (this.s.escrowUsdc - amount < this.required) throw err("InsufficientReserve");
      } else if (amount > this.s.escrowUsdc) {
        throw err("MathOverflow", "withdraw exceeds escrow");
      }
      this.s.escrowUsdc -= amount;
      this.f.withdrawn += amount;
    });
  }

  /**
   * `buy_right(side, amount)`: checks, premium straight to the underwriter,
   * out/sold up, then the invariant (else InsufficientReserve).
   */
  buyRight(holder: Party, side: Side, amount: bigint, now: bigint, marketResolved = false): BuyResult {
    return this.atomic(() => {
      checkNonZeroAmount(amount);
      // Same order as the program: resolved before expired (INTERFACE.md).
      if (marketResolved) throw err("MarketResolved");
      if (!(now < this.s.expiryTs)) throw err("Expired");
      const yes = side === "yes";
      const sold = yes ? this.s.soldYes : this.s.soldNo;
      const cap = yes ? this.s.capYes : this.s.capNo;
      if (u64Add(sold, amount) > cap) throw err("CapExceeded");
      const premium = payCeil(amount, yes ? this.s.premiumYes : this.s.premiumNo);
      if (yes) {
        this.s.soldYes = u64Add(this.s.soldYes, amount);
        this.s.outYes = u64Add(this.s.outYes, amount);
      } else {
        this.s.soldNo = u64Add(this.s.soldNo, amount);
        this.s.outNo = u64Add(this.s.outNo, amount);
      }
      const right = this.r.get(holder) ?? { yes: 0n, no: 0n };
      if (yes) right.yes = u64Add(right.yes, amount);
      else right.no = u64Add(right.no, amount);
      this.r.set(holder, right);
      this.f.premiumsToUnderwriter += premium;
      const required = this.required;
      if (this.s.escrowUsdc < required) throw err("InsufficientReserve");
      return { side, amount, premium, required };
    });
  }

  /**
   * `exercise(side, amount)`: the RAGE QUIT button. Take tokens, redeem pairs,
   * THEN pay floor(amount * k / 1e6), update state, assert invariant.
   */
  exercise(holder: Party, side: Side, amount: bigint, now: bigint, marketResolved = false): ExerciseResult {
    return this.atomic(() => {
      checkNonZeroAmount(amount);
      // Same order as the program: resolved before expired (INTERFACE.md).
      if (marketResolved) throw err("MarketResolved");
      if (!(now < this.s.expiryTs)) throw err("Expired");
      const yes = side === "yes";
      const right = this.r.get(holder) ?? { yes: 0n, no: 0n };
      if ((yes ? right.yes : right.no) < amount) throw err("InsufficientRight");

      // (a) holder -> escrow_side
      if (yes) {
        this.s.escrowYes = u64Add(this.s.escrowYes, amount);
        this.f.tokensInYes += amount;
      } else {
        this.s.escrowNo = u64Add(this.s.escrowNo, amount);
        this.f.tokensInNo += amount;
      }
      // (b) p = min(escrow_yes, escrow_no); redeem_pair(p) burns p+p and credits p USDC
      const p = this.s.escrowYes < this.s.escrowNo ? this.s.escrowYes : this.s.escrowNo;
      if (p > 0n) {
        this.s.escrowYes -= p;
        this.s.escrowNo -= p;
        this.s.escrowUsdc = u64Add(this.s.escrowUsdc, p);
        this.s.pairsRedeemed = u64Add(this.s.pairsRedeemed, p);
        this.f.pairsRedeemed += p;
      }
      // (c) pay the holder (an SPL transfer from an underfunded escrow would fail on-chain)
      const paid = payFloor(amount, yes ? this.s.kYes : this.s.kNo);
      if (paid > this.s.escrowUsdc) throw err("InsufficientReserve", "escrow cannot cover payout");
      this.s.escrowUsdc -= paid;
      this.f.paidOut += paid;
      // (d) state
      if (yes) {
        right.yes -= amount;
        this.s.outYes = u64Sub(this.s.outYes, amount);
      } else {
        right.no -= amount;
        this.s.outNo = u64Sub(this.s.outNo, amount);
      }
      if (this.s.escrowUsdc < this.required) throw err("InsufficientReserve");
      return { side, amount, paid, pairsRedeemed: p, escrowUsdcAfter: this.s.escrowUsdc };
    });
  }

  /** `reclaim()`: underwriter only, now >= expiry. Sweeps all escrow USDC/YES/NO to the underwriter. */
  reclaim(now: bigint, caller: Party = this.s.underwriter): { usdc: bigint; yes: bigint; no: bigint } {
    return this.atomic(() => {
      if (caller !== this.s.underwriter) throw err("Unauthorized");
      if (now < this.s.expiryTs) throw err("NotExpired");
      const out = { usdc: this.s.escrowUsdc, yes: this.s.escrowYes, no: this.s.escrowNo };
      this.f.reclaimedUsdc += out.usdc;
      this.f.reclaimedYes += out.yes;
      this.f.reclaimedNo += out.no;
      this.s.escrowUsdc = 0n;
      this.s.escrowYes = 0n;
      this.s.escrowNo = 0n;
      return out;
    });
  }

  // ---- internals -------------------------------------------------------

  /** Run `fn`; on any throw restore the pre-call state (transaction semantics). */
  private atomic<T>(fn: () => T): T {
    const s = { ...this.s };
    const f = { ...this.f };
    const rights = new Map<Party, RightAmounts>();
    for (const [k, v] of this.r) rights.set(k, { ...v });
    try {
      return fn();
    } catch (e) {
      this.s = s;
      this.f = f;
      this.r = rights;
      throw e;
    }
  }
}

/** Functional alias for `OfferModel.create`. */
export function createOffer(params: CreateOfferParams, ctx: CreateOfferContext): OfferModel {
  return OfferModel.create(params, ctx);
}
