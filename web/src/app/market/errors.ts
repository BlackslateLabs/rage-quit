import { RageQuitClientError } from '../rq/types'

/** Program errors in words a trader understands. `code` is the on-chain error name. */
const WORDS: Record<string, { title: string; body: string }> = {
  StrikesExceedOne: { title: 'Strikes too high', body: "This offer's YES and NO floors add up to more than $1.00, which the program refuses." },
  Expired: { title: 'Offer expired', body: 'This offer has expired, so rights can no longer be bought or exercised.' },
  MarketResolved: { title: 'Market resolved', body: 'The market has resolved. Rights are no longer sold or exercisable; redeem your tokens on pm-AMM instead.' },
  NotExpired: { title: 'Too early', body: 'That only works after the offer has expired.' },
  CapExceeded: { title: 'Sold out', body: "This offer doesn't have that many rights left to sell. Try a smaller amount or another offer." },
  InsufficientRight: { title: 'Not enough rights', body: "You don't hold that many rights on this side. Buy protection first." },
  InsufficientReserve: { title: "Escrow can't cover it", body: "The underwriter's escrow can't cover more rights. Try a smaller amount or another offer." },
  WrongMarket: { title: 'Wrong market', body: "That offer belongs to a different market." },
  Unauthorized: { title: 'Not allowed', body: "This wallet isn't allowed to do that." },
  MathOverflow: { title: 'Amount too large', body: 'That amount overflows the program’s math. Try a smaller one.' },
  InvalidExpiry: { title: 'Bad expiry', body: "The offer's expiry is outside the market's lifetime." },
  ZeroAmount: { title: 'Enter an amount', body: 'The amount has to be above zero.' },
  WalletNotReady: { title: 'Wallet not ready', body: 'The wallet is still loading. Give it a second, or connect Phantom, then try again.' },
  UserRejected: { title: 'Signature rejected', body: 'You rejected the request in your wallet, so nothing was sent.' },
  InsufficientSol: { title: 'Out of SOL', body: 'This wallet has no devnet SOL for network fees. Use the faucet in the wallet menu, then try again.' },
  InsufficientFunds: { title: 'Not enough tokens', body: "This wallet doesn't hold enough of that token. Fund it from the wallet menu, or buy YES/NO on pm-AMM in step 1 first." },
  AccountMissing: { title: 'Token account missing', body: "A token account this action needs doesn't exist yet. Fund the wallet from the wallet menu and try again." },
}

export function humanError(e: unknown): { title: string; body: string } {
  if (e instanceof RageQuitClientError) {
    return WORDS[e.code] ?? { title: 'Transaction failed', body: e.message }
  }
  return { title: 'Transaction failed', body: e instanceof Error ? e.message : String(e) }
}
