/** Safe confirmation dialog restating the effect. */
import { useTranslation } from 'react-i18next';
import { Button } from './Button.jsx';

/**
 * @param {{open:boolean,title:string,message:string,confirmLabel?:string,danger?:boolean,busy?:boolean,onConfirm:()=>void,onCancel:()=>void,children?:import('react').ReactNode}} props
 */
export function ConfirmDialog({ open, title, message, confirmLabel, danger = false, busy = false, onConfirm, onCancel, children }) {
  const { t } = useTranslation();
  if (!open) return null;
  return <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 px-4" role="dialog" aria-modal="true" aria-labelledby="confirm-title"><div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-5 shadow-lg"><h2 id="confirm-title" className="text-lg font-semibold text-slate-900">{title}</h2><p className="mt-2 text-sm text-slate-600">{message}</p>{children}<div className="mt-5 flex justify-end gap-2"><Button variant="secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button><Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>{busy ? t('common.working') : (confirmLabel ?? t('common.confirm'))}</Button></div></div></div>;
}
export default ConfirmDialog;
