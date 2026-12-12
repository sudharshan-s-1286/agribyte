/**
 * Command palette (Ctrl/⌘ K). GO TO (role nav), RECENT, QUICK ACTIONS
 * (existing create routes, role-gated) and RECORDS (live search through the
 * existing list APIs with the user's own token; server enforces access).
 * ↑/↓ navigate, Enter opens, Esc closes, 1–9 jump (when the query is empty).
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { AnimatePresence, motion } from 'framer-motion';
import { Factory, Plus, ShoppingBag, Users, Clock } from 'lucide-react';
import { useAuth } from '../auth/useAuth.js';
import { listOrders } from '../api/orders.js';
import { listCustomers } from '../api/customers.js';
import { listBatches } from '../api/batches.js';
import { navForRole } from './navConfig.js';
import { navIcon } from './navIcons.js';
import { BATCH_ROLES, CUSTOMER_ROLES, ORDER_ROLES, can, quickCreateFor } from './access.js';
import { readRecent } from './ShellContext.js';
import { AiOrb, KeyChip } from '../components/glass/Glass.jsx';

function useDebounced(value, delay = 250) {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

export function CommandPalette({ open, onClose }) {
  const { t } = useTranslation();
  const { role } = useAuth();
  const navigate = useNavigate();
  const inputRef = useRef(null);
  const listRef = useRef(null);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const q = useDebounced(query.trim());
  const searching = q.length >= 2;

  useEffect(() => {
    if (open) {
      setQuery('');
      setActive(0);
      const id = setTimeout(() => inputRef.current?.focus(), 20);
      return () => clearTimeout(id);
    }
    return undefined;
  }, [open]);

  const navItems = useMemo(() => navForRole(role).filter((i) => i.implemented && i.to), [role]);

  const ordersQ = useQuery({ queryKey: ['palette', 'orders', q], queryFn: () => listOrders({ q, limit: 5 }), enabled: open && searching && can(role, ORDER_ROLES), staleTime: 15_000 });
  const customersQ = useQuery({ queryKey: ['palette', 'customers', q], queryFn: () => listCustomers({ q, limit: 5 }), enabled: open && searching && can(role, CUSTOMER_ROLES), staleTime: 15_000 });
  const batchesQ = useQuery({ queryKey: ['palette', 'batches', q], queryFn: () => listBatches({ q, limit: 5 }), enabled: open && searching && can(role, BATCH_ROLES), staleTime: 15_000 });

  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const match = (label) => !needle || label.toLowerCase().includes(needle);
    const goTo = navItems
      .map((item) => ({ id: `go-${item.key}`, label: t(item.labelKey), icon: navIcon(item.key), to: item.to }))
      .filter((row) => match(row.label));
    const recentKeys = needle ? [] : readRecent();
    const recent = recentKeys
      .map((key) => navItems.find((i) => i.key === key))
      .filter(Boolean)
      .slice(0, 4)
      .map((item) => ({ id: `recent-${item.key}`, label: t(item.labelKey), icon: Clock, to: item.to }));
    const actions = quickCreateFor(role)
      .map((a) => ({ id: `qa-${a.key}`, label: t(a.labelKey), icon: Plus, to: a.to }))
      .filter((row) => match(row.label));
    const records = searching
      ? [
          ...(ordersQ.data?.items ?? []).map((o) => ({ id: `rec-o-${o.id}`, label: `${o.orderNo}${o.customerName ? ` · ${o.customerName}` : ''}`, meta: t('nav.orders'), icon: ShoppingBag, to: `/orders/${o.id}` })),
          ...(customersQ.data?.items ?? []).map((c) => ({ id: `rec-c-${c.id}`, label: c.name, meta: t('nav.customers'), icon: Users, to: `/customers/${c.id}` })),
          ...(batchesQ.data?.items ?? []).map((b) => ({ id: `rec-b-${b.id}`, label: `${b.batchNo}${b.productName ? ` · ${b.productName}` : ''}`, meta: t('nav.batches'), icon: Factory, to: `/batches/${b.id}` })),
        ]
      : [];
    return [
      { key: 'recent', label: t('palette.recent'), rows: recent },
      { key: 'goto', label: t('palette.goTo'), rows: needle ? goTo : goTo.slice(0, 6) },
      { key: 'actions', label: t('palette.quickActions'), rows: actions },
      { key: 'records', label: t('palette.records'), rows: records },
    ].filter((s) => s.rows.length > 0);
  }, [navItems, query, role, searching, ordersQ.data, customersQ.data, batchesQ.data, t]);

  const flat = useMemo(() => sections.flatMap((s) => s.rows), [sections]);
  const recordsLoading = searching && (ordersQ.isFetching || customersQ.isFetching || batchesQ.isFetching);

  useEffect(() => { setActive((i) => Math.min(i, Math.max(0, flat.length - 1))); }, [flat.length]);
  useEffect(() => {
    listRef.current?.querySelector(`[data-index="${active}"]`)?.scrollIntoView?.({ block: 'nearest' });
  }, [active]);

  function go(row) {
    if (!row) return;
    onClose();
    navigate(row.to);
  }

  function onKeyDown(event) {
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((i) => (flat.length ? (i + 1) % flat.length : 0)); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); setActive((i) => (flat.length ? (i - 1 + flat.length) % flat.length : 0)); }
    else if (event.key === 'Enter') { event.preventDefault(); go(flat[active]); }
    else if (event.key === 'Escape') { event.preventDefault(); onClose(); }
    else if (!query && /^[1-9]$/.test(event.key) && !event.metaKey && !event.ctrlKey && !event.altKey) {
      const row = flat[Number(event.key) - 1];
      if (row) { event.preventDefault(); go(row); }
    }
  }

  if (typeof document === 'undefined') return null;
  let index = -1;
  return createPortal(
    <AnimatePresence>
      {open ? (
        <motion.div
          key="palette"
          className="fixed inset-0 z-[90] flex items-start justify-center bg-[rgba(30,15,15,.25)] px-3 pt-[10vh] backdrop-blur-[8px]"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
        >
          <motion.div
            role="dialog"
            aria-modal="true"
            aria-label={t('palette.title')}
            className="glass-pop flex max-h-[72vh] w-full max-w-[760px] flex-col overflow-hidden"
            initial={{ opacity: 0, scale: 0.96, y: 6 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97 }}
            transition={{ duration: 0.18 }}
            onKeyDown={onKeyDown}
          >
            <div className="flex items-center gap-3 border-b border-black/[.06] px-5 py-4">
              <AiOrb size={26} />
              <input
                ref={inputRef}
                value={query}
                onChange={(e) => { setQuery(e.target.value); setActive(0); }}
                placeholder={t('palette.placeholder')}
                aria-label={t('palette.placeholder')}
                role="combobox"
                aria-expanded="true"
                aria-controls="palette-list"
                aria-activedescendant={flat[active] ? `palette-${flat[active].id}` : undefined}
                className="min-h-[40px] flex-1 bg-transparent text-lg text-ink outline-none placeholder:text-ink-muted"
              />
              <KeyChip>esc</KeyChip>
            </div>
            <div ref={listRef} id="palette-list" role="listbox" aria-label={t('palette.title')} className="scroll-soft flex-1 overflow-y-auto px-3 py-3">
              {sections.map((section) => (
                <div key={section.key} className="mb-2" role="group" aria-label={section.label}>
                  <p className="group-label px-3 pb-1.5 pt-2 text-ink">{section.label}</p>
                  {section.rows.map((row) => {
                    index += 1;
                    const i = index;
                    const selected = i === active;
                    const Icon = row.icon;
                    return (
                      <div
                        key={row.id}
                        id={`palette-${row.id}`}
                        data-index={i}
                        role="option"
                        aria-selected={selected}
                        onMouseEnter={() => setActive(i)}
                        onClick={() => go(row)}
                        className={['flex min-h-[48px] cursor-pointer items-center gap-3 rounded-full px-2 pr-3 transition-colors', selected ? 'bg-[#161212] text-white' : 'text-ink hover:bg-white/60'].join(' ')}
                      >
                        <span className={['inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full', selected ? 'bg-white/15 text-white' : 'bg-white/90 text-ink shadow-knob'].join(' ')} aria-hidden="true">
                          <Icon size={17} />
                        </span>
                        <span className="min-w-0 flex-1 truncate text-[15px] font-medium">{row.label}</span>
                        {row.meta ? <span className={['text-xs', selected ? 'text-white/70' : 'text-ink-muted'].join(' ')}>{row.meta}</span> : null}
                        {!query && i < 9 ? <KeyChip className={selected ? '!border-white/20 !bg-white/15 !text-white' : ''}>{i + 1}</KeyChip> : null}
                      </div>
                    );
                  })}
                </div>
              ))}
              {recordsLoading ? <p className="px-4 py-2 text-sm text-ink-muted" role="status">{t('palette.searching')}</p> : null}
              {flat.length === 0 && !recordsLoading ? <p className="px-4 py-8 text-center text-sm text-ink-muted">{t('palette.noResults')}</p> : null}
            </div>
            <div className="hidden items-center gap-4 border-t border-black/[.06] px-5 py-2.5 text-xs text-ink-muted sm:flex">
              <span className="flex items-center gap-1.5"><KeyChip>↑</KeyChip><KeyChip>↓</KeyChip>{t('palette.hintNavigate')}</span>
              <span className="flex items-center gap-1.5"><KeyChip>↵</KeyChip>{t('palette.hintOpen')}</span>
              <span className="flex items-center gap-1.5"><KeyChip>1–9</KeyChip>{t('palette.hintJump')}</span>
            </div>
          </motion.div>
        </motion.div>
      ) : null}
    </AnimatePresence>,
    document.body,
  );
}

export default CommandPalette;
