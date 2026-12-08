/**
 * Shared vectors (test-vectors/reserve.json): reserve.ts must reproduce every number,
 * and the file must be exactly what scripts/gen-vectors.ts generates. The Rust tests
 * read the same file, so Rust and TS agree bit-for-bit.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { U64_MAX, naiveReserve, payCeil, payFloor, requiredReserve, strikesValid } from "../src";
import { buildVectors, serialize, type Vectors } from "../scripts/gen-vectors";

const FILE = resolve(__dirname, "../../../test-vectors/reserve.json");
const raw = readFileSync(FILE, "utf8");
const vectors = JSON.parse(raw) as Vectors;

const big = (s: string) => {
  expect(s, "integers must be decimal strings").toMatch(/^(0|[1-9][0-9]*)$/);
  const v = BigInt(s);
  expect(v <= U64_MAX, `${s} must fit in u64`).toBe(true);
  return v;
};

describe("test-vectors/reserve.json", () => {
  it("has the agreed shape and enough cases", () => {
    expect(vectors.version).toBe(1);
    expect(vectors.pay.length).toBeGreaterThanOrEqual(50);
    expect(vectors.reserve.length).toBeGreaterThanOrEqual(60);
    expect(vectors.reserve.some((r) => r.name.includes("worked example"))).toBe(true);
  });

  it("pay vectors: floor and ceil match", () => {
    for (const p of vectors.pay) {
      const a = big(p.a);
      const k = big(p.k);
      expect(payFloor(a, k).toString(), `floor(${p.a},${p.k})`).toBe(p.floor);
      expect(payCeil(a, k).toString(), `ceil(${p.a},${p.k})`).toBe(p.ceil);
    }
  });

  it("reserve vectors: required and naive match, strikes are valid", () => {
    for (const r of vectors.reserve) {
      const q = {
        outYes: big(r.out_yes),
        outNo: big(r.out_no),
        invYes: big(r.inv_yes),
        invNo: big(r.inv_no),
        kYes: big(r.k_yes),
        kNo: big(r.k_no),
      };
      expect(strikesValid(q.kYes, q.kNo), r.name).toBe(true);
      expect(requiredReserve(q).toString(), r.name).toBe(r.required);
      expect(naiveReserve(q).toString(), r.name).toBe(r.naive);
    }
  });

  it("covers the interesting corners (zeros, one-sided, inventory, k sum = 1e6, ~1e15)", () => {
    const rs = vectors.reserve;
    expect(rs.some((r) => r.out_yes === "0" && r.out_no === "0")).toBe(true);
    expect(rs.some((r) => r.out_yes !== "0" && r.out_no === "0")).toBe(true);
    expect(rs.some((r) => r.out_yes === "0" && r.out_no !== "0")).toBe(true);
    expect(rs.some((r) => r.inv_yes !== "0" || r.inv_no !== "0")).toBe(true);
    expect(rs.some((r) => BigInt(r.k_yes) + BigInt(r.k_no) === 1_000_000n)).toBe(true);
    expect(rs.some((r) => r.k_yes === "333333")).toBe(true);
    expect(rs.some((r) => BigInt(r.out_yes) >= 10n ** 15n)).toBe(true);
  });

  it("is exactly what gen-vectors.ts produces (regenerate with `npx tsx packages/core/scripts/gen-vectors.ts`)", () => {
    expect(raw).toBe(serialize(buildVectors()));
  });
});
