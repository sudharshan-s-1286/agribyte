/**
 * Reusable pill button. Tap target ≥ 44 px (36 px for `size="sm"` inline use).
 * Variants: primary (black pill), secondary (glass pill), danger, white,
 * outlineWhite (on accent cards).
 */
const STYLES = {
  primary: 'btn-black',
  secondary: 'btn-glass',
  danger: 'btn-danger',
  white: 'btn-white',
  outlineWhite: 'btn-outline-white',
};

export function Button({ children, type = 'button', variant = 'primary', size, disabled, className = '', ...props }) {
  return (
    <button
      type={type}
      disabled={disabled}
      className={['btn-pill', STYLES[variant] ?? STYLES.primary, size === 'sm' ? 'btn-sm' : '', className].filter(Boolean).join(' ')}
      {...props}
    >
      {children}
    </button>
  );
}

export default Button;
