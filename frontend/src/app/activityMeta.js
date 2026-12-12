/**
 * Presentation metadata for real audit-log entries (`/api/dashboard/activity`):
 * type → icon tile tone, translated action phrase, and a deep link when the
 * entity has an existing detail route.
 */
import { Check, IndianRupee, Pencil, ShieldAlert, Star, X } from 'lucide-react';

const SECURITY = new Set(['LOGIN_SUCCESS', 'LOGIN_FAILED', 'PASSWORD_RESET', 'PASSWORD_CHANGED', 'USER_ROLE_CHANGED']);
const PAYMENT = new Set(['PAYMENT_RECORDED', 'WAGES_GENERATED', 'WAGE_RATE_CREATED']);

/** @param {string} action */
export function activityType(action = '') {
  if (SECURITY.has(action)) return 'security';
  if (PAYMENT.has(action)) return 'payment';
  if (/_(CANCELLED|REJECTED)$/.test(action)) return 'cancelled';
  if (/_(DELIVERED|RECEIVED|CLOSED|VERIFIED|CONFIRMED|RECORDED|ISSUED|RESERVED|MARKED)$/.test(action)) return 'completed';
  if (/_(CREATED|REGISTERED|SUBMITTED)$/.test(action)) return 'milestone';
  return 'updated';
}

export const ACTIVITY_STYLE = {
  completed: { icon: Check, tone: 'success' },
  milestone: { icon: Star, tone: 'warning' },
  payment: { icon: IndianRupee, tone: 'accent' },
  security: { icon: ShieldAlert, tone: 'error' },
  cancelled: { icon: X, tone: 'error' },
  updated: { icon: Pencil, tone: 'lavender' },
};

/** Human phrase for an action; translated when a key exists, else humanised. */
export function actionLabel(t, action = '') {
  const key = `activity.actions.${action}`;
  const value = t(key);
  if (value && value !== key) return value;
  const words = action.toLowerCase().split('_').filter(Boolean).join(' ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** Role label for the actor (audit log stores role, not name). */
export function actorLabel(t, actorRole) {
  if (!actorRole) return t('activity.system');
  const key = `roles.${actorRole}`;
  const value = t(key);
  return value && value !== key ? value : actorRole.charAt(0) + actorRole.slice(1).toLowerCase();
}

const DETAIL_ROUTES = {
  orders: (id) => `/orders/${id}`,
  purchaseOrders: (id) => `/purchase-orders/${id}`,
  productionBatches: (id) => `/batches/${id}`,
  customers: (id) => `/customers/${id}`,
};

/** @param {{entityType?: string, entityId?: string}} item */
export function activityLink(item) {
  const build = DETAIL_ROUTES[item.entityType];
  return build && item.entityId ? build(item.entityId) : null;
}
