// In-memory rage_quit "program" for the UI until the real one is deployed. Every method runs
// the exact checks of @rage-quit/core's OfferModel (same error names as the program), waits a
// little like a real tx, and returns a fake signature with `simulated: true`.
//
// Not modelled (see OfferModel): holders' token balances and pm-AMM itself. In mock mode the
// UI should still read real pm-AMM prices/quotes; only rage_quit state is simulated.

import { createOffer, RageQuitModelError, type OfferModel } from '@rage-quit/core'
import {
  RageQuitClientError,
  type CreateOfferArgs,
  type ExerciseTxResult,
  type OfferView,
  type RageQuitClient,
  type RightView,
  type Side,
  type TxResult,
} from './types'

const USDC = 1_000_000n
const LATENCY_MS = 650

interface Entry {
  address: string
  market: string
  createdAt: number
  model: OfferModel
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz'
const fakeB58 = (n: number) => Array.from({ length: n }, () => B58[Math.floor(Math.random() * B58.length)]).join('')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const nowBig = () => BigInt(Math.floor(Date.now() / 1000))

export interface MockOptions {
  /** Who signs (base58 pubkey of the connected wallet); null = not connected. */
  getSigner: () => string | null
  /** pm-AMM market.resolved, for the resolution checks. */
  isResolved?: (market: string) => boolean
}

export class MockRageQuitClient implements RageQuitClient {
  readonly mode = 'mock' as const
  private offers = new Map<string, Entry>()
  private listeners = new Set<() => void>()
  private opts: MockOptions

  constructor(opts: MockOptions) {
    this.opts = opts
  }

  /**
   * The demo story from SPEC §5 / the landing's break-glass box: an underwriter offers 40¢/40¢
   * floors (4¢ premium, caps 1,000 each) and deposits $400; a YES holder bought 1,000 YES rights
   * and already quit, so the escrow holds 1,000 YES and $0 cash. When you buy NO rights and quit,
   * redeem_pair nets your NO against that YES: +$1,000, you get $400, escrow ends at $600.
   * Idempotent per market.
   */
  seedDemo(market: string, marketEndTs: number): void {
    if ([...this.offers.values()].some((e) => e.market === market)) return
    const now = nowBig()
    const expiry = BigInt(Math.max(Number(now) + 120, marketEndTs - 60))
    const model = createOffer(
      {
        underwriter: 'DemoUnderwriter1111111111111111111111111111',
        kYes: 400_000n,
        kNo: 400_000n,
        premiumYes: 40_000n,
        premiumNo: 40_000n,
        capYes: 1_000n * USDC,
        capNo: 1_000n * USDC,
        expiryTs: expiry,
        marketEndTs: BigInt(marketEndTs),
      },
      { now },
    )
    model.deposit(400n * USDC)
    const yesHolder = 'DemoYesHolder11111111111111111111111111111'
    model.buyRight(yesHolder, 'yes', 1_000n * USDC, now)
    model.exercise(yesHolder, 'yes', 1_000n * USDC, now)
    const address = 'MockOffer' + fakeB58(35)
    this.offers.set(address, { address, market, createdAt: Date.now(), model })
  }

  async listOffers(market: string): Promise<OfferView[]> {
    return [...this.offers.values()]
      .filter((e) => e.market === market)
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((e) => this.view(e))
  }

  async getOffer(offer: string): Promise<OfferView | null> {
    const e = this.offers.get(offer)
    return e ? this.view(e) : null
  }

  async getRight(offer: string, holder: string): Promise<RightView> {
    const e = this.must(offer)
    const r = e.model.rightOf(holder)
    return { offer, holder, yes: r.yes, no: r.no }
  }

  async createOffer(args: CreateOfferArgs): Promise<{ offer: string; tx: TxResult }> {
    const signer = this.signer()
    await sleep(LATENCY_MS)
    const model = this.run(() =>
      createOffer(
        {
          underwriter: signer,
          kYes: args.kYes,
          kNo: args.kNo,
          premiumYes: args.premiumYes,
          premiumNo: args.premiumNo,
          capYes: args.capYes,
          capNo: args.capNo,
          expiryTs: BigInt(args.expiryTs),
          marketEndTs: BigInt(args.marketEndTs),
        },
        { now: nowBig(), marketResolved: this.resolved(args.market) },
      ),
    )
    if (args.initialDeposit && args.initialDeposit > 0n) this.run(() => model.deposit(args.initialDeposit!, signer))
    const address = 'MockOffer' + fakeB58(35)
    this.offers.set(address, { address, market: args.market, createdAt: Date.now(), model })
    this.emit()
    return { offer: address, tx: this.tx() }
  }

  async deposit(offer: string, amount: bigint): Promise<TxResult> {
    return this.mutate(offer, (m, who) => m.deposit(amount, who))
  }

  async withdraw(offer: string, amount: bigint): Promise<TxResult> {
    return this.mutate(offer, (m, who) => m.withdraw(amount, nowBig(), who))
  }

  async buyRight(offer: string, side: Side, amount: bigint): Promise<TxResult> {
    return this.mutate(offer, (m, who, e) => m.buyRight(who, side, amount, nowBig(), this.resolved(e.market)))
  }

  async exercise(offer: string, side: Side, amount: bigint): Promise<ExerciseTxResult> {
    let out = { paid: 0n, pairsRedeemed: 0n, escrowUsdcAfter: 0n }
    const tx = await this.mutate(offer, (m, who, e) => {
      const r = m.exercise(who, side, amount, nowBig(), this.resolved(e.market))
      out = { paid: r.paid, pairsRedeemed: r.pairsRedeemed, escrowUsdcAfter: r.escrowUsdcAfter }
    })
    return { ...tx, ...out }
  }

  async reclaim(offer: string): Promise<TxResult> {
    return this.mutate(offer, (m, who) => void m.reclaim(nowBig(), who))
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    return () => this.listeners.delete(fn)
  }

  // -------------------------------------------------------------------------

  private view(e: Entry): OfferView {
    const s = e.model.state
    return {
      address: e.address,
      market: e.market,
      underwriter: s.underwriter,
      kYes: s.kYes,
      kNo: s.kNo,
      premiumYes: s.premiumYes,
      premiumNo: s.premiumNo,
      capYes: s.capYes,
      capNo: s.capNo,
      soldYes: s.soldYes,
      soldNo: s.soldNo,
      outYes: s.outYes,
      outNo: s.outNo,
      pairsRedeemed: s.pairsRedeemed,
      expiryTs: Number(s.expiryTs),
      escrowUsdc: s.escrowUsdc,
      escrowYes: s.escrowYes,
      escrowNo: s.escrowNo,
      required: e.model.required,
      naive: e.model.naive,
      withdrawable: nowBig() >= s.expiryTs ? s.escrowUsdc : e.model.withdrawable,
    }
  }

  private async mutate(offer: string, fn: (m: OfferModel, who: string, e: Entry) => void): Promise<TxResult> {
    const who = this.signer()
    const e = this.must(offer)
    await sleep(LATENCY_MS)
    this.run(() => fn(e.model, who, e))
    this.emit()
    return this.tx()
  }

  private run<T>(fn: () => T): T {
    try {
      return fn()
    } catch (err) {
      if (err instanceof RageQuitModelError) throw new RageQuitClientError(err.code, err.message)
      throw new RageQuitClientError('Unknown', err instanceof Error ? err.message : String(err))
    }
  }

  private must(offer: string): Entry {
    const e = this.offers.get(offer)
    if (!e) throw new RageQuitClientError('Unknown', `offer ${offer} not found`)
    return e
  }

  private signer(): string {
    const s = this.opts.getSigner()
    if (!s) throw new RageQuitClientError('WalletNotReady', 'Connect a wallet first')
    return s
  }

  private resolved(market: string): boolean {
    return this.opts.isResolved?.(market) ?? false
  }

  private tx(): TxResult {
    return { signature: 'SIM' + fakeB58(85), explorerUrl: null, simulated: true }
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }
}
