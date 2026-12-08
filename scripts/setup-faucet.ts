/**
 * setup-faucet: one-off. Creates the dedicated faucet keypair (<keysDir>/faucet.json), funds it with SOL from the
 * builder, and hands it the MintTokens authority of our own mock-USDC mint, so the Vercel function (web/api/faucet.ts)
 * never needs the builder / upgrade-authority key.
 *
 *   RQ_COLLATERAL=own RQ_KEYS_DIR=D:/Programming/rage-quit/.keys npx tsx scripts/setup-faucet.ts [--sol 1.0]
 *
 * Idempotent: tops up to --sol (default 1.0) and skips the authority transfer if already done.
 * The faucet key is printed NEVER; to put it into Vercel run (locally, then paste into the env var, do not log it):
 *   node -e "console.log(require('fs').readFileSync('<keysDir>/faucet.json','utf8'))"
 */
import { LAMPORTS_PER_SOL } from "@solana/web3.js";
import {
  collateralMint,
  ensureOwnMint,
  getConnection,
  loadOrCreateKeypair,
  logAddr,
  logTx,
  parseArgs,
  run,
  solBalance,
  topUpSol,
  transferMintAuthority,
} from "./lib/devnet";

run(async () => {
  if (process.env.RQ_COLLATERAL !== "own") throw new Error("run with RQ_COLLATERAL=own");
  const { flags } = parseArgs();
  const targetSol = Number(flags.sol ?? 1.0);
  const conn = getConnection();
  const builder = loadOrCreateKeypair("builder");
  const faucet = loadOrCreateKeypair("faucet");
  logAddr("builder", builder.publicKey);
  logAddr("faucet", faucet.publicKey);
  console.log(`  builder SOL ${(await solBalance(conn, builder.publicKey)).toFixed(3)} | faucet SOL ${(await solBalance(conn, faucet.publicKey)).toFixed(3)}`);

  await topUpSol(conn, builder, faucet.publicKey, targetSol, "faucet");
  await ensureOwnMint(conn, builder);
  const sig = await transferMintAuthority(conn, builder, faucet.publicKey);
  if (sig) logTx("setAuthority(MintTokens) builder -> faucet", sig);
  else console.log("  mint authority already is the faucet key");
  logAddr("collateral mint", collateralMint());
  console.log(`  builder SOL ${(await solBalance(conn, builder.publicKey)).toFixed(3)} | faucet SOL ${(await solBalance(conn, faucet.publicKey)).toFixed(3)} (${LAMPORTS_PER_SOL} lamports/SOL)`);
});
