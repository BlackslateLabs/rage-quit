// The UI's contract for talking to the rage_quit program (docs/INTERFACE.md).
// Two implementations: `mockClient.ts` (in-memory, backed by @rage-quit/core's OfferModel; used
// until the program is deployed) and, once idls/rage_quit.json lands, an Anchor client with the
// SAME interface. Pages must only use this interface, never the implementations directly.
//
// Units: every token/USDC amount is a raw 6-dp bigint (1 USDC = 1_000_000n). Strikes and
// premiums are micro-USDC per whole token (0.40 USDC = 400_000n). Timestamps are unix seconds.

import type { RageQuitErrorCode } from '@rage-quit/core'

export type Side = 'yes' | 'no'

export interface OfferView {
  /** Offer PDA (base58). Mock: a fake but stable id. */
  address: string
  /** pm-AMM market (base58). */
  market: string
  underwriter: string
  kYes: bigint
  kNo: bigint
  premiumYes: bigint
  premiumNo: bigint
  capYes: bigint
  capNo: bigint
  soldYes: bigint
  soldNo: bigint
  /** Rights sold and not yet exercised. */
  outYes: bigint
  outNo: bigint
  /** Cumulative pairs redeemed through pm-AMM redeem_pair (1 pair = 1 USDC). */
  pairsRedeemed: bigint
  expiryTs: number
  /** Balances of the three escrow ATAs. */
  escrowUsdc: bigint
  escrowYes: bigint
  escrowNo: bigint
  /** SPEC §2 4-corner reserve the program demands right now. */
  required: bigint
  /** Two independent puts (dashboard comparison). */
  naive: bigint
  /** escrowUsdc - required before expiry (0 if negative); everything after expiry. */
  withdrawable: bigint
}

export interface RightView {
  offer: string
  holder: string
  yes: bigint
  no: bigint
}

export interface TxResult {
  signature: string
  /** Solscan link, or null for simulated (mock) transactions. */
  explorerUrl: string | null
  /** True when no real transaction was sent (mock mode). */
  simulated: boolean
}

export interface ExerciseTxResult extends TxResult {
  paid: bigint
  pairsRedeemed: bigint
  escrowUsdcAfter: bigint
}

export interface CreateOfferArgs {
  /** pm-AMM market (base58) and its end_ts. */
  market: string
  marketEndTs: number
  kYes: bigint
  kNo: bigint
  premiumYes: bigint
  premiumNo: bigint
  capYes: bigint
  capNo: bigint
  expiryTs: number
  /** Optional USDC to deposit right after creating. */
  initialDeposit?: bigint
}

/** Errors thrown by every client method. `code` is the program error name when there is one. */
export class RageQuitClientError extends Error {
  readonly code: RageQuitErrorCode | 'WalletNotReady' | 'UserRejected' | 'InsufficientSol' | 'InsufficientFunds' | 'AccountMissing' | 'Unknown'
  constructor(code: RageQuitClientError['code'], message: string) {
    super(message)
    this.name = 'RageQuitClientError'
    this.code = code
  }
}

export interface RageQuitClient {
  /** 'mock' until the program is deployed; pages show a "simulated" badge in mock mode. */
  readonly mode: 'mock' | 'chain'
  /** All offers on a market, newest first. */
  listOffers(market: string): Promise<OfferView[]>
  getOffer(offer: string): Promise<OfferView | null>
  /** The caller's exercisable rights on an offer (zeros if none). */
  getRight(offer: string, holder: string): Promise<RightView>
  createOffer(args: CreateOfferArgs): Promise<{ offer: string; tx: TxResult }>
  deposit(offer: string, amount: bigint): Promise<TxResult>
  /** Fails with InsufficientReserve if it would leave escrowUsdc < required before expiry. */
  withdraw(offer: string, amount: bigint): Promise<TxResult>
  buyRight(offer: string, side: Side, amount: bigint): Promise<TxResult>
  /** The RAGE QUIT button: hand over `amount` tokens of `side`, get floor(amount × k) USDC. */
  exercise(offer: string, side: Side, amount: bigint): Promise<ExerciseTxResult>
  /** Underwriter, after expiry: sweep everything left in escrow. */
  reclaim(offer: string): Promise<TxResult>
  /** Called after every state change (any offer). Returns an unsubscribe fn. */
  subscribe(fn: () => void): () => void
}
