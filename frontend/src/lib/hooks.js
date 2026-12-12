/** Small shared hooks: media queries, outside-click, typing-target check. */
import { useEffect, useState } from 'react';

/** @param {string} query */
export function useMediaQuery(query) {
  const get = () => (typeof window !== 'undefined' && typeof window.matchMedia === 'function' ? window.matchMedia(query).matches : true);
  const [matches, setMatches] = useState(get);
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return undefined;
    const mql = window.matchMedia(query);
    const onChange = () => setMatches(mql.matches);
    onChange();
    mql.addEventListener?.('change', onChange);
    return () => mql.removeEventListener?.('change', onChange);
  }, [query]);
  return matches;
}

/** Breakpoints per spec: mobile < 768, tablet 768–1279, desktop ≥ 1280. */
export function useBreakpoint() {
  const isMdUp = useMediaQuery('(min-width: 768px)');
  const isDesktop = useMediaQuery('(min-width: 1280px)');
  return { isMobile: !isMdUp, isTablet: isMdUp && !isDesktop, isDesktop };
}

/**
 * Close on outside pointer-down / Escape.
 * @param {boolean} open
 * @param {() => void} onClose
 * @param {Array<React.RefObject<HTMLElement>>} refs
 */
export function useDismiss(open, onClose, refs) {
  useEffect(() => {
    if (!open) return undefined;
    const onPointer = (event) => {
      if (refs.some((ref) => ref.current?.contains(event.target))) return;
      onClose();
    };
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    document.addEventListener('pointerdown', onPointer);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onPointer);
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose, refs]);
}

/** True when a key event originates from a text-entry control. @param {EventTarget|null} target */
export function isTypingTarget(target) {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
}
