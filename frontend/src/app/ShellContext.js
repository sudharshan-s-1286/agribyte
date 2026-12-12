/** Shell-wide UI state (command palette, notifications) shared by the layout. */
import { createContext, useContext } from 'react';

const noop = () => {};

export const ShellContext = createContext({
  openPalette: noop,
  notifications: { enabled: false, items: [], unreadCount: 0, isUnread: () => false, markAllRead: noop, markRead: noop, query: null },
});

export function useShell() {
  return useContext(ShellContext);
}

const RECENT_KEY = 'agribyte.recent';

/** @returns {string[]} recently visited nav keys, newest first */
export function readRecent() {
  try {
    const value = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((v) => typeof v === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}

/** @param {string} key */
export function pushRecent(key) {
  try {
    const next = [key, ...readRecent().filter((k) => k !== key)].slice(0, 6);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* storage unavailable */
  }
}
