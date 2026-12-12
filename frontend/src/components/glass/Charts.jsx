/**
 * Lightweight SVG data marks: sparkline, progress ring, count-up number.
 * Callers pass real values only; components never invent data.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { usePreferences } from '../../theme/PreferencesProvider.jsx';

/**
 * Sparkline with soft gradient fill and an end-point dot. Renders nothing for
 * fewer than 2 points (no fake trend).
 * @param {{values: number[], width?: number, height?: number, color?: string, label?: string}} props
 */
export function Sparkline({ values, width = 120, height = 40, color = 'rgb(var(--accent-700))', label }) {
  const gid = useId().replace(/:/g, '');
  if (!Array.isArray(values) || values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const pad = 4;
  const pts = values.map((v, i) => [pad + (i / (values.length - 1)) * (width - pad * 2), pad + (1 - (v - min) / span) * (height - pad * 2)]);
  const line = pts.map(([x, y], i) => `${i === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`).join(' ');
  const area = `${line} L${pts[pts.length - 1][0].toFixed(1)},${height} L${pts[0][0].toFixed(1)},${height} Z`;
  const [ex, ey] = pts[pts.length - 1];
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true} className="overflow-visible">
      <defs>
        <linearGradient id={`spark-${gid}`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <motion.path d={area} fill={`url(#spark-${gid})`} initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.8, delay: 0.3 }} />
      <motion.path d={line} fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: 'easeOut' }} />
      <motion.circle cx={ex} cy={ey} r="3.5" fill={color} stroke="white" strokeWidth="1.5" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ delay: 0.85 }} />
    </svg>
  );
}

/**
 * Large progress ring: white stroke on translucent track, knob at arc end.
 * @param {{pct: number, size?: number, stroke?: number, children?: React.ReactNode, label: string}} props
 */
export function ProgressRing({ pct, size = 220, stroke = 14, children, label }) {
  const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
  const r = (size - stroke) / 2 - 8;
  const c = size / 2;
  const angle = (clamped / 100) * 2 * Math.PI - Math.PI / 2;
  const kx = c + r * Math.cos(angle);
  const ky = c + r * Math.sin(angle);
  return (
    <div className="relative" style={{ width: size, height: size }} role="img" aria-label={label}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle cx={c} cy={c} r={r} fill="none" stroke="rgba(255,255,255,.22)" strokeWidth={stroke} />
        <motion.circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke="white"
          strokeWidth={stroke}
          strokeLinecap="round"
          transform={`rotate(-90 ${c} ${c})`}
          initial={{ pathLength: 0 }}
          animate={{ pathLength: clamped / 100 }}
          transition={{ duration: 1.2, ease: [0.22, 1, 0.36, 1] }}
        />
        {clamped > 0 ? (
          <motion.circle cx={kx} cy={ky} r={stroke * 0.72} fill="white" initial={{ scale: 0, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: 1.1 }} style={{ filter: 'drop-shadow(0 2px 6px rgba(0,0,0,.25))' }} />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">{children}</div>
    </div>
  );
}

/**
 * Counts up to `value` on first render (respects reduced motion).
 * @param {{value: number, format?: (n: number) => string, duration?: number}} props
 */
export function CountUp({ value, format = (n) => Math.round(n).toLocaleString('en-IN'), duration = 0.9 }) {
  const { motionReduced } = usePreferences();
  const target = Number(value) || 0;
  const canAnimate = !motionReduced && typeof window !== 'undefined' && typeof window.requestAnimationFrame === 'function';
  const [display, setDisplay] = useState(canAnimate ? 0 : target);
  const shownRef = useRef(canAnimate ? 0 : target);

  useEffect(() => {
    if (!canAnimate) { shownRef.current = target; setDisplay(target); return undefined; }
    const from = shownRef.current;
    const start = performance.now();
    const ms = duration * 1000;
    let raf = 0;
    const tick = (now) => {
      const p = Math.min(1, (now - start) / ms);
      const value = from + (target - from) * (1 - (1 - p) ** 3); // ease-out cubic
      shownRef.current = value;
      setDisplay(value);
      if (p < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    // Guarantee the exact final value even if frames are throttled (background tab).
    const settle = setTimeout(() => { cancelAnimationFrame(raf); shownRef.current = target; setDisplay(target); }, ms + 150);
    return () => { cancelAnimationFrame(raf); clearTimeout(settle); };
  }, [target, canAnimate, duration]);

  return (
    <>
      <span className="tabular-nums" aria-hidden="true">{format(display)}</span>
      <span className="sr-only">{format(target)}</span>
    </>
  );
}
