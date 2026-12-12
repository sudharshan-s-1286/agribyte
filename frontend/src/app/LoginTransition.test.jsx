// @vitest-environment jsdom
/** LoginTransition: shown only for a fresh login; ends on load, timeout or Esc. */
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import i18n from 'i18next';
import '../i18n/index.js';
import { LoginTransition } from './LoginTransition.jsx';

let auth;
let fetching;
vi.mock('../auth/useAuth.js', () => ({ useAuth: () => auth }));
vi.mock('../theme/PreferencesProvider.jsx', () => ({ usePreferences: () => ({ motionReduced: false }) }));
vi.mock('@tanstack/react-query', () => ({ useIsFetching: () => fetching }));
vi.mock('./LoomCanvas.jsx', () => ({ LoomCanvas: () => null, WEAVE_MS: 2000 }));

beforeEach(() => {
  vi.useFakeTimers();
  fetching = 0;
  auth = { welcome: { name: 'Meena' }, endWelcome: vi.fn() };
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const advance = (ms) => act(() => { vi.advanceTimersByTime(ms); });

test('renders nothing without a fresh login', () => {
  auth.welcome = null;
  render(<LoginTransition />);
  expect(screen.queryByRole('status')).toBeNull();
});

test('greets by name and ends once the weave has played', () => {
  render(<LoginTransition />);
  expect(screen.getByText(i18n.t('loginTransition.greeting', { name: 'Meena' }))).toBeTruthy();
  advance(1900);
  expect(auth.endWelcome).not.toHaveBeenCalled();
  advance(600);
  expect(auth.endWelcome).toHaveBeenCalled();
});

test('waits for page requests, but never past the maximum', () => {
  fetching = 2;
  render(<LoginTransition />);
  advance(3900);
  expect(auth.endWelcome).not.toHaveBeenCalled();
  advance(200);
  expect(auth.endWelcome).toHaveBeenCalled();
});

test('Esc skips it', () => {
  render(<LoginTransition />);
  fireEvent.keyDown(window, { key: 'Escape' });
  expect(auth.endWelcome).toHaveBeenCalledTimes(1);
});
