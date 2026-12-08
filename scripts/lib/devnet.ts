/**
 * Shared devnet helpers for scripts/*.ts (run with `npx tsx scripts/<name>.ts`).
 *
 * CJS note: @anchor-lang/core is CJS and the @pm-amm/sdk ESM build fails under raw Node ESM.
 * The repo root package.json has no "type":"module", so tsx loads these files as CJS and the
 * SDK resolves to its `require` build (dist/index.cjs). Don't add "type":"module" at the root.
 */
import fs from "fs";
import path from "path";
import { Connection, Keypair, PublicKey, LAMPORTS_PER_SOL } from "@solana/web3.js";
import { AnchorProvider, Wallet } from "@anchor-lang/core";
import {
  AuthorityType,
  createMint,
  getAssociatedTokenAddressSync,
  getMint,
  getOrCreateAssociatedTokenAccount,
  mintTo,
  setAuthority,
} from "@solana/spl-token";
import { SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { PmAmmClient } from "@pm-amm/sdk";
import type { MarketAccount } from "@pm-amm/sdk";
import { i80f48ToNumber, priceFromReserves } from "@pm-amm/sdk/math";
import {
  DEVNET_RPC,
  DEVNET_USDC_MINT,
  FAUCET_URL,
  PM_AMM_PROGRAM_ID,
  explorerAccount,
  explorerTx,
} from "@rage-quit/core";

export { PM_AMM_PROGRAM_ID, DEVNET_USDC_MINT, explorerTx, explorerAccount };

export const RPC_URL = process.env.RPC_URL || DEVNET_RPC;

/**
 * Collateral mode.
 *   default ("musdc"): the shared devnet mUSDC (3WQ8...), funded by the pm-AMM faucet (global daily cap!).
 *   RQ_COLLATERAL=own: our own 6-dp mock-USDC mint (keypair <keysDir>/own-collateral-mint.json). Mint authority is
 *   the builder at creation, then handed to the faucet key (`scripts/setup-faucet.ts`) so the web faucet never holds
 *   the builder / upgrade-authority key; `mintAuthorityFor` picks whichever is current. pm-AMM accepts any SPL collateral, so the whole demo works with unlimited funds; SOL for the
 *   other wallets is transferred from the builder. Use when the faucet is capped or the demo needs big sizes.
 */
export const COLLATERAL_MODE: "musdc" | "own" = process.env.RQ_COLLATERAL === "own" ? "own" : "musdc";
export const isOwnCollateral = () => COLLATERAL_MODE === "own";
export const USDC = 1_000_000; // raw units per 1 mUSDC / 1 whole YES or NO token
export const APP_URL = "https://pm-amm-devnet.vercel.app";

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
export const nowSecs = () => Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------------------
// connection + keys
// ---------------------------------------------------------------------------

export function getConnection(): Connection {
  return new Connection(RPC_URL, "confirmed");
}

/** Where keypairs live. Gitignored (.keys/). NEVER commit anything in here. */
export function keysDir(): string {
  const dir = process.env.RQ_KEYS_DIR
    ? path.resolve(process.env.RQ_KEYS_DIR)
    : path.resolve(__dirname, "../../.keys");
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Loads `<keysDir>/<name>.json` (a solana-style secret key array) or creates it. */
export function loadOrCreateKeypair(name: string): Keypair {
  const file = path.join(keysDir(), `${name}.json`);
  if (fs.existsSync(file)) {
    return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(file, "utf8"))));
  }
  const kp = Keypair.generate();
  fs.writeFileSync(file, JSON.stringify(Array.from(kp.secretKey)), { mode: 0o600 });
  console.log(`created keypair "${name}" -> ${kp.publicKey.toBase58()} (${file})`);
  return kp;
}

// ---------------------------------------------------------------------------
// faucet
// ---------------------------------------------------------------------------

export type FaucetResult =
  | { ok: true; signature: string; sol?: number }
  | { ok: false; status: number; error: string; retryAfterSecs?: number };

/**
 * POST the pm-AMM devnet faucet (1,000 mUSDC + a little SOL, 1 claim/hour/wallet).
 * Never throws on 429: returns { ok: false, retryAfterSecs } so callers can carry on if the
 * wallet already has funds. Does not retry (respect the faucet).
 */
export async function faucet(pubkey: PublicKey, conn?: Connection): Promise<FaucetResult> {
  const res = await fetch(FAUCET_URL, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ wallet: pubkey.toBase58() }),
  });
  let body: any = {};
  try {
    body = await res.json();
  } catch {
    /* non-JSON body */
  }
  if (!res.ok) {
    const ra = res.headers.get("retry-after");
    const retryAfterSecs = ra && !Number.isNaN(Number(ra)) ? Number(ra) : body?.retryAfter ?? undefined;
    return {
      ok: false,
      status: res.status,
      error: String(body?.error ?? res.statusText),
      retryAfterSecs: retryAfterSecs !== undefined ? Number(retryAfterSecs) : undefined,
    };
  }
  if (conn && body.signature) await conn.confirmTransaction(body.signature, "confirmed");
  return { ok: true, signature: body.signature, sol: body.sol };
}

/**
 * Claim from the faucet unless the wallet already holds >= `minUsdc` mUSDC.
 * Reports (does not throw) when rate-limited. Returns the mUSDC balance afterwards (raw).
 */
export async function ensureFunded(
  conn: Connection,
  pubkey: PublicKey,
  label: string,
  minUsdc = 50,
): Promise<bigint> {
  let bal = await usdcBalance(conn, pubkey);
  if (bal >= BigInt(minUsdc * USDC)) {
    console.log(`  ${label}: already has ${fmt(bal)} mUSDC, skipping faucet`);
    return bal;
  }
  const r = await faucet(pubkey, conn);
  if (r.ok) {
    console.log(`  ${label}: faucet ok ${explorerTx(r.signature)}${r.sol ? ` (+${r.sol} SOL)` : ""}`);
    await sleep(1000);
  } else {
    const wait = r.retryAfterSecs !== undefined ? ` retry after ${r.retryAfterSecs}s (~${Math.ceil(r.retryAfterSecs / 60)} min)` : "";
    console.log(`  ${label}: faucet refused (${r.status}: ${r.error}).${wait}`);
  }
  bal = await usdcBalance(conn, pubkey);
  return bal;
}

// ---------------------------------------------------------------------------
// own-collateral mode (RQ_COLLATERAL=own): mint our own mock USDC, move SOL from the builder
// ---------------------------------------------------------------------------

/** Creates the own mock-USDC mint (6dp, builder = mint authority) if it doesn't exist yet. */
export async function ensureOwnMint(conn: Connection, builder: Keypair): Promise<PublicKey> {
  const mintKp = loadOrCreateKeypair("own-collateral-mint");
  if (await conn.getAccountInfo(mintKp.publicKey)) return mintKp.publicKey;
  await createMint(conn, builder, builder.publicKey, null, 6, mintKp);
  console.log(`  created own collateral mint ${mintKp.publicKey.toBase58()} (builder is mint authority)`);
  return mintKp.publicKey;
}

/**
 * The keypair that can currently mint the own collateral: the faucet key once `setup-faucet.ts` handed it the
 * authority, otherwise the builder (also the fallback if the faucet key file is missing).
 */
export async function mintAuthorityFor(conn: Connection, builder: Keypair): Promise<Keypair> {
  const auth = (await getMint(conn, collateralMint())).mintAuthority;
  if (auth && auth.equals(builder.publicKey)) return builder;
  const faucetFile = path.join(keysDir(), "faucet.json");
  if (auth && fs.existsSync(faucetFile)) {
    const kp = Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(faucetFile, "utf8"))));
    if (kp.publicKey.equals(auth)) return kp;
  }
  throw new Error(`cannot mint own collateral: mint authority ${auth?.toBase58() ?? "none"} is neither the builder nor the faucet key`);
}

/** Mint `rawAmount` of the own collateral to `owner`'s ATA (created idempotently, paid by `payer`). Returns the signature. */
export async function mintOwnCollateral(conn: Connection, payer: Keypair, owner: PublicKey, rawAmount: bigint): Promise<string> {
  const mint = collateralMint();
  const authority = await mintAuthorityFor(conn, payer);
  const ata = await getOrCreateAssociatedTokenAccount(conn, payer, mint, owner);
  return mintTo(conn, payer, mint, ata.address, authority, rawAmount);
}

/** Hand the own-collateral mint authority from the builder to `newAuthority` (the faucet key). No-op if already done. */
export async function transferMintAuthority(conn: Connection, builder: Keypair, newAuthority: PublicKey): Promise<string | null> {
  const mint = collateralMint();
  const cur = (await getMint(conn, mint)).mintAuthority;
  if (cur && cur.equals(newAuthority)) return null;
  if (!cur || !cur.equals(builder.publicKey)) throw new Error(`mint authority is ${cur?.toBase58() ?? "none"}, not the builder`);
  return setAuthority(conn, builder, mint, builder, AuthorityType.MintTokens, newAuthority);
}

/** Transfer SOL from `from` to `to` unless `to` already holds >= `minSol`. */
export async function topUpSol(conn: Connection, from: Keypair, to: PublicKey, minSol: number, label: string) {
  const have = (await conn.getBalance(to)) / LAMPORTS_PER_SOL;
  if (have >= minSol) return;
  const lamports = Math.ceil((minSol - have) * LAMPORTS_PER_SOL);
  const tx = new Transaction().add(SystemProgram.transfer({ fromPubkey: from.publicKey, toPubkey: to, lamports }));
  const sig = await sendAndConfirmTransaction(conn, tx, [from]);
  console.log(`  ${label}: +${(lamports / LAMPORTS_PER_SOL).toFixed(3)} SOL from builder ${explorerTx(sig)}`);
}

/**
 * Get `wallet` ready: collateral + SOL for fees.
 *  - musdc mode: pm-AMM faucet (reports and continues when rate limited / capped).
 *  - own mode: mint `usdc` of our own collateral and top up SOL from the builder.
 */
export async function fundWallet(
  conn: Connection,
  builder: Keypair,
  wallet: Keypair,
  label: string,
  opts: { usdc: number; minSol?: number },
): Promise<void> {
  if (!isOwnCollateral()) {
    await ensureFunded(conn, wallet.publicKey, label, opts.usdc);
    return;
  }
  if (!wallet.publicKey.equals(builder.publicKey)) await topUpSol(conn, builder, wallet.publicKey, opts.minSol ?? 0.1, label);
  const have = await usdcBalance(conn, wallet.publicKey);
  if (have >= BigInt(opts.usdc * USDC)) {
    console.log(`  ${label}: already has ${fmt(have)} collateral`);
    return;
  }
  const sig = await mintOwnCollateral(conn, builder, wallet.publicKey, BigInt(Math.round(opts.usdc * USDC)) - have);
  console.log(`  ${label}: minted ${opts.usdc - Number(have) / USDC} own collateral ${explorerTx(sig)}`);
}

// ---------------------------------------------------------------------------
// client
// ---------------------------------------------------------------------------

/** The collateral mint for this run (mUSDC, or our own mint when RQ_COLLATERAL=own). */
export function collateralMint(): PublicKey {
  return isOwnCollateral() ? loadOrCreateKeypair("own-collateral-mint").publicKey : DEVNET_USDC_MINT;
}

export function pmAmmClientFor(
  kp: Keypair,
  conn: Connection = getConnection(),
  mint: PublicKey = collateralMint(),
): PmAmmClient {
  const provider = new AnchorProvider(conn, new Wallet(kp), { commitment: "confirmed" });
  return PmAmmClient.fromProvider(provider, PM_AMM_PROGRAM_ID, mint);
}

export function readOnlyClient(conn: Connection = getConnection(), mint: PublicKey = DEVNET_USDC_MINT): PmAmmClient {
  return PmAmmClient.readOnly(conn, PM_AMM_PROGRAM_ID, mint);
}

// ---------------------------------------------------------------------------
// balances
// ---------------------------------------------------------------------------

export async function solBalance(conn: Connection, owner: PublicKey): Promise<number> {
  return (await conn.getBalance(owner)) / LAMPORTS_PER_SOL;
}

/** Raw token balance of `owner`'s ATA for `mint` (0n if no account). */
export async function tokenBalance(conn: Connection, mint: PublicKey, owner: PublicKey): Promise<bigint> {
  const ata = getAssociatedTokenAddressSync(mint, owner);
  try {
    return BigInt((await conn.getTokenAccountBalance(ata)).value.amount);
  } catch {
    return 0n;
  }
}

export const usdcBalance = (conn: Connection, owner: PublicKey) => tokenBalance(conn, collateralMint(), owner);

export interface Balances {
  sol: number;
  usdc: bigint;
  yes: bigint;
  no: bigint;
}

export async function balances(
  conn: Connection,
  client: PmAmmClient,
  market: PublicKey,
  owner: PublicKey,
): Promise<Balances> {
  const [sol, usdc, yes, no] = await Promise.all([
    solBalance(conn, owner),
    usdcBalance(conn, owner),
    tokenBalance(conn, client.yesMint(market), owner),
    tokenBalance(conn, client.noMint(market), owner),
  ]);
  return { sol, usdc, yes, no };
}

/** raw 6-dp bigint -> "1,234.567890" style human string */
export function fmt(raw: bigint | number, dp = 6): string {
  const b = BigInt(Math.trunc(Number(raw)));
  const neg = b < 0n;
  const abs = neg ? -b : b;
  const whole = abs / 1_000_000n;
  const frac = (abs % 1_000_000n).toString().padStart(6, "0").slice(0, dp);
  return `${neg ? "-" : ""}${whole.toLocaleString("en-US")}${dp > 0 ? "." + frac : ""}`;
}

export function printBalances(label: string, b: Balances) {
  console.log(
    `  ${label.padEnd(10)} SOL ${b.sol.toFixed(3)} | mUSDC ${fmt(b.usdc)} | YES ${fmt(b.yes)} | NO ${fmt(b.no)}`,
  );
}

// ---------------------------------------------------------------------------
// market state
// ---------------------------------------------------------------------------

export function decodeMarketName(m: MarketAccount): string {
  const bytes = Uint8Array.from(m.name);
  const end = bytes.indexOf(0);
  return Buffer.from(end === -1 ? bytes : bytes.subarray(0, end)).toString("utf8");
}

export interface MarketState {
  x: number; // reserve YES (raw)
  y: number; // reserve NO (raw)
  lZero: number;
  lEff: number;
  price: number; // P(YES)
  endTs: number;
  secsLeft: number;
}

/** Price + L_eff the way the reference app computes them. `atTs` lets you project to a future time. */
export function marketState(m: MarketAccount, atTs: number = nowSecs()): MarketState {
  const endTs = m.endTs.toNumber();
  const lZero = i80f48ToNumber(m.lZero);
  const secsLeft = Math.max(endTs - atTs, 1);
  const lEff = lZero * Math.sqrt(secsLeft);
  const x = i80f48ToNumber(m.reserveYes);
  const y = i80f48ToNumber(m.reserveNo);
  return { x, y, lZero, lEff, price: priceFromReserves(x, y, lEff), endTs, secsLeft };
}

// ---------------------------------------------------------------------------
// printing
// ---------------------------------------------------------------------------

export function txLink(sig: string): string {
  return explorerTx(sig);
}

export function logTx(label: string, sig: string) {
  console.log(`  [tx] ${label}: ${txLink(sig)}`);
}

export function logAddr(label: string, addr: PublicKey | string) {
  const a = typeof addr === "string" ? addr : addr.toBase58();
  console.log(`  ${label.padEnd(14)} ${a}  ${explorerAccount(a)}`);
}

/** Small argv parser: `--key value` and bare `--flag`. */
export function parseArgs(argv: string[] = process.argv.slice(2)): { flags: Record<string, string>; positional: string[] } {
  const flags: Record<string, string> = {};
  const positional: string[] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i++;
      } else flags[key] = "true";
    } else positional.push(a);
  }
  return { flags, positional };
}

export function run(main: () => Promise<void>) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
