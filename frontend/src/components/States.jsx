/** Shared loading / empty / error states. No silent failures. */
import { useTranslation } from 'react-i18next';
import { Button } from './Button.jsx';

export function LoadingState({ message }) { const { t } = useTranslation(); return <div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-600" role="status">{message ?? t('common.loading')}</div>; }
export function EmptyState({ title, message, action }) { const { t } = useTranslation(); return <div className="rounded-xl border border-dashed border-slate-300 bg-white p-8 text-center"><p className="font-medium text-slate-800">{title ?? t('m2.empty')}</p><p className="mt-1 text-sm text-slate-500">{message ?? t('m2.emptyBody')}</p>{action ? <div className="mt-4">{action}</div> : null}</div>; }
export function ErrorState({ message, onRetry }) { const { t } = useTranslation(); return <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700" role="alert"><p>{message ?? t('common.errorGeneric')}</p>{onRetry ? <Button className="mt-3" variant="secondary" onClick={onRetry}>{t('common.retry')}</Button> : null}</div>; }
