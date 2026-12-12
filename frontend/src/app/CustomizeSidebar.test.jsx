// @vitest-environment jsdom
/** Customize sidebar panel: toggles, locked pages, Alt+arrow reorder, reset, persistence per user. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import '../i18n/index.js';
import { CustomizeSidebar } from './CustomizeSidebar.jsx';
import { RoleNavigation } from './RoleNavigation.jsx';
import { readSidebarPrefs, resetSidebarStore, setCustomizeOpen } from './sidebarLayout.js';

vi.mock('../auth/useAuth.js', () => ({ useAuth: () => ({ user: { id: 'user-7', name: 'Meena' }, role: 'ADMIN' }) }));

function renderPanel() {
  const utils = render(
    <MemoryRouter>
      <RoleNavigation />
      <CustomizeSidebar />
    </MemoryRouter>,
  );
  act(() => setCustomizeOpen(true));
  return utils;
}

beforeEach(() => { localStorage.clear(); resetSidebarStore(); });
afterEach(() => act(() => setCustomizeOpen(false)));

test('lists every permitted page; Dashboard and Settings are locked visible', () => {
  renderPanel();
  expect(screen.getByRole('dialog', { name: 'Customize sidebar' })).toBeTruthy();
  expect(screen.getAllByText('Always shown')).toHaveLength(2);
  expect(screen.queryByRole('button', { name: 'Hide Dashboard' })).toBeNull();
  expect(screen.queryByRole('button', { name: 'Hide Settings' })).toBeNull();
  expect(screen.getByTestId('customize-counter').textContent).toContain('16 of 16 shown');
});

test('hiding a page updates the sidebar live and persists per user id', () => {
  renderPanel();
  expect(screen.getByRole('link', { name: 'Reports' })).toBeTruthy();
  fireEvent.click(screen.getByRole('button', { name: 'Hide Reports' }));
  expect(screen.queryByRole('link', { name: 'Reports' })).toBeNull();
  expect(screen.getByTestId('customize-counter').textContent).toContain('15 of 16 shown');
  expect(JSON.parse(localStorage.getItem('agribyte.sidebar.v1.user-7')).hidden).toEqual(['reports']);
  // group toggle hides the rest of System but Settings stays
  fireEvent.click(screen.getByRole('button', { name: 'Hide the System group' }));
  expect(screen.queryByRole('link', { name: 'Activity' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Settings' })).toBeTruthy();
});

test('Alt+ArrowDown / Alt+ArrowUp reorder within the group; Reset restores the default', () => {
  renderPanel();
  const handle = screen.getByRole('button', { name: /^Reorder Products/ });
  fireEvent.keyDown(handle, { key: 'ArrowDown', altKey: true });
  const ops = () => readSidebarPrefs('user-7').order.filter((k) => ['products', 'inventory', 'batches', 'quality'].includes(k));
  expect(ops()).toEqual(['inventory', 'products', 'batches', 'quality']);
  fireEvent.keyDown(screen.getByRole('button', { name: /^Reorder Products/ }), { key: 'ArrowUp', altKey: true });
  expect(ops()).toEqual(['products', 'inventory', 'batches', 'quality']);
  fireEvent.click(screen.getByRole('button', { name: 'Hide Reports' }));
  fireEvent.click(screen.getByRole('button', { name: 'Reset to default' }));
  expect(localStorage.getItem('agribyte.sidebar.v1.user-7')).toBeNull();
  expect(screen.getByRole('link', { name: 'Reports' })).toBeTruthy();
});

test('Done and Escape close the panel', async () => {
  renderPanel();
  fireEvent.click(screen.getByRole('button', { name: 'Done' }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  act(() => setCustomizeOpen(true));
  expect(screen.getByRole('dialog')).toBeTruthy();
  fireEvent.keyDown(window, { key: 'Escape' });
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
});
