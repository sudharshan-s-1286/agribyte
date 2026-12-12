/**
 * Anchored glass popover rendered in a portal (escapes the sidebar's scroll
 * clipping). Opens to the right of the anchor on desktop, bottom sheet-like
 * above the mobile dock on small screens. Esc / outside click closes.
 */
import { useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'framer-motion';
import { useDismiss } from '../lib/hooks.js';

export function Popover({ open, onClose, anchorRef, width = 420, label, children, placement = 'right-end' }) {
  const panelRef = useRef(null);
  const [pos, setPos] = useState(null);
  useDismiss(open, onClose, [panelRef, anchorRef]);

  useLayoutEffect(() => {
    if (!open || !anchorRef?.current) return undefined;
    const place = () => {
      const rect = anchorRef.current.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      if (vw < 768) {
        setPos({ left: 12, right: 12, bottom: vh - rect.top + 12, width: 'auto' });
      } else if (placement === 'right-end') {
        setPos({ left: Math.min(rect.right + 14, vw - width - 12), bottom: Math.max(12, vh - rect.bottom - 6), width });
      } else {
        setPos({ left: Math.min(rect.right + 14, vw - width - 12), top: Math.max(12, rect.top - 6), width });
      }
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, anchorRef, width, placement]);

  useLayoutEffect(() => {
    if (open) panelRef.current?.focus();
  }, [open, pos]);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <AnimatePresence>
      {open && pos ? (
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-label={label}
          tabIndex={-1}
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 0.97 }}
          transition={{ duration: 0.16 }}
          style={{ ...pos, transformOrigin: 'left bottom' }}
          className="glass-pop fixed z-[85] max-h-[80vh] overflow-hidden outline-none"
        >
          {children}
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export default Popover;
