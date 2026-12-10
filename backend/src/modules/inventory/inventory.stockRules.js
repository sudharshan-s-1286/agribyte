/**
 * Locked `STOCK_RULES`. Pure movement shape + DB guard construction.
 * `qty` is positive except `ADJUSTMENT`, whose `qty`/onHandDelta is signed.
 */
import { AppError } from '../../common/errors/AppError.js';
import { roundQty } from '../../common/utils/roundQty.js';

/**
 * @param {unknown} value
 * @param {string} field
 * @param {{positive?: boolean}} [options]
 */
export function normalizeQty(value, field = 'qty', options = {}) {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    throw new AppError('VALIDATION_ERROR', 422, `${field} must be a finite number`);
  }
  const rounded = roundQty(value);
  if (options.positive && rounded <= 0) throw new AppError('VALIDATION_ERROR', 422, `${field} must be greater than zero`);
  return rounded;
}

function positiveQty(qty) { return normalizeQty(qty, 'qty', { positive: true }); }

/** `$expr` guards are safe under `mongoose.set('sanitizeFilter', true)`. */
function availableAtLeast(qty) {
  return { $expr: { $gte: [{ $subtract: ['$onHand', '$reserved'] }, qty] } };
}
function fieldAtLeast(field, qty) { return { $expr: { $gte: [`$${field}`, qty] } }; }
function reservedAtLeast(qty) { return fieldAtLeast('reserved', qty); }
function onHandAtLeast(qty) { return fieldAtLeast('onHand', qty); }

/** Deterministic `<REF>:<id>:<TYPE>:<materialId>` key. */
export function stockKey(ref, id, type, materialId) {
  return `${ref}:${id}:${type}:${materialId}`;
}

export const movementKey = stockKey;

export const STOCK_RULES = Object.freeze({
  /** @param {number} qty */
  RECEIPT(qty) {
    const n = positiveQty(qty);
    return { onHandDelta: n, reservedDelta: 0, guard: {} };
  },
  RESERVE(qty) {
    const n = positiveQty(qty);
    return { onHandDelta: 0, reservedDelta: n, guard: availableAtLeast(n) };
  },
  RESERVATION_RELEASE(qty) {
    const n = positiveQty(qty);
    return { onHandDelta: 0, reservedDelta: -n, guard: reservedAtLeast(n) };
  },
  /**
   * @param {number} qty total onHand consumed
   * @param {number} [reservedConsumed=qty] portion consuming existing reservation; rest comes from unreserved stock
   */
  ISSUE(qty, reservedConsumed = qty) {
    const n = positiveQty(qty);
    const r = normalizeQty(reservedConsumed, 'reservedConsumed');
    if (r < 0 || r > n) throw new AppError('VALIDATION_ERROR', 422, 'reservedConsumed must be between 0 and qty');
    return {
      onHandDelta: -n,
      reservedDelta: r === 0 ? 0 : -r,
      guard: {
        $and: [
          onHandAtLeast(n),
          reservedAtLeast(r),
          // unreserved availability must cover `n-r`; reserved stock already covers `r`
          availableAtLeast(n - r),
        ],
      },
    };
  },
  RETURN(qty) {
    const n = positiveQty(qty);
    return { onHandDelta: n, reservedDelta: 0, guard: {} };
  },
  /** `qty` is signed; positive increases onHand, negative decreases available (unreserved) onHand. */
  ADJUSTMENT(qty) {
    const signed = normalizeQty(qty, 'qty');
    if (signed === 0) throw new AppError('VALIDATION_ERROR', 422, 'ADJUSTMENT quantity cannot be zero');
    return {
      onHandDelta: signed,
      reservedDelta: 0,
      guard: signed < 0 ? availableAtLeast(Math.abs(signed)) : {},
    };
  },
  SCRAP(qty) {
    const n = positiveQty(qty);
    return { onHandDelta: -n, reservedDelta: 0, guard: availableAtLeast(n) };
  },
});
