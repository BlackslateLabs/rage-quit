# Rage Quit

Guaranteed, cash-backed exit prices for pm-AMM prediction-market positions on Solana devnet. Underwriters escrow USDC and sell exit rights; when both sides quit, the escrow nets YES + NO into $1 through pm-AMM's `redeem_pair` in the same transaction, so it needs half the collateral.

Hackathon build: submit by 02:00 IST, Wed 9 Dec 2026.

## Read first

1. **[docs/PROGRESS-LOG.md](docs/PROGRESS-LOG.md)**: the shared log between the two people (and their agents) building this. Read the newest entries and the status board before starting any work: `git fetch --all` and check the log on other branches too.
2. **[docs/SPEC.md](docs/SPEC.md)**: the full build spec (math, program accounts and instructions, security checklist, tests, frontend screens, demo and timeline). It's the source of truth for what to build.

3. **[docs/INTERFACE.md](docs/INTERFACE.md)**: the program ↔ client contract (PDAs, account order, ix args, errors). Change it in the same commit as any program interface change.

## Layout

| Path | What |
|---|---|
| `programs/rage_quit/` | Anchor program (Rust). `reserve.rs` = pure reserve math |
| `idls/pm_amm.json` | upstream pm-AMM IDL (for `declare_program!`); `idls/rage_quit.json` = our IDL, committed after each program change |
| `tests/` | Anchor integration tests (local validator clones pm-AMM from devnet) |
| `packages/core/` | `@rage-quit/core`: shared TS (reserve math mirror, pm-AMM quotes, program client). Vitest |
| `scripts/` | devnet scripts run with `npx tsx scripts/<name>.ts` (gate0, seed-demo) |
| `web/` | Vite + React + Tailwind frontend (pure client-side SPA) |
| `test-vectors/` | JSON vectors both Rust and TS reserve math must pass |

Commands: `npm install` (root, npm workspaces), `npm test` (core), `npm run dev` (web), `anchor build` / `anchor test` (program). Toolchain for the program: Anchor 1.0.1, Solana 3.0.14 (same as upstream).

Devnet keypairs live in `.keys/` (gitignored). Never commit a keypair.

## Logging rule

Every finding, decision, task started or finished, blocker, and handoff gets an entry in [docs/PROGRESS-LOG.md](docs/PROGRESS-LOG.md), in the format described at the top of that file. Append at the bottom; keep the status board current. Commit the entry along with the work it describes.

## Non-negotiables from the spec

- `k_yes + k_no ≤ 1_000_000`, checked in `create_offer`.
- Invariant `escrow_usdc ≥ required` at the end of every mutating instruction. `required` is the 4-corner max in SPEC §2; use u128 checked math, ceil for the reserve and floor for payouts.
- In `exercise`: take the tokens, then `redeem_pair`, **then** pay. Reject after expiry and after resolution.
- Hard-check the pm-AMM program ID `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`; the Offer PDA owns all three escrow ATAs.
