/** Reusable button. Tap target ≥ 44 px. Variants. */
export function Button({ children, type = 'button', variant = 'primary', disabled, className = '', ...props }) {
  const styles = {
    primary: 'bg-brand-600 text-white hover:bg-brand-700 disabled:bg-brand-600/60',
    secondary: 'border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 disabled:opacity-60',
    danger: 'bg-red-600 text-white hover:bg-red-700 disabled:opacity-60',
  };
  return (
    <button
      type={type}
      disabled={disabled}
      className={[
        'inline-flex min-h-tap items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold',
        'focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2',
        styles[variant] ?? styles.primary,
        className,
      ].join(' ')}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;
