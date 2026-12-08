// The real rage_quit client: talks to the deployed program on devnet through @rage-quit/core's
// program client. Signs with the RqWallet's AnchorProvider (burner keypair: no popups; Phantom /
// Solflare: one popup per tx). Every tx is simulated unsigned first, so program rejections
// (InsufficientReserve, Expired, ...) surface without a wallet popup and the CU limit is sized
// from the simulation.
//
// Units are the same raw 6-dp bigints as the mock. All state is read from chain, never cached
// across calls except the immutable pm-AMM market vault address.

import {
  ComputeBudgetProgram,
  PublicKey,
  Transaction,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token'
import type { Program } from '@anchor-lang/core'
import {
  decodeProgramError,
  errorLogs,
  explorerTx,
  fetchEscrowBalances,
  fetchOffer,
  fetchRight,
  ixBuyRight,
  ixCreateOffer,
  ixDeposit,
  ixExercise,
  ixReclaim,
  ixWithdraw,
  listOffers as coreListOffers,
  offerReserveView,
  rageQuitProgram,
  readOnlyPmAmm,
  type EscrowBalances,
  type OfferAccount,
} from '@rage-quit/core'
import type { RqWallet } from '../../wallet'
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

const POLL_MS = 8000
const nowSec = () => Math.floor(Date.now() / 1000)
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const DUMMY_BLOCKHASH = '11111111111111111111111111111111'

function randomNonce(): bigint {
  const b = new BigUint64Array(1)
  crypto.getRandomValues(b)
  return b[0]
}

function viewOf(o: OfferAccount, e: EscrowBalances, now: number): OfferView {
  const r = offerReserveView(o, e, now)
  return {
    address: o.address.toBase58(),
    market: o.market.toBase58(),
    underwriter: o.underwriter.toBase58(),
    kYes: o.kYes,
    kNo: o.kNo,
    premiumYes: o.premiumYes,
    premiumNo: o.premiumNo,
    capYes: o.capYes,
    capNo: o.capNo,
    soldYes: o.soldYes,
    soldNo: o.soldNo,
    outYes: o.outYes,
    outNo: o.outNo,
    pairsRedeemed: o.pairsRedeemed,
    expiryTs: o.expiryTs,
    escrowUsdc: e.usdc,
    escrowYes: e.yes,
    escrowNo: e.no,
    required: r.required,
    naive: r.naive,
    withdrawable: r.withdrawable,
  }
}

const fingerprint = (vs: OfferView[]) =>
  vs
    .map((v) => [v.address, v.soldYes, v.soldNo, v.outYes, v.outNo, v.pairsRedeemed, v.expiryTs, v.escrowUsdc, v.escrowYes, v.escrowNo].join(':'))
    .sort()
    .join('|')

/** Map any thrown thing (RPC, wallet, program) to a RageQuitClientError with a useful code. */
export function toClientError(e: unknown): RageQuitClientError {
  if (e instanceof RageQuitClientError) return e
  const err = e as { name?: string; message?: string; code?: number } | null
  const msg = typeof err?.message === 'string' ? err.message : String(e)

  if (/user rejected|rejected the request|declined|denied|cancell?ed|approval denied/i.test(msg) || err?.code === 4001 || /WalletSignTransactionError/.test(err?.name ?? '')) {
    if (!/Simulation failed|custom program error/i.test(msg)) {
      return new RageQuitClientError('UserRejected', 'You rejected the signature request in your wallet. Nothing was sent.')
    }
  }

  const d = decodeProgramError(e)
  if (d.code) return new RageQuitClientError(d.code, d.message ?? d.code)

  const logs = errorLogs(e).join('\n')
  const blob = `${msg}\n${logs}`
  if (/insufficient lamports|no record of a prior credit|insufficient funds for (fee|rent)|Blockhash not found.*insufficient/i.test(blob) || /AccountNotFound/.test(blob)) {
    return new RageQuitClientError('InsufficientSol', 'This wallet has no SOL for network fees or account rent. Use the faucet in the wallet menu first.')
  }
  if (/Error: insufficient funds|custom program error: 0x1$/m.test(blob)) {
    return new RageQuitClientError('InsufficientFunds', "This wallet doesn't hold enough of the token for that (USDC for deposits and premiums, YES/NO tokens for exercising).")
  }
  if (d.otherProgram) {
    return new RageQuitClientError('Unknown', `pm-AMM rejected the transaction (error ${d.number ?? '?'}): ${d.message ?? 'see the transaction logs'}.`)
  }
  if (d.anchorName === 'AccountNotInitialized' || /AccountNotInitialized/.test(blob)) {
    return new RageQuitClientError('AccountMissing', `A required token account doesn't exist yet${d.message ? ` (${d.message})` : ''}.`)
  }
  if (d.anchorName) return new RageQuitClientError('Unknown', `${d.anchorName}${d.message ? `: ${d.message}` : ''}`)
  const short = msg.split('\n')[0].slice(0, 240)
  return new RageQuitClientError('Unknown', short || 'Transaction failed')
}

export class ChainRageQuitClient implements RageQuitClient {
  readonly mode = 'chain' as const
  private getWallet: () => RqWallet
  private listeners = new Set<() => void>()
  private markets = new Set<string>()
  private lastPrint = new Map<string, string>()
  private timer: ReturnType<typeof setInterval> | null = null
  private vaults = new Map<string, PublicKey>()
  private programCache: { conn: unknown; program: Program } | null = null

  constructor(opts: { getWallet: () => RqWallet }) {
    this.getWallet = opts.getWallet
  }

  // ---- reads ---------------------------------------------------------------

  async listOffers(market: string): Promise<OfferView[]> {
    this.markets.add(market)
    const conn = this.getWallet().connection
    const offers = await coreListOffers(conn, this.program(), new PublicKey(market))
    const views = await this.toViews(offers)
    // No creation time on chain: live offers first, then the best funded (spam offers are empty), then the latest expiry.
    const now = nowSec()
    const live = (o: OfferView) => (o.expiryTs > now ? 1 : 0)
    views.sort((a, b) => live(b) - live(a) || (b.escrowUsdc > a.escrowUsdc ? 1 : b.escrowUsdc < a.escrowUsdc ? -1 : 0) || b.expiryTs - a.expiryTs || (a.address < b.address ? -1 : 1))
    this.lastPrint.set(market, fingerprint(views))
    return views
  }

  async getOffer(offer: string): Promise<OfferView | null> {
    const o = await fetchOffer(this.getWallet().connection, this.program(), new PublicKey(offer))
    if (!o) return null
    this.markets.add(o.market.toBase58())
    return (await this.toViews([o]))[0]
  }

  async getRight(offer: string, holder: string): Promise<RightView> {
    const r = await fetchRight(this.getWallet().connection, this.program(), new PublicKey(offer), new PublicKey(holder))
    return { offer, holder, yes: r?.yesAmount ?? 0n, no: r?.noAmount ?? 0n }
  }

  // ---- writes --------------------------------------------------------------

  async createOffer(args: CreateOfferArgs): Promise<{ offer: string; tx: TxResult }> {
    const { underwriter } = this.signer()
    const market = new PublicKey(args.market)
    const mints = await this.marketMints(market)
    const nonce = randomNonce()
    const program = this.program()
    const { ix, offer } = await ixCreateOffer(program, {
      underwriter,
      market,
      ...mints,
      nonce,
      kYes: args.kYes,
      kNo: args.kNo,
      premiumYes: args.premiumYes,
      premiumNo: args.premiumNo,
      capYes: args.capYes,
      capNo: args.capNo,
      expiryTs: args.expiryTs,
    })
    const deposit = args.initialDeposit && args.initialDeposit > 0n ? args.initialDeposit : 0n
    let tx: TxResult
    if (!deposit) {
      tx = await this.send([ix])
    } else {
      const acct: OfferAccount = {
        address: offer,
        underwriter,
        market,
        ...mints,
        kYes: args.kYes,
        kNo: args.kNo,
        premiumYes: args.premiumYes,
        premiumNo: args.premiumNo,
        capYes: args.capYes,
        capNo: args.capNo,
        soldYes: 0n,
        soldNo: 0n,
        outYes: 0n,
        outNo: 0n,
        pairsRedeemed: 0n,
        expiryTs: args.expiryTs,
        nonce,
        bump: 0,
      }
      const dep = [
        createAssociatedTokenAccountIdempotentInstruction(underwriter, getAssociatedTokenAddressSync(mints.collateralMint, underwriter), underwriter, mints.collateralMint),
        await ixDeposit(program, acct, underwriter, deposit),
      ]
      try {
        tx = await this.send([ix, ...dep]) // one tx if it fits
      } catch (e) {
        if (!(e instanceof RangeError) && !/too large|overruns|encoding/i.test(String((e as Error)?.message))) throw e
        tx = await this.send([ix])
        this.markets.add(args.market)
        this.emit()
        tx = await this.send(dep)
      }
    }
    this.markets.add(args.market)
    this.emit()
    return { offer: offer.toBase58(), tx }
  }

  async deposit(offer: string, amount: bigint): Promise<TxResult> {
    const { underwriter } = this.signer()
    const o = await this.mustOffer(offer)
    const ata = getAssociatedTokenAddressSync(o.collateralMint, underwriter)
    return this.finish([createAssociatedTokenAccountIdempotentInstruction(underwriter, ata, underwriter, o.collateralMint), await ixDeposit(this.program(), o, underwriter, amount)])
  }

  async withdraw(offer: string, amount: bigint): Promise<TxResult> {
    const { underwriter } = this.signer()
    const o = await this.mustOffer(offer)
    const ata = getAssociatedTokenAddressSync(o.collateralMint, underwriter)
    return this.finish([createAssociatedTokenAccountIdempotentInstruction(underwriter, ata, underwriter, o.collateralMint), await ixWithdraw(this.program(), o, underwriter, amount)])
  }

  async buyRight(offer: string, side: Side, amount: bigint): Promise<TxResult> {
    const { underwriter: buyer } = this.signer()
    const o = await this.mustOffer(offer)
    const mint = o.collateralMint
    return this.finish([
      createAssociatedTokenAccountIdempotentInstruction(buyer, getAssociatedTokenAddressSync(mint, buyer), buyer, mint),
      // buy_right pays the underwriter's ATA but doesn't create it
      createAssociatedTokenAccountIdempotentInstruction(buyer, getAssociatedTokenAddressSync(mint, o.underwriter), o.underwriter, mint),
      await ixBuyRight(this.program(), o, buyer, side, amount),
    ])
  }

  async exercise(offer: string, side: Side, amount: bigint): Promise<ExerciseTxResult> {
    const { underwriter: holder } = this.signer()
    const conn = this.getWallet().connection
    const o = await this.mustOffer(offer)
    const vault = await this.marketVault(o.market)
    const tokenMint = side === 'yes' ? o.yesMint : o.noMint
    const [before] = await fetchEscrowBalances(conn, [o])
    const ix = await ixExercise(this.program(), o, holder, side, amount, vault)
    const tx = await this.send([
      createAssociatedTokenAccountIdempotentInstruction(holder, getAssociatedTokenAddressSync(o.collateralMint, holder), holder, o.collateralMint),
      createAssociatedTokenAccountIdempotentInstruction(holder, getAssociatedTokenAddressSync(tokenMint, holder), holder, tokenMint),
      ix,
    ])
    const ev = await this.readExercisedEvent(tx.signature)
    const after = await this.getOffer(offer)
    this.emit()
    return {
      ...tx,
      paid: ev?.paid ?? (amount * (side === 'yes' ? o.kYes : o.kNo)) / 1_000_000n,
      pairsRedeemed: ev?.pairsRedeemed ?? (after ? after.pairsRedeemed - o.pairsRedeemed : 0n),
      escrowUsdcAfter: ev?.escrowUsdcAfter ?? after?.escrowUsdc ?? before.usdc,
    }
  }

  async reclaim(offer: string): Promise<TxResult> {
    const { underwriter } = this.signer()
    const o = await this.mustOffer(offer)
    const atas = [o.collateralMint, o.yesMint, o.noMint].map((m) => createAssociatedTokenAccountIdempotentInstruction(underwriter, getAssociatedTokenAddressSync(m, underwriter), underwriter, m))
    return this.finish([...atas, await ixReclaim(this.program(), o, underwriter)])
  }

  // ---- subscriptions -------------------------------------------------------

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn)
    if (!this.timer) this.timer = setInterval(() => void this.poll(), POLL_MS)
    return () => {
      this.listeners.delete(fn)
      if (this.listeners.size === 0 && this.timer) {
        clearInterval(this.timer)
        this.timer = null
      }
    }
  }

  private async poll() {
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
    for (const market of this.markets) {
      try {
        const offers = await coreListOffers(this.getWallet().connection, this.program(), new PublicKey(market))
        const fp = fingerprint(await this.toViews(offers))
        const prev = this.lastPrint.get(market)
        this.lastPrint.set(market, fp)
        if (prev !== undefined && prev !== fp) this.emit()
      } catch {
        // transient RPC error: try again next tick
      }
    }
  }

  private emit() {
    this.listeners.forEach((fn) => fn())
  }

  // ---- internals -----------------------------------------------------------

  private program(): Program {
    const { connection, provider } = this.getWallet()
    const target = provider ?? connection
    if (!this.programCache || this.programCache.conn !== target) {
      this.programCache = { conn: target, program: rageQuitProgram(provider ?? connection) }
    }
    return this.programCache.program
  }

  private signer(): { underwriter: PublicKey } {
    const w = this.getWallet()
    if (!w.provider || !w.publicKey) throw new RageQuitClientError('WalletNotReady', 'Connect a wallet first')
    return { underwriter: w.publicKey }
  }

  private async mustOffer(offer: string): Promise<OfferAccount> {
    let o: OfferAccount | null
    try {
      o = await fetchOffer(this.getWallet().connection, this.program(), new PublicKey(offer))
    } catch (e) {
      throw toClientError(e)
    }
    if (!o) throw new RageQuitClientError('Unknown', `offer ${offer} not found on devnet`)
    return o
  }

  private async toViews(offers: OfferAccount[]): Promise<OfferView[]> {
    if (offers.length === 0) return []
    const esc = await fetchEscrowBalances(this.getWallet().connection, offers)
    const now = nowSec()
    return offers.map((o, i) => viewOf(o, esc[i], now))
  }

  private async marketMints(market: PublicKey) {
    const m = await readOnlyPmAmm(this.getWallet().connection).fetchMarket(market)
    if (!m) throw new RageQuitClientError('WrongMarket', `market ${market.toBase58()} not found on devnet`)
    this.vaults.set(market.toBase58(), m.vault)
    return { collateralMint: m.collateralMint, yesMint: m.yesMint, noMint: m.noMint }
  }

  private async marketVault(market: PublicKey): Promise<PublicKey> {
    const hit = this.vaults.get(market.toBase58())
    if (hit) return hit
    await this.marketMints(market)
    return this.vaults.get(market.toBase58())!
  }

  /** send + emit, for single-tx methods. */
  private async finish(ixs: TransactionInstruction[]): Promise<TxResult> {
    const tx = await this.send(ixs)
    this.emit()
    return tx
  }

  /**
   * Simulate unsigned (surfaces program errors without a wallet popup and sizes the CU limit),
   * then sign, send and confirm at 'confirmed'.
   */
  private async send(ixs: TransactionInstruction[]): Promise<TxResult> {
    const w = this.getWallet()
    if (!w.provider || !w.publicKey) throw new RageQuitClientError('WalletNotReady', 'Connect a wallet first')
    try {
      const msg = new TransactionMessage({
        payerKey: w.publicKey,
        recentBlockhash: DUMMY_BLOCKHASH,
        instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 1_400_000 }), ...ixs],
      }).compileToV0Message()
      const sim = await w.connection.simulateTransaction(new VersionedTransaction(msg), {
        sigVerify: false,
        replaceRecentBlockhash: true,
        commitment: 'confirmed',
      })
      if (sim.value.err) {
        const e = new Error(`Simulation failed: ${JSON.stringify(sim.value.err)}`) as Error & { logs?: string[] }
        e.logs = sim.value.logs ?? []
        throw e
      }
      const used = sim.value.unitsConsumed ?? 200_000
      const limit = Math.min(1_400_000, Math.max(60_000, Math.ceil(used * 1.4)))

      const tx = new Transaction().add(ComputeBudgetProgram.setComputeUnitLimit({ units: limit }), ...ixs)
      const signature = await w.provider.sendAndConfirm(tx, [], { commitment: 'confirmed', preflightCommitment: 'confirmed' })
      void w.refresh().catch(() => {})
      return { signature, explorerUrl: explorerTx(signature), simulated: false }
    } catch (e) {
      if (e instanceof RangeError) throw e
      throw toClientError(e)
    }
  }

  private async readExercisedEvent(signature: string): Promise<{ paid: bigint; pairsRedeemed: bigint; escrowUsdcAfter: bigint } | null> {
    const program = this.program()
    for (let i = 0; i < 6; i++) {
      try {
        const t = await this.getWallet().connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 })
        const logs = t?.meta?.logMessages
        if (logs) {
          for (const line of logs) {
            const m = /^Program data: (.+)$/.exec(line)
            if (!m) continue
            const ev = program.coder.events.decode(m[1]) as { name: string; data: Record<string, { toString(): string }> } | null
            if (ev && ev.name.toLowerCase() === 'exercised') {
              return { paid: BigInt(ev.data.paid.toString()), pairsRedeemed: BigInt(ev.data.pairsRedeemed.toString()), escrowUsdcAfter: BigInt(ev.data.escrowUsdcAfter.toString()) }
            }
          }
          return null
        }
      } catch {
        // retry
      }
      await sleep(700)
    }
    return null
  }
}
