/**
 * Shared client-side validation helpers. **Server remains the authority.**
 * Frontend validation is feedback only. `PHONE_RE` = locked ^[6-9]\d{9}$.
 */
export const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PHONE_RE = /^[6-9]\d{9}$/;

/** @param {string} value */
export function isValidIdentifier(value) {
  const trimmed = value.trim();
  return EMAIL_RE.test(trimmed) || PHONE_RE.test(trimmed);
}

/** @param {string} value */
export function isValidEmail(value) {
  return EMAIL_RE.test(value.trim());
}

/** @param {string} value */
export function isValidPhone(value) {
  return PHONE_RE.test(value.trim());
}
