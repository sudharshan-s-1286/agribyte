// @vitest-environment jsdom
import { afterEach, expect, test, vi } from 'vitest';
import { act, render } from '@testing-library/react';
import { TypingHint } from './TypingHint.jsx';

const prefs = vi.hoisted(() => ({ motionReduced: false }));
vi.mock('../../theme/PreferencesProvider.jsx', () => ({ usePreferences: () => prefs }));

afterEach(() => { vi.useRealTimers(); prefs.motionReduced = false; });

test('types a phrase, holds, deletes it and moves on to the next', () => {
  vi.useFakeTimers();
  const { container } = render(<TypingHint phrases={['Find', 'Look']} />);
  const text = () => container.querySelector('.truncate').textContent;
  // Each keystroke schedules the next after a re-render, so step one timer at a time.
  const tick = (n) => { for (let i = 0; i < n; i++) act(() => { vi.runOnlyPendingTimers(); }); };
  expect(text()).toBe('');
  tick(4);
  expect(text()).toBe('Find');
  tick(1 + 4 + 1 + 2); // hold, delete ×4, gap, type ×2
  expect(text()).toBe('Lo');
  expect(container.firstChild.getAttribute('aria-hidden')).toBe('true');
});

test('reduced motion shows the first phrase without animating', () => {
  prefs.motionReduced = true;
  const { container } = render(<TypingHint phrases={['Find an order…', 'Look']} />);
  expect(container.textContent).toBe('Find an order…');
  expect(container.querySelector('.ab-caret')).toBeNull();
});
