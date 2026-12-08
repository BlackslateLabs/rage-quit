/**
 * Framework-free client for the deployed `rage_quit` program (docs/INTERFACE.md, idls/rage_quit.json).
 * Browser-safe and script-safe: PDA helpers, account decoders, reads (`listOffers`, escrow balances),
 * reserve views that mirror the program, instruction builders with the exact account lists, and
 * error decoding (Anchor custom errors 6000-6011 -> RageQuitErrorCode).
 *
 * Nothing here signs or sends: builders return `TransactionInstruction`s. The app's chain client
 * and the devnet smoke scripts compose them into transactions.
 */
import { BN, Program, type Idl, type Provider } from "@anchor-lang/core";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  AccountLayout,
  TOKEN_PROGRAM_ID,
  getAssociatedTokenAddressSync,
} from "@solana/spl-token";
import { PublicKey, SystemProgram, type Connection, type TransactionInstruction } from "@solana/web3.js";
import { OFFER_SEED, PM_AMM_PROGRAM_ID, RAGE_QUIT_PROGRAM_ID, RIGHT_SEED } from "./constants";
import idlJson from "./idl/rage_quit.json";
import { RAGE_QUIT_ERROR_NAMES, type RageQuitErrorCode } from "./modelError";
import { naiveReserve, requiredReserve } from "./reserve";

export type RqSide = "yes" | "no";

/** The IDL, with `address` forced to the configured program ID (so an env override works). */
export const RAGE_QUIT_IDL = { ...(idlJson as unknown as Idl), address: RAGE_QUIT_PROGRAM_ID.toBase58() } as Idl;

/** Anchor `Program` for building instructions / decoding accounts. `provider` is optional (read-only use). */
export function rageQuitProgram(connectionOrProvider: Connection | Provider): Program {
  const provider = "connection" in connectionOrProvider ? connectionOrProvider : ({ connection: connectionOrProvider } as Provider);
  return new Program(RAGE_QUIT_IDL, provider);
}

// ---------------------------------------------------------------------------
// PDAs and ATAs
// ---------------------------------------------------------------------------

const u64le = (n: bigint): Buffer => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(n);
  return b;
};

/** ["offer", market, underwriter, nonce_le_u64] */
export function offerPda(market: PublicKey, underwriter: PublicKey, nonce: bigint, programId: PublicKey = RAGE_QUIT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from(OFFER_SEED), market.toBuffer(), underwriter.toBuffer(), u64le(nonce)], programId)[0];
}

/** ["right", offer, holder] */
export function rightPda(offer: PublicKey, holder: PublicKey, programId: PublicKey = RAGE_QUIT_PROGRAM_ID): PublicKey {
  return PublicKey.findProgramAddressSync([Buffer.from(RIGHT_SEED), offer.toBuffer(), holder.toBuffer()], programId)[0];
}

export interface OfferMints {
  collateralMint: PublicKey;
  yesMint: PublicKey;
  noMint: PublicKey;
}

export interface EscrowAddresses {
  usdc: PublicKey;
  yes: PublicKey;
  no: PublicKey;
}

/** The three escrow ATAs: owner = Offer PDA (allowOwnerOffCurve), classic SPL Token. */
export function escrowAddresses(offer: PublicKey, mints: OfferMints): EscrowAddresses {
  return {
    usdc: getAssociatedTokenAddressSync(mints.collateralMint, offer, true),
    yes: getAssociatedTokenAddressSync(mints.yesMint, offer, true),
    no: getAssociatedTokenAddressSync(mints.noMint, offer, true),
  };
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export interface OfferAccount extends OfferMints {
  /** The Offer PDA. */
  address: PublicKey;
  underwriter: PublicKey;
  market: PublicKey;
  kYes: bigint;
  kNo: bigint;
  premiumYes: bigint;
  premiumNo: bigint;
  capYes: bigint;
  capNo: bigint;
  soldYes: bigint;
  soldNo: bigint;
  outYes: bigint;
  outNo: bigint;
  pairsRedeemed: bigint;
  expiryTs: number;
  nonce: bigint;
  bump: number;
}

export interface RightAccount {
  address: PublicKey;
  offer: PublicKey;
  holder: PublicKey;
  yesAmount: bigint;
  noAmount: bigint;
}

const big = (v: { toString(): string }): bigint => BigInt(v.toString());

/** Decode an Offer account's raw data (including the 8-byte discriminator). */
export function decodeOffer(program: Program, address: PublicKey, data: Buffer): OfferAccount {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = program.coder.accounts.decode("offer", data) as any;
  return {
    address,
    underwriter: a.underwriter,
    market: a.market,
    collateralMint: a.collateralMint,
    yesMint: a.yesMint,
    noMint: a.noMint,
    kYes: big(a.kYes),
    kNo: big(a.kNo),
    premiumYes: big(a.premiumYes),
    premiumNo: big(a.premiumNo),
    capYes: big(a.capYes),
    capNo: big(a.capNo),
    soldYes: big(a.soldYes),
    soldNo: big(a.soldNo),
    outYes: big(a.outYes),
    outNo: big(a.outNo),
    pairsRedeemed: big(a.pairsRedeemed),
    expiryTs: Number(big(a.expiryTs)),
    nonce: big(a.nonce),
    bump: a.bump,
  };
}

export function decodeRight(program: Program, address: PublicKey, data: Buffer): RightAccount {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const a = program.coder.accounts.decode("right", data) as any;
  return { address, offer: a.offer, holder: a.holder, yesAmount: big(a.yesAmount), noAmount: big(a.noAmount) };
}

// ---------------------------------------------------------------------------
// Layout helpers (getProgramAccounts filters)
// ---------------------------------------------------------------------------

const FIXED_SIZES: Record<string, number> = { pubkey: 32, u64: 8, i64: 8, u8: 1, bool: 1, u32: 4, i32: 4, u16: 2, i16: 2, u128: 16, i128: 16 };

interface IdlTypeDef {
  name: string;
  type: { kind: string; fields?: { name: string; type: unknown }[] };
}

/** Byte offset of `field` inside an account (after the 8-byte discriminator), from the IDL's struct layout. */
export function accountFieldOffset(accountName: string, field: string, idl: Idl = RAGE_QUIT_IDL): number {
  const def = (idl.types as unknown as IdlTypeDef[] | undefined)?.find((t) => t.name === accountName);
  if (!def?.type.fields) throw new Error(`account ${accountName} not in IDL`);
  let off = 8;
  for (const f of def.type.fields) {
    if (f.name === field) return off;
    const size = typeof f.type === "string" ? FIXED_SIZES[f.type] : undefined;
    if (size === undefined) throw new Error(`cannot size field ${f.name} of ${accountName}`);
    off += size;
  }
  throw new Error(`field ${field} not in ${accountName}`);
}

/** Offer.market offset (8 disc + underwriter 32 = 40). */
export const OFFER_MARKET_OFFSET = accountFieldOffset("Offer", "market");

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes: Uint8Array): string {
  const digits = [0];
  for (const byte of bytes) {
    let carry = byte;
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  let out = "";
  for (const b of bytes) {
    if (b === 0) out += "1";
    else break;
  }
  for (let i = digits.length - 1; i >= 0; i--) out += B58[digits[i]];
  return out;
}

export function accountDiscriminator(accountName: string, idl: Idl = RAGE_QUIT_IDL): Uint8Array {
  const acc = (idl.accounts as unknown as { name: string; discriminator: number[] }[]).find((a) => a.name === accountName);
  if (!acc) throw new Error(`account ${accountName} not in IDL`);
  return Uint8Array.from(acc.discriminator);
}

/** getProgramAccounts filters: all Offer accounts of one market. */
export function offerFiltersForMarket(market: PublicKey) {
  return [
    { memcmp: { offset: 0, bytes: base58(accountDiscriminator("Offer")) } },
    { memcmp: { offset: OFFER_MARKET_OFFSET, bytes: market.toBase58() } },
  ];
}

// ---------------------------------------------------------------------------
// Reads
// ---------------------------------------------------------------------------

export async function fetchOffer(connection: Connection, program: Program, address: PublicKey): Promise<OfferAccount | null> {
  const info = await connection.getAccountInfo(address, "confirmed");
  if (!info || !info.owner.equals(program.programId)) return null;
  return decodeOffer(program, address, info.data);
}

/** Every Offer on a market (all underwriters), in no particular order. */
export async function listOffers(connection: Connection, program: Program, market: PublicKey): Promise<OfferAccount[]> {
  const res = await connection.getProgramAccounts(program.programId, {
    commitment: "confirmed",
    filters: offerFiltersForMarket(market),
  });
  return res.map(({ pubkey, account }) => decodeOffer(program, pubkey, account.data));
}

/** The holder's Right on an offer; null if the PDA doesn't exist. */
export async function fetchRight(connection: Connection, program: Program, offer: PublicKey, holder: PublicKey): Promise<RightAccount | null> {
  const address = rightPda(offer, holder, program.programId);
  const info = await connection.getAccountInfo(address, "confirmed");
  if (!info || !info.owner.equals(program.programId)) return null;
  return decodeRight(program, address, info.data);
}

export interface EscrowBalances {
  usdc: bigint;
  yes: bigint;
  no: bigint;
}

/** Escrow ATA balances for many offers in as few RPC calls as possible. A missing ATA (closed by reclaim) reads as 0n. */
export async function fetchEscrowBalances(connection: Connection, offers: Pick<OfferAccount, "address" | keyof OfferMints>[]): Promise<EscrowBalances[]> {
  const keys = offers.flatMap((o) => {
    const e = escrowAddresses(o.address, o);
    return [e.usdc, e.yes, e.no];
  });
  const infos: ({ data: Buffer } | null)[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    infos.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100), "confirmed")));
  }
  const amount = (info: { data: Buffer } | null): bigint => (info && info.data.length >= AccountLayout.span ? AccountLayout.decode(info.data).amount : 0n);
  return offers.map((_, i) => ({ usdc: amount(infos[3 * i]), yes: amount(infos[3 * i + 1]), no: amount(infos[3 * i + 2]) }));
}

// ---------------------------------------------------------------------------
// Reserve views (same numbers the program checks)
// ---------------------------------------------------------------------------

export interface OfferReserveView {
  /** SPEC section 2 four-corner reserve required right now. */
  required: bigint;
  /** Two independent puts (dashboard comparison only). */
  naive: bigint;
  /** Before expiry: escrow - required (floored at 0). After expiry: everything. */
  withdrawable: bigint;
}

export function offerReserveView(o: OfferAccount, escrow: EscrowBalances, nowSec: number): OfferReserveView {
  const required = requiredReserve({ outYes: o.outYes, outNo: o.outNo, invYes: escrow.yes, invNo: escrow.no, kYes: o.kYes, kNo: o.kNo });
  const naive = naiveReserve({ outYes: o.outYes, outNo: o.outNo, kYes: o.kYes, kNo: o.kNo });
  const withdrawable = nowSec >= o.expiryTs ? escrow.usdc : escrow.usdc > required ? escrow.usdc - required : 0n;
  return { required, naive, withdrawable };
}

// ---------------------------------------------------------------------------
// Instruction builders
// ---------------------------------------------------------------------------

const bn = (v: bigint | number): BN => new BN(v.toString());
const sideArg = (s: RqSide) => (s === "yes" ? { yes: {} } : { no: {} });

export interface CreateOfferIxArgs extends OfferMints {
  underwriter: PublicKey;
  market: PublicKey;
  nonce: bigint;
  kYes: bigint;
  kNo: bigint;
  premiumYes: bigint;
  premiumNo: bigint;
  capYes: bigint;
  capNo: bigint;
  expiryTs: number;
}

/** Returns the instruction and the Offer PDA it creates. */
export async function ixCreateOffer(program: Program, a: CreateOfferIxArgs): Promise<{ ix: TransactionInstruction; offer: PublicKey }> {
  const offer = offerPda(a.market, a.underwriter, a.nonce, program.programId);
  const esc = escrowAddresses(offer, a);
  const ix = await program.methods
    .createOffer(bn(a.nonce), bn(a.kYes), bn(a.kNo), bn(a.premiumYes), bn(a.premiumNo), bn(a.capYes), bn(a.capNo), bn(a.expiryTs))
    .accountsStrict({
      underwriter: a.underwriter,
      market: a.market,
      collateralMint: a.collateralMint,
      yesMint: a.yesMint,
      noMint: a.noMint,
      offer,
      escrowUsdc: esc.usdc,
      escrowYes: esc.yes,
      escrowNo: esc.no,
      tokenProgram: TOKEN_PROGRAM_ID,
      associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
  return { ix, offer };
}

export function ixDeposit(program: Program, o: OfferAccount, underwriter: PublicKey, amount: bigint): Promise<TransactionInstruction> {
  const esc = escrowAddresses(o.address, o);
  return program.methods
    .deposit(bn(amount))
    .accountsStrict({
      underwriter,
      offer: o.address,
      underwriterUsdc: getAssociatedTokenAddressSync(o.collateralMint, underwriter),
      escrowUsdc: esc.usdc,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

export function ixWithdraw(program: Program, o: OfferAccount, underwriter: PublicKey, amount: bigint): Promise<TransactionInstruction> {
  const esc = escrowAddresses(o.address, o);
  return program.methods
    .withdraw(bn(amount))
    .accountsStrict({
      underwriter,
      offer: o.address,
      escrowUsdc: esc.usdc,
      escrowYes: esc.yes,
      escrowNo: esc.no,
      underwriterUsdc: getAssociatedTokenAddressSync(o.collateralMint, underwriter),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

/**
 * buy_right. The underwriter's USDC ATA must already exist (the program does not create it):
 * prepend `createAssociatedTokenAccountIdempotentInstruction` for it (and for the buyer's if needed).
 */
export function ixBuyRight(program: Program, o: OfferAccount, buyer: PublicKey, side: RqSide, amount: bigint): Promise<TransactionInstruction> {
  const esc = escrowAddresses(o.address, o);
  return program.methods
    .buyRight(sideArg(side), bn(amount))
    .accountsStrict({
      buyer,
      offer: o.address,
      market: o.market,
      right: rightPda(o.address, buyer, program.programId),
      buyerUsdc: getAssociatedTokenAddressSync(o.collateralMint, buyer),
      underwriterUsdc: getAssociatedTokenAddressSync(o.collateralMint, o.underwriter),
      escrowUsdc: esc.usdc,
      escrowYes: esc.yes,
      escrowNo: esc.no,
      tokenProgram: TOKEN_PROGRAM_ID,
      systemProgram: SystemProgram.programId,
    })
    .instruction();
}

/**
 * exercise. `marketVault` is `market.vault` from the pm-AMM Market account (the program checks it).
 * The holder's token ATA for `side` and USDC ATA must exist beforehand.
 */
export function ixExercise(
  program: Program,
  o: OfferAccount,
  holder: PublicKey,
  side: RqSide,
  amount: bigint,
  marketVault: PublicKey,
  pmAmmProgram: PublicKey = PM_AMM_PROGRAM_ID,
): Promise<TransactionInstruction> {
  const esc = escrowAddresses(o.address, o);
  return program.methods
    .exercise(sideArg(side), bn(amount))
    .accountsStrict({
      holder,
      offer: o.address,
      right: rightPda(o.address, holder, program.programId),
      market: o.market,
      collateralMint: o.collateralMint,
      yesMint: o.yesMint,
      noMint: o.noMint,
      marketVault,
      holderToken: getAssociatedTokenAddressSync(side === "yes" ? o.yesMint : o.noMint, holder),
      holderUsdc: getAssociatedTokenAddressSync(o.collateralMint, holder),
      escrowUsdc: esc.usdc,
      escrowYes: esc.yes,
      escrowNo: esc.no,
      pmAmmProgram,
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

/** reclaim (after expiry). The underwriter's USDC / YES / NO ATAs must exist (create them idempotently first). */
export function ixReclaim(program: Program, o: OfferAccount, underwriter: PublicKey): Promise<TransactionInstruction> {
  const esc = escrowAddresses(o.address, o);
  return program.methods
    .reclaim()
    .accountsStrict({
      underwriter,
      offer: o.address,
      escrowUsdc: esc.usdc,
      escrowYes: esc.yes,
      escrowNo: esc.no,
      underwriterUsdc: getAssociatedTokenAddressSync(o.collateralMint, underwriter),
      underwriterYes: getAssociatedTokenAddressSync(o.yesMint, underwriter),
      underwriterNo: getAssociatedTokenAddressSync(o.noMint, underwriter),
      tokenProgram: TOKEN_PROGRAM_ID,
    })
    .instruction();
}

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

export interface DecodedProgramError {
  /** rage_quit error name when the failing program is rage_quit and the code is 6000-6011. */
  code: RageQuitErrorCode | null;
  /** Raw custom error number, if one was found. */
  number: number | null;
  /** Anchor framework error name (e.g. AccountNotInitialized) from the logs, if any. */
  anchorName: string | null;
  /** True if the first failing program in the logs is not rage_quit (e.g. pm-AMM inside redeem_pair). */
  otherProgram: boolean;
  /** The "Error Message:" text from the logs, if any. */
  message: string | null;
}

/** Name for a rage_quit custom error number, or null. */
export function rageQuitErrorFromNumber(n: number): RageQuitErrorCode | null {
  return n >= 6000 && n < 6000 + RAGE_QUIT_ERROR_NAMES.length ? RAGE_QUIT_ERROR_NAMES[n - 6000] : null;
}

/** Pull logs out of web3.js SendTransactionError / Anchor errors / simulation results. */
export function errorLogs(e: unknown): string[] {
  const x = e as { logs?: unknown; transactionLogs?: unknown; simulationResponse?: { logs?: unknown }; message?: unknown } | null;
  for (const c of [x?.logs, x?.transactionLogs, x?.simulationResponse?.logs]) {
    if (Array.isArray(c)) return c.map(String);
  }
  // web3.js SendTransactionError embeds "Logs: [ ... ]" in its message.
  if (typeof x?.message === "string") {
    const m = /Logs:\s*(\[[\s\S]*\])/.exec(x.message);
    if (m) {
      try {
        const arr = JSON.parse(m[1]);
        if (Array.isArray(arr)) return arr.map(String);
      } catch {
        /* fall through */
      }
    }
  }
  return [];
}

/**
 * Decode a failed transaction into a rage_quit error. Works from, in order: program logs
 * ("Program <id> failed: custom program error: 0x1776", "Error Code: X. Error Number: N. Error Message: ..."),
 * an InstructionError `{ Custom: n }` in the message/object, and Anchor's `error.errorCode`.
 * Custom errors from other programs (pm-AMM) are flagged `otherProgram` and never mapped.
 */
export function decodeProgramError(e: unknown, extraLogs: string[] = []): DecodedProgramError {
  const logs = [...extraLogs, ...errorLogs(e)];
  const out: DecodedProgramError = { code: null, number: null, anchorName: null, otherProgram: false, message: null };

  const rqId = RAGE_QUIT_PROGRAM_ID.toBase58();
  for (const line of logs) {
    const failed = /^Program (\w+) failed: custom program error: 0x([0-9a-fA-F]+)/.exec(line);
    if (failed) {
      out.number = parseInt(failed[2], 16);
      out.otherProgram = failed[1] !== rqId;
      break;
    }
  }
  for (const line of logs) {
    const m = /Error Code: (\w+)\. Error Number: (\d+)\. Error Message: (.*?)\.?$/.exec(line);
    if (m) {
      out.anchorName = m[1];
      out.number ??= Number(m[2]);
      out.message = m[3];
      break;
    }
  }

  if (out.number === null) {
    const any = e as { error?: { errorCode?: { number?: number; code?: string } }; message?: unknown } | null;
    const ec = any?.error?.errorCode;
    if (ec?.number !== undefined) {
      out.number = ec.number;
      out.anchorName ??= ec.code ?? null;
    } else {
      const text = typeof any?.message === "string" ? any.message : typeof e === "string" ? e : safeJson(e);
      const hex = /custom program error: 0x([0-9a-fA-F]+)/.exec(text);
      const dec = /"Custom":\s*(\d+)/.exec(text) ?? /\{\s*"?Custom"?\s*:\s*(\d+)\s*\}/.exec(text) ?? /Error Number: (\d+)/.exec(text);
      if (hex) out.number = parseInt(hex[1], 16);
      else if (dec) out.number = Number(dec[1]);
    }
  }

  if (out.number !== null && !out.otherProgram) out.code = rageQuitErrorFromNumber(out.number);
  if (out.code === null && out.anchorName && (RAGE_QUIT_ERROR_NAMES as readonly string[]).includes(out.anchorName)) {
    out.code = out.anchorName as RageQuitErrorCode;
  }
  return out;
}

function safeJson(v: unknown): string {
  try {
    return JSON.stringify(v) ?? "";
  } catch {
    return String(v);
  }
}
