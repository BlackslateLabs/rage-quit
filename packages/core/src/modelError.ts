/**
 * Error names, in the exact order of the on-chain enum (docs/INTERFACE.md, programs/rage_quit/src/errors.rs).
 * Anchor codes are 6000 + index. Append only.
 */
export const RAGE_QUIT_ERROR_NAMES = [
  "StrikesExceedOne",
  "Expired",
  "MarketResolved",
  "NotExpired",
  "CapExceeded",
  "InsufficientRight",
  "InsufficientReserve",
  "WrongMarket",
  "Unauthorized",
  "MathOverflow",
  "InvalidExpiry",
  "ZeroAmount",
] as const;

export type RageQuitErrorCode = (typeof RAGE_QUIT_ERROR_NAMES)[number];

/** Anchor error number for a given error name (6000 + enum index). */
export function rageQuitErrorNumber(code: RageQuitErrorCode): number {
  return 6000 + RAGE_QUIT_ERROR_NAMES.indexOf(code);
}

/**
 * Thrown by the pure reserve math and the offer model. `.code` is the exact
 * on-chain error name, so UI previews can show the same failure the program
 * would produce.
 */
export class RageQuitModelError extends Error {
  readonly code: RageQuitErrorCode;

  constructor(code: RageQuitErrorCode, detail?: string) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = "RageQuitModelError";
    this.code = code;
  }

  /** Anchor error number (6000 + index). */
  get number(): number {
    return rageQuitErrorNumber(this.code);
  }
}
