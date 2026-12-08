/**
 * Rage Quit devnet faucet (Vercel Node function): mints our own mock USDC and drips a little SOL for fees.
 *
 *   POST /api/faucet   { "wallet": "<base58 pubkey>" }
 *   200 { ok: true, usdc, sol, signature, explorerUrl }
 *   4xx/5xx { ok: false, error, retryAfterSecs? }
 *
 * Env (server only, never VITE_):
 *   FAUCET_SECRET_KEY  base58 or JSON-array secret key of the faucet wallet. Must be the MintTokens authority of
 *                      COLLATERAL_MINT (see scripts/setup-faucet.ts). NOT the builder / upgrade-authority key.
 *   RPC_URL            server-side devnet RPC (keyed). Default: public devnet.
 *   COLLATERAL_MINT    default 4uNC7TBr... (our own mock USDC)
 *   FAUCET_USDC        whole mock USDC per claim. Default 1000.
 *   FAUCET_SOL         SOL dripped when the wallet is low. Default 0.02.
 *
 * Abuse guard without a DB: refuse when the wallet already holds >= 2,000 mock USDC; SOL only if the wallet has
 * < 0.01 SOL and the faucet itself has >= 0.1 SOL (otherwise still mint USDC); best-effort per-wallet cooldown
 * in the warm function instance. Mock USDC is worthless; the scarce thing is SOL.
 *
 * Self-contained on purpose (no relative imports): Vercel compiles this file on its own.
 */
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
} from "@solana/web3.js";
import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import bs58 from "bs58";

interface Req {
  method?: string;
  body?: unknown;
  headers: Record<string, string | string[] | undefined>;
}
interface Res {
  status(code: number): Res;
  setHeader(name: string, value: string): Res | void;
  json(body: unknown): void;
  end(): void;
}

const OWN_MINT = "4uNC7TBrvogQZjNAN2DbaXzJa94aPQ92vXcXfzqnaWDE";
const MAX_HOLDING = 2_000; // whole USDC: refuse above this
const MIN_WALLET_SOL = 0.01; // drip SOL only below this
const MIN_FAUCET_SOL = 0.1; // stop dripping SOL below this
const COOLDOWN_SECS = 30; // per wallet, per warm instance

const recent = new Map<string, number>();

function loadKey(raw: string): Keypair {
  const s = raw.trim();
  const bytes = s.startsWith("[") ? Uint8Array.from(JSON.parse(s) as number[]) : bs58.decode(s);
  return Keypair.fromSecretKey(bytes);
}

function fail(res: Res, status: number, error: string, retryAfterSecs?: number) {
  if (retryAfterSecs) res.setHeader("Retry-After", String(retryAfterSecs));
  res.status(status).json({ ok: false, error, ...(retryAfterSecs ? { retryAfterSecs } : {}) });
}

export default async function handler(req: Req, res: Res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Access-Control-Allow-Methods", "POST, OPTIONS");
  res.setHeader("Access-Control-Allow-Headers", "content-type");
  res.setHeader("Cache-Control", "no-store");
  if (req.method === "OPTIONS") return void res.status(204).end();
  if (req.method !== "POST") return fail(res, 405, "POST only");

  const secret = process.env.FAUCET_SECRET_KEY;
  if (!secret) return fail(res, 503, "faucet is not configured (FAUCET_SECRET_KEY missing)");

  let body: any = req.body;
  if (typeof body === "string") {
    try {
      body = JSON.parse(body);
    } catch {
      return fail(res, 400, "body must be JSON");
    }
  }
  let wallet: PublicKey;
  try {
    wallet = new PublicKey(String(body?.wallet ?? ""));
    if (!PublicKey.isOnCurve(wallet.toBytes())) throw new Error("off curve");
  } catch {
    return fail(res, 400, "`wallet` must be a valid base58 wallet address");
  }

  let faucet: Keypair;
  let mint: PublicKey;
  try {
    faucet = loadKey(secret);
    mint = new PublicKey(process.env.COLLATERAL_MINT || OWN_MINT);
  } catch {
    return fail(res, 503, "faucet is misconfigured");
  }
  const usdcWhole = Number(process.env.FAUCET_USDC || 1000);
  const dripSol = Number(process.env.FAUCET_SOL || 0.02);

  const key = wallet.toBase58();
  const last = recent.get(key);
  const nowS = Math.floor(Date.now() / 1000);
  if (last && nowS - last < COOLDOWN_SECS) return fail(res, 429, "slow down: one claim per wallet every 30 s", COOLDOWN_SECS - (nowS - last));

  try {
    const conn = new Connection(process.env.RPC_URL || "https://api.devnet.solana.com", "confirmed");
    const ata = getAssociatedTokenAddressSync(mint, wallet);
    const [walletLamports, faucetLamports, held] = await Promise.all([
      conn.getBalance(wallet),
      conn.getBalance(faucet.publicKey),
      conn
        .getTokenAccountBalance(ata)
        .then((b) => Number(b.value.uiAmount ?? 0))
        .catch(() => 0),
    ]);
    if (held >= MAX_HOLDING) return fail(res, 429, `you already hold ${Math.floor(held).toLocaleString("en-US")} mock USDC, that's plenty`);

    const tx = new Transaction();
    tx.add(createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, wallet, mint));
    tx.add(createMintToInstruction(mint, ata, faucet.publicKey, BigInt(Math.round(usdcWhole * 1_000_000))));
    let solSent = 0;
    if (walletLamports < MIN_WALLET_SOL * LAMPORTS_PER_SOL && faucetLamports >= MIN_FAUCET_SOL * LAMPORTS_PER_SOL) {
      solSent = dripSol;
      tx.add(SystemProgram.transfer({ fromPubkey: faucet.publicKey, toPubkey: wallet, lamports: Math.round(dripSol * LAMPORTS_PER_SOL) }));
    }

    recent.set(key, nowS);
    tx.feePayer = faucet.publicKey;
    const { blockhash, lastValidBlockHeight } = await conn.getLatestBlockhash("confirmed");
    tx.recentBlockhash = blockhash;
    tx.sign(faucet);
    const signature = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false, maxRetries: 3 });
    await conn.confirmTransaction({ signature, blockhash, lastValidBlockHeight }, "confirmed");

    return void res.status(200).json({
      ok: true,
      usdc: usdcWhole,
      sol: solSent,
      signature,
      explorerUrl: `https://solscan.io/tx/${signature}?cluster=devnet`,
    });
  } catch (e) {
    recent.delete(key);
    const msg = e instanceof Error ? e.message : String(e);
    console.error("faucet error:", msg);
    const rateLimited = /429|rate limit|Too Many/i.test(msg);
    return fail(res, rateLimited ? 503 : 500, rateLimited ? "devnet RPC is busy, try again in a few seconds" : "faucet transaction failed, try again", rateLimited ? 5 : undefined);
  }
}
