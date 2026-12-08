/**
 * Gate 0 on devnet: prove the pm-AMM primitives Rage Quit depends on.
 *
 *   npx tsx scripts/gate0.ts
 *
 * builder wallet -> faucet -> createMarket (900s, 50 mUSDC) -> swap usdcToYes + usdcToNo
 * -> redeemPair(min(yes,no)) -> show 1 YES + 1 NO = 1 mUSDC (no fee) with before/after balances
 * -> sell the leftover side on the AMM and compare with our local sell quote (validates quoteSell)
 * -> fetchAllMarkets(443), count active markets.
 *
 * Env: RQ_KEYS_DIR (default <repo>/.keys), RPC_URL.
 */
import fs from "fs";
import path from "path";
import { PublicKey } from "@solana/web3.js";
import {
  USDC,
  balances,
  decodeMarketName,
  ensureOwnMint,
  fundWallet,
  isOwnCollateral,
  solBalance,
  fmt,
  getConnection,
  keysDir,
  loadOrCreateKeypair,
  logAddr,
  logTx,
  marketState,
  nowSecs,
  pmAmmClientFor,
  printBalances,
  run,
  sleep,
} from "./lib/devnet";
import { quoteBuy, quoteSell } from "./lib/ammQuote";

const DURATION = 900;
const LIQUIDITY_USDC = 50;
const BUY_USDC = 20;

run(async () => {
  const conn = getConnection();
  const builder = loadOrCreateKeypair("builder");
  const sigs: Record<string, string> = {};

  console.log("== Gate 0: pm-AMM on devnet ==");
  logAddr("builder", builder.publicKey);

  console.log(`\n[1] funding (${isOwnCollateral() ? "OWN collateral mint, RQ_COLLATERAL=own" : "devnet mUSDC via pm-AMM faucet"})`);
  const sol = await solBalance(conn, builder.publicKey);
  console.log(`  builder SOL ${sol.toFixed(3)}`);
  if (sol < 0.1) {
    console.error(
      `  builder has no SOL. The public devnet airdrop RPC is closed (410) and the pm-AMM faucet may be capped.\n` +
        `  Send ~3 devnet SOL to ${builder.publicKey.toBase58()} via https://faucet.solana.com (needs GitHub login), then re-run.`,
    );
    process.exit(2);
  }
  if (isOwnCollateral()) await ensureOwnMint(conn, builder);
  const client = pmAmmClientFor(builder, conn);
  await fundWallet(conn, builder, builder, "builder", { usdc: 1000 });

  console.log("\n[2] createMarket");
  const t0 = nowSecs();
  const { marketId, marketPda, signature } = await client.send.createMarket({
    name: `Gate0 test ${new Date().toISOString().slice(0, 16)}Z`,
    durationSecs: DURATION,
    initialPriceBps: 5000,
    depositUsdc: LIQUIDITY_USDC,
  });
  sigs.createMarket = signature;
  const market = new PublicKey(marketPda);
  logTx("createMarket", signature);
  logAddr("market", market);
  console.log(`  marketId ${marketId}  (app: https://pm-amm-devnet.vercel.app/market/${marketId})`);
  await sleep(1500);

  let m = (await client.fetchMarket(market))!;
  let st = marketState(m);
  console.log(
    `  name "${decodeMarketName(m)}" endTs ${st.endTs} (in ${st.endTs - nowSecs()}s) L0 ${st.lZero.toFixed(0)} ` +
      `L_eff ${st.lEff.toFixed(0)} price ${(st.price * 100).toFixed(2)}% reserves x=${fmt(st.x)} y=${fmt(st.y)}`,
  );
  console.log(`  market creation took ${nowSecs() - t0}s wall clock`);

  const b0 = await balances(conn, client, market, builder.publicKey);
  console.log("\n[3] swaps (raw 6-dp units; 2% fee on the USDC leg)");
  printBalances("start", b0);

  for (const [dir, side] of [
    ["usdcToYes", "yes"],
    ["usdcToNo", "no"],
  ] as const) {
    m = (await client.fetchMarket(market))!;
    st = marketState(m);
    const amountIn = BUY_USDC * USDC;
    const q = quoteBuy(st.x, st.y, st.lEff, amountIn, side);
    const minOut = Math.floor(q.tokens * 0.99);
    const before = await balances(conn, client, market, builder.publicKey);
    const sig = await client.send.swap(market, dir, amountIn, minOut);
    sigs[dir] = sig;
    logTx(dir, sig);
    await sleep(1500);
    const after = await balances(conn, client, market, builder.publicKey);
    const got = side === "yes" ? after.yes - before.yes : after.no - before.no;
    console.log(
      `  ${dir}: spent ${fmt(before.usdc - after.usdc)} mUSDC, got ${fmt(got)} ${side.toUpperCase()} ` +
        `(quote ${fmt(q.tokens)}, avg price ${(Number(before.usdc - after.usdc) / Number(got)).toFixed(4)})`,
    );
  }

  console.log("\n[4] redeemPair: 1 YES + 1 NO -> 1 mUSDC, no fee");
  const pre = await balances(conn, client, market, builder.publicKey);
  printBalances("before", pre);
  const pairs = pre.yes < pre.no ? pre.yes : pre.no;
  const redeemSig = await client.send.redeemPair(market, Number(pairs));
  sigs.redeemPair = redeemSig;
  logTx(`redeemPair(${fmt(pairs)})`, redeemSig);
  await sleep(1500);
  const post = await balances(conn, client, market, builder.publicKey);
  printBalances("after", post);
  const dUsdc = post.usdc - pre.usdc;
  const dYes = pre.yes - post.yes;
  const dNo = pre.no - post.no;
  console.log(`  delta: mUSDC +${fmt(dUsdc)} | YES -${fmt(dYes)} | NO -${fmt(dNo)}`);
  const exact = dUsdc === pairs && dYes === pairs && dNo === pairs;
  console.log(`  ${exact ? "PASS" : "FAIL"}: ${fmt(pairs)} YES + ${fmt(pairs)} NO -> exactly ${fmt(dUsdc)} mUSDC (fee-free 1:1)`);
  if (!exact) process.exitCode = 1;

  console.log("\n[5] sell the leftover side on the AMM; compare with local quoteSell()");
  const leftSide = post.yes > post.no ? "yes" : "no";
  const leftAmt = leftSide === "yes" ? post.yes : post.no;
  if (leftAmt >= 500_000n) {
    m = (await client.fetchMarket(market))!;
    st = marketState(m);
    const q = quoteSell(st.x, st.y, st.lEff, Number(leftAmt), leftSide);
    const dir = leftSide === "yes" ? "yesToUsdc" : "noToUsdc";
    const sig = await client.send.swap(market, dir, Number(leftAmt), 0);
    sigs[dir] = sig;
    logTx(dir, sig);
    await sleep(1500);
    const after = await balances(conn, client, market, builder.publicKey);
    const got = after.usdc - post.usdc;
    console.log(
      `  sold ${fmt(leftAmt)} ${leftSide.toUpperCase()}: got ${fmt(got)} mUSDC on-chain vs quoteSell net ${fmt(q.netUsdc)} ` +
        `(gross ${fmt(q.grossUsdc)}); diff ${(((Number(got) - q.netUsdc) / Math.max(1, Number(got))) * 100).toFixed(3)}%`,
    );
  } else console.log("  leftover too small, skipped");

  console.log("\n[6] fetchAllMarkets(443)");
  const all = await client.fetchAllMarkets(443);
  const now = nowSecs();
  const active = all.filter((x) => x.account.endTs.toNumber() > now && !x.account.resolved);
  const activeUsdc = active.filter((x) => x.account.collateralMint.equals(client.collateralMint));
  console.log(
    `  total ${all.length} | active (endTs>now && !resolved) ${active.length} | active with mUSDC collateral ${activeUsdc.length}`,
  );

  const final = await balances(conn, client, market, builder.publicKey);
  printBalances("final", final);

  const out = {
    ranAt: new Date().toISOString(),
    builder: builder.publicKey.toBase58(),
    market: marketPda,
    marketId,
    pairsRedeemedRaw: pairs.toString(),
    redeemExact: exact,
    marketsTotal: all.length,
    marketsActive: active.length,
    marketsActiveMusdc: activeUsdc.length,
    signatures: sigs,
  };
  fs.writeFileSync(path.join(keysDir(), "gate0-latest.json"), JSON.stringify(out, null, 2));
  console.log("\nsummary:", JSON.stringify(out, null, 2));
});
