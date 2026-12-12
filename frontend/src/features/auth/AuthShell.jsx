/**
 * Shared glass layout and controls for the Login and Sign up screens.
 *
 * ≥ 1024 px: one glass canvas (radius 40, inset 18) split into a static brand
 * panel (55 %) and the form card (45 %, max 460). Below 1024 px the brand panel
 * is replaced by a compact logo + headline; below 640 px the inset drops to 8 px
 * and the card goes full width. All copy is i18n (en + ta); the brand panel is
 * static marketing copy and never reads data.
 */
import { useEffect, useId, useRef, useState } from 'react';
import { motion, useAnimationControls, useReducedMotion } from 'framer-motion';
import { Trans, useTranslation } from 'react-i18next';
import { AlertCircle, Check, ChevronDown, Eye, EyeOff, Loader2, MessageCircle, Receipt, Wheat } from 'lucide-react';
import { Logo } from '../../components/brand/LogoMark.jsx';
import { Segmented } from '../../components/glass/Controls.jsx';
import { changeAppLanguage } from '../../i18n/index.js';

const EASE = [0.22, 1, 0.36, 1];
const FEATURES = [
  { key: 'login.feature1', Icon: Wheat },
  { key: 'login.feature2', Icon: Receipt },
  { key: 'login.feature3', Icon: MessageCircle },
];

function HeroTitle({ className }) {
  return (
    <p className={className}>
      <Trans i18nKey="login.heroTitle" components={{ em: <em className="serif-em" /> }} />
    </p>
  );
}

/**
 * Page frame. `shakeKey` changes → the card shakes once (skipped under reduced motion).
 */
export function AuthShell({ children, shakeKey = 0 }) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();
  const controls = useAnimationControls();
  const first = useRef(true);

  useEffect(() => {
    if (first.current) { first.current = false; return; }
    if (reduce || !shakeKey) return;
    controls.start({ x: [0, -10, 9, -6, 4, 0], transition: { duration: 0.42, ease: 'easeInOut' } });
  }, [shakeKey, reduce, controls]);

  return (
    <div className="ab-auth relative min-h-screen p-2 sm:p-[18px]">
      <div className="ab-auth-canvas relative flex min-h-[calc(100vh-16px)] flex-col overflow-hidden rounded-[28px] sm:min-h-[calc(100vh-36px)] sm:rounded-[40px] lg:flex-row">
        <div className="ab-canvas__glass" aria-hidden="true" />

        {/* Brand panel — desktop only */}
        <section className="relative hidden flex-col justify-between gap-10 px-14 py-12 lg:flex lg:w-[55%] xl:px-20 xl:py-16" aria-label={t('login.brandSubtitle')}>
          <Logo size={52} subtitle={t('login.brandSubtitle')} />
          <div className="max-w-[620px]">
            <HeroTitle className="ab-hero-title text-[56px] font-bold leading-[1.04] tracking-[-0.035em] text-ink" />
            <p className="mt-6 max-w-[520px] text-[17px] leading-relaxed text-ink">{t('login.heroBody')}</p>
            <ul className="mt-10 flex flex-col gap-4">
              {FEATURES.map(({ key, Icon }, i) => (
                <motion.li
                  key={key}
                  className="flex items-center gap-4 text-[16px] font-medium text-ink"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.45, delay: 0.25 + i * 0.09, ease: EASE }}
                >
                  <span className="glass-inset flex h-10 w-10 shrink-0 items-center justify-center !rounded-full text-[rgb(var(--accent-700))]">
                    <Icon size={19} strokeWidth={2} aria-hidden="true" />
                  </span>
                  {t(key)}
                </motion.li>
              ))}
            </ul>
          </div>
          <span aria-hidden="true" />
        </section>

        {/* Form column */}
        <section className="relative flex flex-1 flex-col items-center justify-center px-0 py-4 sm:px-8 sm:py-10 lg:w-[45%] lg:flex-none lg:px-10">
          {/* Compact brand — below 1024 px */}
          <div className="mb-6 flex w-full max-w-[460px] flex-col gap-4 px-4 pt-4 sm:px-0 lg:hidden">
            <Logo size={44} subtitle={t('login.brandSubtitle')} />
            <HeroTitle className="ab-hero-title ab-hero-title--compact text-[28px] font-bold leading-[1.1] tracking-[-0.03em] text-ink sm:text-[34px]" />
          </div>
          <motion.div
            className="w-full max-w-[460px]"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE }}
          >
            <motion.div animate={controls} className="ab-auth-card glass-card w-full p-6 sm:p-10">
              {children}
            </motion.div>
          </motion.div>
        </section>
      </div>
    </div>
  );
}

/** Card header: title + subtitle on the left, English | தமிழ் switch top-right. */
export function AuthCardHeader({ title, subtitle }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language?.startsWith('ta') ? 'ta' : 'en';
  return (
    <div className="mb-7">
      <div className="mb-6 flex justify-end">
        <Segmented
          size="sm"
          label={t('app.language')}
          value={lang}
          onChange={(v) => changeAppLanguage(v)}
          options={[
            { value: 'en', label: t('login.languageEnglish') },
            { value: 'ta', label: t('login.languageTamil') },
          ]}
        />
      </div>
      <h1 className="text-[32px] font-bold leading-[1.1] tracking-[-0.03em] text-ink">{title}</h1>
      {subtitle ? <p className="mt-2 text-[15px] leading-relaxed text-ink-2">{subtitle}</p> : null}
    </div>
  );
}

export function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} className="mt-2 text-[13px] font-semibold text-[#B0223A]" role="alert">
      {children}
    </p>
  );
}

export function AuthBanner({ tone = 'error', children }) {
  if (!children) return null;
  const isError = tone === 'error';
  return (
    <div
      role={isError ? 'alert' : 'status'}
      className="mb-5 flex items-start gap-3 rounded-[18px] px-4 py-3 text-[14px] font-medium leading-snug"
      style={isError
        ? { background: 'var(--accent-soft)', color: 'var(--accent-strong)', border: '1px solid rgb(var(--accent-700) / .22)' }
        : { background: 'rgba(222, 247, 232, .78)', color: '#14532D', border: '1px solid rgba(30, 127, 69, .22)' }}
    >
      {isError ? <AlertCircle size={18} className="mt-px shrink-0" aria-hidden="true" /> : <Check size={18} className="mt-px shrink-0" aria-hidden="true" />}
      <span>{children}</span>
    </div>
  );
}

/** Text input with label and inline error, styled as a 56 px glass field. */
export function TextField({ id, label, error, className = '', ...props }) {
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">{label}</label>
      <input
        id={id}
        className="glass-input"
        style={error ? { borderColor: 'rgba(200, 40, 63, .7)' } : undefined}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? `${id}-error` : undefined}
        {...props}
      />
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

/** Password input with an eye / eye-off toggle. */
export function PasswordField({ id, label, error, autoComplete = 'current-password', value, onChange, disabled }) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const toggleLabel = show ? t('login.hidePassword') : t('login.showPassword');
  return (
    <div>
      <label htmlFor={id} className="field-label">{label}</label>
      <div className="relative">
        <input
          id={id}
          name={id}
          type={show ? 'text' : 'password'}
          autoComplete={autoComplete}
          value={value}
          onChange={onChange}
          disabled={disabled}
          className="glass-input !pr-14"
          style={error ? { borderColor: 'rgba(200, 40, 63, .7)' } : undefined}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : undefined}
        />
        <button
          type="button"
          onClick={() => setShow((s) => !s)}
          aria-label={toggleLabel}
          aria-pressed={show}
          title={toggleLabel}
          className="absolute right-1.5 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-white/60 hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-[rgb(var(--accent-700))]"
        >
          {show ? <EyeOff size={20} aria-hidden="true" /> : <Eye size={20} aria-hidden="true" />}
        </button>
      </div>
      <FieldError id={`${id}-error`}>{error}</FieldError>
    </div>
  );
}

/**
 * Glass custom listbox for the role field (7 roles → listbox, not a segmented
 * control). Shows translated role names; the value is the unchanged role code.
 * Keyboard: ↑/↓ (opens when closed), Home/End, Enter/Space selects, Esc closes.
 */
export function RoleListbox({ id, label, value, onChange, options, disabled }) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(() => Math.max(0, options.indexOf(value)));
  const buttonRef = useRef(null);
  const listRef = useRef(null);
  const wrapRef = useRef(null);
  const listId = `rl-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const optionId = (i) => `${listId}-opt-${i}`;

  useEffect(() => {
    if (!open) return undefined;
    listRef.current?.focus();
    function onDown(event) { if (!wrapRef.current?.contains(event.target)) setOpen(false); }
    document.addEventListener('pointerdown', onDown);
    return () => document.removeEventListener('pointerdown', onDown);
  }, [open]);

  useEffect(() => {
    if (open) document.getElementById(optionId(active))?.scrollIntoView?.({ block: 'nearest' });
  }, [active, open]); // eslint-disable-line react-hooks/exhaustive-deps

  function openList(index = options.indexOf(value)) {
    if (disabled) return;
    setActive(Math.max(0, index));
    setOpen(true);
  }
  function choose(index) {
    onChange(options[index]);
    setOpen(false);
    buttonRef.current?.focus();
  }
  function onButtonKey(event) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      openList();
    }
  }
  function onListKey(event) {
    const last = options.length - 1;
    switch (event.key) {
      case 'ArrowDown': event.preventDefault(); setActive((i) => Math.min(last, i + 1)); break;
      case 'ArrowUp': event.preventDefault(); setActive((i) => Math.max(0, i - 1)); break;
      case 'Home': event.preventDefault(); setActive(0); break;
      case 'End': event.preventDefault(); setActive(last); break;
      case 'Enter': case ' ': event.preventDefault(); choose(active); break;
      case 'Escape': event.preventDefault(); setOpen(false); buttonRef.current?.focus(); break;
      case 'Tab': setOpen(false); break;
      default: break;
    }
  }

  return (
    <div ref={wrapRef} className="relative">
      <label htmlFor={id} className="field-label">{label}</label>
      <input type="hidden" name="role" value={value} />
      <button
        ref={buttonRef}
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        disabled={disabled}
        onClick={() => (open ? setOpen(false) : openList())}
        onKeyDown={onButtonKey}
        className="glass-input flex items-center justify-between text-left focus-visible:outline-none"
      >
        <span className="truncate">{t(`roles.${value}`)}</span>
        <ChevronDown size={20} aria-hidden="true" className={['shrink-0 text-ink-2 transition-transform', open ? 'rotate-180' : ''].join(' ')} />
      </button>
      {open ? (
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          tabIndex={-1}
          aria-label={label}
          aria-activedescendant={optionId(active)}
          onKeyDown={onListKey}
          className="glass-pop absolute left-0 right-0 top-[calc(100%+8px)] z-30 max-h-[min(340px,50vh)] overflow-auto !rounded-[22px] p-1.5 outline-none"
        >
          {options.map((opt, i) => {
            const selected = opt === value;
            return (
              <li
                key={opt}
                id={optionId(i)}
                role="option"
                aria-selected={selected}
                onPointerMove={() => setActive(i)}
                onClick={() => choose(i)}
                className={[
                  'flex min-h-[44px] cursor-pointer items-center justify-between gap-3 rounded-[16px] px-3.5 text-[15px] font-medium text-ink',
                  i === active ? 'bg-white/70' : '',
                ].join(' ')}
              >
                {t(`roles.${opt}`)}
                {selected ? <Check size={18} aria-hidden="true" className="text-[rgb(var(--accent-700))]" /> : null}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

/**
 * 56 px black submit button. While `busy` it shows a spinner + label, keeps its
 * enabled look, and ignores repeat clicks (aria-disabled; the form guards too).
 */
export function SubmitButton({ busy, label, busyLabel }) {
  return (
    <button
      type="submit"
      aria-disabled={busy || undefined}
      onClick={(event) => { if (busy) event.preventDefault(); }}
      className="btn-pill btn-black mt-2 w-full !min-h-[56px] text-[16px] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[rgb(var(--accent-700))]"
    >
      {busy ? <Loader2 size={20} className="animate-spin motion-reduce:animate-none" aria-hidden="true" /> : null}
      <span>{busy ? busyLabel : label}</span>
    </button>
  );
}
