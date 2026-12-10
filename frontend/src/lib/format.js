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
