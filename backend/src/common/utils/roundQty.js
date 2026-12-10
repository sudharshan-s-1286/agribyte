/**
 * `roundQty` — locked quantity rounding utility. Quantities in AgriByte are
 * `Number` values kept at **maximum 3 decimal places**; money is integer paise
 * and never passes through here. Rounds to `maxDp` decimal places (default 3),
 * eliminating IEEE-754 float noise such as `0.012 × 100 × 1.10 =
 * 1.3200000000000003`. Rejects non-finite input and out-of-range `maxDp`.
 *
 * Blueprint references: Part 3 C5; Section 12.1 conventions.
 * @param {number} value quantity to round
 * @param {number} [maxDp] maximum decimal places, integer 0–10 (default 3)
 * @returns {number} rounded quantity (never negative-zero)
 */
export function roundQty(value, maxDp = 3) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new TypeError('roundQty: value must be a finite number');
  }
  if (!Number.isInteger(maxDp) || maxDp < 0 || maxDp > 10) {
    throw new RangeError('roundQty: maxDp must be an integer between 0 and 10');
  }
  const factor = 10 ** maxDp;
  // `Number.prototype.toFixed`-style rounding via integer scaling with an
  // epsilon guard against representation error on exact halves.
  const scaled = value * factor;
  const rounded = Math.round(scaled + Number.EPSILON * Math.abs(scaled));
  const result = rounded / factor;
  return Object.is(result, -0) ? 0 : result;
}

export default roundQty;
