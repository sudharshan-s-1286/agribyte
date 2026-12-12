/**
 * Plays between a successful login and the first page: a loom weaves the
 * AgriByte leaf while the page loads underneath, then the cloth lifts like a
 * curtain. It stays until the weave is finished and the page's first requests
 * have settled, but never longer than `MAX_MS`. Click or Esc skips it. With
 * reduced motion the finished cloth is shown briefly and fades. Settings →
 * "Replay" shows the same screen (see AppLayout).
 */
import { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useIsFetching } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { useAuth } from '../auth/useAuth.js';
import { usePreferences } from '../theme/PreferencesProvider.jsx';
import { LoomCanvas, WEAVE_MS } from './LoomCanvas.jsx';

const HOLD_MS = 350; // let the finished leaf register
const STILL_MS = 700;
const MAX_MS = 4000; // the page has its own placeholders for anything slower

export function WeavingScreen({ name, onDone }) {
  const { t } = useTranslation();
  const { motionReduced } = usePreferences();
  const fetching = useIsFetching();
  const [played, setPlayed] = useState(false);

  useEffect(() => {
    const minimum = setTimeout(() => setPlayed(true), motionReduced ? STILL_MS : WEAVE_MS + HOLD_MS);
    const maximum = setTimeout(onDone, MAX_MS);
    const onKey = (event) => { if (event.key === 'Escape') onDone(); };
    window.addEventListener('keydown', onKey);
    return () => {
      clearTimeout(minimum);
      clearTimeout(maximum);
      window.removeEventListener('keydown', onKey);
    };
  }, [motionReduced, onDone]);

  useEffect(() => {
    if (played && fetching === 0) onDone();
  }, [played, fetching, onDone]);

  return (
    <motion.div
      className="ab-loom fixed inset-0 z-[110] flex flex-col items-center justify-center px-6"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1, transition: { duration: 0.28 } }}
      exit={motionReduced
        ? { opacity: 0, transition: { duration: 0.2 } }
        : { y: '-106%', transition: { duration: 0.8, ease: [0.76, 0, 0.24, 1] } }}
      onClick={onDone}
      role="status"
      aria-live="polite"
    >
      <LoomCanvas still={motionReduced} />
      <p className="mt-6 max-w-full truncate text-[26px] font-bold tracking-[-0.02em] text-[#F8E8E6]">
        {name ? t('loginTransition.greeting', { name }) : 'AgriByte'}
      </p>
      <p className="mt-1.5 text-[15px] font-medium text-[#F8E8E6]/75">{t('loginTransition.status')}</p>
      <div aria-hidden="true" className="ab-loom__hem" />
    </motion.div>
  );
}

export function LoginTransition() {
  const { welcome, endWelcome } = useAuth();
  return (
    <AnimatePresence>
      {welcome ? <WeavingScreen key="weaving" name={welcome.name} onDone={endWelcome} /> : null}
    </AnimatePresence>
  );
}

export default LoginTransition;
