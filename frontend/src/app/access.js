/**
 * Route role lists — single source shared by routing (App.jsx), the command
 * palette, quick-create menus and dashboard gating. Cosmetic only: the server
 * remains the authority on every request.
 */
export const CUSTOMER_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
export const PRODUCT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
export const SUPPLIER_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'];
export const INVENTORY_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'ACCOUNTANT'];
export const ORDER_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
export const ORDER_CREATE_ROLES = ['ADMIN', 'MANAGER'];
export const PROCUREMENT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'];
export const PROCUREMENT_CREATE_ROLES = ['ADMIN', 'MANAGER'];
export const PRODUCT_CREATE_ROLES = ['ADMIN', 'MANAGER']; // backend products:create
export const PAYMENT_READ_ROLES = ['ADMIN', 'MANAGER', 'ACCOUNTANT']; // backend payments:read (ARTISAN: own only)
export const BATCH_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT', 'ARTISAN'];
export const BATCH_CREATE_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR'];
export const ARTISAN_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
export const ARTISAN_CREATE_ROLES = ['ADMIN', 'MANAGER'];
export const ATTENDANCE_ROLES = ['SUPERVISOR'];
export const MY_WORK_ROLES = ['ARTISAN'];
export const QUALITY_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
export const WAGES_ROLES = ['ADMIN', 'MANAGER', 'SUPERVISOR', 'ACCOUNTANT'];
export const DASHBOARD_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT', 'ARTISAN'];
export const REPORT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
export const AI_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'SUPERVISOR', 'INSPECTOR', 'ACCOUNTANT'];
/** Mirrors backend `dashboard:activity` (audit log feed). */
export const ACTIVITY_ROLES = ['ADMIN', 'MANAGER'];
/** Mirrors backend `reports:inventory`. */
export const INVENTORY_REPORT_ROLES = ['ADMIN', 'MANAGER', 'STOREKEEPER', 'ACCOUNTANT'];

/** @param {string|null|undefined} role @param {string[]} roles */
export function can(role, roles) {
  return Boolean(role) && roles.includes(role);
}

/**
 * Quick-create actions (existing create routes only), filtered per role.
 * @param {string|null|undefined} role
 */
export function quickCreateFor(role) {
  return [
    { key: 'order', labelKey: 'shell.quick.order', to: '/orders/new', roles: ORDER_CREATE_ROLES },
    { key: 'batch', labelKey: 'shell.quick.batch', to: '/batches/new', roles: BATCH_CREATE_ROLES },
    { key: 'product', labelKey: 'shell.quick.product', to: '/products?new=1', roles: PRODUCT_CREATE_ROLES },
    { key: 'po', labelKey: 'shell.quick.po', to: '/purchase-orders/new', roles: PROCUREMENT_CREATE_ROLES },
    { key: 'artisan', labelKey: 'shell.quick.artisan', to: '/artisans/new', roles: ARTISAN_CREATE_ROLES },
  ].filter((action) => can(role, action.roles));
}
