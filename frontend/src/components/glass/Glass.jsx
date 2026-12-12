/**
 * Glass primitives: cards, chips, icon tiles, AI orb, avatars, labels.
 * Purely presentational — no data fetching, no business logic.
 */
import { motion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight } from 'lucide-react';
import { initials } from '../../lib/format.js';

const cx = (...parts) => parts.filter(Boolean).join(' ');

/**
 * @param {{as?: any, className?: string, interactive?: boolean, delay?: number, children?: React.ReactNode} & Record<string, any>} props
 */
export function GlassCard({ as = 'div', className = '', interactive = false, delay = 0, children, ...rest }) {
  const Comp = motion[as] ?? motion.div;
  return (
    <Comp
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1], delay }}
      whileHover={interactive ? { y: -2, boxShadow: '0 1px 0 0 rgba(255,255,255,.7) inset, 0 22px 44px -18px rgba(60,45,30,.3)' } : undefined}
      className={cx('glass-card', className)}
      {...rest}
    >
      {children}
    </Comp>
  );
}

/** Saturated accent-gradient card (hero, highlighted KPI). */
export function AccentCard({ as = 'div', className = '', interactive = false, delay = 0, children, ...rest }) {
  const Comp = motion[as] ?? motion.div;
  return (
    <Comp
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.45, ease: [0.22, 1, 0.36, 1], delay }}
      whileHover={interactive ? { y: -2 } : undefined}
      className={cx('accent-card', className)}
      {...rest}
    >
      {children}
    </Comp>
  );
}

export function SectionLabel({ children, className = '', as: Tag = 'p', ...rest }) {
  return <Tag className={cx('section-label', className)} {...rest}>{children}</Tag>;
}

const TONES = {
  neutral: 'bg-white/55 text-ink-2',
  up: 'chip-up',
  down: 'chip-down',
  upOnAccent: 'bg-white text-[#1E7F45]',
  downOnAccent: 'bg-white text-[#C8283F]',
  success: 'bg-[#2EA05A]/[.16] text-[#16603A]',
  warning: 'bg-[#B4690E]/[.14] text-[#7A4708]',
  error: 'bg-[#E23A50]/[.14] text-[#A8182E]',
  info: 'bg-[#2F5FC4]/[.12] text-[#1F428F]',
  accent: 'bg-accent-700/[.14] text-accent-900',
  lavender: 'bg-[#7C5BD6]/[.14] text-[#4E3399]',
  white: 'bg-white/20 text-white',
  solidWhite: 'bg-white text-ink',
};

/** Small tinted pill with darker same-hue text. */
export function Chip({ tone = 'neutral', className = '', children, ...rest }) {
  return <span className={cx('chip', TONES[tone] ?? TONES.neutral, className)} {...rest}>{children}</span>;
}

/**
 * Trend chip — only render when a real comparison exists (caller decides).
 * @param {{pct: number, onAccent?: boolean, label?: string}} props
 */
export function TrendChip({ pct, onAccent = false, label }) {
  const up = pct >= 0;
  const Icon = up ? ArrowUpRight : ArrowDownRight;
  const tone = onAccent ? (up ? 'upOnAccent' : 'downOnAccent') : up ? 'up' : 'down';
  return (
    <Chip tone={tone} aria-label={label}>
      <Icon size={13} strokeWidth={2.5} aria-hidden="true" />
      {Math.abs(pct)}%
    </Chip>
  );
}

const TILE_TONES = {
  success: 'bg-[#2F7D45]/[.14] text-[#1F5E31]',
  warning: 'bg-[#B4690E]/[.16] text-[#7A4708]',
  error: 'bg-[#B4443F]/[.14] text-[#8C2F2B]',
  info: 'bg-[#2F5FC4]/[.14] text-[#1F428F]',
  accent: 'bg-accent-700/[.16] text-accent-900',
  lavender: 'bg-[#7C5BD6]/[.16] text-[#4E3399]',
  white: 'bg-white/90 text-ink shadow-knob',
  neutral: 'bg-white/55 text-ink-2',
};

/** Rounded icon tile (activity rows, palette rows, KPI icons). */
export function IconTile({ icon: Icon, tone = 'white', size = 40, round = false, className = '' }) {
  return (
    <span
      aria-hidden="true"
      className={cx('inline-flex shrink-0 items-center justify-center', round ? 'rounded-full' : 'rounded-[12px]', TILE_TONES[tone] ?? TILE_TONES.white, className)}
      style={{ width: size, height: size }}
    >
      {Icon ? <Icon size={Math.round(size * 0.45)} strokeWidth={2} /> : null}
    </span>
  );
}

/** Iridescent AI sphere. */
export function AiOrb({ size = 28, className = '', label }) {
  const a11y = label ? { role: 'img', 'aria-label': label, title: label } : { 'aria-hidden': true };
  // Glass sphere with three glowing colour blobs orbiting inside it (CSS-only;
  // frozen by the reduced-motion rules).
  return (
    <span {...a11y} className={cx('ai-orb inline-block shrink-0', className)} style={{ width: size, height: size, '--orb-blur': `${Math.max(1, size / 14)}px` }}>
      <span className="ai-orb__blob ai-orb__blob--1" />
      <span className="ai-orb__blob ai-orb__blob--2" />
      <span className="ai-orb__blob ai-orb__blob--3" />
      <span className="ai-orb__gloss" />
    </span>
  );
}

const AVATAR_TINTS = ['#F1D9D3', '#EAD5DC', '#E3DDF2', '#F3E2CF', '#DCE6EC', '#E8DCCF'];

/** Avatar with initials fallback and optional online dot / accent ring. */
export function Avatar({ name, size = 36, online = false, ring = false, className = '', title }) {
  const text = initials(name);
  const tint = AVATAR_TINTS[(text.charCodeAt(0) + (text.charCodeAt(1) || 0)) % AVATAR_TINTS.length];
  return (
    <span className={cx('relative inline-flex shrink-0', className)} style={{ width: size, height: size }} title={title}>
      <span
        aria-hidden="true"
        className={cx('inline-flex h-full w-full items-center justify-center rounded-full font-semibold text-ink', ring ? 'ring-[3px] ring-accent-700 ring-offset-[3px] ring-offset-[color:var(--card-solid)]' : 'ring-2 ring-white/80')}
        style={{ background: ring ? 'rgb(var(--accent-700) / .14)' : tint, fontSize: Math.max(10, Math.round(size * 0.36)) }}
      >
        {text}
      </span>
      {online ? <span aria-hidden="true" className="absolute bottom-0 right-0 h-3 w-3 rounded-full bg-[#30A46C] ring-2 ring-white" /> : null}
    </span>
  );
}

/** Red count bubble. Hidden when count is 0/undefined. */
export function CountBadge({ count, className = '' }) {
  if (!count) return null;
  return (
    <span aria-hidden="true" className={cx('inline-flex min-w-[18px] items-center justify-center rounded-full bg-[#C62828] px-1 text-[11px] font-bold leading-[18px] text-white ring-2 ring-white/80', className)}>
      {count > 99 ? '99+' : count}
    </span>
  );
}

export function KeyChip({ children, className = '' }) {
  return <kbd className={cx('key-chip', className)}>{children}</kbd>;
}
