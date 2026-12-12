/**
 * Full-area loading state for auth rehydration / session checks.
 * First load of a browser session → intro splash (unless reduced motion);
 * afterwards a quiet glass loader. Never adds delay: it renders only while
 * the session is genuinely loading.
 */
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Splash } from '../app/Splash.jsx';
import { usePreferences } from '../theme/PreferencesProvider.jsx';

const INTRO_KEY = 'agribyte.introSeen';

function claimIntro() {
  try {
    if (sessionStorage.getItem(INTRO_KEY)) return false;
    sessionStorage.setItem(INTRO_KEY, '1');
    return true;
  } catch {
    return false;
  }
}

export function AuthLoadingState({ message }) {
  const { t } = useTranslation();
  const { motionReduced } = usePreferences();
  const [showIntro] = useState(() => !motionReduced && claimIntro());

  if (showIntro) return <Splash message={message ?? t('auth.loadingState')} />;

  return (
    <div className="flex min-h-[60vh] items-center justify-center px-4" role="status" aria-live="polite">
      <div className="glass-card flex flex-col items-center gap-3 px-8 py-6 text-center">
        <span className="h-9 w-9 animate-spin rounded-full border-[3px] border-accent-100 border-t-accent-700" aria-hidden="true" />
        <p className="text-base text-ink-2">{message ?? t('auth.loadingState')}</p>
      </div>
    </div>
  );
}

export default AuthLoadingState;
