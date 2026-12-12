/** Shared loading / empty / error states as glass surfaces. No silent failures. */
import { useTranslation } from 'react-i18next';
import { Inbox, TriangleAlert } from 'lucide-react';
import { Button } from './Button.jsx';

export function LoadingState({ message }) {
  const { t } = useTranslation();
  return (
    <div className="glass-card p-6" role="status" aria-live="polite">
      <div className="space-y-3" aria-hidden="true">
        <div className="ab-skeleton h-4 w-1/3 rounded-full" />
        <div className="ab-skeleton h-3 w-2/3 rounded-full" />
        <div className="ab-skeleton h-3 w-1/2 rounded-full" />
      </div>
      <p className="mt-4 text-sm text-ink-2">{message ?? t('common.loading')}</p>
    </div>
  );
}

export function EmptyState({ title, message, action, icon: Icon = Inbox }) {
  const { t } = useTranslation();
  return (
    <div className="rounded-[28px] border border-dashed border-black/[.12] bg-white/[.38] p-8 text-center">
      <span className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-full bg-white/80 text-ink-2 shadow-knob" aria-hidden="true">
        <Icon size={20} />
      </span>
      <p className="font-semibold text-ink">{title ?? t('m2.empty')}</p>
      <p className="mx-auto mt-1 max-w-md text-sm text-ink-2">{message ?? t('m2.emptyBody')}</p>
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

export function ErrorState({ message, onRetry }) {
  const { t } = useTranslation();
  return (
    <div className="flex flex-wrap items-start gap-3 rounded-[24px] border border-[#B4443F]/20 bg-[#FDE8E6]/75 p-4 text-sm text-[#8C2F2B]" role="alert">
      <TriangleAlert size={18} className="mt-0.5 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p>{message ?? t('common.errorGeneric')}</p>
        {onRetry ? <Button className="mt-3" variant="secondary" size="sm" onClick={onRetry}>{t('common.retry')}</Button> : null}
      </div>
    </div>
  );
}
