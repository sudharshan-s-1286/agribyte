/**
 * Workspace appearance preferences (client-side only; no backend involved):
 * accent colour, glass frost, reduce motion, sidebar Open/Dock, intro replay.
 * Persisted in localStorage and applied as CSS variables on <html>, so every
 * surface (including legacy `brand-*` classes) re-themes live.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { MotionConfig } from 'framer-motion';
import { THEME_VARS } from './themes.js';

export const PREFS_KEY = 'agribyte.prefs';

/**
 * Accent themes. Choosing one re-themes the whole workspace: accent shades,
 * canvas, cards, insets, popovers, sidebar, wash, text tints and the
 * background photograph (THEME_VARS, generated luminance-matched to wine so
 * contrast holds in every theme). `swatch` is the spec colour shown in Settings.
 */
export const ACCENTS = Object.freeze({
  wine: { labelKey: 'settings.accents.wine', swatch: '#8E1F45' },
  coral: { labelKey: 'settings.accents.coral', swatch: '#EE7F68' },
  forest: { labelKey: 'settings.accents.forest', swatch: '#2F6B3A' },
  blue: { labelKey: 'settings.accents.blue', swatch: '#4C8DF6' },
  amber: { labelKey: 'settings.accents.amber', swatch: '#F2A93B' },
  violet: { labelKey: 'settings.accents.violet', swatch: '#9B7BF7' },
});

/** CSS variables pointing at a theme's background photograph (AVIF + WebP). */
export function photoVars(accent) {
  const key = ACCENTS[accent] ? accent : 'wine';
  return { '--photo-avif': `url("/bg/workspace-${key}.avif")`, '--photo-webp': `url("/bg/workspace-${key}.webp")` };
}

/** Bump when defaults change so stored, never-customised prefs pick up the new default. */
// v4: one-time reset to wine for accents left over from testing (e.g. violet) — dashboard brief §4.
export const PREFS_VERSION = 4;

export const DEFAULT_PREFS = Object.freeze({ accent: 'wine', frost: 100, reduceMotion: false, sidebar: 'dock' });

function systemPrefersReducedMotion() {
  try { return typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; }
}

function readPrefs() {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object') return { ...DEFAULT_PREFS, reduceMotion: systemPrefersReducedMotion() };
    // Older stores reset to the wine default once; only choices made under the current version survive.
    const accent = raw.v === PREFS_VERSION && ACCENTS[raw.accent] ? raw.accent : DEFAULT_PREFS.accent;
    return {
      accent,
      frost: Number.isFinite(raw.frost) ? Math.min(200, Math.max(0, Math.round(raw.frost))) : DEFAULT_PREFS.frost,
      reduceMotion: raw.reduceMotion === true,
      sidebar: raw.sidebar === 'open' ? 'open' : 'dock',
    };
  } catch {
    return { ...DEFAULT_PREFS };
  }
}

function useSystemReducedMotion() {
  const query = '(prefers-reduced-motion: reduce)';
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : false);
  const [value, setValue] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setValue(mql.matches);
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, []);
  return value;
}

const noop = () => {};
const DEFAULT_CONTEXT = {
  ...DEFAULT_PREFS,
  systemReduceMotion: false,
  motionReduced: false,
  introNonce: 0,
  setAccent: noop,
  setFrost: noop,
  setReduceMotion: noop,
  setSidebar: noop,
  toggleSidebar: noop,
  replayIntro: noop,
};

const PreferencesContext = createContext(DEFAULT_CONTEXT);

/** Safe outside the provider (returns defaults) so isolated page tests still render. */
export function usePreferences() {
  return useContext(PreferencesContext);
}

export function PreferencesProvider({ children }) {
  const [prefs, setPrefs] = useState(readPrefs);
  const [introNonce, setIntroNonce] = useState(0);
  const systemReduceMotion = useSystemReducedMotion();
  const motionReduced = prefs.reduceMotion || systemReduceMotion;

  useEffect(() => {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, v: PREFS_VERSION })); } catch { /* storage unavailable */ }
    const root = document.documentElement;
    const vars = THEME_VARS[prefs.accent] ?? THEME_VARS.wine;
    for (const [name, value] of Object.entries(vars)) root.style.setProperty(`--${name}`, value);
    for (const [name, value] of Object.entries(photoVars(prefs.accent))) root.style.setProperty(name, value);
    root.dataset.accent = prefs.accent;
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', vars['fallback-1']);
    root.style.setProperty('--frost', String(prefs.frost / 100));
    root.dataset.reduceMotion = String(motionReduced);
  }, [prefs, motionReduced]);

  const update = useCallback((patch) => setPrefs((prev) => ({ ...prev, ...patch })), []);

  const value = useMemo(() => ({
    ...prefs,
    systemReduceMotion,
    motionReduced,
    introNonce,
    setAccent: (accent) => { if (ACCENTS[accent]) update({ accent }); },
    setFrost: (frost) => update({ frost: Math.min(200, Math.max(0, Math.round(Number(frost) || 0))) }),
    setReduceMotion: (reduceMotion) => update({ reduceMotion: Boolean(reduceMotion) }),
    setSidebar: (sidebar) => update({ sidebar: sidebar === 'open' ? 'open' : 'dock' }),
    toggleSidebar: () => setPrefs((prev) => ({ ...prev, sidebar: prev.sidebar === 'open' ? 'dock' : 'open' })),
    replayIntro: () => setIntroNonce((n) => n + 1),
  }), [prefs, systemReduceMotion, motionReduced, introNonce, update]);

  return (
    <PreferencesContext.Provider value={value}>
      <MotionConfig reducedMotion={motionReduced ? 'always' : 'never'}>{children}</MotionConfig>
    </PreferencesContext.Provider>
  );
}

export default PreferencesProvider;
