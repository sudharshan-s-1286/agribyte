/**
 * Pure deterministic `computeMaterialPlan`. No DB, no stock changes. Blueprint
 * Part 2 §7.3 + Section 17.1 + correction C1. Quantities `roundQty` max 3 dp.
 */
import { roundQty } from '../../common/utils/roundQty.js';

/**
 * @typedef {object} MaterialPlanInput
 * @property {string|import('mongoose').Types.ObjectId} [materialId]
 * @property {string} [code]
 * @property {string} [name]
 * @property {string} [unit]
 * @property {number} [qtyPerUnit] per product unit before wastage; `requiredQty` overrides
 * @property {number} [requiredQty] pre-aggregated required quantity for whole order; `orderQty` should be 1
 * @property {number} [wastagePercent=0]
 * @property {number} [available] pre-reservation available; `onHand-(reserved-reservedForThisOrder)` alternative
 * @property {number} [onHand=0]
 * @property {number} [reserved=0]
 * @property {number} [reservedForThisOrder=0]
 * @property {number} [reorderLevel=0]
 * @property {number} [packSize=1]
 */

/**
 * @param {MaterialPlanInput[]} items
 * @param {number} [orderQty=1]
 */
export function computeMaterialPlan(items, orderQty = 1) {
  if (!Array.isArray(items)) throw new TypeError('items must be an array');
  if (!Number.isFinite(orderQty) || orderQty <= 0) throw new RangeError('orderQty must be greater than zero');

  return items.map((item) => {
    const materialId = String(item.materialId ?? '');
    const code = item.code ?? materialId;
    const wastagePercent = Number(item.wastagePercent ?? 0);
    if (!Number.isFinite(wastagePercent) || wastagePercent < 0 || wastagePercent > 50) throw new RangeError('wastagePercent must be between 0 and 50');

    let requiredQty;
    if (item.requiredQty !== undefined) requiredQty = Number(item.requiredQty);
    else requiredQty = Number(item.qtyPerUnit ?? 0) * orderQty * (1 + wastagePercent / 100);
    if (!Number.isFinite(requiredQty) || requiredQty < 0) throw new RangeError('requiredQty must be non-negative');
    requiredQty = roundQty(requiredQty);

    const reservedForThisOrder = Number(item.reservedForThisOrder ?? 0);
    const availableInput = item.available ?? Number(item.onHand ?? 0) - (Number(item.reserved ?? 0) - reservedForThisOrder);
    const availableForPlan = roundQty(Number(availableInput) || 0);
    const shortage = roundQty(Math.max(0, requiredQty - availableForPlan));
    const projectedAfter = roundQty(availableForPlan - requiredQty);
    let status = 'OK';
    if (shortage > 0) status = 'SHORTAGE';
    else if (projectedAfter < Number(item.reorderLevel ?? 0)) status = 'BELOW_REORDER';

    const packSize = Number(item.packSize ?? 1);
    if (!Number.isFinite(packSize) || packSize <= 0) throw new RangeError('packSize must be greater than zero');
    const reorderLevel = Number(item.reorderLevel ?? 0);
    if (!Number.isFinite(reorderLevel) || reorderLevel < 0) throw new RangeError('reorderLevel must be non-negative');
    const needed = Math.max(0, requiredQty + reorderLevel - availableForPlan);
    const recommendedQty = roundQty(Math.ceil(needed / packSize) * packSize);

    return {
      materialId,
      code,
      name: item.name ?? code,
      unit: item.unit ?? '',
      requiredQty,
      available: availableForPlan,
      availableAtCheck: availableForPlan,
      shortage,
      projectedAfter,
      status,
      recommendedQty,
      reorderLevel: roundQty(reorderLevel),
      packSize: roundQty(packSize),
    };
  });
}

/** Alias matching Blueprint name. */
export const computeMaterialPlanPure = computeMaterialPlan;
