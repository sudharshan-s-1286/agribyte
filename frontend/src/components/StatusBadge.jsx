/** Icon + colour + word status chip (blueprint accessibility). Tinted glass chips. */
const TONE = {
  success: 'bg-[#2F7D45]/[.13] text-[#1F5E31]',
  warning: 'bg-[#B4690E]/[.15] text-[#7A4708]',
  error: 'bg-[#B4443F]/[.13] text-[#8C2F2B]',
  info: 'bg-[#2F5FC4]/[.13] text-[#1F428F]',
  lavender: 'bg-[#7C5BD6]/[.14] text-[#4E3399]',
  neutral: 'bg-black/[.06] text-ink-2',
};

const STATUS_TONE = {
  DRAFT: 'neutral', CONFIRMED: 'info', AWAITING_MATERIALS: 'warning', READY_FOR_PRODUCTION: 'success', IN_PRODUCTION: 'success',
  QUALITY_CHECK: 'lavender', READY_FOR_DELIVERY: 'info', COMPLETED: 'success', CANCELLED: 'error', ACTIVE: 'success',
  INACTIVE: 'neutral', SHORTAGE: 'error', BELOW_REORDER: 'warning', OK: 'success', PENDING: 'warning', PAID: 'success',
  PLANNED: 'neutral', MATERIAL_ISSUED: 'info', IN_PROGRESS: 'success', PENDING_QC: 'lavender', REWORK: 'warning', QC_PASSED: 'success',
  CLOSED: 'neutral', RECEIVED: 'success', PARTIALLY_RECEIVED: 'warning', SENT: 'info', PRESENT: 'success', ABSENT: 'error', HALF_DAY: 'warning',
  VERIFIED: 'success', REJECTED: 'error', SUBMITTED: 'info', ASSIGNED: 'info', DONE: 'success',
};
const ICONS = { SHORTAGE: '!', BELOW_REORDER: '!', OK: '✓', ACTIVE: '✓', COMPLETED: '✓', CANCELLED: '×', INACTIVE: '—', REJECTED: '×', VERIFIED: '✓', PAID: '✓' };

/** @param {{status:string,label?:string}} props */
export function StatusBadge({ status, label }) {
  const key = status ?? 'UNKNOWN';
  return (
    <span className={['inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold', TONE[STATUS_TONE[key]] ?? TONE.neutral].join(' ')}>
      <span aria-hidden="true">{ICONS[key] ?? '•'}</span>
      <span>{label ?? key}</span>
    </span>
  );
}
export default StatusBadge;
