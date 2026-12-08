/**
 * Labels the rage_quit transactions on devnet (by program log) so they can be pasted into
 * deployments/devnet.json. Usage:
 *   npx tsx scripts/devnet-proofs.ts [--rpc URL] [--limit 200] [--after <signature>]
 * Prints a JSON array of { label, signature, solscan, err }.
 */
import { Connection, PublicKey } from "@solana/web3.js";

const PROGRAM = "4iiVL4oSLQ7fvdKpQ7vgfWMUyXeuGeZbCHsGPMnmqDNb";
const arg = (n: string, d?: string) => {
  const i = process.argv.indexOf(`--${n}`);
  return i >= 0 ? process.argv[i + 1] : d;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const conn = new Connection(arg("rpc", process.env.RPC_URL || "https://api.devnet.solana.com")!, "confirmed");
  const sigs = await conn.getSignaturesForAddress(new PublicKey(PROGRAM), {
    limit: Number(arg("limit", "200")),
    until: arg("after"),
  });
  const out: Array<Record<string, unknown>> = [];
  for (const s of sigs.reverse()) {
    let tx = null;
    for (let i = 0; i < 6 && !tx; i++) {
      try {
        tx = await conn.getTransaction(s.signature, { maxSupportedTransactionVersion: 0, commitment: "confirmed" });
      } catch {
        await sleep(1500);
      }
    }
    const logs = tx?.meta?.logMessages ?? [];
    const ixs = logs
      .filter((l) => l.startsWith("Program log: Instruction: "))
      .map((l) => l.replace("Program log: Instruction: ", ""));
    const inner = logs.some((l) => l.includes("RedeemPair")) ? " +redeem_pair" : "";
    const errLog = logs.find((l) => l.includes("Error Code:") || l.includes("custom program error"));
    out.push({
      label: `${ixs.filter((x) => !["Transfer", "TransferChecked", "InitializeAccount3", "Create", "CreateIdempotent", "GetAccountDataSize", "InitializeImmutableOwner", "Burn", "MintTo", "CloseAccount"].includes(x)).join("+") || "unknown"}${inner}`,
      signature: s.signature,
      solscan: `https://solscan.io/tx/${s.signature}?cluster=devnet`,
      slot: s.slot,
      err: s.err ? (errLog ?? JSON.stringify(s.err)) : null,
    });
    await sleep(150);
  }
  console.log(JSON.stringify(out, null, 2));
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
