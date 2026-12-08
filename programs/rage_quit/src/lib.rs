#![allow(unexpected_cfgs)]
#![allow(clippy::too_many_arguments)]

//! # Rage Quit
//!
//! Guaranteed, cash-backed exit rights for pm-AMM prediction-market positions.
//! Underwriters escrow USDC per Offer and sell exit rights on YES and/or NO.
//! On exercise the escrow takes the holder's tokens, nets any YES+NO pairs back
//! into USDC via pm-AMM `redeem_pair` (CPI, Offer PDA signs), then pays the strike.
//!
//! Spec: docs/SPEC.md. Program <-> client contract: docs/INTERFACE.md.
//!
//! SKELETON written without a Rust toolchain (not yet compiled). State, errors,
//! events and the reserve math are pinned by docs/INTERFACE.md; instruction
//! handlers are TODO (owner: Priyanshu, see docs/PROGRESS-LOG.md).

pub mod constants;
pub mod errors;
pub mod reserve;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use errors::*;
pub use state::*;

// PLACEHOLDER: replace with `anchor keys sync` after the first build.
declare_id!("DkdUornK5uXNMPPeBeSzWjqaaRBPv86HasY6FgBPQDHC");

#[program]
pub mod rage_quit {
    #[allow(unused_imports)]
    use super::*;

    // TODO(priyanshu): create_offer, deposit, withdraw, buy_right, exercise, reclaim.
    // Exact args/accounts in docs/INTERFACE.md; behaviour in docs/SPEC.md §3.
}
