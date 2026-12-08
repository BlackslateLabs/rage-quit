//! Reserve math (docs/SPEC.md §2). Pure functions, no Anchor types, so they
//! unit-test with plain `cargo test`. Must agree bit-for-bit with the TS mirror
//! in packages/core/src/reserve.ts and the shared vectors in
//! test-vectors/reserve.json.

use crate::constants::STRIKE_SCALE;

/// floor(a * k / 1e6): what we PAY a holder.
pub fn pay_floor(a: u64, k: u64) -> Option<u64> {
    let v = (a as u128).checked_mul(k as u128)? / STRIKE_SCALE as u128;
    u64::try_from(v).ok()
}

/// ceil(a * k / 1e6): what we RESERVE for a holder (and premium charged).
pub fn pay_ceil(a: u64, k: u64) -> Option<u64> {
    let num = (a as u128).checked_mul(k as u128)?;
    let s = STRIKE_SCALE as u128;
    let v = num.checked_add(s - 1)? / s;
    u64::try_from(v).ok()
}

/// Worst-case future USDC outflow over every exercise path:
///
/// required = max over y in {0, out_yes}, n in {0, out_no} of
///            ceil_pay(y, k_yes) + ceil_pay(n, k_no) - min(inv_yes + y, inv_no + n)
/// clamped at 0. Convex in (y, n), so the 4 corners are exact.
pub fn required_reserve(
    out_yes: u64,
    out_no: u64,
    inv_yes: u64,
    inv_no: u64,
    k_yes: u64,
    k_no: u64,
) -> Option<u64> {
    let mut best: i128 = 0;
    for &y in &[0u64, out_yes] {
        for &n in &[0u64, out_no] {
            let cash = pay_ceil(y, k_yes)? as i128 + pay_ceil(n, k_no)? as i128;
            let pairs = core::cmp::min(
                (inv_yes as i128).checked_add(y as i128)?,
                (inv_no as i128).checked_add(n as i128)?,
            );
            let v = cash.checked_sub(pairs)?;
            if v > best {
                best = v;
            }
        }
    }
    u64::try_from(best).ok()
}

/// What two independent puts would lock (for the dashboard comparison only).
pub fn naive_reserve(out_yes: u64, out_no: u64, k_yes: u64, k_no: u64) -> Option<u64> {
    pay_ceil(out_yes, k_yes)?.checked_add(pay_ceil(out_no, k_no)?)
}

#[cfg(test)]
mod tests {
    use super::*;

    const T: u64 = 1_000_000; // 1 whole token (6 dp)
    const K40: u64 = 400_000; // $0.40

    #[test]
    fn worked_example_two_sided_is_half_of_naive() {
        let out = 1_000 * T;
        assert_eq!(required_reserve(out, out, 0, 0, K40, K40), Some(400 * T));
        assert_eq!(naive_reserve(out, out, K40, K40), Some(800 * T));
    }

    #[test]
    fn after_yes_quitter_reserve_is_zero_for_other_side() {
        // YES exercised 1000: out_yes = 0, inv_yes = 1000, out_no = 1000.
        // corner n=1000: 400 - min(1000, 1000) = -600 -> 0. corner n=0: 0.
        let out = 1_000 * T;
        assert_eq!(required_reserve(0, out, out, 0, K40, K40), Some(0));
    }

    #[test]
    fn one_sided() {
        assert_eq!(required_reserve(1_000 * T, 0, 0, 0, K40, K40), Some(400 * T));
    }

    #[test]
    fn rounding() {
        assert_eq!(pay_floor(1, K40), Some(0));
        assert_eq!(pay_ceil(1, K40), Some(1));
        assert_eq!(pay_floor(3, 333_333), Some(0));
        assert_eq!(pay_ceil(3, 333_333), Some(1));
    }

    #[derive(serde::Deserialize)]
    struct Vectors {
        version: u32,
        pay: Vec<PayVec>,
        reserve: Vec<ReserveVec>,
    }

    #[derive(serde::Deserialize)]
    struct PayVec {
        a: String,
        k: String,
        floor: String,
        ceil: String,
    }

    #[derive(serde::Deserialize)]
    struct ReserveVec {
        name: String,
        out_yes: String,
        out_no: String,
        inv_yes: String,
        inv_no: String,
        k_yes: String,
        k_no: String,
        required: String,
        naive: String,
    }

    #[test]
    fn shared_vectors_match_bit_for_bit() {
        let raw = include_str!("../../../test-vectors/reserve.json");
        let v: Vectors = serde_json::from_str(raw).expect("valid test-vectors/reserve.json");
        assert_eq!(v.version, 1);
        assert_eq!(v.pay.len(), 60);
        assert_eq!(v.reserve.len(), 64);

        for (i, p) in v.pay.iter().enumerate() {
            let a: u64 = p.a.parse().unwrap();
            let k: u64 = p.k.parse().unwrap();
            let floor: u64 = p.floor.parse().unwrap();
            let ceil: u64 = p.ceil.parse().unwrap();
            assert_eq!(pay_floor(a, k), Some(floor), "pay[{i}] floor({a},{k})");
            assert_eq!(pay_ceil(a, k), Some(ceil), "pay[{i}] ceil({a},{k})");
        }

        for r in &v.reserve {
            let oy: u64 = r.out_yes.parse().unwrap();
            let on: u64 = r.out_no.parse().unwrap();
            let iy: u64 = r.inv_yes.parse().unwrap();
            let inn: u64 = r.inv_no.parse().unwrap();
            let ky: u64 = r.k_yes.parse().unwrap();
            let kn: u64 = r.k_no.parse().unwrap();
            let req: u64 = r.required.parse().unwrap();
            let naive: u64 = r.naive.parse().unwrap();
            assert_eq!(
                required_reserve(oy, on, iy, inn, ky, kn),
                Some(req),
                "{}",
                r.name
            );
            assert_eq!(naive_reserve(oy, on, ky, kn), Some(naive), "{}", r.name);
        }
    }
}
