/**
 * Read-only devnet smoke test for the pm-AMM quote layer (no wallet).
 *   npx tsx scripts/quote-smoke.ts            # soonest-ending active market
 *   npx tsx scripts/quote-smoke.ts <marketPda>
 * Prints price, L_eff, and sell quotes for 100/500/1000 tokens per side, now and 60s before
 * expiry, against a 40c Rage Quit floor.
 */
import { Connection, PublicKey } from "@solana/web3.js";
import {
  DEVNET_RPC,
  compareExit,
  fetchMarketView,
  listActiveMarkets,
  readOnlyPmAmm,
  viewAt,
  type MarketSide,
  type MarketView,
} from "../packages/core/src";

const STRIKE_MICRO = 400_000n; // 40c
const SIZES = [100n, 500n, 1000n];
const usd = (raw: bigint) => `$${(Number(raw) / 1e6).toFixed(4)}`;

function printQuotes(label: string, view: MarketView, t: number) {
  const v = viewAt(view, t);
  console.log(`\n== ${label}: t=${t} (${v.secondsLeft}s left)  L_eff=${v.lEff.toFixed(0)}  P(yes)=${v.priceYes.toFixed(4)}`);
  console.log("side  tokens |  amm net  (slip%, impact%) | floor 40c | floor - amm | winner");
  for (const side of ["yes", "no"] as MarketSide[]) {
    for (const n of SIZES) {
      const c = compareExit(v, side, n * 1_000_000n, STRIKE_MICRO, t);
      const adv = (c.advantageRaw < 0n ? "-" : "+") + usd(c.advantageRaw < 0n ? -c.advantageRaw : c.advantageRaw);
      console.log(
        `${side.padEnd(4)} ${String(n).padStart(6)} | ${usd(c.amm.usdcOutRaw).padStart(10)} (${c.amm.slippagePct.toFixed(2).padStart(6)}, ${c.amm.priceImpactPct.toFixed(2).padStart(6)}) | ${usd(c.floorRaw).padStart(9)} | ${adv.padStart(11)} | ${c.rageQuitWins ? "RAGE QUIT" : "amm"}`,
      );
    }
  }
}

async function main() {
  const connection = new Connection(DEVNET_RPC, "confirmed");
  const client = readOnlyPmAmm(connection);
  const now = Math.floor(Date.now() / 1000);

  let view: MarketView | null;
  const arg = process.argv[2];
  if (arg) {
    view = await fetchMarketView(client, new PublicKey(arg), now);
    if (!view) throw new Error(`market ${arg} not found`);
  } else {
    const active = await listActiveMarkets(client, now);
    console.log(`${active.length} active markets (endTs > now, unresolved), soonest first:`);
    for (const m of active.slice(0, 10)) {
      console.log(
        `  ${m.pda.toBase58()}  ends in ${String(m.secondsLeft).padStart(7)}s  P(yes)=${m.priceYes.toFixed(3)}  L_eff=${m.lEff.toFixed(0)}  "${m.name}"`,
      );
    }
    if (active.length === 0) throw new Error("no active markets on devnet right now");
    view = active[0];
  }

  console.log(`\nMarket ${view.pda.toBase58()} "${view.name}" id=${view.marketId}`);
  console.log(`  start=${view.startTs} end=${view.endTs} secondsLeft=${view.secondsLeft} resolved=${view.resolved} hasLp=${view.hasLp}`);
  console.log(`  L0=${view.lZero.toFixed(2)}  stored reserves yes=${view.reserveYes.toFixed(0)} no=${view.reserveNo.toFixed(0)} (as of ${view.lastAccrualTs})`);
  console.log(`  L_eff now=${view.lEff.toFixed(0)}  P(yes)=${view.priceYes.toFixed(4)}  P(no)=${view.priceNo.toFixed(4)}`);

  printQuotes("NOW", view, now);
  if (view.endTs - 60 > now) printQuotes("60s BEFORE EXPIRY", view, view.endTs - 60);
  else console.log("\n(market ends within 60s; skipping the T-60s table)");
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
