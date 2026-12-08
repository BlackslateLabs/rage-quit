/**
 * seed-demo: set up the demo on devnet (SPEC section 5): a real pm-AMM market, a rage_quit offer, and the seeded
 * "YES holder already quit" state so the escrow holds YES inventory and a later NO quitter nets via redeem_pair.
 *
 *   npx tsx scripts/seed-demo.ts [--duration 3600 | --end-ts <unix|ISO>] [--liquidity 500] [--rights 1000]
 *       [--seed-yes-exercise <n>] [--offer-caps <n>] [--deposit <usdc>] [--expiry-buffer 60] [--exercise-no]
 *       [--name "..."] [--strike 150] [--price-bps 5000] [--out <file>] [--publish-demo] [--market <pda>]
 *       [--wait-program]
 *
 *   --duration       market length in seconds (>= 300 pm-AMM minimum, <= 30 days maximum). default 3600
 *   --end-ts         instead of --duration: market end as unix seconds or ISO date (duration = end - now)
 *   --liquidity      builder's initial pool deposit in USDC. default 500 (small, so slippage is visible)
 *   --rights         tokens per side the NO holder buys rights for (and the default offer cap per side). default 1000
 *   --seed-yes-exercise  how many YES the seeded YES holder swaps for, buys rights on and EXERCISES. default = --rights
 *   --offer-caps     cap per side on the offer (cap_yes = cap_no). default = max(--rights, --seed-yes-exercise)
 *   --deposit        underwriter's USDC deposit into escrow. default = 0.40 * max(seed-yes, rights) (the SPEC reserve:
 *                    $400 for 1,000/1,000 instead of the naive $800)
 *   --expiry-buffer  offer expiry = market end - this many seconds. default 60
 *   --exercise-no    also exercise the NO holder's rights (fires redeem_pair against the seeded YES inventory).
 *                    Default: NO rights are bought but NOT exercised, so the demo/video can exercise live.
 *   --name           market name (<= 64 bytes). default: "Will SOL close above $<strike> at HH:MM UTC?"
 *   --out            write the machine-readable result here (default <RQ_KEYS_DIR>/demo-latest.json)
 *   --publish-demo   also write the public result to deployments/devnet.json under the "demo" key (commit that file)
 *   --market <pda>   reuse an existing pm-AMM market (skip creation) e.g. to retry after a failure
 *   --wait-program   poll (60 s) until the rage_quit program is executable on devnet instead of failing fast
 *
 * Env: RQ_KEYS_DIR (default <repo>/.keys), RPC_URL, RQ_COLLATERAL=own (use our own mock-USDC mint instead of
 *      the pm-AMM-faucet mUSDC; needed when the faucet is capped, and for sizes beyond one faucet claim).
 *
 * Wallets (keys in RQ_KEYS_DIR): builder (market authority, resolves later), holder-yes, holder-no, underwriter.
 * Output: every address + Solscan link on stdout, <out> (no secrets), and optionally deployments/devnet.json.
 *
 * Reserve walk-through (k = 0.40 both sides): YES holder buys N YES rights (required 0.4N, deposit covers it), exercises
 * them (escrow pays 0.4N, takes N YES), then NO rights are bought: required = max(0, 0.4M - min(N, M)). A later NO
 * quitter pairs against the escrow's YES inventory through pm-AMM redeem_pair: $400 of collateral instead of $800.
 */
import fs from "fs";
import path from "path";
import crypto from "crypto";
import { ComputeBudgetProgram, Keypair, PublicKey } from "@solana/web3.js";
import { getAssociatedTokenAddressSync, TOKEN_PROGRAM_ID } from "@solana/spl-token";
import { AnchorProvider, BN, Program, Wallet, type Idl } from "@anchor-lang/core";
import {
  APP_URL,
  PM_AMM_PROGRAM_ID,
  USDC,
  balances,
  collateralMint,
  decodeMarketName,
  ensureOwnMint,
  explorerAccount,
  explorerTx,
  fmt,
  fundWallet,
  getConnection,
  isOwnCollateral,
  keysDir,
  loadOrCreateKeypair,
  logAddr,
  logTx,
  marketState,
  nowSecs,
  parseArgs,
  pmAmmClientFor,
  printBalances,
  run,
  sleep,
  solBalance,
  usdcBalance,
} from "./lib/devnet";
import { costToBuy, quoteBuy } from "./lib/ammQuote";
import type { PmAmmClient } from "@pm-amm/sdk";

const RAGE_QUIT_ID = new PublicKey("4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb");
const STRIKE_YES = 400_000; // 0.40, micro-USDC per token
const STRIKE_NO = 400_000;
const PREMIUM = 40_000; // 4 cents per token (SPEC says ~3-5c)
const MAX_DURATION = 30 * 86_400; // pm-AMM: 5 min <= market duration <= 30 days

interface Ctx {
  conn: ReturnType<typeof getConnection>;
  builder: Keypair;
  holderYes: Keypair;
  holderNo: Keypair;
  underwriter: Keypair;
  market: PublicKey;
  marketId: number;
  endTs: number;
  mint: PublicKey;
  sigs: Record<string, string>;
}

const tok = (n: number) => new BN(Math.round(n * USDC)); // whole tokens -> raw u64
const ceilPay = (amount: number, k: number) => Math.ceil((amount * USDC * k) / 1_000_000);

// ---------------------------------------------------------------------------
// pm-AMM half
// ---------------------------------------------------------------------------

/** Cost (raw USDC) a holder needs to swap into `tokens` of `side` from the live pool, with 1% headroom. */
async function swapCost(ctx: Ctx, tokens: number, side: "yes" | "no", label: string) {
  const client = pmAmmClientFor(ctx.builder, ctx.conn, ctx.mint);
  const st = marketState((await client.fetchMarket(ctx.market))!);
  const c = costToBuy(st.x, st.y, st.lEff, tokens * USDC, side);
  if (!c.ok) throw new Error(`${label}: pool too shallow to deliver ${tokens} ${side.toUpperCase()}; raise --liquidity or lower the size`);
  return Math.ceil(c.usdc * 1.01);
}

/** Holder swaps USDC into >= `tokens` of `side`, sized from the live pool state. */
async function holderBuysSide(ctx: Ctx, holder: Keypair, side: "yes" | "no", tokens: number, label: string) {
  const client = pmAmmClientFor(holder, ctx.conn, ctx.mint);
  const st = marketState((await client.fetchMarket(ctx.market))!);
  const want = tokens * USDC;
  const c = costToBuy(st.x, st.y, st.lEff, want, side);
  if (!c.ok) throw new Error(`${label}: pool too shallow to deliver ${tokens} ${side.toUpperCase()}; raise --liquidity or lower the size`);
  const amountIn = Math.ceil(c.usdc * 1.01); // 1% headroom over the quote
  const have = await usdcBalance(ctx.conn, holder.publicKey);
  console.log(
    `  ${label}: want ${tokens.toLocaleString()} ${side.toUpperCase()}, quote cost ${fmt(c.usdc)} (+1% headroom => ${fmt(amountIn)}), wallet has ${fmt(have)}`,
  );
  if (have < BigInt(amountIn)) throw new Error(`${label}: wallet has ${fmt(have)} but the swap needs ${fmt(amountIn)}`);
  const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
  const q = quoteBuy(st.x, st.y, st.lEff, amountIn, side);
  const sig = await client.send.swap(ctx.market, dir, amountIn, Math.floor(want * 0.99));
  ctx.sigs[`${label}.${dir}`] = sig;
  logTx(`${label} ${dir} ${fmt(amountIn)} (quote ${fmt(q.tokens)} ${side.toUpperCase()})`, sig);
  await sleep(1500);
  const b = await balances(ctx.conn, client, ctx.market, holder.publicKey);
  printBalances(label, b);
  return b;
}

// ---------------------------------------------------------------------------
// rage_quit half (Anchor, idls/rage_quit.json)
// ---------------------------------------------------------------------------

function rageQuitProgram(kp: Keypair, conn: ReturnType<typeof getConnection>) {
  const idl = JSON.parse(fs.readFileSync(path.resolve(__dirname, "../idls/rage_quit.json"), "utf8")) as Idl;
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  return new Program(idl, provider) as any; // dynamic IDL: skip generated types
}

const u64Nonce = () => new BN(crypto.randomBytes(8));
const nonceLe = (n: BN) => n.toArrayLike(Buffer, "le", 8);
const offerPda = (market: PublicKey, underwriter: PublicKey, nonce: BN) =>
  PublicKey.findProgramAddressSync([Buffer.from("offer"), market.toBuffer(), underwriter.toBuffer(), nonceLe(nonce)], RAGE_QUIT_ID)[0];
const rightPda = (offer: PublicKey, holder: PublicKey) =>
  PublicKey.findProgramAddressSync([Buffer.from("right"), offer.toBuffer(), holder.toBuffer()], RAGE_QUIT_ID)[0];

async function waitForProgram(conn: ReturnType<typeof getConnection>, wait: boolean) {
  for (let i = 0; ; i++) {
    const info = await conn.getAccountInfo(RAGE_QUIT_ID);
    if (info?.executable) return;
    if (!wait) throw new Error(`rage_quit ${RAGE_QUIT_ID.toBase58()} is not deployed on this cluster yet (pass --wait-program to poll)`);
    if (i % 5 === 0) console.log(`  waiting for rage_quit to be deployed... (${new Date().toISOString()})`);
    await sleep(60_000);
  }
}

/** Run an Anchor `.rpc()` and print the program logs if it fails. */
async function send(label: string, ctx: Ctx, fn: () => Promise<string>): Promise<string> {
  try {
    const sig = await fn();
    ctx.sigs[label] = sig;
    logTx(label, sig);
    return sig;
  } catch (e: any) {
    console.error(`\nFAILED ${label}: ${e?.message ?? e}`);
    if (e?.logs) console.error(e.logs.join("\n"));
    throw e;
  }
}

const cuLimit = (units: number) => [ComputeBudgetProgram.setComputeUnitLimit({ units })];

// ---------------------------------------------------------------------------

function parseEndTs(v: string): number {
  if (/^\d+$/.test(v)) return Number(v);
  const t = Date.parse(v);
  if (Number.isNaN(t)) throw new Error(`--end-ts must be unix seconds or an ISO date, got ${v}`);
  return Math.floor(t / 1000);
}

run(async () => {
  const { flags } = parseArgs();
  const liquidity = Number(flags.liquidity ?? 500);
  const rights = Number(flags.rights ?? 1000);
  const seedYes = Number(flags["seed-yes-exercise"] ?? rights);
  const caps = Number(flags["offer-caps"] ?? Math.max(rights, seedYes));
  const deposit = Number(flags.deposit ?? (STRIKE_YES * Math.max(seedYes, rights)) / 1_000_000);
  const expiryBuffer = Number(flags["expiry-buffer"] ?? 60);
  const exerciseNo = flags["exercise-no"] === "true";
  const strike = flags.strike ?? "150";
  const priceBps = Number(flags["price-bps"] ?? 5000);
  const duration = flags["end-ts"] ? parseEndTs(flags["end-ts"]) - nowSecs() : Number(flags.duration ?? 3600);
  if (!(duration >= 300)) throw new Error("market duration must be >= 300 s (pm-AMM minimum)");
  if (duration > MAX_DURATION) throw new Error(`market duration must be <= 30 days (${MAX_DURATION} s), got ${duration}`);
  if (seedYes > caps || rights > caps) throw new Error(`--offer-caps ${caps} must be >= --rights ${rights} and --seed-yes-exercise ${seedYes}`);
  if (deposit < 0.4 * seedYes) throw new Error(`--deposit ${deposit} is below the reserve for ${seedYes} YES rights ($${0.4 * seedYes})`);
  const outFile = flags.out ? path.resolve(flags.out) : path.join(keysDir(), "demo-latest.json");

  const endGuess = new Date((nowSecs() + duration) * 1000);
  const hhmm = `${String(endGuess.getUTCHours()).padStart(2, "0")}:${String(endGuess.getUTCMinutes()).padStart(2, "0")}`;
  const name = flags.name ?? `Will SOL close above $${strike} at ${hhmm} UTC?`;
  if (Buffer.byteLength(name, "utf8") > 64 || name.length < 1) throw new Error(`name must be 1..64 bytes: "${name}"`);

  const conn = getConnection();
  const builder = loadOrCreateKeypair("builder");
  const holderYes = loadOrCreateKeypair("holder-yes");
  const holderNo = loadOrCreateKeypair("holder-no");
  const underwriter = loadOrCreateKeypair("underwriter");

  console.log(`== seed-demo (${isOwnCollateral() ? "OWN collateral" : "devnet mUSDC"}) ==`);
  console.log(
    `  name "${name}" | duration ${duration}s | pool $${liquidity} | NO rights ${rights} | YES seeded+exercised ${seedYes} | caps ${caps}/side | deposit $${deposit} | expiry buffer ${expiryBuffer}s`,
  );
  console.log("\naddresses:");
  logAddr("builder", builder.publicKey);
  logAddr("holder-yes", holderYes.publicKey);
  logAddr("holder-no", holderNo.publicKey);
  logAddr("underwriter", underwriter.publicKey);
  logAddr("rage_quit", RAGE_QUIT_ID);

  const sol0 = {
    builder: await solBalance(conn, builder.publicKey),
    holderYes: await solBalance(conn, holderYes.publicKey),
    holderNo: await solBalance(conn, holderNo.publicKey),
    underwriter: await solBalance(conn, underwriter.publicKey),
  };
  console.log(`  SOL before: builder ${sol0.builder.toFixed(3)}`);
  if (sol0.builder < 0.1) {
    console.error(
      `\nbuilder has ${sol0.builder.toFixed(3)} SOL. Public devnet airdrop is closed; get SOL from https://faucet.solana.com ` +
        `(GitHub login) for ${builder.publicKey.toBase58()}, or wait for the pm-AMM faucet (it also drips SOL).`,
    );
    process.exit(2);
  }

  await waitForProgram(conn, flags["wait-program"] === "true");

  if (isOwnCollateral()) await ensureOwnMint(conn, builder);
  const mint = collateralMint();
  logAddr("collateral", mint);

  const sigs: Record<string, string> = {};
  const client: PmAmmClient = pmAmmClientFor(builder, conn, mint);

  let market: PublicKey;
  let marketId: number;
  if (flags.market) {
    console.log("\n[1-2] reusing existing market (skipping fund builder + create)");
    market = new PublicKey(flags.market);
    marketId = (await client.fetchMarket(market))!.marketId.toNumber();
  } else {
    console.log("\n[1] fund builder");
    await fundWallet(conn, builder, builder, "builder", { usdc: Math.max(liquidity + 20, 100) });

    console.log("\n[2] builder creates the market");
    const created = await client.send.createMarket({
      name,
      durationSecs: duration,
      initialPriceBps: priceBps,
      depositUsdc: liquidity,
      collateralMint: mint,
    });
    sigs.createMarket = created.signature;
    market = new PublicKey(created.marketPda);
    marketId = created.marketId;
    logTx("createMarket", created.signature);
    await sleep(1500);
  }
  logAddr("market", market);
  const m = (await client.fetchMarket(market))!;
  const st = marketState(m);
  console.log(
    `  marketId ${marketId} | "${decodeMarketName(m)}" | endTs ${st.endTs} (${new Date(st.endTs * 1000).toISOString()}) | ` +
      `price ${(st.price * 100).toFixed(1)}% | reserves x=${fmt(st.x)} y=${fmt(st.y)} | L_eff ${st.lEff.toFixed(0)}`,
  );
  const appLink = `${APP_URL}/market/${marketId}`;
  console.log(`  app: ${appLink}`);
  logAddr("yes mint", m.yesMint);
  logAddr("no mint", m.noMint);

  const ctx: Ctx = { conn, builder, holderYes, holderNo, underwriter, market, marketId, endTs: st.endTs, mint, sigs };
  const expiryTs = st.endTs - expiryBuffer;
  if (expiryTs <= nowSecs()) throw new Error(`offer expiry ${expiryTs} is already past (market ends ${st.endTs}); lower --expiry-buffer or use a longer market`);

  // Size holder wallets from the live quote: swap cost + the 4c premium + headroom. SOL: ~0.1 each (budgeted).
  console.log("\n[3] fund wallets and swap holders into their side (sized from the live pool)");
  const yesCost = await swapCost(ctx, seedYes, "yes", "holder-yes");
  await fundWallet(conn, builder, holderYes, "holder-yes", { usdc: Math.ceil(yesCost / USDC + (PREMIUM * seedYes) / USDC + 20) });
  await fundWallet(conn, builder, underwriter, "underwriter", { usdc: Math.ceil(deposit + 20) });
  const bYes = await holderBuysSide(ctx, holderYes, "yes", seedYes, "holder-yes");
  const noCost = await swapCost(ctx, rights, "no", "holder-no");
  await fundWallet(conn, builder, holderNo, "holder-no", { usdc: Math.ceil(noCost / USDC + (PREMIUM * rights) / USDC + 20) });
  const bNo = await holderBuysSide(ctx, holderNo, "no", rights, "holder-no");
  const yesTokens = Math.min(seedYes, Number(bYes.yes / BigInt(USDC)));
  if (yesTokens < seedYes) console.log(`  note: holder-yes holds ${yesTokens} YES (< ${seedYes}); rights/exercise use ${yesTokens}`);

  console.log("\n[4] rage_quit: underwriter creates the offer and deposits the reserve");
  const uwProg = rageQuitProgram(underwriter, conn);
  const nonce = u64Nonce();
  const offer = offerPda(market, underwriter.publicKey, nonce);
  const escrowUsdc = getAssociatedTokenAddressSync(mint, offer, true);
  const escrowYes = getAssociatedTokenAddressSync(m.yesMint, offer, true);
  const escrowNo = getAssociatedTokenAddressSync(m.noMint, offer, true);
  logAddr("offer", offer);
  logAddr("escrow usdc", escrowUsdc);
  logAddr("escrow yes", escrowYes);
  logAddr("escrow no", escrowNo);
  console.log(`  nonce ${nonce.toString()} | k ${STRIKE_YES / 1e6}+${STRIKE_NO / 1e6} | premium ${PREMIUM / 1e6} | caps ${caps}/${caps} | expiry ${new Date(expiryTs * 1000).toISOString()}`);
  await send("create_offer", ctx, () =>
    uwProg.methods
      .createOffer(nonce, new BN(STRIKE_YES), new BN(STRIKE_NO), new BN(PREMIUM), new BN(PREMIUM), tok(caps), tok(caps), new BN(expiryTs))
      .accountsPartial({
        underwriter: underwriter.publicKey,
        market,
        collateralMint: mint,
        yesMint: m.yesMint,
        noMint: m.noMint,
        offer,
        escrowUsdc,
        escrowYes,
        escrowNo,
      })
      .rpc(),
  );
  const underwriterUsdc = getAssociatedTokenAddressSync(mint, underwriter.publicKey);
  await send("deposit", ctx, () =>
    uwProg.methods
      .deposit(tok(deposit))
      .accountsPartial({ underwriter: underwriter.publicKey, offer, underwriterUsdc, escrowUsdc, tokenProgram: TOKEN_PROGRAM_ID })
      .rpc(),
  );

  // Order matters (reserve invariant): YES rights bought AND exercised before any NO rights exist, otherwise
  // required would be max over corners = 0.4*(yes+no) and the deposit would have to be the naive amount.
  console.log(`\n[5] holder-yes buys ${yesTokens} YES rights and exercises them: escrow takes the YES, pays $${(0.4 * yesTokens).toLocaleString()}`);
  const yesProg = rageQuitProgram(holderYes, conn);
  const yesRight = rightPda(offer, holderYes.publicKey);
  const holderYesUsdc = getAssociatedTokenAddressSync(mint, holderYes.publicKey);
  const holderYesYesAta = getAssociatedTokenAddressSync(m.yesMint, holderYes.publicKey);
  const buyAccounts = (buyer: PublicKey, right: PublicKey, buyerUsdc: PublicKey) => ({
    buyer, offer, market, right, buyerUsdc, underwriterUsdc, escrowUsdc, escrowYes, escrowNo,
  });
  const exAccounts = (holder: PublicKey, right: PublicKey, holderToken: PublicKey, holderUsdc: PublicKey) => ({
    holder, offer, right, market, collateralMint: mint, yesMint: m.yesMint, noMint: m.noMint, marketVault: m.vault,
    holderToken, holderUsdc, escrowUsdc, escrowYes, escrowNo, pmAmmProgram: PM_AMM_PROGRAM_ID, tokenProgram: TOKEN_PROGRAM_ID,
  });
  await send("holder-yes.buy_right(yes)", ctx, () =>
    yesProg.methods.buyRight({ yes: {} }, tok(yesTokens)).accountsPartial(buyAccounts(holderYes.publicKey, yesRight, holderYesUsdc)).rpc(),
  );
  const yesExerciseSig = await send("holder-yes.exercise(yes)", ctx, () =>
    yesProg.methods
      .exercise({ yes: {} }, tok(yesTokens))
      .accountsPartial(exAccounts(holderYes.publicKey, yesRight, holderYesYesAta, holderYesUsdc))
      .preInstructions(cuLimit(400_000))
      .rpc(),
  );
  await sleep(1500);

  console.log(`\n[6] holder-no buys ${rights} NO rights (premium to the underwriter)${exerciseNo ? " and EXERCISES them (redeem_pair)" : " and holds them (not exercised)"}`);
  const noProg = rageQuitProgram(holderNo, conn);
  const noRight = rightPda(offer, holderNo.publicKey);
  const holderNoUsdc = getAssociatedTokenAddressSync(mint, holderNo.publicKey);
  const holderNoNoAta = getAssociatedTokenAddressSync(m.noMint, holderNo.publicKey);
  await send("holder-no.buy_right(no)", ctx, () =>
    noProg.methods.buyRight({ no: {} }, tok(rights)).accountsPartial(buyAccounts(holderNo.publicKey, noRight, holderNoUsdc)).rpc(),
  );
  let noExerciseSig: string | null = null;
  if (exerciseNo) {
    noExerciseSig = await send("holder-no.exercise(no)", ctx, () =>
      noProg.methods
        .exercise({ no: {} }, tok(rights))
        .accountsPartial(exAccounts(holderNo.publicKey, noRight, holderNoNoAta, holderNoUsdc))
        .preInstructions(cuLimit(400_000))
        .rpc(),
    );
  }
  await sleep(1500);

  const off = await uwProg.account.offer.fetch(offer);
  const bal = async (ata: PublicKey) => {
    try {
      return BigInt((await conn.getTokenAccountBalance(ata)).value.amount);
    } catch {
      return 0n;
    }
  };
  const [eU, eY, eN] = await Promise.all([bal(escrowUsdc), bal(escrowYes), bal(escrowNo)]);
  console.log("\n[7] state");
  console.log(`  escrow: USDC ${fmt(eU)} | YES ${fmt(eY)} | NO ${fmt(eN)}`);
  console.log(
    `  offer: sold ${off.soldYes}/${off.soldNo} out ${off.outYes}/${off.outNo} pairsRedeemed ${off.pairsRedeemed} | ` +
      `required reserve now: out_no ${fmt(off.outNo.toString())} NO rights vs ${fmt(eY)} YES inventory`,
  );
  const fin = marketState((await client.fetchMarket(market))!);
  const bNoFinal = await balances(conn, pmAmmClientFor(holderNo, conn, mint), market, holderNo.publicKey);
  const bYesFinal = await balances(conn, pmAmmClientFor(holderYes, conn, mint), market, holderYes.publicKey);
  printBalances("holder-yes", bYesFinal);
  printBalances("holder-no", bNoFinal);

  const solAfter = {
    builder: await solBalance(conn, builder.publicKey),
    holderYes: await solBalance(conn, holderYes.publicKey),
    holderNo: await solBalance(conn, holderNo.publicKey),
    underwriter: await solBalance(conn, underwriter.publicKey),
  };
  console.log(
    `  SOL builder ${sol0.builder.toFixed(3)} -> ${solAfter.builder.toFixed(3)} (spent ${(sol0.builder - solAfter.builder).toFixed(3)}); ` +
      `holder-yes ${solAfter.holderYes.toFixed(3)}, holder-no ${solAfter.holderNo.toFixed(3)}, underwriter ${solAfter.underwriter.toFixed(3)}`,
  );

  const links = Object.fromEntries(Object.entries(sigs).map(([k, v]) => [k, explorerTx(v)]));
  const out = {
    createdAt: new Date().toISOString(),
    collateral: isOwnCollateral() ? "own" : "musdc",
    collateralMint: mint.toBase58(),
    rageQuitProgram: RAGE_QUIT_ID.toBase58(),
    market: market.toBase58(),
    marketId,
    name: decodeMarketName(m),
    endTs: st.endTs,
    endIso: new Date(st.endTs * 1000).toISOString(),
    offerExpiryTs: expiryTs,
    yesMint: m.yesMint.toBase58(),
    noMint: m.noMint.toBase58(),
    vault: m.vault.toBase58(),
    appLink,
    offer: {
      pda: offer.toBase58(),
      nonce: nonce.toString(),
      underwriter: underwriter.publicKey.toBase58(),
      kYes: STRIKE_YES,
      kNo: STRIKE_NO,
      premium: PREMIUM,
      capPerSide: caps,
      deposit,
      escrowUsdc: escrowUsdc.toBase58(),
      escrowYes: escrowYes.toBase58(),
      escrowNo: escrowNo.toBase58(),
      escrowAfterSeeding: { usdcRaw: eU.toString(), yesRaw: eY.toString(), noRaw: eN.toString() },
      outstanding: { yes: off.outYes.toString(), no: off.outNo.toString() },
      pairsRedeemed: off.pairsRedeemed.toString(),
    },
    wallets: {
      builder: builder.publicKey.toBase58(),
      "holder-yes": holderYes.publicKey.toBase58(),
      "holder-no": holderNo.publicKey.toBase58(),
      underwriter: underwriter.publicKey.toBase58(),
    },
    params: { duration, liquidityUsdc: liquidity, noRights: rights, seedYesExercise: yesTokens, capPerSide: caps, depositUsdc: deposit, expiryBuffer, exerciseNo, initialPriceBps: priceBps },
    priceAfterSeedingBps: Math.round(fin.price * 10_000),
    holderBalancesRaw: {
      "holder-yes": { yes: bYes.yes.toString(), no: bYes.no.toString(), usdc: bYes.usdc.toString() },
      "holder-no": { yes: bNo.yes.toString(), no: bNo.no.toString(), usdc: bNo.usdc.toString() },
    },
    signatures: sigs,
    links,
    yesExerciseTx: yesExerciseSig,
    noExerciseTx: noExerciseSig,
    solSpentBuilder: Number((sol0.builder - solAfter.builder).toFixed(4)),
    keysDirNote: "wallet keypairs are NOT in this file; they live in the keys dir",
  };
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  fs.writeFileSync(outFile, JSON.stringify(out, null, 2));
  console.log(`\nwrote ${outFile}`);

  if (flags["publish-demo"] === "true") {
    const file = path.resolve(__dirname, "../deployments/devnet.json");
    const cur = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : {};
    cur.demo = {
      kind: "judge market (long-lived)",
      updatedAt: out.createdAt,
      marketPda: out.market,
      marketId,
      marketName: out.name,
      endTs: out.endTs,
      endIso: out.endIso,
      collateralMint: out.collateralMint,
      collateral: out.collateral,
      yesMint: out.yesMint,
      noMint: out.noMint,
      vault: out.vault,
      pmAmmAppLink: appLink,
      marketSolscan: explorerAccount(out.market),
      offer: {
        pda: out.offer.pda,
        solscan: explorerAccount(out.offer.pda),
        nonce: out.offer.nonce,
        underwriter: out.offer.underwriter,
        kYes: STRIKE_YES,
        kNo: STRIKE_NO,
        premium: PREMIUM,
        capPerSide: caps,
        depositUsdc: deposit,
        expiryTs,
        expiryIso: new Date(expiryTs * 1000).toISOString(),
        escrowUsdc: out.offer.escrowUsdc,
        escrowYes: out.offer.escrowYes,
        escrowNo: out.offer.escrowNo,
      },
      seededHolders: { "holder-yes": holderYes.publicKey.toBase58(), "holder-no": holderNo.publicKey.toBase58() },
      seeded: { yesRightsBoughtAndExercised: yesTokens, noRightsBoughtNotExercised: exerciseNo ? 0 : rights },
      txs: Object.fromEntries(Object.entries(sigs).map(([k, v]) => [k, { signature: v, solscan: explorerTx(v) }])),
    };
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(cur, null, 2) + "\n");
    console.log(`wrote ${file} (demo key)`);
  }
  console.log(`resolve later (builder signs, only after endTs ${out.endIso}):\n  npx tsx scripts/resolve-market.ts ${market.toBase58()} yes|no`);
  console.log(`point the app at it: VITE_DEMO_MARKET=${market.toBase58()}${isOwnCollateral() ? ` VITE_COLLATERAL_MINT=${mint.toBase58()}` : ""} npm run dev`);
});
