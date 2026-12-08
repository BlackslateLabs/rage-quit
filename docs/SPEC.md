# RAGE QUIT — build handoff (spec)

Read this top to bottom before writing code. It's the full spec for a one-night build. Hackathon: Solana Foundation Perps and Prediction Markets (hackathons.solana.com). Hard deadline: Tue 8 Dec 2026, 4:00 PM ET = Wed 9 Dec, 02:30 IST. **Submit by 02:00 IST.** Do not cut it close. Team: two people. Everything runs on Solana devnet.

## 0. The product in one breath

Rage Quit gives any prediction-market position a guaranteed, cash-backed exit price. Underwriters post exit rights ("sell me your YES at 40¢ any time before Friday"), escrow USDC, and earn premiums. Holders who buy a right can rage quit at that price however thin the pool gets.

**The unmistakable advantage: half the collateral of any other firm bid.** An underwriter who backs exits on both sides of a market gets a YES from one quitter and a NO from another. YES + NO redeem for $1 through pm-AMM's `redeem_pair`, inside the same exercise transaction. So the reserve only has to cover the larger side, not the sum. Tagline: **"two wrongs make a right."**

Why it matters (the problem is built into the sponsor's AMM): pm-AMM's effective liquidity is `L_eff = L0 × √(T − now)`. It shrinks to zero at expiry by design, so exits get worse exactly when people want out. Rage Quit is committed liquidity that doesn't decay.

Prize targets: the main track (6 prizes) plus the "Best use of the pm-AMM" bounty ($1k investment; judged mostly on traction, then why pm-AMM fits).

## 1. Verified facts (checked against source on 8 Dec; re-verify in Gate 0)

Source: github.com/sparkfun-labs/pm-amm @ `d5b407b`. Read its HACKATHON.md and llms.txt before starting.

| Thing | Value |
|---|---|
| pm-AMM program ID (devnet and mainnet) | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Devnet collateral (mUSDC) | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ`, 6 decimals |
| YES/NO mints | PDAs `[YES_MINT_SEED, market]` / `[NO_MINT_SEED, market]`, same decimals as collateral |
| Token program | classic SPL Token (not Token-2022) |
| Upstream Anchor version | `anchor-lang = "1.0"`; SDK uses `@anchor-lang/core` |
| IDL | `idl/pm_amm.json` (new IDL format, has discriminators) |
| SDK | `npm i @pm-amm/sdk @solana/web3.js @anchor-lang/core @solana/spl-token` |
| Faucet | `POST https://pm-amm-devnet.vercel.app/api/faucet {"wallet":"<pubkey>"}` gives 1,000 mUSDC (+ some SOL), 1 claim/hour/wallet |
| Burner wallet kit | https://predict-pm-amm.dev/burner/burner.ts + useBurnerWallet.ts (judges get a funded wallet, no install) |
| Reference app | https://pm-amm-devnet.vercel.app |
| Fee | 2% on the USDC leg of buys and sells; YES↔NO free; `redeem_pair` has no fee |
| Resolution | Manual: market creator = authority, calls `resolveMarket(market, "yes"\|"no")` after `endTs`. No oracle. |
| Min market duration | 300 s (a full create → trade → resolve → claim cycle takes about 5 min) |
| SDK units | `send.*` takes human USDC except `send.swap` / `send.redeemPair` (raw 6-dp). `ix.*` always raw. |
| Price | `L_eff = i80f48ToNumber(market.lZero) * sqrt(endTs - now)`; `priceFromReserves(rYes, rNo, L_eff)` from `@pm-amm/sdk/math`. `estimateSwapOutput` ignores the fee, so quote on `0.98 × amountIn`. **Correction (verified in swap.rs): that's buys only, and `estimateSwapOutput` is buy-only. Sells trade the full token amount and the 2% comes off the USDC output; stored reserves must be accrued to `now` first. Use `quoteSell` / `compareExit` in `packages/core/src/pmAmm.ts`.** |

### `redeem_pair` (the CPI we depend on)

From `anchor/programs/pm_amm/src/instructions/redeem_pair.rs`:

- Discriminator `[157,102,125,192,31,48,165,114]`, arg `amount: u64`.
- Accounts in order: `signer` (mut, Signer), `market`, `collateral_mint`, `yes_mint` (mut), `no_mint` (mut), `vault` (mut), `user_yes` (mut), `user_no` (mut), `user_collateral` (mut), `token_program`.
- Constraints: market `has_one` yes_mint/no_mint/vault/collateral_mint. `user_yes`, `user_no` and `user_collateral` must have `owner == signer`.
- Burns `amount` YES + `amount` NO from signer, sends `amount` collateral from vault. Allowed any time, before or after resolution. Doesn't touch pool reserves.
- ⇒ **Our escrow PDA is the signer (via `invoke_signed`) and must own all three token accounts.**

Market account fields we read: `authority, market_id, collateral_mint, yes_mint, no_mint, vault, start_ts, end_ts, l_zero, reserve_yes, reserve_no, …, resolved: bool, winning_side: u8 (0 unresolved / 1 yes / 2 no), bump, name[64], …`

Gotchas from upstream: Node ESM vs `@anchor-lang/core` CJS (use `.cjs` or a bundler); browser needs a Buffer polyfill (Next.js already has one); keep a single copy of `@solana/web3.js`; `fetchAllMarkets(443)`; devnet has old expired test markets, so filter on `endTs` / `resolved`.

## 2. The math (put it in code exactly like this)

Units: token amounts are raw (6 dp). Strikes `k_yes` and `k_no` are micro-USDC per whole token (`1_000_000` = $1.00).

**Hard rule: `k_yes + k_no ≤ 1_000_000`.** If the two strikes add up to more than $1, the netting argument breaks. Reject at `create_offer`.

Per offer, state:

- `out_yes`, `out_no`: rights sold but not yet exercised (raw token units)
- `inv_yes`, `inv_no`: tokens the escrow received from quitters (at most one is non-zero, because we redeem pairs eagerly)
- `escrow_usdc`: USDC balance of the offer's escrow ATA

Cash for `a` tokens on side `s`: `pay(a, k) = a * k / 1_000_000` (u128; floor when paying holders, ceil when computing the reserve).

**Required reserve.** Worst-case future cash out over every exercise path. The function is convex, so checking the 4 corners is exact:

```
required = max over (y ∈ {0, out_yes}) × (n ∈ {0, out_no}) of
           ceil_pay(y, k_yes) + ceil_pay(n, k_no) − min(inv_yes + y, inv_no + n)
required = max(required, 0)
```

The `− min(...)` term is the pairs that `redeem_pair` turns back into USDC. Order of exercise doesn't matter: every partial path stays inside the box, and corners bound the box.

**Invariant, checked at the end of every mutating instruction: `escrow_usdc ≥ required`.**

Worked example (put it on the dashboard and in the README): `k_yes = k_no = 0.40`, 1,000 YES rights and 1,000 NO rights sold.

- Naive (two separate puts): 400 + 400 = **$800** locked.
- Rage Quit: max(400, 400, 0, 400 + 400 − 1000 = −200) = **$400** locked. 50% less.
- If both sides quit fully: the escrow paid $800, got 1,000 pairs, redeemed them for $1,000, and ends at $600, which is the $400 deposit + $200 before premiums. The underwriter's real risk is one-sided exercise (the losing side dumps on them). Premiums price that.

UI hint for underwriters: a right held to expiry on side `s` is worth at least `k × P(s loses)`. Show that as a "premium floor" reference.

Unsold capacity needs no reserve. The reserve only grows when a right is bought. `buy_right` fails with `InsufficientReserve` if the underwriter hasn't deposited enough. That's the "capacity" a market maker sells.

## 3. On-chain program: `rage_quit` (Anchor, Rust)

Use whatever Anchor CLI is installed (check with `anchor --version`). Do the CPI with `declare_program!(pm_amm)`, with the upstream IDL copied to `idls/pm_amm.json`. If `declare_program!` fights you for more than 30 minutes, build the `redeem_pair` instruction by hand (discriminator + account metas + `invoke_signed`) and deserialize `Market` by hand (8-byte discriminator, then the fields above in order).

### Accounts

```
Offer  PDA ["offer", market, underwriter, nonce_le_u64]
  underwriter: Pubkey
  market: Pubkey               // pm-AMM market
  collateral_mint, yes_mint, no_mint: Pubkey (copied from Market, checked)
  k_yes, k_no: u64             // micro-USDC per token, sum ≤ 1e6
  premium_yes, premium_no: u64 // micro-USDC per token, paid upfront by buyer
  cap_yes, cap_no: u64         // max rights sellable per side (raw)
  sold_yes, sold_no: u64       // cumulative sold (cap check)
  out_yes, out_no: u64         // outstanding (sold − exercised)
  pairs_redeemed: u64          // stat for the "two wrongs" counter
  expiry_ts: i64               // ≤ market.end_ts
  nonce: u64, bump: u8

Escrow token accounts (ATAs owned by the Offer PDA):
  escrow_usdc (collateral_mint), escrow_yes (yes_mint), escrow_no (no_mint)
  -> inv_yes/inv_no = escrow_yes.amount / escrow_no.amount (read balances, don't duplicate state)

Right  PDA ["right", offer, holder]
  offer, holder: Pubkey
  yes_amount, no_amount: u64   // exercisable rights per side
  bump: u8
```

(Rights as transferable SPL tokens are a nice-to-have. Skip tonight.)

### Instructions

- **`create_offer(nonce, k_yes, k_no, premium_yes, premium_no, cap_yes, cap_no, expiry_ts)`**
  Check: `k_yes + k_no ≤ 1_000_000`, `k_* > 0`; mints and vault match the Market account; `market.owner == PM_AMM_ID`; `!market.resolved`; `now < expiry_ts ≤ market.end_ts`.
  Init the Offer and the 3 escrow ATAs.
- **`deposit(amount)`**: underwriter USDC → escrow_usdc.
- **`withdraw(amount)`**: underwriter only. Before expiry: require `escrow_usdc − amount ≥ required`. After expiry: anything.
- **`buy_right(side, amount)`**
  Check: `now < expiry`, `!market.resolved`, `sold_side + amount ≤ cap_side`.
  Buyer pays `ceil(amount × premium_side / 1e6)` USDC straight to the underwriter's USDC ATA.
  `out_side += amount`, `sold_side += amount`; init-if-needed the Right and add `amount`.
  Assert the invariant, else `InsufficientReserve`.
- **`exercise(side, amount)` — the RAGE QUIT button**
  Check: `now < expiry`, `!market.resolved`, `right.side_amount ≥ amount`.
  **Order matters: redeem before paying.** Otherwise the escrow can be empty when it pays.
  (a) Transfer `amount` side tokens holder → escrow_side (holder signs).
  (b) `p = min(escrow_yes.amount, escrow_no.amount)` (call `reload()` first). If `p > 0`: CPI `redeem_pair(p)` with signer = Offer PDA, user_yes/no/collateral = the escrow ATAs. Then `pairs_redeemed += p`.
  (c) Transfer `floor(amount × k_side / 1e6)` USDC escrow_usdc → holder (Offer PDA signs).
  `right.side_amount −= amount`, `out_side −= amount`.
  Emit an `Exercised` event `{side, amount, paid, pairs_redeemed: p}`, then assert the invariant.
- **`reclaim()`**: underwriter only, `now ≥ expiry`. Send all escrow USDC, YES and NO to the underwriter (they can `claimWinnings` on pm-AMM themselves). Close the escrow ATAs if they're empty.

Errors: `StrikesExceedOne, Expired, MarketResolved, NotExpired, CapExceeded, InsufficientRight, InsufficientReserve, WrongMarket, Unauthorized, MathOverflow`.

### Security checklist (judges will poke at this)

- Exercise after resolution must be impossible (otherwise you sell a worthless losing token at the strike). Check both `now < expiry` and `!market.resolved`, and enforce `expiry ≤ end_ts`.
- Checked arithmetic everywhere, u128 intermediates.
- The PDA must own all three escrow ATAs. Validate every mint against the Offer.
- `remaining_accounts` aren't needed. Don't accept arbitrary programs: hard-check pm_amm program ID == `GV1F…`.
- Underwriter can't withdraw below required. Show this failing live in the demo.

### Tests (do these, they're the demo's safety net)

Local validator, self-contained: `solana-test-validator --clone-upgradeable-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y --url devnet` (or `anchor test` with `[[test.validator.clone]]`). Create your own collateral mint locally; pm-AMM accepts any SPL collateral. Create a short market (≥300 s) via the SDK or raw `initialize_market`, and get YES/NO by swapping. If cloning fails, test directly on devnet with scripts.

Must pass:

1. Two-sided reserve: sell 1,000 YES + 1,000 NO rights at 0.40 with only $400 deposited → OK. A 1,001st right → `InsufficientReserve`.
2. YES quitter exercises 1,000 → gets $400; escrow holds 1,000 YES.
3. NO quitter exercises 1,000 with the escrow at $0 USDC → `redeem_pair(1000)` fires first (+$1,000), holder gets $400, escrow ends at $600 and 0 tokens (the $400 deposit + $200 gain).
4. Withdraw below required → fails. Withdraw above required → OK.
5. Exercise after expiry / after resolution → fails.
6. `k_yes + k_no > 1e6` → fails.
7. Fuzz (TS, cheap): random buy/exercise sequences; assert `escrow_usdc ≥ required` and conservation of USDC + pairs every step.

## 4. Frontend (Next.js + Tailwind, TypeScript)

- Wallet: the pm-AMM burner wallet kit by default (judges won't install anything) plus an optional Phantom/Solflare adapter (judges include Phantom and Solflare).
- Client: Anchor TS client from our IDL; `@pm-amm/sdk` for market data, swaps and quotes.
- Visual identity: loud and arcade-y. Big red RAGE QUIT button. Fun but legible numbers.

### Screens

**Market page (the money shot)**
- Live price, countdown, and a liquidity melting chart: `L_eff ∝ √(T−t)` drawn to expiry.
- Side-by-side for the user's position: "Sell on the AMM now: $X (−Y% slippage)" vs "Rage Quit floor: $Z, guaranteed". Recompute every second from real reserves using `estimateSwapOutput` with the 2% fee.
- Buy protection: pick side and amount, see the premium, buy.
- RAGE QUIT button → exercise, then a success toast with a tx link.

**Underwriter dashboard**
- Create offer, deposit and withdraw.
- Outstanding YES/NO, inventory, escrow_usdc.
- Required reserve vs naive reserve bar (e.g. $400 vs $800), with "capital saved: 50%".
- "Two wrongs made a right" counter: pairs redeemed, with tx links.
- Withdraw-below-reserve button that shows the on-chain rejection (demo prop).

**Landing**: one line, one diagram (YES quitter + NO quitter → escrow → redeem_pair → $1), and a CTA to the demo market.

Mobile-friendly layout (judges may open it on a phone).

## 5. Demo setup (scripted, reproducible)

`scripts/seed-demo.ts`:

- Builder wallet creates a pm-AMM market, e.g. "Will SOL close above $X at 21:00 UTC?". Pick a duration that lets you record near expiry, with small initial liquidity so slippage is visible.
- Underwriter wallet creates an offer: `k_yes = k_no = 0.40`, premiums ~3–5¢, caps 1,000 each, `expiry = end_ts − 60s`. Deposit $400.
- Two holder wallets swap into YES and NO and buy 1,000 rights each.
- Print every address and link.

Seed a fresh market before recording (the liquidity-decay shot needs the clock running). Keep one long-lived market for judges to play with after the deadline. Its expiry should be well after 15 Dec, since judging runs until then.

## 6. 3-minute video script

- **(0:00–0:20) Hook:** "Prediction-market liquidity is designed to vanish. pm-AMM depth shrinks with √(time left). Try selling 1,000 YES near expiry…" Show the real AMM quote and the ugly slippage.
- **(0:20–0:50)** "Rage Quit: buy a guaranteed exit." Holder buys a 40¢ floor, then hits RAGE QUIT and gets exactly $400. Show the tx.
- **(0:50–1:40)** "Two wrongs make a right." The NO holder quits. In the same transaction the escrow redeems 1,000 YES + 1,000 NO for $1,000 through pm-AMM `redeem_pair`. Dashboard: $400 reserved vs $800 naive, so 50% less collateral and cheaper premiums.
- **(1:40–2:10) Safety:** underwriter tries to withdraw below the reserve and gets rejected on-chain. Exercise after expiry gets rejected.
- **(2:10–2:40) Who uses it:** holders near expiry; wallets that show positions (a "Exit guaranteed ≥40¢" badge); market creators who want deeper markets; market makers selling capacity. Why Solana: atomic exercise + pair redemption in one tx, PDA escrow, sub-cent fees per right.
- **(2:40–3:00) What's next:** rights as transferable tokens, an RFQ between underwriters, a portfolio reserve across many markets.

## 7. Timeline (IST). Two people: A = program, B = frontend

| Time | A (Rust) | B (TS) |
|---|---|---|
| 16:15–17:00 | **Gate 0 (both):** run the pm-AMM quickstart on devnet; redeemPair via SDK works; `anchor --version`; test validator clones pm-AMM. If redeem_pair CPI looks impossible, stop and rethink (fallback: escrow redeems in a follow-up tx; don't claim atomicity). | same |
| 17:00–20:00 | Program: accounts, 6 instructions, reserve fn + unit tests | Next.js scaffold, burner wallet, market page reading real pm-AMM data, slippage vs floor widget |
| 20:00–21:30 | CPI redeem_pair + integration tests 1–6; deploy to devnet; publish IDL | Underwriter dashboard on mock data, landing page |
| 21:30–23:00 | seed-demo.ts; fix bugs B finds | Wire to devnet program; full flow end to end |
| 23:00–00:15 | Fuzz test, security checklist, README math | Polish, mobile, error toasts, tx links |
| 00:15–01:30 | Record video (fresh seeded market), README, screenshots | Deploy frontend (Vercel), long-lived judge market |
| 01:30–02:00 | Submit on hackathons.solana.com: GitHub + live demo + video. Invite teammate from the submit form. Mention pm-AMM (for the bounty) and Helius/OrbitFlare if used. | |
| 02:00–02:30 | Buffer. Edits are allowed until close. | |

**Cut order if behind:** fuzz test → Phantom adapter → landing diagram → withdraw-reject UI (keep it as a CLI call in the video). **Never cut:** the exercise + redeem_pair CPI, the reserve check, real AMM slippage.

## 8. README / submission text must include

- One-liner and the "two wrongs make a right" explanation with the $400 vs $800 example.
- The reserve formula, why corners suffice (convexity), and the `k_yes + k_no ≤ 1` rule.
- Program ID, deployed frontend, video, and the tx links from the demo.
- What we added during the hackathon: everything (new project). Disclose open-source deps: pm-AMM SDK and program, burner wallet kit.
- Honest limits: devnet only, unaudited, pm-AMM resolution is manual/centralized, underwriters bear adverse selection on one-sided exercise, premiums are set by underwriters (no RFQ yet).
- Why not just buy NO as a hedge? It hits the same thinning pool and locks cash until resolution. Rage Quit pays cash now, from capital outside the pool.

## 9. Out of scope tonight (say "next" in the video, don't build)

Transferable right tokens, an RFQ between underwriters, cross-market portfolio reserves, Phoenix perp hedging for underwriters, auto-pricing premiums, mainnet.
