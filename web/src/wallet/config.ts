import { DEVNET_RPC } from "@rage-quit/core";

/** Devnet RPC. Override with VITE_RPC_URL (e.g. a Helius/Triton key) in web/.env.local or the Vercel env. */
export const RPC_URL: string = (import.meta.env.VITE_RPC_URL as string | undefined) || DEVNET_RPC;

/** Commitment used for the Connection, the AnchorProvider and balance reads. */
export const COMMITMENT = "confirmed" as const;
