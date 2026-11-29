import DecimalBase from "decimal.js";

/** Decimal clone matching Python's default decimal context: 28 significant digits, ROUND_HALF_EVEN. */
export const D = DecimalBase.clone({ precision: 28, rounding: DecimalBase.ROUND_HALF_EVEN, toExpNeg: -30, toExpPos: 40 });
export type Dec = InstanceType<typeof D>;

export const q = (x: Dec, dp: number): Dec => x.toDecimalPlaces(dp, D.ROUND_HALF_EVEN);
export const s = (x: Dec | null | undefined, dp = 2): string | null => (x == null ? null : q(x, dp).toFixed(dp));
export const ceil = (x: Dec): Dec => x.toDecimalPlaces(0, D.ROUND_CEIL);
/** Python str(Decimal) for plain values that came from input strings. */
export const plain = (x: Dec): string => x.toFixed();
