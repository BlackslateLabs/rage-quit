import { PublicKey } from "@solana/web3.js";
import { DEVNET_RPC, DEVNET_USDC_MINT, FAUCET_URL as PM_AMM_FAUCET_URL } from "@rage-quit/core";

/** Devnet RPC. Override with VITE_RPC_URL (e.g. a Helius/Triton key) in web/.env.local or the Vercel env. */
export const RPC_URL: string = (import.meta.env.VITE_RPC_URL as string | undefined) || DEVNET_RPC;

/** Commitment used for the Connection, the AnchorProvider and balance reads. */
export const COMMITMENT = "confirmed" as const;

/**
 * Collateral mint of the markets this app trades. Default: the shared pm-AMM devnet mUSDC (its capped faucet).
 * Set VITE_COLLATERAL_MINT to our own mock-USDC mint (4uNC7TBr...) for the judge market; the Rage Quit faucet
 * (/api/faucet, see web/api/faucet.ts) then funds wallets.
 */
const envMint = (import.meta.env.VITE_COLLATERAL_MINT as string | undefined)?.trim();
export const COLLATERAL_MINT: PublicKey = envMint ? new PublicKey(envMint) : DEVNET_USDC_MINT;
export const IS_OWN_COLLATERAL: boolean = !COLLATERAL_MINT.equals(DEVNET_USDC_MINT);

/** Faucet endpoint. VITE_FAUCET_URL wins; else /api/faucet with our own mint, else the pm-AMM faucet. */
export const FAUCET_URL: string =
  (import.meta.env.VITE_FAUCET_URL as string | undefined)?.trim() || (IS_OWN_COLLATERAL ? "/api/faucet" : PM_AMM_FAUCET_URL);

/** Who runs the faucet, for UI text. */
export const FAUCET_NAME: string = FAUCET_URL.includes("pm-amm") ? "pm-AMM faucet" : "Rage Quit faucet";
