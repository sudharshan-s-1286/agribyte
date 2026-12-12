/** Safe confirmation dialog restating the effect. Glass modal; Esc cancels. */
import { useEffect, useRef } from 'react';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Button } from './Button.jsx';

/**
 * @param {{open:boolean,title:string,message:string,confirmLabel?:string,danger?:boolean,busy?:boolean,onConfirm:()=>void,onCancel:()=>void,children?:import('react').ReactNode}} props
 */
export function ConfirmDialog({ open, title, message, confirmLabel, danger = false, busy = false, onConfirm, onCancel, children }) {
  const { t } = useTranslation();
  const panelRef = useRef(null);
  const latest = useRef({ busy, onCancel });
  latest.current = { busy, onCancel };

  useEffect(() => {
    if (!open) return undefined;
    const previous = document.activeElement;
    panelRef.current?.querySelector('button')?.focus();
    const onKey = (event) => { if (event.key === 'Escape' && !latest.current.busy) latest.current.onCancel?.(); };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, [open]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[rgba(30,24,18,.28)] px-4 backdrop-blur-[6px]" role="dialog" aria-modal="true" aria-labelledby="confirm-title">
      <motion.div ref={panelRef} initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.18 }} className="glass-pop w-full max-w-md p-6">
        <h2 id="confirm-title" className="text-xl font-bold tracking-tight text-ink">{title}</h2>
        <p className="mt-2 text-sm text-ink-2">{message}</p>
        {children}
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={onCancel} disabled={busy}>{t('common.cancel')}</Button>
          <Button variant={danger ? 'danger' : 'primary'} onClick={onConfirm} disabled={busy}>{busy ? t('common.working') : (confirmLabel ?? t('common.confirm'))}</Button>
        </div>
      </motion.div>
    </div>
  );
}
export default ConfirmDialog;
