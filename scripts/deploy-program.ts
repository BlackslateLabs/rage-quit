/**
 * Deploys (or upgrades) an SBPF .so with the upgradeable loader, WITHOUT local ELF verification.
 * Why: the 3.x `solana` CLI verifies the ELF locally against its own feature set and refuses
 * SBPFv3 builds that the (newer) devnet accepts. Here the cluster's own simulation decides.
 *
 *   npx tsx scripts/deploy-program.ts --so <file.so> --program-keypair <json> --payer <json> \
 *       [--max-len N] [--rpc URL] [--buffer-keypair <json, created if missing>] [--close-buffer]
 *
 * Resumable: re-run with the same --buffer-keypair and only missing chunks are written.
 * Keypair files are only read, never printed or copied.
 */
import fs from "fs";
import {
  Connection,
  Keypair,
  PublicKey,
  SystemProgram,
  SYSVAR_CLOCK_PUBKEY,
  SYSVAR_RENT_PUBKEY,
  Transaction,
  TransactionInstruction,
} from "@solana/web3.js";

const LOADER = new PublicKey("BPFLoaderUpgradeab1e11111111111111111111111");
const arg = (n: string, d?: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const flag = (n: string) => process.argv.includes(`--${n}`);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const loadKp = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(fs.readFileSync(p, "utf8"))));

function u32(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}
function u64(n: number | bigint) {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
}

const CHUNK = 900;

async function main() {
  const so = fs.readFileSync(arg("so")!);
  const conn = new Connection(arg("rpc", "https://api.devnet.solana.com")!, "confirmed");
  const payer = loadKp(arg("payer")!);
  const program = loadKp(arg("program-keypair")!);
  const maxLen = Number(arg("max-len", String(so.length)));
  const bufPath = arg("buffer-keypair")!;
  let buffer: Keypair;
  if (fs.existsSync(bufPath)) buffer = loadKp(bufPath);
  else {
    buffer = Keypair.generate();
    fs.writeFileSync(bufPath, JSON.stringify(Array.from(buffer.secretKey)));
  }
  console.log(`program ${program.publicKey.toBase58()}  buffer ${buffer.publicKey.toBase58()}  size ${so.length}`);

  const bufSize = 37 + so.length;
  const send = async (tx: Transaction, signers: Keypair[], label: string) => {
    for (let a = 0; a < 5; a++) {
      try {
        tx.recentBlockhash = (await conn.getLatestBlockhash("confirmed")).blockhash;
        tx.feePayer = payer.publicKey;
        tx.sign(...signers);
        const sig = await conn.sendRawTransaction(tx.serialize(), { skipPreflight: false });
        await conn.confirmTransaction(sig, "confirmed");
        console.log(`${label}: ${sig}`);
        return sig;
      } catch (e) {
        const msg = String((e as Error).message);
        if (a === 4 || /custom program error|simulation failed/i.test(msg)) throw e;
        await sleep(1500 * (a + 1));
        tx = new Transaction().add(...tx.instructions);
      }
    }
  };

  // 1. create + initialize buffer (if absent)
  const existing = await conn.getAccountInfo(buffer.publicKey);
  if (!existing) {
    const rent = await conn.getMinimumBalanceForRentExemption(bufSize);
    const tx = new Transaction().add(
      SystemProgram.createAccount({
        fromPubkey: payer.publicKey,
        newAccountPubkey: buffer.publicKey,
        lamports: rent,
        space: bufSize,
        programId: LOADER,
      }),
      new TransactionInstruction({
        programId: LOADER,
        keys: [
          { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
          { pubkey: payer.publicKey, isSigner: false, isWritable: false },
        ],
        data: u32(0),
      }),
    );
    await send(tx, [payer, buffer], "init buffer");
  }

  // 2. write chunks (skip those already on chain)
  const onChain = (await conn.getAccountInfo(buffer.publicKey))!.data.subarray(37);
  const todo: number[] = [];
  for (let off = 0; off < so.length; off += CHUNK) {
    const end = Math.min(off + CHUNK, so.length);
    if (Buffer.compare(onChain.subarray(off, end), so.subarray(off, end)) !== 0) todo.push(off);
  }
  console.log(`chunks to write: ${todo.length}`);
  // Throttled fire-and-forget rounds (public devnet RPC rate-limits sendTransaction ~40 per 10 s):
  // send every missing chunk at RATE per second, then re-read the buffer and repeat for what is left.
  const RATE = Number(arg("rate", "3"));
  for (let round = 0; round < 10; round++) {
    const cur = (await conn.getAccountInfo(buffer.publicKey))!.data.subarray(37);
    const missing = todo.filter((off) => {
      const end = Math.min(off + CHUNK, so.length);
      return Buffer.compare(cur.subarray(off, end), so.subarray(off, end)) !== 0;
    });
    console.log(`round ${round}: ${missing.length} chunks missing`);
    if (!missing.length) break;
    let bh = await conn.getLatestBlockhash("confirmed");
    let bhAt = Date.now();
    for (const off of missing) {
      if (Date.now() - bhAt > 20_000) {
        bh = await conn.getLatestBlockhash("confirmed");
        bhAt = Date.now();
      }
      const bytes = so.subarray(off, Math.min(off + CHUNK, so.length));
      const tx = new Transaction().add(
        new TransactionInstruction({
          programId: LOADER,
          keys: [
            { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
            { pubkey: payer.publicKey, isSigner: true, isWritable: false },
          ],
          data: Buffer.concat([u32(1), u32(off), u64(bytes.length), bytes]),
        }),
      );
      tx.recentBlockhash = bh.blockhash;
      tx.feePayer = payer.publicKey;
      tx.sign(payer);
      try {
        await conn.sendRawTransaction(tx.serialize(), { skipPreflight: true, maxRetries: 3 });
      } catch (e) {
        await sleep(2000);
      }
      await sleep(1000 / RATE);
    }
    await sleep(8000);
  }

  // verify buffer
  const after = (await conn.getAccountInfo(buffer.publicKey))!.data.subarray(37, 37 + so.length);
  if (Buffer.compare(after, so) !== 0) throw new Error("buffer content mismatch after writes (re-run to resume)");
  console.log("buffer verified");

  // 3. deploy
  const programData = PublicKey.findProgramAddressSync([program.publicKey.toBuffer()], LOADER)[0];
  const progRent = await conn.getMinimumBalanceForRentExemption(36);
  const deployTx = new Transaction().add(
    SystemProgram.createAccount({
      fromPubkey: payer.publicKey,
      newAccountPubkey: program.publicKey,
      lamports: progRent,
      space: 36,
      programId: LOADER,
    }),
    new TransactionInstruction({
      programId: LOADER,
      keys: [
        { pubkey: payer.publicKey, isSigner: true, isWritable: true },
        { pubkey: programData, isSigner: false, isWritable: true },
        { pubkey: program.publicKey, isSigner: false, isWritable: true },
        { pubkey: buffer.publicKey, isSigner: false, isWritable: true },
        { pubkey: SYSVAR_RENT_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SYSVAR_CLOCK_PUBKEY, isSigner: false, isWritable: false },
        { pubkey: SystemProgram.programId, isSigner: false, isWritable: false },
        { pubkey: payer.publicKey, isSigner: true, isWritable: false },
      ],
      data: Buffer.concat([u32(2), u64(maxLen)]),
    }),
  );
  const sig = await send(deployTx, [payer, program], "DEPLOY");
  console.log(`DEPLOY_SIGNATURE ${sig}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
