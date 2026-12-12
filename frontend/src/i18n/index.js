/**
 * react-i18next. Key-based strings from day one. English + Tamil drafts
 * (Tamil to be reviewed by a native speaker, per blueprint). Language persisted
 * locally; server stores per-user `language` (`en`|`ta`).
 */
import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import en from './en.json';
import ta from './ta.json';

const SUPPORTED = ['en', 'ta'];
const DEV_WARN = Boolean(import.meta.env.DEV) && import.meta.env.MODE !== 'test';
let initialLanguage = 'en';
try {
  const stored = localStorage.getItem('agribyte.language');
  if (stored && SUPPORTED.includes(stored)) initialLanguage = stored;
} catch {
  /* storage unavailable */
}

i18n.use(initReactI18next).init({
  resources: { en: { translation: en }, ta: { translation: ta } },
  lng: initialLanguage,
  fallbackLng: 'en',
  supportedLngs: SUPPORTED,
  interpolation: { escapeValue: false },
  showSupportMessage: false, // don't print third-party promo in console
  // Dev: warn loudly about any key missing from a locale file.
  saveMissing: DEV_WARN,
  missingKeyHandler: DEV_WARN ? (lngs, _ns, key) => console.warn(`[i18n] missing key "${key}" for ${[].concat(lngs).join(', ')}`) : undefined,
  // Production safety net: never show a raw dotted key — humanise its last segment.
  parseMissingKeyHandler: import.meta.env.PROD ? humaniseKey : undefined,
});

/** "settings.displayName" → "Display name" (last-resort production fallback). */
function humaniseKey(key) {
  const last = String(key).split('.').pop() ?? '';
  const words = last.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

// Keep <html lang> in sync (screen readers, Tamil line-height rules).
function syncLang(lng) {
  if (typeof document !== 'undefined') document.documentElement.lang = lng;
}
syncLang(i18n.language);
i18n.on('languageChanged', syncLang);

// Dev: hot-swap locale files without a full reload (otherwise keys added while
// the app is open render raw until refresh).
if (import.meta.hot) {
  import.meta.hot.accept(['./en.json', './ta.json'], ([enModule, taModule]) => {
    if (enModule) i18n.addResourceBundle('en', 'translation', enModule.default, true, true);
    if (taModule) i18n.addResourceBundle('ta', 'translation', taModule.default, true, true);
    i18n.changeLanguage(i18n.language);
  });
}

/** @param {'en'|'ta'} language */
export async function changeAppLanguage(language) {
  const next = SUPPORTED.includes(language) ? language : 'en';
  await i18n.changeLanguage(next);
  try {
    localStorage.setItem('agribyte.language', next);
  } catch {
    /* storage unavailable */
  }
}

export default i18n;
