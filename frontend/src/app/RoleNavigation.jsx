/**
 * `RoleNavigation`. Renders only the current role's relevant options. Upcoming
 * modules are disabled + labelled; no fake screens. Server remains authority.
 */
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/useAuth.js';
import { navForRole } from './navConfig.js';

/**
 * Simple icon glyph per item (icon + text, per blueprint a11y).
 * @param {string} key
 */
function NavIcon({ name }) {
  const glyphs = {
    home: '⌂',
    dashboard: '▦',
    orders: '▤',
    customers: '☺',
    products: '▥',
    inventory: '▣',
    procurement: '▧',
    purchaseOrders: '▧',
    suppliers: '⚑',
    batches: '▨',
    artisans: '☙',
    attendance: '✓',
    verification: '✔',
    quality: '✦',
    wages: '₹',
    payments: '₹',
    reports: '▦',
    aiInsights: '✧',
    users: '☺',
    myWork: '✓',
    myAttendance: '✓',
    myWages: '₹',
  };
  return (
    <span aria-hidden="true" className="inline-block w-5 text-center text-slate-500">
      {glyphs[name] ?? '•'}
    </span>
  );
}

/** @param {{onNavigate?: () => void}} props */
export function RoleNavigation({ onNavigate }) {
  const { t } = useTranslation();
  const { role } = useAuth();
  const location = useLocation();
  const items = navForRole(role);

  return (
    <nav aria-label={t('layout.menu')} className="flex flex-col gap-1">
      {items.map((item) => {
        const label = t(item.labelKey);
        if (item.implemented && item.to) {
          const active = location.pathname === item.to;
          return (
            <Link
              key={item.key}
              to={item.to}
              onClick={onNavigate}
              className={[
                'flex min-h-tap items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium',
                active ? 'bg-brand-100 text-brand-700' : 'text-slate-700 hover:bg-slate-100',
              ].join(' ')}
              aria-current={active ? 'page' : undefined}
            >
              <NavIcon name={item.key} />
              <span>{label}</span>
            </Link>
          );
        }
        return (
          <div
            key={item.key}
            className="flex min-h-tap items-center gap-2 rounded-lg px-3 py-2 text-sm text-slate-400"
            aria-disabled="true"
            title={t('common.upcoming')}
          >
            <NavIcon name={item.key} />
            <span className="flex-1">{label}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {t('common.upcoming')}
            </span>
          </div>
        );
      })}
    </nav>
  );
}

export default RoleNavigation;
