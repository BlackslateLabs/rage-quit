# Program ↔ client interface (contract)

This file is the contract between the Rust program (`programs/rage_quit`, owner: Priyanshu) and the TypeScript side (`packages/core`, scripts, app). The TS side builds against this **before** the IDL exists. **If you change anything here, change this file in the same commit and log it in [PROGRESS-LOG.md](PROGRESS-LOG.md).**

Behaviour and checks are in [SPEC.md](SPEC.md) §2–3. This file only pins names, order, encodings and accounts.

## IDs and constants

| | |
|---|---|
| `rage_quit` program ID | `4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb`, **deployed on devnet** (SBPFv3 build, see `deployments/devnet.json`; [program](https://solscan.io/account/4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb?cluster=devnet), [deploy tx](https://solscan.io/tx/K9odQKAzY7ukQg2t1QZf4CmFo5SnhXgXAbjLsYYZwZjHSF51dtC3ZKY7H1QMYB7ihFEayd8BTAom4v3L9wZZGCv?cluster=devnet)) |
| pm-AMM program | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Devnet mUSDC | `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (6 dp) |
| `STRIKE_SCALE` | `1_000_000` (strikes/premiums are micro-USDC per whole token) |
| Token program | classic SPL Token for everything |
| IDL | committed at `idls/rage_quit.json` after each program change (copy of `target/idl/rage_quit.json`) |

## Encodings

- `Side`: Borsh enum, `Yes = 0`, `No = 1`. In TS (Anchor): `{ yes: {} }` / `{ no: {} }`.
- All token amounts are **raw u64, 6 dp**. `1_000 * 1_000_000` = 1,000 tokens.
- `expiry_ts`: i64 unix seconds, `now < expiry_ts ≤ market.end_ts`.

## PDAs

| Account | Seeds |
|---|---|
| Offer | `["offer", market, underwriter, nonce.to_le_bytes() /* u64 LE */]` |
| Right | `["right", offer, holder]` |
| escrow_usdc / escrow_yes / escrow_no | Associated token accounts with **owner = Offer PDA** (`allowOwnerOffCurve = true`), mints = `collateral_mint` / `yes_mint` / `no_mint` |
| pm-AMM YES / NO mint, vault | read from the Market account (`market.yes_mint`, `market.no_mint`, `market.vault`) |

## Accounts (field order = Borsh layout)

`Offer`: `underwriter, market, collateral_mint, yes_mint, no_mint: Pubkey; k_yes, k_no, premium_yes, premium_no, cap_yes, cap_no, sold_yes, sold_no, out_yes, out_no, pairs_redeemed: u64; expiry_ts: i64; nonce: u64; bump: u8`

`Right`: `offer, holder: Pubkey; yes_amount, no_amount: u64; bump: u8`

Source of truth: `programs/rage_quit/src/state.rs`.

## Instructions

Account names are snake_case in Rust and camelCase in the TS client. Order shown is the intended order in the `#[derive(Accounts)]` struct.

### `create_offer(nonce: u64, k_yes: u64, k_no: u64, premium_yes: u64, premium_no: u64, cap_yes: u64, cap_no: u64, expiry_ts: i64)`
| account | flags |
|---|---|
| underwriter | signer, mut (payer) |
| market | pm-AMM Market (owner == pm-AMM ID), read-only |
| collateral_mint, yes_mint, no_mint | must equal the Market's |
| offer | init, PDA |
| escrow_usdc, escrow_yes, escrow_no | init ATAs owned by offer |
| token_program, associated_token_program, system_program | |

### `deposit(amount: u64)`
`underwriter` (signer), `offer`, `underwriter_usdc` (mut), `escrow_usdc` (mut), `token_program`

### `withdraw(amount: u64)`
`underwriter` (signer, == offer.underwriter), `offer`, `escrow_usdc` (mut), `escrow_yes`, `escrow_no` (read for inventory), `underwriter_usdc` (mut), `token_program`

### `buy_right(side: Side, amount: u64)`
| account | flags |
|---|---|
| buyer | signer, mut (payer for Right init) |
| offer | mut |
| market | read (resolved check) |
| right | init_if_needed, PDA `["right", offer, buyer]` |
| buyer_usdc | mut, pays `ceil(amount × premium_side / 1e6)` |
| underwriter_usdc | mut, ATA(offer.underwriter, collateral_mint), receives premium (must already exist) |
| escrow_usdc, escrow_yes, escrow_no | read (invariant) |
| token_program, system_program | |

### `exercise(side: Side, amount: u64)`: the RAGE QUIT button
| account | flags |
|---|---|
| holder | signer |
| offer | mut (also the `redeem_pair` signer via `invoke_signed`) |
| right | mut, has_one offer + holder |
| market | pm-AMM Market |
| collateral_mint | |
| yes_mint, no_mint | mut (burned by redeem_pair) |
| market_vault | mut (== market.vault) |
| holder_token | mut, holder's YES ATA if side = Yes, NO ATA if side = No (mint checked against side) |
| holder_usdc | mut, receives `floor(amount × k_side / 1e6)` |
| escrow_usdc, escrow_yes, escrow_no | mut |
| pm_amm_program | address == pm-AMM ID |
| token_program | |

Order inside: (a) holder_token → escrow_side, (b) reload, `p = min(escrow_yes, escrow_no)`, if `p > 0` CPI `redeem_pair(p)`, (c) pay holder, (d) update state, emit `Exercised`, assert invariant.

### `reclaim()`
`underwriter` (signer, mut), `offer`, `escrow_usdc`, `escrow_yes`, `escrow_no` (mut), `underwriter_usdc`, `underwriter_yes`, `underwriter_no` (mut, client creates the ATAs idempotently first), `token_program`. Only when `now ≥ expiry_ts`. Transfers any remaining balances to the underwriter and closes empty escrow ATAs (`close_account`, rent refunded to `underwriter`); chain readers should treat missing escrow ATAs as `0`.

## Event

`Exercised { offer: Pubkey, holder: Pubkey, side: Side, amount: u64, paid: u64, pairs_redeemed: u64, escrow_usdc_after: u64 }`

## Errors (code = 6000 + index, append only)

| code | name |
|---|---|
| 6000 | StrikesExceedOne |
| 6001 | Expired |
| 6002 | MarketResolved |
| 6003 | NotExpired |
| 6004 | CapExceeded |
| 6005 | InsufficientRight |
| 6006 | InsufficientReserve |
| 6007 | WrongMarket |
| 6008 | Unauthorized |
| 6009 | MathOverflow |
| 6010 | InvalidExpiry: `create_offer` with `expiry_ts <= now` or `expiry_ts > market.end_ts` |
| 6011 | ZeroAmount: `deposit` / `withdraw` / `buy_right` / `exercise` with `amount == 0` |

Edge cases (pinned so Rust and `packages/core/src/offerModel.ts` agree):
- `withdraw(amount > escrow_usdc)`: before expiry → `InsufficientReserve`; after expiry → `MathOverflow` (checked sub).
- `MarketResolved` vs `Expired` in `buy_right` / `exercise`: the program checks `!market.resolved` before `now < offer.expiry_ts` (because pm-AMM only resolves after `end_ts >= expiry_ts`, otherwise `MarketResolved` would be unreachable on-chain).
- Unsolicited token/USDC donations to the escrow ATAs are allowed: they only help the invariant, and the `min(...)` term stays correct even if both inventories are non-zero.
- Reserve uses ceil, payout floor: over-reserves by at most 2 raw units, intentional.

## Reserve math

`required_reserve(out_yes, out_no, inv_yes, inv_no, k_yes, k_no)`: 4-corner max (SPEC §2), ceil on reserve, floor on payout, u128 intermediates. Rust: `programs/rage_quit/src/reserve.rs`. TS mirror: `packages/core/src/reserve.ts`. Both must pass `test-vectors/reserve.json`.

## TS client

`packages/core/src/rageQuit.ts` (exported from `@rage-quit/core`) is the framework-free client: PDA helpers, `decodeOffer`, `listOffers(connection, program, market)` (`getProgramAccounts` with the Offer discriminator at offset 0 and `market` at offset 40), escrow balance reads (missing ATA = 0), `offerReserveView` (same 4-corner math as the program), one builder per instruction with the exact account order above (`accountsStrict`), and `decodeProgramError` (6000-6011 to `RageQuitErrorCode`; a custom error from another program, e.g. pm-AMM inside `redeem_pair`, is flagged `otherProgram` and never mapped). `packages/core/src/idl/rage_quit.json` is a copy of `idls/rage_quit.json`; a vitest fails if they drift, so update both together. Anchor's coder names accounts in camelCase (`offer`, `right`). The web app's `ChainRageQuitClient` (`web/src/app/rq/chainClient.ts`) implements the UI's `RageQuitClient` on top of it.
