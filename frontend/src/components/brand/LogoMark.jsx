/**
 * AgriByte brand mark: a leaf whose veins are circuit traces ending in nodes,
 * with an amber "byte" at its stem, on a rounded tile.
 *
 * The tile gradient reads the live theme (`--accent-light` → `--accent-strong`),
 * so the mark follows the accent picked in Settings. The gradient id is made
 * unique per instance with `useId`, so several logos on one page never share
 * (or clobber) each other's <linearGradient>.
 *
 *   <LogoMark size={44} />              tile (default)
 *   <LogoMark variant="mono" />         white leaf on transparent, for dark/accent surfaces
 *   <Logo subtitle="Farm workspace" />  mark + "AgriByte" wordmark
 */
import { useId } from 'react';

export function LogoMark({ size = 44, variant = 'tile', title = 'AgriByte', decorative = false, className = '', style }) {
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const gid = `ab-g-${uid}`;
  const mid = `ab-m-${uid}`;
  const mono = variant === 'mono';
  const a11y = decorative ? { 'aria-hidden': true, focusable: 'false' } : { role: 'img', 'aria-label': title };
  return (
    <svg
      viewBox="0 0 48 48"
      width={size}
      height={size}
      className={['shrink-0', className].join(' ')}
      style={style}
      {...a11y}
    >
      <defs>
        {!mono && (
          <linearGradient id={gid} x1="0" y1="0" x2="48" y2="48" gradientUnits="userSpaceOnUse">
            <stop offset="0" style={{ stopColor: 'var(--accent-light, #A3305A)' }} />
            <stop offset="1" style={{ stopColor: 'var(--accent-strong, #6E1533)' }} />
          </linearGradient>
        )}
        {/* Veins are cut out of the leaf, so they show the tile (or page) behind. */}
        <mask id={mid} maskUnits="userSpaceOnUse" x="0" y="0" width="48" height="48">
          <rect width="48" height="48" fill="#fff" />
          <g stroke="#000" strokeWidth="2.6" strokeLinecap="round" fill="none">
            <path d="M16 32L32 16" />
            <path d="M21 27V21.5" />
            <path d="M26.5 21.5H31" />
          </g>
          <circle cx="21" cy="20" r="2.2" fill="#000" />
          <circle cx="32" cy="21.5" r="2.2" fill="#000" />
        </mask>
      </defs>
      {!mono && <rect width="48" height="48" rx="14" fill={`url(#${gid})`} />}
      <path mask={`url(#${mid})`} d="M11 37C11 19 19 11 37 11C37 29 29 37 11 37Z" fill="#fff" />
      <rect x="8" y="34" width="6.5" height="6.5" rx="1.8" fill="#F2A93B" />
    </svg>
  );
}

/**
 * Wordmark: mark + "AgriByte" (Inter 700, -0.02em) and an optional subtitle.
 * `tone="light"` for use on dark surfaces (dock sheet, splash).
 */
export function Logo({ size = 44, subtitle, variant = 'tile', tone = 'dark', className = '', wordClassName = '' }) {
  const light = tone === 'light';
  return (
    <span className={['inline-flex min-w-0 items-center gap-3', className].join(' ')}>
      <LogoMark size={size} variant={variant} decorative />
      <span className="flex min-w-0 flex-col leading-tight">
        <span
          className={['truncate font-bold', light ? 'text-white' : 'text-ink', wordClassName].join(' ')}
          style={{ fontFamily: 'Inter Variable, Inter, system-ui, sans-serif', letterSpacing: '-0.02em', fontSize: Math.max(17, Math.round(size * 0.42)) }}
        >
          AgriByte
        </span>
        {subtitle && (
          <span className={['truncate text-[13px] font-medium', light ? 'text-white/75' : 'text-ink-muted'].join(' ')}>{subtitle}</span>
        )}
      </span>
    </span>
  );
}

export default LogoMark;
