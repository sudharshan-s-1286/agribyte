/** Shared pagination/search/sort helpers for strict list endpoints. */

/**
 * @param {unknown} value
 * @returns {string}
 */
export function escapeRegex(value) { return String(value ?? '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }

/**
 * @param {{page?:number|string,limit?:number|string}} query
 * @param {number} [maxLimit=100]
 */
export function pagination(query, maxLimit = 100) {
  const page = Math.max(1, Number(query.page ?? 1));
  const limit = Math.max(1, Math.min(maxLimit, Number(query.limit ?? 20)));
  return { page, limit, skip: (page - 1) * limit };
}

/**
 * Build sort `{field:1|-1}` from `-field`; allowlist prevents injection.
 * @param {string|undefined} sort
 * @param {string[]} allowed
 * @param {string} fallback
 */
export function safeSort(sort, allowed, fallback) {
  let field = sort ?? fallback;
  let direction = 1;
  if (field.startsWith('-')) { direction = -1; field = field.slice(1); }
  if (!allowed.includes(field)) field = fallback.replace(/^-/, '');
  if (fallback.startsWith('-') && (sort === undefined || sort === '')) direction = -1;
  return { [field]: direction };
}

/** @param {number} total @param {number} page @param {number} limit */
export function pageMeta(total, page, limit) { return { page, limit, total }; }
