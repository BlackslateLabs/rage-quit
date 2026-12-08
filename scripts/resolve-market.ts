/**
 * Resolve a pm-AMM market (manual resolution: the market creator = authority signs, only after endTs).
 *
 *   npx tsx scripts/resolve-market.ts <marketPda> yes|no [--signer builder] [--wait]
 *
 *   --signer  keypair name in the keys dir (default "builder", the demo market authority)
 *   --wait    if the market hasn't ended, sleep until endTs (+3s) instead of exiting
 *
 * Env: RQ_KEYS_DIR, RPC_URL. Uses the market's own collateral mint, so it works for mUSDC and own-collateral markets.
 */
import { PublicKey } from "@solana/web3.js";
import {
  decodeMarketName,
  getConnection,
  loadOrCreateKeypair,
  logAddr,
  logTx,
  nowSecs,
  parseArgs,
  pmAmmClientFor,
  readOnlyClient,
  run,
  sleep,
} from "./lib/devnet";

run(async () => {
  const { flags, positional } = parseArgs();
  const [marketArg, sideArg] = positional;
  if (!marketArg || (sideArg !== "yes" && sideArg !== "no")) {
    console.error("usage: npx tsx scripts/resolve-market.ts <marketPda> yes|no [--signer builder] [--wait]");
    process.exit(1);
  }
  const conn = getConnection();
  const market = new PublicKey(marketArg);
  const signer = loadOrCreateKeypair(flags.signer ?? "builder");

  const probe = readOnlyClient(conn);
  const m = await probe.fetchMarket(market);
  if (!m) throw new Error(`market ${marketArg} not found`);
  console.log(`market "${decodeMarketName(m)}" ${marketArg}`);
  logAddr("authority", m.authority);
  logAddr("signer", signer.publicKey);
  if (!m.authority.equals(signer.publicKey)) throw new Error("signer is not the market authority; pass --signer <keyname>");
  if (m.resolved) {
    console.log(`already resolved: winning side ${m.winningSide === 1 ? "YES" : "NO"}`);
    return;
  }
  let left = m.endTs.toNumber() - nowSecs();
  if (left > 0) {
    if (!flags.wait) {
      console.error(`market ends in ${left}s (${new Date(m.endTs.toNumber() * 1000).toISOString()}); rerun after that or pass --wait`);
      process.exit(2);
    }
    console.log(`waiting ${left + 3}s until endTs...`);
    await sleep((left + 3) * 1000);
  }
  const client = pmAmmClientFor(signer, conn, m.collateralMint);
  const sig = await client.send.resolveMarket(market, sideArg);
  logTx(`resolveMarket(${sideArg})`, sig);
  await sleep(1500);
  const after = (await client.fetchMarket(market))!;
  console.log(`resolved=${after.resolved} winningSide=${after.winningSide} (1=YES, 2=NO)`);
});
