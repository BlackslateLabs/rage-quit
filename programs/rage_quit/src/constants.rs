use anchor_lang::prelude::*;

/// pm-AMM program (same ID on devnet and mainnet). Hard-checked on every CPI
/// and as the owner of every Market account we read.
pub const PM_AMM_ID: Pubkey = pubkey!("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

/// Strikes and premiums are micro-USDC per whole token: 1_000_000 = $1.00.
pub const STRIKE_SCALE: u64 = 1_000_000;

pub const OFFER_SEED: &[u8] = b"offer";
pub const RIGHT_SEED: &[u8] = b"right";
