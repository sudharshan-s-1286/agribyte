/**
 * Shared page template header: oversized title + one-line muted description
 * on the left, primary action(s) on the right.
 */
import { motion } from 'framer-motion';

export function PageHeader({ title, subtitle, actions, eyebrow }) {
  return (
    <motion.header
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
      className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between"
    >
      <div className="min-w-0">
        {eyebrow ? <p className="section-label mb-2">{eyebrow}</p> : null}
        <h1 className="page-title break-words">{title}</h1>
        {subtitle ? <p className="page-subtitle max-w-3xl">{subtitle}</p> : null}
      </div>
      {actions ? <div className="flex shrink-0 flex-wrap gap-2">{actions}</div> : null}
    </motion.header>
  );
}

export default PageHeader;
