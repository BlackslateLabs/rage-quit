# scripts/

Devnet scripts. Run from the repo root with `npx tsx scripts/<name>.ts` (after `npm ci`).
Typecheck: `npx tsc -p scripts`.

**CJS note.** `@anchor-lang/core` is CJS and `@pm-amm/sdk`'s ESM build breaks under raw Node ESM. The root `package.json` has no `"type": "module"`, so tsx loads these files as CJS and picks the SDK's `require` build (`dist/index.cjs`). Do not add `"type": "module"` at the root.

## Keys and env

| Var | Default | Meaning |
|---|---|---|
| `RQ_KEYS_DIR` | `<repo root>/.keys/` | where JSON keypairs and `demo-latest.json` / `gate0-latest.json` live. Gitignored. **Never commit anything in here.** Point it outside a worktree (e.g. `D:/Programming/rage-quit/.keys`) so wallets persist and every worktree shares them. |
| `RPC_URL` | `https://api.devnet.solana.com` | devnet RPC override |
| `RQ_COLLATERAL` | unset (= devnet mUSDC) | `own` = use our own 6-dp mock-USDC mint (`own-collateral-mint.json`, builder is mint authority). Funding then mints collateral and moves SOL from the builder, so the pm-AMM faucet is not needed. pm-AMM accepts any SPL collateral. |

Wallet files (`<name>.json`, created on first use): `builder` (market authority; needed later to resolve), `holder-yes`, `holder-no`, `underwriter`, `own-collateral-mint`, `faucet`.

**Own-collateral mint authority.** `4uNC7TBr...` (own mock USDC) was created with the builder as mint authority. `setup-faucet.ts` moved `MintTokens` to the dedicated `faucet` key (so the web faucet's secret in Vercel is not the builder / upgrade-authority key). `lib/devnet.ts` (`mintAuthorityFor`) mints with whichever of builder/faucet is the current authority.

## Funding (read this first)

- The public devnet airdrop RPC is **closed** (HTTP 410). SOL comes from the pm-AMM faucet (also drips SOL) or from <https://faucet.solana.com> (GitHub login) .
- The pm-AMM faucet (`POST https://pm-amm-devnet.vercel.app/api/faucet`) has a **global daily cap** besides the 1 claim/hour/wallet limit. On 8 Dec it answered `429 "The faucet hit its daily cap, try again in 7 h"` with a `Retry-After` header. The helpers report that and carry on; they never retry in a loop.
- Cheapest unblock: send ~3 devnet SOL to the builder's pubkey from faucet.solana.com and run with `RQ_COLLATERAL=own`; the builder then funds the other wallets with SOL and mints collateral.

## Scripts

| Script | What |
|---|---|
| `lib/devnet.ts` | shared helpers: connection, `loadOrCreateKeypair`, `faucet`, `fundWallet`, `pmAmmClientFor`, balances (SOL/collateral/YES/NO), market state (`L_eff`, price), tx/explorer links, argv parser |
| `lib/ammQuote.ts` | self-contained pm-AMM quotes: `quoteSell` (closed form, fee-aware), `quoteBuy`, `costToBuy` |
| `gate0.ts` | builder -> funding -> `createMarket` (900 s, $50) -> swap `usdcToYes` + `usdcToNo` (raw units) -> `redeemPair(min(yes,no))` with before/after proof that 1 YES + 1 NO = 1 USDC, no fee -> sells the leftover side and compares with `quoteSell` -> `fetchAllMarkets(443)` census. Writes `gate0-latest.json`. |
| `slippage-probe.ts` | read-only, no funds needed. Sell 100/500/1000 YES now vs 60 s before expiry on the deepest real devnet markets and on synthetic demo-like pools (`L_eff = L0*sqrt(T-t)`), plus a demo-size feasibility table (`--sizing` for only that, `--market <pda>` for one market). |
| `seed-demo.ts` | The whole demo seed. Builder creates the pm-AMM market, `holder-yes` / `holder-no` swap into YES / NO sized from the live pool, `underwriter` `create_offer` (random nonce, k 0.40/0.40, premium 4c) + `deposit`, `holder-yes` `buy_right` + `exercise` (escrow now holds YES inventory), `holder-no` `buy_right` (NOT exercised unless `--exercise-no`). Uses Anchor + `idls/rage_quit.json`. Prints every address + Solscan link; writes `demo-latest.json` (or `--out`). Flags: `--duration <s>` / `--end-ts <unix|ISO>`, `--liquidity <usdc>`, `--rights <n>` (NO rights + default caps), `--seed-yes-exercise <n>`, `--offer-caps <n>`, `--deposit <usdc>`, `--expiry-buffer <s>`, `--exercise-no`, `--name`, `--out <file>`, `--publish-demo` (writes `deployments/devnet.json` under `demo`), `--market <pda>` (reuse a market), `--wait-program` (poll until rage_quit is deployed). |
| `setup-faucet.ts` | One-off: create `faucet.json`, fund it with SOL from the builder (`--sol`, default 1.0), move the own-mint `MintTokens` authority builder -> faucet. Idempotent. |
| `resolve-market.ts` | `<marketPda> yes\|no [--signer builder] [--wait]`. Authority signs `resolveMarket`; refuses before `endTs` unless `--wait`. |

## Typical runs

```bash
export RQ_KEYS_DIR=D:/Programming/rage-quit/.keys
npx tsx scripts/slippage-probe.ts            # no funds needed
npx tsx scripts/gate0.ts                     # needs SOL + (mUSDC or RQ_COLLATERAL=own)
RQ_COLLATERAL=own npx tsx scripts/seed-demo.ts --duration 3600 --liquidity 500 --rights 1000
npx tsx scripts/resolve-market.ts <marketPda> yes --wait
```

## Judge market and video market

```bash
export RQ_KEYS_DIR=D:/Programming/rage-quit/.keys RQ_COLLATERAL=own

# Judge market: long-lived (end 20 Dec 2026 00:00 UTC), deep pool, big caps, YES inventory seeded in the escrow.
npx tsx scripts/seed-demo.ts --end-ts 2026-12-20T00:00:00Z --liquidity 30000 --rights 1000 \
  --seed-yes-exercise 10000 --offer-caps 50000 --deposit 12000 --expiry-buffer 3600 \
  --name "Will SOL close above \$150 on 20 Dec 2026?" --out .keys/judge-latest.json --publish-demo

# Video market: fresh 30-minute market for screen recording (the default run: NO rights bought, not exercised).
npx tsx scripts/seed-demo.ts --duration 1800 --out .keys/video-latest.json
```

Point the local app at a market (the judge-market env also makes the app use our mock USDC and our faucet):

```bash
cd web && VITE_DEMO_MARKET=<market pda> VITE_COLLATERAL_MINT=4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE npm run dev
```

Reserve walk-through for the seed (k 0.40/0.40): YES rights are bought and exercised **before** any NO rights exist, otherwise the 4-corner reserve would be the naive $0.4 x (YES+NO). After the YES exercise the escrow holds N YES, so up to N NO rights need no extra cash and a NO quitter nets through `redeem_pair`.

## Faucet (web/api/faucet.ts)

Vercel function: `POST /api/faucet {"wallet": "<pubkey>"}` mints 1,000 own mock USDC to the wallet's ATA (idempotent create) and drips 0.02 SOL if the wallet has < 0.01 SOL and the faucet still has >= 0.1 SOL. Refuses wallets already holding >= 2,000. Env (server only): `FAUCET_SECRET_KEY` (base58 or JSON array of `faucet.json`), `RPC_URL`, `COLLATERAL_MINT` (default `4uNC7TBr...`), optional `FAUCET_USDC`, `FAUCET_SOL`. Web build env: `VITE_COLLATERAL_MINT`, `VITE_FAUCET_URL` (defaults to `/api/faucet` when the mint is not the pm-AMM mUSDC). Top up the faucet's SOL with `setup-faucet.ts --sol <target>`.
