import { PublicKey } from "@solana/web3.js";

/** pm-AMM program, same ID on devnet and mainnet. */
export const PM_AMM_PROGRAM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");

/** Devnet mock USDC (6 dp). */
export const DEVNET_USDC_MINT = new PublicKey("3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ");

/**
 * rage_quit program ID. PLACEHOLDER until Priyanshu deploys to devnet;
 * override with NEXT_PUBLIC_RAGE_QUIT_PROGRAM_ID / RAGE_QUIT_PROGRAM_ID.
 */
export const RAGE_QUIT_PROGRAM_ID = new PublicKey(
  (typeof process !== "undefined" &&
    (process.env.NEXT_PUBLIC_RAGE_QUIT_PROGRAM_ID || process.env.RAGE_QUIT_PROGRAM_ID)) ||
    "DkdUornK5uXNMPPeBeSzWjqaaRBPv86HasY6FgBPQDHC",
);

export const DEVNET_RPC = "https://api.devnet.solana.com";
export const FAUCET_URL = "https://pm-amm-devnet.vercel.app/api/faucet";

/** Strikes/premiums: micro-USDC per whole token. 1_000_000n = $1.00. */
export const STRIKE_SCALE = 1_000_000n;
/** Token amounts are raw 6-dp units. */
export const TOKEN_DECIMALS = 6;
/** pm-AMM swap fee on the USDC leg. */
export const PM_AMM_FEE = 0.02;

export const OFFER_SEED = "offer";
export const RIGHT_SEED = "right";

export const explorerTx = (sig: string) => `https://solscan.io/tx/${sig}?cluster=devnet`;
export const explorerAccount = (addr: string) => `https://solscan.io/account/${addr}?cluster=devnet`;
