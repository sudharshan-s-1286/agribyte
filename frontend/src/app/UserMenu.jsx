/** "…" account menu: Profile, Settings, Customize sidebar, Language (EN/தமிழ்), Logout. */
import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Languages, LogOut, Settings, SlidersHorizontal, User } from 'lucide-react';
import { Popover } from './Popover.jsx';
import { useAuth } from '../auth/useAuth.js';
import { changeAppLanguage } from '../i18n/index.js';
import { Avatar } from '../components/glass/Glass.jsx';
import { setCustomizeOpen } from './sidebarLayout.js';

export function useLanguageSwitch() {
  const { i18n } = useTranslation();
  const { updateLanguage } = useAuth();
  const current = i18n.language?.startsWith('ta') ? 'ta' : 'en';
  /** @param {'en'|'ta'} language */
  async function setLanguage(language) {
    try {
      await updateLanguage(language); // persists per user + local
    } catch {
      await changeAppLanguage(language); // offline / server error: still toggle locally
    }
  }
  return { current, setLanguage };
}

export function UserMenu({ open, onClose, anchorRef }) {
  const { t } = useTranslation();
  const { user, role, logout } = useAuth();
  const { current, setLanguage } = useLanguageSwitch();
  const row = 'flex min-h-[44px] w-full items-center gap-3 rounded-full px-3 text-[15px] font-medium text-ink hover:bg-white/70';

  return (
    <Popover open={open} onClose={onClose} anchorRef={anchorRef} width={300} label={t('layout.account')}>
      <div className="flex items-center gap-3 px-4 pb-3 pt-4">
        <Avatar name={user?.name} size={44} online />
        <div className="min-w-0">
          <p className="truncate font-semibold text-ink">{user?.name}</p>
          <p className="truncate text-xs text-ink-muted">{user?.email ?? user?.phone ?? t(`roles.${role}`, { defaultValue: role ?? '' })}</p>
        </div>
      </div>
      <div className="border-t border-black/[.06] p-2">
        <Link to="/settings#profile" onClick={onClose} className={row}><User size={17} aria-hidden="true" />{t('shell.profile')}</Link>
        <Link to="/settings" onClick={onClose} className={row}><Settings size={17} aria-hidden="true" />{t('nav.settings')}</Link>
        <button type="button" onClick={() => { onClose(); setCustomizeOpen(true); }} className={row}><SlidersHorizontal size={17} aria-hidden="true" />{t('shell.customizeSidebar')}</button>
        <div className={`${row} justify-between hover:bg-transparent`}>
          <span className="flex items-center gap-3"><Languages size={17} aria-hidden="true" />{t('app.language')}</span>
          <span className="glass-inset inline-flex gap-0.5 p-0.5" role="group" aria-label={t('app.language')}>
            {[['en', 'EN'], ['ta', 'தமிழ்']].map(([code, label]) => (
              <button key={code} type="button" aria-pressed={current === code} onClick={() => setLanguage(code)} className={['min-h-[30px] rounded-full px-2.5 text-xs font-semibold', current === code ? 'bg-ink text-white' : 'text-ink-2'].join(' ')}>
                {label}
              </button>
            ))}
          </span>
        </div>
        <div className="my-1 h-px bg-black/[.06]" />
        <button type="button" onClick={() => { onClose(); logout(); }} className={`${row} text-[#8C2F2B]`}><LogOut size={17} aria-hidden="true" />{t('common.logout')}</button>
      </div>
    </Popover>
  );
}

export default UserMenu;
