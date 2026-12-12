/**
 * Sidebar layout: density tiers, fit-to-height, and the per-user customisation
 * store (order / hidden pages / hidden groups).
 *
 * The sidebar never scrolls and never folds. It picks the largest density tier
 * whose rows fit the measured height. If even Dense overflows it shows pages in
 * the user's saved order until full (Dashboard / Settings kept), and the last
 * row becomes "Customize sidebar · +n hidden". Hidden pages stay reachable via
 * Ctrl K and their URL — nothing is removed from routing or permissions.
 *
 * Persistence: there is no preferences API on the backend, so the layout is
 * stored in localStorage keyed by user id (survives reload and re-login on
 * the same browser).
 */
import { useSyncExternalStore } from 'react';
import { NAV_META, groupNav } from './navConfig.js';

/** Density tiers, largest first. Heights in px. `label` = group label height; `sep` = thin divider. */
export const DENSITY = Object.freeze({
  open: Object.freeze([
    { name: 'comfortable', row: 44, icon: 20, font: 16, label: 30, labelFont: 11, sep: 0 },
    { name: 'compact', row: 36, icon: 20, font: 15, label: 22, labelFont: 11, sep: 0 },
    { name: 'dense', row: 30, icon: 20, font: 15, label: 0, labelFont: 0, sep: 9 },
  ]),
  dock: Object.freeze([
    { name: 'comfortable', row: 48, icon: 22, label: 0, sep: 13 },
    { name: 'compact', row: 40, icon: 20, label: 0, sep: 9 },
    { name: 'dense', row: 34, icon: 20, label: 0, sep: 7 },
  ]),
});

/** Pages that can never be hidden: Dashboard and Settings. */
export function lockedKeys(items) {
  const keys = new Set(items.map((i) => i.key));
  return new Set(['dashboard', 'settings'].filter((k) => keys.has(k)));
}

/** Height the grouped rows need at a tier. */
export function neededHeight(groups, tier) {
  const rows = groups.reduce((n, g) => n + g.items.length, 0);
  const g = groups.length;
  return rows * tier.row + (tier.label ? g * tier.label : Math.max(0, g - 1) * tier.sep);
}

/**
 * Choose the tier and the rows to render for `available` px.
 * @param {Array<{group: string, items: Array<{key: string}>}>} groups display-ordered groups
 * @param {number} available measured px (0 = unknown, e.g. jsdom → comfortable, everything)
 * @param {'open'|'dock'} mode
 * @param {Set<string>} [locked] keys kept even when truncating
 * @returns {{tier: object, groups: typeof groups, cut: number}} `cut` = pages that did not fit
 */
export function fitSidebar(groups, available, mode, locked = new Set()) {
  const tiers = DENSITY[mode];
  if (!available) return { tier: tiers[0], groups, cut: 0 };
  for (const tier of tiers) {
    if (neededHeight(groups, tier) <= available) return { tier, groups, cut: 0 };
  }
  const tier = tiers[tiers.length - 1];
  const flat = groups.flatMap((g) => g.items);
  // Keep k pages (locked first, then the saved order) + one "Customize" row.
  for (let k = flat.length - 1; k >= 0; k -= 1) {
    const free = flat.filter((i) => !locked.has(i.key));
    const keepFree = new Set(free.slice(0, Math.max(0, k - (flat.length - free.length))).map((i) => i.key));
    const keep = (item) => locked.has(item.key) || keepFree.has(item.key);
    const kept = groups.map((g) => ({ ...g, items: g.items.filter(keep) })).filter((g) => g.items.length > 0);
    const count = kept.reduce((n, g) => n + g.items.length, 0);
    if (neededHeight(kept, tier) + tier.row + (kept.length ? tier.sep : 0) <= available || count === 0) {
      return { tier, groups: kept, cut: flat.length - count };
    }
  }
  return { tier, groups: [], cut: flat.length };
}

/* ------------------------------------------------------------------------ */
/* Customisation                                                             */
/* ------------------------------------------------------------------------ */

export const EMPTY_PREFS = Object.freeze({ order: [], hidden: [], hiddenGroups: [] });
const STORAGE_PREFIX = 'agribyte.sidebar.v1.';

/**
 * Apply saved order + visibility to a role's nav items.
 * @returns {{ordered: Array, visible: Array, groups: ReturnType<typeof groupNav>, hiddenCount: number}}
 */
export function applySidebarPrefs(items, prefs = EMPTY_PREFS) {
  const rank = new Map((prefs.order ?? []).map((k, i) => [k, i]));
  const ordered = items
    .map((item, i) => ({ item, r: rank.has(item.key) ? rank.get(item.key) : 10_000 + i }))
    .sort((a, b) => a.r - b.r)
    .map((x) => x.item);
  const locked = lockedKeys(items);
  const hidden = new Set(prefs.hidden ?? []);
  const hiddenGroups = new Set(prefs.hiddenGroups ?? []);
  const visible = ordered.filter((i) => locked.has(i.key) || (!hidden.has(i.key) && !hiddenGroups.has(NAV_META[i.key]?.group)));
  return { ordered, visible, groups: groupNav(visible), hiddenCount: items.length - visible.length };
}

function sanitize(value) {
  const arr = (v) => (Array.isArray(v) ? v.filter((k) => typeof k === 'string') : []);
  return { order: arr(value?.order), hidden: arr(value?.hidden), hiddenGroups: arr(value?.hiddenGroups) };
}

const cache = new Map();
const listeners = new Set();
let ui = { customizeOpen: false, viewport: null }; // viewport: {mode, available}

function emit() { for (const l of listeners) l(); }
function subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); }

/** @param {string} userKey */
export function readSidebarPrefs(userKey) {
  if (!cache.has(userKey)) {
    let prefs = EMPTY_PREFS;
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(STORAGE_PREFIX + userKey) : null;
      if (raw) prefs = sanitize(JSON.parse(raw));
    } catch { /* corrupt entry → defaults */ }
    cache.set(userKey, prefs);
  }
  return cache.get(userKey);
}

/** @param {string} userKey @param {object|((prev: object) => object)} next */
export function writeSidebarPrefs(userKey, next) {
  const value = sanitize(typeof next === 'function' ? next(readSidebarPrefs(userKey)) : next);
  cache.set(userKey, value);
  try {
    if (!value.order.length && !value.hidden.length && !value.hiddenGroups.length) localStorage.removeItem(STORAGE_PREFIX + userKey);
    else localStorage.setItem(STORAGE_PREFIX + userKey, JSON.stringify(value));
  } catch { /* storage full / disabled: keep in memory for this session */ }
  emit();
}

export function setCustomizeOpen(open) {
  if (ui.customizeOpen === open) return;
  ui = { ...ui, customizeOpen: open };
  emit();
}

/** Sidebar reports its measured mode + nav height so the Customize counter can say what fits. */
export function reportSidebarViewport(mode, available) {
  if (ui.viewport?.mode === mode && ui.viewport?.available === available) return;
  ui = { ...ui, viewport: { mode, available } };
  emit();
}

/** Forget cached prefs (tests). */
export function resetSidebarStore() { cache.clear(); ui = { customizeOpen: false, viewport: null }; emit(); }

/** @param {{id?: string, _id?: string, email?: string} | null | undefined} user */
export function sidebarUserKey(user) {
  return String(user?.id ?? user?._id ?? user?.email ?? 'anonymous');
}

/** Subscribe to one user's sidebar prefs and the shared Customize UI state. */
export function useSidebarPrefs(userKey) {
  const prefs = useSyncExternalStore(subscribe, () => readSidebarPrefs(userKey), () => EMPTY_PREFS);
  const uiState = useSyncExternalStore(subscribe, () => ui, () => ui);
  return {
    prefs,
    setPrefs: (next) => writeSidebarPrefs(userKey, next),
    reset: () => writeSidebarPrefs(userKey, EMPTY_PREFS),
    customizeOpen: uiState.customizeOpen,
    viewport: uiState.viewport,
    openCustomize: () => setCustomizeOpen(true),
    closeCustomize: () => setCustomizeOpen(false),
  };
}
