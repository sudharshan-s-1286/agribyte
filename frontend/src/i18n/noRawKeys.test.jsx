// @vitest-environment jsdom
/**
 * Acceptance check §14.1: no raw translation key may ever be visible.
 * Renders the shell (dock + expanded sidebar, palette) and the redesigned
 * pages in English and Tamil, then fails on any visible text or accessible
 * label that looks like a dotted i18n key (e.g. "settings.title").
 */
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import i18n from './index.js';
import { ShellContext } from '../app/ShellContext.js';
import { PreferencesProvider, PREFS_KEY, PREFS_VERSION } from '../theme/PreferencesProvider.jsx';
import { Sidebar } from '../app/Sidebar.jsx';
import { CommandPalette } from '../app/CommandPalette.jsx';
import { SettingsPage } from '../features/settings/SettingsPage.jsx';
import { DashboardPage } from '../features/dashboard/DashboardPage.jsx';
import { ActivityPage } from '../features/activity/ActivityPage.jsx';
import { AssistantPage } from '../features/ai/AssistantPage.jsx';
import { LoginPage } from '../features/auth/LoginPage.jsx';
import { SignupPage } from '../features/auth/SignupPage.jsx';
import { CustomizeSidebar } from '../app/CustomizeSidebar.jsx';
import { setCustomizeOpen } from '../app/sidebarLayout.js';
import en from './en.json';
import ta from './ta.json';

const RAW_KEY = /^[a-z]+\.[a-zA-Z.]+$/;

const authState = vi.hoisted(() => ({ role: 'ADMIN', user: { id: 'u1', name: 'Meena Rajendran', email: 'meena@example.test', role: 'ADMIN', language: 'en' }, logout: () => {}, updateLanguage: async () => {} }));
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => authState }));
vi.mock('../api/dashboard.js', () => ({
  getDashboardSummary: vi.fn(async () => ({
    orders: { total: 3, pending: 1, completed: 2 }, batches: { active: 2, awaitingQc: 1, rework: 0 }, lowStockCount: 1,
    productionCompletionPct: 50, defects: { rejected: 1, reworked: 1, scrapped: 0 }, attendanceToday: { present: 2, total: 3 },
    pendingWagesPaise: 120000, generatedAt: '2026-12-10T10:00:00Z',
  })),
  getDashboardActivity: vi.fn(async () => [{ id: 'a1', action: 'ORDER_CREATED', summary: 'ORD-1', actorRole: 'MANAGER', at: '2026-12-10T10:00:00Z' }]),
}));
vi.mock('../api/orders.js', () => ({ listOrders: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/batches.js', () => ({ listBatches: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/artisans.js', () => ({ listArtisans: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/customers.js', () => ({ listCustomers: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/reports.js', () => ({ getInventoryStatusReport: vi.fn(async () => ({ items: [], summary: {} })) }));
vi.mock('../api/purchaseOrders.js', () => ({ listPurchaseOrders: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/payments.js', () => ({ listPayments: vi.fn(async () => ({ items: [], meta: { total: 0 } })) }));
vi.mock('../api/ai.js', () => ({ getAiTools: vi.fn(async () => []), askAi: vi.fn(), askChatbot: vi.fn() }));
vi.mock('../api/auth.js', () => ({ changePassword: vi.fn(), updateLanguage: vi.fn(), register: vi.fn(), TEMP_BYPASS_BACKEND_AUTH: false }));

const shell = {
  openPalette: () => {},
  notifications: { enabled: true, items: [], unreadCount: 2, isUnread: () => false, markAllRead: () => {}, markRead: () => {}, isLoading: false },
};

function renderWith(node, { sidebar = 'dock', route = '/dashboard' } = {}) {
  localStorage.setItem(PREFS_KEY, JSON.stringify({ v: PREFS_VERSION, accent: 'wine', frost: 100, reduceMotion: true, sidebar }));
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <PreferencesProvider>
        <ShellContext.Provider value={shell}>
          <MemoryRouter initialEntries={[route]}>{node}</MemoryRouter>
        </ShellContext.Provider>
      </PreferencesProvider>
    </QueryClientProvider>,
  );
}

/** Every visible text node and accessible label in the document. */
function visibleStrings() {
  const out = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node.textContent.trim();
    if (text && !node.parentElement?.closest('script,style')) out.push(text);
  }
  for (const el of document.body.querySelectorAll('[aria-label],[title],[placeholder]')) {
    for (const attr of ['aria-label', 'title', 'placeholder']) {
      const value = el.getAttribute(attr)?.trim();
      if (value) out.push(value);
    }
  }
  for (const input of document.body.querySelectorAll('input[value]')) if (input.value) out.push(input.value);
  return out;
}

function expectNoRawKeys(label) {
  const raw = visibleStrings().filter((s) => RAW_KEY.test(s));
  expect(raw, `${label}: raw i18n keys rendered: ${raw.join(', ')}`).toEqual([]);
}

const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 30)); });

const SCREENS = [
  ['dock sidebar', () => <Sidebar canExpand badges={{ inventory: 1 }} />, { sidebar: 'dock' }],
  ['expanded sidebar', () => <Sidebar canExpand badges={{ inventory: 1 }} />, { sidebar: 'open' }],
  ['command palette', () => <CommandPalette open onClose={() => {}} />, {}],
  ['settings', () => <SettingsPage />, { route: '/settings' }],
  ['dashboard', () => <DashboardPage />, {}],
  ['activity', () => <ActivityPage />, { route: '/activity' }],
  ['ai insights', () => <AssistantPage />, { route: '/ai' }],
  ['agri chatbot', () => <AssistantPage />, { route: '/ai?tab=chatbot' }],
  ['login', () => <LoginPage />, { route: '/login' }],
  ['signup', () => <SignupPage />, { route: '/signup' }],
  ['customize sidebar', () => { setCustomizeOpen(true); return <CustomizeSidebar />; }, {}],
];

describe.each(['en', 'ta'])('no raw i18n keys (%s)', (lang) => {
  beforeEach(async () => { await i18n.changeLanguage(lang); });
  afterEach(() => { act(() => setCustomizeOpen(false)); cleanup(); localStorage.clear(); });

  test.each(SCREENS)('%s', async (name, make, opts) => {
    renderWith(make(), opts);
    await flush();
    await flush();
    expectNoRawKeys(`${name} [${lang}]`);
  });

  test('settings shows translated role and "Not set", never "ADMIN" or "—"', async () => {
    renderWith(<SettingsPage />, { route: '/settings' });
    await flush();
    const values = [...document.querySelectorAll('input[readonly]')].map((i) => i.value);
    expect(values).toContain(i18n.t('settings.notSet'));
    expect(values).toContain(i18n.t('roles.ADMIN'));
    expect(values).not.toContain('ADMIN');
    expect(values).not.toContain('—');
    expect(screen.getAllByRole('radiogroup').length).toBeGreaterThanOrEqual(3);
  });
});

/** Every string value, flattened to [path, value]. */
function flatten(obj, prefix = '') {
  return Object.entries(obj).flatMap(([k, v]) => (v && typeof v === 'object' ? flatten(v, `${prefix}${k}.`) : [[`${prefix}${k}`, v]]));
}

test('no "Vishwa" anywhere in the UI strings (en + ta)', () => {
  for (const [path, value] of [...flatten(en), ...flatten(ta)]) {
    expect(`${path}: ${value}`).not.toMatch(/vishwa|விஷ்வா/i);
  }
});

test('login, shell and chat keys exist in both locales', () => {
  const pick = (dict) => flatten(dict).map(([k]) => k).filter((k) => /^(login|chat|shell)\./.test(k)).sort();
  expect(pick(ta)).toEqual(pick(en));
  expect(pick(en).length).toBeGreaterThan(40);
});
