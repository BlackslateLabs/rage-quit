/**
 * Generates test-vectors/reserve.json, the shared vectors both reserve.rs and reserve.ts must pass.
 *
 *   npx tsx packages/core/scripts/gen-vectors.ts [outPath]
 *
 * Deterministic: handpicked edge cases + a fixed-seed PRNG. All integers are decimal strings
 * (u64-safe, no JSON number precision issues). Every case is within u64 range, so the Rust
 * functions return Some(..) for all of them.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { naiveReserve, payCeil, payFloor, requiredReserve } from "../src/reserve";

const T = 1_000_000n;

export interface PayVector {
  a: string;
  k: string;
  floor: string;
  ceil: string;
}
export interface ReserveVector {
  name: string;
  out_yes: string;
  out_no: string;
  inv_yes: string;
  inv_no: string;
  k_yes: string;
  k_no: string;
  required: string;
  naive: string;
}
export interface Vectors {
  version: 1;
  pay: PayVector[];
  reserve: ReserveVector[];
}

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildVectors(): Vectors {
  const rnd = mulberry32(0x5eed_0001);
  const big = (lo: bigint, hi: bigint) => {
    const r = (BigInt(Math.floor(rnd() * 2 ** 26)) << 26n) | BigInt(Math.floor(rnd() * 2 ** 26));
    return lo + ((r * (hi - lo + 1n)) >> 52n);
  };

  // ---- pay: floor/ceil of a * k / 1e6 -------------------------------------
  const payPairs: [bigint, bigint][] = [
    [0n, 0n],
    [0n, 400_000n],
    [5n, 0n],
    [1n, 1n],
    [1n, 400_000n],
    [1n, 999_999n],
    [1n, 1_000_000n],
    [2n, 500_000n],
    [3n, 333_333n],
    [3n, 333_334n],
    [7n, 333_333n],
    [999_999n, 1n],
    [1_000_000n, 1n],
    [1_000_001n, 1n],
    [1_000n * T, 400_000n],
    [1_000n * T, 1_000_000n],
    [1_000n * T + 1n, 400_000n],
    [123_456_789n, 987_654n],
    [10n ** 12n, 333_333n],
    [10n ** 15n, 400_000n],
    [10n ** 15n, 1_000_000n],
    [10n ** 15n + 1n, 999_999n],
    [18_446_744_073_709n * T, 1_000_000n], // ~u64::MAX / 1e6 * 1e6 (largest round whole-token count)
    [(1n << 64n) - 1n, 1_000_000n], // u64::MAX, k = 1.00 -> result == a
    [(1n << 64n) - 1n, 1n],
    [(1n << 64n) - 1n, 0n],
    [(1n << 63n), 500_000n],
    [(1n << 63n) + 1n, 500_000n],
  ];
  while (payPairs.length < 60) payPairs.push([big(0n, 10n ** 15n), big(0n, 1_000_000n)]);
  const pay: PayVector[] = payPairs.map(([a, k]) => ({
    a: a.toString(),
    k: k.toString(),
    floor: payFloor(a, k).toString(),
    ceil: payCeil(a, k).toString(),
  }));

  // ---- reserve -------------------------------------------------------------
  type Case = [string, bigint, bigint, bigint, bigint, bigint, bigint]; // name, oy, on, iy, in, ky, kn
  const K40 = 400_000n;
  const cases: Case[] = [
    ["spec worked example: 1000/1000 at 0.40 -> 400 vs 800", 1_000n * T, 1_000n * T, 0n, 0n, K40, K40],
    ["all zeros", 0n, 0n, 0n, 0n, K40, K40],
    ["zero rights, inventory only", 0n, 0n, 500n * T, 0n, K40, K40],
    ["one-sided yes", 1_000n * T, 0n, 0n, 0n, K40, K40],
    ["one-sided no", 0n, 1_000n * T, 0n, 0n, K40, K40],
    ["one-sided yes, asymmetric strikes", 1_000n * T, 0n, 0n, 0n, 700_000n, 300_000n],
    ["one-sided no, asymmetric strikes", 0n, 1_000n * T, 0n, 0n, 700_000n, 300_000n],
    ["after YES fully exercised (spec test 2)", 0n, 1_000n * T, 1_000n * T, 0n, K40, K40],
    ["after NO fully exercised", 1_000n * T, 0n, 0n, 1_000n * T, K40, K40],
    ["after partial YES exercise (400 left, 600 inv)", 400n * T, 1_000n * T, 600n * T, 0n, K40, K40],
    ["inventory covers part of NO exposure", 0n, 1_000n * T, 100n * T, 0n, K40, K40],
    ["inventory both sides (donated pairs)", 10n * T, 10n * T, 5n * T, 5n * T, K40, K40],
    ["inventory larger than everything", 10n, 10n, 1_000n * T, 1_000n * T, K40, K40],
    ["asymmetric 0.70/0.30, 1000 each", 1_000n * T, 1_000n * T, 0n, 0n, 700_000n, 300_000n],
    ["asymmetric 0.30/0.70, 1000 each", 1_000n * T, 1_000n * T, 0n, 0n, 300_000n, 700_000n],
    ["k sum exactly 1e6 (600k/400k)", 1_000n * T, 1_000n * T, 0n, 0n, 600_000n, 400_000n],
    ["k sum exactly 1e6 (500k/500k)", 777n * T, 333n * T, 0n, 0n, 500_000n, 500_000n],
    ["k sum exactly 1e6 (999_999/1)", 1_000n * T, 1_000n * T, 0n, 0n, 999_999n, 1n],
    ["k sum exactly 1e6 (1/999_999)", 1_000n * T, 1_000n * T, 0n, 0n, 1n, 999_999n],
    ["minimal strikes 1/1", 1_000n * T, 1_000n * T, 0n, 0n, 1n, 1n],
    ["odd strikes 333_333 both", 1_000n * T, 1_000n * T, 0n, 0n, 333_333n, 333_333n],
    ["odd strikes 333_333 / 666_667", 999_999n, 1_000_001n, 0n, 0n, 333_333n, 666_667n],
    ["odd strikes 333_333, 3 raw units each (rounding)", 3n, 3n, 0n, 0n, 333_333n, 333_333n],
    ["odd strikes 333_333, 3 raw units yes only", 3n, 0n, 0n, 0n, 333_333n, 333_333n],
    ["1 raw unit each at 0.40 (ceil)", 1n, 1n, 0n, 0n, K40, K40],
    ["7 raw units, 123_457/876_543", 7n, 11n, 0n, 0n, 123_457n, 876_543n],
    ["rounding with inventory", 5n, 9n, 2n, 1n, 333_333n, 444_444n],
    ["unequal sizes 1000 vs 250", 1_000n * T, 250n * T, 0n, 0n, K40, K40],
    ["unequal sizes 250 vs 1000", 250n * T, 1_000n * T, 0n, 0n, K40, K40],
    ["strike 0.99 / 0.01", 500n * T, 500n * T, 0n, 0n, 990_000n, 10_000n],
    ["large 1e15 both sides", 10n ** 15n, 10n ** 15n, 0n, 0n, K40, K40],
    ["large 1e15 one side, odd strike", 10n ** 15n, 0n, 0n, 0n, 333_333n, 333_333n],
    ["large 1e15 with 1e15 inventory", 10n ** 15n, 10n ** 15n, 10n ** 15n, 0n, K40, K40],
    ["large 1e15+1 odd amounts", 10n ** 15n + 1n, 10n ** 15n - 1n, 7n, 3n, 333_333n, 666_667n],
    ["large near u64 / 2", (1n << 63n) - 1n, (1n << 63n) - 1n, 0n, 0n, 500_000n, 500_000n],
    ["u64 max rights one side at k=1.0 would equal max", (1n << 64n) - 1n, 0n, 0n, 0n, 999_999n, 1n],
  ];
  while (cases.length < 64) {
    const i = cases.length;
    const ky = big(1n, 999_999n);
    const kn = big(1n, 1_000_000n - ky);
    const scale = [10n ** 3n, 10n ** 6n, 10n ** 9n, 10n ** 12n, 10n ** 15n][i % 5];
    const oy = rnd() < 0.15 ? 0n : big(0n, scale);
    const on = rnd() < 0.15 ? 0n : big(0n, scale);
    const iy = rnd() < 0.5 ? 0n : big(0n, scale);
    const inn = rnd() < 0.7 ? 0n : big(0n, scale);
    cases.push([`seeded random #${i}`, oy, on, iy, inn, ky, kn]);
  }

  const reserve: ReserveVector[] = cases.map(([name, oy, on, iy, inn, ky, kn]) => ({
    name,
    out_yes: oy.toString(),
    out_no: on.toString(),
    inv_yes: iy.toString(),
    inv_no: inn.toString(),
    k_yes: ky.toString(),
    k_no: kn.toString(),
    required: requiredReserve({ outYes: oy, outNo: on, invYes: iy, invNo: inn, kYes: ky, kNo: kn }).toString(),
    naive: naiveReserve({ outYes: oy, outNo: on, kYes: ky, kNo: kn }).toString(),
  }));

  return { version: 1, pay, reserve };
}

export function defaultOutPath(): string {
  return resolve(dirname(fileURLToPath(import.meta.url)), "../../../test-vectors/reserve.json");
}

export function serialize(v: Vectors): string {
  return JSON.stringify(v, null, 2) + "\n";
}

// Only write when run directly (`npx tsx packages/core/scripts/gen-vectors.ts`), not when imported by tests.
if (process.argv[1] && /gen-vectors\.[cm]?[tj]s$/.test(process.argv[1])) {
  const out = process.argv[2] ? resolve(process.argv[2]) : defaultOutPath();
  mkdirSync(dirname(out), { recursive: true });
  const v = buildVectors();
  writeFileSync(out, serialize(v));
  console.log(`wrote ${out}: ${v.pay.length} pay cases, ${v.reserve.length} reserve cases`);
}
