/**
 * Customize sidebar — glass side sheet (380 px; full screen on mobile).
 * Opened from the account "…" menu, Settings → Sidebar → Customize, or the
 * sidebar's "Customize sidebar · +n hidden" row.
 *
 * Lists every page the role may open, by group: drag handles reorder within a
 * group, an eye toggle per page and per group, Dashboard and Settings locked
 * visible. A live counter says whether the choice fits the current screen.
 * Changes apply immediately and persist per user (see sidebarLayout.js).
 * Keyboard: Tab moves, Space toggles, Alt+↑/↓ on a row reorders, Esc closes.
 */
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, Reorder, motion, useDragControls } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { Eye, EyeOff, GripVertical, Lock, X } from 'lucide-react';
import { useAuth } from '../auth/useAuth.js';
import { NAV_META, groupNav, navForRole } from './navConfig.js';
import { navIcon } from './navIcons.js';
import { applySidebarPrefs, fitSidebar, lockedKeys, sidebarUserKey, useSidebarPrefs } from './sidebarLayout.js';

function ItemRow({ item, locked, shown, groupHidden, onToggle, onMove, index, count }) {
  const { t } = useTranslation();
  const controls = useDragControls();
  const label = t(item.labelKey);
  const Icon = navIcon(item.key);

  function onKeyDown(event) {
    if (!event.altKey || (event.key !== 'ArrowUp' && event.key !== 'ArrowDown')) return;
    event.preventDefault();
    onMove(item.key, event.key === 'ArrowUp' ? -1 : 1);
  }

  return (
    <Reorder.Item
      value={item.key}
      dragListener={false}
      dragControls={controls}
      onKeyDown={onKeyDown}
      data-key={item.key}
      className={['relative flex min-h-[52px] items-center gap-2 rounded-[18px] pl-1 pr-1.5', groupHidden && !locked ? 'opacity-55' : ''].join(' ')}
      style={{ background: 'var(--inset-bg)', border: '1px solid rgba(255,255,255,.7)' }}
    >
      <button
        type="button"
        data-handle={item.key}
        onPointerDown={(e) => controls.start(e)}
        aria-label={t('shell.reorderPage', { label, position: index + 1, count })}
        className="flex h-11 w-9 shrink-0 cursor-grab touch-none items-center justify-center rounded-full text-ink-2 hover:bg-white/60 active:cursor-grabbing"
      >
        <GripVertical size={18} aria-hidden="true" />
      </button>
      <Icon size={18} aria-hidden="true" className="shrink-0 text-ink-2" />
      <span className={['min-w-0 flex-1 truncate text-[15px] font-medium', shown ? 'text-ink' : 'text-ink-muted line-through decoration-1'].join(' ')}>{label}</span>
      {locked ? (
        <span className="flex shrink-0 items-center gap-1.5 pr-2 text-[13px] font-medium text-ink-2">
          <Lock size={14} aria-hidden="true" />
          {t('shell.alwaysShown')}
        </span>
      ) : (
        <button
          type="button"
          onClick={() => onToggle(item.key)}
          disabled={groupHidden}
          aria-pressed={shown}
          aria-label={shown ? t('shell.hidePage', { label }) : t('shell.showPage', { label })}
          title={shown ? t('shell.hidePage', { label }) : t('shell.showPage', { label })}
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-white/70 disabled:cursor-not-allowed"
        >
          {shown ? <Eye size={19} aria-hidden="true" /> : <EyeOff size={19} aria-hidden="true" className="text-ink-muted" />}
        </button>
      )}
    </Reorder.Item>
  );
}

export function CustomizeSidebar() {
  const { t } = useTranslation();
  const { user, role } = useAuth();
  const { prefs, setPrefs, reset, customizeOpen, closeCustomize, viewport } = useSidebarPrefs(sidebarUserKey(user));
  const sheetRef = useRef(null);
  const doneRef = useRef(null);
  const returnFocus = useRef(null);
  const [announce, setAnnounce] = useState('');

  useEffect(() => {
    if (!customizeOpen) return undefined;
    returnFocus.current = document.activeElement;
    const id = requestAnimationFrame(() => sheetRef.current?.querySelector('h2')?.focus());
    const onKey = (event) => { if (event.key === 'Escape') { event.preventDefault(); closeCustomize(); } };
    window.addEventListener('keydown', onKey);
    return () => {
      cancelAnimationFrame(id);
      window.removeEventListener('keydown', onKey);
      if (returnFocus.current instanceof HTMLElement && document.contains(returnFocus.current)) returnFocus.current.focus();
    };
  }, [customizeOpen]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = navForRole(role);
  const locked = lockedKeys(all);
  const { ordered, visible } = applySidebarPrefs(all, prefs);
  const groups = groupNav(ordered);
  const hiddenItems = new Set(prefs.hidden);
  const hiddenGroups = new Set(prefs.hiddenGroups);
  const wontFit = viewport ? fitSidebar(groupNav(visible), viewport.available, viewport.mode, locked).cut : 0;
  const counter = `${t('shell.shownCount', { shown: visible.length, total: all.length })} · ${wontFit ? t('shell.wontFit', { count: wontFit }) : t('shell.fitsOnScreen')}`;

  const orderKeys = ordered.map((i) => i.key);
  function setGroupOrder(group, keys) {
    const queue = [...keys];
    setPrefs((p) => ({ ...p, order: orderKeys.map((k) => (NAV_META[k]?.group === group ? queue.shift() : k)) }));
  }
  function move(key, delta) {
    const group = NAV_META[key]?.group;
    const keys = groups.find((g) => g.group === group)?.items.map((i) => i.key) ?? [];
    const from = keys.indexOf(key);
    const to = from + delta;
    if (from < 0 || to < 0 || to >= keys.length) return;
    const next = [...keys];
    next.splice(to, 0, next.splice(from, 1)[0]);
    setGroupOrder(group, next);
    const item = all.find((i) => i.key === key);
    setAnnounce(t('shell.movedTo', { label: item ? t(item.labelKey) : key, position: to + 1 }));
    requestAnimationFrame(() => sheetRef.current?.querySelector(`[data-handle="${key}"]`)?.focus());
  }
  function toggleItem(key) {
    setPrefs((p) => ({ ...p, hidden: p.hidden.includes(key) ? p.hidden.filter((k) => k !== key) : [...p.hidden, key] }));
  }
  function toggleGroup(group) {
    setPrefs((p) => ({ ...p, hiddenGroups: p.hiddenGroups.includes(group) ? p.hiddenGroups.filter((g) => g !== group) : [...p.hiddenGroups, group] }));
  }

  return (
    <AnimatePresence>
      {customizeOpen ? (
        <motion.div key="customize" className="fixed inset-0 z-[85]" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.2 }}>
          <div className="absolute inset-0" style={{ background: 'rgb(var(--shadow-rgb) / .25)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }} onClick={closeCustomize} aria-hidden="true" />
          <motion.section
            ref={sheetRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="customize-title"
            initial={{ x: 40, opacity: 0 }}
            animate={{ x: 0, opacity: 1 }}
            exit={{ x: 40, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 360, damping: 36 }}
            className="glass-pop absolute inset-0 flex flex-col !rounded-none sm:inset-y-[18px] sm:left-auto sm:right-[18px] sm:w-[380px] sm:!rounded-[32px]"
          >
            <header className="flex shrink-0 items-start gap-3 px-6 pb-4 pt-6">
              <div className="min-w-0 flex-1">
                <h2 id="customize-title" tabIndex={-1} className="text-[22px] font-bold tracking-[-0.02em] text-ink outline-none">{t('shell.customizeSidebar')}</h2>
                <p className="mt-1 text-[14px] leading-snug text-ink-2">{t('shell.customizeHint')}</p>
                <p className="mt-3 text-[14px] font-semibold text-ink" aria-live="polite" data-testid="customize-counter">{counter}</p>
              </div>
              <button type="button" onClick={closeCustomize} aria-label={t('common.close')} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-ink hover:bg-white/70">
                <X size={20} aria-hidden="true" />
              </button>
            </header>

            <div className="scroll-soft min-h-0 flex-1 overflow-y-auto px-4 pb-4">
              {groups.map(({ group, items }) => {
                const groupLabel = t(`shell.groups.${group}`);
                const onlyLocked = items.every((i) => locked.has(i.key));
                const groupHidden = hiddenGroups.has(group);
                return (
                  <section key={group} className="mb-4" aria-label={groupLabel}>
                    <div className="flex min-h-[44px] items-center justify-between px-2">
                      <h3 className="group-label text-ink">{groupLabel}</h3>
                      {onlyLocked ? null : (
                        <button
                          type="button"
                          onClick={() => toggleGroup(group)}
                          aria-pressed={!groupHidden}
                          aria-label={groupHidden ? t('shell.showGroup', { label: groupLabel }) : t('shell.hideGroup', { label: groupLabel })}
                          title={groupHidden ? t('shell.showGroup', { label: groupLabel }) : t('shell.hideGroup', { label: groupLabel })}
                          className="flex h-11 w-11 items-center justify-center rounded-full text-ink hover:bg-white/70"
                        >
                          {groupHidden ? <EyeOff size={19} aria-hidden="true" className="text-ink-muted" /> : <Eye size={19} aria-hidden="true" />}
                        </button>
                      )}
                    </div>
                    <Reorder.Group axis="y" values={items.map((i) => i.key)} onReorder={(keys) => setGroupOrder(group, keys)} className="flex flex-col gap-1.5">
                      {items.map((item, index) => {
                        const isLocked = locked.has(item.key);
                        const shown = isLocked || (!groupHidden && !hiddenItems.has(item.key));
                        return (
                          <ItemRow
                            key={item.key}
                            item={item}
                            locked={isLocked}
                            shown={shown}
                            groupHidden={groupHidden}
                            onToggle={toggleItem}
                            onMove={move}
                            index={index}
                            count={items.length}
                          />
                        );
                      })}
                    </Reorder.Group>
                  </section>
                );
              })}
            </div>

            <footer className="flex shrink-0 items-center gap-3 border-t border-white/50 px-6 pb-6 pt-4">
              <button type="button" onClick={reset} className="btn-pill btn-glass btn-sm flex-1">{t('shell.resetDefault')}</button>
              <button ref={doneRef} type="button" onClick={closeCustomize} className="btn-pill btn-black btn-sm flex-1">{t('shell.done')}</button>
            </footer>
            <p className="sr-only" aria-live="assertive">{announce}</p>
          </motion.section>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}

export default CustomizeSidebar;
