/**
 * `RoleNavigation`. Renders only the current role's options (server remains
 * authority; upcoming modules are disabled + labelled, never fake screens),
 * in the user's saved order with their hidden pages left out.
 *
 * The sidebar never scrolls, never folds groups and has no "More" menu. It
 * measures its height (ResizeObserver) and picks the largest density tier that
 * fits — Comfortable → Compact → Dense (see sidebarLayout.js). Leftover space
 * is spread evenly between groups. If Dense still overflows, pages are shown
 * in saved order until full and the last row is "Customize sidebar · +n
 * hidden", which opens the Customize panel. Hidden pages remain reachable via
 * Ctrl K and their URL.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { SlidersHorizontal } from 'lucide-react';
import { useAuth } from '../auth/useAuth.js';
import { isNavActive, navForRole } from './navConfig.js';
import { navIcon } from './navIcons.js';
import { CountBadge } from '../components/glass/Glass.jsx';
import { applySidebarPrefs, fitSidebar, lockedKeys, reportSidebarViewport, sidebarUserKey, useSidebarPrefs } from './sidebarLayout.js';

/** Track an element's clientHeight (0 when layout is unavailable, e.g. jsdom). */
function useHeight(ref) {
  const [height, setHeight] = useState(0);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const read = () => setHeight(el.clientHeight);
    read();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return height;
}

function Tooltip({ tip }) {
  if (!tip || typeof document === 'undefined') return null;
  return createPortal(
    <span role="tooltip" className="glass-pop pointer-events-none fixed z-[90] -translate-y-1/2 whitespace-nowrap !rounded-full px-3.5 py-1.5 text-sm font-semibold text-ink" style={{ top: tip.top, left: tip.left }}>
      {tip.label}
    </span>,
    document.body,
  );
}

/**
 * @param {{onNavigate?: () => void, compact?: boolean, badges?: Record<string, number>, layoutGroup?: string, className?: string, fit?: boolean}} props
 *   `fit=false` (mobile sheet): Comfortable tier, every visible page, no height fitting.
 */
export function RoleNavigation({ onNavigate, compact = false, badges = {}, layoutGroup = 'nav', className = '', fit = true }) {
  const { t } = useTranslation();
  const { user, role } = useAuth();
  const location = useLocation();
  const navRef = useRef(null);
  const measured = useHeight(navRef);
  const available = fit ? measured : 0;
  const [tip, setTip] = useState(null);
  const { prefs, openCustomize } = useSidebarPrefs(sidebarUserKey(user));
  const mode = compact ? 'dock' : 'open';

  useLayoutEffect(() => {
    if (fit && measured) reportSidebarViewport(mode, measured);
  }, [fit, mode, measured]);

  const all = navForRole(role);
  const { groups: prefGroups, hiddenCount } = applySidebarPrefs(all, prefs);
  const { tier, groups, cut } = fitSidebar(prefGroups, available, mode, lockedKeys(all));
  const notShown = cut + hiddenCount;
  const shownCount = groups.reduce((n, g) => n + g.items.length, 0);
  const activeKey = all.find((i) => i.implemented && isNavActive(i, location))?.key ?? null;
  const rowStyle = { height: tier.row };

  function showTip(event, label) {
    if (!compact) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setTip({ label, top: rect.top + rect.height / 2, left: rect.right + 14 });
  }
  const hideTip = () => setTip(null);
  const tipProps = (label) => ({ onMouseEnter: (e) => showTip(e, label), onMouseLeave: hideTip, onFocus: (e) => showTip(e, label), onBlur: hideTip });

  function renderItem(item) {
    const label = t(item.labelKey);
    const Icon = navIcon(item.key);
    const badge = badges[item.key] ?? 0;
    if (!item.implemented || !item.to) {
      // Upcoming module: readable (60 % opacity, never lower), "Soon" chip, not clickable.
      const soon = t('nav.soon');
      const tipText = t('nav.soonTooltip');
      return (
        <div
          key={item.key}
          role="link"
          aria-disabled="true"
          aria-label={`${label} · ${soon}`}
          title={tipText}
          onMouseEnter={(e) => showTip(e, `${label} · ${tipText}`)}
          onMouseLeave={hideTip}
          style={rowStyle}
          className={compact ? 'relative flex w-[52px] shrink-0 cursor-not-allowed items-center justify-center text-white opacity-60' : 'flex shrink-0 cursor-not-allowed items-center gap-3 rounded-full px-3.5 font-medium text-white opacity-60'}
        >
          <Icon size={tier.icon} strokeWidth={2} aria-hidden="true" className="shrink-0" />
          {compact ? (
            <span aria-hidden="true" className="absolute -right-1 top-0 rounded-full bg-white px-1 text-[9px] font-bold uppercase leading-[14px] text-[#1A1414]">{soon}</span>
          ) : (
            <>
              <span className="min-w-0 flex-1 truncate" style={{ fontSize: tier.font }} aria-hidden="true">{label}</span>
              <span aria-hidden="true" className="rounded-full border border-white/70 px-2 text-[11px] font-semibold leading-[18px]">{soon}</span>
            </>
          )}
        </div>
      );
    }
    const active = item.key === activeKey;
    const a11yLabel = badge ? t('shell.badgeLabel', { label, count: badge }) : label;
    return (
      <Link
        key={item.key}
        to={item.to}
        onClick={() => onNavigate?.()}
        aria-current={active ? 'page' : undefined}
        aria-label={compact || badge ? a11yLabel : undefined}
        {...tipProps(label)}
        style={rowStyle}
        className={[
          'group relative flex shrink-0 items-center rounded-full transition-colors',
          compact ? 'w-[52px] justify-center' : 'gap-3 px-3.5 font-medium',
          // Active: fixed #1A1414 on the row's own white fill — independent of theme variables.
          active ? (compact ? 'text-[#1A1414]' : 'bg-white text-[#1A1414] shadow-knob') : 'text-white hover:bg-white/15',
        ].join(' ')}
      >
        {active && compact ? (
          // Dock: a white circle behind the icon. Plain element, no shared-layout
          // animation, so it can never paint over (or desync from) the icon.
          <span
            aria-hidden="true"
            className="absolute z-0 rounded-full bg-white shadow-knob"
            style={{ width: tier.row, height: tier.row, left: `calc(50% - ${tier.row / 2}px)`, top: 0 }}
          />
        ) : null}
        <Icon size={tier.icon} strokeWidth={active ? 2.3 : 2} className="relative z-[1] shrink-0" aria-hidden="true" />
        {compact ? (
          badge ? <CountBadge count={badge} className="absolute -right-0.5 -top-0.5 z-[2]" /> : null
        ) : (
          <>
            <span className="relative z-[1] min-w-0 flex-1 truncate" style={{ fontSize: tier.font }}>{label}</span>
            {badge ? <CountBadge count={badge} className="relative z-[1] !ring-0" /> : null}
          </>
        )}
      </Link>
    );
  }

  const customizeLabel = `${t('shell.customizeSidebar')} · ${t('shell.hiddenCount', { count: notShown })}`;
  const customizeRow = cut > 0 ? (
    <button
      type="button"
      onClick={openCustomize}
      aria-label={customizeLabel}
      {...tipProps(customizeLabel)}
      style={rowStyle}
      className={compact
        ? 'relative flex w-[52px] shrink-0 items-center justify-center rounded-full text-white hover:bg-white/15'
        : 'flex w-full shrink-0 items-center gap-3 rounded-full px-3.5 text-left font-medium text-white hover:bg-white/15'}
    >
      <SlidersHorizontal size={tier.icon} aria-hidden="true" className="shrink-0" />
      {compact ? (
        <span aria-hidden="true" className="absolute -right-1 -top-1 rounded-full bg-white px-1.5 text-[11px] font-bold leading-[18px] text-ink">+{notShown}</span>
      ) : (
        <>
          <span className="min-w-0 flex-1 truncate" style={{ fontSize: tier.font }}>{t('shell.customizeSidebar')}</span>
          <span className="shrink-0 rounded-full bg-white px-2 text-[12px] font-bold leading-[20px] text-ink">{t('shell.hiddenCount', { count: notShown })}</span>
        </>
      )}
    </button>
  ) : null;

  const separator = (key) => (
    <span key={key} aria-hidden="true" className={compact ? 'block h-px w-7 shrink-0 bg-white/35' : 'mx-3.5 block h-px shrink-0 bg-white/30'} style={{ marginTop: (tier.sep - 1) / 2, marginBottom: (tier.sep - 1) / 2 }} />
  );

  return (
    <nav
      ref={navRef}
      aria-label={t('layout.menu')}
      data-density={tier.name}
      data-shown={shownCount}
      data-cut={cut}
      className={[
        'flex min-h-0 flex-1 flex-col overflow-visible',
        compact ? 'items-center' : '',
        // Leftover height spread evenly between groups (packed when truncating).
        cut > 0 ? 'justify-start' : 'justify-evenly',
        className,
      ].join(' ')}
    >
      {groups.map(({ group, items: groupItems }, gi) => (
        <div key={group} role="group" aria-label={t(`shell.groups.${group}`)} className={['flex shrink-0 flex-col', compact ? 'items-center' : ''].join(' ')}>
          {!compact && tier.label ? (
            <p className="group-label flex shrink-0 items-end px-3.5 pb-1.5 text-white" style={{ height: tier.label, fontSize: tier.labelFont }}>
              {t(`shell.groups.${group}`)}
            </p>
          ) : gi > 0 ? separator(`sep-${group}`) : null}
          {groupItems.map((item) => renderItem(item))}
        </div>
      ))}
      {customizeRow ? (
        <div className={['flex shrink-0 flex-col', compact ? 'items-center' : 'w-full'].join(' ')}>
          {groups.length ? separator('sep-customize') : null}
          {customizeRow}
        </div>
      ) : null}
      <Tooltip tip={tip} />
    </nav>
  );
}

export default RoleNavigation;
