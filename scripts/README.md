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

Wallet files (`<name>.json`, created on first use): `builder` (market authority; needed later to resolve), `holder-yes`, `holder-no`, `underwriter`, `own-collateral-mint`.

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
| `seed-demo.ts` | `--duration <s> --liquidity <usdc> --rights <tokens/side> --name <str> [--strike N --price-bps N]`. Builder creates the market, `holder-yes` / `holder-no` swap into YES / NO sized from the live pool, `underwriter` is funded. Prints every address + link and writes `demo-latest.json` (market PDA/id, endTs, mints, wallet pubkeys, signatures). The `rage_quit` half (create_offer, deposit, buy_right) is **TODO**: marked functions with the intended args from `docs/INTERFACE.md`, blocked on the IDL. |
| `resolve-market.ts` | `<marketPda> yes\|no [--signer builder] [--wait]`. Authority signs `resolveMarket`; refuses before `endTs` unless `--wait`. |

## Typical runs

```bash
export RQ_KEYS_DIR=D:/Programming/rage-quit/.keys
npx tsx scripts/slippage-probe.ts            # no funds needed
npx tsx scripts/gate0.ts                     # needs SOL + (mUSDC or RQ_COLLATERAL=own)
RQ_COLLATERAL=own npx tsx scripts/seed-demo.ts --duration 3600 --liquidity 500 --rights 1000
npx tsx scripts/resolve-market.ts <marketPda> yes --wait
```
