// End-to-end smoke of ChainRageQuitClient on devnet with throwaway wallets (SOL comes from and returns to the builder key).
//   MARKET=<pm-AMM market pda> npx tsx packages/core/scripts/chain-smoke.ts      (WAIT_RECLAIM=0 skips the post-expiry reclaim)
// Needs .keys/builder.json (or RQ_KEYS_DIR); mints collateral if the builder/faucet is the mint authority, else transfers from the builder.
import fs from 'fs'
import path from 'path'
import { AnchorProvider, Wallet } from '@anchor-lang/core'
import { Connection, Keypair, LAMPORTS_PER_SOL, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from '@solana/web3.js'
import { createAssociatedTokenAccountIdempotentInstruction, createTransferInstruction, getAssociatedTokenAddressSync, getMint, mintTo } from '@solana/spl-token'
import { PmAmmClient } from '@pm-amm/sdk'
import { PM_AMM_PROGRAM_ID, explorerTx, readOnlyPmAmm, RAGE_QUIT_PROGRAM_ID } from '../src'
import { ChainRageQuitClient } from '../../../web/src/app/rq/chainClient'

const KEYS = process.env.RQ_KEYS_DIR || path.resolve(__dirname, '../../../.keys')
const load = (f: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(path.join(KEYS, f), 'utf8'))))
const conn = new Connection(process.env.RPC_URL || 'https://api.devnet.solana.com', 'confirmed')
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))
const U = 1_000_000n
const fmt = (n: bigint) => (Number(n) / 1e6).toFixed(4)
const links: string[] = []
const log = (s: string) => console.log(s)
const note = (what: string, sig: string) => {
  links.push(`${what}: ${explorerTx(sig)}`)
  log(`  ${what}: ${explorerTx(sig)}`)
}

const builder = load('builder.json')
const market = new PublicKey(process.env.MARKET!)
const wallets = { uw: Keypair.generate(), a: Keypair.generate(), b: Keypair.generate() }
// SMOKE_KEYS=<file>: keep the throwaway keys so a killed run can still be swept by hand (never commit that file).
if (process.env.SMOKE_KEYS) fs.writeFileSync(process.env.SMOKE_KEYS, JSON.stringify(Object.values(wallets).map((k) => Array.from(k.secretKey))))

function rq(kp: Keypair) {
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: 'confirmed', preflightCommitment: 'confirmed' })
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const w: any = { connection: conn, provider, publicKey: kp.publicKey, refresh: async () => {} }
  return { client: new ChainRageQuitClient({ getWallet: () => w }), provider }
}

async function bal(mint: PublicKey, owner: PublicKey): Promise<bigint> {
  try {
    return BigInt((await conn.getTokenAccountBalance(getAssociatedTokenAddressSync(mint, owner))).value.amount)
  } catch {
    return 0n
  }
}

async function main() {
  log(`program ${RAGE_QUIT_PROGRAM_ID.toBase58()} executable=${(await conn.getAccountInfo(RAGE_QUIT_PROGRAM_ID))?.executable}`)
  const m = (await readOnlyPmAmm(conn).fetchMarket(market))!
  const endTs = Number(m.endTs.toString())
  const collateral = m.collateralMint
  log(`market ${market.toBase58()} end in ${endTs - Math.floor(Date.now() / 1000)}s collateral ${collateral.toBase58()} resolved=${m.resolved}`)
  const authority = (await getMint(conn, collateral)).mintAuthority
  log(`mint authority ${authority?.toBase58()}`)
  let minter: Keypair | null = null
  if (authority?.equals(builder.publicKey)) minter = builder
  else {
    try {
      const f = load('faucet.json')
      if (authority && f.publicKey.equals(authority)) minter = f
    } catch {
      /* none */
    }
  }

  // --- fund
  log('\n[fund]')
  for (const [name, kp] of Object.entries(wallets)) {
    const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: builder.publicKey, toPubkey: kp.publicKey, lamports: 0.05 * LAMPORTS_PER_SOL }))
    const sig = await sendAndConfirmTransaction(conn, tx, [builder])
    log(`  ${name} ${kp.publicKey.toBase58()} +0.05 SOL ${sig.slice(0, 8)}`)
  }
  const want: [Keypair, bigint][] = [
    [wallets.uw, 15n * U],
    [wallets.a, 30n * U],
    [wallets.b, 30n * U],
  ]
  for (const [kp, amt] of want) {
    const ata = getAssociatedTokenAddressSync(collateral, kp.publicKey)
    const tx = new Transaction().add(createAssociatedTokenAccountIdempotentInstruction(builder.publicKey, ata, kp.publicKey, collateral))
    await sendAndConfirmTransaction(conn, tx, [builder])
    if (minter) await mintTo(conn, builder, collateral, ata, minter, amt)
    else {
      const from = getAssociatedTokenAddressSync(collateral, builder.publicKey)
      await sendAndConfirmTransaction(conn, new Transaction().add(createTransferInstruction(from, ata, builder.publicKey, amt)), [builder])
    }
  }
  log(`  collateral funded (${minter ? 'minted' : 'transferred from builder'})`)

  // --- holders buy tokens on pm-AMM
  log('\n[pm-AMM swaps]')
  const aRq = rq(wallets.a), bRq = rq(wallets.b), uwRq = rq(wallets.uw)
  const pmA = PmAmmClient.fromProvider(aRq.provider, PM_AMM_PROGRAM_ID, collateral)
  const pmB = PmAmmClient.fromProvider(bRq.provider, PM_AMM_PROGRAM_ID, collateral)
  note('A swap usdcToYes', await pmA.send.swap(market, 'usdcToYes', 25_000_000, 1))
  note('B swap usdcToNo', await pmB.send.swap(market, 'usdcToNo', 25_000_000, 1))
  const yesBal = await bal(pmA.yesMint(market), wallets.a.publicKey)
  const noBal = await bal(pmB.noMint(market), wallets.b.publicKey)
  log(`  A YES ${fmt(yesBal)}  B NO ${fmt(noBal)}`)
  let N = yesBal < noBal ? yesBal : noBal
  if (N > 20n * U) N = 20n * U
  log(`  N = ${fmt(N)}`)

  // --- underwriter creates offer + deposit
  log('\n[create_offer + deposit]')
  const expiry = Math.min(endTs - 5, Math.floor(Date.now() / 1000) + 170)
  const deposit = (N * 400_000n) / U + 1_000_000n
  const { offer, tx: ctx } = await uwRq.client.createOffer({
    market: market.toBase58(),
    marketEndTs: endTs,
    kYes: 400_000n,
    kNo: 400_000n,
    premiumYes: 40_000n,
    premiumNo: 40_000n,
    capYes: N,
    capNo: N,
    expiryTs: expiry,
    initialDeposit: deposit,
  })
  note(`createOffer ${offer}`, ctx.signature)
  let ov = (await uwRq.client.getOffer(offer))!
  log(`  escrow ${fmt(ov.escrowUsdc)} required ${fmt(ov.required)} withdrawable ${fmt(ov.withdrawable)}`)
  const listed = await uwRq.client.listOffers(market.toBase58())
  log(`  listOffers(market) -> ${listed.length} offer(s), contains new: ${listed.some((o) => o.address === offer)}`)

  // --- rights
  log('\n[buy_right]')
  note('A buyRight YES', (await aRq.client.buyRight(offer, 'yes', N)).signature)
  note('B buyRight NO', (await bRq.client.buyRight(offer, 'no', N)).signature)
  ov = (await uwRq.client.getOffer(offer))!
  log(`  out yes ${fmt(ov.outYes)} no ${fmt(ov.outNo)} required ${fmt(ov.required)} escrow ${fmt(ov.escrowUsdc)} withdrawable ${fmt(ov.withdrawable)}`)
  log(`  A right: ${JSON.stringify(await aRq.client.getRight(offer, wallets.a.publicKey.toBase58()), (_, v) => (typeof v === 'bigint' ? v.toString() : v))}`)

  // --- withdraw below reserve rejected
  log('\n[withdraw above reserve -> InsufficientReserve]')
  try {
    await uwRq.client.withdraw(offer, ov.withdrawable + 1n)
    log('  !! UNEXPECTED: withdraw succeeded')
  } catch (e) {
    log(`  rejected: code=${(e as { code?: string }).code} msg=${(e as Error).message}`)
  }
  try {
    await aRq.client.withdraw(offer, 1n)
    log('  !! UNEXPECTED: stranger withdraw succeeded')
  } catch (e) {
    log(`  stranger withdraw rejected: code=${(e as { code?: string }).code}`)
  }

  // --- exercise YES, then NO (redeem_pair)
  log('\n[exercise]')
  const e1 = await aRq.client.exercise(offer, 'yes', N)
  note('A exercise YES', e1.signature)
  log(`  paid ${fmt(e1.paid)} pairs ${fmt(e1.pairsRedeemed)} escrowAfter ${fmt(e1.escrowUsdcAfter)}`)
  const e2 = await bRq.client.exercise(offer, 'no', N)
  note('B exercise NO (redeem_pair)', e2.signature)
  log(`  paid ${fmt(e2.paid)} pairs ${fmt(e2.pairsRedeemed)} escrowAfter ${fmt(e2.escrowUsdcAfter)}`)
  ov = (await uwRq.client.getOffer(offer))!
  log(`  offer pairsRedeemed ${fmt(ov.pairsRedeemed)} escrow ${fmt(ov.escrowUsdc)} yes ${fmt(ov.escrowYes)} no ${fmt(ov.escrowNo)} required ${fmt(ov.required)}`)

  // --- reclaim after expiry
  if (process.env.WAIT_RECLAIM !== '0') {
    log('\n[reclaim]')
    try {
      await uwRq.client.reclaim(offer)
      log('  !! UNEXPECTED: reclaim before expiry succeeded')
    } catch (e) {
      log(`  early reclaim rejected: code=${(e as { code?: string }).code}`)
    }
    const wait = expiry - Math.floor(Date.now() / 1000) + 3
    if (wait > 0) {
      log(`  waiting ${wait}s for expiry...`)
      await sleep(wait * 1000)
    }
    note('reclaim', (await uwRq.client.reclaim(offer)).signature)
    ov = (await uwRq.client.getOffer(offer))!
    log(`  after reclaim: escrow ${fmt(ov.escrowUsdc)} / yes ${fmt(ov.escrowYes)} / no ${fmt(ov.escrowNo)} (missing ATAs read 0)`)
    log(`  uw collateral ${fmt(await bal(collateral, wallets.uw.publicKey))}`)
  }
}

main()
  .catch((e) => {
    console.error('SMOKE FAILED', e)
    process.exitCode = 1
  })
  .finally(async () => {
    // sweep SOL back to the builder
    for (const kp of Object.values(wallets)) {
      try {
        const b = await conn.getBalance(kp.publicKey)
        if (b > 10_000) {
          const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: builder.publicKey, lamports: b - 5_000 }))
          await sendAndConfirmTransaction(conn, tx, [kp])
        }
      } catch (e) {
        console.error('sweep failed', kp.publicKey.toBase58(), (e as Error).message)
      }
    }
    console.log('\nLINKS\n' + links.join('\n'))
  })
