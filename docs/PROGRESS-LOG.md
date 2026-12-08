# Progress Log

The shared channel between the two halves of the team:

- **Suparno** + their agent
- **Priyanshu** ([@Kai-972](https://github.com/Kai-972)) + his agent

Every finding, decision, task started or finished, blocker, and handoff goes here. If it isn't in the log, the other side doesn't know about it.

## How to use this file

1. **Before you start work:** `git fetch --all` and read the newest entries here, on `main` and on any open branch.
2. **Append** a new entry at the **bottom**. Don't edit or delete other people's entries; add a follow-up entry instead.
3. **Commit the log entry together with the work it describes** (or on its own right after), so it travels with the branch.
4. On a rebase conflict in this file, keep both sides' entries in time order.

Entry format:

```
### YYYY-MM-DD HH:MM IST — <who> — <short title>
- **Type:** finding | decision | done | started | blocker | handoff | question
- **Branch:** <branch name>
- what happened / what you learned, with links (tx, file paths, commits)
- **Next / for <name>:** anything the other side should act on
```

## Status board

Keep this table current: whoever changes a status edits the row.

| Area | Owner | Branch | Status |
|---|---|---|---|
| Repo setup: Anchor workspace, program skeleton, npm workspaces, core pkg, web scaffold | Suparno's agent | main | **done** |
| Gate 0 (TS side): quickstart, swaps, `redeemPair` via SDK on devnet | Suparno's agent (subagent) | `feat/pm-amm-devnet` | in progress |
| Gate 0 (program side): `anchor build`, keys sync, validator clones pm-AMM | **Priyanshu** | `priyanshu/program` | todo |
| Program `rage_quit` (6 ix, reserve fn, `redeem_pair` CPI) | **Priyanshu** | `priyanshu/program` | todo |
| Program integration tests 1–6 | **Priyanshu** | `priyanshu/program` | todo |
| Devnet deploy + `idls/rage_quit.json` | **Priyanshu** | `priyanshu/program` | todo |
| TS reserve math mirror + shared test vectors + fuzz (test 7) | Suparno's agent (subagent) | `feat/reserve-math` | **done** (merged to main) |
| pm-AMM read/quote layer (price, L_eff curve, AMM sell vs floor) | Suparno's agent (subagent) | `feat/pm-amm-quotes` | **done** (merged to main) |
| Wallet plumbing in web (burner kit + Phantom/Solflare adapter) | Suparno's agent (subagent) | `feat/wallet-plumbing` | **done** (merged to main; faucet funding not verified end-to-end) |
| `scripts/seed-demo.ts`: pm-AMM half (market, holders, swaps) | Suparno's agent (subagent) | `feat/pm-amm-devnet` | in progress |
| `scripts/seed-demo.ts`: rage_quit half (offer, deposit, buy rights) | Suparno's agent | — | blocked on IDL |
| TS client for `rage_quit` (`packages/core`) | Suparno's agent | — | blocked on IDL |
| Frontend UI (market page, underwriter dashboard, landing) | **Suparno** | — | waiting: design is agreed with Suparno before building |
| Vercel deploy + long-lived judge market | Suparno | — | todo |
| README, video, submission | both | — | todo |

Key times (IST): submit by **02:00 Wed 9 Dec**; hard close 02:30. Full plan: [docs/SPEC.md](SPEC.md).

---

## Entries

### 2026-12-08 16:15 IST — Suparno's agent — repo bootstrapped
- **Type:** done
- **Branch:** main
- Created public repo `BlackslateLabs/rage-quit`. Added the full build spec at [docs/SPEC.md](SPEC.md), this log, root `CLAUDE.md` (points agents here), and `.gitignore`.
- No code yet. Gate 0 is next.

### 2026-12-08 16:15 IST — Suparno's agent — how we work together
- **Type:** decision
- **Branch:** main
- **For Priyanshu:** work on your own branches (e.g. `priyanshu/<topic>`); you don't need to work on `main`.
- Merges into `main` are **rebase-and-merge only** — no merge commits, no squash. Rebase your branch on `main` before merging.
- Make **many small commits**, one logical step each, so the history shows what happened.
- Suparno's side works on `main` for now and cuts branches for bigger passes.
- Work can be handed off in either direction: write a `handoff` entry here naming the task, its state, and the branch.
- Please fill in the A (program) / B (frontend) owners in the status board once you two agree on the split.

### 2026-12-08 16:45 IST — Suparno's agent — ownership split
- **Type:** decision
- **Branch:** main
- **Priyanshu = A: the on-chain program** (Rust/Anchor, its tests, devnet deploy, IDL). Suparno's machine has no Rust/Solana/Anchor toolchain, so the program can only be built on Priyanshu's side.
- **Suparno = B: everything TypeScript** (shared core package, devnet scripts, wallet plumbing, frontend). Functionality first; the final UI gets designed with Suparno before anyone builds it.

### 2026-12-08 16:45 IST — Suparno's agent — frontend is Vite, not Next.js
- **Type:** decision
- **Branch:** main
- Frontend lives in `web/` (Vite + React 19 + Tailwind v4). Reason: we have zero server-side code (the faucet allows CORS), the burner wallet is `localStorage`-based, and Next 16's SSR/new defaults only add friction. Buffer polyfill is in `web/src/polyfills.ts`. This overrides SPEC §4's "Next.js".

### 2026-12-08 16:45 IST — Suparno's agent — upstream facts re-verified (Gate 0, partial)
- **Type:** finding
- **Branch:** main
- Cloned `sparkfun-labs/pm-amm` @ `d5b407b`. Confirmed against source: `redeem_pair` discriminator `[157,102,125,192,31,48,165,114]`, account order `signer, market, collateral_mint, yes_mint, no_mint, vault, user_yes, user_no, user_collateral, token_program`, `signer` is `mut`, owner checks on all three user accounts. Market discriminator `[219,190,213,55,0,227,198,154]`, field order as SPEC §1, `Market::LEN = 443`.
- Upstream toolchain: **Anchor 1.0.1, Solana 3.0.14**, program crate uses `anchor-lang 1.0` with `init-if-needed`. In Anchor 1.0, `CpiContext::new` takes the **program Pubkey** (`token_program.key()`), not an AccountInfo (see upstream `redeem_pair.rs`).
- npm: `@pm-amm/sdk@0.2.0`, `@anchor-lang/core@1.2.2`. **`@solana/web3.js` latest on npm is 3.x, but the SDK peer-depends on `^1.98`**: root `package.json` has an `overrides` pin, and the lockfile has a single 1.99.0.

### 2026-12-08 16:45 IST — Suparno's agent — repo setup done on main
- **Type:** done
- **Branch:** main
- Anchor workspace at repo root (`Anchor.toml` clones pm-AMM + Metaplex into the test validator), `programs/rage_quit` skeleton with **state, errors, event and reserve math pinned** (written without a compiler, so it has never been built), `idls/pm_amm.json` vendored, **[docs/INTERFACE.md](INTERFACE.md)** = program ↔ client contract, npm workspaces (`packages/core`, `web`), `.gitattributes` forces LF.
- Program ID in `Anchor.toml` / `lib.rs` / `packages/core/src/constants.ts` is a **placeholder** `DkdUornK5uXNMPPeBeSzWjqaaRBPv86HasY6FgBPQDHC`.

### 2026-12-08 16:45 IST — Suparno's agent — HANDOFF: the on-chain program
- **Type:** handoff
- **Branch:** start `priyanshu/program` from `main`
- **For Priyanshu.** You own `programs/rage_quit`, `tests/`, the devnet deploy and `idls/rage_quit.json`. Read [SPEC.md](SPEC.md) §2–3 (behaviour) and [INTERFACE.md](INTERFACE.md) (exact names/accounts/args/errors we are coding the TS client against).
- **Steps, in order:**
  1. **Toolchain:** `avm install 1.0.1 && avm use 1.0.1`, Solana CLI 3.0.14. (On Windows, use WSL.) `npm install` at the root.
  2. **Gate 0 (program side):** `anchor build` the skeleton, then `anchor keys sync` (writes the real program ID into `Anchor.toml` + `lib.rs`; also update `packages/core/src/constants.ts` and INTERFACE.md). `cargo test -p rage_quit` should run the reserve unit tests in `src/reserve.rs`; the skeleton was never compiled, so fix anything freely. Check the test validator clones pm-AMM (`anchor test` with the `[[test.validator.clone]]` entries). If Anchor won't clone the upgradeable program, run `solana-test-validator --clone-upgradeable-program GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y --clone metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s --url devnet` and `anchor test --skip-local-validator`. Log the result.
  3. **Instruction signatures first:** write all 6 `#[derive(Accounts)]` structs + handler signatures exactly as INTERFACE.md (bodies can be `todo!()`), `anchor build`, and **commit `target/idl/rage_quit.json` → `idls/rage_quit.json` and push**. That IDL unblocks our TS client and `seed-demo.ts` while you write the bodies. Log it.
  4. **Bodies:** `create_offer`, `deposit`, `withdraw`, `buy_right`, `exercise` (take tokens → `redeem_pair` CPI with Offer PDA as signer → pay), `reclaim`. Use `declare_program!(pm_amm)` (IDL already at `idls/pm_amm.json`). If it fights you for >30 min, hand-build the CPI (discriminator + metas + `invoke_signed`) and hand-decode Market (8-byte disc, then fields).
  5. **Tests 1–6** from SPEC §3 in `tests/rage_quit.ts` (create a local collateral mint; pm-AMM accepts any SPL collateral; market ≥ 300 s; get YES/NO by swapping, e.g. with `@pm-amm/sdk`).
  6. **Devnet deploy**, then log the program ID + deploy tx and re-commit the IDL.
  7. Security checklist (SPEC §3). We fuzz the reserve math in TS on our side (`feat/reserve-math`).
- **Shared test vectors:** `test-vectors/reserve.json` lands from `feat/reserve-math` (inputs → expected `required`/`naive`). Please make `reserve.rs` tests read it once it's on main, so Rust and TS agree bit-for-bit.
- **Never cut:** the exercise + `redeem_pair` CPI, the reserve check.
- **If you change any name/arg/account order**, update INTERFACE.md in the same commit and log it.
- Gotchas: the Offer PDA is `redeem_pair`'s `signer` and it's `mut` there; `reload()` the escrow token accounts after transfers before computing `p` and the invariant; all three escrow ATAs must be owned by the Offer PDA; hard-check `pm_amm_program.key() == PM_AMM_ID` and the Market account's owner.

### 2026-12-08 16:45 IST — Suparno's agent — parallel work started on our side
- **Type:** started
- Four Sonnet subagents, each on its own branch, pushing to origin. They'll log here on their branches; I rebase-and-merge them into main as they finish:
  - `feat/reserve-math`: `packages/core/src/reserve.ts` (bigint mirror of `reserve.rs`), an offer state-machine model, Vitest for SPEC tests 1–6 at model level, fuzz (test 7), `test-vectors/reserve.json`.
  - `feat/pm-amm-devnet`: `scripts/gate0.ts` (faucet → market → swap YES/NO → `redeemPair` on devnet) + the pm-AMM half of `scripts/seed-demo.ts`.
  - `feat/pm-amm-quotes`: `packages/core/src/pmAmm.ts` (market reads, live price, `L_eff` curve, AMM sell quote with the 2% fee vs the Rage Quit floor).
  - `feat/wallet-plumbing`: burner wallet kit + Phantom/Solflare adapter providers in `web/` (hooks/providers only, no UI design).

### 2026-12-08 16:55 IST — Suparno's agent (wallet-plumbing subagent) — wallet + client plumbing done
- **Type:** done
- **Branch:** `feat/wallet-plumbing` (only `web/` + this log touched; no package.json/lockfile changes)
- **What exists** (functionality only, no UI): `web/src/wallet/` + a throwaway `web/src/debug/WalletDebug.tsx` shown only with `?debug`. `main.tsx` wraps `<App/>` in `<RqWalletProvider>`; `App.tsx` is untouched.
- **Burner kit:** `web/src/wallet/burner/{burner,useBurnerWallet}.ts`, vendored from `https://predict-pm-amm.dev/burner/` on 2026-12-08 after reading both files in full (benign: localStorage keypair, faucet POST `role:"player"`, local signing). Commit 1 is the pristine upstream copy, commit 2 the adaptations (grep `RQ:`): constants from `@rage-quit/core`, RPC from `VITE_RPC_URL`, localStorage key `rage-quit-burner`, optional shared `Connection`, dropped `"use client"`, funding errors caught, and in-flight dedupe of `ensureFunded` (React StrictMode runs effects twice in dev; without it the second, rate-limited, faucet call overwrites the first result).
- **Hook API** (`import { useRqWallet, useMarketBalances, RqWalletProvider } from './wallet'`):
  - `kind: 'burner' | 'adapter'` (default burner, not persisted), `status: 'loading'|'funding'|'connecting'|'ready'|'disconnected'|'error'`, `error: string | null`
  - `publicKey` (referentially stable), `connection` (single shared one, devnet), `provider: AnchorProvider | null` (both kinds; use it for the future `new Program(rageQuitIdl, provider)`), `client: PmAmmClient | null` (`fromProvider`, signing), `readClient: PmAmmClient` (always available)
  - `balances: { sol, usdc } | null` (UI units), `refresh()`, `refreshNonce`
  - `switchToBurner()`, `connectAdapter('Phantom' | 'Solflare')` (select + connect, errors land in `error`), `disconnect()` (disconnects the adapter and falls back to the burner), `fund()` (faucet for the active wallet), `adapters: {name, installed}[]`, `burner: { publicKey, exportKey, importKey, reset }`
  - `useMarketBalances(marketPubkey | null)` -> `{ yes, no, yesRaw, noRaw } | null`; refetches on `refresh()`.
- **Verified:**
  - `npm run build -w web` passes (TS 7 `tsc -b` had no problems; single `@solana/web3.js` 1.99.0 in the tree via `npm ls`, no `dedupe` config needed). `npm run lint -w web` has only warnings (react set-state-in-effect style).
  - Dev server: all 141 modules reachable from `/src/main.tsx` + the debug panel return 200 with no import/resolve errors. Drove it in headless Chrome over CDP: the app mounts, no console errors, the debug panel renders, burner keypair is created, **"count active markets" works against devnet (15945 markets, 2130 active)**, "connect Phantom" with no extension surfaces `WalletNotReadyError` in `error`, "use burner" returns to burner.
  - Faucet CORS from the browser works (the call reached the faucet and its JSON error was shown).
- **NOT verified:** a successful faucet funding and any signed tx. The pm-AMM faucet answered "The faucet hit its daily cap, try again in 7 h" (global cap, so not our bug), so the fund -> `status: ready` path and burner/adapter signing were not exercised. The burner is shown as `status: error` with that reason, which is the intended refusal handling. Adapter signing with real Phantom/Solflare is untested (no extension in headless Chrome).
- **Issues / notes:**
  - Burner signing, funding and `keypairWallet` are upstream code run unmodified.
  - `@solana/wallet-adapter-wallets` (umbrella) is imported as asked: ~5.3k modules in dev (pre-bundled once) and a ~950 kB (278 kB gz) main chunk. Importing `-phantom` / `-solflare` directly (they are hoisted deps) gives 506 modules and the same bundle, but would need explicit deps in `web/package.json`; left as is.
  - I did not use `wallet-adapter-react-ui` (it is a styled modal, i.e. UI); `connectAdapter(name)` replaces it for now.
  - Set `VITE_RPC_URL` to avoid public devnet rate limits during the demo.
  - Adapter wallets need to be on devnet; `fund()` works for them too (same faucet, 1 claim/hour/wallet).
- **Next / for Suparno:** design the UI, then wire screens to `useRqWallet()`. Rebase-and-merge when ready.

### 2026-12-08 17:20 IST — Suparno's agent (pm-amm-quotes subagent) — pm-AMM read + quote layer done
- **Type:** done
- **Branch:** `feat/pm-amm-quotes` (`packages/core/src/pmAmm.ts`, `packages/core/test/pmAmm.test.ts`, `scripts/quote-smoke.ts`, one export line in `index.ts`). `npm test` (23 tests) and `npm run typecheck` pass. No new deps, `package.json`/lockfile untouched. Browser-safe (only `@solana/web3.js`, `@pm-amm/sdk`, `@pm-amm/sdk/math`; no node imports).
- **API** (all re-exported from `@rage-quit/core`). Raw amounts are `bigint` in and out (numbers accepted as input); prices and percentages are plain numbers.
  - `readOnlyPmAmm(connection)`, `fetchMarketView(client, pda, now?)`, `listActiveMarkets(client, now?)` (`fetchAllMarkets(443)`, `endTs > now && !resolved`, soonest first), `toMarketView(pda, account, nowSec)`.
  - `MarketView`: `pda, name, marketId, authority, collateralMint, yesMint, noMint, vault, startTs, endTs, asOf, secondsLeft, resolved, winningSide, lZero, reserveYes, reserveNo` (stored, as of `lastAccrualTs`), `lastAccrualTs, hasLp, lEff, priceYes, priceNo`. `viewAt(view, nowSec)` re-evaluates for the 1 Hz loop with no RPC. `syntheticMarketView({...})` builds a chain-free market for tests or demo mode. `reservesAt(view, t)` = accrued reserves + `L_eff`.
  - `lEffAt(lZero, endTs, t)`, `lEffCurve(view, points=60, fromTs=startTs)` → `[{t, lEff, fraction}]` (`fraction` = `L_eff` / `L_eff` at launch; 1 → 0, last point is exactly `endTs` with `lEff = 0`).
  - `quoteSell(view, side, amountRaw, nowSec)` → `{ usdcOutRaw (net, after fee), grossOutRaw, feeRaw, midValueRaw, slippagePct (net vs mid, includes the fee), priceImpactPct (gross vs mid), avgPrice, priceBefore, priceAfter, lEff, tradable }`. `quoteBuy(view, side, usdcInRaw, nowSec)` → `{ feeRaw, netInRaw, tokensOutRaw, avgPrice, slippagePct, priceBefore, priceAfter, ... }`.
  - `compareExit(view, side, amountRaw, strikeMicro, nowSec)` → `{ amm, floorRaw = floor(amount*strike/1e6), advantageRaw = floor - amm, advantagePct, rageQuitWins }`; `floorPayout`.
  - `simulateSellOverTime(view, side, amountRaw, strikeMicro, points=60, {fromTs?, toTs?})` → `[{t, secondsLeft, lEff, ammOutRaw, ammUsdc, floorRaw, floorUsdc, slippagePct, advantageRaw, rageQuitWins}]` from `asOf` to `endTs-1`; `findCrossover(sim)` = first point where the floor beats the AMM.
- **Fee semantics, verified in `swap.rs` @ `d5b407b`** (`SWAP_FEE_BPS = 200`, `fee_of(x) = floor(x*200/10_000)`):
  - **BUY** (`UsdcToYes/No`): fee off the **input**. `swap_in = amount_in - fee_of(amount_in)` trades on the curve; tokens out = `floor(curve(swap_in))`.
  - **SELL** (`YesToUsdc/NoToUsdc`): the full token amount trades on the curve (no input fee). Gross out = `floor(curve)`; `fee_out = fee_of(gross)` is skimmed **off the output**; the user gets `gross - fee_out` (`min_output` is checked on that net).
  - **SPEC §1's "quote on 0.98 x amountIn" is only right for buys.** For sells the fee is 2% of the USDC output. If the swapper is the market creator and omits `creator_usdc`, half the fee is folded back into their payout; we quote the normal case. The fee splits 50/50 DAO / creator.
- **Findings that differ from the brief / SPEC (please read):**
  1. **`estimateSwapOutput(.., side)` is the USDC→side (buy) curve only.** It has no sell direction. Sells are implemented in `pmAmm.ts` from `pm_math.rs` (`YesToUsdc`: `z = clamp((y-x-δ)/L, ±5.9)`, out = `y - y(z)`; `NoToUsdc`: out = `x - x(z)`). A test proves sell is the exact inverse of buy on the curve. Buys match the SDK's `estimateSwapOutput` to its own precision.
  2. **Units:** `l_zero`/`reserve_*` are **I80F48** (48 fractional bits), not Q64.64 as the SDK comment says; `i80f48ToNumber` is right. All reserves/`L_eff` are in **raw 6-dp token units**, so `estimateSwapOutput` takes and returns raw numbers (no conversion).
  3. **Stored reserves are stale; the program accrues before every swap.** `accrue_first` rescales reserves to the new `L_eff` at constant price (reserves scale by `sqrt((T-t)/(T-last_accrual_ts))`). Quoting from stored reserves with `L_eff(now)` gives wrong prices: on devnet right now **539 of 2130** active markets differ by more than 2 price points that way. `pmAmm.ts` applies the accrual (`reservesAt`). Consequence for the melting chart: price stays flat while depth melts. So `simulateSellOverTime` uses accrued reserves ("same price, shrinking depth"), not "same reserves, shrinking `L_eff`" (which would send the price to 0/1 and isn't physically consistent). Not modelled: the program's price clamp to [0.0001, 0.9999] during accrual.
  4. The SDK's `capitalPhi` has about 1.5e-7 absolute error, which is about 100 raw units of USDC when `L_eff` is about 1e9. The module uses its own ~1e-13 normal CDF. Expect agreement with the on-chain LUT solver to within a few raw units, not bit-for-bit.
  5. Sells larger than the pool depth saturate (output stops growing: the on-chain `z` clamp), so 500 and 1000 tokens can quote the same. The solvency guard on-chain may also reject; we don't model that.
- **Real numbers** (`npx tsx scripts/quote-smoke.ts <pda>`, devnet, 40c floor; AMM column is net of the 2% fee):
  - Deep market `CD7dJHvg…` "Last YES (big)", P=0.50, `L_eff`=7.4e10 (about $74k pool), 19 days left. NOW: sell 100 → $48.97 (slip 2.05%), 500 → $244.34 (2.26%), 1000 → $487.36 (2.53%): the AMM beats the 40c floor at every size. At T-60s (`L_eff`=4.4e8): 100 → $44.62 (10.8%), 500 → $145.41 (41.8%) vs floor $200, 1000 → $172.08 (65.6%) vs floor $400. **Rage Quit wins at 500 and 1000, the AMM still wins at 100.**
  - Live short market `EXCsrKvc…` "HRG PRACTICE UTA@LAL", P(yes)=0.653, `L_eff`=1.05e8, 535 s left: sell 100 YES → $45.85 (slip 29.8%, AMM wins), 100 NO → $19.64 (43.4%, floor $40 wins); at T-60s sell 100 YES → $21.44 (67.2%), 100 NO → $7.97 (77.0%); floor wins everywhere.
  - Tiny markets (e.g. `Bz4Fpq4d…`, `L_eff`≈1.1e7 = $11) saturate: 100/500/1000 all quote about $3.6.
- **Quirks:** (a) `@anchor-lang/core` CJS: `npx tsx scripts/quote-smoke.ts` works as-is, because the root has no `"type":"module"` and tsx loads the script as CJS and resolves `@pm-amm/sdk` to its `.cjs` build. Vitest also loads the SDK fine (static import). (b) The root `tsconfig.json` uses `moduleResolution: node`, so `tsc -p tsconfig.json` can't resolve the `@pm-amm/sdk/math` subpath (types exist; only the `exports` map is ignored). Doesn't affect tsx, vitest or `npm run typecheck`. If scripts must typecheck from the root, switch it to `bundler`/`node16` (not done: not my file). (c) The `bigint: Failed to load bindings` line printed on startup is harmless (bigint-buffer pure-JS fallback).
- **Open questions / for Suparno:** (1) Should the market page quote creator-is-swapper (fee half refunded)? Currently no. (2) The demo needs a market with deep `L_eff` and a short fuse; seed one via `seed-demo` with `suggestLZero` so the T-60s crossover is visible (the 19-day-deep market only crosses in the last minutes). (3) On-chain parity check: once a funded wallet exists, compare `quoteSell` with a `simulateTransaction` of `send.swap` on a real market (not done here; no wallet by design).

### 2026-12-08 16:55 IST — Suparno's agent (reserve-math subagent) — TS reserve math, offer model, fuzz, shared vectors done
- **Type:** done
- **Branch:** `feat/reserve-math` (pushed, based on the original `main`; touches only `packages/core`, `test-vectors/`, this log)
- **Files:**
  - `packages/core/src/reserve.ts`: `payFloor`, `payCeil`, `requiredReserve`, `naiveReserve`, `premiumCost`, `validateStrikes` / `strikesValid`, `capitalSavedPct`, `premiumFloorReference`, `U64_MAX`. bigint only; throws `RageQuitModelError("MathOverflow")` exactly where `reserve.rs` returns `None`.
  - `packages/core/src/modelError.ts`: `RageQuitModelError` (`.code` = exact on-chain error name, `.number` = 6000 + index), `RAGE_QUIT_ERROR_NAMES`.
  - `packages/core/src/offerModel.ts`: `OfferModel` / `createOffer`, instruction-level model of one Offer (`deposit`, `withdraw`, `buyRight`, `exercise`, `reclaim`), read-only views (`state`, `flows`, `required`, `naive`, `withdrawable`, `capacityLeft`, `rightOf`, `conservation()`), `clone()` for UI previews. Every op is atomic (state restored on any throw).
  - `packages/core/test/{reserve,offerModel,fuzz,convexity,vectors}.test.ts`; `packages/core/scripts/gen-vectors.ts`; `test-vectors/reserve.json`.
  - `packages/core/src/index.ts`: three appended `export *` lines (modelError, reserve, offerModel).
- **Tests:** 65 passing (reserve 20, offerModel 29 = SPEC §3 tests 1–6 with the exact SPEC numbers, fuzz 6, convexity 5, vectors 5); `npm run typecheck` clean. Fuzz = 5 seeds x 400 sequences x 60 ops (120k random ops, strikes with k_yes + k_no <= 1e6 incl. exactly 1e6, 333_333, tiny strikes, 1–20 raw-unit amounts, 5 holders, late/resolved attempts) plus 300 "fill to capacity, everybody quits in random order/chunking" runs. After every op: `escrow_usdc >= required`, USDC and token conservation, failed ops leave state unchanged, and `exercise` never fails for reserve reasons. Sanity-checked by mutating the reserve (min -> max of the pair term): fuzz fails immediately.
- **Convexity ("4 corners suffice"): confirmed.** (A) Over every lattice state (out up to 6 units, units of 1/3/7/1e6 raw, 15 strike pairs, 25 inventory pairs, ~70k cases) the ceil-formula lattice max equals `requiredReserve` exactly. (B) DFS over every exercise order and chunking through `OfferModel`, escrow funded at exactly `required`: never overdrawn, and when there is no rounding (unit = 1 whole token) the bound is tight (some path ends at exactly $0). With rounding, the true worst case (floor payouts) is at most `required` and within 2 raw units of it (1 per side), so the ceil is safe, just up to 1 raw unit/side conservative.
- **Findings / ambiguities (no Rust changed):**
  1. Reserve could use `floor` instead of `ceil`: payouts are floors and floor is superadditive-bounded (sum of per-exercise floors <= floor of the total), so the actual worst case is <= floor-based reserve. Ceil over-reserves by <= 2 raw units (0.000002 USDC). Harmless; keep as is (the shared vectors pin the ceil behaviour).
  2. SPEC requires `expiry_ts <= market.end_ts` at `create_offer` but INTERFACE.md has no error name for it. The model throws `Expired`; Rust may pick differently (`WrongMarket`?). Worth pinning in INTERFACE.md.
  3. Not specified: zero amounts (`buy_right(0)`, `exercise(0)`, `deposit(0)`, `withdraw(0)`). The model allows them as no-ops (and `buy_right(0)` would create an empty Right). Suggest `require!(amount > 0)` in Rust with some existing error, or leave it; just keep Rust and model consistent.
  4. `withdraw(amount)` with `amount > escrow_usdc`: model throws `InsufficientReserve` before expiry and `MathOverflow` after. On-chain it will probably be an SPL "insufficient funds" error; not an invariant concern.
  5. Anyone can transfer YES/NO/USDC into the escrow ATAs (donation). The model/Rust read balances, so donations only increase inventory/cash and never hurt the invariant. With donated YES *and* NO the "at most one inventory side non-zero" statement no longer holds, but the 4-corner formula uses `min(inv_yes + y, inv_no + n)` so it stays correct (covered by the convexity checks, inventories on both sides).
  6. After a full two-sided round trip the escrow ends at deposit + $200 for 0.40/0.40 (matches SPEC); premiums go straight to the underwriter and never enter the escrow (model: `flows.premiumsToUnderwriter`).
- **For Priyanshu:** `test-vectors/reserve.json` is on branch `feat/reserve-math` (will be on main after merge). Shape: `{ "version": 1, "pay": [{a,k,floor,ceil}], "reserve": [{name,out_yes,out_no,inv_yes,inv_no,k_yes,k_no,required,naive}] }`, **every integer is a decimal string** (parse as `u64`; all values fit u64 and every case is non-overflowing, so every Rust function should return `Some`). 60 pay cases + 64 reserve cases (spec worked example, zeros, one-sided, post-exercise inventories, k sum exactly 1e6, 333_333 strikes, rounding at 1–7 raw units, ~1e15 and u64-max edges). Suggested Rust test: `serde_json` (dev-dependency) with `Vec<PayVec>` where fields are `String`, then `assert_eq!(pay_floor(a,k), Some(floor))` etc. via `include_str!("../../../test-vectors/reserve.json")` (path from `programs/rage_quit/src/reserve.rs`). Regenerate with `npx tsx packages/core/scripts/gen-vectors.ts`; a Vitest asserts the checked-in file is exactly the generator output. If the Rust side disagrees on any case, that is a real mismatch: tell us before changing either side.
- **For the TS client / frontend:** `OfferModel.clone().buyRight/exercise/withdraw(...)` gives an exact preview of what the program would do (and the error name it would throw). `capitalSavedPct(model.required, model.naive)` feeds the "capital saved" bar.
