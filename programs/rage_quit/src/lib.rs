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

pub mod constants;
pub mod errors;
pub mod reserve;
pub mod state;

use anchor_lang::prelude::*;
use anchor_spl::{
    associated_token::AssociatedToken,
    token::{Mint, Token, TokenAccount},
};

pub use constants::*;
pub use errors::*;
pub use state::*;

declare_id!("HNpe85hEbUXZ94XtWUcsAQFTrDkjQ7tvZSGdN44qDpgM");

declare_program!(pm_amm);

#[program]
pub mod rage_quit {
    use super::*;

    pub fn create_offer(
        ctx: Context<CreateOffer>,
        nonce: u64,
        k_yes: u64,
        k_no: u64,
        premium_yes: u64,
        premium_no: u64,
        cap_yes: u64,
        cap_no: u64,
        expiry_ts: i64,
    ) -> Result<()> {
        let _ = (
            ctx,
            nonce,
            k_yes,
            k_no,
            premium_yes,
            premium_no,
            cap_yes,
            cap_no,
            expiry_ts,
        );
        todo!()
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        let _ = (ctx, amount);
        todo!()
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        let _ = (ctx, amount);
        todo!()
    }

    pub fn buy_right(ctx: Context<BuyRight>, side: Side, amount: u64) -> Result<()> {
        let _ = (ctx, side, amount);
        todo!()
    }

    pub fn exercise(ctx: Context<Exercise>, side: Side, amount: u64) -> Result<()> {
        let _ = (ctx, side, amount);
        todo!()
    }

    pub fn reclaim(ctx: Context<Reclaim>) -> Result<()> {
        let _ = ctx;
        todo!()
    }
}

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct CreateOffer<'info> {
    #[account(mut)]
    pub underwriter: Signer<'info>,

    /// CHECK: Owner checked against PM_AMM_ID and deserialized in handler.
    #[account(owner = PM_AMM_ID @ RageQuitError::WrongMarket)]
    pub market: UncheckedAccount<'info>,

    pub collateral_mint: Account<'info, Mint>,
    pub yes_mint: Account<'info, Mint>,
    pub no_mint: Account<'info, Mint>,

    #[account(
        init,
        payer = underwriter,
        space = 8 + Offer::INIT_SPACE,
        seeds = [OFFER_SEED, market.key().as_ref(), underwriter.key().as_ref(), &nonce.to_le_bytes()],
        bump
    )]
    pub offer: Box<Account<'info, Offer>>,

    #[account(
        init,
        payer = underwriter,
        associated_token::mint = collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = underwriter,
        associated_token::mint = yes_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        init,
        payer = underwriter,
        associated_token::mint = no_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Deposit<'info> {
    pub underwriter: Signer<'info>,

    #[account(has_one = underwriter @ RageQuitError::Unauthorized)]
    pub offer: Account<'info, Offer>,

    #[account(
        mut,
        token::mint = offer.collateral_mint,
        token::authority = underwriter,
        token::token_program = token_program
    )]
    pub underwriter_usdc: Account<'info, TokenAccount>,

    #[account(
        mut,
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Withdraw<'info> {
    pub underwriter: Signer<'info>,

    #[account(has_one = underwriter @ RageQuitError::Unauthorized)]
    pub offer: Account<'info, Offer>,

    #[account(
        mut,
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Account<'info, TokenAccount>,

    #[account(
        associated_token::mint = offer.yes_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_yes: Account<'info, TokenAccount>,

    #[account(
        associated_token::mint = offer.no_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_no: Account<'info, TokenAccount>,

    #[account(
        mut,
        token::mint = offer.collateral_mint,
        token::authority = underwriter,
        token::token_program = token_program
    )]
    pub underwriter_usdc: Account<'info, TokenAccount>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct BuyRight<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,

    #[account(mut)]
    pub offer: Box<Account<'info, Offer>>,

    /// CHECK: Must match offer.market and be owned by PM_AMM_ID; deserialized in handler.
    #[account(
        address = offer.market @ RageQuitError::WrongMarket,
        owner = PM_AMM_ID @ RageQuitError::WrongMarket
    )]
    pub market: UncheckedAccount<'info>,

    #[account(
        init_if_needed,
        payer = buyer,
        space = 8 + Right::INIT_SPACE,
        seeds = [RIGHT_SEED, offer.key().as_ref(), buyer.key().as_ref()],
        bump
    )]
    pub right: Box<Account<'info, Right>>,

    #[account(
        mut,
        token::mint = offer.collateral_mint,
        token::authority = buyer,
        token::token_program = token_program
    )]
    pub buyer_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer.underwriter,
        associated_token::token_program = token_program
    )]
    pub underwriter_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        associated_token::mint = offer.yes_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        associated_token::mint = offer.no_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Exercise<'info> {
    pub holder: Signer<'info>,

    #[account(mut)]
    pub offer: Box<Account<'info, Offer>>,

    #[account(
        mut,
        seeds = [RIGHT_SEED, offer.key().as_ref(), holder.key().as_ref()],
        bump = right.bump,
        has_one = offer @ RageQuitError::WrongMarket,
        has_one = holder @ RageQuitError::Unauthorized
    )]
    pub right: Box<Account<'info, Right>>,

    /// CHECK: Must match offer.market and be owned by PM_AMM_ID; deserialized in handler.
    #[account(
        address = offer.market @ RageQuitError::WrongMarket,
        owner = PM_AMM_ID @ RageQuitError::WrongMarket
    )]
    pub market: UncheckedAccount<'info>,

    #[account(address = offer.collateral_mint @ RageQuitError::WrongMarket)]
    pub collateral_mint: Box<Account<'info, Mint>>,

    #[account(mut, address = offer.yes_mint @ RageQuitError::WrongMarket)]
    pub yes_mint: Box<Account<'info, Mint>>,

    #[account(mut, address = offer.no_mint @ RageQuitError::WrongMarket)]
    pub no_mint: Box<Account<'info, Mint>>,

    /// CHECK: Checked against market.vault in handler and passed to pm-AMM redeem_pair CPI.
    #[account(mut)]
    pub market_vault: UncheckedAccount<'info>,

    #[account(
        mut,
        token::authority = holder,
        token::token_program = token_program
    )]
    pub holder_token: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = offer.collateral_mint,
        token::authority = holder,
        token::token_program = token_program
    )]
    pub holder_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.yes_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.no_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    /// CHECK: Hard-checked against PM_AMM_ID.
    #[account(address = PM_AMM_ID @ RageQuitError::WrongMarket)]
    pub pm_amm_program: UncheckedAccount<'info>,

    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Reclaim<'info> {
    #[account(mut)]
    pub underwriter: Signer<'info>,

    #[account(has_one = underwriter @ RageQuitError::Unauthorized)]
    pub offer: Box<Account<'info, Offer>>,

    #[account(
        mut,
        associated_token::mint = offer.collateral_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.yes_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        associated_token::mint = offer.no_mint,
        associated_token::authority = offer,
        associated_token::token_program = token_program
    )]
    pub escrow_no: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = offer.collateral_mint,
        token::authority = underwriter,
        token::token_program = token_program
    )]
    pub underwriter_usdc: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = offer.yes_mint,
        token::authority = underwriter,
        token::token_program = token_program
    )]
    pub underwriter_yes: Box<Account<'info, TokenAccount>>,

    #[account(
        mut,
        token::mint = offer.no_mint,
        token::authority = underwriter,
        token::token_program = token_program
    )]
    pub underwriter_no: Box<Account<'info, TokenAccount>>,

    pub token_program: Program<'info, Token>,
}
