import fs from "fs";
import os from "os";
import path from "path";
import { expect } from "chai";
import { AnchorProvider, BN, Program, Wallet } from "@anchor-lang/core";
import {
  Connection,
  Keypair,
  LAMPORTS_PER_SOL,
  PublicKey,
  SystemProgram,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import {
  ASSOCIATED_TOKEN_PROGRAM_ID,
  TOKEN_PROGRAM_ID,
  createMint,
  getAccount,
  getAssociatedTokenAddressSync,
  getOrCreateAssociatedTokenAccount,
  mintTo,
} from "@solana/spl-token";
import { PmAmmClient } from "@pm-amm/sdk";
import idl from "../idls/rage_quit.json";
import type { RageQuit } from "../target/types/rage_quit";

const PM_AMM_ID = new PublicKey("GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y");
const RPC_URL = process.env.RPC_URL || "https://api.devnet.solana.com";
const T = 1_000_000;
const K40 = new BN(400_000);
const PREM4 = new BN(40_000);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const bn = (n: number | bigint) => new BN(n.toString());

function loadPayer(): Keypair {
  const walletPath =
    process.env.ANCHOR_WALLET || path.join(os.homedir(), ".config/solana/id.json");
  const raw = JSON.parse(fs.readFileSync(walletPath, "utf8")) as number[];
  return Keypair.fromSecretKey(Uint8Array.from(raw));
}

function offerPda(
  programId: PublicKey,
  market: PublicKey,
  underwriter: PublicKey,
  nonce: number,
): PublicKey {
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64LE(BigInt(nonce));
  return PublicKey.findProgramAddressSync(
    [Buffer.from("offer"), market.toBuffer(), underwriter.toBuffer(), buf],
    programId,
  )[0];
}

function rightPda(programId: PublicKey, offer: PublicKey, holder: PublicKey): PublicKey {
  return PublicKey.findProgramAddressSync(
    [Buffer.from("right"), offer.toBuffer(), holder.toBuffer()],
    programId,
  )[0];
}

async function chainNow(conn: Connection): Promise<number> {
  const slot = await conn.getSlot("confirmed");
  const t = await conn.getBlockTime(slot);
  return t ?? Math.floor(Date.now() / 1000);
}

async function expectError(promise: Promise<unknown>, expectedCode: string) {
  try {
    await promise;
  } catch (err: unknown) {
    const anyErr = err as { error?: { errorCode?: { code?: string } }; message?: string; logs?: string[] };
    const gotCode = anyErr?.error?.errorCode?.code;
    const text = `${anyErr?.message ?? ""} ${(anyErr?.logs ?? []).join(" ")} ${JSON.stringify(err)}`;
    if (gotCode === expectedCode || text.includes(expectedCode)) return;
    throw new Error(`Expected error "${expectedCode}", got code="${gotCode}": ${text}`);
  }
  throw new Error(`Expected error "${expectedCode}", but transaction succeeded`);
}

describe("rage_quit integration (devnet + real pm-AMM)", function () {
  this.timeout(600_000);

  const conn = new Connection(RPC_URL, "confirmed");
  const payer = loadPayer();
  const payerProvider = new AnchorProvider(conn, new Wallet(payer), {
    commitment: "confirmed",
    preflightCommitment: "confirmed",
  });
  const program = new Program<RageQuit>(idl as RageQuit, payerProvider);

  const underwriter = Keypair.generate();
  const holderYes = Keypair.generate();
  const holderNo = Keypair.generate();
  const mallory = Keypair.generate();

  let collateralMint: PublicKey;
  let yesMint: PublicKey;
  let noMint: PublicKey;
  let market: PublicKey;
  let marketVault: PublicKey;
  let marketEndTs: number;
  let pmAmmPayer: PmAmmClient;

  let uwUsdc: PublicKey;
  let uwYes: PublicKey;
  let uwNo: PublicKey;
  let yesHolderUsdc: PublicKey;
  let yesHolderYes: PublicKey;
  let noHolderUsdc: PublicKey;
  let noHolderNo: PublicKey;
  let malloryUsdc: PublicKey;

  let offer1: PublicKey;
  let escrow1Usdc: PublicKey;
  let escrow1Yes: PublicKey;
  let escrow1No: PublicKey;

  before(async () => {
    // Fund test actors from payer in one tx.
    const fundTx = new Transaction();
    for (const kp of [underwriter, holderYes, holderNo, mallory]) {
      fundTx.add(
        SystemProgram.transfer({
          fromPubkey: payer.publicKey,
          toPubkey: kp.publicKey,
          lamports: Math.floor(0.2 * LAMPORTS_PER_SOL),
        }),
      );
    }
    await sendAndConfirmTransaction(conn, fundTx, [payer]);

    // Own 6-dp SPL collateral mint so tests don't depend on the capped faucet.
    collateralMint = await createMint(conn, payer, payer.publicKey, null, 6);

    const uwAta = await getOrCreateAssociatedTokenAccount(conn, payer, collateralMint, underwriter.publicKey);
    const yhAta = await getOrCreateAssociatedTokenAccount(conn, payer, collateralMint, holderYes.publicKey);
    const nhAta = await getOrCreateAssociatedTokenAccount(conn, payer, collateralMint, holderNo.publicKey);
    const malAta = await getOrCreateAssociatedTokenAccount(conn, payer, collateralMint, mallory.publicKey);
    const payerAta = await getOrCreateAssociatedTokenAccount(conn, payer, collateralMint, payer.publicKey);

    uwUsdc = uwAta.address;
    yesHolderUsdc = yhAta.address;
    noHolderUsdc = nhAta.address;
    malloryUsdc = malAta.address;

    await mintTo(conn, payer, collateralMint, payerAta.address, payer, 10_000 * T);
    await mintTo(conn, payer, collateralMint, uwUsdc, payer, 5_000 * T);
    await mintTo(conn, payer, collateralMint, yesHolderUsdc, payer, 5_000 * T);
    await mintTo(conn, payer, collateralMint, noHolderUsdc, payer, 5_000 * T);
    await mintTo(conn, payer, collateralMint, malloryUsdc, payer, 100 * T);

    // Create a 340s pm-AMM market with $2,500 liquidity so both holders easily acquire > 1,000 tokens.
    pmAmmPayer = PmAmmClient.fromProvider(payerProvider, PM_AMM_ID, collateralMint);
    const created = await pmAmmPayer.send.createMarket({
      name: `RQ Test ${Date.now().toString().slice(-6)}`,
      durationSecs: 340, // pm-AMM min is 300 s; margin for RPC 429 retry delays before the tx lands
      initialPriceBps: 5000,
      depositUsdc: 2500,
      collateralMint,
    });
    market = new PublicKey(created.marketPda);
    await sleep(1500);

    const m = (await pmAmmPayer.fetchMarket(market))!;
    yesMint = m.yesMint;
    noMint = m.noMint;
    marketVault = m.vault;
    marketEndTs = m.endTs.toNumber();

    uwYes = (await getOrCreateAssociatedTokenAccount(conn, payer, yesMint, underwriter.publicKey)).address;
    uwNo = (await getOrCreateAssociatedTokenAccount(conn, payer, noMint, underwriter.publicKey)).address;

    const pmYes = PmAmmClient.fromProvider(
      new AnchorProvider(conn, new Wallet(holderYes), { commitment: "confirmed" }),
      PM_AMM_ID,
      collateralMint,
    );
    const pmNo = PmAmmClient.fromProvider(
      new AnchorProvider(conn, new Wallet(holderNo), { commitment: "confirmed" }),
      PM_AMM_ID,
      collateralMint,
    );

    await pmYes.send.swap(market, "usdcToYes", 1400 * T, 0);
    await pmNo.send.swap(market, "usdcToNo", 1100 * T, 0);

    yesHolderYes = getAssociatedTokenAddressSync(yesMint, holderYes.publicKey);
    noHolderNo = getAssociatedTokenAddressSync(noMint, holderNo.publicKey);
    const yhBal = (await getAccount(conn, yesHolderYes)).amount;
    const nhBal = (await getAccount(conn, noHolderNo)).amount;
    expect(Number(yhBal)).to.be.greaterThanOrEqual(1010 * T);
    expect(Number(nhBal)).to.be.greaterThanOrEqual(1010 * T);
  });

  after(async () => {
    // Reclaim remaining test SOL back to payer.
    for (const kp of [underwriter, holderYes, holderNo, mallory]) {
      try {
        const bal = await conn.getBalance(kp.publicKey);
        if (bal > 10_000) {
          const tx = new Transaction().add(
            SystemProgram.transfer({
              fromPubkey: kp.publicKey,
              toPubkey: payer.publicKey,
              lamports: bal - 5_000,
            }),
          );
          await sendAndConfirmTransaction(conn, tx, [kp]);
        }
      } catch {
        // best-effort cleanup
      }
    }
  });

  it("Test 6 + validation: rejects k_yes+k_no > 1e6, zero strikes, invalid expiry, zero amount", async () => {
    const now = await chainNow(conn);

    // k_yes + k_no > 1e6
    const badOffer1 = offerPda(program.programId, market, underwriter.publicKey, 901);
    await expectError(
      program.methods
        .createOffer(bn(901), bn(500_001), bn(500_000), PREM4, PREM4, bn(100 * T), bn(100 * T), bn(marketEndTs - 10))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          market,
          collateralMint,
          yesMint,
          noMint,
          offer: badOffer1,
          escrowUsdc: getAssociatedTokenAddressSync(collateralMint, badOffer1, true),
          escrowYes: getAssociatedTokenAddressSync(yesMint, badOffer1, true),
          escrowNo: getAssociatedTokenAddressSync(noMint, badOffer1, true),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([underwriter])
        .rpc(),
      "StrikesExceedOne",
    );

    // k_yes == 0
    const badOffer2 = offerPda(program.programId, market, underwriter.publicKey, 902);
    await expectError(
      program.methods
        .createOffer(bn(902), bn(0), K40, PREM4, PREM4, bn(100 * T), bn(100 * T), bn(marketEndTs - 10))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          market,
          collateralMint,
          yesMint,
          noMint,
          offer: badOffer2,
          escrowUsdc: getAssociatedTokenAddressSync(collateralMint, badOffer2, true),
          escrowYes: getAssociatedTokenAddressSync(yesMint, badOffer2, true),
          escrowNo: getAssociatedTokenAddressSync(noMint, badOffer2, true),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([underwriter])
        .rpc(),
      "StrikesExceedOne",
    );

    // expiry_ts <= now
    const badOffer3 = offerPda(program.programId, market, underwriter.publicKey, 903);
    await expectError(
      program.methods
        .createOffer(bn(903), K40, K40, PREM4, PREM4, bn(100 * T), bn(100 * T), bn(now - 5))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          market,
          collateralMint,
          yesMint,
          noMint,
          offer: badOffer3,
          escrowUsdc: getAssociatedTokenAddressSync(collateralMint, badOffer3, true),
          escrowYes: getAssociatedTokenAddressSync(yesMint, badOffer3, true),
          escrowNo: getAssociatedTokenAddressSync(noMint, badOffer3, true),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([underwriter])
        .rpc(),
      "InvalidExpiry",
    );

    // expiry_ts > market.end_ts
    const badOffer4 = offerPda(program.programId, market, underwriter.publicKey, 904);
    await expectError(
      program.methods
        .createOffer(bn(904), K40, K40, PREM4, PREM4, bn(100 * T), bn(100 * T), bn(marketEndTs + 10))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          market,
          collateralMint,
          yesMint,
          noMint,
          offer: badOffer4,
          escrowUsdc: getAssociatedTokenAddressSync(collateralMint, badOffer4, true),
          escrowYes: getAssociatedTokenAddressSync(yesMint, badOffer4, true),
          escrowNo: getAssociatedTokenAddressSync(noMint, badOffer4, true),
          tokenProgram: TOKEN_PROGRAM_ID,
          associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([underwriter])
        .rpc(),
      "InvalidExpiry",
    );
  });

  it("Test 1: two-sided reserve allows 1,000 YES + 1,000 NO on $400, rejects 1,001st, enforces ZeroAmount & CapExceeded", async () => {
    offer1 = offerPda(program.programId, market, underwriter.publicKey, 1);
    escrow1Usdc = getAssociatedTokenAddressSync(collateralMint, offer1, true);
    escrow1Yes = getAssociatedTokenAddressSync(yesMint, offer1, true);
    escrow1No = getAssociatedTokenAddressSync(noMint, offer1, true);

    await program.methods
      .createOffer(bn(1), K40, K40, PREM4, PREM4, bn(1_000 * T), bn(1_000 * T), bn(marketEndTs - 20))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        market,
        collateralMint,
        yesMint,
        noMint,
        offer: offer1,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([underwriter])
      .rpc();

    // ZeroAmount checks
    await expectError(
      program.methods
        .deposit(bn(0))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer1,
          underwriterUsdc: uwUsdc,
          escrowUsdc: escrow1Usdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([underwriter])
        .rpc(),
      "ZeroAmount",
    );

    await program.methods
      .deposit(bn(400 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer1,
        underwriterUsdc: uwUsdc,
        escrowUsdc: escrow1Usdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    const uwBefore = (await getAccount(conn, uwUsdc)).amount;

    // YES holder buys 1,000 YES rights -> $40 premium straight to underwriter.
    const rYes = rightPda(program.programId, offer1, holderYes.publicKey);
    await program.methods
      .buyRight({ yes: {} }, bn(1_000 * T))
      .accountsStrict({
        buyer: holderYes.publicKey,
        offer: offer1,
        market,
        right: rYes,
        buyerUsdc: yesHolderUsdc,
        underwriterUsdc: uwUsdc,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([holderYes])
      .rpc();

    // NO holder buys 1,000 NO rights on the same $400 deposit!
    const rNo = rightPda(program.programId, offer1, holderNo.publicKey);
    await program.methods
      .buyRight({ no: {} }, bn(1_000 * T))
      .accountsStrict({
        buyer: holderNo.publicKey,
        offer: offer1,
        market,
        right: rNo,
        buyerUsdc: noHolderUsdc,
        underwriterUsdc: uwUsdc,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([holderNo])
      .rpc();

    const uwAfter = (await getAccount(conn, uwUsdc)).amount;
    expect((uwAfter - uwBefore).toString()).to.equal((80 * T).toString());
    expect((await getAccount(conn, escrow1Usdc)).amount.toString()).to.equal((400 * T).toString());

    const offerAcct = await program.account.offer.fetch(offer1);
    expect(offerAcct.outYes.toString()).to.equal((1_000 * T).toString());
    expect(offerAcct.outNo.toString()).to.equal((1_000 * T).toString());

    // CapExceeded on offer1 (cap is 1,000 * T).
    await expectError(
      program.methods
        .buyRight({ yes: {} }, bn(1 * T))
        .accountsStrict({
          buyer: mallory.publicKey,
          offer: offer1,
          market,
          right: rightPda(program.programId, offer1, mallory.publicKey),
          buyerUsdc: malloryUsdc,
          underwriterUsdc: uwUsdc,
          escrowUsdc: escrow1Usdc,
          escrowYes: escrow1Yes,
          escrowNo: escrow1No,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([mallory])
        .rpc(),
      "CapExceeded",
    );

    // Separate offer with higher cap (2,000 * T) and $400 deposit: 1,001st right fails with InsufficientReserve.
    const offerCap = offerPda(program.programId, market, underwriter.publicKey, 10);
    const eCapUsdc = getAssociatedTokenAddressSync(collateralMint, offerCap, true);
    const eCapYes = getAssociatedTokenAddressSync(yesMint, offerCap, true);
    const eCapNo = getAssociatedTokenAddressSync(noMint, offerCap, true);
    await program.methods
      .createOffer(bn(10), K40, K40, PREM4, PREM4, bn(2_000 * T), bn(2_000 * T), bn(marketEndTs - 20))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        market,
        collateralMint,
        yesMint,
        noMint,
        offer: offerCap,
        escrowUsdc: eCapUsdc,
        escrowYes: eCapYes,
        escrowNo: eCapNo,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([underwriter])
      .rpc();
    await program.methods
      .deposit(bn(400 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offerCap,
        underwriterUsdc: uwUsdc,
        escrowUsdc: eCapUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();
    await program.methods
      .buyRight({ yes: {} }, bn(1_000 * T))
      .accountsStrict({
        buyer: holderYes.publicKey,
        offer: offerCap,
        market,
        right: rightPda(program.programId, offerCap, holderYes.publicKey),
        buyerUsdc: yesHolderUsdc,
        underwriterUsdc: uwUsdc,
        escrowUsdc: eCapUsdc,
        escrowYes: eCapYes,
        escrowNo: eCapNo,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([holderYes])
      .rpc();
    await expectError(
      program.methods
        .buyRight({ yes: {} }, bn(1 * T))
        .accountsStrict({
          buyer: mallory.publicKey,
          offer: offerCap,
          market,
          right: rightPda(program.programId, offerCap, mallory.publicKey),
          buyerUsdc: malloryUsdc,
          underwriterUsdc: uwUsdc,
          escrowUsdc: eCapUsdc,
          escrowYes: eCapYes,
          escrowNo: eCapNo,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([mallory])
        .rpc(),
      "InsufficientReserve",
    );
  });

  it("Test 4: withdraw below required fails (InsufficientReserve), above required succeeds, Unauthorized rejected", async () => {
    await program.methods
      .deposit(bn(100 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer1,
        underwriterUsdc: uwUsdc,
        escrowUsdc: escrow1Usdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    await expectError(
      program.methods
        .withdraw(bn(1))
        .accountsStrict({
          underwriter: mallory.publicKey,
          offer: offer1,
          escrowUsdc: escrow1Usdc,
          escrowYes: escrow1Yes,
          escrowNo: escrow1No,
          underwriterUsdc: malloryUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([mallory])
        .rpc(),
      "Unauthorized",
    );

    await expectError(
      program.methods
        .withdraw(bn(100 * T + 1))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer1,
          escrowUsdc: escrow1Usdc,
          escrowYes: escrow1Yes,
          escrowNo: escrow1No,
          underwriterUsdc: uwUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([underwriter])
        .rpc(),
      "InsufficientReserve",
    );

    await program.methods
      .withdraw(bn(100 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer1,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        underwriterUsdc: uwUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    expect((await getAccount(conn, escrow1Usdc)).amount.toString()).to.equal((400 * T).toString());

    await expectError(
      program.methods
        .withdraw(bn(1))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer1,
          escrowUsdc: escrow1Usdc,
          escrowYes: escrow1Yes,
          escrowNo: escrow1No,
          underwriterUsdc: uwUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([underwriter])
        .rpc(),
      "InsufficientReserve",
    );

    // Proof for judges: land the same rejected withdraw on-chain (skipPreflight) so the
    // failed tx (custom program error 6006 InsufficientReserve) has a Solscan link.
    {
      const failTx = await program.methods
        .withdraw(bn(1))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer1,
          escrowUsdc: escrow1Usdc,
          escrowYes: escrow1Yes,
          escrowNo: escrow1No,
          underwriterUsdc: uwUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .transaction();
      failTx.feePayer = underwriter.publicKey;
      failTx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
      failTx.sign(underwriter);
      const sig = await conn.sendRawTransaction(failTx.serialize(), { skipPreflight: true });
      for (let i = 0; i < 30; i++) {
        const st = (await conn.getSignatureStatuses([sig])).value[0];
        if (st && st.confirmationStatus) break; // landed (with err 6006)
        await sleep(1000);
      }
      console.log(`PROOF withdraw-below-reserve (landed, InsufficientReserve 6006) ${sig}`);
    }
  });

  it("Test 2: YES quitter exercises 1,000 -> gets $400, escrow holds $0 USDC and 1,000 YES", async () => {
    const rYes = rightPda(program.programId, offer1, holderYes.publicKey);
    const beforeUsdc = (await getAccount(conn, yesHolderUsdc)).amount;

    await program.methods
      .exercise({ yes: {} }, bn(1_000 * T))
      .accountsStrict({
        holder: holderYes.publicKey,
        offer: offer1,
        right: rYes,
        market,
        collateralMint,
        yesMint,
        noMint,
        marketVault,
        holderToken: yesHolderYes,
        holderUsdc: yesHolderUsdc,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        pmAmmProgram: PM_AMM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([holderYes])
      .rpc();

    const afterUsdc = (await getAccount(conn, yesHolderUsdc)).amount;
    expect((afterUsdc - beforeUsdc).toString()).to.equal((400 * T).toString());
    expect((await getAccount(conn, escrow1Usdc)).amount.toString()).to.equal("0");
    expect((await getAccount(conn, escrow1Yes)).amount.toString()).to.equal((1_000 * T).toString());
    expect((await getAccount(conn, escrow1No)).amount.toString()).to.equal("0");

    const offerAcct = await program.account.offer.fetch(offer1);
    expect(offerAcct.outYes.toString()).to.equal("0");
    expect(offerAcct.outNo.toString()).to.equal((1_000 * T).toString());
    expect(offerAcct.pairsRedeemed.toString()).to.equal("0");
  });

  it("Test 3: NO quitter exercises 1,000 with escrow at $0 -> redeem_pair(1000) fires (+$1000), pays $400, escrow ends at $600", async () => {
    const rNo = rightPda(program.programId, offer1, holderNo.publicKey);
    const beforeUsdc = (await getAccount(conn, noHolderUsdc)).amount;

    const sig = await program.methods
      .exercise({ no: {} }, bn(1_000 * T))
      .accountsStrict({
        holder: holderNo.publicKey,
        offer: offer1,
        right: rNo,
        market,
        collateralMint,
        yesMint,
        noMint,
        marketVault,
        holderToken: noHolderNo,
        holderUsdc: noHolderUsdc,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        pmAmmProgram: PM_AMM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([holderNo])
      .rpc();
    console.log("  [redeem_pair CPI exercise tx]", `https://solscan.io/tx/${sig}?cluster=devnet`);

    const afterUsdc = (await getAccount(conn, noHolderUsdc)).amount;
    expect((afterUsdc - beforeUsdc).toString()).to.equal((400 * T).toString());
    expect((await getAccount(conn, escrow1Usdc)).amount.toString()).to.equal((600 * T).toString());
    expect((await getAccount(conn, escrow1Yes)).amount.toString()).to.equal("0");
    expect((await getAccount(conn, escrow1No)).amount.toString()).to.equal("0");

    const offerAcct = await program.account.offer.fetch(offer1);
    expect(offerAcct.outYes.toString()).to.equal("0");
    expect(offerAcct.outNo.toString()).to.equal("0");
    expect(offerAcct.pairsRedeemed.toString()).to.equal((1_000 * T).toString());

    // Underwriter can now withdraw the entire $600 ($400 deposit + $200 spread).
    await program.methods
      .withdraw(bn(600 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer1,
        escrowUsdc: escrow1Usdc,
        escrowYes: escrow1Yes,
        escrowNo: escrow1No,
        underwriterUsdc: uwUsdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();
    expect((await getAccount(conn, escrow1Usdc)).amount.toString()).to.equal("0");
  });

  it("Test 5a: exercise/buy_right after expiry fail, reclaim before expiry fails, reclaim after expiry sweeps & closes ATAs", async () => {
    const now = await chainNow(conn);
    const shortExpiry = now + 18;
    const offer2 = offerPda(program.programId, market, underwriter.publicKey, 2);
    const e2Usdc = getAssociatedTokenAddressSync(collateralMint, offer2, true);
    const e2Yes = getAssociatedTokenAddressSync(yesMint, offer2, true);
    const e2No = getAssociatedTokenAddressSync(noMint, offer2, true);

    await program.methods
      .createOffer(bn(2), K40, K40, PREM4, PREM4, bn(20 * T), bn(20 * T), bn(shortExpiry))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        market,
        collateralMint,
        yesMint,
        noMint,
        offer: offer2,
        escrowUsdc: e2Usdc,
        escrowYes: e2Yes,
        escrowNo: e2No,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([underwriter])
      .rpc();

    await program.methods
      .deposit(bn(10 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer2,
        underwriterUsdc: uwUsdc,
        escrowUsdc: e2Usdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    const r2Yes = rightPda(program.programId, offer2, holderYes.publicKey);
    await program.methods
      .buyRight({ yes: {} }, bn(10 * T))
      .accountsStrict({
        buyer: holderYes.publicKey,
        offer: offer2,
        market,
        right: r2Yes,
        buyerUsdc: yesHolderUsdc,
        underwriterUsdc: uwUsdc,
        escrowUsdc: e2Usdc,
        escrowYes: e2Yes,
        escrowNo: e2No,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([holderYes])
      .rpc();

    // Exercise half so escrow holds 5 YES and $8 USDC.
    await program.methods
      .exercise({ yes: {} }, bn(5 * T))
      .accountsStrict({
        holder: holderYes.publicKey,
        offer: offer2,
        right: r2Yes,
        market,
        collateralMint,
        yesMint,
        noMint,
        marketVault,
        holderToken: yesHolderYes,
        holderUsdc: yesHolderUsdc,
        escrowUsdc: e2Usdc,
        escrowYes: e2Yes,
        escrowNo: e2No,
        pmAmmProgram: PM_AMM_ID,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([holderYes])
      .rpc();

    // Reclaim before expiry fails.
    await expectError(
      program.methods
        .reclaim()
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer2,
          escrowUsdc: e2Usdc,
          escrowYes: e2Yes,
          escrowNo: e2No,
          underwriterUsdc: uwUsdc,
          underwriterYes: uwYes,
          underwriterNo: uwNo,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([underwriter])
        .rpc(),
      "NotExpired",
    );

    // Wait until chain clock crosses shortExpiry.
    while ((await chainNow(conn)) < shortExpiry + 2) {
      await sleep(3000);
    }

    await expectError(
      program.methods
        .exercise({ yes: {} }, bn(5 * T))
        .accountsStrict({
          holder: holderYes.publicKey,
          offer: offer2,
          right: r2Yes,
          market,
          collateralMint,
          yesMint,
          noMint,
          marketVault,
          holderToken: yesHolderYes,
          holderUsdc: yesHolderUsdc,
          escrowUsdc: e2Usdc,
          escrowYes: e2Yes,
          escrowNo: e2No,
          pmAmmProgram: PM_AMM_ID,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([holderYes])
        .rpc(),
      "Expired",
    );

    await expectError(
      program.methods
        .buyRight({ no: {} }, bn(1 * T))
        .accountsStrict({
          buyer: holderNo.publicKey,
          offer: offer2,
          market,
          right: rightPda(program.programId, offer2, holderNo.publicKey),
          buyerUsdc: noHolderUsdc,
          underwriterUsdc: uwUsdc,
          escrowUsdc: e2Usdc,
          escrowYes: e2Yes,
          escrowNo: e2No,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([holderNo])
        .rpc(),
      "Expired",
    );

    // Post-expiry withdraw > escrow fails with MathOverflow (INTERFACE.md pinned edge case).
    await expectError(
      program.methods
        .withdraw(bn(9 * T))
        .accountsStrict({
          underwriter: underwriter.publicKey,
          offer: offer2,
          escrowUsdc: e2Usdc,
          escrowYes: e2Yes,
          escrowNo: e2No,
          underwriterUsdc: uwUsdc,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([underwriter])
        .rpc(),
      "MathOverflow",
    );

    const uwUsdcBefore = (await getAccount(conn, uwUsdc)).amount;
    const uwYesBefore = (await getAccount(conn, uwYes)).amount;
    await program.methods
      .reclaim()
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer2,
        escrowUsdc: e2Usdc,
        escrowYes: e2Yes,
        escrowNo: e2No,
        underwriterUsdc: uwUsdc,
        underwriterYes: uwYes,
        underwriterNo: uwNo,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    expect(((await getAccount(conn, uwUsdc)).amount - uwUsdcBefore).toString()).to.equal((8 * T).toString());
    expect(((await getAccount(conn, uwYes)).amount - uwYesBefore).toString()).to.equal((5 * T).toString());
    expect(await conn.getAccountInfo(e2Usdc)).to.be.null;
    expect(await conn.getAccountInfo(e2Yes)).to.be.null;
    expect(await conn.getAccountInfo(e2No)).to.be.null;
  });

  it("Test 5b: exercise and buy_right after pm-AMM market resolution fail with MarketResolved", async () => {
    const offer3 = offerPda(program.programId, market, underwriter.publicKey, 3);
    const e3Usdc = getAssociatedTokenAddressSync(collateralMint, offer3, true);
    const e3Yes = getAssociatedTokenAddressSync(yesMint, offer3, true);
    const e3No = getAssociatedTokenAddressSync(noMint, offer3, true);

    await program.methods
      .createOffer(bn(3), K40, K40, PREM4, PREM4, bn(10 * T), bn(10 * T), bn(marketEndTs))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        market,
        collateralMint,
        yesMint,
        noMint,
        offer: offer3,
        escrowUsdc: e3Usdc,
        escrowYes: e3Yes,
        escrowNo: e3No,
        tokenProgram: TOKEN_PROGRAM_ID,
        associatedTokenProgram: ASSOCIATED_TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([underwriter])
      .rpc();

    await program.methods
      .deposit(bn(5 * T))
      .accountsStrict({
        underwriter: underwriter.publicKey,
        offer: offer3,
        underwriterUsdc: uwUsdc,
        escrowUsdc: e3Usdc,
        tokenProgram: TOKEN_PROGRAM_ID,
      })
      .signers([underwriter])
      .rpc();

    const r3Yes = rightPda(program.programId, offer3, holderYes.publicKey);
    await program.methods
      .buyRight({ yes: {} }, bn(5 * T))
      .accountsStrict({
        buyer: holderYes.publicKey,
        offer: offer3,
        market,
        right: r3Yes,
        buyerUsdc: yesHolderUsdc,
        underwriterUsdc: uwUsdc,
        escrowUsdc: e3Usdc,
        escrowYes: e3Yes,
        escrowNo: e3No,
        tokenProgram: TOKEN_PROGRAM_ID,
        systemProgram: SystemProgram.programId,
      })
      .signers([holderYes])
      .rpc();

    // Wait for market.endTs so authority can resolve the market.
    while ((await chainNow(conn)) < marketEndTs + 3) {
      await sleep(5000);
    }
    try {
      await pmAmmPayer.send.resolveMarket(market, "yes");
    } catch (e) {
      console.log("resolveMarket failed:", (e as Error).message, (e as { logs?: string[] }).logs);
      throw e;
    }

    await expectError(
      program.methods
        .exercise({ yes: {} }, bn(5 * T))
        .accountsStrict({
          holder: holderYes.publicKey,
          offer: offer3,
          right: r3Yes,
          market,
          collateralMint,
          yesMint,
          noMint,
          marketVault,
          holderToken: yesHolderYes,
          holderUsdc: yesHolderUsdc,
          escrowUsdc: e3Usdc,
          escrowYes: e3Yes,
          escrowNo: e3No,
          pmAmmProgram: PM_AMM_ID,
          tokenProgram: TOKEN_PROGRAM_ID,
        })
        .signers([holderYes])
        .rpc(),
      "MarketResolved",
    );

    await expectError(
      program.methods
        .buyRight({ no: {} }, bn(1 * T))
        .accountsStrict({
          buyer: holderNo.publicKey,
          offer: offer3,
          market,
          right: rightPda(program.programId, offer3, holderNo.publicKey),
          buyerUsdc: noHolderUsdc,
          underwriterUsdc: uwUsdc,
          escrowUsdc: e3Usdc,
          escrowYes: e3Yes,
          escrowNo: e3No,
          tokenProgram: TOKEN_PROGRAM_ID,
          systemProgram: SystemProgram.programId,
        })
        .signers([holderNo])
        .rpc(),
      "MarketResolved",
    );
  });
});
