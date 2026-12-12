/**
 * Intro splash: dark warm blurred screen, logo mark, wordmark,
 * version subline and a thin gradient loading line over a faint sidebar
 * skeleton. Shown while the session loads (once per browser session). Never
 * shown with reduced motion.
 */
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { LogoMark } from '../components/brand/LogoMark.jsx';

/* global __APP_VERSION__ */
const VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

export function Splash({ message }) {
  const { t } = useTranslation();
  return (
    <motion.div
      className="fixed inset-0 z-[100] flex items-center justify-center overflow-hidden"
      style={{ background: '#1C1412' }}
      initial={{ opacity: 1 }}
      exit={{ opacity: 0, transition: { duration: 0.45 } }}
      role="status"
      aria-live="polite"
    >
      <div aria-hidden="true" className="ab-backdrop__photo" style={{ opacity: 0.25, filter: 'blur(14px)' }} />
      {/* faint sidebar skeleton */}
      <div aria-hidden="true" className="absolute bottom-6 left-6 top-6 hidden w-16 flex-col items-center gap-4 rounded-[32px] bg-white/[.04] py-6 md:flex">
        {Array.from({ length: 8 }).map((_, i) => <span key={i} className="h-9 w-9 rounded-full bg-white/[.06]" />)}
      </div>
      <div className="relative flex flex-col items-center text-center">
        <motion.div initial={{ scale: 0.85, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
          <LogoMark size={64} decorative style={{ filter: 'drop-shadow(0 10px 24px rgb(var(--accent-900) / .6))' }} />
        </motion.div>
        <motion.p initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, delay: 0.15 }} className="mt-6 text-[28px] font-bold tracking-[-0.02em] text-[#F8E8E6]">
          AgriByte
        </motion.p>
        <motion.p initial={{ opacity: 0 }} animate={{ opacity: 0.6 }} transition={{ delay: 0.4 }} className="mt-2 text-[13px] font-medium text-[#F8E8E6]">
          {t('splash.subline')}{VERSION ? ` · v${VERSION}` : ''}
        </motion.p>
        <div className="mt-8 h-[2px] w-48 overflow-hidden rounded-full bg-white/10" aria-hidden="true">
          <div className="ab-load-line h-full w-1/2 rounded-full" style={{ background: 'linear-gradient(90deg, rgb(var(--accent-700)), #F2A93B)' }} />
        </div>
        <p className="sr-only">{message ?? t('auth.loadingState')}</p>
      </div>
    </motion.div>
  );
}

export default Splash;
