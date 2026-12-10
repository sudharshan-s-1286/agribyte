/**
 * M3 opening-stock seed. EVERY stock change uses inventory.service.applyMovement.
 * No direct `onHand`/`reserved` writes. Idempotent stable keys. Never reset
 * existing inventory; conflicts/drift are reported, not repaired.
 */
import mongoose from 'mongoose';
import { roundQty } from '../common/utils/roundQty.js';
import * as inventoryService from '../modules/inventory/inventory.service.js';
import { seedMasterData } from './seedMasterData.js';
import { loadDotEnv } from '../config/env.js';

export const OPENING_STOCK = Object.freeze([
  { code: 'RM-YARN40', onHand: 20, reserved: 5 },
  { code: 'RM-DYE-RX', onHand: 3, reserved: 0.5 },
  { code: 'RM-BORD', onHand: 4, reserved: 1 },
  { code: 'RM-BAG', onHand: 60, reserved: 0 },
]);

export const SEED_ACTOR_ID = '000000000000000000000000'; // valid ObjectId; system seed actor; no user secret

/**
 * Seed opening ledger + counters for OPENING_STOCK. Runs `seedMasterData`
 * first when `includeMasterData=true` (default), then applies missing opening
 * movements. `actorId` defaults to system seed ObjectId.
 * @param {{actorId?:string,actorRole?:string,requestId?:string}} [context]
 * @param {{includeMasterData?:boolean}} [options]
 */
export async function seedOpeningInventory(context = {}, options = {}) {
  const actorId = context.actorId ?? SEED_ACTOR_ID;
  if (options.includeMasterData !== false) await seedMasterData({ actorRole: 'ADMIN', ...context, actorId });

  const report = { created: 0, skipped: 0, conflicts: [], materials: [], drift: [] };

  for (const opening of OPENING_STOCK) {
    const material = await inventoryService.findMaterialByCode(opening.code);
    if (!material) throw new Error(`Material ${opening.code} is missing. Run npm run seed:m2 first.`);
    const materialId = material.id;
    const adjustmentKey = `SEED:OPENING_BALANCE:${opening.code}`;
    const reserveKey = `SEED:OPENING_COMMITMENT:${opening.code}`;
    const reserveQty = roundQty(opening.reserved);

    const recBefore = await inventoryService.reconcileMaterial(materialId);
    const hasAdjustment = await inventoryService.movementExists(adjustmentKey);
    const hasReserve = reserveQty > 0 ? await inventoryService.movementExists(reserveKey) : false;
    const hasRequiredReserve = reserveQty === 0 || hasReserve;
    const matchesOpening = roundQty(recBefore.storedCounters.onHand) === opening.onHand && roundQty(recBefore.storedCounters.reserved) === reserveQty;

    if (hasAdjustment || hasReserve || recBefore.storedCounters.onHand !== 0 || recBefore.storedCounters.reserved !== 0 || recBefore.ledgerTotals.onHand !== 0 || recBefore.ledgerTotals.reserved !== 0) {
      if (matchesOpening && recBefore.inSync && hasAdjustment && hasRequiredReserve) {
        report.skipped += 1;
        report.materials.push({ code: opening.code, status: 'skipped', onHand: recBefore.storedCounters.onHand, reserved: recBefore.storedCounters.reserved, driftOnHand: recBefore.driftOnHand, driftReserved: recBefore.driftReserved });
      } else {
        const conflict = { code: opening.code, status: 'conflict', message: recBefore.inSync ? 'Existing inventory/ledger preserved; opening stock not applied' : 'Counters and ledger disagree; drift reported; no duplicate opening stock applied', driftOnHand: recBefore.driftOnHand, driftReserved: recBefore.driftReserved, onHand: recBefore.storedCounters.onHand, reserved: recBefore.storedCounters.reserved };
        report.conflicts.push(conflict);
        report.materials.push(conflict);
      }
      continue;
    }

    // Fresh zero material. Positive opening adjustment + reserve commitment.
    await inventoryService.applyMovement({
      materialId,
      type: 'ADJUSTMENT',
      qty: opening.onHand,
      reason: 'OPENING_BALANCE',
      refType: 'SEED',
      refId: `SEED:OPENING_BALANCE:${opening.code}`,
      idempotencyKey: adjustmentKey,
      actorId,
    });
    report.created += 1;

    if (reserveQty > 0) {
      await inventoryService.applyMovement({
        materialId,
        type: 'RESERVE',
        qty: reserveQty,
        reason: 'OPENING_COMMITMENT',
        refType: 'SEED',
        refId: `SEED:OPENING_COMMITMENT:${opening.code}`,
        idempotencyKey: reserveKey,
        actorId,
      });
      report.created += 1;
    }

    const recAfter = await inventoryService.reconcileMaterial(materialId);
    const matchAfter = roundQty(recAfter.storedCounters.onHand) === opening.onHand && roundQty(recAfter.storedCounters.reserved) === reserveQty;
    if (!matchAfter || !recAfter.inSync) report.drift.push({ code: opening.code, ...recAfter });
    report.materials.push({ code: opening.code, status: 'created', onHand: recAfter.storedCounters.onHand, reserved: recAfter.storedCounters.reserved, driftOnHand: recAfter.driftOnHand, driftReserved: recAfter.driftReserved });
  }

  // Full report across all seeded materials; disagreement is never hidden.
  const reconciliation = [];
  for (const opening of OPENING_STOCK) {
    const material = await inventoryService.findMaterialByCode(opening.code);
    if (material) reconciliation.push(await inventoryService.reconcileMaterial(material.id));
  }
  return { ...report, reconciliation };
}

/** `npm run seed:m3`; refuses non-erp DB by default for safety. */
async function main() {
  loadDotEnv();
  const uri = process.env.MONGODB_URI?.trim();
  if (!uri) throw new Error('MONGODB_URI is required. No writes attempted.');
  let uriDbName = '';
  try { uriDbName = new URL(uri).pathname.replace(/^\//, '').split('/')[0] || ''; } catch { /* safe */ }
  const allowNonErp = process.env.SEED_ALLOW_NON_ERP === 'true';
  if (uriDbName !== 'erp' && !allowNonErp) throw new Error('Refusing seed: effective database name must be exactly "erp". No writes attempted.');
  await mongoose.connect(uri, { maxPoolSize: 10, serverSelectionTimeoutMS: 8000 });
  try {
    const connectedDbName = mongoose.connection.name;
    if (connectedDbName !== 'erp' && !allowNonErp) throw new Error('Refusing seed: connected database name must be exactly "erp". No writes attempted.');
    const result = await seedOpeningInventory();
    console.log(JSON.stringify({ dbName: connectedDbName, ...result }, null, 2));
  } finally { await mongoose.disconnect(); }
}

const invokedDirectly = process.argv[1] && process.argv[1].endsWith('seedOpeningInventory.js');
if (invokedDirectly) main().catch((err) => { console.error(err instanceof Error ? err.message : String(err)); process.exitCode = 1; });
