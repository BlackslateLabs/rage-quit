use anchor_lang::prelude::*;

/// Borsh: Yes = 0, No = 1.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq, InitSpace)]
pub enum Side {
    Yes,
    No,
}

/// PDA ["offer", market, underwriter, nonce.to_le_bytes()].
/// Escrow ATAs (owner = this PDA): escrow_usdc (collateral_mint), escrow_yes, escrow_no.
/// inv_yes / inv_no are read from the escrow ATA balances, never duplicated here.
#[account]
#[derive(InitSpace, Debug)]
pub struct Offer {
    pub underwriter: Pubkey,
    pub market: Pubkey,
    pub collateral_mint: Pubkey,
    pub yes_mint: Pubkey,
    pub no_mint: Pubkey,
    /// micro-USDC per whole token, k_yes + k_no <= 1_000_000
    pub k_yes: u64,
    pub k_no: u64,
    /// micro-USDC per whole token, paid upfront by the buyer to the underwriter
    pub premium_yes: u64,
    pub premium_no: u64,
    /// max rights sellable per side (raw token units, 6 dp)
    pub cap_yes: u64,
    pub cap_no: u64,
    /// cumulative sold (cap check)
    pub sold_yes: u64,
    pub sold_no: u64,
    /// outstanding = sold - exercised
    pub out_yes: u64,
    pub out_no: u64,
    /// stat for the "two wrongs made a right" counter
    pub pairs_redeemed: u64,
    /// <= market.end_ts
    pub expiry_ts: i64,
    pub nonce: u64,
    pub bump: u8,
}

/// PDA ["right", offer, holder].
#[account]
#[derive(InitSpace, Debug)]
pub struct Right {
    pub offer: Pubkey,
    pub holder: Pubkey,
    pub yes_amount: u64,
    pub no_amount: u64,
    pub bump: u8,
}

#[event]
pub struct Exercised {
    pub offer: Pubkey,
    pub holder: Pubkey,
    pub side: Side,
    pub amount: u64,
    /// USDC paid to the holder (floor(amount * k_side / 1e6))
    pub paid: u64,
    /// pairs redeemed via pm-AMM redeem_pair inside this exercise (0 if none)
    pub pairs_redeemed: u64,
    /// escrow USDC balance after the exercise
    pub escrow_usdc_after: u64,
}
