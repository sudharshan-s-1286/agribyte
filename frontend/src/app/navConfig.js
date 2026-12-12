/**
 * Role-based navigation per Blueprint Section 14.2. Role values are exactly
 * the seven backend roles. Only implemented routes are links; everything else
 * renders as a dimmed "Soon" row — **no fake functional screens.** Every role
 * lands on the Dashboard (the backend's `dashboard:read` covers all seven
 * roles and returns a role-filtered summary); there is no Home launcher.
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

/** Implemented route. */
const implemented = (key, labelKey, to) => ({ key, labelKey, to: to ?? `/${key}`, implemented: true });

/** Disabled placeholder for a later-milestone module. */
const upcoming = (key, labelKey) => ({ key, labelKey, implemented: false });

/** Workspace preferences (client-side appearance + language); every role. */
const settings = implemented('settings', 'nav.settings', '/settings');

/** Landing page for every role. */
const dashboard = implemented('dashboard', 'nav.dashboard', '/dashboard');

export const NAV_BY_ROLE = Object.freeze({
  ADMIN: [
    dashboard,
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
    implemented('chatbot', 'nav.chatbot', '/ai?tab=chatbot'),
    implemented('activity', 'nav.activity', '/activity'),
    implemented('users', 'nav.users', '/users'),
    settings,
  ],
  MANAGER: [
    dashboard,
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
    implemented('chatbot', 'nav.chatbot', '/ai?tab=chatbot'),
    implemented('activity', 'nav.activity', '/activity'),
    upcoming('users', 'nav.users'),
    settings,
  ],
  STOREKEEPER: [
    dashboard,
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('products', 'nav.products', '/products'),
    implemented('procurement', 'nav.procurement', '/purchase-orders'),
    implemented('suppliers', 'nav.suppliers', '/suppliers'),
    implemented('orders', 'nav.orders', '/orders'),
    settings,
  ],
  SUPERVISOR: [
    dashboard,
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('batches', 'nav.batches', '/batches'),
    implemented('attendance', 'nav.attendance', '/attendance'),
    implemented('artisans', 'nav.artisans', '/artisans'),
    implemented('quality', 'nav.quality', '/quality'),
    upcoming('verification', 'nav.verification'),
    settings,
  ],
  INSPECTOR: [dashboard, implemented('products', 'nav.products', '/products'), implemented('quality', 'nav.quality', '/quality'), implemented('batches', 'nav.batches', '/batches'), settings],
  ACCOUNTANT: [
    dashboard,
    implemented('customers', 'nav.customers', '/customers'),
    implemented('products', 'nav.products', '/products'),
    implemented('inventory', 'nav.inventory', '/inventory'),
    implemented('suppliers', 'nav.suppliers', '/suppliers'),
    implemented('orders', 'nav.orders', '/orders'),
    implemented('wages', 'nav.wages', '/wages'),
    upcoming('payments', 'nav.payments'),
    implemented('reports', 'nav.reports', '/reports'),
    implemented('artisans', 'nav.artisans', '/artisans'),
    settings,
  ],
  ARTISAN: [dashboard, implemented('myWork', 'nav.myWork', '/my-work'), implemented('myAttendance', 'nav.myAttendance', '/my-attendance'), implemented('myWages', 'nav.myWages', '/my-wages'), settings],
});

/** @param {string|null|undefined} role */
export function navForRole(role) {
  return NAV_BY_ROLE[role] ?? [];
}

/** @param {string|null|undefined} role */
export function welcomeForRole(role) {
  return ROLE_WELCOME[role] ?? { titleKey: 'welcome.managerTitle', workspace: 'Workspace' };
}

export const ROLE_HOME = Object.freeze(Object.fromEntries(ROLES.map((role) => [role, '/dashboard'])));

/**
 * Sidebar grouping + icon name per nav key (kept apart from NAV_BY_ROLE so
 * item shapes stay stable). Groups render in NAV_GROUPS order.
 */
export const NAV_GROUPS = Object.freeze(['main', 'operations', 'business', 'people', 'system']);

export const NAV_META = Object.freeze({
  dashboard: { group: 'main', icon: 'LayoutDashboard' },
  reports: { group: 'main', icon: 'ChartColumn' },
  batches: { group: 'operations', icon: 'Factory' },
  inventory: { group: 'operations', icon: 'Boxes' },
  products: { group: 'operations', icon: 'Package' },
  quality: { group: 'operations', icon: 'ShieldCheck' },
  myWork: { group: 'operations', icon: 'ClipboardList' },
  orders: { group: 'business', icon: 'ShoppingBag' },
  customers: { group: 'business', icon: 'Users' },
  procurement: { group: 'business', icon: 'Truck' },
  purchaseOrders: { group: 'business', icon: 'Truck' },
  suppliers: { group: 'business', icon: 'Handshake' },
  wages: { group: 'business', icon: 'IndianRupee' },
  payments: { group: 'business', icon: 'Wallet' },
  myWages: { group: 'business', icon: 'IndianRupee' },
  artisans: { group: 'people', icon: 'UsersRound' },
  attendance: { group: 'people', icon: 'CalendarCheck' },
  myAttendance: { group: 'people', icon: 'CalendarCheck' },
  verification: { group: 'people', icon: 'BadgeCheck' },
  users: { group: 'people', icon: 'UserCog' },
  aiInsights: { group: 'system', icon: 'Sparkles' },
  chatbot: { group: 'system', icon: 'Bot' },
  activity: { group: 'system', icon: 'Activity' },
  settings: { group: 'system', icon: 'Settings' },
});

/**
 * Group a role's nav items for the sidebar, preserving per-group order.
 * @param {ReturnType<typeof navForRole>} items
 */
export function groupNav(items) {
  const byGroup = new Map(NAV_GROUPS.map((g) => [g, []]));
  for (const item of items) byGroup.get(NAV_META[item.key]?.group ?? 'main')?.push(item);
  return NAV_GROUPS.map((group) => ({ group, items: byGroup.get(group) })).filter((g) => g.items.length > 0);
}

/**
 * Is a nav item the current page? Handles `?tab=` links (AI Insights vs
 * Agri Chatbot share /ai) and nested detail routes (/orders/123 → Orders).
 * @param {{to?: string}} item
 * @param {{pathname: string, search?: string}} location
 */
export function isNavActive(item, location) {
  if (!item.to) return false;
  const [path, query] = item.to.split('?');
  const tab = new URLSearchParams(location.search ?? '').get('tab');
  if (query) {
    const want = new URLSearchParams(query).get('tab');
    return location.pathname === path && tab === want;
  }
  if (path === '/ai') return location.pathname === '/ai' && tab !== 'chatbot';
  if (path === '/') return location.pathname === '/';
  return location.pathname === path || location.pathname.startsWith(`${path}/`);
}

/** Nav keys reached from the AI orb in the dock (they take no dock slot). */
export const AI_NAV_KEYS = Object.freeze(['aiInsights', 'chatbot']);

/**
 * Dock fit-to-height priority (high → low). Maps the spec's order onto this
 * app's real modules: Dashboard, Analytics (reports), Crop Planner →
 * production batches, Inventory, Sales Orders, Invoices → wages/payments,
 * Workforce → artisans/attendance, Activity, Settings, Procurement; the rest
 * follow. Spec modules with no backend (Farms & Fields, Schedule, Inbox,
 * Equipment, Weather & Mandi) have no nav entry at all.
 */
export const NAV_PRIORITY = Object.freeze([
  'dashboard', 'myWork', 'reports', 'batches', 'inventory', 'orders', 'wages', 'myWages',
  'artisans', 'attendance', 'myAttendance', 'activity', 'settings', 'procurement', 'quality',
  'products', 'customers', 'suppliers', 'users', 'payments', 'verification',
]);

/** @param {string} key */
export function navPriority(key) {
  const index = NAV_PRIORITY.indexOf(key);
  return index === -1 ? NAV_PRIORITY.length : index;
}
