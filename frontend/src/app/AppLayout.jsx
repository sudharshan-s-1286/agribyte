/**
 * `AppLayout`. The single floating glass canvas: rose-glass sidebar (dock /
 * open, fixed beside the canvas) on md+, bottom dock on mobile, scrolling content area, command
 * palette (Ctrl/⌘ K), notifications, "[" sidebar shortcut, intro replay.
 * Role navigation and route guards are unchanged (server remains authority).
 */
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { useAuth } from '../auth/useAuth.js';
import { getDashboardSummary } from '../api/dashboard.js';
import { usePreferences } from '../theme/PreferencesProvider.jsx';
import { isTypingTarget, useBreakpoint } from '../lib/hooks.js';
import { SIDEBAR_WIDTH, Sidebar } from './Sidebar.jsx';
import { MobileDock } from './MobileDock.jsx';
import { CommandPalette } from './CommandPalette.jsx';
import { CustomizeSidebar } from './CustomizeSidebar.jsx';
import { WeavingScreen } from './LoginTransition.jsx';
import { ShellContext, pushRecent } from './ShellContext.js';
import { useNotifications } from './useNotifications.js';
import { isNavActive, navForRole } from './navConfig.js';
import { LoadingState } from '../components/States.jsx';

export function AppLayout() {
  const { t } = useTranslation();
  const { role, user } = useAuth();
  const location = useLocation();
  const { isMobile, isDesktop } = useBreakpoint();
  const { sidebar, toggleSidebar, introNonce, motionReduced } = usePreferences();
  const sidebarWidth = isDesktop && sidebar === 'open' ? SIDEBAR_WIDTH.open : SIDEBAR_WIDTH.dock;
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const notifications = useNotifications();

  // Badge counts from the real, role-filtered dashboard summary (cached 30 s).
  const summary = useQuery({ queryKey: ['dashboard', 'summary'], queryFn: getDashboardSummary, enabled: Boolean(role), staleTime: 30_000 });
  const badges = useMemo(() => {
    const out = {};
    if (typeof summary.data?.lowStockCount === 'number' && summary.data.lowStockCount > 0) out.inventory = summary.data.lowStockCount;
    return out;
  }, [summary.data]);

  const openPalette = useCallback(() => setPaletteOpen(true), []);

  // Global shortcuts: Ctrl/⌘ K → palette; "[" → sidebar Open/Dock.
  useEffect(() => {
    const onKey = (event) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setPaletteOpen((o) => !o);
        return;
      }
      if (event.key === '[' && !event.metaKey && !event.ctrlKey && !event.altKey && !isTypingTarget(event.target) && isDesktop) {
        event.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [toggleSidebar, isDesktop]);

  // Track recently visited nav destinations for the palette's RECENT section.
  useEffect(() => {
    const item = navForRole(role).find((i) => i.implemented && isNavActive(i, location));
    if (item) pushRecent(item.key);
  }, [location, role]);

  // Replay intro from Settings. Only a new press counts, so a layout remount
  // (log out, log in) does not replay an old one.
  const seenIntro = useRef(introNonce);
  const endReplay = useCallback(() => setReplaying(false), []);
  useEffect(() => {
    if (introNonce === seenIntro.current) return;
    seenIntro.current = introNonce;
    if (!motionReduced) setReplaying(true);
  }, [introNonce, motionReduced]);

  const shell = useMemo(() => ({ openPalette, notifications }), [openPalette, notifications]);

  return (
    <ShellContext.Provider value={shell}>
      <a href="#main" className="sr-only z-[200] rounded-full bg-ink px-4 py-2 text-white focus:not-sr-only focus:fixed focus:left-4 focus:top-4">
        {t('shell.skipToContent')}
      </a>
      {isMobile ? null : <Sidebar canExpand={isDesktop} badges={badges} />}
      <div className="ab-canvas" style={isMobile ? undefined : { '--canvas-left': `calc(var(--shell-gap) + ${sidebarWidth}px + 2px)` }}>
        <div className="ab-canvas__glass" aria-hidden="true" />
        <main id="main" tabIndex={-1} className="ab-content scroll-soft relative z-[1] min-w-0 flex-1 overflow-y-auto overflow-x-hidden px-5 pb-28 pt-8 outline-none md:px-10 md:pb-12 md:pt-12">
          <motion.div key={location.pathname} className="ab-page" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}>
            <Suspense fallback={<LoadingState />}>
              <Outlet />
            </Suspense>
          </motion.div>
        </main>
        {isMobile ? <MobileDock badges={badges} /> : null}
      </div>
      <CommandPalette open={paletteOpen} onClose={() => setPaletteOpen(false)} />
      <CustomizeSidebar />
      <AnimatePresence>{replaying ? <WeavingScreen key="replay" name={user?.name} onDone={endReplay} /> : null}</AnimatePresence>
    </ShellContext.Provider>
  );
}

export default AppLayout;
