use anchor_lang::prelude::*;

/// ORDER IS PART OF THE INTERFACE: codes start at 6000 in this order and the
/// TS client / frontend map them by code. Append only.
#[error_code]
pub enum RageQuitError {
    #[msg("k_yes + k_no must be <= 1_000_000 and each strike > 0")]
    StrikesExceedOne, // 6000
    #[msg("Offer has expired")]
    Expired, // 6001
    #[msg("Market is already resolved")]
    MarketResolved, // 6002
    #[msg("Offer has not expired yet")]
    NotExpired, // 6003
    #[msg("Cap exceeded for this side")]
    CapExceeded, // 6004
    #[msg("Not enough exercisable rights")]
    InsufficientRight, // 6005
    #[msg("Escrow USDC would fall below the required reserve")]
    InsufficientReserve, // 6006
    #[msg("Account does not match the pm-AMM market / offer")]
    WrongMarket, // 6007
    #[msg("Unauthorized")]
    Unauthorized, // 6008
    #[msg("Math overflow")]
    MathOverflow, // 6009
    #[msg("expiry_ts must satisfy now < expiry_ts <= market.end_ts")]
    InvalidExpiry, // 6010
    #[msg("Amount must be greater than zero")]
    ZeroAmount, // 6011
}
