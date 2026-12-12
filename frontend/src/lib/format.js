/** Formatting helpers. Money APIs are integer paise; display currency in ₹. */

/** @param {number|string|null|undefined} paise @returns {string} */
export function formatPaise(paise) {
  const value = Number(paise ?? 0);
  if (!Number.isFinite(value)) return '₹0';
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2, minimumFractionDigits: 0 }).format(value / 100);
}

/** @param {number|string|null|undefined} qty */
export function formatQty(qty) {
  const value = Number(qty ?? 0);
  if (!Number.isFinite(value)) return '0';
  return Number(value.toFixed(3)).toString();
}

/**
 * Indian compact currency: ₹950, ₹48.2K, ₹4.82L, ₹1.2Cr.
 * @param {number|string|null|undefined} paise
 */
export function formatPaiseCompact(paise) {
  const rupees = Number(paise ?? 0) / 100;
  if (!Number.isFinite(rupees)) return '₹0';
  const abs = Math.abs(rupees);
  const sign = rupees < 0 ? '-' : '';
  const trim = (n) => Number(n.toFixed(n >= 100 ? 0 : n >= 10 ? 1 : 2)).toString();
  if (abs >= 1e7) return `${sign}₹${trim(abs / 1e7)}Cr`;
  if (abs >= 1e5) return `${sign}₹${trim(abs / 1e5)}L`;
  if (abs >= 1e3) return `${sign}₹${trim(abs / 1e3)}K`;
  return `${sign}₹${Math.round(abs)}`;
}

/** @param {string} language */
function localeFor(language) {
  return language?.startsWith('ta') ? 'ta-IN' : 'en-IN';
}

/**
 * DD MMM YYYY (e.g. 11 Dec 2026). Accepts Date, ISO string or YYYY-MM-DD.
 * @param {Date|string|number|null|undefined} value
 * @param {string} [language]
 */
export function formatDateIN(value, language = 'en') {
  const date = toDate(value);
  if (!date) return '—';
  return new Intl.DateTimeFormat(localeFor(language), { day: '2-digit', month: 'short', year: 'numeric' }).format(date);
}

/** @param {Date|string|number|null|undefined} value @param {string} [language] */
export function formatTimeIN(value, language = 'en') {
  const date = toDate(value);
  if (!date) return '';
  return new Intl.DateTimeFormat(localeFor(language), { hour: 'numeric', minute: '2-digit' }).format(date);
}

/**
 * Localised relative time ("5 min ago", "in 2 days") via Intl.RelativeTimeFormat.
 * @param {Date|string|number|null|undefined} value
 * @param {string} [language]
 * @param {number} [now]
 */
export function formatRelative(value, language = 'en', now = Date.now()) {
  const date = toDate(value);
  if (!date) return '';
  const seconds = Math.round((date.getTime() - now) / 1000);
  const abs = Math.abs(seconds);
  const rtf = new Intl.RelativeTimeFormat(localeFor(language), { numeric: 'auto', style: 'short' });
  if (abs < 45) return rtf.format(0, 'second');
  if (abs < 3600) return rtf.format(Math.round(seconds / 60), 'minute');
  if (abs < 86400) return rtf.format(Math.round(seconds / 3600), 'hour');
  if (abs < 86400 * 30) return rtf.format(Math.round(seconds / 86400), 'day');
  return formatDateIN(date, language);
}

/**
 * Parse Date / ISO / calendar day (YYYY-MM-DD → local midnight, not UTC).
 * @param {Date|string|number|null|undefined} value
 * @returns {Date|null}
 */
export function toDate(value) {
  if (value === null || value === undefined || value === '') return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [y, m, d] = value.split('-').map(Number);
    return new Date(y, m - 1, d);
  }
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Local calendar key YYYY-MM-DD. @param {Date} date */
export function dayKey(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Initials for avatar fallbacks. @param {string|null|undefined} name */
export function initials(name) {
  const parts = String(name ?? '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}
