/**
 * Role-based navigation per Blueprint Section 14.2. Role values are exactly
 * the seven backend roles. Only implemented routes are links; everything else
 * renders disabled + "Upcoming" — **no fake functional screens.** `Home`
 * (role welcome) is implemented. M1 implements auth only.
 */

export const ROLES = Object.freeze([
  'ADMIN',
  'MANAGER',
  'STOREKEEPER',
  'SUPERVISOR',
  'INSPECTOR',
  'ACCOUNTANT',
  'ARTISAN',
]);

export const ROLE_WELCOME = Object.freeze({
  ADMIN: { titleKey: 'welcome.adminTitle', workspace: 'Administration workspace' },
  MANAGER: { titleKey: 'welcome.managerTitle', workspace: 'Cluster management workspace' },
  STOREKEEPER: { titleKey: 'welcome.storekeeperTitle', workspace: 'Inventory workspace' },
  SUPERVISOR: { titleKey: 'welcome.supervisorTitle', workspace: 'Production workspace' },
  INSPECTOR: { titleKey: 'welcome.inspectorTitle', workspace: 'Quality workspace' },
  ACCOUNTANT: { titleKey: 'welcome.accountantTitle', workspace: 'Finance workspace' },
  ARTISAN: { titleKey: 'welcome.artisanTitle', workspace: 'My Work workspace' },
});

const home = { key: 'home', labelKey: 'nav.home', to: '/', implemented: true };

/** Implemented route. */
const implemented = (key, labelKey, to) => ({ key, labelKey, to: to ?? `/${key}`, implemented: true });

/** Disabled placeholder for a later-milestone module. */
const upcoming = (key, labelKey) => ({ key, labelKey, implemented: false });

export const NAV_BY_ROLE = Object.freeze({
  ADMIN: [
    home,
    implemented('dashboard', 'nav.dashboard', '/dashboard'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('customers', 'nav.customers', '/customers'),
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('procurement', 'nav.procurement', '/purchase-orders'),
    implemented('batches', 'nav.batches', '/batches'),
    implemented('artisans', 'nav.artisans', '/artisans'),
    implemented('quality', 'nav.quality', '/quality'),
    implemented('wages', 'nav.wages', '/wages'),
    implemented('reports', 'nav.reports', '/reports'),
    implemented('aiInsights', 'nav.aiInsights', '/ai'),
    implemented('users', 'nav.users', '/users'),
  ],
  MANAGER: [
    home,
    implemented('dashboard', 'nav.dashboard', '/dashboard'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('customers', 'nav.customers', '/customers'),
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('procurement', 'nav.procurement', '/purchase-orders'),
    implemented('batches', 'nav.batches', '/batches'),
    implemented('artisans', 'nav.artisans', '/artisans'),
    implemented('quality', 'nav.quality', '/quality'),
    implemented('wages', 'nav.wages', '/wages'),
    implemented('reports', 'nav.reports', '/reports'),
    implemented('aiInsights', 'nav.aiInsights', '/ai'),
    upcoming('users', 'nav.users'),
  ],
  STOREKEEPER: [
    home,
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('products', 'nav.products', '/products'),
    implemented('procurement', 'nav.procurement', '/purchase-orders'),
    implemented('suppliers', 'nav.suppliers', '/suppliers'),
    implemented('orders', 'nav.orders', '/orders'),
  ],
  SUPERVISOR: [
    home,
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('batches', 'nav.batches', '/batches'),
    implemented('attendance', 'nav.attendance', '/attendance'),
    implemented('artisans', 'nav.artisans', '/artisans'),
    implemented('quality', 'nav.quality', '/quality'),
    upcoming('verification', 'nav.verification'),
  ],
  INSPECTOR: [home, implemented('products', 'nav.products', '/products'), implemented('quality', 'nav.quality', '/quality'), implemented('batches', 'nav.batches', '/batches')],
  ACCOUNTANT: [
    home,
    implemented('customers', 'nav.customers', '/customers'),
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('suppliers', 'nav.suppliers', '/suppliers'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('wages', 'nav.wages', '/wages'),
    upcoming('payments', 'nav.payments'),
    implemented('reports', 'nav.reports', '/reports'),
    implemented('artisans', 'nav.artisans', '/artisans'),
  ],
  ARTISAN: [home, implemented('myWork', 'nav.myWork', '/my-work'), implemented('myAttendance', 'nav.myAttendance', '/my-attendance'), implemented('myWages', 'nav.myWages', '/my-wages')],
});

/** @param {string|null|undefined} role */
export function navForRole(role) {
  return NAV_BY_ROLE[role] ?? [home];
}

/** @param {string|null|undefined} role */
export function welcomeForRole(role) {
  return ROLE_WELCOME[role] ?? { titleKey: 'welcome.managerTitle', workspace: 'Workspace' };
}

export const ROLE_HOME = Object.freeze(Object.fromEntries(ROLES.map((role) => [role, '/'])));