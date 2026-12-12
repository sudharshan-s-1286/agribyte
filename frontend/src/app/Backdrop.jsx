/**
 * Fixed full-viewport backdrop: the active theme's warm interior photograph
 * (public/bg/workspace-<accent>.avif|webp, see CREDITS.md) under a theme-tinted
 * wash, over a theme gradient that shows while the photo loads or if it fails.
 * Switching accent crossfades to the new photo (instant with reduced motion);
 * only the active theme's image is ever requested.
 */
import { AnimatePresence, motion } from 'framer-motion';
import { photoVars, usePreferences } from '../theme/PreferencesProvider.jsx';

export function Backdrop() {
  const { accent } = usePreferences();
  return (
    <div className="ab-backdrop" aria-hidden="true">
      <AnimatePresence initial={false}>
        <motion.div
          key={accent}
          className="ab-backdrop__photo"
          style={photoVars(accent)}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.7, ease: 'easeInOut' }}
        />
      </AnimatePresence>
    </div>
  );
}

export default Backdrop;
