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
});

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
