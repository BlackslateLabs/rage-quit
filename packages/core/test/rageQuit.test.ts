import { describe, expect, it } from "vitest";
import { Keypair, PublicKey } from "@solana/web3.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import {
  OFFER_MARKET_OFFSET,
  RAGE_QUIT_ERROR_NAMES,
  RAGE_QUIT_IDL,
  RAGE_QUIT_PROGRAM_ID,
  accountDiscriminator,
  accountFieldOffset,
  decodeOffer,
  decodeProgramError,
  escrowAddresses,
  ixBuyRight,
  ixCreateOffer,
  ixExercise,
  ixReclaim,
  offerFiltersForMarket,
  offerPda,
  offerReserveView,
  rageQuitErrorFromNumber,
  rageQuitProgram,
  rightPda,
  type OfferAccount,
} from "../src";
import { Connection } from "@solana/web3.js";

const kp = () => Keypair.generate().publicKey;
const program = rageQuitProgram(new Connection("http://127.0.0.1:1"));

describe("idl", () => {
  it("core's copy equals idls/rage_quit.json", () => {
    const root = JSON.parse(readFileSync(fileURLToPath(new URL("../../../idls/rage_quit.json", import.meta.url)), "utf8"));
    const copy = JSON.parse(readFileSync(fileURLToPath(new URL("../src/idl/rage_quit.json", import.meta.url)), "utf8"));
    expect(copy).toEqual(root);
  });
  it("address matches the program id constant", () => {
    expect(RAGE_QUIT_IDL.address).toBe(RAGE_QUIT_PROGRAM_ID.toBase58());
  });
});

describe("pdas", () => {
  it("offer / right PDAs follow INTERFACE.md seeds", () => {
    const market = kp(), uw = kp(), holder = kp();
    const nonce = 0x0102030405060708n;
    const le = Buffer.from([8, 7, 6, 5, 4, 3, 2, 1]);
    const expected = PublicKey.findProgramAddressSync([Buffer.from("offer"), market.toBuffer(), uw.toBuffer(), le], RAGE_QUIT_PROGRAM_ID)[0];
    expect(offerPda(market, uw, nonce).equals(expected)).toBe(true);
    const o = offerPda(market, uw, nonce);
    const r = PublicKey.findProgramAddressSync([Buffer.from("right"), o.toBuffer(), holder.toBuffer()], RAGE_QUIT_PROGRAM_ID)[0];
    expect(rightPda(o, holder).equals(r)).toBe(true);
    expect(offerPda(market, uw, nonce + 1n).equals(o)).toBe(false);
  });
  it("escrow ATAs are owned by the offer PDA", () => {
    const o = kp();
    const mints = { collateralMint: kp(), yesMint: kp(), noMint: kp() };
    const e = escrowAddresses(o, mints);
    expect(new Set([e.usdc.toBase58(), e.yes.toBase58(), e.no.toBase58()]).size).toBe(3);
  });
});

describe("layout", () => {
  it("market offset is 8 + underwriter(32) = 40", () => {
    expect(OFFER_MARKET_OFFSET).toBe(40);
    expect(accountFieldOffset("Offer", "underwriter")).toBe(8);
    expect(accountFieldOffset("Offer", "kYes".replace("kYes", "k_yes"))).toBe(8 + 32 * 5);
    expect(accountFieldOffset("Offer", "bump")).toBe(8 + 32 * 5 + 8 * 11 + 8 + 8);
  });
  it("filters carry the discriminator and the market", () => {
    const market = kp();
    const f = offerFiltersForMarket(market);
    expect(f[1].memcmp.bytes).toBe(market.toBase58());
    expect(f[1].memcmp.offset).toBe(40);
    expect(f[0].memcmp.offset).toBe(0);
    expect(accountDiscriminator("Offer")).toEqual(Uint8Array.from([215, 88, 60, 71, 170, 162, 73, 229]));
  });
  it("decodes an encoded Offer", async () => {
    const market = kp(), uw = kp();
    const raw = await program.coder.accounts.encode("offer", {
      underwriter: uw,
      market,
      collateralMint: kp(),
      yesMint: kp(),
      noMint: kp(),
      kYes: bnv(400_000), kNo: bnv(400_000), premiumYes: bnv(40_000), premiumNo: bnv(40_000),
      capYes: bnv(1_000_000_000), capNo: bnv(1_000_000_000), soldYes: bnv(5), soldNo: bnv(6), outYes: bnv(3), outNo: bnv(4),
      pairsRedeemed: bnv(7), expiryTs: bnv(1_800_000_000), nonce: bnv(2n ** 63n + 5n), bump: 254,
    });
    const o = decodeOffer(program, kp(), raw);
    expect(o.market.equals(market)).toBe(true);
    expect(o.underwriter.equals(uw)).toBe(true);
    expect(o.nonce).toBe(2n ** 63n + 5n);
    expect(o.expiryTs).toBe(1_800_000_000);
    expect(o.pairsRedeemed).toBe(7n);
    expect(raw.subarray(OFFER_MARKET_OFFSET, OFFER_MARKET_OFFSET + 32).equals(market.toBuffer())).toBe(true);
  });
});

import BN from "bn.js";
function bnv(n: bigint | number) {
  return new BN(n.toString());
}

describe("errors", () => {
  it("maps 6000-6011 to names", () => {
    RAGE_QUIT_ERROR_NAMES.forEach((name, i) => expect(rageQuitErrorFromNumber(6000 + i)).toBe(name));
    expect(rageQuitErrorFromNumber(5999)).toBeNull();
    expect(rageQuitErrorFromNumber(6012)).toBeNull();
  });
  it("IDL error table agrees with RAGE_QUIT_ERROR_NAMES", () => {
    const errs = (RAGE_QUIT_IDL as unknown as { errors: { code: number; name: string }[] }).errors;
    errs.forEach((e) => expect(RAGE_QUIT_ERROR_NAMES[e.code - 6000]).toBe(e.name));
  });
  const id = RAGE_QUIT_PROGRAM_ID.toBase58();
  it("decodes from program logs", () => {
    const logs = [
      `Program ${id} invoke [1]`,
      "Program log: Instruction: Withdraw",
      "Program log: AnchorError thrown in programs/rage_quit/src/lib.rs:150. Error Code: InsufficientReserve. Error Number: 6006. Error Message: Escrow cannot cover.",
      `Program ${id} consumed 20000 of 200000 compute units`,
      `Program ${id} failed: custom program error: 0x1776`,
    ];
    const d = decodeProgramError({ logs });
    expect(d.code).toBe("InsufficientReserve");
    expect(d.number).toBe(6006);
    expect(d.otherProgram).toBe(false);
  });
  it("decodes from an InstructionError message and from anchor's errorCode", () => {
    expect(decodeProgramError(new Error('Transaction simulation failed: {"InstructionError":[0,{"Custom":6003}]}')).code).toBe("NotExpired");
    expect(decodeProgramError(new Error("custom program error: 0x177b")).code).toBe("ZeroAmount");
    expect(decodeProgramError({ error: { errorCode: { number: 6008, code: "Unauthorized" } } }).code).toBe("Unauthorized");
  });
  it("does not blame rage_quit for a pm-AMM error inside redeem_pair", () => {
    const pm = "GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y";
    const d = decodeProgramError({ logs: [`Program ${pm} failed: custom program error: 0x1771`, `Program ${id} failed: custom program error: 0x1771`] });
    expect(d.otherProgram).toBe(true);
    expect(d.code).toBeNull();
  });
  it("captures framework errors without mapping them", () => {
    const d = decodeProgramError({
      logs: ["Program log: AnchorError caused by account: underwriter_usdc. Error Code: AccountNotInitialized. Error Number: 3012. Error Message: The program expected this account to be already initialized.", `Program ${id} failed: custom program error: 0xbc4`],
    });
    expect(d.code).toBeNull();
    expect(d.anchorName).toBe("AccountNotInitialized");
    expect(d.number).toBe(3012);
  });
});

describe("reserve view", () => {
  const base = {
    address: kp(), underwriter: kp(), market: kp(), collateralMint: kp(), yesMint: kp(), noMint: kp(),
    kYes: 400_000n, kNo: 400_000n, premiumYes: 0n, premiumNo: 0n, capYes: 0n, capNo: 0n, soldYes: 0n, soldNo: 0n,
    outYes: 1_000_000_000n, outNo: 1_000_000_000n, pairsRedeemed: 0n, expiryTs: 1000, nonce: 1n, bump: 255,
  } as OfferAccount;
  it("matches the 4-corner reserve and withdrawable rules", () => {
    const v = offerReserveView(base, { usdc: 500_000_000n, yes: 0n, no: 0n }, 500);
    expect(v.required).toBe(400_000_000n); // YES+NO both exercised nets 1000 pairs: 400+400-1000 < 0; worst corner is one side: 400
    expect(v.naive).toBe(800_000_000n);
    expect(v.withdrawable).toBe(100_000_000n);
    const after = offerReserveView(base, { usdc: 500_000_000n, yes: 0n, no: 0n }, 1000);
    expect(after.withdrawable).toBe(500_000_000n);
  });
});

describe("instruction builders", () => {
  it("lists accounts in IDL order with the right flags", async () => {
    const o = { ...({} as OfferAccount), address: kp(), underwriter: kp(), market: kp(), collateralMint: kp(), yesMint: kp(), noMint: kp() } as OfferAccount;
    const buyer = kp(), vault = kp();
    const idl = RAGE_QUIT_IDL as unknown as { instructions: { name: string; accounts: { name: string; writable?: boolean; signer?: boolean }[] }[] };
    const check = (ixName: string, ix: { keys: { isSigner: boolean; isWritable: boolean }[] }) => {
      const spec = idl.instructions.find((i) => i.name === ixName)!;
      expect(ix.keys.length).toBe(spec.accounts.length);
      spec.accounts.forEach((a, i) => {
        expect(ix.keys[i].isSigner).toBe(!!a.signer);
        expect(ix.keys[i].isWritable).toBe(!!a.writable);
      });
    };
    check("buy_right", await ixBuyRight(program, o, buyer, "yes", 5n));
    check("exercise", await ixExercise(program, o, buyer, "no", 5n, vault));
    check("reclaim", await ixReclaim(program, o, o.underwriter));
    const { ix, offer } = await ixCreateOffer(program, { ...o, nonce: 9n, kYes: 1n, kNo: 1n, premiumYes: 0n, premiumNo: 0n, capYes: 1n, capNo: 1n, expiryTs: 5, market: o.market });
    check("create_offer", ix);
    expect(offer.equals(offerPda(o.market, o.underwriter, 9n))).toBe(true);
  });
});
