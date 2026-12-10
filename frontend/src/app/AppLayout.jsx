/**
 * `AppLayout`. Responsive shell: sidebar on desktop, top bar + mobile menu,
 * role navigation, header (language toggle, logout), outlet. Mobile-first,
 * tap targets ≥ 44 px, readable type. No business dashboard.
 */
import { useState } from 'react';
import { Outlet } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/useAuth.js';
import { RoleNavigation } from './RoleNavigation.jsx';
import { ROLE_WELCOME } from './navConfig.js';
import { changeAppLanguage } from '../i18n/index.js';

function LanguageToggle() {
  const { t, i18n } = useTranslation();
  const { updateLanguage } = useAuth();
  const current = i18n.language?.startsWith('ta') ? 'ta' : 'en';

  /** @param {'en'|'ta'} language */
  async function setLanguage(language) {
    try {
      await updateLanguage(language); // persists per user + local
    } catch {
      // offline / server error: still toggle locally for usability
      await changeAppLanguage(language);
    }
  }

  return (
    <label className="flex items-center gap-2 text-sm text-slate-600">
      <span className="sr-only sm:not-sr-only">{t('app.language')}</span>
      <select
        className="min-h-tap rounded-lg border border-slate-300 bg-white px-2 py-1 text-sm"
        value={current}
        onChange={(event) => setLanguage(/** @type {'en'|'ta'} */ (event.target.value))}
        aria-label={t('app.language')}
      >
        <option value="en">{t('common.english')}</option>
        <option value="ta">{t('common.tamil')}</option>
      </select>
    </label>
  );
}

export function AppLayout() {
  const { t } = useTranslation();
  const { user, logout, role } = useAuth();
  const [menuOpen, setMenuOpen] = useState(false);
  const workspace = (role && ROLE_WELCOME[role]?.workspace) ?? 'Workspace';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Header */}
      <header className="sticky top-0 z-30 flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-4 py-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            className="min-h-tap min-w-tap rounded-lg border border-slate-300 px-3 py-1 text-sm md:hidden"
            onClick={() => setMenuOpen((open) => !open)}
            aria-label={menuOpen ? t('layout.closeMenu') : t('layout.menu')}
            aria-expanded={menuOpen}
          >
            ☰
          </button>
          <div>
            <p className="text-base font-semibold leading-tight">{t('app.name')}</p>
            <p className="text-xs text-slate-500 leading-tight">{workspace}</p>
          </div>
        </div>
        <div className="flex items-center gap-3">
          <LanguageToggle />
          <span className="hidden max-w-[12rem] truncate text-sm text-slate-600 sm:inline" title={user?.name}>
            {user?.name}
          </span>
          <button
            type="button"
            onClick={logout}
            className="min-h-tap rounded-lg border border-slate-300 px-3 py-1 text-sm font-medium hover:bg-slate-100"
          >
            {t('common.logout')}
          </button>
        </div>
      </header>

      <div className="mx-auto flex max-w-7xl">
        {/* Desktop sidebar */}
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white p-3 md:block">
          <RoleNavigation />
        </aside>

        {/* Mobile menu */}
        {menuOpen ? (
          <div className="fixed inset-0 z-20 md:hidden" role="dialog" aria-modal="true">
            <button
              type="button"
              className="absolute inset-0 bg-black/30"
              aria-label={t('layout.closeMenu')}
              onClick={() => setMenuOpen(false)}
            />
            <aside className="absolute left-0 top-0 h-full w-72 overflow-y-auto bg-white p-3 shadow-lg">
              <RoleNavigation onNavigate={() => setMenuOpen(false)} />
            </aside>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6">
          <Outlet />
        </main>
      </div>
    </div>
  );
}

export default AppLayout;
