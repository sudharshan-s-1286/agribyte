/** Icon + colour + word status chip (blueprint accessibility). */
const STYLES = { DRAFT: 'bg-slate-100 text-slate-700', CONFIRMED: 'bg-blue-100 text-blue-800', AWAITING_MATERIALS: 'bg-amber-100 text-amber-800', READY_FOR_PRODUCTION: 'bg-green-100 text-green-800', IN_PRODUCTION: 'bg-green-100 text-green-800', QUALITY_CHECK: 'bg-purple-100 text-purple-800', READY_FOR_DELIVERY: 'bg-blue-100 text-blue-800', COMPLETED: 'bg-green-100 text-green-800', CANCELLED: 'bg-red-100 text-red-800', ACTIVE: 'bg-green-100 text-green-800', INACTIVE: 'bg-slate-100 text-slate-600', SHORTAGE: 'bg-red-100 text-red-800', BELOW_REORDER: 'bg-amber-100 text-amber-800', OK: 'bg-green-100 text-green-800' };
const ICONS = { SHORTAGE: '!', BELOW_REORDER: '!', OK: '✓', ACTIVE: '✓', COMPLETED: '✓', CANCELLED: '×', INACTIVE: '—' };

/** @param {{status:string,label?:string}} props */
export function StatusBadge({ status, label }) { const key = status ?? 'UNKNOWN'; return <span className={['inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-semibold', STYLES[key] ?? 'bg-slate-100 text-slate-700'].join(' ')}><span aria-hidden="true">{ICONS[key] ?? '•'}</span><span>{label ?? key}</span></span>; }
export default StatusBadge;
