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
    token::{self, CloseAccount, Mint, Token, TokenAccount, Transfer},
};

pub use constants::*;
pub use errors::*;
pub use state::*;

declare_id!("4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb");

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
        require!(
            k_yes > 0
                && k_no > 0
                && (k_yes as u128) + (k_no as u128) <= STRIKE_SCALE as u128,
            RageQuitError::StrikesExceedOne
        );

        let market = load_market(&ctx.accounts.market)?;
        require!(!market.resolved, RageQuitError::MarketResolved);

        let now = Clock::get()?.unix_timestamp;
        require!(
            now < expiry_ts && expiry_ts <= market.end_ts,
            RageQuitError::InvalidExpiry
        );

        require_keys_eq!(
            ctx.accounts.collateral_mint.key(),
            market.collateral_mint,
            RageQuitError::WrongMarket
        );
        require_keys_eq!(
            ctx.accounts.yes_mint.key(),
            market.yes_mint,
            RageQuitError::WrongMarket
        );
        require_keys_eq!(
            ctx.accounts.no_mint.key(),
            market.no_mint,
            RageQuitError::WrongMarket
        );

        let offer = &mut ctx.accounts.offer;
        offer.underwriter = ctx.accounts.underwriter.key();
        offer.market = ctx.accounts.market.key();
        offer.collateral_mint = ctx.accounts.collateral_mint.key();
        offer.yes_mint = ctx.accounts.yes_mint.key();
        offer.no_mint = ctx.accounts.no_mint.key();
        offer.k_yes = k_yes;
        offer.k_no = k_no;
        offer.premium_yes = premium_yes;
        offer.premium_no = premium_no;
        offer.cap_yes = cap_yes;
        offer.cap_no = cap_no;
        offer.sold_yes = 0;
        offer.sold_no = 0;
        offer.out_yes = 0;
        offer.out_no = 0;
        offer.pairs_redeemed = 0;
        offer.expiry_ts = expiry_ts;
        offer.nonce = nonce;
        offer.bump = ctx.bumps.offer;

        Ok(())
    }

    pub fn deposit(ctx: Context<Deposit>, amount: u64) -> Result<()> {
        require!(amount > 0, RageQuitError::ZeroAmount);
        transfer_user_tokens(
            &ctx.accounts.token_program,
            &ctx.accounts.underwriter_usdc,
            &ctx.accounts.escrow_usdc,
            &ctx.accounts.underwriter,
            amount,
        )
    }

    pub fn withdraw(ctx: Context<Withdraw>, amount: u64) -> Result<()> {
        require!(amount > 0, RageQuitError::ZeroAmount);

        let offer = &ctx.accounts.offer;
        let now = Clock::get()?.unix_timestamp;
        if now < offer.expiry_ts {
            let after = ctx
                .accounts
                .escrow_usdc
                .amount
                .checked_sub(amount)
                .ok_or(RageQuitError::InsufficientReserve)?;
            let required = required_for(
                offer,
                ctx.accounts.escrow_yes.amount,
                ctx.accounts.escrow_no.amount,
            )?;
            require!(after >= required, RageQuitError::InsufficientReserve);
        } else {
            ctx.accounts
                .escrow_usdc
                .amount
                .checked_sub(amount)
                .ok_or(RageQuitError::MathOverflow)?;
        }

        let nonce_bytes = offer.nonce.to_le_bytes();
        let signer_seeds: &[&[&[u8]]] = &[&[
            OFFER_SEED,
            offer.market.as_ref(),
            offer.underwriter.as_ref(),
            &nonce_bytes,
            &[offer.bump],
        ]];

        transfer_pda_tokens(
            &ctx.accounts.token_program,
            &ctx.accounts.escrow_usdc,
            &ctx.accounts.underwriter_usdc,
            &offer.to_account_info(),
            signer_seeds,
            amount,
        )?;

        if now < offer.expiry_ts {
            ctx.accounts.escrow_usdc.reload()?;
            assert_reserve_invariant(
                offer,
                &ctx.accounts.escrow_usdc,
                &ctx.accounts.escrow_yes,
                &ctx.accounts.escrow_no,
            )?;
        }

        Ok(())
    }

    pub fn buy_right(ctx: Context<BuyRight>, side: Side, amount: u64) -> Result<()> {
        require!(amount > 0, RageQuitError::ZeroAmount);

        let market = load_market(&ctx.accounts.market)?;
        require!(!market.resolved, RageQuitError::MarketResolved);

        let now = Clock::get()?.unix_timestamp;
        let offer_key = ctx.accounts.offer.key();
        let offer = &mut ctx.accounts.offer;
        require!(now < offer.expiry_ts, RageQuitError::Expired);

        let (cap, premium_rate, sold_val, out_val) = match side {
            Side::Yes => (offer.cap_yes, offer.premium_yes, offer.sold_yes, offer.out_yes),
            Side::No => (offer.cap_no, offer.premium_no, offer.sold_no, offer.out_no),
        };

        let new_sold = sold_val
            .checked_add(amount)
            .ok_or(RageQuitError::MathOverflow)?;
        require!(new_sold <= cap, RageQuitError::CapExceeded);
        let new_out = out_val
            .checked_add(amount)
            .ok_or(RageQuitError::MathOverflow)?;

        match side {
            Side::Yes => {
                offer.sold_yes = new_sold;
                offer.out_yes = new_out;
            }
            Side::No => {
                offer.sold_no = new_sold;
                offer.out_no = new_out;
            }
        }

        let premium =
            reserve::pay_ceil(amount, premium_rate).ok_or(RageQuitError::MathOverflow)?;
        if premium > 0 {
            transfer_user_tokens(
                &ctx.accounts.token_program,
                &ctx.accounts.buyer_usdc,
                &ctx.accounts.underwriter_usdc,
                &ctx.accounts.buyer,
                premium,
            )?;
        }

        let right = &mut ctx.accounts.right;
        if right.offer == Pubkey::default() {
            right.offer = offer_key;
            right.holder = ctx.accounts.buyer.key();
            right.bump = ctx.bumps.right;
        }
        let right_bal = match side {
            Side::Yes => &mut right.yes_amount,
            Side::No => &mut right.no_amount,
        };
        *right_bal = right_bal
            .checked_add(amount)
            .ok_or(RageQuitError::MathOverflow)?;

        assert_reserve_invariant(
            offer,
            &ctx.accounts.escrow_usdc,
            &ctx.accounts.escrow_yes,
            &ctx.accounts.escrow_no,
        )?;

        Ok(())
    }

    pub fn exercise(ctx: Context<Exercise>, side: Side, amount: u64) -> Result<()> {
        require!(amount > 0, RageQuitError::ZeroAmount);

        let market = load_market(&ctx.accounts.market)?;
        require!(!market.resolved, RageQuitError::MarketResolved);

        let now = Clock::get()?.unix_timestamp;
        require!(now < ctx.accounts.offer.expiry_ts, RageQuitError::Expired);
        require_keys_eq!(
            ctx.accounts.market_vault.key(),
            market.vault,
            RageQuitError::WrongMarket
        );

        let expected_mint = match side {
            Side::Yes => ctx.accounts.offer.yes_mint,
            Side::No => ctx.accounts.offer.no_mint,
        };
        require_keys_eq!(
            ctx.accounts.holder_token.mint,
            expected_mint,
            RageQuitError::WrongMarket
        );

        let held = match side {
            Side::Yes => ctx.accounts.right.yes_amount,
            Side::No => ctx.accounts.right.no_amount,
        };
        require!(held >= amount, RageQuitError::InsufficientRight);

        // (a) Take the holder's position tokens into the escrow.
        let escrow_side = match side {
            Side::Yes => &ctx.accounts.escrow_yes,
            Side::No => &ctx.accounts.escrow_no,
        };
        transfer_user_tokens(
            &ctx.accounts.token_program,
            &ctx.accounts.holder_token,
            escrow_side,
            &ctx.accounts.holder,
            amount,
        )?;

        // (b) Reload both token escrows and redeem any complete YES+NO pairs via pm-AMM.
        ctx.accounts.escrow_yes.reload()?;
        ctx.accounts.escrow_no.reload()?;
        let pairs = core::cmp::min(
            ctx.accounts.escrow_yes.amount,
            ctx.accounts.escrow_no.amount,
        );

        let market_key = ctx.accounts.offer.market;
        let underwriter_key = ctx.accounts.offer.underwriter;
        let nonce_bytes = ctx.accounts.offer.nonce.to_le_bytes();
        let bump = ctx.accounts.offer.bump;
        let signer_seeds: &[&[&[u8]]] = &[&[
            OFFER_SEED,
            market_key.as_ref(),
            underwriter_key.as_ref(),
            &nonce_bytes,
            &[bump],
        ]];

        if pairs > 0 {
            let cpi_accounts = pm_amm::cpi::accounts::RedeemPair {
                signer: ctx.accounts.offer.to_account_info(),
                market: ctx.accounts.market.to_account_info(),
                collateral_mint: ctx.accounts.collateral_mint.to_account_info(),
                yes_mint: ctx.accounts.yes_mint.to_account_info(),
                no_mint: ctx.accounts.no_mint.to_account_info(),
                vault: ctx.accounts.market_vault.to_account_info(),
                user_yes: ctx.accounts.escrow_yes.to_account_info(),
                user_no: ctx.accounts.escrow_no.to_account_info(),
                user_collateral: ctx.accounts.escrow_usdc.to_account_info(),
                token_program: ctx.accounts.token_program.to_account_info(),
            };
            let cpi_ctx = CpiContext::new_with_signer(
                ctx.accounts.pm_amm_program.key(),
                cpi_accounts,
                signer_seeds,
            );
            pm_amm::cpi::redeem_pair(cpi_ctx, pairs)?;

            ctx.accounts.offer.pairs_redeemed = ctx
                .accounts
                .offer
                .pairs_redeemed
                .checked_add(pairs)
                .ok_or(RageQuitError::MathOverflow)?;
        }

        // (c) Pay the holder floor(amount * k_side / 1e6) USDC.
        let k_side = match side {
            Side::Yes => ctx.accounts.offer.k_yes,
            Side::No => ctx.accounts.offer.k_no,
        };
        let paid = reserve::pay_floor(amount, k_side).ok_or(RageQuitError::MathOverflow)?;
        ctx.accounts.escrow_usdc.reload()?;
        require!(
            ctx.accounts.escrow_usdc.amount >= paid,
            RageQuitError::InsufficientReserve
        );
        if paid > 0 {
            transfer_pda_tokens(
                &ctx.accounts.token_program,
                &ctx.accounts.escrow_usdc,
                &ctx.accounts.holder_usdc,
                &ctx.accounts.offer.to_account_info(),
                signer_seeds,
                paid,
            )?;
        }

        // (d) Update state, verify the 4-corner reserve invariant, emit Exercised.
        let right = &mut ctx.accounts.right;
        let offer = &mut ctx.accounts.offer;
        match side {
            Side::Yes => {
                right.yes_amount = right
                    .yes_amount
                    .checked_sub(amount)
                    .ok_or(RageQuitError::MathOverflow)?;
                offer.out_yes = offer
                    .out_yes
                    .checked_sub(amount)
                    .ok_or(RageQuitError::MathOverflow)?;
            }
            Side::No => {
                right.no_amount = right
                    .no_amount
                    .checked_sub(amount)
                    .ok_or(RageQuitError::MathOverflow)?;
                offer.out_no = offer
                    .out_no
                    .checked_sub(amount)
                    .ok_or(RageQuitError::MathOverflow)?;
            }
        }

        ctx.accounts.escrow_usdc.reload()?;
        ctx.accounts.escrow_yes.reload()?;
        ctx.accounts.escrow_no.reload()?;
        assert_reserve_invariant(
            offer,
            &ctx.accounts.escrow_usdc,
            &ctx.accounts.escrow_yes,
            &ctx.accounts.escrow_no,
        )?;

        emit!(Exercised {
            offer: offer.key(),
            holder: ctx.accounts.holder.key(),
            side,
            amount,
            paid,
            pairs_redeemed: pairs,
            escrow_usdc_after: ctx.accounts.escrow_usdc.amount,
        });

        Ok(())
    }

    pub fn reclaim(ctx: Context<Reclaim>) -> Result<()> {
        let now = Clock::get()?.unix_timestamp;
        let offer = &ctx.accounts.offer;
        require!(now >= offer.expiry_ts, RageQuitError::NotExpired);

        let nonce_bytes = offer.nonce.to_le_bytes();
        let signer_seeds: &[&[&[u8]]] = &[&[
            OFFER_SEED,
            offer.market.as_ref(),
            offer.underwriter.as_ref(),
            &nonce_bytes,
            &[offer.bump],
        ]];
        let offer_info = offer.to_account_info();
        let uw_info = ctx.accounts.underwriter.to_account_info();

        sweep_and_close(
            &ctx.accounts.token_program,
            &mut ctx.accounts.escrow_usdc,
            &ctx.accounts.underwriter_usdc,
            &offer_info,
            &uw_info,
            signer_seeds,
        )?;
        sweep_and_close(
            &ctx.accounts.token_program,
            &mut ctx.accounts.escrow_yes,
            &ctx.accounts.underwriter_yes,
            &offer_info,
            &uw_info,
            signer_seeds,
        )?;
        sweep_and_close(
            &ctx.accounts.token_program,
            &mut ctx.accounts.escrow_no,
            &ctx.accounts.underwriter_no,
            &offer_info,
            &uw_info,
            signer_seeds,
        )?;

        Ok(())
    }
}

fn load_market(market_info: &AccountInfo) -> Result<pm_amm::accounts::Market> {
    require_keys_eq!(*market_info.owner, PM_AMM_ID, RageQuitError::WrongMarket);
    let data = market_info.try_borrow_data()?;
    let mut slice: &[u8] = &data;
    pm_amm::accounts::Market::try_deserialize(&mut slice)
        .map_err(|_| error!(RageQuitError::WrongMarket))
}

fn required_for(offer: &Offer, inv_yes: u64, inv_no: u64) -> Result<u64> {
    reserve::required_reserve(
        offer.out_yes,
        offer.out_no,
        inv_yes,
        inv_no,
        offer.k_yes,
        offer.k_no,
    )
    .ok_or_else(|| error!(RageQuitError::MathOverflow))
}

fn assert_reserve_invariant(
    offer: &Offer,
    escrow_usdc: &Account<TokenAccount>,
    escrow_yes: &Account<TokenAccount>,
    escrow_no: &Account<TokenAccount>,
) -> Result<u64> {
    let required = required_for(offer, escrow_yes.amount, escrow_no.amount)?;
    require!(
        escrow_usdc.amount >= required,
        RageQuitError::InsufficientReserve
    );
    Ok(required)
}

fn transfer_user_tokens<'info>(
    token_program: &Program<'info, Token>,
    from: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    authority: &Signer<'info>,
    amount: u64,
) -> Result<()> {
    let cpi = Transfer {
        from: from.to_account_info(),
        to: to.to_account_info(),
        authority: authority.to_account_info(),
    };
    token::transfer(CpiContext::new(token_program.key(), cpi), amount)
}

fn transfer_pda_tokens<'info>(
    token_program: &Program<'info, Token>,
    from: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    authority: &AccountInfo<'info>,
    signer_seeds: &[&[&[u8]]],
    amount: u64,
) -> Result<()> {
    let cpi = Transfer {
        from: from.to_account_info(),
        to: to.to_account_info(),
        authority: authority.clone(),
    };
    token::transfer(
        CpiContext::new_with_signer(token_program.key(), cpi, signer_seeds),
        amount,
    )
}

fn sweep_and_close<'info>(
    token_program: &Program<'info, Token>,
    escrow: &mut Account<'info, TokenAccount>,
    dest: &Account<'info, TokenAccount>,
    offer_info: &AccountInfo<'info>,
    underwriter_info: &AccountInfo<'info>,
    signer_seeds: &[&[&[u8]]],
) -> Result<()> {
    if escrow.amount > 0 {
        transfer_pda_tokens(
            token_program,
            escrow,
            dest,
            offer_info,
            signer_seeds,
            escrow.amount,
        )?;
        escrow.reload()?;
    }
    if escrow.amount == 0 {
        let cpi = CloseAccount {
            account: escrow.to_account_info(),
            destination: underwriter_info.clone(),
            authority: offer_info.clone(),
        };
        token::close_account(CpiContext::new_with_signer(
            token_program.key(),
            cpi,
            signer_seeds,
        ))?;
    }
    Ok(())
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
