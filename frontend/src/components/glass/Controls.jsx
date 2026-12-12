/** Glass controls: segmented control, toggle, slider. Keyboard accessible. */
import { useId } from 'react';
import { motion } from 'framer-motion';

const cx = (...parts) => parts.filter(Boolean).join(' ');

/**
 * Inset-glass track; active segment is a black pill (shared-layout slide).
 * @param {{options: {value: string, label: string}[], value: string, onChange: (v: string) => void, label: string, size?: 'sm'|'md', className?: string}} props
 */
export function Segmented({ options, value, onChange, label, size = 'md', className = '' }) {
  const id = useId();
  function onKeyDown(event) {
    const index = options.findIndex((o) => o.value === value);
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      event.preventDefault();
      const next = (index + (event.key === 'ArrowRight' ? 1 : -1) + options.length) % options.length;
      onChange(options[next].value);
      event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
    }
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className={cx('glass-inset inline-flex items-center gap-1 !rounded-full p-1', className)}>
      {options.map((option) => {
        const active = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={active}
            tabIndex={active ? 0 : -1}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative rounded-full font-semibold transition-colors',
              size === 'sm' ? 'min-h-[36px] px-3.5 text-[13px]' : 'min-h-[44px] px-5 text-[15px]',
              // Static black pill on the active option (never white-on-white, even mid-animation).
              active ? 'bg-[#161212] text-white' : 'text-[#1A1414] hover:bg-white/50',
            )}
          >
            {active ? <motion.span layoutId={`seg-${id}`} className="absolute inset-0 rounded-full bg-[#161212]" transition={{ type: 'spring', stiffness: 420, damping: 34 }} /> : null}
            <span className="relative">{option.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** Pill toggle with white knob. */
export function Toggle({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx('relative inline-flex h-8 w-14 shrink-0 items-center rounded-full p-1 transition-colors disabled:opacity-50', checked ? 'bg-accent-700' : 'bg-white/55 ring-1 ring-inset ring-[#5B4A48]/25')}
    >
      <motion.span layout transition={{ type: 'spring', stiffness: 500, damping: 32 }} className={cx('h-6 w-6 rounded-full bg-white shadow-knob', checked ? 'ml-auto' : '')} />
    </button>
  );
}

/** Accent-filled range slider with a large white knob. */
export function Slider({ value, min = 0, max = 100, step = 1, onChange, label, valueText }) {
  const fill = `${((value - min) / (max - min)) * 100}%`;
  return (
    <input
      type="range"
      className="ab-range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={label}
      aria-valuetext={valueText}
      onChange={(e) => onChange(Number(e.target.value))}
      style={{ '--fill': fill }}
    />
  );
}

/**
 * Colour swatch radio group: 36 px circles, 12 px gap; the selected swatch
 * gets a 3 px ring in its own colour with a 3 px gap (no checkmark).
 * @param {{options: {value: string, color: string, label: string}[], value: string, onChange: (v: string) => void, label: string}} props
 */
export function Swatches({ options, value, onChange, label }) {
  function onKeyDown(event) {
    if (!['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    const index = options.findIndex((o) => o.value === value);
    const step = event.key === 'ArrowRight' || event.key === 'ArrowDown' ? 1 : -1;
    const next = (index + step + options.length) % options.length;
    onChange(options[next].value);
    event.currentTarget.querySelectorAll('[role="radio"]')[next]?.focus();
  }
  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKeyDown} className="flex flex-wrap items-center gap-3 p-1.5">
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={option.label}
            title={option.label}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(option.value)}
            className="h-10 w-10 rounded-full transition-transform hover:scale-105"
            style={{ background: option.color, outline: selected ? `3px solid ${option.color}` : 'none', outlineOffset: 3 }}
          />
        );
      })}
    </div>
  );
}
