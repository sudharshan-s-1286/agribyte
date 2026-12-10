/** Inventory overview + material ledger (M4 read-only). */
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { listMaterials } from '../../api/materials.js';
import { listMovements } from '../../api/inventory.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

const SORT_FIELDS = ['code', 'name', 'category', 'createdAt', 'updatedAt', 'onHand', 'reserved', 'reorderLevel', 'unitCostPaise', 'status'];

function MovementsTable({ movements, movementsMeta, movementsPage, setMovementsPage, movementsSort, setMovementsSort, t, formatQty }) {
  function handleSort(field) { if (field === movementsSort.slice(1)) setMovementsSort('-' + field); else if (field === movementsSort) setMovementsSort(field); else setMovementsSort('-' + field); }
  return <div className="overflow-x-auto"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('createdAt')}>{t('m4.inventory.date')}</th><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('type')}>{t('m4.inventory.type')}</th><th className="px-4 py-3">{t('m4.inventory.refType')}</th><th className="px-4 py-3">{t('m4.inventory.refId')}</th><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('onHandDelta')}>{t('m4.inventory.onHandDelta')}</th><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('reservedDelta')}>{t('m4.inventory.reservedDelta')}</th><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('onHandAfter')}>{t('m4.inventory.onHandAfter')}</th><th className="px-4 py-3 cursor-pointer hover:bg-slate-100" onClick={() => handleSort('reservedAfter')}>{t('m4.inventory.reservedAfter')}</th><th className="px-4 py-3">{t('m4.inventory.reason')}</th></tr></thead><tbody>{movements.map((m) => <tr key={m.id} className="border-t border-slate-100"><td className="px-4 py-3">{new Date(m.createdAt).toLocaleDateString()}</td><td className="px-4 py-3"><StatusBadge status={m.type} /></td><td className="px-4 py-3">{m.refType}</td><td className="px-4 py-3">{m.refId}</td><td className="px-4 py-3">{formatQty(m.onHandDelta)}</td><td className="px-4 py-3">{formatQty(m.reservedDelta)}</td><td className="px-4 py-3">{formatQty(m.onHandAfter)}</td><td className="px-4 py-3">{formatQty(m.reservedAfter)}</td><td className="px-4 py-3 text-slate-600">{m.reason}</td></tr>)}</tbody></table></div>;
}

function MovementsPagination({ movementsMeta, movementsPage, setMovementsPage, t }) {
  return <div className="flex justify-center gap-2 p-3"><Button variant="secondary" onClick={() => setMovementsPage((p) => Math.max(1, p - 1))} disabled={movementsPage <= 1}>{t('m2.previous')}</Button><span className="flex items-center text-sm text-slate-600">{t('m2.total', { count: movementsMeta.total })}</span><Button variant="secondary" onClick={() => setMovementsPage((p) => p + 1)} disabled={movementsPage * movementsMeta.limit >= movementsMeta.total}>{t('m2.next')}</Button></div>;
}

export function InventoryOverviewPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const canManage = ['ADMIN', 'MANAGER', 'STOREKEEPER'].includes(role);
  const [q, setQ] = useState(''); const [status, setStatus] = useState(''); const [lowStock, setLowStock] = useState(false);
  const [page, setPage] = useState(1); const [movementsPage, setMovementsPage] = useState(1);
  const [selectedMaterial, setSelectedMaterial] = useState(null); const [movementsSort, setMovementsSort] = useState('-createdAt');

  const query = useQuery({ queryKey: ['materials', { q, status, lowStock, page, limit: 50, sort: 'name' }], queryFn: () => listMaterials({ q: q || undefined, status: status || undefined, lowStock: lowStock ? 'true' : undefined, limit: 50, page, sort: 'name' }) });
  const movementsQuery = useQuery({ queryKey: ['movements', selectedMaterial?.id, movementsPage, movementsSort], queryFn: () => listMovements({ materialId: selectedMaterial?.id, page: movementsPage, limit: 20, sort: movementsSort }), enabled: !!selectedMaterial });
  const items = query.data?.items ?? []; const movements = movementsQuery.data?.items ?? [];
  const materialsMeta = query.data?.meta ?? {}; const movementsMeta = movementsQuery.data?.meta ?? {};

  function renderMaterials() {
    if (query.isLoading) return <LoadingState />;
    if (query.isError) return <ErrorState message={apiErrorMessage(query.error)} onRetry={() => query.refetch()} />;
    if (items.length === 0) return <EmptyState title={t('m2.materials.empty')} message={t('m2.materials.emptyBody')} />;
    return <>
      <div className="mb-5 overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500"><tr><th className="px-4 py-3">{t('m2.fields.code')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.fields.unit')}</th><th className="px-4 py-3">{t('m2.materials.onHand')}</th><th className="px-4 py-3">{t('m2.materials.reserved')}</th><th className="px-4 py-3">{t('m2.materials.available')}</th><th className="px-4 py-3">{t('m2.materials.reorder')}</th><th className="px-4 py-3">{t('m2.materials.cost')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th><th className="px-4 py-3">{t('m4.inventory.ledger')}</th></tr></thead><tbody>{items.map((material) => <tr key={material.id} className={selectedMaterial?.id === material.id ? 'bg-brand-50' : material.available < material.reorderLevel ? 'border-t border-red-100 bg-red-50' : 'border-t border-slate-100'}><td className="px-4 py-3 font-medium">{material.code}</td><td className="px-4 py-3">{material.name}</td><td className="px-4 py-3">{material.unit}</td><td className="px-4 py-3">{formatQty(material.onHand)}</td><td className="px-4 py-3">{formatQty(material.reserved)}</td><td className={material.available < material.reorderLevel ? 'px-4 py-3 font-semibold text-red-700' : 'px-4 py-3'}>{formatQty(material.available)}</td><td className="px-4 py-3">{formatQty(material.reorderLevel)}</td><td className="px-4 py-3">{formatPaise(material.unitCostPaise)}</td><td className="px-4 py-3"><StatusBadge status={material.status} /></td><td className="px-4 py-3"><Button variant="secondary" size="sm" onClick={() => { setSelectedMaterial(selectedMaterial?.id === material.id ? null : material); setMovementsPage(1); }}>{t('m4.inventory.viewLedger')}</Button></td></tr>)}</tbody></table></div>
      {materialsMeta.total > (materialsMeta.page ?? 1) * (materialsMeta.limit ?? 50) && <div className="mb-5 flex justify-center gap-2"><Button variant="secondary" onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1}>{t('m2.previous')}</Button><span className="flex items-center text-sm text-slate-600">{t('m2.total', { count: materialsMeta.total })}</span><Button variant="secondary" onClick={() => setPage((p) => p + 1)} disabled={page * (materialsMeta.limit ?? 50) >= (materialsMeta.total ?? 0)}>{t('m2.next')}</Button></div>}
    </>;
  }

  function renderMovements() {
    if (!selectedMaterial) return null;
    return <div className="mt-5 rounded-xl border border-slate-200 bg-white"><h2 className="mb-3 px-4 py-3 border-b border-slate-200 text-lg font-semibold">{t('m4.inventory.ledgerFor', { code: selectedMaterial.code, name: selectedMaterial.name })}</h2>{movementsQuery.isLoading ? <LoadingState /> : movementsQuery.isError ? <ErrorState message={apiErrorMessage(movementsQuery.error)} onRetry={() => movementsQuery.refetch()} /> : movements.length === 0 ? <EmptyState title={t('m4.inventory.noMovements')} /> : <> <MovementsTable movements={movements} movementsMeta={movementsMeta} movementsPage={movementsPage} setMovementsPage={setMovementsPage} movementsSort={movementsSort} setMovementsSort={setMovementsSort} t={t} formatQty={formatQty} /> {movementsMeta.total > movementsMeta.page * movementsMeta.limit && <MovementsPagination movementsMeta={movementsMeta} movementsPage={movementsPage} setMovementsPage={setMovementsPage} t={t} />} </>}</div>;
  }

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m4.inventory.title')} subtitle={t('m4.inventory.subtitle')} actions={canManage ? <div className="flex flex-wrap gap-2"><Link to="/materials"><Button variant="secondary">{t('m2.materials.title')}</Button></Link><Button onClick={() => {}} disabled>{t('m4.inventory.ledgerDisabled')}</Button></div> : null} />
    <div className="mb-4 grid gap-3 rounded-xl border border-slate-200 bg-white p-3 sm:grid-cols-[1fr_150px_auto]"><input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.materials.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('m2.materials.search')} /><select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={t('m2.fields.status')}><option value="">{t('m2.allStatuses')}</option><option value="ACTIVE">ACTIVE</option><option value="INACTIVE">INACTIVE</option></select><label className="flex min-h-tap items-center gap-2 text-sm font-medium"><input type="checkbox" checked={lowStock} onChange={(e) => setLowStock(e.target.checked)} />{t('m2.materials.lowStock')}</label></div>
    {renderMaterials()}
    {renderMovements()}
  </section>;
}
export default InventoryOverviewPage;