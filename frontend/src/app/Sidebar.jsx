/**
 * Rose-mauve glass sidebar, fixed beside the canvas (md+). Never scrolls, never
 * folds groups, no "More" menu — RoleNavigation picks a density tier that fits.
 * - Dock (76 px, default): chevron · AI orb (opens search, Ctrl K) · nav ·
 *   bell · avatar (account menu).
 * - Open (300 px, ≥1280 px only): logo, search pill (⌘K), grouped nav,
 *   notifications, account row with the "…" menu.
 * Toggle: chevron button or the "[" key (handled in AppLayout).
 */
import { useRef, useState, useMemo } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Bell, ChevronLeft, ChevronRight, Ellipsis } from 'lucide-react';
import { useAuth } from '../auth/useAuth.js';
import { usePreferences } from '../theme/PreferencesProvider.jsx';
import { RoleNavigation } from './RoleNavigation.jsx';
import { NotificationsPopover } from './NotificationsPopover.jsx';
import { UserMenu } from './UserMenu.jsx';
import { useShell } from './ShellContext.js';
import { Logo, LogoMark } from '../components/brand/LogoMark.jsx';
import { AiOrb, Avatar, CountBadge, KeyChip } from '../components/glass/Glass.jsx';
import { TypingHint } from '../components/glass/TypingHint.jsx';

const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform ?? '');
export const SIDEBAR_WIDTH = Object.freeze({ dock: 76, open: 300 });

export function Sidebar({ canExpand, badges }) {
  const { t } = useTranslation();
  const searchHints = useMemo(() => [t('shell.searchHints.order'), t('shell.searchHints.batch'), t('shell.searchHints.customer'), t('shell.searchHints.page')], [t]);
  const { user, role } = useAuth();
  const { sidebar, toggleSidebar } = usePreferences();
  const { openPalette, notifications } = useShell();
  const open = canExpand && sidebar === 'open';
  const bellRef = useRef(null);
  const userRef = useRef(null);
  const [panel, setPanel] = useState(null); // 'notifications' | 'user' | null
  const close = () => setPanel(null);
  const toggle = (name) => setPanel((p) => (p === name ? null : name));
  const bellLabel = notifications.unreadCount ? t('shell.badgeLabel', { label: t('shell.notifications'), count: notifications.unreadCount }) : t('shell.notifications');

  return (
    <motion.aside
      aria-label={t('shell.sidebar')}
      data-sidebar={open ? 'open' : 'dock'}
      initial={false}
      animate={{ width: open ? SIDEBAR_WIDTH.open : SIDEBAR_WIDTH.dock, borderRadius: open ? 36 : 999 }}
      transition={{ type: 'spring', stiffness: 320, damping: 34 }}
      className={['glass-dock fixed bottom-[18px] left-[18px] top-[18px] z-20 hidden flex-col overflow-visible text-white md:flex', open ? 'is-open' : ''].join(' ')}
    >
      {open ? (
        <>
          <div className="shrink-0 px-4 pb-2 pt-4">
            <div className="flex items-center gap-3 px-1">
              <Logo size={44} tone="light" subtitle={t('shell.workspaceSubtitle')} />
            </div>
            <button type="button" onClick={openPalette} aria-label={t('shell.searchPlaceholder')} className="mt-3 flex h-11 w-full items-center gap-2.5 rounded-full bg-white pl-2 pr-2 text-left text-sm font-medium text-[#5B4A48] shadow-knob hover:bg-white">
              <AiOrb size={30} />
              <TypingHint phrases={searchHints} className="min-w-0 flex-1" />
              <KeyChip>{isMac ? '⌘K' : 'Ctrl K'}</KeyChip>
            </button>
          </div>
          <button type="button" onClick={toggleSidebar} className="icon-btn absolute -right-5 top-6 z-30 !h-10 !w-10 !bg-white" aria-label={t('shell.collapseSidebar')} title={`${t('shell.collapseSidebar')} ( [ )`}>
            <ChevronLeft size={20} aria-hidden="true" />
          </button>
          <RoleNavigation badges={badges} layoutGroup="nav-open" className="px-3 pb-1" />
          <div className="shrink-0 px-3 pb-3 pt-1">
            {notifications.enabled ? (
              <button ref={bellRef} type="button" onClick={() => toggle('notifications')} aria-expanded={panel === 'notifications'} aria-label={bellLabel} className="flex h-10 w-full items-center gap-3 rounded-full px-3.5 text-[15px] font-medium text-white hover:bg-white/15">
                <Bell size={20} aria-hidden="true" />
                <span className="flex-1 text-left">{t('shell.notifications')}</span>
                <CountBadge count={notifications.unreadCount} className="!ring-0" />
              </button>
            ) : null}
            <div className="my-2 h-px bg-white/35" />
            <div className="flex items-center gap-3 px-1.5">
              <Avatar name={user?.name} size={40} online />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[15px] font-semibold text-white">{user?.name}</p>
                <p className="truncate text-[13px] text-white/80">{user?.email || t(`roles.${role}`, { defaultValue: role ?? '' })}</p>
              </div>
              <button ref={userRef} type="button" onClick={() => toggle('user')} aria-expanded={panel === 'user'} className="flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/15" aria-label={t('layout.account')}>
                <Ellipsis size={20} aria-hidden="true" />
              </button>
            </div>
          </div>
        </>
      ) : (
        <>
          <div className="flex shrink-0 flex-col items-center gap-2 pb-1.5 pt-3">
            {canExpand ? (
              <button type="button" onClick={toggleSidebar} className="icon-btn !h-10 !w-10 !bg-white" aria-label={t('shell.expandSidebar')} title={`${t('shell.expandSidebar')} ( [ )`}>
                <ChevronRight size={20} aria-hidden="true" />
              </button>
            ) : (
              <LogoMark size={36} decorative />
            )}
            <button
              type="button"
              onClick={openPalette}
              className="rounded-full transition-transform hover:scale-105"
              aria-label={t('shell.openPalette')}
              title={`${t('shell.openPalette')} (${isMac ? '⌘K' : 'Ctrl K'})`}
            >
              <AiOrb size={44} />
            </button>
            <span aria-hidden="true" className="h-px w-7 bg-white/35" />
          </div>
          <RoleNavigation compact badges={badges} layoutGroup="nav-dock" />
          <div className="flex shrink-0 flex-col items-center gap-1.5 pb-3 pt-1.5">
            <span aria-hidden="true" className="mb-0.5 h-px w-7 bg-white/35" />
            {notifications.enabled ? (
              <button ref={bellRef} type="button" onClick={() => toggle('notifications')} aria-expanded={panel === 'notifications'} aria-label={bellLabel} className="relative flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/15">
                <Bell size={20} aria-hidden="true" />
                <CountBadge count={notifications.unreadCount} className="absolute right-0 top-0" />
              </button>
            ) : null}
            <button ref={userRef} type="button" onClick={() => toggle('user')} aria-expanded={panel === 'user'} aria-label={t('layout.account')} className="rounded-full">
              <Avatar name={user?.name} size={40} online />
            </button>
          </div>
        </>
      )}

      <NotificationsPopover open={panel === 'notifications'} onClose={close} anchorRef={bellRef} />
      <UserMenu open={panel === 'user'} onClose={close} anchorRef={userRef} />
    </motion.aside>
  );
}

export default Sidebar;
