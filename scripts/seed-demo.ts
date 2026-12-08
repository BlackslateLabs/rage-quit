/**
 * seed-demo: set up the demo on devnet (SPEC section 5). pm-AMM half is real; rage_quit half is TODO (needs the IDL).
 *
 *   npx tsx scripts/seed-demo.ts [--duration 3600] [--liquidity 500] [--rights 1000] [--name "..."] [--strike 150] [--price-bps 5000]
 *
 *   --duration  market length in seconds (>= 300, pm-AMM minimum). default 3600
 *   --liquidity builder's initial pool deposit in USDC. default 500 (small, so slippage is visible)
 *   --rights    tokens per side the holders will own (and the offer's cap per side). default 1000
 *   --name      market name (<= 64 bytes). default: "Will SOL close above $<strike> at HH:MM UTC?"
 *   --strike    only used by the default name. default 150
 *
 * Env: RQ_KEYS_DIR (default <repo>/.keys), RPC_URL, RQ_COLLATERAL=own (use our own mock-USDC mint instead of
 *      the pm-AMM-faucet mUSDC; needed when the faucet is capped, and for sizes beyond one faucet claim).
 *
 * Wallets (keys in RQ_KEYS_DIR): builder (market authority, resolves later), holder-yes, holder-no, underwriter.
 * Output: every address + explorer link on stdout, and <RQ_KEYS_DIR>/demo-latest.json (machine readable).
 */
import fs from "fs";
import path from "path";
import { Keypair, PublicKey } from "@solana/web3.js";
import {
  USDC,
  balances,
  collateralMint,
  decodeMarketName,
  ensureOwnMint,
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

const STRIKE_YES = 400_000; // 0.40, micro-USDC per token
const STRIKE_NO = 400_000;
const PREMIUM = 40_000; // 4 cents per token (SPEC says ~3-5c)
const EXPIRY_BUFFER_SECS = 60; // offer expiry = market end - 60s

interface Ctx {
  conn: ReturnType<typeof getConnection>;
  builder: Keypair;
  holderYes: Keypair;
  holderNo: Keypair;
  underwriter: Keypair;
  market: PublicKey;
  marketId: number;
  endTs: number;
  rights: number; // tokens per side (whole tokens)
  mint: PublicKey;
  sigs: Record<string, string>;
}

// ---------------------------------------------------------------------------
// pm-AMM half (real)
// ---------------------------------------------------------------------------

/** Holder swaps USDC into exactly ~`rights` tokens of `side`, sized from the live pool state. */
async function holderBuysSide(ctx: Ctx, holder: Keypair, side: "yes" | "no", label: string) {
  const client = pmAmmClientFor(holder, ctx.conn, ctx.mint);
  const m = (await client.fetchMarket(ctx.market))!;
  const st = marketState(m);
  const want = ctx.rights * USDC;
  const c = costToBuy(st.x, st.y, st.lEff, want, side);
  if (!c.ok) throw new Error(`${label}: pool too shallow to deliver ${ctx.rights} ${side.toUpperCase()}; raise --liquidity or lower --rights`);
  const amountIn = Math.ceil(c.usdc * 1.01); // 1% headroom over the quote
  const have = await usdcBalance(ctx.conn, holder.publicKey);
  const premiumBudget = BigInt(Math.ceil((PREMIUM * ctx.rights))); // later: premium for the rights
  console.log(
    `  ${label}: want ${ctx.rights} ${side.toUpperCase()}, quote cost ${fmt(c.usdc)} (+1% headroom => ${fmt(amountIn)}), ` +
      `wallet has ${fmt(have)}, premium reserve needed ${fmt(premiumBudget)}`,
  );
  if (have < BigInt(amountIn) + premiumBudget) {
    console.log(`  WARNING ${label}: balance is below swap cost + premium; swap may still work but buying rights later would fail`);
  }
  const dir = side === "yes" ? "usdcToYes" : "usdcToNo";
  const minOut = Math.floor(want * 0.99);
  const q = quoteBuy(st.x, st.y, st.lEff, amountIn, side);
  const sig = await client.send.swap(ctx.market, dir, amountIn, minOut);
  ctx.sigs[`${label}.${dir}`] = sig;
  logTx(`${label} ${dir} ${fmt(amountIn)} (quote ${fmt(q.tokens)} ${side.toUpperCase()})`, sig);
  await sleep(1500);
  const b = await balances(ctx.conn, client, ctx.market, holder.publicKey);
  printBalances(label, b);
  return b;
}

// ---------------------------------------------------------------------------
// rage_quit half: TODO, blocked on the program IDL (idls/rage_quit.json from priyanshu/program)
// Intended arguments are from docs/INTERFACE.md; nothing below is faked.
// ---------------------------------------------------------------------------

/** TODO(IDL): underwriter calls create_offer. */
function todoCreateOffer(ctx: Ctx) {
  const args = {
    nonce: 0, // u64; bump per offer
    k_yes: STRIKE_YES,
    k_no: STRIKE_NO, // k_yes + k_no <= 1_000_000
    premium_yes: PREMIUM,
    premium_no: PREMIUM,
    cap_yes: ctx.rights * USDC,
    cap_no: ctx.rights * USDC,
    expiry_ts: ctx.endTs - EXPIRY_BUFFER_SECS,
  };
  // accounts: underwriter (signer), market, collateral_mint, yes_mint, no_mint, offer PDA
  //   ["offer", market, underwriter, nonce_le_u64], escrow_usdc/yes/no ATAs owned by offer, token/ata/system programs.
  console.log("  TODO create_offer (blocked on IDL), intended args:", JSON.stringify(args));
  return args;
}

/** TODO(IDL): underwriter deposits k * rights (== $400 for 1000/1000 at 40c) into escrow_usdc. */
function todoDeposit(ctx: Ctx) {
  const amount = Math.floor((STRIKE_YES * ctx.rights * USDC) / 1_000_000); // = max(k_yes*cap_yes, k_no*cap_no) naive/2 => "required" reserve
  console.log(`  TODO deposit(${amount}) = $${amount / USDC} into escrow_usdc (blocked on IDL). Required reserve for ${ctx.rights}/${ctx.rights} at 40c is $${amount / USDC} (naive would be $${(2 * amount) / USDC}).`);
  return { amount };
}

/** TODO(IDL): each holder calls buy_right(side, amount); premium goes straight to the underwriter's USDC ATA. */
function todoBuyRights(ctx: Ctx) {
  const amount = ctx.rights * USDC;
  console.log(
    `  TODO buy_right({yes:{}}, ${amount}) by holder-yes and buy_right({no:{}}, ${amount}) by holder-no (blocked on IDL). ` +
      `Premium each: ceil(${amount} * ${PREMIUM} / 1e6) = ${Math.ceil((amount * PREMIUM) / 1_000_000)} micro-USDC`,
  );
  return { side_yes_amount: amount, side_no_amount: amount };
}

// ---------------------------------------------------------------------------

run(async () => {
  const { flags } = parseArgs();
  const duration = Number(flags.duration ?? 3600);
  const liquidity = Number(flags.liquidity ?? 500);
  const rights = Number(flags.rights ?? 1000);
  const strike = flags.strike ?? "150";
  const priceBps = Number(flags["price-bps"] ?? 5000);
  if (!(duration >= 300)) throw new Error("--duration must be >= 300 (pm-AMM minimum)");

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
  console.log(`  name "${name}" | duration ${duration}s | pool deposit $${liquidity} | rights ${rights}/side`);
  console.log("\naddresses:");
  logAddr("builder", builder.publicKey);
  logAddr("holder-yes", holderYes.publicKey);
  logAddr("holder-no", holderNo.publicKey);
  logAddr("underwriter", underwriter.publicKey);

  const builderSol = await solBalance(conn, builder.publicKey);
  if (builderSol < 0.1) {
    console.error(
      `\nbuilder has ${builderSol.toFixed(3)} SOL. Public devnet airdrop is closed; get SOL from https://faucet.solana.com ` +
        `(GitHub login) for ${builder.publicKey.toBase58()}, or wait for the pm-AMM faucet (it also drips SOL).`,
    );
    process.exit(2);
  }

  if (isOwnCollateral()) await ensureOwnMint(conn, builder);
  const mint = collateralMint();
  logAddr("collateral", mint);

  // Per-wallet needs (USDC). Faucet gives 1000; own mode mints exactly what's needed.
  console.log("\n[1] fund wallets");
  const buyHeadroom = rights * 0.75 + 50; // rough: a YES buy from a $500+ pool is ~60c/token
  await fundWallet(conn, builder, builder, "builder", { usdc: Math.max(liquidity + 20, 100) });
  await fundWallet(conn, builder, holderYes, "holder-yes", { usdc: Math.ceil(buyHeadroom + PREMIUM * rights / USDC + 20) });
  await fundWallet(conn, builder, holderNo, "holder-no", { usdc: Math.ceil(buyHeadroom + PREMIUM * rights / USDC + 20) });
  await fundWallet(conn, builder, underwriter, "underwriter", { usdc: Math.ceil((STRIKE_YES * rights) / 1_000_000 + 50) });

  const sigs: Record<string, string> = {};
  const client: PmAmmClient = pmAmmClientFor(builder, conn, mint);

  console.log("\n[2] builder creates the market");
  const created = await client.send.createMarket({
    name,
    durationSecs: duration,
    initialPriceBps: priceBps,
    depositUsdc: liquidity,
    collateralMint: mint,
  });
  sigs.createMarket = created.signature;
  const market = new PublicKey(created.marketPda);
  logTx("createMarket", created.signature);
  logAddr("market", market);
  await sleep(1500);
  const m = (await client.fetchMarket(market))!;
  const st = marketState(m);
  console.log(
    `  marketId ${created.marketId} | "${decodeMarketName(m)}" | endTs ${st.endTs} (${new Date(st.endTs * 1000).toISOString()}) | ` +
      `price ${(st.price * 100).toFixed(1)}% | reserves x=${fmt(st.x)} y=${fmt(st.y)} | L_eff ${st.lEff.toFixed(0)}`,
  );
  console.log(`  app: https://pm-amm-devnet.vercel.app/market/${created.marketId}`);
  logAddr("yes mint", m.yesMint);
  logAddr("no mint", m.noMint);

  const ctx: Ctx = { conn, builder, holderYes, holderNo, underwriter, market, marketId: created.marketId, endTs: st.endTs, rights, mint, sigs };

  console.log("\n[3] holders swap into their side (sized from the live pool)");
  const bYes = await holderBuysSide(ctx, holderYes, "yes", "holder-yes");
  const bNo = await holderBuysSide(ctx, holderNo, "no", "holder-no");

  console.log("\n[4] rage_quit half (TODO: blocked on IDL)");
  const planOffer = todoCreateOffer(ctx);
  const planDeposit = todoDeposit(ctx);
  const planRights = todoBuyRights(ctx);

  const mm = (await client.fetchMarket(market))!;
  const fin = marketState(mm);
  const out = {
    createdAt: new Date().toISOString(),
    collateral: isOwnCollateral() ? "own" : "musdc",
    collateralMint: mint.toBase58(),
    market: market.toBase58(),
    marketId: created.marketId,
    name,
    endTs: st.endTs,
    endIso: new Date(st.endTs * 1000).toISOString(),
    offerExpiryTs: st.endTs - EXPIRY_BUFFER_SECS,
    yesMint: m.yesMint.toBase58(),
    noMint: m.noMint.toBase58(),
    vault: m.vault.toBase58(),
    wallets: {
      builder: builder.publicKey.toBase58(),
      "holder-yes": holderYes.publicKey.toBase58(),
      "holder-no": holderNo.publicKey.toBase58(),
      underwriter: underwriter.publicKey.toBase58(),
    },
    params: { duration, liquidityUsdc: liquidity, rightsPerSide: rights, initialPriceBps: priceBps },
    priceAfterSeedingBps: Math.round(fin.price * 10_000),
    holderBalancesRaw: {
      "holder-yes": { yes: bYes.yes.toString(), no: bYes.no.toString(), usdc: bYes.usdc.toString() },
      "holder-no": { yes: bNo.yes.toString(), no: bNo.no.toString(), usdc: bNo.usdc.toString() },
    },
    signatures: sigs,
    rageQuit: { status: "TODO: blocked on IDL", createOffer: planOffer, deposit: planDeposit, buyRights: planRights },
    keysDirNote: "wallet keypairs are NOT in this file; they live next to it in the keys dir",
  };
  const file = path.join(keysDir(), "demo-latest.json");
  fs.writeFileSync(file, JSON.stringify(out, null, 2));
  console.log(`\nwrote ${file}`);
  console.log(`resolve later (builder signs, only after endTs ${out.endIso}):\n  npx tsx scripts/resolve-market.ts ${market.toBase58()} yes|no`);
});
