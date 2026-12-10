/**
 * THE centralized permission map. Every route checks a named permission with
 * `authorize(permission)`. No controller or route scatters role checks.
 *
 * Roles are the locked seven. Source: Blueprint Part 1 §4.2 role-permission
 * matrix + Part 3 corrections (C1–C7, Section 13.1). `ADMIN` may do what
 * `MANAGER` may **except** `wages:run` and `payments:create` (segregation of
 * duties); `ADMIN` retains read-only financial visibility. `ARTISAN` only ever
 * accesses own records (`scopeToSelf`, `artisanId` from token); permission here
 * is necessary but not sufficient for artisan data isolation.
 */

import { ROLES } from './constants.js';

const { ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN } = Object.fromEntries(
  ROLES.map((role) => [role, role]),
);

export const PERMISSIONS = Object.freeze({
  // ---- Auth / user management (M1) ---------------------------------------
  // Authenticated self-service: every active role may read + maintain its own
  // account basics (language) and change its own password.
  'auth:self': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN],
  'users:read': [ADMIN, MANAGER],
  'users:create': [ADMIN],
  'users:manage': [ADMIN],
  'users:reset-password': [ADMIN],

  // ---- Customers ----------------------------------------------------------
  'customers:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT],
  'customers:create': [ADMIN, MANAGER],
  'customers:update': [ADMIN, MANAGER],

  // ---- Products & BOM ------------------------------------------------------
  'products:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT],
  'products:create': [ADMIN, MANAGER],
  'products:update': [ADMIN, MANAGER],
  'bom:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT],
  'bom:update': [ADMIN, MANAGER],

  // ---- Suppliers ------------------------------------------------------------
  'suppliers:read': [ADMIN, MANAGER, STOREKEEPER, ACCOUNTANT],
  'suppliers:create': [ADMIN, MANAGER, STOREKEEPER],
  'suppliers:update': [ADMIN, MANAGER, STOREKEEPER],

  // ---- Raw materials --------------------------------------------------------
  'materials:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, ACCOUNTANT],
  'materials:create': [ADMIN, MANAGER, STOREKEEPER],
  'materials:update': [ADMIN, MANAGER, STOREKEEPER],

  // ---- Purchase orders / procurement ---------------------------------------
  'po:read': [ADMIN, MANAGER, STOREKEEPER, ACCOUNTANT],
  'po:create': [ADMIN, MANAGER],
  'po:update': [ADMIN, MANAGER],
  'po:receive': [ADMIN, MANAGER, STOREKEEPER],
  'po:cancel': [ADMIN, MANAGER],

  // ---- Stock movements / inventory ------------------------------------------
  'stock:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, ACCOUNTANT],
  'stock:create': [ADMIN, MANAGER, STOREKEEPER],
  'stock:adjust': [ADMIN, MANAGER],
  'stock:scrap': [ADMIN, MANAGER, STOREKEEPER],
  'stock:return': [ADMIN, MANAGER, STOREKEEPER],

  // ---- Orders -----------------------------------------------------------------
  'orders:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN],
  'orders:create': [ADMIN, MANAGER],
  'orders:update': [ADMIN, MANAGER],
  'orders:check-materials': [ADMIN, MANAGER, STOREKEEPER],
  'orders:confirm': [ADMIN, MANAGER],
  'orders:cancel': [ADMIN, MANAGER],
  'orders:deliver': [ADMIN, MANAGER],

  // ---- Production / workforce ---------------------------------------------------
  'batches:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN],
  'batches:create': [ADMIN, MANAGER, SUPERVISOR],
  'batches:update': [ADMIN, MANAGER, SUPERVISOR],
  'batches:close': [ADMIN, MANAGER, SUPERVISOR],
  'materials:issue': [ADMIN, MANAGER, STOREKEEPER],

  'assignments:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT, ARTISAN],
  'assignments:create': [ADMIN, MANAGER, SUPERVISOR],
  'assignments:update': [ADMIN, MANAGER, SUPERVISOR],

  'artisans:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT],
  'artisans:create': [ADMIN, MANAGER],
  'artisans:update': [ADMIN, MANAGER],

  'attendance:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT, ARTISAN],
  'attendance:create': [SUPERVISOR],
  'attendance:update': [SUPERVISOR],

  'entries:create': [ARTISAN, SUPERVISOR],
  'entries:read': [ADMIN, MANAGER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN],
  'entries:verify': [ADMIN, MANAGER, SUPERVISOR],
  'entries:reject': [ADMIN, MANAGER, SUPERVISOR],

  // ---- Quality ---------------------------------------------------------------
  'inspection:create': [INSPECTOR],
  'inspection:read': [ADMIN, MANAGER, SUPERVISOR, INSPECTOR, ACCOUNTANT],

  // ---- Wages & payments --------------------------------------------------------
  'wage-rates:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT, ARTISAN],
  'wage-rates:create': [ADMIN, ACCOUNTANT],
  'wages:read': [ADMIN, MANAGER, SUPERVISOR, ACCOUNTANT, ARTISAN],
  'wages:run': [ACCOUNTANT], // ADMIN explicitly excluded (segregation of duties)
  'payments:read': [ADMIN, MANAGER, ACCOUNTANT, ARTISAN],
  'payments:create': [ACCOUNTANT], // ADMIN explicitly excluded (segregation of duties)
  'payments:reconcile': [ADMIN, ACCOUNTANT],

  // ---- Reports / dashboard / audit / AI ---------------------------------------
  'reports:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT],
  'reports:inventory': [ADMIN, MANAGER, STOREKEEPER, ACCOUNTANT],
  'reports:production': [ADMIN, MANAGER, SUPERVISOR, INSPECTOR],
  'reports:wages': [ADMIN, MANAGER, ACCOUNTANT],
  'dashboard:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT, ARTISAN],
  'dashboard:activity': [ADMIN, MANAGER],
  'audit:read': [ADMIN],
  'ai:read': [ADMIN, MANAGER, STOREKEEPER, SUPERVISOR, INSPECTOR, ACCOUNTANT],
  // Rule-based inventory recommendation is a procurement planning tool.
  'ai:inventory-recommendation': [ADMIN, MANAGER, STOREKEEPER],
});

/** @param {string} permission */
export function rolesForPermission(permission) {
  return PERMISSIONS[permission] ?? [];
}

/** @param {string} permission @param {string} role */
export function roleHasPermission(permission, role) {
  return rolesForPermission(permission).includes(role);
}
