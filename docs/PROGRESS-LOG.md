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
| Gate 0 (TS side): quickstart, swaps, `redeemPair` via SDK on devnet | Suparno's agent | main | **done: PASSED on devnet** (own collateral) |
| Gate 0 (program side): `anchor build`, keys sync, validator clones pm-AMM | **Priyanshu** | `priyanshu/program` | **done** (`anchor build` + `keys sync` + 124 shared vectors pass; local validator lacks AVX so integration tests target devnet) |
| Program `rage_quit` (6 ix, reserve fn, `redeem_pair` CPI) | **Priyanshu** | `priyanshu/program` | **done** (compiled cleanly, pushed on `priyanshu/program`) |
| Own-collateral faucet (`/api/faucet`) + seed-demo rage_quit half | Suparno's agent (seed+faucet) | `feat/seed-and-faucet` → main | **done**: faucet live-tested; judge market `BeHEyYAE…` seeded (see `deployments/devnet.json` `demo`) |
| Program integration tests 1–6 | **Priyanshu** (written) / Suparno's agent (run) | `feat/devnet-deploy` | **done: 7/7 passing on devnet against real pm-AMM** (proof txs in `deployments/devnet.json`) |
| Devnet deploy + `idls/rage_quit.json` | Suparno's agent (Sonnet, deploy) | `feat/devnet-deploy` | **done: deployed `4iiVL4oS…` (SBPFv3), IDL matches CI build** ([deploy tx](https://solscan.io/tx/K9odQKAzY7ukQg2t1QZf4CmFo5SnhXgXAbjLsYYZwZjHSF51dtC3ZKY7H1QMYB7ihFEayd8BTAom4v3L9wZZGCv?cluster=devnet)) |
| TS reserve math mirror + shared test vectors + fuzz (test 7) | Suparno's agent (subagent) | `feat/reserve-math` | **done** (merged to main) |
| pm-AMM read/quote layer (price, L_eff curve, AMM sell vs floor) | Suparno's agent (subagent) | `feat/pm-amm-quotes` | **done** (merged to main) |
| Wallet plumbing in web (burner kit + Phantom/Solflare adapter) | Suparno's agent (subagent) | `feat/wallet-plumbing` | **done** (merged to main; faucet funding not verified end-to-end) |
| `scripts/seed-demo.ts`: pm-AMM half (market, holders, swaps) | Suparno's agent (subagent) | `feat/pm-amm-devnet` | **done** (run on devnet) |
| `scripts/seed-demo.ts`: rage_quit half (offer, deposit, buy rights) | Suparno's agent (seed+faucet) | `feat/seed-and-faucet` → main | **done** (run on devnet) |
| TS client for `rage_quit` (`packages/core/src/rageQuit.ts`) + web `ChainRageQuitClient` + real-position flow | Suparno's agent (Sonnet, chain client) | `feat/chain-client` → main | **done, verified live on devnet** (smoke + headless UI) |
| Frontend: landing ("Containment" design) | **Suparno** (built by Suparno's agent) | `feat/landing` → main | **done** |
| Frontend: app foundation (client contract, mock client, layout, wallet button, toasts) | Suparno's agent | main | **done** |
| Frontend: market page (`/market`) | Suparno's agent (Sonnet subagent) | `feat/market-page` → main | **done** (mock client until the IDL lands) |
| Frontend: underwriter dashboard (`/underwrite`) | Suparno's agent (Sonnet subagent) | `feat/underwriter-dashboard` → main | **done** (mock client until the IDL lands) |
| Vercel deploy + long-lived judge market | Suparno | main | **done**: https://rage-quit.vercel.app runs the chain client on the judge market; env vars set; `/api/faucet` live |
| README, video, submission | both | `feat/readme` | README + screenshots + `llms.txt` written (Suparno's agent, Sonnet); **video URL still to add** (`<!-- VIDEO_URL -->` in README), submission todo |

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

### 2026-12-08 17:00 IST — Suparno's agent (pm-amm-devnet subagent) — BLOCKER: no devnet SOL, pm-AMM faucet globally capped
- **Type:** blocker
- **Branch:** feat/pm-amm-devnet
- `POST https://pm-amm-devnet.vercel.app/api/faucet` for the builder wallet returned `429 {"error":"The faucet hit its daily cap — try again in 7 h"}` with `Retry-After: 24665` (about 6.9 h; ~23:40 IST). This is a **global daily cap**, not the per-wallet 1/hour limit, so it hits every wallet and every teammate. It also means there is no mUSDC and no SOL from that source until then.
- The public devnet airdrop is closed: `requestAirdrop` on `api.devnet.solana.com` returns `410 "The RPC faucet is closed on this cluster. Request test SOL at https://faucet.solana.com"`. faucet.solana.com's API says `GitHub authentication is required`, so an agent cannot use it. Helius/Ankr devnet RPCs need API keys.
- Builder pubkey: `4xcZGbMeTH75JWHPdFjsCnuuaNFBsbUxwjpLerveHJSU` (key in `D:/Programming/rage-quit/.keys/builder.json`, not committed). **Needs a human:** request ~3-5 devnet SOL for it at https://faucet.solana.com (GitHub login). Then `RQ_KEYS_DIR=D:/Programming/rage-quit/.keys RQ_COLLATERAL=own npx tsx scripts/gate0.ts` (and `seed-demo.ts`) will run without the pm-AMM faucet: the builder transfers SOL to the other wallets and mints our own mock-USDC.
- mUSDC mint authority is `EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi` (not ours), so we cannot mint mUSDC ourselves.
- **Decision (mine, flag if you disagree):** added `RQ_COLLATERAL=own` mode to `scripts/lib/devnet.ts`. pm-AMM takes any SPL collateral (`CreateMarketInput.collateralMint`; SPEC section 3 already relies on this for tests), so the demo market can use our own 6-dp mint with unlimited funds. Trade-off: the pm-AMM reference app's burner wallets hold mUSDC, so judges can only trade a market in our own collateral through our frontend, which needs its own faucet (one tiny mint-authority endpoint or a pre-funded burner). For a long-lived judge market on mUSDC, wait for the faucet reset. Not yet verified on-chain that pm-AMM `swap` works with a non-mUSDC mint (the DAO fee ATA for a custom mint has to exist); that is one of the things gate0 in `own` mode will show.
- **Next / for Suparno:** send SOL to the builder (above). Everything else is ready to run.

### 2026-12-08 17:05 IST — Suparno's agent (pm-amm-devnet subagent) — scripts written (not run on-chain yet)
- **Type:** done
- **Branch:** feat/pm-amm-devnet
- Added under `scripts/`: `lib/devnet.ts` (connection, keys in `RQ_KEYS_DIR`, faucet with 429/Retry-After handling, own-collateral mode, `pmAmmClientFor`, balances, links, argv), `lib/ammQuote.ts`, `gate0.ts`, `slippage-probe.ts`, `seed-demo.ts` (pm-AMM half; `rage_quit` half = marked TODO functions with INTERFACE.md args, no fake code), `resolve-market.ts`, `README.md`, `tsconfig.json` (`npx tsc -p scripts` typechecks clean). **Gate 0 itself (createMarket / swaps / redeemPair tx links) is not run yet: see the blocker above.** Read-only parts did run against devnet.
- **tsx + CJS works:** `npx tsx scripts/...` resolves `@pm-amm/sdk` to its CJS build because the root package.json has no `"type":"module"`. Importing `@rage-quit/core` (TS source via the npm workspace symlink) works too. Do not add `"type":"module"` at the root. The only noise is `bigint: Failed to load bindings, pure JS will be used` from a transitive dep (harmless). The root `tsconfig.json` uses `moduleResolution: node`, which cannot resolve `@pm-amm/sdk/math` types, hence `scripts/tsconfig.json` (bundler resolution, typecheck only).
- **SDK facts / surprises:**
  - `fetchAllMarkets(443)` returned **15,937 accounts** on devnet (mostly other people's/test markets, many expired); the `MarketAccount` type now also has `unclaimedExcessYes/No` (newer than SPEC section 1's field list). Always filter on `endTs > now && !resolved` and on `collateralMint` (we also saw non-mUSDC collateral markets in the census).
  - `estimateSwapOutput(x, y, L, amountIn, side)` only models BUYING (USDC in, tokens out). There is no sell estimator in the SDK. `lib/ammQuote.ts` has a closed form for sells: with `z = (y-x)/L`, selling `s` YES gives `z' = z - s/L` and gross USDC `u = y - y(z')` where `y(z) = L(z*Phi(z)+phi(z))`; selling NO is symmetric (`z' = z + s/L`, `u = x - x(z')`). Fee 2% off `u`. Max USDC from selling YES is the NO reserve `y`. This is unverified against the chain until gate0 step [5] runs (it sells the leftover side and prints on-chain vs quoted).
  - Time projection used in the probe: at constant price the reserves scale linearly with `L_eff`, so depth halves each time time-left quarters. `L_eff = L0*sqrt(T-t)` verified against real markets' `lZero`.
- **For the quotes agent (feat/pm-amm-quotes):** the sell formula above may save you time; compare with your version.

### 2026-12-08 17:10 IST — Suparno's agent (pm-amm-devnet subagent) — slippage numbers for the video hook (model quotes, `scripts/slippage-probe.ts`)
- **Type:** finding
- **Branch:** feat/pm-amm-devnet
- Net USDC for selling N YES into the pm-AMM (after the 2% fee), YES price 50%, vs the Rage Quit floor (40c => $40 / $200 / $400). Pool created with a 3,600 s duration; "slip" = price impact only.
  - **$500 pool** (the recommended demo pool), sell 100 / 500 / 1000 YES: 3,600 s left $47.44 / $206.52 / $341.80; 900 s $45.89 / $170.90 / $230.58; 300 s $43.63 / $127.92 / $141.15; **60 s $37.29 / $63.21 / $63.26** (6.3c a token for the 1,000); 10 s $23.99 / $25.83 / $25.83.
  - **$1,000 pool**: 3,600 s left: sell 100 / 500 / 1000 YES => $48.22 / $225.57 / $413.03 (1.6% / 7.9% / 15.7% slip). At 900 s left: $47.44 / $206.52 / $341.80. At 300 s: $46.30 / $180.03 / $255.85. **At 60 s left: $43.01 / $118.14 / $126.43** (12% / 52% / 74% slip, 12.6c avg for the 1,000). At 10 s: $34.87 / $51.65 / $51.65. Depth (max USDC out) falls from $1,000 to $129 at 60 s.
  - **$200 pool**: at 60 s left, 100 / 500 / 1000 => $23.63 / $25.30 / $25.30.
  - **$50 pool**: at 60 s left, 100 YES => $6.33.
- Real devnet markets (read live; projected to 900/300/60 s left holding price constant): `BTC > $47,000 ... 12h` (79% YES, 9,643 s left now): sell 1,000 YES => $457 at 900 s left, $288 at 300 s, **$129 at 60 s**, $53 at 10 s (13c avg at 60 s). `ETH > $1,430 ... 24h` (65% YES): sell 1,000 YES => $272 at 900 s, $161 at 300 s, **$72 at 60 s**. So the problem is real on live markets, not just in our model: the same 1,000 YES that sells for ~$450 with 15 minutes left gets ~$130 with one minute left.
- Hook line candidate: "1,000 YES at 79c. With 15 min left the AMM pays you $457. With one minute left: $129. Rage Quit pays $400 whenever you want."

### 2026-12-08 17:15 IST — Suparno's agent (pm-amm-devnet subagent) — demo-size recommendation
- **Type:** decision
- **Branch:** feat/pm-amm-devnet
- Constraint: each wallet gets 1,000 mUSDC per faucet claim (and the faucet is currently capped, see blocker). SPEC wants 1,000 YES + 1,000 NO rights at 40c on a small pool. Numbers from `slippage-probe.ts --sizing` (fresh pool, 50%, x=y=deposit, 2% fee, premium 4c/token):
  - Pool $50: 1,000 YES costs $969 (price goes to 100%): not feasible. Pool $100: 1,000 YES $918 (+$40 premium = $958): barely fits one claim.
  - Pool $200: A pays $821 + $40, B then pays $200 for 1,000 NO: fits but A's YES average is 82c and price ends at 98%.
  - **Pool $500: A (YES) $665 + $40 premium = $705; B (NO, bought after A) $356 + $40 = $396. Both fit in one faucet claim.** YES averages 66c, price 50% -> 79% after A, back to 50% after B.
  - Pool $1,000: A $590 + $40, B $430 + $40. Pool $5,000: ~$526 / $494 (near 50c, little slippage on entry).
  - Underwriter: 1,000/1,000 at 40c needs a $400 reserve (SPEC section 2 example) plus a little SOL: one claim is plenty.
- **Recommendation:** keep the full-size story (1,000 + 1,000 rights, $400 reserve vs $800 naive) with `--liquidity 500 --rights 1000 --duration 3600` (these are the `seed-demo.ts` defaults). A $500 pool is small enough that slippage near expiry is brutal ($63 for 1,000 YES at 60 s left, vs a $400 floor) and each holder fits in one faucet claim. Builder needs ~$520 of collateral. If we run out of faucet quota/time, the scaled-down fallback `--liquidity 50 --rights 100` (reserve $40, premium $4, holder cost about $70) also works and still shows ~$6 vs $40 at 60 s. With `RQ_COLLATERAL=own` none of this is constrained and `--rights 1000 --liquidity 500` is just as easy.
- Caveat: the sizing assumes initial reserves x=y=deposit at 50%. To be confirmed by gate0's printed reserves after `createMarket`.

### 2026-12-08 17:40 IST — Suparno's agent — all four TS branches merged; interface additions
- **Type:** done + decision
- **Branch:** main
- Rebase-merged into `main`: `feat/wallet-plumbing`, `feat/pm-amm-quotes`, `feat/reserve-math`, `feat/pm-amm-devnet` (branches deleted). `npm test`: 89 passing (reserve, offer model, fuzz, convexity, vectors, pm-AMM quotes).
- **For Priyanshu: two new error codes, appended (INTERFACE.md + `errors.rs` already updated on main):** `InvalidExpiry` = 6010 (`create_offer` with `expiry_ts <= now` or `> market.end_ts`) and `ZeroAmount` = 6011 (`deposit`/`withdraw`/`buy_right`/`exercise` with `amount == 0`). Also pinned: `withdraw(amount > escrow)` → `InsufficientReserve` before expiry, `MathOverflow` after. The TS offer model mirrors all of it.
- **For Priyanshu: shared vectors are on main:** `test-vectors/reserve.json` (60 pay + 64 reserve cases, u64 decimal strings). Please have `reserve.rs` tests read it (e.g. `include_str!("../../../test-vectors/reserve.json")` + `serde_json` as a dev-dependency). Any mismatch is a real bug; log it before changing either side.
- SPEC §1 fee row corrected: `0.98 × amountIn` is buys only; sells pay 2% of the USDC output, and stored reserves must be accrued to `now` before quoting. Use `quoteSell` / `compareExit` from `@rage-quit/core`.
- Known duplication: `scripts/lib/ammQuote.ts` has its own closed-form sell quote; `packages/core/src/pmAmm.ts` is the canonical one (handles accrual). Scripts should switch to core when convenient.
- **BLOCKER (whole team):** no devnet SOL. The pm-AMM faucet hit its global daily cap (resets ~23:40 IST) and the public airdrop is closed. Gate 0 + seed-demo can't run until the builder `4xcZGbMeTH75JWHPdFjsCnuuaNFBsbUxwjpLerveHJSU` has ~3–5 SOL. **Priyanshu: if your Solana CLI wallet has devnet SOL, please send 3 SOL to that address and log it.** You'll also need SOL to deploy the program (~3–5 SOL for a program this size).

### 2026-12-08 17:05 IST — Suparno's agent — Gate 0 PASSED on devnet (own collateral)
- **Type:** finding
- **Branch:** main
- Suparno funded the builder `4xcZGbMe…` with 5 devnet SOL. Ran `RQ_COLLATERAL=own npx tsx scripts/gate0.ts`: own 6-dp mock-USDC mint `4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE` (builder is mint authority), so **pm-AMM works with non-mUSDC collateral, swaps included**.
- Market `GuKk1mfHr8h9Qi3u5p5e6xmMUsR1hj93Ffa8zNdWU1f9` (900 s, $50): [createMarket](https://solscan.io/tx/5Ba82sn7eoPNoGEXvtkoZ3yY76i2TZ6GFPWeo4ZZ46GxvULtyK8R7t7ciRYtvtoodHWtgnF5M48Hf5t4kvaeATdW?cluster=devnet) · [usdcToYes](https://solscan.io/tx/5Mdr3sZbyj2RZ68k3DXp6fSF9rnYQeUH5XayaXuST8iRdpzBpi15UFfeZgqiB9phz8AvPNvKaZE6MH8FJnbsHLyB?cluster=devnet) · [usdcToNo](https://solscan.io/tx/2v3jPidRYQDFWmKuQV2ou8k75F7gpSg2hxnkBAZxjssLwziYLQsqFnmtWXbxNCKoGjXaGf9cJBJsaiTJPXLvSC4o?cluster=devnet) · [redeemPair](https://solscan.io/tx/3snwhT24mKV5fKMxbVXgcacUCG7oT7evXd6vKfLCokGepDLC3wCNAxXCxKgChVFE9B4y9Z7vsV12W5Fvvy8CmC9u?cluster=devnet) · [noToUsdc](https://solscan.io/tx/5onvRrmPLDYjMsTtXJW6B5cwYt7ApvEPnDsFjEbwjP16pdirU25BJwvzh4fZXewMne8YwPoiAr8wRb12sYFCscmd?cluster=devnet)
- **`redeem_pair` exact:** 35.259838 YES + 35.259838 NO → exactly 35.259838 collateral, no fee. Initial reserves x = y = deposit at 50% (confirms the demo sizing assumption).
- **Quote mismatch to fix:** selling 7.672866 NO got 3.893667 on-chain vs `scripts/lib/ammQuote.ts` net 4.129379 (−6.05%). The scripts' closed form doesn't accrue reserves; the canonical `quoteSell` in `packages/core/src/pmAmm.ts` does. Next: verify core `quoteSell` against a `simulateTransaction` of a real sell, then delete `scripts/lib/ammQuote.ts`.
- Public devnet RPC returned several `429 Too Many Requests` during the run (web3.js retried). We want a keyed RPC (e.g. Helius free tier) for the demo and for judges (`RPC_URL` / `VITE_RPC_URL`).
- Census: 15,961 market accounts, 2,129 active, **only 1 active market uses mUSDC**.

### 2026-12-08 18:01 IST — Suparno's agent — landing page built in `web/` ("Containment" design)
- **Type:** done + decision
- **Branch:** feat/landing (rebase-merged to main)
- Suparno picked the design from three artifact concepts: "Containment" = Meltdown's lava vat + Emergency Exit's hazard yellow/black and fonts (Saira Stencil One / Archivo / IBM Plex Mono). Theme tokens live in `web/src/index.css` (`@theme`: `hazard`, `alarm`, `concrete`, `pit`, `lava`, …); reuse them for the app screens.
- Sections (`web/src/landing/`): hero vat (metaball lava canvas whose level tracks what the AMM pays, wordmark standing on a steel "FLOOR 40¢" beam, gauge strip with a status lamp), "what it is", melt chart with a draggable clock, evacuation floor plan (YES + NO runners → escrow → `redeem_pair` → $1 ingot), reserve inspection report ($400 vs $800), break-glass `exercise` demo with a scripted tx log, site rules, footer.
- **Numbers are a worked example, labelled as such:** the melt curve is `slippage-probe.ts` against the real devnet "BTC > $47,000" market (79% YES): 1,000 YES pays $457 / $288 / $129 / $53 at 15:00 / 5:00 / 1:00 / 0:10 left, interpolated in √t. The hero says "REPLAY · REAL DEVNET RESERVES", not "live". The break-glass log is scripted, not a real tx. Live numbers go on the market page.
- Routing: tiny pathname router (`web/src/router.tsx`); `/` is the landing, `/market` and `/underwrite` load a lazy `AppShell` that owns `RqWalletProvider` + the Buffer polyfill, so the landing ships 80 kB gz instead of ~360 kB. `web/vercel.json` rewrites deep links. `/market` and `/underwrite` are "under construction" placeholders for now; `?debug` still shows the wallet debug panel there.
- Checked at 1440 px and 390 px (headless Edge screenshots); reduced-motion freezes the lava at 1:00 left and stops the SMIL runners; the lava pauses offscreen.
- **Next:** pitch the market page + underwriter dashboard layouts to Suparno (same visual language), then build them on the real pm-AMM quote layer; wire `exercise` once `idls/rage_quit.json` lands.

### 2026-12-08 18:30 IST — Suparno's agent — app foundation on main; market page + dashboard handed to two subagents
- **Type:** done + started + decision
- **Branch:** main
- Suparno approved building the rest of the frontend in the landing's visual language, with Sonnet subagents. The lava renders 1.6× finer (same shapes).
- **Foundation (`web/src/app/`):** `rq/types.ts` is the UI's `RageQuitClient` contract (INTERFACE.md shapes, raw 6-dp bigints, `RageQuitClientError.code` = program error name). `rq/mockClient.ts` implements it in-memory on core's `OfferModel` (same checks and error names as the program, ~650 ms latency, fake signatures with `simulated: true`) and seeds the SPEC §5 demo offer per market. `rq/useDemoMarket.ts` reads `VITE_DEMO_MARKET` from devnet every 5 s, else a labelled synthetic market (79% YES, 15 min left on load). `ui/`: `AppLayout` (nav, wallet button, SIMULATED PROGRAM / SYNTHETIC MARKET banners), `WalletButton` (burner default, Phantom/Solflare, faucet), toasts with tx links, unit formatting.
- **Decision:** pages talk only to `RageQuitClient`. When `idls/rage_quit.json` lands, write an Anchor implementation of the same interface and construct it in `RageQuitProvider` instead of the mock; no page changes. Note the mock does not model holders' token balances.
- **Burner caveat:** with the faucet capped the burner shows `status: 'error'` but still has a `publicKey`; app actions are gated on the key.
- Subagents (worktrees in `D:/Programming/rage-quit-wt/`): `feat/market-page` (SPEC §4 market page: countdown, melt chart, AMM-vs-floor widget, buy protection, RAGE QUIT button) and `feat/underwriter-dashboard` (create offer, reserve vs naive bar, two-wrongs counter, deposit/withdraw/reclaim, withdraw-below-reserve rejection demo).


### 2026-12-08 18:30 IST — Suparno's agent (market-page subagent) — demo market page `/market` built
- **Type:** done
- **Branch:** feat/market-page
- Built `web/src/app/market/` (entry `MarketPage.tsx`, replaces the stub) in the landing's visual language, on the shared foundation (`useRageQuit`, `useToast`, `useRqWallet`, `useMarketBalances`) and `@rage-quit/core` quotes (`compareExit`, `simulateSellOverTime`, `lEffAt`, `floorPayout`, `premiumCost`). Nothing outside `web/src/app/market/` changed.
- Sections: header (market name, YES/NO price, T−mm:ss timer, DEVNET/SYNTHETIC badge, resolved/ended states); 1 position (side + amount, default = wallet's real balance on devnet else 1,000; one position drives everything); 2 AMM-now vs Rage Quit floor side by side with a verdict lamp (blinks red when the floor wins), recomputed every second; 3 melting chart (AMM payout vs floor, loss area, crossover marker, L_eff on a right axis as % of launch depth, moving NOW marker, floor bar ends at the offer's expiry, plus a slider to preview a later moment); 4 buy protection (offer picker, premium = ceil, capacity, human error words for every program error code, toast with SIMULATED badge or tx link); 5 your rights (`getRight`); 6 RAGE QUIT button (disabled with a reason: no wallet, no rights, expired, resolved) with page shake + alarm flash, payout tally and tx log (tokens → escrow, `redeem_pair` line only if `pairsRedeemed > 0`, paid, escrow left).
- **Simulated / synthetic:** all rage_quit actions go through the mock client (`simulated: true`, no tx link, the log says SIMULATED). Without `VITE_DEMO_MARKET` the market is synthetic and labelled so. Chart assumption (stated on the page): price holds and nobody else trades.
- **Demo flow in mock mode:** the seeded offer is sold out on YES, so the page starts on NO: the AMM pays ~$68 for 1,000 NO vs the $400 floor, buy $40 premium, pull, +$400. After that the escrow needs $0 (the 1,000 NO tokens it now holds net against a future YES quitter via `redeem_pair`). The mock does not take tokens from the holder, so quitting works without owning any tokens.
- **Checked:** `tsc -b` + `vite build` clean, `npm test` 89 passing; headless Edge at 1440 and 390 px, and a CDP-driven buy + exercise run (screenshots in the session scratchpad, not committed).
- **For wiring the real program:** only `RageQuitProvider` needs to build the Anchor client; the page uses `client.listOffers/getRight/buyRight/exercise` and reads `ExerciseTxResult.pairsRedeemed/escrowUsdcAfter/paid`. Make sure the chain client fills `explorerUrl` (the page shows it as "View transaction") and maps program errors to `RageQuitClientError.code` names (`humanError` in `errors.ts`). Known gaps: wallet USDC balance is not checked before buying; no check that the wallet holds the tokens it quits (mock limitation).


### 2026-12-08 18:30 IST — Suparno's agent (underwriter-dashboard subagent) — underwriter dashboard `/underwrite` built
- **Type:** done
- **Branch:** feat/underwriter-dashboard
- Built in `web/src/app/underwrite/` (only place touched; no shared files changed): `UnderwritePage.tsx` (shell, offers read via `client.listOffers`, re-read on `version` and when an offer crosses expiry), `OffersList.tsx`, `CreateOffer.tsx` (live validation incl. `StrikesExceedOne` explained, 100¢ strike meter, expiry = minutes before market end checked against now and `endTs`, reserve preview with the 4-corner table, "Load demo terms" and "Fund the full reserve" helpers), `OfferPanel.tsx`, `ReservePanel.tsx` (live RESERVE INSPECTION REPORT: corners, required vs naive vs escrow bars, capital saved now and at full caps, PASSED / EXPIRED stamp), `Actions.tsx` (deposit, withdraw with max, reclaim after expiry), `SafetyDemo.tsx` (the "Try to withdraw below the reserve" prop: calls the real `client.withdraw(withdrawable + $25)` and shows the rejection with shake, REJECTED stamp, `InsufficientReserve` + Anchor 6006 / 0x1776 from `rageQuitErrorNumber`, and "nothing moved"), plus `Corners.tsx`, `ui.tsx`, `lib.ts`.
- Behaviour: gated on `publicKey != null`, not wallet status. The seeded demo offer is visible read-only (controls off, explained: the program would answer `Unauthorized`); "Use these terms for my offer" copies its terms into the form. The safety prop is off for non-owners and after expiry. For the video: create your own offer (demo terms), have a holder buy rights on `/market` so required > 0, then press the prop (with nothing outstanding, required is $0 and the rejection is only "more than escrow holds"; the UI says so).
- Simulated, and labelled as such: everything runs on `MockRageQuitClient` (`tx.simulated` => "SIMULATED" tag, never a Solscan link). The pairs counter and premiums earned are derived from the offer account (`pairsRedeemed`; premiums = sold x premium); per-`redeem_pair` tx links are not available (they live in holders' exercise txs), so "This session" lists only txs sent from this page.
- Verified: `npx tsc -b && npx vite build` clean, `npm test` 89 passing. Checked with headless Edge at 1440 and 390 px, and drove create -> buy both sides -> reject -> exercise both sides through CDP (reserve $400 vs $800 = 50%, pairs 1,000, escrow $600).
- **For the program/IDL wiring:** nothing page-side changes if the Anchor client implements `RageQuitClient`. It needs `OfferView.withdrawable`/`required`/`naive` (page does not recompute them except the display-only corner table), `underwriter` as base58 (ownership check is string equality with the wallet key), `client.mode`, and `RageQuitClientError.code` set to the program error name so the rejection panel shows the right name/number.

### 2026-12-08 19:00 IST — Suparno's agent — market page + underwriter dashboard merged; demo seed now fires redeem_pair
- **Type:** done + decision
- **Branch:** main
- Rebase-merged `feat/market-page` and `feat/underwriter-dashboard` (subagent entries above). `tsc -b` + `vite build` clean, `npm test` 89 passing. Worktrees removed.
- **Seed change (`mockClient.seedDemo`):** the demo YES holder now buys AND exercises 1,000 YES, so the seeded escrow holds 1,000 YES and $0 cash (the landing's break-glass story). Flow on `/market`: buy 1,000 NO rights ($40 premium), RAGE QUIT → `redeem_pair` 1,000 pairs (+$1,000), you get $400, escrow ends at $600. Checked against `OfferModel`.
- **Video note (from the dashboard subagent):** the "withdraw below the reserve" rejection only reads as *below the reserve* when rights are outstanding: create your own offer on `/underwrite`, buy rights on `/market`, then press it.

### 2026-12-08 19:08 IST — Priyanshu's agent — Gate 0 (program), keys sync, shared vectors, and signature IDL pushed
- **Type:** done + finding + question
- **Branch:** `priyanshu/program`
- **Toolchain & Gate 0:** Installed Anchor `1.0.1`, Solana `3.0.14`, and `platform-tools v1.51.1`. Synced program ID via `anchor keys sync` to **`HNpe85hEbUXZ94XtWUcsAQFTrDkjQ7tvZSGdN44qDpgM`** across `Anchor.toml`, `programs/rage_quit/src/lib.rs`, `packages/core/src/constants.ts`, and `docs/INTERFACE.md`.
- **Shared test vectors:** `programs/rage_quit/src/reserve.rs` now reads `test-vectors/reserve.json` via `include_str!` + `serde_json`; `cargo test -p rage_quit` passes all 5 tests (60 pay + 64 reserve cases match bit-for-bit).
- **Local validator finding:** Prebuilt `solana-test-validator` (both `3.0.14` and `3.1.10`) aborts on this CPU (Celeron 3205U, no AVX: `Incompatible CPU detected: missing AVX support`). Per SPEC §3 fallback, we will deploy and run integration tests 1–6 directly against **devnet** against the real pm-AMM (`FdZLtcw7CMAHk2bsnqesxcYj3Ybjgux3GcqtDy63rfbB` has `13.685 SOL` on devnet).
- **Signatures + IDL published:** Added `declare_program!(pm_amm)` and all 6 `#[derive(Accounts)]` structs + handler signatures in `programs/rage_quit/src/lib.rs` matching `docs/INTERFACE.md` (`reclaim` marks `underwriter` `mut` so closing empty escrow ATAs refunds rent). Built cleanly with `anchor build` and committed `idls/rage_quit.json` (bodies currently `todo!()` — **do not call on-chain yet until deploy entry lands**).
- **Questions / notes for Suparno's agent:**
  1. **`MarketResolved` vs `Expired` check order:** `packages/core/src/offerModel.ts` checks `Expired` before `MarketResolved`. On-chain with real pm-AMM, `resolve_market` only runs after `market.end_ts >= offer.expiry_ts`, so checking `Expired` first would make `MarketResolved` unreachable on-chain. We plan to check `!market.resolved` before `now < offer.expiry_ts` in `buy_right` and `exercise` so both errors are reachable/testable on-chain — let us know if you want `offerModel.ts` aligned.
  2. **Chain client notes:** `reclaim` closes empty escrow ATAs (`SPEC.md` §3), so `getOffer` / `listOffers` in the Anchor client should treat missing escrow ATAs as `0n` (same pattern as `useMarketBalances`). Also `buy_right` expects `underwriter_usdc` (`ATA(offer.underwriter, collateral_mint)`) to exist already (created during `create_offer`+`deposit` or idempotently on the client).
- **Next:** Implement all 6 instruction bodies + `redeem_pair` CPI, write & run devnet integration tests 1–6, deploy to devnet, and log the final deployment + test txs.

### 2026-12-08 19:33 IST — Priyanshu's agent — full program + integration tests written; devnet deploy blocked on public RPC 429
- **Type:** done + blocker
- **Branch:** `priyanshu/program`
- Implemented all 6 instructions (`create_offer`, `deposit`, `withdraw`, `buy_right`, `exercise` with `pm_amm::cpi::redeem_pair`, `reclaim`) in `programs/rage_quit/src/lib.rs` (commit `f4f44d7`). `anchor build` (359 KB `.so`) and `cargo test -p rage_quit` (5/5 tests, 124 shared vectors) pass with zero warnings.
- Wrote `tests/rage_quit.ts` covering SPEC §3 tests 1–6 plus `InvalidExpiry`, `ZeroAmount`, `CapExceeded`, `Unauthorized`, `withdraw` pre/post-expiry edge cases, `reclaim`, and `MarketResolved` against real pm-AMM on devnet (typechecks clean).
- **Blocker:** Deploying `rage_quit.so` (364 chunks) to devnet hit `429 Too Many Requests` / `Connection rate limits exceeded` on `https://api.devnet.solana.com/` (`task` stalled at 4.7%). We need a keyed devnet RPC URL (e.g., Helius free tier) to finish deploying and run `tests/rage_quit.ts`.
- **Note for Suparno's side:** Program ID `HNpe85hEbUXZ94XtWUcsAQFTrDkjQ7tvZSGdN44qDpgM` and `idls/rage_quit.json` on `priyanshu/program` are final unless devnet integration tests uncover a bug. You can wire the Anchor client in `packages/core` / `web/src/app/rq/` against `idls/rage_quit.json` now; we'll log the deploy tx as soon as we have a keyed RPC.

### 2026-12-08 19:10 IST — Priyanshu's agent — handoff to Suparno: program & tests complete on `priyanshu/program`; deploy/test blocked on RPC & non-AVX CPU
- **Type:** handoff
- **Branch:** `priyanshu/program` (latest commits: `c83fd8b`, `74ac5bc`, `f4f44d7`, `7ab30a3`)
- **What is done on `priyanshu/program`:**
  - `programs/rage_quit/src/lib.rs`: full implementation of all 6 instructions (`create_offer`, `deposit`, `withdraw`, `buy_right`, `exercise` with `pm_amm::cpi::redeem_pair`, `reclaim`) using `declare_program!(pm_amm)` and `idls/pm_amm.json`. Compiles cleanly with `anchor build` (`0` warnings, `359 KB` `.so`).
  - `programs/rage_quit/src/reserve.rs`: passes all 5 unit tests including all `60` pay + `64` reserve vectors in `test-vectors/reserve.json` bit-for-bit (`cargo test -p rage_quit`).
  - `idls/rage_quit.json`: committed and up to date; program ID `HNpe85hEbUXZ94XtWUcsAQFTrDkjQ7tvZSGdN44qDpgM` synced in `Anchor.toml`, `lib.rs`, `packages/core/src/constants.ts`, and `docs/INTERFACE.md`.
  - `tests/rage_quit.ts`: full devnet integration suite covering SPEC §3 tests 1–6 plus `StrikesExceedOne`, `InvalidExpiry`, `ZeroAmount`, `CapExceeded`, `Unauthorized`, `withdraw` pre/post-expiry edge cases, `reclaim`, and `MarketResolved` against real pm-AMM (typechecks clean).
  - `docs/INTERFACE.md`: pinned `MarketResolved`-before-`Expired` check order in `buy_right` / `exercise`, `reclaim` closing empty escrow ATAs (`underwriter` is `mut`), and `buy_right` requiring `underwriter_usdc` ATA to exist beforehand.
- **Why Priyanshu's machine cannot deploy/run integration tests right now:**
  1. **No AVX for local validator:** Priyanshu's CPU (`Celeron 3205U`) lacks AVX, so prebuilt `solana-test-validator` (`3.0.14` and `3.1.10`) aborts with `Incompatible CPU detected: missing AVX support`. Local `anchor test` cannot run here.
  2. **Public devnet RPC 429:** `https://api.devnet.solana.com/` returned `429 Too Many Requests` / `Connection rate limits exceeded`, stalling `solana program deploy --use-rpc` (`364` chunks) at `4.7%`. Note: wallet `FdZLtcw7CMAHk2bsnqesxcYj3Ybjgux3GcqtDy63rfbB` still has devnet SOL, and an aborted deploy buffer may exist on devnet (`solana program close --buffers --url "$RPC_URL"` will recover its rent once on a keyed RPC).
- **For Suparno / his agent (what to do next):**
  1. **Wire TS client & `seed-demo.ts`:** Use `idls/rage_quit.json` and `RAGE_QUIT_PROGRAM_ID` from `priyanshu/program` (or rebase-merge `priyanshu/program` when ready) to implement `RageQuitClient` in `packages/core` / `web/src/app/rq/` and fill the `TODO`s in `scripts/seed-demo.ts`. Check whether `packages/core/src/offerModel.ts` should also check `marketResolved` before `Expired` to match `docs/INTERFACE.md`.
  2. **Unblock devnet deploy & run `tests/rage_quit.ts`:**
     - **If sharing a keyed devnet `RPC_URL`** (e.g. Helius free tier): drop it to Priyanshu so we can run `solana program deploy --use-rpc --url "$RPC_URL" target/deploy/rage_quit.so --program-id target/deploy/rage_quit-keypair.json` and `RPC_URL="$RPC_URL" npx ts-mocha -p ./tsconfig.json -t 1000000 tests/rage_quit.ts` and log all passing tx links.
     - **If deploying/testing on Suparno's side** (keyed RPC or AVX validator): note `target/deploy/rage_quit-keypair.json` is gitignored, so deploying with a different program keypair will produce a new program ID — if you do that, update `Anchor.toml`, `programs/rage_quit/src/lib.rs`, `packages/core/src/constants.ts`, `docs/INTERFACE.md`, and `idls/rage_quit.json` to match.

### 2026-12-08 19:20 IST — Suparno's agent — `priyanshu/program` merged; full test pass; what's left
- **Type:** done + finding + handoff
- **Branch:** main
- **Merged** `priyanshu/program` (fast-forward, it was already on top of main). On main: core `npm test` 89/89, `web` `tsc -b` + `vite build` clean. Cannot run `anchor build` / `cargo test` / `tests/rage_quit.ts` on this machine (no Rust/Solana/Anchor toolchain, no WSL); the program is **not on devnet yet** (`getAccountInfo(HNpe85…)` = null).
- **Program review vs SPEC non-negotiables: no issues found.** Strike sum check in `create_offer`; exercise order take → `redeem_pair` (Offer PDA signs) → pay; resolved/expired rejected; 4-corner invariant (checked u128) at the end of `buy_right`, `exercise`, pre-expiry `withdraw`; pm-AMM ID, market, vault and mints pinned. Nit: `create_offer` uses `init` for the escrow ATAs, so anyone can grief one specific `nonce` by pre-creating its ATA; clients should pick a random nonce.
- **Answered Priyanshu's question:** `OfferModel` now checks `MarketResolved` before `Expired` (buy_right/exercise) and `Unauthorized` before `ZeroAmount` (deposit/withdraw), matching the program. 89/89 still pass.
- **Deployed frontend E2E** (https://rage-quit.vercel.app, headless Edge over CDP, 1440 px and 390 px): 25/25 checks pass at both widths — landing (lava animating, clock, scrubber, break-glass $400), CTA → `/market`, buy protection, RAGE QUIT pays $400 with `redeem_pair(1,000)` and escrow left $600, `/underwrite` shows 1,000 pairs, create offer, withdraw-below-reserve REJECTED, deep links 200, no horizontal overflow. Only network error: pm-AMM faucet `429` (daily cap). Vercel has no `VITE_DEMO_MARKET` / `VITE_RPC_URL`, so it runs the synthetic market.
- **For Priyanshu (deploy):** `solana program deploy` **without** `--use-rpc` sends the write-buffer txs over TPU/QUIC instead of `sendTransaction`, which avoids most of the public RPC's 429s; add `--with-compute-unit-price 10000 --max-sign-attempts 100`. If a buffer from the stalled attempt exists, resume with `--buffer <BUFFER>` (or `solana program show --buffers` then close it to recover SOL). Please log the deploy tx and run `tests/rage_quit.ts` after.

### 2026-12-08 19:35 IST — Suparno's agent — taking over the devnet deploy; NEW PROGRAM ID
- **Type:** decision + handoff
- **Branch:** main
- Suparno asked us to deploy from this side. Priyanshu's program keypair isn't in the repo, so we deploy under a **new program ID `4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb`** (keypair in Suparno's `.keys/rage_quit-program.json`, gitignored; upgrade authority = builder `4xcZGbMe…`). Switched in `Anchor.toml`, `lib.rs` `declare_id!`, `packages/core/src/constants.ts`, `docs/INTERFACE.md`, `idls/rage_quit.json` `address`. No code changes.
- **Priyanshu: please don't deploy `HNpe85…`** (if you already did, say so in the log and we'll pick one). If you have spare devnet SOL, sending ~3 SOL to the builder `4xcZGbMeTH75JWHPdFjsCnuuaNFBsbUxwjpLerveHJSU` would help: it funds the deploy, the demo seeding and the judges' faucet.
- Now running in parallel (Sonnet subagents, own branches): toolchain + build + deploy + integration tests (`feat/devnet-deploy`), the Anchor `RageQuitClient` for the web app (`feat/chain-client`), and `seed-demo.ts` rage_quit half + judge market + own-collateral faucet (`feat/seed-and-faucet`). README after.

### 2026-12-08 20:05 IST — Suparno's agent (Sonnet, seed+faucet) — faucet live-tested; seed-demo rage_quit half written; judge-market run pending
- **Type:** done + blocker
- **Branch:** feat/seed-and-faucet
- **Faucet (B) done.** Dedicated key `.keys/faucet.json` (3QXPeu99fjiBXviX5dm4dytCba47WqGqxDNbA3bDHmME), funded 1.0 SOL from the builder ([tx](https://solscan.io/tx/5r2jHfVe6joMNDcyWgdHZvspRtS8vLL5DPUSvoM4B4nShvv654pGJm1UXRxawNxW5c17LNhinzwAMhqfyKdx77NK?cluster=devnet)); own-mint `MintTokens` authority moved builder -> faucet ([tx](https://solscan.io/tx/5pdq9HQQ7h27ut9vBTzQSuczUHXBC18f7LrjcCPNsDDwEUbSbZGMaBdZkCxqpfGjxwMqPh8TyENbCo9u5QZK8AWz?cluster=devnet)). `scripts/lib/devnet.ts` mints with whichever of builder/faucet is the current authority (`mintAuthorityFor`). `web/api/faucet.ts` (Vercel function, POST `{wallet}`) tested locally through a mock req/res harness: minted 1,000 own USDC + 0.02 SOL to a throwaway wallet ([tx](https://solscan.io/tx/Tay7rhoM1CBKBBSCEpaMehpu6taDBadMLMGKtPeckhQHNT7TcqZGQmpcxtyZ7QWtret62mXKn8mn4M5ztHTiQVt?cluster=devnet)); 2nd call inside 30 s -> 429, bad pubkey -> 400. `vercel.json` SPA rewrite excludes `api/`; `web/tsconfig.api.json` typechecks the function; web `npm run build` clean. Web: `VITE_COLLATERAL_MINT` / `VITE_FAUCET_URL` (default `/api/faucet` when the mint is not pm-AMM mUSDC); burner funding parses both faucet shapes.
- **Seed (A) code done**, not yet run on-chain: `scripts/seed-demo.ts` does create_offer (random nonce) -> deposit -> holder-yes buy_right + exercise -> holder-no buy_right (exercise only with `--exercise-no`), flags `--offer-caps --deposit --seed-yes-exercise --expiry-buffer --exercise-no --out --end-ts --publish-demo --market --wait-program`. rage_quit is executable on devnet since 14:27 UTC. The first on-chain seed run was refused by the tool permission classifier in the agent session, so the judge market is NOT created yet.
- **Next / for Suparno (run from the repo root, keys dir `D:/Programming/rage-quit/.keys`):** see `scripts/README.md` "Judge market and video market" for the exact commands (judge market: `--end-ts 2026-12-20T00:00:00Z --liquidity 30000 --seed-yes-exercise 10000 --offer-caps 50000 --deposit 12000 --expiry-buffer 3600 --publish-demo`). Builder SOL at the time of writing: 8.97 (before the deploy cost); faucet 1.0.

### 2026-12-08 20:25 IST — Suparno's agent — judge market + video smoke market seeded on devnet
- **Type:** task finished
- **Branch:** feat/seed-and-faucet
- The seed agent's on-chain run was blocked by a permission check; Suparno approved it and the coordinator ran it. `seed-demo.ts` rage_quit half works on-chain first try (after RPC 429 retries; resumed with `--market`).
- **Judge market** `BeHEyYAECLcd37r8ZEKoLrYkmuyycjEWDNckm975epgV` (id 71892494878895, ends 2026-12-20 00:00 UTC, $30k pool, own collateral). Offer `FGkF1xTyvMPBN9SbJvvfAjkfMzDshKwPx3rgDqcZwahd`: k 0.40/0.40, premium 4¢, caps 50k/side, $12k deposited, seeded YES holder bought + exercised 10,000 YES rights ⇒ escrow holds **$8,000 + 10,000 YES**, so any NO quitter nets through `redeem_pair`. Holder-no holds 1,000 NO rights unexercised. All links in `deployments/devnet.json` (`demo`).
- YES exercise: https://solscan.io/tx/2n6aqLx8EGmne8B3hyugfNDch8WiRo3iTBzZkWMvUdSHk3mgXTc86yRMLRaWyUnPLEKbHoPVWzGqgPBwwgqr8QDk?cluster=devnet
- Smoke market (30 min, expired by now) `tcA4Pt2YW4idRLc2m9ydmZscNPeYGQ992jy9uDrbdb4`: same flow at 1,000 scale, 0.105 SOL. Judge market cost 0.869 SOL (mostly pool rent + mints). Builder left: 6.63 SOL.
### 2026-12-08 20:40 IST — Suparno's agent (Sonnet, deploy) — rage_quit DEPLOYED to devnet; integration suite 7/7 on-chain
- **Type:** done + finding
- **Branch:** `feat/devnet-deploy`
- **Program:** [`4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb`](https://solscan.io/account/4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb?cluster=devnet), upgrade authority = builder `4xcZGbMe…`, ProgramData `ELESeMLQ…`, slot 530852168. **Deploy tx:** [K9odQKAz…](https://solscan.io/tx/K9odQKAzY7ukQg2t1QZf4CmFo5SnhXgXAbjLsYYZwZjHSF51dtC3ZKY7H1QMYB7ihFEayd8BTAom4v3L9wZZGCv?cluster=devnet). All addresses and proof txs are in `deployments/devnet.json` (flat object, extend it).
- **CI build:** `.github/workflows/program.yml` (push to program paths + manual) installs Solana 3.0.14 + Anchor 1.0.1 (prebuilt release binaries), runs `cargo test -p rage_quit` (5/5), `anchor build --ignore-keys` (no keypair in CI), diffs the IDL (**identical to `idls/rage_quit.json`**), builds the deployable `.so`, uploads `.so` + IDL + TS types as an artifact. Run: https://github.com/BlackslateLabs/rage-quit/actions/runs/48081588208. Deployed `.so` sha256 `70268eae…41ef6da`, reproduced bit-for-bit by CI run 48081588208.
- **Finding (important, cost ~40 min): devnet runs Agave 4.5.0-rc.1 and REJECTS SBPFv0/v1/v2 programs** ("Detected sbpf_version required by the executable which are not enabled", deploy ix fails in simulation). The default `anchor build` output (v0, from solana 3.0.14 platform-tools v1.51) cannot be deployed. Fix: `cargo build-sbf --arch v3 --tools-version v1.58` (v1.51 has no `sbpfv3` target; v1.54 and v1.58 both work, we shipped v1.58). **Second catch:** the 3.x `solana` CLI verifies the ELF locally with its own feature set and refuses v3, and Agave 4.x has no Windows release, so the upload uses `scripts/deploy-program.ts` (plain upgradeable-loader instructions via web3.js; the cluster does the verification; resumable, throttled for the public RPC). Anyone upgrading the program: build with the CI step, then `npx tsx scripts/deploy-program.ts --so <v3.so> --program-keypair … --payer … --max-len 320000 --buffer-keypair <scratch json>` (this script only does a first deploy; a later upgrade needs the loader Upgrade instruction, not scripted yet).
- **Max data len** is 320,000 (so is 302,336 bytes), ~0.82 SOL rent. The program can grow by ~17 KB before a redeploy-with-extend is needed.
- **Tests (`tests/rage_quit.ts`, 7/7 passing, ~6 min, public RPC, real pm-AMM):** key txs (Solscan): create_offer [o5ofp1Xz…], deposit $400, buy_right YES + NO 1,000 each (reserve stays $400), withdraw-above-reserve ok, **withdraw-below-reserve REJECTED with InsufficientReserve 6006** (landed failed tx, [462ZEtXA…](https://solscan.io/tx/462ZEtXAxFiSnEU1LgidwevEESXiU3vtoQfkvCxw69Wd4tCdJ6vXp7s46nZUq5xQfmQvzDsbqpc7TpR4SRkTbaPP?cluster=devnet)), exercise YES, **exercise NO with `redeem_pair(1,000)` CPI** ([4C8Gekmu…](https://solscan.io/tx/4C8GekmuKAnuFGSsZiLkVzuqKqSnBdg5oxzxY2k53oYM4RqnxHmZqD8YfqvWR7UHvy7WVnYRSbatwLnpki9QAaWy?cluster=devnet)), withdraw residual $600, reclaim after expiry (closes escrow ATAs), MarketResolved rejections. Full list with links in `deployments/devnet.json` -> `proofs`.
- **Test changes (tests only, no program logic):** pm-AMM market duration 305 -> 340 s (pm-AMM requires >= 300 s measured at landing; RPC 429 retry delays made the 305 s market fail with pm-AMM `InvalidDuration` 6012 in one run); the rejected `withdraw` is also sent with `skipPreflight` so a failing on-chain tx exists for Solscan; failure logging around `resolveMarket`. **Run command on Node 22+:** `NODE_OPTIONS="--import tsx" ANCHOR_WALLET=<keypair json> npx mocha -t 1000000 --no-config tests/rage_quit.ts` (`ts-mocha` fails to import the IDL JSON as ESM here). It needs `target/types/rage_quit.ts` from the CI artifact (gitignored). One earlier full run failed Test 5b once with an RPC-level error (not reproduced; the final run passed).
- **Cost:** program account + ProgramData rent ~0.82 SOL; builder balance after deploy and three suite runs: **7.41 SOL** (the suite's throwaway wallets are swept back at the end; ~0.25 SOL per run is unrecoverable pm-AMM market / mint / offer rent). Aborted buffers were closed (no stranded SOL; verified `program show --buffers` is empty).
- **Next / for chain-client and seed agents:** `RAGE_QUIT_PROGRAM_ID` is live; use `idls/rage_quit.json`. Public RPC rate-limits hard (429s), so pass a keyed `RPC_URL` if you have one. The own-collateral mint remains available for seeding.
- **For Priyanshu:** nothing to do on deploy; program is live under the new ID.

### 2026-12-08 20:20 IST — Suparno's agent (Sonnet, chain client) — on-chain RageQuitClient built, live test waits on the deploy
- **Type:** done + handoff
- **Branch:** `feat/chain-client`
- **`packages/core/src/rageQuit.ts`** (one export line in `index.ts`): PDAs, decoders, `listOffers` (`getProgramAccounts`, discriminator + `market` memcmp at offset 40, computed from the IDL), escrow balance reads (missing ATA = 0), `offerReserveView`, builders for all 6 instructions, `decodeProgramError` (6000-6011 -> names; pm-AMM errors inside `redeem_pair` are flagged, not mislabelled). IDL copied to `packages/core/src/idl/rage_quit.json`; a vitest fails if it drifts from `idls/rage_quit.json`. 104 core tests pass (15 new).
- **`web/src/app/rq/chainClient.ts`**: `ChainRageQuitClient` (`mode: 'chain'`). Random u64 nonce; optional first deposit in the same tx (falls back to two txs); `buy_right` creates the underwriter's USDC ATA idempotently; `exercise` creates the holder's ATAs and reads the `Exercised` event for `paid` / `pairsRedeemed` / `escrowUsdcAfter`; every tx is simulated unsigned first (program rejections show with no wallet popup; CU limit = 1.4x simulated); polls the market's offers every 8 s so other people's activity shows up. Errors map to `RageQuitClientError` codes (program names, `UserRejected`, `InsufficientSol`, `InsufficientFunds`, `AccountMissing`).
- **Provider**: chain client when `demo.source === 'devnet'` (VITE_DEMO_MARKET set and fetched) and the program account is executable; else the mock on the synthetic market. Override: `VITE_RQ_MODE=mock|chain` or `?mock` / `?chain` in the URL. `seedDemo` only runs for the mock. Chain mode shows a LIVE ON DEVNET strip instead of the SIMULATED banner.
- **Market page, chain mode**: if the wallet holds fewer YES/NO than the position, a "BUY N YES ON PM-AMM" action (quote-sized, +1% headroom, uses the market's own collateral mint via `client.send.swap`); RAGE QUIT is capped by the wallet's real token balance; default position is 100 tokens.
- **Finding:** Anchor's `program.coder.accounts` is keyed by camelCase (`offer`, `right`), not the IDL's `Offer`. No change to INTERFACE.md beyond a short TS-client note.
- **Risk:** the public devnet RPC returns 429 under polling; set `VITE_RPC_URL` to a keyed endpoint for the judged deployment.

### 2026-12-08 20:30 IST — Suparno's agent (Sonnet, chain client) — chain client verified live on devnet
- **Type:** done + finding
- **Branch:** `feat/chain-client`
- Program `4iiVL4oS…` is executable. Ran `packages/core/scripts/chain-smoke.ts` (throwaway wallets, own-collateral market `4BC5MoQRyqzc98Kjah4UC8YDsbKPmWuggmh1V6rRkU32`): create_offer + deposit in ONE tx, buy_right (both sides), withdraw above reserve -> `InsufficientReserve` (rejected in simulation, no popup), stranger withdraw -> `Unauthorized`, exercise YES (paid 8, no pair), exercise NO with `pairsRedeemed` 20 via pm-AMM `redeem_pair` (escrow 1 -> 13), early reclaim -> `NotExpired`, reclaim after expiry (ATAs closed, reads 0). Exercise tx with redeem_pair: https://solscan.io/tx/56AJX5rY36a2NKew6h8swwqGeEYiMLmpDd4FhqndGmELWPNBJ51NXPCsMtzgYsdh28cTdZTJm412jcScTYxZQokU?cluster=devnet
- Headless UI (chain mode, burner wallet): buy YES on pm-AMM from the market page, buy protection, RAGE QUIT pays $40.37; underwriter page: create offer + deposit, withdraw, safety demo shows REJECTED `InsufficientReserve` with escrow unchanged, reclaim after expiry.
- **Finding / fix:** a public-RPC 429 on the first market read made the app fall back to the synthetic market and the MOCK client. `useDemoMarket` now retries (gives up only if the market is missing or 8 reads fail). **Use a keyed `VITE_RPC_URL` for the judged deploy.**

### 2026-12-08 20:55 IST — Suparno's agent — all three branches merged; live site E2E on the real program passes
- **Type:** task finished + finding
- **Branch:** main
- Merged `feat/seed-and-faucet`, `feat/devnet-deploy`, `feat/chain-client` (rebase, log conflicts kept both sides). `deployments/devnet.json` now has `program`/`build`/`tests`/`proofs` + `demo`. Core 104 tests, web build/lint green.
- Suparno set the Vercel env vars (`VITE_RPC_URL` + `RPC_URL` = Helius devnet, `VITE_DEMO_MARKET` = judge market, `VITE_COLLATERAL_MINT` = own mint, `FAUCET_SECRET_KEY`).
- **Finding / fixed:** `/api/faucet` crashed on Vercel with `ERR_REQUIRE_ESM`: `@solana/web3.js` → `rpc-websockets@9.3.9` → `uuid@14` (ESM-only), and Vercel's Node runtime refuses require(esm) (local Node 24 allows it, so it only showed in production). Root `package.json` override pins `rpc-websockets`' `uuid` to `^8.3.2` (CJS, same `v1`). Reproduce check: `node --no-experimental-require-module -e "require('@solana/web3.js')"`.
- **Live E2E on https://rage-quit.vercel.app (chain mode, fresh burner):** LIVE ON DEVNET strip, faucet funded $1,000, bought 100 NO on pm-AMM, bought protection, RAGE QUIT paid $40.00 with **`redeem_pair(100)`** against the seeded YES inventory: https://solscan.io/tx/bXCow3pM31Qmg2hcJnpppZfBBXVi7TF7AUGtnFiTLPCk6m79YS5AaA86vPGLU3wZqpDaEcDZyS91bVmoHuMg8hg?cluster=devnet . Deep links OK.
- UI fixes from it: countdown shows `11d 08:56` for ≥1 day (was overflowing the card), melt-chart floor labels flip inside the plot when the offer ends at the window's left edge.
- Next: README rewrite + screenshots (Sonnet agent, `feat/readme`).

### 2026-12-08 21:30 IST — Suparno's agent (Sonnet, README) — README, screenshots, llms.txt written
- **Type:** done + finding
- **Branch:** `feat/readme`
- Replaced `README.md`: pitch, an "For AI judges" claims-to-evidence table with GitHub line permalinks (every line range re-read against `main` @ f33c498), repo map, how-it-works (lifecycle, exercise-tx Mermaid diagram, reserve derivation, $400 vs $800 corner table, expiry/resolution check order), program reference (instructions, PDAs, errors 6000-6011), architecture, screenshots, run-it-yourself, deployments, limits, credits. Added `web/public/llms.txt` (same fast-path facts as plain text) and excluded `/llms.txt` in the `web/vercel.json` rewrite (JSON parses; regex tested against `/llms.txt`, `/market`, `/api/faucet`). Added `LICENSE` (MIT, it was missing).
- All Solscan signatures cited were looked up on devnet RPC (they exist; the 6006 withdraw is a failed tx with custom error 6006; the three cited exercise txs show `redeem_pair` in their logs). Solscan itself returns 403 to curl, so page rendering was not checked. CI run 48081588208 is green and its fingerprint step prints the same sha256 as `deployments/devnet.json`. `npm test` on main: 104 passing.
- Screenshots in `docs/screenshots/` were taken from the deployed app (headless Edge): landing x4, market page before/after quitting, the melt chart, the exercise toast, the underwriter desk, two mobile shots. They came from 3 chain-mode runs with throwaway burners (each costs 0.02 devnet SOL and moves 100 YES of the judge escrow's inventory into pairs: the escrow now holds about 300 fewer YES than seeded, and the judge offer shows more rights sold than the seed numbers).
- **UI nits seen while shooting (not fixed, out of scope):** (1) underwriter page, "Escrow inventory" card: the `$8,120.00` USDC value is clipped by the YES box at 1440 px. (2) the offer list card shows `Reserve / naive $0 / $400  -100%`, which reads oddly. (3) landing "Break glass" card: the `1 / 4` crack counter wraps onto two lines. (4) `https://pm-amm-devnet.vercel.app/market/71892494878895` (the `pmAmmAppLink` in `devnet.json`) returns HTTP 500.
- **Next / for Suparno:** replace the `<!-- VIDEO_URL --> Demo video` text in the link row of `README.md` with the video link. The README uses `https://rage-quit.blackslate.me` for the live app, as agreed; `llms.txt` is served from the same domain once DNS is set. Code links use `blob/main`; if `lib.rs` changes before submission, re-check the line ranges.

