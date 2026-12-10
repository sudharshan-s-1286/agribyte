/** AI inventory recommendation panel (M4). Rule-based with Node fallback. */
import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { inventoryRecommendation } from '../api/ai.js';
import { apiErrorMessage } from '../api/client.js';
import { useAuth } from '../auth/useAuth.js';
import { Button } from './Button.jsx';
import { PageHeader } from './PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from './States.jsx';
import { StatusBadge } from './StatusBadge.jsx';
import { formatQty } from '../lib/format.js';

const STATUS_STYLE = { SHORTAGE: 'text-red-700 bg-red-50 border-red-200', BELOW_REORDER: 'text-amber-700 bg-amber-50 border-amber-200', OK: 'text-green-700 bg-green-50 border-green-200' };

export function AiRecommendationPanel({ orderId, onClose }) {
  const { t } = useTranslation(); const { role } = useAuth();
  const canView = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const query = useQuery({ queryKey: ['ai', 'recommendation', orderId], queryFn: () => inventoryRecommendation(orderId), enabled: !!orderId });
  const mutation = useMutation({ mutationFn: () => inventoryRecommendation(orderId) });

  if (!canView) return <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">{t('m4.ai.noAccess')}</div>;

  return <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex justify-between items-center mb-3"><PageHeader title={t('m4.ai.title')} subtitle={t('m4.ai.subtitle')} />{onClose ? <Button variant="secondary" size="sm" onClick={onClose}>{t('common.cancel')}</Button> : null}</div>
    {query.isLoading ? <LoadingState /> : query.isError ? <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} /> : query.data ? <div><div className="mb-3 flex flex-wrap items-center gap-2 text-xs"><span className={['rounded-full px-2 py-1', STATUS_STYLE[query.data.source === 'node-fallback' ? 'BELOW_REORDER' : 'OK']].join(' ')}>{query.data.source === 'node-fallback' ? t('m4.ai.nodeFallback') : t('m4.ai.aiService')}</span>{query.data.parityMismatch && <span className="rounded-full bg-amber-50 text-amber-700 px-2 py-1">{t('m4.ai.parityMismatch')}</span>}{query.data.fallbackReason && <span className="rounded-full bg-slate-100 text-slate-700 px-2 py-1">{t('m4.ai.fallbackReason', { reason: query.data.fallbackReason })}</span>}</div><div className="overflow-x-auto"><table className="w-full text-sm"><thead className="text-left text-xs uppercase text-slate-500"><tr><th className="py-2">{t('m4.ai.material')}</th><th>{t('m4.ai.required')}</th><th>{t('m4.ai.available')}</th><th>{t('m4.ai.shortage')}</th><th>{t('m4.ai.projected')}</th><th>{t('m4.ai.recommended')}</th><th>{t('m2.fields.status')}</th></tr></thead><tbody>{(query.data.items ?? []).map((item) => <tr key={item.materialId} className={['border-t border-slate-100', STATUS_STYLE[item.status]].join(' ')}><td className="py-2 font-medium">{item.code}{item.name ? <span className="block text-xs text-slate-500">{item.name}</span> : null}</td><td className="py-2">{formatQty(item.requiredQty)}</td><td className="py-2">{formatQty(item.available)}</td><td className="py-2">{formatQty(item.shortage)}</td><td className="py-2">{formatQty(item.projectedAfter)}</td><td className="py-2">{formatQty(item.recommendedQty)}</td><td className="py-2"><StatusBadge status={item.status} /></td></tr>)}</tbody></table></div></div> : <EmptyState title={t('m4.ai.noData')} />}
  </div>;
}
export default AiRecommendationPanel;
