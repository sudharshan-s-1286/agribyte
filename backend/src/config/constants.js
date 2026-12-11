/**
 * Single vocabulary for the whole app. Enums here are imported by models,
 * validators, services and tests — never redefined per module.
 */

/** The seven locked user roles. Exact role values stored in MongoDB. */
export const ROLES = Object.freeze([
  'ADMIN',
  'MANAGER',
  'STOREKEEPER',
  'SUPERVISOR',
  'INSPECTOR',
  'ACCOUNTANT',
  'ARTISAN',
]);

/** Convenience keyed map. */
export const ROLE = Object.freeze(
  Object.fromEntries(ROLES.map((role) => [role, role])),
);

export const USER_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  PENDING: 'PENDING',
});

export const USER_STATUSES = Object.freeze(Object.values(USER_STATUS));

/** Supported interface languages. */
export const LANGUAGES = Object.freeze(['en', 'ta']);

export const DEFAULT_LANGUAGE = 'en';

/** Login identifier rules. */
export const PHONE_REGEX = /^[6-9]\d{9}$/;
export const EMAIL_MAX_LENGTH = 254;
export const NAME_MAX_LENGTH = 100;
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 128;

/** Bcryptjs work factor (locked). */
export const BCRYPT_COST = 10;

/** JWT settings. */
export const JWT_ALGORITHM = 'HS256';
export const JWT_EXPIRES_IN_DEFAULT = '8h';
export const JWT_SECRET_MIN_LENGTH = 32;

/** MongoDB ObjectId format (24 hex chars). */
export const OBJECT_ID_REGEX = /^[a-fA-F0-9]{24}$/;

// ---------------------------------------------------------------------------
// M2 master data + M3 inventory/orders (Blueprint Sections 12–13, 24)
// ---------------------------------------------------------------------------

export const RECORD_STATUS = Object.freeze({
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
});
export const RECORD_STATUSES = Object.freeze(Object.values(RECORD_STATUS));

export const CUSTOMER_TYPES = Object.freeze(['RETAIL', 'WHOLESALE', 'INSTITUTION']);

export const PRODUCT_UNITS = Object.freeze(['pc']);
export const PRODUCT_CATEGORY_MAX_LENGTH = 80;

export const MATERIAL_CATEGORIES = Object.freeze(['YARN', 'DYE', 'THREAD', 'PACKAGING', 'OTHER']);
export const MATERIAL_UNITS = Object.freeze(['kg', 'g', 'm', 'pc', 'l']);

export const BOM_STATUSES = Object.freeze(['ACTIVE', 'ARCHIVED']);

export const STOCK_MOVEMENT_TYPES = Object.freeze([
  'RECEIPT',
  'RESERVE',
  'RESERVATION_RELEASE',
  'ISSUE',
  'RETURN',
  'ADJUSTMENT',
  'SCRAP',
]);

export const STOCK_REF_TYPES = Object.freeze(['ORDER', 'PO', 'BATCH', 'MANUAL', 'SEED']);

export const ORDER_STATUSES = Object.freeze([
  'DRAFT',
  'CONFIRMED',
  'AWAITING_MATERIALS',
  'READY_FOR_PRODUCTION',
  'IN_PRODUCTION',
  'QUALITY_CHECK',
  'READY_FOR_DELIVERY',
  'COMPLETED',
  'CANCELLED',
]);

/** Locked Part 1 order-lifecycle whitelist; services enforce it. */
export const ORDER_TRANSITIONS = Object.freeze({
  DRAFT: ['CONFIRMED', 'AWAITING_MATERIALS', 'READY_FOR_PRODUCTION', 'CANCELLED'],
  CONFIRMED: ['AWAITING_MATERIALS', 'READY_FOR_PRODUCTION', 'CANCELLED'],
  AWAITING_MATERIALS: ['READY_FOR_PRODUCTION', 'CANCELLED'],
  READY_FOR_PRODUCTION: ['IN_PRODUCTION', 'CANCELLED'],
  IN_PRODUCTION: ['QUALITY_CHECK'],
  QUALITY_CHECK: ['IN_PRODUCTION', 'READY_FOR_DELIVERY'],
  READY_FOR_DELIVERY: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
});

export const ORDER_MATERIAL_PLAN_STATUSES = Object.freeze(['SHORTAGE', 'BELOW_REORDER', 'OK']);

export const QUANTITY_MAX_DP = 3;
export const ORDER_MAX_LINES = 20;

// ---------------------------------------------------------------------------
// M4 procurement (Blueprint Section 12.2 `purchaseOrders`)
// ---------------------------------------------------------------------------

export const PO_STATUSES = Object.freeze(['APPROVED', 'RECEIVED', 'CANCELLED']);

export const PO_TRANSITIONS = Object.freeze({
  APPROVED: ['RECEIVED', 'CANCELLED'],
  RECEIVED: [],
  CANCELLED: [],
});

// ---------------------------------------------------------------------------
// M5 production + workforce (Blueprint Section 12.2)
// ---------------------------------------------------------------------------

export const BATCH_STATUSES = Object.freeze([
  'PLANNED',
  'MATERIAL_ISSUED',
  'IN_PROGRESS',
  'PENDING_QC',
  'REWORK',
  'QC_PASSED',
  'CLOSED',
  'CANCELLED',
]);

export const ASSIGNMENT_STATUSES = Object.freeze(['ASSIGNED', 'IN_PROGRESS', 'DONE', 'CANCELLED']);

export const ATTENDANCE_STATUSES = Object.freeze(['PRESENT', 'ABSENT', 'HALF_DAY']);

export const PRODUCTION_ENTRY_STATUSES = Object.freeze(['SUBMITTED', 'VERIFIED', 'REJECTED']);

export const PAYMENT_PREFERENCES = Object.freeze(['CASH', 'UPI', 'BANK']);

/** Entry-number prefix letter per routing task (Blueprint `E-W3`, `E-D1`, `E-F1`). */
export const TASK_ENTRY_LETTERS = Object.freeze({
  WEAVING: 'W',
  DYEING: 'D',
  FINISHING: 'F',
});

// ---------------------------------------------------------------------------
// M6 quality, wages, payments (Blueprint Section 12.2)
// ---------------------------------------------------------------------------

export const INSPECTION_TYPES = Object.freeze(['INITIAL', 'REINSPECTION']);
export const DEFECT_DISPOSITIONS = Object.freeze(['REWORK', 'SCRAP']);
export const DEFECT_CATEGORIES = Object.freeze([
  'COLOUR_BLEED',
  'WEAVE_DEFECT',
  'SIZE_MISMATCH',
  'STAIN',
  'TEAR',
  'FINISHING_DEFECT',
  'OTHER',
]);

export const WAGE_RATE_STATUSES = Object.freeze(['ACTIVE', 'INACTIVE']);
export const WAGE_ENTRY_STATUSES = Object.freeze(['PENDING', 'PAID']);
export const PAYMENT_METHODS = Object.freeze(['CASH', 'UPI', 'BANK_TRANSFER']);
export const PAYMENT_STATUSES = Object.freeze(['INITIATED', 'RECORDED']);
