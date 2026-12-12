/**
 * Mobile (<768 px): bottom glass dock with up to 4 primary items + "More",
 * which opens a full-height sheet with the complete role navigation,
 * search, notifications and account actions.
 */
import { useRef, useState, useMemo } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { AnimatePresence, motion } from 'framer-motion';
import { Bell, LayoutGrid, LogOut, X } from 'lucide-react';
import { useAuth } from '../auth/useAuth.js';
import { isNavActive, navForRole } from './navConfig.js';
import { navIcon } from './navIcons.js';
import { RoleNavigation } from './RoleNavigation.jsx';
import { NotificationsPopover } from './NotificationsPopover.jsx';
import { useShell } from './ShellContext.js';
import { useLanguageSwitch } from './UserMenu.jsx';
import { AiOrb, Avatar, CountBadge } from '../components/glass/Glass.jsx';
import { TypingHint } from '../components/glass/TypingHint.jsx';

export function MobileDock({ badges }) {
  const { t } = useTranslation();
  const searchHints = useMemo(() => [t('shell.searchHints.order'), t('shell.searchHints.batch'), t('shell.searchHints.customer'), t('shell.searchHints.page')], [t]);
  const { role, user, logout } = useAuth();
  const location = useLocation();
  const { openPalette, notifications } = useShell();
  const { current, setLanguage } = useLanguageSwitch();
  const [sheet, setSheet] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const bellRef = useRef(null);
  const primary = navForRole(role).filter((i) => i.implemented && i.to && i.key !== 'settings').slice(0, 4);

  return (
    <>
      <nav aria-label={t('shell.primaryNav')} className="glass-dock absolute inset-x-3 bottom-3 z-30 flex items-center justify-around rounded-full px-2 py-1.5 md:hidden">
        {primary.map((item) => {
          const Icon = navIcon(item.key);
          const active = isNavActive(item, location);
          const badge = badges[item.key] ?? 0;
          const label = t(item.labelKey);
          return (
            <Link key={item.key} to={item.to} aria-current={active ? 'page' : undefined} aria-label={badge ? t('shell.badgeLabel', { label, count: badge }) : label} className={['relative flex h-12 w-12 items-center justify-center rounded-full', active ? 'bg-white text-[#1A1414] shadow-knob' : 'text-white'].join(' ')}>
              <Icon size={20} className="relative" aria-hidden="true" />
              <CountBadge count={badge} className="absolute -right-0.5 -top-0.5" />
            </Link>
          );
        })}
        <button type="button" onClick={() => setSheet(true)} aria-label={t('shell.more')} aria-expanded={sheet} className="relative flex h-12 w-12 items-center justify-center rounded-full text-white">
          <LayoutGrid size={20} aria-hidden="true" />
          <CountBadge count={notifications.unreadCount} className="absolute -right-0.5 -top-0.5" />
        </button>
      </nav>

      <AnimatePresence>
        {sheet ? (
          <motion.div className="fixed inset-0 z-[70] md:hidden" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
            <button type="button" className="absolute inset-0 bg-[rgba(30,15,15,.25)] backdrop-blur-[4px]" aria-label={t('layout.closeMenu')} onClick={() => setSheet(false)} />
            <motion.div
              role="dialog"
              aria-modal="true"
              aria-label={t('shell.more')}
              className="glass-dock is-open absolute inset-2 flex flex-col overflow-hidden rounded-[28px] text-white"
              initial={{ y: 40, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={{ y: 40, opacity: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 36 }}
            >
              <div className="flex items-center gap-3 px-5 pb-2 pt-5">
                <Avatar name={user?.name} size={40} online />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-semibold text-white">{user?.name}</p>
                  <p className="truncate text-xs text-white/80">{t(`roles.${role}`, { defaultValue: role ?? '' })}</p>
                </div>
                <button type="button" className="icon-btn" onClick={() => setSheet(false)} aria-label={t('layout.closeMenu')}><X size={18} aria-hidden="true" /></button>
              </div>
              <div className="flex gap-2 px-4 pb-3">
                <button type="button" onClick={() => { setSheet(false); openPalette(); }} aria-label={t('shell.searchPlaceholder')} className="flex min-h-[44px] flex-1 items-center gap-2.5 rounded-full bg-white pl-2 pr-3 text-left text-sm font-medium text-[#5B4A48] shadow-knob">
                  <AiOrb size={26} />
                  <TypingHint phrases={searchHints} className="min-w-0 flex-1" />
                </button>
                {notifications.enabled ? (
                  <button ref={bellRef} type="button" onClick={() => setNotifOpen((o) => !o)} className="icon-btn relative" aria-label={t('shell.notifications')}>
                    <Bell size={18} aria-hidden="true" />
                    <CountBadge count={notifications.unreadCount} className="absolute -right-0.5 -top-0.5" />
                  </button>
                ) : null}
              </div>
              <div className="flex min-h-0 flex-1 flex-col px-3">
                <RoleNavigation onNavigate={() => setSheet(false)} badges={badges} layoutGroup="nav-sheet" fit={false} />
              </div>
              <div className="flex items-center justify-between gap-2 border-t border-white/30 px-4 py-3">
                <span className="glass-inset inline-flex gap-0.5 !rounded-full p-1" role="group" aria-label={t('app.language')}>
                  {[['en', 'EN'], ['ta', 'தமிழ்']].map(([code, label]) => (
                    <button key={code} type="button" aria-pressed={current === code} onClick={() => setLanguage(code)} className={['min-h-[36px] rounded-full px-3 text-xs font-semibold', current === code ? 'bg-[#161212] text-white' : 'text-ink'].join(' ')}>{label}</button>
                  ))}
                </span>
                <button type="button" onClick={logout} className="btn-pill btn-glass btn-sm"><LogOut size={15} aria-hidden="true" />{t('common.logout')}</button>
              </div>
            </motion.div>
          </motion.div>
        ) : null}
      </AnimatePresence>
      <NotificationsPopover open={notifOpen} onClose={() => setNotifOpen(false)} anchorRef={bellRef} />
    </>
  );
}

export default MobileDock;
