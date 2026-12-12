/**
 * Typewriter hint: types each phrase, holds it, deletes it, moves to the next.
 * Purely decorative (aria-hidden) — the owning control must carry its own
 * accessible name. With reduced motion it shows the first phrase, static.
 */
import { useEffect, useMemo, useState } from 'react';
import { usePreferences } from '../../theme/PreferencesProvider.jsx';

const TYPE_MS = 55;
const DELETE_MS = 28;
const HOLD_MS = 1700;
const GAP_MS = 350;

/** Split into user-perceived characters so Tamil vowel signs never render alone. */
function graphemes(text) {
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    return [...new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  }
  return Array.from(text);
}

export function TypingHint({ phrases, className = '' }) {
  const { motionReduced } = usePreferences();
  const split = useMemo(() => phrases.filter(Boolean).map(graphemes), [phrases]);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (motionReduced || split.length === 0) return undefined;
    const current = split[index % split.length];
    let delay;
    let step;
    if (!deleting && count < current.length) { delay = TYPE_MS; step = () => setCount((c) => c + 1); }
    else if (!deleting) { delay = HOLD_MS; step = () => setDeleting(true); }
    else if (count > 0) { delay = DELETE_MS; step = () => setCount((c) => c - 1); }
    else { delay = GAP_MS; step = () => { setDeleting(false); setIndex((i) => (i + 1) % split.length); }; }
    const id = setTimeout(step, delay);
    return () => clearTimeout(id);
  }, [motionReduced, split, index, count, deleting]);

  if (split.length === 0) return null;
  if (motionReduced) return <span aria-hidden="true" className={['truncate', className].join(' ')}>{split[0].join('')}</span>;

  const text = split[index % split.length].slice(0, count).join('');
  return (
    <span aria-hidden="true" className={['flex min-w-0 items-center', className].join(' ')}>
      <span className="truncate whitespace-pre">{text}</span>
      <span className="ab-caret" />
    </span>
  );
}

export default TypingHint;
