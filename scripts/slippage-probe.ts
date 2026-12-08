/**
 * The problem Rage Quit sells: pm-AMM depth melts as L_eff = L0 * sqrt(T - t).
 *
 *   npx tsx scripts/slippage-probe.ts                      # real devnet markets + synthetic pools
 *   npx tsx scripts/slippage-probe.ts --market <pda>       # a specific market
 *   npx tsx scripts/slippage-probe.ts --sizing             # demo-size feasibility table only
 *
 * Read-only: needs no wallet or funds. Quotes selling N YES (N = 100, 500, 1000 tokens) into the AMM
 * at several times-to-expiry. Projection to a later time keeps the PRICE fixed and scales the reserves
 * with L_eff (what accrue() does to a pool at constant price): x(z, L) and y(z, L) are linear in L.
 * Proceeds are NET of the 2% fee on the USDC leg; "slip" excludes the fee (pure price impact).
 */
import { phiInv } from "@pm-amm/sdk/math";
import { PublicKey } from "@solana/web3.js";
import { quoteBuy, quoteSell } from "./lib/ammQuote";
import { capitalPhi, phi } from "@pm-amm/sdk/math";
import {
  USDC,
  decodeMarketName,
  getConnection,
  marketState,
  nowSecs,
  parseArgs,
  readOnlyClient,
  run,
  DEVNET_USDC_MINT,
} from "./lib/devnet";

const NS = [100, 500, 1000]; // tokens
const yOf = (z: number, L: number) => L * (z * capitalPhi(z) + phi(z));
const xOf = (z: number, L: number) => L * (z * capitalPhi(z) + phi(z) - z);

interface Pool {
  label: string;
  lZero: number; // L_eff = lZero * sqrt(secsLeft)
  price: number; // P(YES) held constant when projecting
}

/** Reserves of a pool at `price` with `secsLeft` to expiry. */
function reservesAt(p: Pool, secsLeft: number) {
  const L = p.lZero * Math.sqrt(secsLeft);
  const z = phiInv(p.price);
  return { x: xOf(z, L), y: yOf(z, L), L };
}

const money = (raw: number) => `$${(raw / USDC).toLocaleString("en-US", { maximumFractionDigits: 2, minimumFractionDigits: 2 })}`;

function sellTable(p: Pool, timesLeft: number[]) {
  console.log(`\n--- ${p.label}`);
  console.log(`    YES price ${(p.price * 100).toFixed(1)}%   L0 ${p.lZero.toFixed(0)}`);
  for (const t of timesLeft) {
    const { x, y, L } = reservesAt(p, t);
    const depth = y; // max USDC obtainable by selling YES = NO reserve
    const cells = NS.map((n) => {
      const tokens = n * USDC;
      const q = quoteSell(x, y, L, tokens, "yes");
      const ideal = tokens * p.price;
      const slip = 1 - q.grossUsdc / ideal; // price impact only
      return `sell ${String(n).padStart(4)}: ${money(q.netUsdc).padStart(10)} (${(q.avgPrice * 100).toFixed(1)}c avg, slip ${(slip * 100).toFixed(1)}%)`;
    });
    console.log(
      `    ${String(t).padStart(5)}s left | L_eff ${L.toFixed(0).padStart(11)} | NO-reserve (max out) ${money(depth).padStart(10)} | ${cells.join(" | ")}`,
    );
  }
}

/** Binary-search the USDC (raw) needed to end with `tokens` of `side`, sequentially on reserves (x,y). */
function costToBuy(x: number, y: number, L: number, tokens: number, side: "yes" | "no") {
  let lo = 0;
  let hi = tokens * 20; // generous cap
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    const got = quoteBuy(x, y, L, mid, side).tokens;
    if (got < tokens) lo = mid;
    else hi = mid;
  }
  const usdc = hi;
  const ok = quoteBuy(x, y, L, usdc, side).tokens >= tokens * 0.999;
  return { usdc, ok };
}

/** Demo-size feasibility: cost to acquire N YES (holder A) and N NO (holder B) from a fresh pool of deposit D. */
function sizingTable(durationSecs: number) {
  console.log(`\n=== Demo sizing: fresh market, 50% start, x=y=deposit, duration ${durationSecs}s ===`);
  console.log("    Holder A buys N YES from the fresh pool; holder B then buys N NO (pool already moved by A).");
  console.log("    Each holder also pays premium (say 4c/token) for N rights. Faucet gives 1,000 mUSDC per wallet.");
  console.log(
    "    deposit |   N | A: cost YES (avg c, price after) | B: cost NO (avg c, price after) | +premium 4c | A total | B total | fits 1000?",
  );
  for (const D of [50, 100, 200, 500, 1000, 2000, 5000]) {
    for (const N of [100, 1000]) {
      const R = D * USDC;
      const L = R / phi(0); // x=y=L*phi(0) at 50%
      const a = costToBuy(R, R, L, N * USDC, "yes");
      let line = `    ${String(D).padStart(7)} | ${String(N).padStart(4)} | `;
      if (!a.ok) {
        console.log(line + "A cannot buy that many (pool too shallow: price -> 100%)");
        continue;
      }
      // apply A's buy: new reserves after buying N YES for a.usdc (fee off input, 0.98 on curve)
      const r = quoteBuy(R, R, L, a.usdc, "yes");
      const net = a.usdc * 0.98;
      const yNew = R + net; // NO reserve grows by net USDC (curve input)
      const xNew = R - (r.tokens - net); // YES reserve shrinks by output - input
      const b = costToBuy(xNew, yNew, L, N * USDC, "no");
      const rb = b.ok ? quoteBuy(xNew, yNew, L, b.usdc, "no") : null;
      const prem = 0.04 * N * USDC;
      const aTot = a.usdc + prem;
      const bTot = b.usdc + prem;
      line +=
        `${money(a.usdc).padStart(10)} (${((a.usdc / (N * USDC)) * 100).toFixed(0)}c, ${(r.priceAfter * 100).toFixed(0)}%) | ` +
        (b.ok
          ? `${money(b.usdc).padStart(10)} (${((b.usdc / (N * USDC)) * 100).toFixed(0)}c, ${(rb!.priceAfter * 100).toFixed(0)}%)`
          : "B cannot buy that many".padStart(22)) +
        ` | ${money(prem).padStart(8)} | ${money(aTot).padStart(9)} | ${b.ok ? money(bTot).padStart(9) : "n/a".padStart(9)} | ` +
        (aTot <= 1000 * USDC && b.ok && bTot <= 1000 * USDC ? "yes" : "NO");
      console.log(line);
    }
  }
}

run(async () => {
  const { flags } = parseArgs();
  if (flags.sizing) {
    sizingTable(3600);
    return;
  }
  const conn = getConnection();
  const client = readOnlyClient(conn, DEVNET_USDC_MINT);
  const times = [900, 300, 120, 60, 30, 10];

  console.log("== pm-AMM depth melt: sell N YES now vs near expiry (net of 2% fee) ==");

  // Part A: real devnet markets.
  let pools: Pool[] = [];
  if (flags.market) {
    const m = await client.fetchMarket(new PublicKey(flags.market));
    if (!m) throw new Error("market not found");
    const st = marketState(m);
    pools = [{ label: `${decodeMarketName(m)} (${flags.market}), ${st.secsLeft}s left`, lZero: st.lZero, price: st.price }];
  } else {
    const all = await client.fetchAllMarkets(443);
    const now = nowSecs();
    const cand = all
      .filter(
        (x) =>
          x.account.collateralMint.equals(DEVNET_USDC_MINT) &&
          !x.account.resolved &&
          x.account.endTs.toNumber() > now + 120 &&
          x.account.group.equals(PublicKey.default),
      )
      .map((x) => {
        const st = marketState(x.account, now);
        const L = st.lEff;
        const z = phiInv(st.price);
        return { x, st, depth: yOf(z, L) };
      })
      .filter((c) => c.st.price > 0.2 && c.st.price < 0.8)
      .sort((a, b) => b.depth - a.depth)
      .slice(0, 3);
    console.log(`\nReal devnet markets (active, mUSDC, price 20-80%): top ${cand.length} by depth, out of ${all.length} total accounts`);
    pools = cand.map((c) => ({
      label: `real market "${decodeMarketName(c.x.account)}" ${c.x.publicKey.toBase58()} (${c.st.secsLeft}s left now)`,
      lZero: c.st.lZero,
      price: c.st.price,
    }));
  }
  for (const p of pools) sellTable(p, times);

  // Part B: synthetic pools shaped like demo pools: 50% price, deposit D (x=y=D at creation).
  for (const D of [50, 200, 1000, 5000]) {
    const dur = 3600;
    const L = (D * USDC) / phi(0);
    sellTable({ label: `synthetic demo-like pool, deposit $${D} at 50%, created with ${dur}s duration`, lZero: L / Math.sqrt(dur), price: 0.5 }, [3600, 900, 300, 60, 10]);
  }

  sizingTable(3600);
});
