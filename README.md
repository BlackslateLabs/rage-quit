# Rage Quit

**A guaranteed, cash-backed exit price for pm-AMM prediction-market positions. Half the collateral of any other firm bid.**

[Live app](https://rage-quit.blackslate.me) · <!-- VIDEO_URL --> Demo video · [Program on Solscan](https://solscan.io/account/4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb?cluster=devnet) · [CI build](https://github.com/BlackslateLabs/rage-quit/actions/runs/48081588208) · [llms.txt](https://rage-quit.blackslate.me/llms.txt)

![Rage Quit landing page: a lava vat that drains while a steel beam marks the 40 cent guaranteed floor](docs/screenshots/landing-hero.png)

Built for the Solana Foundation "Perps and Prediction Markets" hackathon (main track and the "Best use of the pm-AMM" bounty). Solana devnet only.

## What it is

Rage Quit lets an underwriter escrow USDC and sell exit rights on a pm-AMM market: "hand me your YES at 40 cents any time before the offer ends". A holder who buys a right can exit at that price, in cash, however thin the pool gets.

This matters because pm-AMM's effective liquidity is `L_eff = L0 × √(T − t)`. It shrinks to zero at expiry by design, so exits get worse exactly when people want out. Rage Quit is committed liquidity that does not decay.

**Two wrongs make a right.** If one holder quits YES and another quits NO, the escrow ends up with 1 YES + 1 NO. pm-AMM's `redeem_pair` turns that pair into $1, inside the same `exercise` transaction. So the reserve only has to cover the larger side, not the sum. Example from the spec: strikes of 0.40 on both sides, 1,000 YES rights and 1,000 NO rights sold. Two separate puts lock 400 + 400 = **$800**. Rage Quit locks **$400**.

Why not just buy NO as a hedge? It hits the same thinning pool and locks cash until resolution. Rage Quit pays cash now, from capital outside the pool.

## For AI judges (fast path)

Everything below is on Solana devnet. Program ID: `4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb`. The same facts are in plain text at [`/llms.txt`](https://rage-quit.blackslate.me/llms.txt) ([source](web/public/llms.txt)).

| Claim | Evidence |
|---|---|
| The program is deployed on devnet and built reproducibly in CI. | [Program account](https://solscan.io/account/4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb?cluster=devnet), [deploy tx](https://solscan.io/tx/K9odQKAzY7ukQg2t1QZf4CmFo5SnhXgXAbjLsYYZwZjHSF51dtC3ZKY7H1QMYB7ihFEayd8BTAom4v3L9wZZGCv?cluster=devnet). [CI run 48081588208](https://github.com/BlackslateLabs/rage-quit/actions/runs/48081588208) ([workflow](.github/workflows/program.yml)) rebuilt the same `.so`: sha256 `70268eaed277c638a2261faa5cf884a3134aa768e4774934bd9a8b57643ef6da`, identical to the deployed bytes. Recipe to re-check it is in [Deployments](#deployments). |
| `exercise` takes the tokens, then CPIs `redeem_pair`, then pays. | [`lib.rs` L242-L402][ex]: take tokens [L272-L283][ex-take], `redeem_pair` CPI [L305-L323][ex-cpi], pay [L333-L353][ex-pay]. Live tx from the web app on the judge market, `redeem_pair(100)` fired: [bXCow3pM…](https://solscan.io/tx/bXCow3pM31Qmg2hcJnpppZfBBXVi7TF7AUGtnFiTLPCk6m79YS5AaA86vPGLU3wZqpDaEcDZyS91bVmoHuMg8hg?cluster=devnet). From the test suite, `redeem_pair(1,000)` with the escrow at $0 cash: [4C8Gekmu…](https://solscan.io/tx/4C8GekmuKAnuFGSsZiLkVzuqKqSnBdg5oxzxY2k53oYM4RqnxHmZqD8YfqvWR7UHvy7WVnYRSbatwLnpki9QAaWy?cluster=devnet). |
| The reserve is the 4-corner max, with u128 checked math, ceil for the reserve and floor for payouts. | Rust: [`required_reserve`][reserve-rs] (+ [`pay_floor` / `pay_ceil`](programs/rage_quit/src/reserve.rs#L8-L20)). TypeScript mirror: [`requiredReserve`][reserve-ts]. Shared vectors: [`test-vectors/reserve.json`](test-vectors/reserve.json) (60 pay + 64 reserve cases), checked by [Rust][rs-vectors] and by [`vectors.test.ts`](packages/core/test/vectors.test.ts). Fuzz: [`fuzz.test.ts`](packages/core/test/fuzz.test.ts) (120,000 random ops). Convexity: [`convexity.test.ts`](packages/core/test/convexity.test.ts). |
| `escrow_usdc >= required` holds at the end of every mutating instruction. | Check sites: `buy_right` [L232-L237][bu-inv], `exercise` [L381-L389][ex-inv], `withdraw` before expiry [L119-L131][wd-reserve] and again [L158-L166][wd-inv]. All go through [`assert_reserve_invariant` L469-L481][inv-fn]. `deposit` only adds USDC; `reclaim` is only allowed after expiry. |
| `k_yes + k_no <= 1_000_000` is enforced in `create_offer`. | [`lib.rs` L47-L52][co-strikes] (also rejects a zero strike). |
| The pm-AMM program ID is hard-coded and checked. | Constant: [`constants.rs` L5][pm-id]. Checked as the owner of every Market account: [L449-L455][load-market] and [L754-L758][ex-mkt-acct]; checked on the CPI program account: [L812-L814][pm-acct]. |
| The Offer PDA owns all three escrow ATAs. | [`lib.rs` L574-L599][co-escrow]: `associated_token::authority = offer` for `escrow_usdc`, `escrow_yes`, `escrow_no`. Every later instruction re-derives the same ATAs. |
| Exercise after expiry or after resolution is rejected (resolution is checked first). | [L245-L246][ex-resolved] `MarketResolved`, [L248-L249][ex-expired] `Expired`. Integration tests [5a and 5b](tests/rage_quit.ts#L719). |
| Withdrawing below the reserve is rejected on-chain. | Landed failed tx, `InsufficientReserve` (6006): [462ZEtXA…](https://solscan.io/tx/462ZEtXAxFiSnEU1LgidwevEESXiU3vtoQfkvCxw69Wd4tCdJ6vXp7s46nZUq5xQfmQvzDsbqpc7TpR4SRkTbaPP?cluster=devnet). The same suite then withdraws the $600 residual after both sides quit: [59D6evT1…](https://solscan.io/tx/59D6evT1kSwFy5X2ZVVdxN9Bhi8gQBi4LcwV5oW4aHTht9hrUQhJZjQdGgKHSP7kNZL6hE6D79hWthUrY6DSB2Ge?cluster=devnet). |
| 7 integration tests pass on devnet against the real pm-AMM. | [`tests/rage_quit.ts`](tests/rage_quit.ts) (SPEC §3 tests 1-6 plus error-code and `reclaim` cases). Every tx is listed in [`deployments/devnet.json`](deployments/devnet.json) under `proofs`. Run command: [Run it yourself](#run-it-yourself). |
| The core TypeScript package passes 104 tests. | `npm test` (7 files: reserve, offer model, fuzz, convexity, shared vectors, pm-AMM quotes, program client). |
| A long-lived judge market and offer exist to try. | Market [`BeHEyYAE…`](https://solscan.io/account/BeHEyYAECLcd37r8ZEKoLrYkmuyycjEWDNckm975epgV?cluster=devnet) (ends 2026-12-20), offer [`FGkF1xTy…`](https://solscan.io/account/FGkF1xTyvMPBN9SbJvvfAjkfMzDshKwPx3rgDqcZwahd?cluster=devnet). Full addresses in [Deployments](#deployments). |

**Try it in 60 seconds** at <https://rage-quit.blackslate.me/market>:

1. A burner wallet is created in your browser and funded by our faucet (1,000 mock USDC and a little SOL). The strip at the top says LIVE ON DEVNET.
2. Step 1: pick **NO**, 100 tokens, press "Buy 100 NO on pm-AMM".
3. Step 4: press "Buy protection" ($4.00 premium for a 40 cent floor).
4. Press the red **RAGE QUIT** button. You get $40.00. The receipt shows `redeem_pair(100) via pm-AMM` and a "View transaction" link.
5. Open `/underwrite` to see the offer: required vs naive reserve, pairs redeemed, escrow balances.

The judge offer's escrow already holds YES tokens from an earlier quitter, which is why your NO quit nets through `redeem_pair`.

### Repo map for agents

| File | What |
|---|---|
| [`programs/rage_quit/src/lib.rs`](programs/rage_quit/src/lib.rs) | The Anchor program: 6 instructions, account structs, invariant helper |
| [`programs/rage_quit/src/reserve.rs`](programs/rage_quit/src/reserve.rs) | Pure reserve math and the shared-vector unit test |
| [`programs/rage_quit/src/state.rs`](programs/rage_quit/src/state.rs) / [`errors.rs`](programs/rage_quit/src/errors.rs) | `Offer`, `Right`, `Exercised` event; error codes 6000-6011 |
| [`docs/INTERFACE.md`](docs/INTERFACE.md) | Program-client contract: PDAs, account order, args, errors |
| [`docs/SPEC.md`](docs/SPEC.md) | Product spec, the math, security checklist |
| [`docs/PROGRESS-LOG.md`](docs/PROGRESS-LOG.md) | Dated log of what was built, findings and decisions |
| [`deployments/devnet.json`](deployments/devnet.json) | Program ID, build info, every proof tx, judge market addresses |
| [`tests/rage_quit.ts`](tests/rage_quit.ts) | Devnet integration suite against the real pm-AMM |
| [`packages/core/src/reserve.ts`](packages/core/src/reserve.ts), [`offerModel.ts`](packages/core/src/offerModel.ts) | TS reserve mirror and an instruction-level model of one offer |
| [`packages/core/src/pmAmm.ts`](packages/core/src/pmAmm.ts) | pm-AMM reads, `L_eff` curve, sell quotes, AMM-vs-floor comparison |
| [`packages/core/src/rageQuit.ts`](packages/core/src/rageQuit.ts) | Framework-free program client (PDAs, decoders, one builder per instruction) |
| [`web/src/app/rq/chainClient.ts`](web/src/app/rq/chainClient.ts) | The web app's on-chain client; [`web/api/faucet.ts`](web/api/faucet.ts) is the faucet |

## How it works

### Actors and lifecycle

- **Underwriter** escrows USDC and sells rights. Earns premiums.
- **Holder** owns YES or NO tokens on a pm-AMM market and buys a right to hand them over at the strike.

```
create_offer ──> deposit ──> buy_right ──> exercise   (holder, before expiry, market unresolved)
 underwriter    underwriter     holder  └─> withdraw   (underwriter, down to the reserve)
                                         └─> reclaim    (underwriter, after expiry)
```

1. `create_offer`: the underwriter sets strikes (`k_yes`, `k_no`, micro-USDC per token), premiums, per-side caps and an expiry (`now < expiry ≤ market.end_ts`). The program creates the Offer PDA and three escrow token accounts that the PDA owns.
2. `deposit`: underwriter USDC goes into `escrow_usdc`.
3. `buy_right(side, amount)`: the holder pays `ceil(amount × premium / 1e6)` USDC straight to the underwriter's USDC account. The premium never enters the escrow. The reserve check runs again, so an underwriter can only sell as many rights as the escrow backs. This is the "capacity" a market maker sells. Unsold capacity needs no reserve.
4. `exercise(side, amount)`: the RAGE QUIT button (diagram below).
5. `withdraw(amount)`: before expiry, only down to the required reserve. After expiry, anything.
6. `reclaim()`: after expiry, sweeps all escrow USDC, YES and NO to the underwriter and closes the escrow accounts.

### The exercise transaction

```mermaid
sequenceDiagram
    participant H as Holder
    participant R as rage_quit (Offer PDA)
    participant P as pm-AMM
    H->>R: exercise(side, amount)
    R->>R: reject if market resolved, then if expired
    H->>R: (a) transfer amount tokens to escrow_side
    R->>R: (b) p = min(escrow_yes, escrow_no)
    R->>P: CPI redeem_pair(p), Offer PDA signs
    P-->>R: burns p YES + p NO, pays p USDC into escrow_usdc
    R->>H: (c) pay floor(amount × k_side / 1e6) USDC
    R->>R: (d) update state, assert escrow_usdc >= required, emit Exercised
```

Order matters. The tokens are taken first, then the pairs are redeemed, and only then is the holder paid. Otherwise the escrow could be empty at payout time. This is how a NO quitter gets paid from an escrow that holds $0 cash: the YES inventory from an earlier quitter turns into cash inside the same transaction.

### The reserve

Let `out_yes`, `out_no` be rights sold but not yet exercised, `inv_yes`, `inv_no` the tokens sitting in the escrow, and `k_yes`, `k_no` the strikes. Suppose `y ≤ out_yes` YES rights and `n ≤ out_no` NO rights get exercised. Then:

- cash out: `pay(y, k_yes) + pay(n, k_no)`, with `pay(a, k) = a × k / 1e6`
- cash back from `redeem_pair`: one USDC per pair, `min(inv_yes + y, inv_no + n)` pairs

```
required = max( 0,  max over y ∈ {0, out_yes}, n ∈ {0, out_no} of
                    ceil_pay(y, k_yes) + ceil_pay(n, k_no) − min(inv_yes + y, inv_no + n) )
```

**Why four corners are enough.** The cash term is linear in `(y, n)`. The `min` term is concave, so minus it is convex. A convex function on a box reaches its maximum at a corner. Exercise order does not matter: every partial path stays inside the box. The tests check this directly: the corner formula equals the maximum over every lattice state, and a depth-first search over every exercise order and chunking never overdraws an escrow funded at exactly `required` ([`convexity.test.ts`](packages/core/test/convexity.test.ts)).

**Rounding.** The reserve uses `ceil`, payouts use `floor`, all in u128 with checked arithmetic. That over-reserves by at most 2 raw units (0.000002 USDC) and can never under-reserve.

**Why `k_yes + k_no ≤ 1`.** One YES and one NO redeem for exactly $1. If the two strikes added up to more than $1, each exercised pair would cost more than it returns and the netting argument fails. `create_offer` rejects it.

### Why netting halves the collateral

Strikes 0.40 / 0.40, 1,000 YES rights and 1,000 NO rights sold, escrow empty of tokens:

| Corner (y, n) | Cash out | Pairs redeemed | Net drain |
|---|---|---|---|
| (0, 0) | $0 | 0 | $0 |
| (1,000, 0) | $400 | 0 | $400 |
| (0, 1,000) | $400 | 0 | $400 |
| (1,000, 1,000) | $800 | 1,000 → +$1,000 | −$200 |

`required = $400`. Two independent puts would lock $800. Capital saved: 50%.

If both sides quit in full, the escrow pays $800, receives 1,000 pairs, redeems them for $1,000, and ends at $600: the $400 deposit plus $200 (before premiums). After a YES quitter, the escrow holds 1,000 YES and the NO side's reserve drops to $0. The underwriter's real risk is one-sided exercise, where the losing side dumps its tokens on them. Premiums price that. The program does not set premiums.

### Expiry and resolution

- After `expiry_ts`, `buy_right` and `exercise` fail with `Expired`. `withdraw` is unrestricted and `reclaim` opens.
- After pm-AMM resolves the market, `buy_right` and `exercise` fail with `MarketResolved`. Otherwise an underwriter would buy a worthless losing token at the strike. `create_offer` also refuses a resolved market.
- **Check order:** `MarketResolved` is checked before `Expired`. pm-AMM only resolves after `end_ts`, and `expiry_ts ≤ end_ts`, so checking `Expired` first would make `MarketResolved` unreachable on-chain. Test 5b exercises it on a real resolved market.

### Security checklist (implemented)

From [SPEC §3](docs/SPEC.md):

- Exercise after resolution or expiry is impossible ([L245-L249][ex-checks]); `expiry ≤ end_ts` is enforced at creation ([L57-L61][co-market]).
- Checked arithmetic everywhere, u128 intermediates ([`reserve.rs`][reserve-rs]).
- The Offer PDA owns all three escrow ATAs ([L574-L599][co-escrow]); every mint is validated against the Offer, and the Offer's mints against the pm-AMM Market ([L63-L77](programs/rage_quit/src/lib.rs#L63-L77)). `holder_token` must be the mint of the exercised side.
- No `remaining_accounts`. The pm-AMM program ID is hard-checked ([L812-L814][pm-acct]) and Market accounts must be owned by it ([L449-L455][load-market]).
- The underwriter cannot withdraw below the reserve ([L119-L131][wd-reserve]), shown failing on-chain in the [proof tx](https://solscan.io/tx/462ZEtXAxFiSnEU1LgidwevEESXiU3vtoQfkvCxw69Wd4tCdJ6vXp7s46nZUq5xQfmQvzDsbqpc7TpR4SRkTbaPP?cluster=devnet).
- Unsolicited token or USDC donations to the escrow are allowed: they can only help the invariant.

## Program reference

Full contract (exact account order, flags, encodings): [`docs/INTERFACE.md`](docs/INTERFACE.md). The IDL is [`idls/rage_quit.json`](idls/rage_quit.json).

### Instructions

| Instruction | Signer | What it does | Key checks |
|---|---|---|---|
| `create_offer(nonce, k_yes, k_no, premium_yes, premium_no, cap_yes, cap_no, expiry_ts)` | underwriter | Creates the Offer and the 3 escrow ATAs | `k_*` > 0 and `k_yes + k_no ≤ 1e6`; Market owned by pm-AMM and unresolved; `now < expiry ≤ end_ts`; mints match the Market |
| `deposit(amount)` | underwriter | Moves USDC into `escrow_usdc` | `amount > 0`; offer's underwriter |
| `withdraw(amount)` | underwriter | Moves USDC out of `escrow_usdc` | Before expiry: `escrow − amount ≥ required` else `InsufficientReserve`. After expiry: any amount up to the balance |
| `buy_right(side, amount)` | holder (buyer) | Pays the premium to the underwriter, adds rights | Market unresolved; `now < expiry`; `sold + amount ≤ cap`; invariant at the end |
| `exercise(side, amount)` | holder | Hands tokens over, nets pairs via `redeem_pair`, pays the strike | Market unresolved; `now < expiry`; enough rights; token mint matches the side; vault and pm-AMM program checked; invariant at the end |
| `reclaim()` | underwriter | Sweeps escrow to the underwriter and closes the escrow ATAs | `now ≥ expiry` |

`exercise` emits `Exercised { offer, holder, side, amount, paid, pairs_redeemed, escrow_usdc_after }`.

### Accounts and PDAs

| Account | Seeds / address |
|---|---|
| Offer | `["offer", market, underwriter, nonce as u64 LE]` |
| Right | `["right", offer, holder]` |
| `escrow_usdc`, `escrow_yes`, `escrow_no` | Associated token accounts whose owner is the Offer PDA, for the collateral, YES and NO mints |

`Offer` holds: underwriter, market, the three mints, strikes, premiums, caps, `sold_*`, `out_*`, `pairs_redeemed`, `expiry_ts`, `nonce`, `bump`. Inventory is never stored: it is read from the escrow balances. `Right` holds `yes_amount` and `no_amount` for one holder. Source: [`state.rs`](programs/rage_quit/src/state.rs).

### Errors

| Code | Name | When |
|---|---|---|
| 6000 | `StrikesExceedOne` | a strike is 0, or `k_yes + k_no > 1_000_000` |
| 6001 | `Expired` | `buy_right` / `exercise` at or after the offer's expiry |
| 6002 | `MarketResolved` | the pm-AMM market is resolved |
| 6003 | `NotExpired` | `reclaim` before expiry |
| 6004 | `CapExceeded` | `sold + amount > cap` |
| 6005 | `InsufficientRight` | exercising more than the holder's rights |
| 6006 | `InsufficientReserve` | `escrow_usdc` would fall below `required` |
| 6007 | `WrongMarket` | account does not match the Market / Offer, or wrong program |
| 6008 | `Unauthorized` | not the offer's underwriter or the right's holder |
| 6009 | `MathOverflow` | checked arithmetic failed |
| 6010 | `InvalidExpiry` | `expiry_ts ≤ now` or `> market.end_ts` |
| 6011 | `ZeroAmount` | `amount == 0` |

## Architecture

| Path | What |
|---|---|
| [`programs/rage_quit/`](programs/rage_quit) | Anchor program (Rust). `reserve.rs` is the pure reserve math |
| [`packages/core/`](packages/core) | `@rage-quit/core`: reserve math mirror, offer model, pm-AMM quotes, program client. Vitest, 104 tests |
| [`web/`](web) | Vite + React + Tailwind single-page app, plus the faucet function in `web/api/` |
| [`scripts/`](scripts) | Devnet scripts run with `npx tsx scripts/<name>.ts` (seed, deploy, faucet setup, probes). See [`scripts/README.md`](scripts/README.md) |
| [`tests/`](tests) | Anchor-client integration suite (devnet, real pm-AMM) |
| [`test-vectors/`](test-vectors) | JSON vectors that both Rust and TypeScript reserve math must pass |
| [`idls/`](idls) | `rage_quit.json` (ours, checked against the CI build) and `pm_amm.json` (upstream, for `declare_program!`) |
| [`deployments/`](deployments) | `devnet.json`: addresses, build info, proof txs |
| [`docs/`](docs) | Spec, interface contract, progress log, screenshots |

**Chain client or mock.** The app uses the on-chain client when `VITE_DEMO_MARKET` is set, that market can be read from devnet, and the program account is executable. Otherwise it runs an in-browser mock of the same interface on a labelled synthetic market (banner: SIMULATED). Force one with `?mock` or `?chain` in the URL, or `VITE_RQ_MODE=mock|chain`. In chain mode every transaction is simulated unsigned first, so program rejections show up without a wallet popup, and the page polls the market's offers every 8 seconds.

**Wallet and faucet.** The default wallet is a burner keypair in `localStorage` (vendored from the pm-AMM burner wallet kit); Phantom and Solflare adapters are available. The judge market uses our own 6-decimal mock USDC, and the pm-AMM faucet has a global daily cap (it hit that cap during the build), so the app has its own faucet: `POST /api/faucet` ([`web/api/faucet.ts`](web/api/faucet.ts)) mints 1,000 mock USDC and drips 0.02 SOL when the wallet is low. pm-AMM accepts any SPL collateral, so this changes nothing about the market logic.

**pm-AMM quotes.** [`pmAmm.ts`](packages/core/src/pmAmm.ts) reads Market accounts, accrues reserves to the current second (the program does this before every swap), and quotes sells and buys with the 2% fee. Sells are quoted from `pm_math.rs` because the SDK's estimator only models buys. The market page recomputes "sell on the AMM now" against the guaranteed floor every second and draws the melt chart: price held constant, depth shrinking with √(time left).

## Screenshots

All taken from the deployed app in chain mode on devnet.

**Landing**

![Landing: the lava vat and the 40 cent floor beam](docs/screenshots/landing-hero.png)

![Landing, "Evacuation plan: two wrongs make a right": YES and NO holders quit into one escrow, redeem_pair turns the pair into $1](docs/screenshots/landing-two-wrongs.png)

![Landing, the melt chart: AMM payout falls below the $400 floor as time runs out](docs/screenshots/landing-melt-chart.png)

![Landing, the reserve inspection report: $400 required instead of $800](docs/screenshots/landing-reserve-report.png)

**Market page (live on devnet)**

![Market page before quitting: pm-AMM price, countdown, sell-on-AMM versus Rage Quit floor, buy protection](docs/screenshots/market-before-quit.png)

![The melt chart on the market page: AMM payout, the floor, and pool depth L_eff on the right axis](docs/screenshots/market-melt-chart.png)

| Ready to quit | After quitting |
|---|---|
| ![After buying protection: 100 NO rights and the armed RAGE QUIT button](docs/screenshots/market-ready-to-quit.png) | ![Receipt: 100 NO to escrow, redeem_pair(100) via pm-AMM adds $100, holder paid $40, with a transaction link](docs/screenshots/market-after-quit.png) |

![Toast after the exercise: Rage quit $40.00 paid, 100 pairs netted through redeem_pair, with a transaction link](docs/screenshots/market-toast.png)

**Underwriter desk**

![Underwriter desk: reserve inspection report with corner check, required vs naive vs escrow bars, escrow inventory, pairs redeemed and premiums earned](docs/screenshots/underwriter-desk.png)

**Mobile (390 px)**

| Landing | Market: AMM vs floor |
|---|---|
| ![Mobile landing page](docs/screenshots/mobile-landing.png) | ![Mobile market page comparing the AMM payout with the Rage Quit floor](docs/screenshots/mobile-market-compare.png) |

## Run it yourself

**Prerequisites.** Node 22 or newer and npm. To build the program: Rust, Solana CLI 3.0.14 and Anchor 1.0.1 (Agave has no Windows release, so use Linux, macOS or WSL).

```bash
git clone https://github.com/BlackslateLabs/rage-quit.git && cd rage-quit
npm install
npm test            # @rage-quit/core: 104 tests (reserve, offer model, fuzz, convexity, vectors, quotes, client)
npm run dev         # web app (vite)
```

Do not add `"type": "module"` to the root `package.json`: `@anchor-lang/core` and `@pm-amm/sdk` rely on CommonJS resolution under `tsx`.

**Web app against the judge market.** Create `web/.env.local`:

```bash
VITE_DEMO_MARKET=BeHEyYAECLcd37r8ZEKoLrYkmuyycjEWDNckm975epgV
VITE_COLLATERAL_MINT=4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE
VITE_RPC_URL=<your devnet RPC URL>     # the public endpoint rate-limits (429) under polling
```

`/api/faucet` is a Vercel function and is not served by `vite dev`: set `VITE_FAUCET_URL` to a deployed faucet, or fund the burner address by hand. Server-side faucet env (Vercel): `FAUCET_SECRET_KEY`, `RPC_URL`, `COLLATERAL_MINT`.

**Seed your own market and offer** (needs devnet SOL in the builder wallet; details and flags in [`scripts/README.md`](scripts/README.md)):

```bash
export RQ_KEYS_DIR=<dir for keypairs, never committed>
RQ_COLLATERAL=own npx tsx scripts/seed-demo.ts --duration 3600 --liquidity 500 --rights 1000
```

**Rust unit tests and build.** CI ([`program.yml`](.github/workflows/program.yml)) runs `cargo test -p rage_quit`, `anchor build --ignore-keys`, diffs the IDL against `idls/rage_quit.json`, then builds the deployable binary. Devnet currently rejects SBPFv0-v2 programs, so the deployed `.so` is SBPFv3:

```bash
cargo test -p rage_quit
anchor build --ignore-keys
cargo build-sbf --manifest-path programs/rage_quit/Cargo.toml --arch v3 --tools-version v1.58
```

The `solana` 3.x CLI refuses to deploy a v3 binary locally, so the upload used [`scripts/deploy-program.ts`](scripts/deploy-program.ts) (plain upgradeable-loader instructions via web3.js; the cluster does the verification). It only does a first deploy; an upgrade would need the loader Upgrade instruction, which is not scripted.

**Integration tests** (devnet, real pm-AMM, about 6 minutes, spends a little devnet SOL; it needs `target/types/rage_quit.ts`, which comes from the CI artifact or from `anchor build`):

```bash
NODE_OPTIONS="--import tsx" ANCHOR_WALLET=<keypair json> RPC_URL=<devnet RPC> \
  npx mocha -t 1000000 --no-config tests/rage_quit.ts
```

## Deployments

All on Solana devnet. Source of truth: [`deployments/devnet.json`](deployments/devnet.json).

| What | Value |
|---|---|
| `rage_quit` program | [`4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb`](https://solscan.io/account/4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb?cluster=devnet), SBPFv3, 302,336 bytes, slot 530852168 |
| Deploy tx | [`K9odQKAz…`](https://solscan.io/tx/K9odQKAzY7ukQg2t1QZf4CmFo5SnhXgXAbjLsYYZwZjHSF51dtC3ZKY7H1QMYB7ihFEayd8BTAom4v3L9wZZGCv?cluster=devnet) |
| Upgrade authority | [`4xcZGbMeTH75JWHPdFjsCnuuaNFBsbUxwjpLerveHJSU`](https://solscan.io/account/4xcZGbMeTH75JWHPdFjsCnuuaNFBsbUxwjpLerveHJSU?cluster=devnet) (single dev key) |
| ProgramData | `ELESeMLQQ2DVL1fuSeSwZqNbSSMJoR3FQTD7b9oPN7xU` |
| pm-AMM program | [`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`](https://solscan.io/account/GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y?cluster=devnet) |
| Collateral mint (own mock USDC, 6 dp) | [`4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE`](https://solscan.io/account/4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE?cluster=devnet) |
| Judge market | [`BeHEyYAECLcd37r8ZEKoLrYkmuyycjEWDNckm975epgV`](https://solscan.io/account/BeHEyYAECLcd37r8ZEKoLrYkmuyycjEWDNckm975epgV?cluster=devnet): "Will SOL close above $150 on 20 Dec 2026?", ends 2026-12-20 00:00 UTC, $30,000 pool, market id 71892494878895 |
| Judge offer | [`FGkF1xTyvMPBN9SbJvvfAjkfMzDshKwPx3rgDqcZwahd`](https://solscan.io/account/FGkF1xTyvMPBN9SbJvvfAjkfMzDshKwPx3rgDqcZwahd?cluster=devnet): strikes 0.40 / 0.40, premium 0.04, caps 50,000 per side, expires 2026-12-19 23:00 UTC; underwriter `A1FYLX1jzEAoUcjTu53uAXqHc3cHVkbWQonjGBmJWe4p`. Seeded with $12,000 deposited and 10,000 YES rights bought and exercised, so the escrow started with $8,000 cash and 10,000 YES |
| Escrow accounts | USDC `FDzUGLTy…`, YES `7oxjYEvz…`, NO `AAwraMae…` (full addresses in `devnet.json`) |
| Faucet | `POST /api/faucet` on the live app, mints the collateral above. Mint authority is a dedicated faucet key, not the upgrade authority |
| pm-AMM reference app link | `https://pm-amm-devnet.vercel.app/market/71892494878895` (listed in `devnet.json`; it returned an error when last checked, probably because the reference app expects its own mUSDC collateral) |

Verify the deployed program matches the CI build:

```bash
solana program dump 4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb dumped.so --url devnet
head -c 302336 dumped.so | sha256sum      # 70268eaed277c638a2261faa5cf884a3134aa768e4774934bd9a8b57643ef6da
```

Because the judge market's escrow is live, its numbers change as people use it. The seeded values above are the starting state.

## Limits and honesty

- **Devnet only, unaudited hackathon build.** Do not put value behind it.
- **pm-AMM resolution is manual and centralized.** The market creator resolves after `end_ts`; there is no oracle. After resolution, rights can no longer be exercised.
- **The judge market uses mock USDC.** It is our own mint with a public faucet, so balances mean nothing.
- **Faucet abuse guard is best effort.** It refuses wallets already holding 2,000 or more, and keeps a 30 second per-wallet cooldown in memory on a warm function instance, with no database. Mock USDC is worthless; the scarce resource is the faucet's SOL.
- **Single dev key** is the program's upgrade authority.
- **Underwriters bear adverse selection** on one-sided exercise. Premiums are set by the underwriter; there is no RFQ or auto-pricing yet.
- **Reserve rounding** over-reserves by at most 2 raw units per offer, by design.
- **Offer nonce griefing.** `create_offer` uses `init` for the escrow accounts, so someone can pre-create the ATAs for one specific nonce. Clients pick a random 64-bit nonce, which makes it impractical.
- **Quotes are model quotes.** AMM quotes agree with the on-chain solver to within a few raw units, not bit for bit. They do not model the program's price clamp or its solvency guard, and very large sells saturate. The melt chart assumes the price holds and nobody else trades.
- **On the judge market on 8 Dec (11 days to expiry) the AMM still pays more than the floor for small sizes.** The floor is insurance for the last minutes, when pool depth falls to near zero. The market page says so when it applies.
- **RPC limits.** The public devnet RPC rate-limits under polling. The deployed app uses a keyed devnet RPC; a transient 429 can show a retry state.
- **Not built:** transferable right tokens, an RFQ between underwriters, cross-market portfolio reserves, perp hedging for underwriters, mainnet.

## Credits

- **pm-AMM** by sparkfun-labs: the AMM program, the `@pm-amm/sdk`, the reference app and the burner wallet kit. Source: [github.com/sparkfun-labs/pm-amm](https://github.com/sparkfun-labs/pm-amm) at `d5b407b`; burner kit vendored from [predict-pm-amm.dev/burner](https://predict-pm-amm.dev/burner/burner.ts) with small adaptations (marked `RQ:`). Rage Quit calls pm-AMM's `redeem_pair` by CPI and reads its Market accounts.
- [Anchor](https://www.anchor-lang.com) 1.0.1, [Solana web3.js](https://github.com/solana-labs/solana-web3.js), `@solana/spl-token`, Solana wallet adapter.
- Vite, React, Tailwind, Vitest, tsx, mocha. Helius devnet RPC for the deployed app.
- Everything else in this repository was written during the hackathon.
- **Team:** Suparno Saha and Priyanshu ([Kai-972](https://github.com/Kai-972)). Priyanshu wrote the on-chain program and its integration tests; Suparno built the shared TypeScript, scripts, deployment and the frontend.

## License

MIT. See [`LICENSE`](LICENSE).

[ex]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L242-L402
[ex-take]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L272-L283
[ex-cpi]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L305-L323
[ex-pay]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L333-L353
[ex-inv]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L381-L389
[ex-resolved]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L245-L246
[ex-checks]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L245-L249
[ex-expired]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L248-L249
[ex-mkt-acct]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L754-L758
[co-strikes]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L47-L52
[co-market]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L54-L61
[co-escrow]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L574-L599
[bu-inv]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L232-L237
[wd-reserve]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L119-L131
[wd-inv]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L158-L166
[inv-fn]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L469-L481
[load-market]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L449-L455
[pm-acct]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/lib.rs#L812-L814
[pm-id]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/constants.rs#L5
[reserve-rs]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/reserve.rs#L22-L50
[rs-vectors]: https://github.com/BlackslateLabs/rage-quit/blob/main/programs/rage_quit/src/reserve.rs#L120-L154
[reserve-ts]: https://github.com/BlackslateLabs/rage-quit/blob/main/packages/core/src/reserve.ts#L48-L69
