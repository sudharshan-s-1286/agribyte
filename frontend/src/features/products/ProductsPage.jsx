/**
 * Products + versioned BOM management + read-only BOM calculation.
 * Functional API screens; no stock or later-module shortcuts.
 */
import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { createProduct, getActiveBom, listProducts, updateBom, calculateBom } from '../../api/products.js';
import { listMaterials } from '../../api/materials.js';
import { apiErrorMessage } from '../../api/client.js';
import { useAuth } from '../../auth/useAuth.js';
import { Button } from '../../components/Button.jsx';
import { PageHeader } from '../../components/PageHeader.jsx';
import { EmptyState, ErrorState, LoadingState } from '../../components/States.jsx';
import { StatusBadge } from '../../components/StatusBadge.jsx';
import { formatPaise, formatQty } from '../../lib/format.js';

const emptyProduct = { sku: '', name: '', nameTa: '', category: '', sellingPricePaise: '', routing: [{ taskCode: 'WEAVING', sequence: 1 }] };
const emptyLine = { materialId: '', qtyPerUnit: '', unit: 'kg', wastagePercent: 0 };

function ProductCreateForm({ onCreated, onCancel }) {
  const { t } = useTranslation();
  const [form, setForm] = useState(emptyProduct); const [error, setError] = useState('');
  function setField(field, value) { setForm((p) => ({ ...p, [field]: value })); }
  function setRouting(index, field, value) { setForm((p) => ({ ...p, routing: p.routing.map((r, i) => i === index ? { ...r, [field]: value } : r) })); }
  async function submit(event) {
    event.preventDefault(); setError('');
    if (!form.sku.trim() || !form.name.trim()) { setError(t('m2.products.errors.skuName')); return; }
    const sellingPricePaise = Number(form.sellingPricePaise);
    if (!Number.isInteger(sellingPricePaise) || sellingPricePaise < 0) { setError(t('m2.products.errors.price')); return; }
    const routing = form.routing.map((r) => ({ taskCode: r.taskCode.trim(), sequence: Number(r.sequence) }));
    if (routing.length < 1 || routing.some((r) => !r.taskCode || !Number.isInteger(r.sequence) || r.sequence < 1)) { setError(t('m2.products.errors.routing')); return; }
    if (new Set(routing.map((r) => r.sequence)).size !== routing.length) { setError(t('m2.products.errors.routingUnique')); return; }
    try { await onCreated({ sku: form.sku.trim(), name: form.name.trim(), nameTa: form.nameTa || undefined, category: form.category || undefined, unit: 'pc', sellingPricePaise, routing }); } catch (err) { setError(apiErrorMessage(err)); }
  }
  return <form onSubmit={submit} noValidate className="mb-5 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5"><h2 className="text-lg font-semibold">{t('m2.products.create')}</h2>{error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}<div className="mt-4 grid gap-3 sm:grid-cols-2">
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.sku')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.sku} onChange={(e) => setField('sku', e.target.value)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.name')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.name} onChange={(e) => setField('name', e.target.value)} required /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.nameTa')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.nameTa} onChange={(e) => setField('nameTa', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.fields.category')}<input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.category} onChange={(e) => setField('category', e.target.value)} /></label>
    <label className="flex flex-col gap-1 text-sm font-medium">{t('m2.products.sellingPrice')}<input type="number" min="0" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={form.sellingPricePaise} onChange={(e) => setField('sellingPricePaise', e.target.value)} required /><span className="text-xs text-slate-500">{form.sellingPricePaise !== '' && Number.isInteger(Number(form.sellingPricePaise)) ? formatPaise(Number(form.sellingPricePaise)) : t('m2.products.paiseHint')}</span></label>
  </div>
  <fieldset className="mt-4"><legend className="text-sm font-medium">{t('m2.products.routing')}</legend>{form.routing.map((task, index) => <div key={index} className="mt-2 grid grid-cols-[1fr_90px_auto] gap-2"><input className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.products.taskCode')} value={task.taskCode} onChange={(e) => setRouting(index, 'taskCode', e.target.value)} /><input type="number" min="1" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={task.sequence} onChange={(e) => setRouting(index, 'sequence', e.target.value)} /><Button type="button" variant="secondary" onClick={() => setForm((p) => ({ ...p, routing: p.routing.length === 1 ? p.routing : p.routing.filter((_, i) => i !== index) }))} disabled={form.routing.length === 1}>{t('m2.products.remove')}</Button></div>)}<Button className="mt-2" type="button" variant="secondary" onClick={() => setForm((p) => ({ ...p, routing: [...p.routing, { taskCode: '', sequence: p.routing.length + 1 }] }))}>{t('m2.products.addTask')}</Button></fieldset>
  <div className="mt-4 flex justify-end gap-2"><Button type="button" variant="secondary" onClick={onCancel}>{t('common.cancel')}</Button><Button type="submit">{t('common.save')}</Button></div></form>;
}

function BomEditor({ product, materials }) {
  const { t } = useTranslation();
  const [lines, setLines] = useState(null); const [version, setVersion] = useState(0); const [error, setError] = useState(''); const [message, setMessage] = useState(''); const [qty, setQty] = useState(100); const [calc, setCalc] = useState(null); const queryClient = useQueryClient();
  const activeQuery = useQuery({ queryKey: ['products', product.id, 'bom'], queryFn: () => getActiveBom(product.id).catch((err) => { if (err?.response?.status === 404 || err?.response?.status === 409) return null; throw err; }) });
  const initializedProduct = useMemo(() => product.id, [product.id]); void initializedProduct;
  const currentLines = lines ?? activeQuery.data?.lines ?? [];
  const currentVersion = version || activeQuery.data?.version || 0;
  const materialById = new Map(materials.map((m) => [m.id, m]));

  function setLine(index, field, value) { const base = currentLines.length ? currentLines : [{ ...emptyLine }]; setLines(base.map((line, i) => i === index ? { ...line, [field]: value, ...(field === 'materialId' ? { unit: materialById.get(value)?.unit ?? line.unit } : {}) } : line)); }
  function addLine() { setLines([...currentLines, { ...emptyLine, unit: materials[0]?.unit ?? 'kg', materialId: materials[0]?.id ?? '' }]); }
  function removeLine(index) { if (currentLines.length === 1) return; setLines(currentLines.filter((_, i) => i !== index)); }

  async function save(event) {
    event.preventDefault(); setError(''); setMessage('');
    if (currentLines.length === 0) { setError(t('m2.products.errors.bomEmpty')); return; }
    if (currentLines.some((l) => !l.materialId || !(Number(l.qtyPerUnit) > 0))) { setError(t('m2.products.errors.bomLine')); return; }
    if (currentLines.some((l) => Number(l.wastagePercent) < 0 || Number(l.wastagePercent) > 50)) { setError(t('m2.products.errors.wastage')); return; }
    const ids = currentLines.map((l) => l.materialId); if (new Set(ids).size !== ids.length) { setError(t('m2.products.errors.duplicateMaterial')); return; }
    try {
      const saved = await updateBom(product.id, currentLines.map((l) => ({ materialId: l.materialId, qtyPerUnit: Number(l.qtyPerUnit), unit: l.unit, wastagePercent: Number(l.wastagePercent ?? 0) })));
      setVersion(saved.version); setLines(saved.lines); setMessage(t('m2.products.saved', { version: saved.version })); await queryClient.invalidateQueries({ queryKey: ['products', product.id, 'bom'] });
    } catch (err) { setError(apiErrorMessage(err)); }
  }

  async function runCalculate() {
    setError(''); if (!Number.isInteger(Number(qty)) || Number(qty) < 1) { setError(t('m2.products.errors.calcQty')); return; }
    try { setCalc(await calculateBom(product.id, Number(qty))); } catch (err) { setError(apiErrorMessage(err)); }
  }

  if (activeQuery.isLoading) return <LoadingState message={t('m2.products.loadingBom')} />; if (activeQuery.isError) return <ErrorState message={apiErrorMessage(activeQuery.error)} onRetry={() => activeQuery.refetch()} />;
  if (materials.length === 0) return <EmptyState title={t('m2.products.noRawMaterials')} message={t('m2.products.noRawMaterialsBody')} />;

  return <div className="rounded-xl border border-slate-200 bg-white p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{t('m2.products.bomEditor')}</h3><span className="rounded-full bg-slate-100 px-2 py-1 text-xs font-semibold">{t('m2.products.activeVersion', { version: currentVersion || t('m2.products.none') })}</span></div>
    {error ? <p className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{error}</p> : null}{message ? <p className="mt-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800" role="status">{message}</p> : null}
    <form onSubmit={save} className="mt-4 space-y-3">{(currentLines.length ? currentLines : []).map((line, index) => <div key={index} className="grid gap-2 sm:grid-cols-[1.4fr_.7fr_.7fr_.7fr_auto]"><select className="min-h-tap rounded-lg border border-slate-300 px-2 py-1" value={line.materialId} onChange={(e) => setLine(index, 'materialId', e.target.value)} aria-label={t('m2.products.material')}><option value="">{t('m2.products.selectMaterial')}</option>{materials.map((m) => <option key={m.id} value={m.id}>{m.code} — {m.name}</option>)}</select><input type="number" min="0.001" step="0.001" className="min-h-tap rounded-lg border border-slate-300 px-2 py-1" value={line.qtyPerUnit} onChange={(e) => setLine(index, 'qtyPerUnit', e.target.value)} aria-label={t('m2.products.qtyPerUnit')} /><input className="min-h-tap rounded-lg border border-slate-300 px-2 py-1" value={line.unit} readOnly aria-label={t('m2.fields.unit')} /><input type="number" min="0" max="50" step="0.001" className="min-h-tap rounded-lg border border-slate-300 px-2 py-1" value={line.wastagePercent} onChange={(e) => setLine(index, 'wastagePercent', e.target.value)} aria-label={t('m2.products.wastagePercent')} /><Button type="button" variant="secondary" onClick={() => removeLine(index)} disabled={currentLines.length === 1}>{t('m2.products.remove')}</Button><p className="text-xs text-slate-500 sm:col-span-5">{t('m2.products.lineHint', { unit: line.unit })}</p></div>)}{currentLines.length === 0 ? <EmptyState title={t('m2.products.noBomLines')} message={t('m2.products.noBomLinesBody')} /> : null}<div className="flex flex-wrap gap-2"><Button type="button" variant="secondary" onClick={addLine}>{t('m2.products.addLine')}</Button><Button type="submit">{t('m2.products.saveVersion')}</Button></div></form>
    <div className="mt-5 border-t border-slate-100 pt-4"><label className="flex max-w-xs flex-col gap-1 text-sm font-medium">{t('m2.products.calculateQty')}<input type="number" min="1" step="1" className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={qty} onChange={(e) => setQty(e.target.value)} /></label><Button className="mt-3" type="button" variant="secondary" onClick={runCalculate}>{t('m2.products.calculate')}</Button>
      {calc ? <div className="mt-4 overflow-x-auto"><table className="w-full text-sm"><thead><tr className="text-left text-xs uppercase text-slate-500"><th className="py-2">{t('m2.products.material')}</th><th>{t('m2.products.required')}</th><th>{t('m2.fields.unit')}</th><th>{t('m2.products.estimatedCost')}</th></tr></thead><tbody>{calc.lines.map((line) => <tr key={line.materialId} className="border-t border-slate-100"><td className="py-2">{line.code} — {line.name}</td><td>{formatQty(line.requiredQty)}</td><td>{line.unit}</td><td>{line.estimatedCostPaise !== undefined ? formatPaise(line.estimatedCostPaise) : '—'}</td></tr>)}</tbody></table>{calc.totalEstimatedCostPaise !== undefined ? <p className="mt-2 text-sm font-semibold">{t('m2.products.estimatedTotal', { amount: formatPaise(calc.totalEstimatedCostPaise) })}</p> : null}</div> : null}
    </div></div>;
}

export function ProductsPage() {
  const { t } = useTranslation(); const { role } = useAuth(); const queryClient = useQueryClient();
  const [q, setQ] = useState(''); const [searchParams] = useSearchParams(); const [creating, setCreating] = useState(() => searchParams.get('new') === '1'); // ?new=1 from Add record
  const [selectedProductId, setSelectedProductId] = useState('');
  const canManage = ['ADMIN', 'MANAGER'].includes(role);
  const productsQuery = useQuery({ queryKey: ['products', { q }], queryFn: () => listProducts({ q: q || undefined, limit: 50, sort: 'name' }) });
  const materialsQuery = useQuery({ queryKey: ['materials', 'for-bom'], queryFn: () => listMaterials({ limit: 100, status: 'ACTIVE', sort: 'name' }) });
  const products = productsQuery.data?.items ?? []; const materials = materialsQuery.data?.items ?? [];
  const selectedProduct = products.find((p) => p.id === selectedProductId) ?? products[0];

  return <section className="mx-auto max-w-7xl"><PageHeader title={t('m2.products.title')} subtitle={t('m2.products.subtitle')} actions={canManage && !creating ? <Button onClick={() => setCreating(true)}>{t('m2.products.create')}</Button> : null} />
    {canManage && creating ? <ProductCreateForm onCancel={() => setCreating(false)} onCreated={async (body) => { await createProduct(body); setCreating(false); await queryClient.invalidateQueries({ queryKey: ['products'] }); }} /> : null}
    <div className="mb-4"><input className="min-h-tap w-full max-w-md rounded-lg border border-slate-300 px-3 py-2" placeholder={t('m2.search')} value={q} onChange={(e) => setQ(e.target.value)} aria-label={t('m2.search')} /></div>
    {productsQuery.isLoading ? <LoadingState /> : productsQuery.isError ? <ErrorState message={apiErrorMessage(productsQuery.error)} onRetry={() => productsQuery.refetch()} /> : products.length === 0 ? <EmptyState title={t('m2.products.empty')} message={t('m2.products.emptyBody')} action={canManage ? <Button onClick={() => setCreating(true)}>{t('m2.products.create')}</Button> : null} /> : <>
      <div className="mb-5 overflow-x-auto rounded-xl border border-slate-200 bg-white"><table className="w-full text-sm"><thead className="bg-slate-50 text-left text-xs uppercase text-slate-500"><tr><th className="px-4 py-3">{t('m2.fields.sku')}</th><th className="px-4 py-3">{t('m2.fields.name')}</th><th className="px-4 py-3">{t('m2.products.price')}</th><th className="px-4 py-3">{t('m2.products.routing')}</th><th className="px-4 py-3">{t('m2.fields.status')}</th></tr></thead><tbody>{products.map((product) => <tr key={product.id} className="border-t border-slate-100"><td className="px-4 py-3 font-medium">{product.sku}</td><td className="px-4 py-3">{product.name}</td><td className="px-4 py-3">{formatPaise(product.sellingPricePaise)}</td><td className="px-4 py-3">{(product.routing ?? []).sort((a, b) => a.sequence - b.sequence).map((r) => r.taskCode).join(' → ')}</td><td className="px-4 py-3"><StatusBadge status={product.status} /></td></tr>)}</tbody></table></div>
      <label className="mb-3 flex max-w-md flex-col gap-1 text-sm font-medium">{t('m2.products.bomProduct')}<select className="min-h-tap rounded-lg border border-slate-300 px-3 py-2" value={selectedProduct?.id ?? ''} onChange={(e) => setSelectedProductId(e.target.value)}>{products.map((product) => <option key={product.id} value={product.id}>{product.sku} — {product.name}</option>)}</select></label>
      {selectedProduct ? <BomEditor product={selectedProduct} materials={materials} /> : null}
    </>}
    {materialsQuery.isError ? <ErrorState message={apiErrorMessage(materialsQuery.error)} /> : null}
  </section>;
}
export default ProductsPage;
