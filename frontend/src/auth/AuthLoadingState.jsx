/** Full-area loading state for auth rehydration / session checks. */
import { useTranslation } from 'react-i18next';

export function AuthLoadingState({ message }) {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4" role="status" aria-live="polite">
      <div className="flex flex-col items-center gap-3 text-center">
        <span className="h-10 w-10 animate-spin rounded-full border-4 border-brand-100 border-t-brand-600" aria-hidden="true" />
        <p className="text-base text-slate-600">{message ?? t('auth.loadingState')}</p>
      </div>
    </div>
  );
}

export default AuthLoadingState;
