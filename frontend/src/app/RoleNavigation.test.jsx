// @vitest-environment jsdom
/** RoleNavigation renders only the current role's relevant options; upcoming disabled. */
import { beforeEach, expect, test, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import i18n from 'i18next';
import '../i18n/index.js';
import { RoleNavigation } from './RoleNavigation.jsx';
import { NAV_BY_ROLE, ROLES, navForRole } from './navConfig.js';

let role;
vi.mock('../auth/useAuth.js', () => ({
  useAuth: () => ({ role }),
}));

function renderNav() {
  return render(
    <MemoryRouter>
      <RoleNavigation />
    </MemoryRouter>,
  );
}

/** @param {string} key */
function t(key) {
  const value = i18n.t(key);
  return typeof value === 'string' && value !== key ? value : key;
}

beforeEach(() => {
  role = null;
});

test.each(ROLES)('role %s renders its own navigation set', (r) => {
  role = r;
  renderNav();
  const items = navForRole(r);
  for (const item of items) {
    expect(screen.getByText(t(item.labelKey)), `${r} ${item.key}`).toBeTruthy();
  }
});

test('ADMIN gets user management + full manager menu; ARTISAN gets only own items', () => {
  role = 'ADMIN';
  const { unmount } = renderNav();
  expect(screen.getByText(t('nav.users'))).toBeTruthy();
  expect(screen.getByText(t('nav.wages'))).toBeTruthy();
  unmount();

  role = 'ARTISAN';
  renderNav();
  expect(screen.queryByText(t('nav.users'))).toBeNull();
  expect(screen.queryByText(t('nav.wages'))).toBeNull(); // ART sees myWages not wages
  expect(screen.getByText(t('nav.myWages'))).toBeTruthy();
  expect(screen.getByText(t('nav.myWork'))).toBeTruthy();
});

test('upcoming (not-yet-implemented) items are disabled, not fake links', () => {
  role = 'MANAGER';
  renderNav();
  const upcomingNode = screen.getByText(t('nav.users'));
  expect(upcomingNode.closest('a')).toBeNull(); // not a link
  const row = upcomingNode.parentElement;
  expect(row?.getAttribute('aria-disabled')).toBe('true');
  expect(row?.className).toContain('opacity-60'); // readable, never fainter
  expect(row?.textContent).toContain(t('nav.soon')); // never colour-only
  expect(row?.getAttribute('title')).toBe(t('nav.soonTooltip'));
});

test('nav maps cover all roles; unknown roles get nothing; no Home item', () => {
  expect(navForRole('NOPE')).toEqual([]);
  for (const r of ROLES) expect(navForRole(r).map((i) => i.key)).not.toContain('home');
  expect(Object.keys(NAV_BY_ROLE).sort()).toEqual([...ROLES].sort());
});
